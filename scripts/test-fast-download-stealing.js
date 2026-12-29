'use strict';
// IDM-style dynamic segmentation: a connection that finishes its part takes the second half of the largest part
// still left (work stealing), so one slow connection cannot hold the whole file back; a job may start with a few
// connections and add more while the speed keeps rising, never above its own cap or the per-host cap.
//   node scripts/test-fast-download-stealing.js
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs');
const {createFastDownload,createNodeRequest,createLimiter}=require('../electron/fast-download');
const {makePayload,withTempDir,fileIn,createReporter}=require('./fast-download-test-server.js');
const reporter=createReporter('KINAN fast download — work stealing and ramp-up');
const MiB=1048576,payload=makePayload(4*MiB+333);
// rateFor(start, n) -> bytes per second for the n-th ranged request starting at `start` (0 = unthrottled).
function origin(rateFor){
 const st={ranges:[],open:0,peak:0,timeline:[]};const t0=Date.now();
 const server=http.createServer((req,res)=>{
  const m=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],payload.length-1):payload.length-1;
  const part=m&&end>start,n=st.ranges.length;if(part)st.ranges.push({start,end}); // the 1-byte probe is not a part
  st.open++;st.peak=Math.max(st.peak,st.open);st.timeline.push({at:Date.now()-t0,open:st.open});res.on('close',()=>{st.open--});
  res.writeHead(m?206:200,{'content-length':end-start+1,'content-type':'application/octet-stream',etag:'"s"','accept-ranges':'bytes',...(m?{'content-range':`bytes ${start}-${end}/${payload.length}`}:{})});
  const rate=part?rateFor(start,n):0;if(!rate)return res.end(payload.subarray(start,end+1));
  let at=start;const began=Date.now(),piece=16384;
  const pump=()=>{if(res.destroyed)return;while(at<=end){const allowed=(Date.now()-began)/1000*rate-(at-start);if(allowed<Math.min(piece,end-at+1))return void setTimeout(pump,5);const next=Math.min(end+1,at+piece);res.write(payload.subarray(at,next));at=next}res.end()};pump();
 });
 return new Promise(r=>server.listen(0,'127.0.0.1',()=>r({st,url:`http://127.0.0.1:${server.address().port}/f.bin`,close:()=>new Promise(d=>{server.closeAllConnections?.();server.close(d)})})));
}
const request=createNodeRequest();
(async()=>{
 await reporter.test('one slow connection: the idle ones split its part and the file finishes far sooner',async()=>{
  // Four 1 MiB parts; the first one crawls at 128 KiB/s (8 s alone), every other request is fast.
  const o=await origin((start,n)=>n===0?128*1024:2*MiB);
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'slow.bin'),t=Date.now();
   await createFastDownload({url:o.url,dest,request,connections:4,sizePerConnection:MiB,minSegmentBytes:256*1024}).start();
   const ms=Date.now()-t;assert.ok(fs.readFileSync(dest).equals(payload),'file intact');
   const firstWave=o.st.ranges.slice(0,4).map(r=>r.start);
   assert.ok(o.st.ranges.some(r=>!firstWave.includes(r.start)),'a part was split and its second half fetched by another connection');
   assert.ok(ms<4000,`finished in ${ms} ms (a static split waits ~8 s for the slow part)`);
  })}finally{await o.close()}
 });
 await reporter.test('stealing never opens more connections than the job and per-host caps allow',async()=>{
  const o=await origin(()=>1*MiB);
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'cap.bin');
   await createFastDownload({url:o.url,dest,request,limiter:createLimiter(12,{perHost:3}),connections:8,sizePerConnection:256*1024,minSegmentBytes:128*1024}).start();
   assert.ok(fs.readFileSync(dest).equals(payload));assert.ok(o.st.peak<=3,`peak ${o.st.peak} <= 3`);
   assert.ok(o.st.ranges.slice(0,3).every(r=>r.end-r.start+1>=Math.floor(payload.length/3)-1),'the first parts are planned for the connections the host allows, not 8 parts queued behind 3 slots');
  })}finally{await o.close()}
 });
 await reporter.test('pause during a split and resume: exact file',async()=>{
  const o=await origin((start,n)=>n===0?96*1024:512*1024);
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'pause.bin'),job=createFastDownload({url:o.url,dest,request,connections:3,sizePerConnection:MiB,minSegmentBytes:256*1024,persistent:false});
   const run=job.start();for(const until=Date.now()+10000;o.st.ranges.length<=3&&Date.now()<until;)await new Promise(r=>setTimeout(r,10));
   assert.ok(o.st.ranges.length>3,'a split happened before the pause');
   job.pause();await run;assert.equal(job.phase,'paused');
   await job.resume();assert.equal(job.phase,'done');assert.ok(fs.readFileSync(dest).equals(payload),'file intact after split + pause + resume');
  })}finally{await o.close()}
 });
 await reporter.test('ramp-up: starts with the initial connections and adds more while the speed rises',async()=>{
  const o=await origin(()=>512*1024);
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'ramp.bin');
   await createFastDownload({url:o.url,dest,request,connections:4,initialConnections:1,rampIntervalMs:300,sizePerConnection:256*1024,minSegmentBytes:128*1024}).start();
   assert.ok(fs.readFileSync(dest).equals(payload));
   const early=o.st.timeline.filter(x=>x.at<150);assert.ok(early.every(x=>x.open<=2),'only the probe and one part at first');
   assert.ok(o.st.peak>=3&&o.st.peak<=4,`grew to ${o.st.peak} connections (cap 4)`);
  })}finally{await o.close()}
 });
 reporter.finish();
})().catch(e=>{process.stderr.write('test runner crashed: '+(e&&e.stack)+'\n');process.exitCode=1});
