'use strict';
// Byte moving: one segment over a ranged request, or one plain stream when the
// server refuses ranges. Both write straight into the temp file at an offset.

const {writeAll}=require('./windows');
const {isTransient,isNetworkError,retryDelay}=require('./retry.js');
const { fatal, sleep, openRequest, closeTemp, snapshot } = require('./state.js');
const { openRange } = require('./slices.js');

// The network is gone (isNetworkError after the quick retries): wait, then let the caller ask again. Returns after a
// pause that grows with n (up to offlineRetryMaxMs), at once on job.wake() or when isOnline() turns true after being
// false, and never asks while isOnline() says false. Throws err once the job has had no bytes for offlineWaitMs.
async function waitForNetwork(ctx, err, n) {
  if (!ctx.offlineSince) ctx.offlineSince = Date.now();
  if (!ctx.waiting) {
    ctx.waiting = true;
    ctx.emit(snapshot(ctx));
  }
  const online = () => {
    try {
      return typeof ctx.o.isOnline !== 'function' || ctx.o.isOnline() !== false;
    } catch {
      return true;
    }
  };
  const wakes = ctx.wakes;
  const until = Date.now() + Math.min(ctx.o.offlineRetryMaxMs, ctx.o.retryBackoffMs * Math.pow(2, Math.min(n, 12)));
  let wasOffline = false;
  while (ctx.phase === 'running' && !ctx.halt) {
    // Another connection brought bytes meanwhile (networkBack cleared offlineSince): the network is back, ask again.
    // Measuring from a cleared offlineSince read as "offline forever" and failed the job (the flaky outage test).
    if (!ctx.offlineSince) return;
    if (Date.now() - ctx.offlineSince >= ctx.o.offlineWaitMs) throw err;
    const on = online();
    if (!on) wasOffline = true;
    else if (wasOffline || ctx.wakes !== wakes || Date.now() >= until) return;
    await sleep(100);
  }
}

// Bytes are flowing again: the job is no longer waiting for the network.
function networkBack(ctx) {
  ctx.offlineSince = 0;
  if (ctx.waiting) {
    ctx.waiting = false;
    ctx.emit(snapshot(ctx));
  }
}

// One segment, retried from its own offset. Bytes are accounted only after
// fs.write resolved, so a pause can never lose or duplicate a byte.
async function fetchSegment(ctx, segment) {
  while (ctx.phase === 'running' && !ctx.halt && segment.written < segment.length) {
    let res = null;
    segment.shed = false;
    try {
      res = await openRange(ctx, segment);
      segment.t0 = 0; // this request's own speed is measured from its first byte
      for await (const chunk of res.stream) {
        if (ctx.phase !== 'running' || ctx.halt) break;
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        const at = segment.start + segment.written;
        const room = segment.length - segment.written;
        // More than the part holds is only fine when a split shortened the part after this request opened:
        // keep its own bytes, drop the rest (another connection fetches them) and close this response.
        if(buffer.length>room&&!(segment.end<res.rangeEnd))throw fatal('download-size-mismatch');
        const slice = buffer.length>room?buffer.subarray(0,room):buffer;
        if (!segment.t0) {
          segment.t0 = Date.now();
          segment.b0 = segment.written;
        }
        // A request that brought real data proves the network is back (a few bytes then a reset do not).
        if (segment.attempts && segment.written - segment.b0 >= 65536) segment.attempts = 0;
        if (ctx.waiting && segment.written > segment.b0) networkBack(ctx);
        segment.pending = slice.length; // a split never cuts inside bytes still being written
        try {
          await writeAll(ctx.handle,slice,at);
          segment.written += slice.length;
        } finally {
          segment.pending = 0;
        }
        ctx.meter.add(slice.length);
        if (segment.written >= segment.length) break;
      }
      if (ctx.phase !== 'running' || ctx.halt) return;
      if (segment.written < segment.length) throw new Error('download-stream-ended');
      return;
    } catch (err) {
      if (ctx.phase !== 'running' || ctx.halt) return;
      if (segment.shed) {
        // Made room for the page on this host: bytes kept, ask for a slot again (it waits while the page is busy).
        segment.shed = false;
        continue;
      }
      if (!isTransient(err)) throw err;
      segment.attempts += 1;
      if(res){res.close();res=null}
      if (segment.attempts > ctx.o.retries) {
        if (!isNetworkError(err)) throw err;
        await waitForNetwork(ctx, err, segment.attempts - ctx.o.retries - 1);
        continue;
      }
      const until=Date.now()+retryDelay(err,segment.attempts-1,Math.random,ctx.o.retryBackoffMs);
      while(ctx.phase==='running'&&Date.now()<until)await sleep(Math.min(100,until-Date.now()));
    } finally {
      if (res) {
        try {
          res.close();
        } catch {}
      }
    }
  }
}

// A server without ranges (or a file too small to split): one stream, still
// written into the temp file, still renamed only when the size checks out.
async function singleStream(ctx, body) {
 const {httpError}=require('./retry'),{validatorOf,parseContentRange}=require('./ranges'),{preallocate}=require('./windows');
 const cap=ctx.o.maxSingleStreamBytes;
 if(!Number.isSafeInteger(cap)||cap<=0)throw fatal('download-size-limit');
 ctx.single={written:0};
 for(let attempt=0;;attempt++){
  let res=body;body=null;
  try{
   if(!res)res=await openRequest(ctx,{...ctx.headers});
   if(res.status!==200&&res.status!==206)throw httpError(res.status,res.headers);
   const range=res.status===206?parseContentRange(res.headers['content-range']):null;
   if(res.status===206&&(!range||range.start!==0||range.end+1!==range.total))throw fatal('download-range-mismatch');
   if(String(res.headers['content-encoding']||'identity').toLowerCase()!=='identity')throw fatal('download-encoding');
   const validator=validatorOf(res.headers);if(ctx.validator?.etag&&validator.etag!==ctx.validator.etag)throw fatal('download-file-changed');
   const declared=Number(res.headers['content-length']||0);
   if(!Number.isSafeInteger(declared)||declared<0)throw fatal('download-size-mismatch');
   if(Math.max(declared,ctx.total)>cap)throw fatal('download-size-limit');
   if(declared&&ctx.total&&declared!==ctx.total)throw fatal('download-size-changed');
   if(declared)ctx.total=declared;
   ctx.single.written=0;await ctx.handle.truncate(0);if(ctx.total)await preallocate(ctx.handle,ctx.total,ctx.temp);
   for await(const chunk of res.stream){
    if(ctx.phase!=='running')return;
    const buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    if(buffer.length>cap-ctx.single.written)throw fatal('download-size-limit');
    if(ctx.total&&ctx.single.written+buffer.length>ctx.total)throw fatal('download-size-mismatch');
    await writeAll(ctx.handle,buffer,ctx.single.written);ctx.single.written+=buffer.length;ctx.meter.add(buffer.length);
    if(ctx.waiting)networkBack(ctx);if(attempt&&ctx.single.written>=65536)attempt=0; // the network is back
   }
   if(ctx.phase!=='running')return;
   if(ctx.total&&ctx.single.written<ctx.total)throw new Error('download-stream-ended');
   await ctx.handle.sync();await closeTemp(ctx);
   await require('./state').publish(ctx);return;
  }catch(error){
   if(ctx.phase!=='running')return;
   if(!ctx.handle||!isTransient(error))throw error;
   if(res){res.close();res=null}
   // No ranges: the bytes so far cannot be continued, the next stream starts from zero; the item says so at once
   // (the count drops to zero instead of a row frozen at the old percentage, audit 2026-12-06). A line that keeps
   // dropping restarts at most noRangeRestarts times, then the job fails (Retry, nothing to resume).
   if(ctx.single.written>0){
    ctx.restarted='no-range';ctx.single.written=0;ctx.singleDrops=(ctx.singleDrops||0)+1;
    try{await ctx.handle.truncate(0)}catch{}
    ctx.emit(snapshot(ctx));
    if(ctx.singleDrops>ctx.o.noRangeRestarts)throw Object.assign(fatal('download-no-resume'),{cause:error});
   }
   if(attempt>=ctx.o.retries){if(!isNetworkError(error))throw error;await waitForNetwork(ctx,error,attempt-ctx.o.retries);if(ctx.phase!=='running')return;continue}
   const until=Date.now()+retryDelay(error,attempt,Math.random,ctx.o.retryBackoffMs);
   while(ctx.phase==='running'&&Date.now()<until)await sleep(Math.min(100,until-Date.now()));
   if(ctx.phase!=='running')return;
  }finally{if(res)res.close()}
 }
}

module.exports = { fetchSegment, singleStream, waitForNetwork, networkBack };
