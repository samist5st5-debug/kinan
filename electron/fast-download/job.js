'use strict';
// Lifecycle of one download job.

const {preallocate}=require('./windows');
const {isTransient,isNetworkError,retryDelay}=require('./retry.js');
const fsp = require('node:fs').promises;
const path = require('node:path');
const { planSegments, openConnectionsFor, sameValidator } = require('./ranges.js');
const st = require('./state.js');
const { probe } = require('./slices.js');
const {loadManifest,checkpoint,removeManifest}=require('./manifest');
const { fetchSegment, singleStream, waitForNetwork, networkBack } = require('./transfer.js');

// Parts finished on both sides of each other become one, so long jobs stay under maxSegments.
function compact(ctx) {
  const out = [];
  for (const s of ctx.segments) {
    const last = out[out.length - 1];
    if (last && !last.busy && !s.busy && last.written === last.length && s.written === s.length && last.end + 1 === s.start) {
      last.end = s.end;
      last.length += s.length;
      last.written += s.written;
    } else out.push(s);
  }
  ctx.segments = out;
}

// Bytes per second of the request now fetching this part, or 0 while too new to tell.
function rateOf(s, now = Date.now()) {
  const span = s.t0 ? now - s.t0 : 0;
  return span >= 200 ? ((s.written - s.b0) * 1000) / span : 0;
}

// IDM-style work stealing: the part that will take longest (bytes left / its speed) gives its end to the idle
// connection. The cut lets both finish together: the stealer's share follows its own last speed against the
// victim's; unknown speeds split in half. Each piece keeps at least stealMinBytes.
function steal(ctx, stealerRate = 0) {
  if (ctx.segments.length >= ctx.o.maxSegments) compact(ctx);
  if (ctx.segments.length >= ctx.o.maxSegments) return null;
  const min = Math.max(1, ctx.o.stealMinBytes);
  const now = Date.now();
  const busy = ctx.segments.filter((s) => s.busy);
  const known = busy.map((s) => rateOf(s, now)).filter((r) => r > 0);
  const typical = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
  let best = null;
  let left = 0;
  let worst = -1;
  for (const s of busy) {
    const rest = s.length - s.written - (s.pending || 0);
    if (rest < 2 * min) continue;
    const rate = rateOf(s, now) || typical;
    const time = rate > 0 ? rest / rate : rest;
    if (time > worst) {
      worst = time;
      left = rest;
      best = s;
    }
  }
  if (!best) return null;
  const victimRate = rateOf(best, now);
  const mine = stealerRate || typical;
  let keep = victimRate > 0 && mine > 0 ? Math.round((left * victimRate) / (victimRate + mine)) : Math.floor(left / 2);
  keep = Math.min(left - min, Math.max(min, keep));
  const cut = best.start + best.written + (best.pending || 0) + keep;
  const part = { start: cut, end: best.end, length: best.end - cut + 1, written: 0, attempts: 0, busy: true, pending: 0 };
  best.end = cut - 1;
  best.length = cut - best.start;
  ctx.segments.splice(ctx.segments.indexOf(best) + 1, 0, part);
  return part;
}

// Before opening any restored body request, split only a materially larger
// unfinished tail. Keep the original committed prefix and never join past it.
function rebalanceRestoredRanges(segments, cap, options) {
  if (cap < 2) return;
  const minimum = Math.max(1, options.minSegmentBytes, options.stealMinBytes);
  const total = segments.reduce((sum, s) => sum + s.length - s.written, 0);
  const target = Math.ceil(total / cap);
  const limit = Math.min(64, options.maxSegments);
  let pending = segments.filter(s => s.written < s.length).length;
  while (segments.length < limit && pending < cap * 2) {
    let picked = -1, largest = 0;
    for (let i = 0; i < segments.length; i++) {
      const remaining = segments[i].length - segments[i].written;
      if (remaining > largest) { picked = i; largest = remaining; }
    }
    if (picked < 0 || largest < minimum * 2 || largest < target * 1.5) return;
    const original = segments[picked];
    const start = original.start + original.written + Math.floor(largest / 2);
    const remainder = { start, end: original.end, length: original.end - start + 1, written: 0, attempts: 0 };
    original.end = start - 1;
    original.length = start - original.start;
    segments.splice(picked + 1, 0, remainder);
    pending++;
  }
}

// A pool of connections, never more than ctx.cap: each takes a part nobody is fetching, else steals half of the
// largest one. It may start with initialConnections and add one per rampIntervalMs while the speed keeps rising.
async function runSegments(ctx) {
  const cap = Math.max(1, Math.min(ctx.cap || ctx.segments.length, ctx.segments.length + ctx.o.maxSegments));
  for (const s of ctx.segments) {
    s.busy = false;
    s.pending = 0;
  }
  let failure = null;
  ctx.halt = false;
  const workers = new Set();
  const take = (lastRate = 0) => {
    if (failure || ctx.phase !== 'running') return null;
    const free = ctx.segments.find((s) => !s.busy && s.written < s.length);
    if (free) {
      free.busy = true;
      return free;
    }
    // A verified checkpoint has disjoint missing ranges. Keep those ranges
    // disjoint across in-process pauses too: shrinking a live HTTP response
    // can deliver bytes already assigned to the stealing worker.
    return ctx.restoredRanges ? null : steal(ctx, lastRate);
  };
  const spawn = () => {
    const first = take();
    if (!first) return false;
    const run = (async () => {
      for (let part = first; part; ) {
        let rate = 0;
        try {
          await fetchSegment(ctx, part);
          rate = rateOf(part);
        } finally {
          part.busy = false;
        }
        if (part.written < part.length) return; // paused or cancelled
        part = take(rate);
      }
    })().catch((err) => {
      // One part failed for good: stop the others now instead of letting them finish bytes nobody will use.
      if (!failure) {
        failure = err;
        ctx.halt = true;
        st.abortActive(ctx);
      }
    });
    const tracked = run.finally(() => workers.delete(tracked));
    workers.add(tracked);
    return true;
  };
  const initial = ctx.o.initialConnections > 0 ? Math.min(cap, ctx.o.initialConnections) : cap;
  for (let i = 0; i < initial; i += 1) if (!spawn()) break;
  let ramp = null;
  if (initial < cap) {
    let lastSpeed = 0;
    ramp = setInterval(() => {
      const speed = ctx.meter.speed;
      if (ctx.phase !== 'running' || failure || workers.size >= cap || (lastSpeed && speed < lastSpeed * 1.1)) {
        clearInterval(ramp);
        return;
      }
      lastSpeed = speed;
      spawn();
    }, Math.max(50, ctx.o.rampIntervalMs));
    if (ramp.unref) ramp.unref();
  }
  try {
    while (workers.size) await Promise.all([...workers]);
  } finally {
    if (ramp) clearInterval(ramp);
  }
  ctx.halt = false;
  if (failure) throw failure;
}

// Every byte present, fsynced, size proven, and only then the atomic rename.
async function finalize(ctx) {
  let got = 0;
  for (const segment of ctx.segments) {
    if (segment.written !== segment.length) throw new Error('download-segment-incomplete');
    got += segment.written;
  }
  if (ctx.total && got !== ctx.total) throw new Error('download-size-mismatch');
  st.stopTicker(ctx);
  await ctx.checkpointTask;
  // Persist every proven range while its writable handle still exists. A late
  // collision or quit before publication must not discard these verified bytes.
  const readyManifest=ctx.o.persistent?await checkpoint(ctx):false;
  if(ctx.o.persistent&&!readyManifest)throw ctx.checkpointError||Error('download-checkpoint-failed');
  if(!readyManifest)await ctx.handle.sync();
  await st.closeTemp(ctx);
  const size = await st.statSize(ctx.temp);
  if (ctx.total && size !== ctx.total) throw new Error('download-size-mismatch');
  ctx.finalCheckpoint=readyManifest;
  await st.publish(ctx);
  ctx.finalCheckpoint=false;
  await removeManifest(ctx).catch(()=>{});
}

// Chrome's rule when the bytes on disk no longer belong to the file on the server (a 200 to If-Range, another
// validator, size or no validator to check): drop them and download again from zero, at most twice per job.
const MAX_RESTARTS = 2;
const restartable = (ctx, err) => err && err.message === 'download-file-changed' && ctx.restarts < MAX_RESTARTS && ctx.phase === 'running';
async function restartFromZero(ctx, reason) {
  ctx.restarts += 1;
  ctx.restarted = reason;
  st.stopTicker(ctx);
  st.abortActive(ctx);
  await ctx.checkpointTask;
  await st.closeTemp(ctx);
  await st.unlinkQuiet(ctx.temp);
  await removeManifest(ctx);
  Object.assign(ctx, { ownsTemp: false, restoring: false, fresh: true, segments: [], single: null, validator: null, total: 0, failure: null, checkpointError: null, phase: 'idle' });
  return startJob(ctx);
}

// A signed link that stopped working (401/403/404/410) once there are bytes to keep: keep them and the manifest,
// and say "link expired"; the same file fetched again (a fresh link, adoptUrl) continues from them. A one-stream
// download (no ranges) cannot continue, so it fails as before.
const EXPIRED = [401, 403, 404, 410];
function linkExpired(ctx, err) {
  if (!err || !EXPIRED.includes(err.status) || ctx.single || !(ctx.restoring || st.received(ctx) > 0)) return err;
  return Object.assign(new Error('download-link-expired'), { status: err.status, expired: true });
}

async function preserveProgress(ctx,err){
  await ctx.checkpointTask;
  const invalid=/^download-(?:range-mismatch|size-mismatch|range-not-satisfiable|file-changed|segment-incomplete)$/.test(err.message);
  const recoverable=ctx.o.persistent&&!invalid&&(ctx.restoredPlan||ctx.segments.length&&st.received(ctx)>0);
  if(recoverable&&!ctx.restoredPlan)await checkpoint(ctx).catch(()=>{});
  await st.closeTemp(ctx);
  if(ctx.ownsTemp&&!recoverable&&(ctx.single||!isTransient(err))&&!err.expired){
    await st.unlinkQuiet(ctx.temp);await removeManifest(ctx);
  }
}
function fail(ctx, err) {
  ctx.failure = err instanceof Error ? err : new Error(String(err));
  st.stopTicker(ctx);
  st.abortActive(ctx);
}

async function startJob(ctx) {
  if (ctx.phase !== 'idle') throw new Error('download-not-idle');
  ctx.finalCheckpoint=false;
  ctx.phase = 'running';
  try {
    await st.ensureDestFree(ctx);
    await fsp.mkdir(path.dirname(ctx.dest), { recursive: true });
    let restored=null;
    if(ctx.o.resumeExisting&&!ctx.fresh){
      try{restored=await loadManifest(ctx)}catch(error){
        // A missing checkpoint or its byte file cannot be resumed either. Other I/O errors may be transient.
        if(error?.code==='ENOENT')throw st.fatal('download-resume-invalid');
        throw error;
      }
    }
    ctx.restoring=!!restored;ctx.restoredPlan=restored;
    try{await st.openTemp(ctx)}catch(error){
      // The validated byte file may disappear before its writable handle opens.
      if(restored&&error?.code==='ENOENT')throw st.fatal('download-resume-invalid');
      throw error;
    }

    let probed;
    for(let n=0;;n++){try{probed=await probe(ctx);networkBack(ctx);break}catch(e){if(!isTransient(e))throw e;if(n>=ctx.o.retries){if(!isNetworkError(e))throw e;await waitForNetwork(ctx,e,n-ctx.o.retries);if(ctx.phase!=='running')return st.snapshot(ctx);continue}const until=Date.now()+retryDelay(e,n,Math.random,ctx.o.retryBackoffMs);while(ctx.phase==='running'&&Date.now()<until)await st.sleep(Math.min(100,until-Date.now()));if(ctx.phase!=='running')return st.snapshot(ctx)}}
    if(ctx.phase!=='running'){probed.body?.close();return st.snapshot(ctx)}
    if(restored&&(!probed.ranged||ctx.total!==restored.total||!sameValidator(restored.validator,ctx.validator))){
      // The kept bytes cannot be proven to belong to this file: start over from zero in the same temp file.
      ctx.restarted=!probed.ranged?'no-range':!(restored.validator&&(/^"/.test(restored.validator.etag||'')||restored.validator.lastModified))?'no-validator':'file-changed';
      ctx.restarts+=1;restored=null;await ctx.handle.truncate(0);await removeManifest(ctx);
    }
    ctx.restoredPlan=null;
    ctx.restoredRanges=!!restored;
    if (!probed.ranged) {
      st.startTicker(ctx);
      await singleStream(ctx, probed.body);
      // A pause aborts the stream and unwinds: do not call that "done".
      if (ctx.phase !== 'running') return st.snapshot(ctx);
    } else {
      // Never plan more parts than the host lets this job open at once: a part waiting for a slot is a part
      // no connection is fetching.
      const hostCap = ctx.limiter && Number.isSafeInteger(ctx.limiter.perHost) ? ctx.limiter.perHost : Infinity;
      const count = Math.max(1, Math.min(openConnectionsFor(ctx.total, ctx.o), hostCap));
      ctx.cap = count;
      const plan = planSegments(ctx.total, count, ctx.o.minSegmentBytes);
      if (restored||plan.length > 1) {
        ctx.segments = restored?restored.segments.map(s=>({start:s.start,end:s.start+s.length-1,length:s.length,written:s.received,attempts:0})):plan.map((segment) => ({
          start: segment.start,
          end: segment.end,
          length: segment.end - segment.start + 1,
          written: 0,
          attempts: 0,
        }));
        if(restored)rebalanceRestoredRanges(ctx.segments,ctx.cap,ctx.o);
        await preallocate(ctx.handle,ctx.total,ctx.temp);
        if(ctx.o.persistent)await checkpoint(ctx);
        st.startTicker(ctx);
        await runSegments(ctx);
        if (ctx.phase !== 'running') return st.snapshot(ctx);
        await finalize(ctx);
      } else {
        // Ranged but not worth splitting: one stream from byte zero.
        st.startTicker(ctx);
        await singleStream(ctx, null);
        if (ctx.phase !== 'running') return st.snapshot(ctx);
      }
    }

    ctx.phase = 'done';
    ctx.publishing = false;
    st.stopTicker(ctx);
    ctx.emit(st.snapshot(ctx));
    return st.snapshot(ctx);
  } catch (err) {
    if (ctx.phase === 'paused') return st.snapshot(ctx);
    if (restartable(ctx, err)) return restartFromZero(ctx, 'file-changed');
    err = linkExpired(ctx, err);
    fail(ctx, err);
    await preserveProgress(ctx,err);
    ctx.phase = ctx.phase === 'cancelled' ? 'cancelled' : 'failed';
    ctx.publishing = false;
    ctx.emit(st.snapshot(ctx));
    throw ctx.failure;
  }
}

// Synchronous on purpose: flip the phase and drop the sockets right away.
function pauseJob(ctx) {
  if (ctx.phase !== 'running' || ctx.publishing) return false;
  ctx.phase = 'paused';
  st.stopTicker(ctx);
  st.abortActive(ctx);
  ctx.emit(st.snapshot(ctx));
  return true;
}

async function resumeJob(ctx) {
  if (ctx.phase !== 'paused') return false;
  ctx.finalCheckpoint=false;
  ctx.suspending=null;
  if(!ctx.single&&!ctx.segments.length){await st.closeTemp(ctx);if(ctx.ownsTemp&&!ctx.restoredPlan)await st.unlinkQuiet(ctx.temp);ctx.ownsTemp=false;ctx.phase='idle';return startJob(ctx)}
  ctx.phase = 'running';
  ctx.emit(st.snapshot(ctx));
  try {
    await st.openTemp(ctx);
    if (ctx.single) {
      // A single-stream server cannot resume mid-file: start that stream over (and say so).
      if (ctx.single.written > 0) ctx.restarted = 'no-range';
      ctx.single = { written: 0 };
      await ctx.handle.truncate(0);
      st.startTicker(ctx);
      await singleStream(ctx, null);
      if (ctx.phase !== 'running') return false;
    } else {
      st.startTicker(ctx);
      await runSegments(ctx);
      if (ctx.phase !== 'running') return false;
      await finalize(ctx);
    }
    ctx.phase = 'done';
    ctx.publishing = false;
    st.stopTicker(ctx);
    ctx.emit(st.snapshot(ctx));
    return true;
  } catch (err) {
    if (ctx.phase === 'paused') return false;
    if (restartable(ctx, err)) return restartFromZero(ctx, 'file-changed');
    err = linkExpired(ctx, err);
    fail(ctx, err);
    await preserveProgress(ctx,err);
    ctx.phase = ctx.phase === 'cancelled' ? 'cancelled' : 'failed';
    ctx.publishing = false;
    ctx.emit(st.snapshot(ctx));
    throw ctx.failure;
  }
}

// Cancel stops the sockets at once and only then deletes the temp file, so it
// is never queued behind the transfer it is cancelling.
function cancelJob(ctx) {
  if (ctx.publishing || ctx.phase === 'done' || ctx.phase === 'cancelled') return Promise.resolve(false);
  ctx.phase = 'cancelled';
  st.stopTicker(ctx);
  st.abortActive(ctx);
  ctx.emit(st.snapshot(ctx));
  return ctx.enqueue(async () => {
    await ctx.checkpointTask;
    await st.closeTemp(ctx);
    if(ctx.ownsTemp){await st.unlinkQuiet(ctx.temp);await removeManifest(ctx)}
    return true;
  });
}

function suspendJob(ctx){
 if(ctx.suspending)return ctx.suspending;
 let resolve,reject;ctx.suspending=new Promise((yes,no)=>{resolve=yes;reject=no});
 pauseJob(ctx);
 ctx.enqueue(async()=>{
  await ctx.checkpointTask;
  if(ctx.phase!=='paused')return st.snapshot(ctx);
  let durable;
  try{
   durable=!!ctx.restoredPlan||ctx.finalCheckpoint===true||await checkpoint(ctx);
   if(!durable&&ctx.checkpointError)throw ctx.checkpointError;
  }finally{await st.closeTemp(ctx)}
  if(!durable&&ctx.ownsTemp){await st.unlinkQuiet(ctx.temp);await removeManifest(ctx)}
  return {...st.snapshot(ctx),durable};
 }).then(resolve,reject);
 return ctx.suspending;
}

module.exports = { startJob, pauseJob, resumeJob, cancelJob,suspendJob };
