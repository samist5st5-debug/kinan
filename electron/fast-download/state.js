'use strict';
// Shared context and I/O helpers for one download job.

const fsp = require('node:fs').promises;
const path = require('node:path');
const {ioPath,renameWithRetry}=require('./windows');
const { TEMP_SUFFIX } = require('./config.js');
const { SpeedMeter } = require('./ranges.js');

function createContext(o) {
  const dest = path.resolve(o.dest);
  const ctx = {
    o,
    dest,
    temp: ioPath(dest + TEMP_SUFFIX),
    emit: typeof o.onProgress === 'function' ? o.onProgress : () => {},
    limiter: o.limiter && typeof o.limiter.acquire === 'function' ? o.limiter : null,
    headers: { ...(o.headers || {}) },
    meter: new SpeedMeter(o.speedWindowMs),
    phase: 'idle', // idle | running | paused | done | failed | cancelled
    publishing: false,
    total: 0,
    validator: null,
    segments: [],
    handle: null,
    single: null, // {written} while a single-stream transfer runs
    ticker: null,
    failure: null,
    ownsTemp:false,checkpointTask:null,checkpointAt:0,
    waiting:false,offlineSince:0,wakes:0,
    restarts:0,restarted:null,fresh:false,halt:false, // started over from zero: why ('file-changed' | 'no-validator' | 'no-range') // waiting for the network (see waitForNetwork in transfer.js)
    active: new Set(),
    queue: Promise.resolve(),
    // start / resume / cancel run one at a time. A pause only flips the phase
    // and aborts the sockets, then the transfer unwinds; queueing the next
    // command behind that unwind stops a resume from racing a half-finished run
    // (which used to rename a temp file the previous run had just renamed).
    enqueue(task) {
      const result = ctx.queue.then(task, task);
      ctx.queue = result.then(
        () => {},
        () => {}
      );
      return result;
    },
  };
  return ctx;
}

function received(ctx) {
  if (ctx.single) return ctx.single.written;
  if(!ctx.segments.length&&ctx.restoredPlan)return ctx.restoredPlan.segments.reduce((n,s)=>n+s.received,0);
  let sum = 0;
  for (const segment of ctx.segments) sum += segment.written;
  return sum;
}

function snapshot(ctx) {
  const got = received(ctx);
  const speed = ctx.phase === 'paused' ? 0 : ctx.meter.speed;
  return {
    url: ctx.o.url,
    dest: ctx.dest,
    total: ctx.restoredPlan?.total||ctx.total,
    received: got,
    segments: ctx.restoredPlan?.segments||ctx.segments.map(s=>({start:s.start,received:s.written,length:s.length})),
    speed,
    eta: speed > 0 && ctx.total > got ? Math.round((ctx.total - got) / speed) : ctx.total && got >= ctx.total ? 0 : null,
    connections: ctx.single ? 1 : ctx.phase === 'running' ? ctx.segments.filter((s) => s.busy).length || Math.min(ctx.segments.length, ctx.cap || ctx.segments.length) : Math.min(ctx.segments.length, ctx.cap || ctx.segments.length),
    phase: ctx.phase,
    // The system reports offline: say «waiting for connection» at once, not only once the quick retries ran out
    // (owner, Windows 0.9.166: it was never shown while the cable was out and the sockets just stalled).
    waiting: (ctx.waiting || offline(ctx)) && ctx.phase === 'running' ? 'network' : null,
    restarted: ctx.restarted || null,
    error: ctx.failure ? ctx.failure.message : null,
  };
}

function startTicker(ctx) {
  if (ctx.ticker) return;
  ctx.ticker = setInterval(() => {
    try {
      ctx.emit(snapshot(ctx));
    } catch {}
    if(ctx.o.persistent&&ctx.handle&&ctx.segments.length&&!ctx.checkpointTask&&Date.now()-ctx.checkpointAt>=1000){ctx.checkpointAt=Date.now();ctx.checkpointTask=require('./manifest').checkpoint(ctx).catch(e=>{ctx.checkpointError=e}).finally(()=>{ctx.checkpointTask=null})}
  }, ctx.o.progressIntervalMs);
  if (ctx.ticker.unref) ctx.ticker.unref();
}

function stopTicker(ctx) {
  if (!ctx.ticker) return;
  clearInterval(ctx.ticker);
  ctx.ticker = null;
}

function abortActive(ctx) {
  for (const request of ctx.active) {
    try {
      request.abort();
    } catch {}
  }
  ctx.active.clear();
}

function offline(ctx){try{return typeof ctx.o.isOnline==='function'&&ctx.o.isOnline()===false}catch{return false}}

// One request, tracked so pause/cancel can abort it.
async function openRequest(ctx, headers, tag = null) {
 // tag: the segment this request fetches. Only those may be shed to make room for the page (limiter.yieldHost):
 // the request is aborted and tag.shed tells fetchSegment to ask for a slot again without counting a retry.
 const host=new URL(ctx.o.url).host.toLowerCase();let released=false,request,token;
 if(ctx.limiter)token=await ctx.limiter.acquire(host,tag?()=>{tag.shed=true;try{request?.abort()}catch{}}:null);
 const release=()=>{if(!released){released=true;if(ctx.limiter)ctx.limiter.release(host,token)}};
 try{
  if(ctx.phase!=='running')throw new Error('download-aborted');
  // The system says offline (isOnline false): never ask. This is a network loss like a refused connection, so the
  // caller's quick retries and then waitForNetwork handle it; before, a new connection (a retry, a stolen part, the
  // first request) still asked and raced the outage.
  if(offline(ctx))throw Object.assign(new Error('download-offline'),{code:'ENETDOWN'});
  request=ctx.o.request(ctx.o.url,{headers,timeoutMs:ctx.o.timeoutMs});if(tag?.shed)request.abort();
  const abort=request.abort.bind(request);request.abort=()=>{try{abort()}finally{release()}};
  ctx.active.add(request);const response=await request.promise,close=response.close.bind(response);
  response.close=()=>{ctx.active.delete(request);try{close()}finally{release()}};return response;
 }catch(error){if(request)ctx.active.delete(request);release();throw error}
}

async function openTemp(ctx) {
  if (!ctx.handle){ctx.handle=await fsp.open(ctx.temp,ctx.restoring||ctx.ownsTemp?'r+':'wx+');ctx.ownsTemp=true}
  return ctx.handle;
}

async function closeTemp(ctx) {
  if (!ctx.handle) return;
  const target = ctx.handle;
  ctx.handle = null;
  await target.close().catch(() => {});
}

async function ensureDestFree(ctx) {
  if (!ctx.o.overwrite && await exists(ctx.dest)) throw new Error('download-dest-exists');
}

// Publish only complete files. A late collision must not replace an unrelated download.
async function publish(ctx) {
  await ensureDestFree(ctx);
  await beforeRename(ctx);
  if(ctx.phase!=='running')throw Error('download-stopped');
  // Once the filesystem operation begins, its success cannot be undone safely.
  // Keep controls refused until the job has emitted its actual terminal result.
  ctx.publishing=true;
  if(ctx.o.overwrite)await renameWithRetry(ctx.temp,ctx.dest);
  else{
    try{await fsp.link(ctx.temp,ioPath(ctx.dest))}
    catch(e){
      if(e.code==='EEXIST')throw Error('download-dest-exists');
      if(!['ENOTSUP','ENOSYS','EPERM','EINVAL'].includes(e.code))throw e;
      await fsp.copyFile(ctx.temp,ioPath(ctx.dest),fsp.constants.COPYFILE_EXCL);
    }
    await unlinkQuiet(ctx.temp);
  }
  ctx.ownsTemp=false;
}

// The caller's last step on the finished temp file (KINAN: Windows' Mark of the Web), so the file never appears
// under its real name without it. A failing hook does not fail the download.
async function beforeRename(ctx) {
  if (typeof ctx.o.beforeRename !== 'function') return;
  try {
    await ctx.o.beforeRename(ctx.temp);
  } catch {}
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fatal = (message) => {
  const err = new Error(message);
  err.fatal = true;
  return err;
};
const statSize = (file) => fsp.stat(file).then((s) => s.size).catch(() => 0);
const unlinkQuiet = (file) => fsp.unlink(file).catch(() => {});
const exists = (file) => fsp.access(file).then(() => true).catch(() => false);

module.exports = {
  createContext,
  received,
  snapshot,
  startTicker,
  stopTicker,
  abortActive,
  openRequest,
  openTemp,
  closeTemp,
  ensureDestFree,publish,
  beforeRename,
  sleep,
  fatal,
  statSize,
  unlinkQuiet,
  exists,
};
