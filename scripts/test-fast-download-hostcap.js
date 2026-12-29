'use strict';
// Per-site connection cap 8, without starving the page. Chromium's socket pool opens at most 6 HTTP/1.1 sockets per
// host and the page shares them with KINAN's fast engine (both go through the session), so while a page of the
// session sends a request to the host a download is using, that download drops to 4 connections (the page keeps 2)
// at once, keeps every byte it wrote, and goes back to 8 when the page has been quiet for a while.
//   node scripts/test-fast-download-hostcap.js
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {createFastDownload,createNodeRequest,createLimiter}=require('../electron/fast-download');
const {makePayload,withTempDir,fileIn,createReporter}=require('./fast-download-test-server.js');
const reporter=createReporter('KINAN fast download — per-site cap 8 and room for the page');
const MiB=1048576,payload=makePayload(16*MiB);
function origin(rate){
 const st={open:0,peak:0,ranges:0};
 const server=http.createServer((req,res)=>{
  const m=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],payload.length-1):payload.length-1;
  if(m&&end>start)st.ranges++;st.open++;st.peak=Math.max(st.peak,st.open);res.on('close',()=>{st.open--});
  res.writeHead(m?206:200,{'content-length':end-start+1,etag:'"h"','accept-ranges':'bytes',...(m?{'content-range':`bytes ${start}-${end}/${payload.length}`}:{})});
  let at=start;const began=Date.now();
  const pump=()=>{if(res.destroyed)return;while(at<=end){const allowed=(Date.now()-began)/1000*rate-(at-start);if(allowed<16384&&end-at+1>allowed)return void setTimeout(pump,5);const next=Math.min(end+1,at+16384);res.write(payload.subarray(at,next));at=next}res.end()};pump();
 });
 return new Promise(r=>server.listen(0,'127.0.0.1',()=>r({st,host:'127.0.0.1:'+server.address().port,url:`http://127.0.0.1:${server.address().port}/f.bin`,close:()=>new Promise(d=>{server.closeAllConnections?.();server.close(d)})})));
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=5000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return true;await wait(10)}return false}
(async()=>{
 await reporter.test('the browser\'s shared limiter allows 8 connections per site (16 per job stays the ceiling)',()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','electron','downloads-controller.js'),'utf8');
  assert.match(src,/createLimiter\(\s*12\s*,\s*\{[^}]*perHost:\s*8/,'downloads-controller.js: createLimiter(12,{perHost:8,...})');
  assert.equal(require('../electron/fast-download').DEFAULTS.maxConnections,16);
 });
 await reporter.test('a page request on the download\'s site is seen (non-blocking onSendHeaders) and makes room',()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','electron','downloads-controller.js'),'utf8');
  assert.match(src,/webRequest\.onSendHeaders\(\{urls:\['http:\/\/\*\/\*','https:\/\/\*\/\*'\]\},details=>\{[^\n]*webContentsId[^\n]*yieldHost\(/,'onSendHeaders listener (no callback) that calls connectionLimiter.yieldHost for page requests');
 });
 await reporter.test('8 connections on one site; a page request there drops it to 4 at once, no byte or retry lost, then back up',async()=>{
  const o=await origin(1.5*MiB);
  try{await withTempDir(async dir=>{
   const limiter=createLimiter(12,{perHost:8,pageReserve:2,yieldMs:600});
   assert.equal(typeof limiter.yieldHost,'function','limiter.yieldHost(host) exists');
   const dest=fileIn(dir,'cap8.bin');
   // retries:0 - a shed connection must not count as a failed attempt, or the job would fail here.
   const job=createFastDownload({url:o.url,dest,request:createNodeRequest(),limiter,connections:8,sizePerConnection:MiB,retries:0});
   const run=job.start();
   assert.ok(await until(()=>o.st.open>=8),'8 connections open on the site (saw '+o.st.peak+')');
   const before=job.snapshot().received;
   limiter.yieldHost(o.host);
   assert.ok(await until(()=>o.st.open<=4,400),'down to 4 within 400 ms (open '+o.st.open+')');
   let over=0;const watch=setInterval(()=>{if(o.st.open>4)over++},20);await wait(350);clearInterval(watch);
   assert.equal(over,0,'stays at 4 or less while the page is active');
   assert.ok(job.snapshot().received>=before,'no written byte dropped');
   assert.ok(await until(()=>o.st.open>=6,3000),'back above 4 after the page went quiet (open '+o.st.open+')');
   await run;assert.equal(job.phase,'done');assert.ok(fs.readFileSync(dest).equals(payload),'file intact');
  })}finally{await o.close()}
 });
 await reporter.test('yielding a host the download does not use changes nothing',async()=>{
  const limiter=createLimiter(12,{perHost:8,pageReserve:2,yieldMs:200});
  for(let i=0;i<8;i++)await limiter.acquire('a:1');
  limiter.yieldHost('b:2');let ninth=false;limiter.acquire('a:1').then(()=>{ninth=true});await wait(20);assert.equal(ninth,false,'cap 8 still holds');
  limiter.release('a:1');await wait(5);assert.equal(ninth,true);
 });
 reporter.finish();
})().catch(e=>{process.stderr.write('test runner crashed: '+(e&&e.stack)+'\n');process.exitCode=1});
