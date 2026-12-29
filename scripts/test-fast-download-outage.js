'use strict';
// Internet drop mid-download: no segment fails the job. After its quick retries a connection waits for the network
// (growing pause, woken at once by job.wake() - KINAN calls it on power resume - or when isOnline() turns true again),
// the item says "waiting for connection", and the job continues from the bytes already written, for as long as
// offlineWaitMs (default 30 minutes) without anyone pressing anything. Longer than that it stops as resumable.
//   node scripts/test-fast-download-outage.js        KINAN_OUTAGE_MS=180000 for a 3-minute outage by hand
//   KINAN_SLOW_REFUSE_MS=2000 node scripts/test-fast-download-outage.js   Windows-like slow connection refusal
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {createFastDownload,createNodeRequest:nodeRequest,DEFAULTS}=require('../electron/fast-download');
// KINAN_SLOW_REFUSE_MS=2000 reproduces Windows on any system: a connect to a closed localhost port is refused only
// after that long (and connects if the port opens meanwhile). This made the old fixed-time waits fail about 1 in 3.
const net=require('node:net');
function createNodeRequest(){const real=nodeRequest(),slow=Number(process.env.KINAN_SLOW_REFUSE_MS)||0;if(!slow)return real;
 return (url,o)=>{let inner=null,aborted=false;const u=new URL(url);
  const promise=new Promise((resolve,reject)=>{const go=()=>{if(aborted)return reject(new Error('download-aborted'));inner=real(url,o);inner.promise.then(resolve,reject)};
   const end=Date.now()+slow;const knock=()=>{const s=net.connect(+u.port,u.hostname);s.once('connect',()=>{s.destroy();go()});s.once('error',()=>Date.now()>=end?go():setTimeout(knock,250))};knock()});
  return {promise,abort(){aborted=true;inner?.abort()}}}}
const retry=require('../electron/fast-download/retry');
const {makePayload,withTempDir,fileIn,createReporter}=require('./fast-download-test-server.js');
const reporter=createReporter('KINAN fast download — internet drop and return');
const MiB=1048576,payload=makePayload(8*MiB+77);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// A real Node transport that also counts requests still connecting. How long a refused connect takes depends on the
// system (Linux refuses a closed localhost port at once, Windows retries the SYN for about 2 s before ECONNREFUSED), so
// the tests wait for states, never for a fixed time that only holds on a fast-refusing system.
function countingRequest(){const real=createNodeRequest();const t={opening:0,request(url,o){const r=real(url,o);t.opening++;
 let done=false;const settle=()=>{if(!done){done=true;t.opening--}};r.promise.then(settle,settle);return r}};return t}
async function until(fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return true;await wait(10)}return false}
// A throttled origin that can drop off the network: down() closes every socket and stops listening (connection
// refused, like a dead link), up() listens again on the same port.
async function flaky(rate=2*MiB){
 const st={requests:0,served:0,afterUp:0,isUp:true,ranges:[]};const sockets=new Set();
 const handler=(req,res)=>{
  st.requests++;const m=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],payload.length-1):payload.length-1;
  if(m&&end>start)st.ranges.push({start,end,afterUp:st.downs>0});
  res.writeHead(m?206:200,{'content-length':end-start+1,etag:'"o"','accept-ranges':'bytes',...(m?{'content-range':`bytes ${start}-${end}/${payload.length}`}:{})});
  let at=start;const began=Date.now();
  const pump=()=>{if(res.destroyed)return;while(at<=end){const allowed=(Date.now()-began)/1000*rate-(at-start);if(allowed<16384&&end-at+1>allowed)return void setTimeout(pump,5);const next=Math.min(end+1,at+16384);res.write(payload.subarray(at,next));st.served+=next-at;if(st.downs)st.afterUp+=next-at;at=next}res.end()};pump();
 };
 st.downs=0;let server=http.createServer(handler);server.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 return {st,url:`http://127.0.0.1:${port}/f.bin`,
  down(){st.isUp=false;st.downs++;server.close();for(const s of sockets)s.destroy()},
  up(){return new Promise(r=>{server=http.createServer(handler);server.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s))});server.listen(port,'127.0.0.1',()=>{st.isUp=true;r()})})},
  close(){for(const s of sockets)s.destroy();return new Promise(d=>server.close(()=>d()))}};
}
(async()=>{
 await reporter.test('connection-level failures (refused, no DNS, unreachable, Chromium net:: errors) count as network loss, not as a broken file',()=>{
  assert.equal(typeof retry.isNetworkError,'function','retry.isNetworkError exists');
  for(const code of ['ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ENETUNREACH','EHOSTUNREACH','ECONNRESET','ETIMEDOUT'])assert.ok(retry.isTransient(Object.assign(new Error('x'),{code}))&&retry.isNetworkError(Object.assign(new Error('x'),{code})),code);
  for(const m of ['net::ERR_INTERNET_DISCONNECTED','net::ERR_NETWORK_CHANGED','net::ERR_NAME_NOT_RESOLVED','net::ERR_CONNECTION_REFUSED','net::ERR_ADDRESS_UNREACHABLE','net::ERR_CONNECTION_TIMED_OUT','net::ERR_NETWORK_IO_SUSPENDED'])assert.ok(retry.isTransient(new Error(m))&&retry.isNetworkError(new Error(m)),m);
  // A body cut short (connection closed or reset mid-file) is a lost connection, not a broken file: retry and keep the bytes.
  for(const m of ['net::ERR_CONTENT_LENGTH_MISMATCH','net::ERR_INCOMPLETE_CHUNKED_ENCODING','net::ERR_CONNECTION_CLOSED','net::ERR_CONNECTION_RESET','net::ERR_CONNECTION_ABORTED','net::ERR_EMPTY_RESPONSE','net::ERR_NETWORK_CHANGED','net::ERR_INTERNET_DISCONNECTED'])assert.ok(retry.isTransient(new Error(m)),m+' is transient');
  for(const m of ['download-http-404','net::ERR_ACCESS_DENIED','net::ERR_INVALID_RESPONSE','download-size-mismatch'])assert.ok(!retry.isTransient(new Error(m)),m+' stays permanent');
  assert.ok(!retry.isNetworkError(retry.httpError(503,{})),'a server answer is not network loss');
  assert.ok(DEFAULTS.offlineWaitMs>=10*60000,'waits at least 10 minutes for the network by default (is '+DEFAULTS.offlineWaitMs+')');
 });
 await reporter.test('bytes from another connection while one waits: the waiter asks again, it never fails the job as "offline too long"',async()=>{
  // The 1-in-3 failure (ECONNREFUSED): connection A waits for the network; connection B still had bytes buffered and
  // writes them (networkBack clears offlineSince); A then measured "offline since 0" = forever and threw its error.
  const {waitForNetwork,networkBack}=require('../electron/fast-download/transfer.js');
  const ctx={phase:'running',halt:false,waiting:false,offlineSince:0,wakes:0,o:{offlineWaitMs:60000,offlineRetryMaxMs:5000,retryBackoffMs:5000},emit(){},
   segments:[],single:null,total:0,active:new Set(),meter:{speed:0}};
  const refused=Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'),{code:'ECONNREFUSED'});
  const waiting=waitForNetwork(ctx,refused,3);await wait(150);networkBack(ctx);
  const outcome=await Promise.race([waiting.then(()=>'asks again',e=>'failed: '+e.message),wait(1500).then(()=>'still waiting')]);
  assert.equal(outcome,'asks again');
 });
 await reporter.test('internet drops mid-download: the job waits, says so, and continues from the written bytes',async()=>{
  const o=await flaky();const outage=Number(process.env.KINAN_OUTAGE_MS)||3000;
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'drop.bin');let waited=false,failedSeen=false;
   const job=createFastDownload({url:o.url,dest,request:createNodeRequest(),connections:4,sizePerConnection:MiB,retries:2,retryBackoffMs:20,timeoutMs:2000,progressIntervalMs:20,
    onProgress:s=>{if(s.waiting==='network')waited=true;if(s.phase==='failed')failedSeen=true}});
   const run=job.start();
   assert.ok(await until(()=>job.snapshot().received>=2*MiB),'2 MiB in before the drop');
   // The quick retries come first (3 attempts, each up to the connect/timeout time of the system), then "waiting".
   o.down();assert.ok(await until(()=>waited,20000),'the item showed "waiting for connection"');
   await wait(outage);const atReturn=job.snapshot().received;
   assert.equal(job.phase,'running','still running after '+outage+' ms offline (not failed)');
   assert.ok(waited,'the item showed "waiting for connection"');
   await o.up();await run;
   assert.equal(job.phase,'done');assert.equal(failedSeen,false);assert.ok(fs.readFileSync(dest).equals(payload),'file intact');
   assert.ok(o.st.afterUp<=payload.length-atReturn+64*1024,'after the network came back only the missing bytes were fetched ('+o.st.afterUp+' of '+(payload.length-atReturn)+')');
   assert.equal(job.snapshot().waiting||null,null,'no longer waiting');
  })}finally{await o.close()}
 });
 await reporter.test('offline (isOnline false): no requests at all; back online + wake(): continues at once, not after the long pause',async()=>{
  const o=await flaky();let online=true;
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'wake.bin');
   const transport=countingRequest();
   const job=createFastDownload({url:o.url,dest,request:transport.request,connections:4,sizePerConnection:MiB,retries:0,retryBackoffMs:4000,timeoutMs:2000,progressIntervalMs:20,isOnline:()=>online});
   assert.equal(typeof job.wake,'function','job.wake() exists');
   const run=job.start();assert.ok(await until(()=>job.snapshot().received>=2*MiB));
   online=false;o.down();assert.ok(await until(()=>job.snapshot().waiting==='network',15000),'waiting');
   // Requests opened before the drop may still be connecting (Windows: ~2 s to be refused); a server that is back by
   // then would rightly answer them. Count from the moment none is left, so only a request opened while offline counts.
   assert.ok(await until(()=>transport.opening===0,15000),'requests from before the drop settled');
   await wait(300);const quiet=o.st.requests;await o.up();await wait(700);
   assert.equal(o.st.requests,quiet,'no request while the system says offline');
   online=true;const t=Date.now();job.wake();
   assert.ok(await until(()=>o.st.requests>quiet,1500),'asked again within '+(Date.now()-t)+' ms of wake()');
   await run;assert.ok(fs.readFileSync(dest).equals(payload));
  })}finally{await o.close()}
 });
 await reporter.test('system offline (isOnline false): no connection opens a request at all - first request, quick retries and work stealing included',async()=>{
  const o=await flaky(16*MiB);let online=false;
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'offline-start.bin');
   const job=createFastDownload({url:o.url,dest,request:createNodeRequest(),connections:4,sizePerConnection:MiB,retries:3,retryBackoffMs:20,timeoutMs:2000,progressIntervalMs:20,isOnline:()=>online});
   const run=job.start();
   assert.ok(await until(()=>job.snapshot().waiting==='network',5000),'waits for the network without asking');
   await wait(400);assert.equal(o.st.requests,0,'no request while the system says offline');
   online=true;job.wake();await run;assert.ok(fs.readFileSync(dest).equals(payload));
  })}finally{await o.close()}
 });
 await reporter.test('network down before the start: the first request waits too',async()=>{
  const o=await flaky(16*MiB);
  try{await withTempDir(async dir=>{
   o.down();const dest=fileIn(dir,'start.bin');
   const run=createFastDownload({url:o.url,dest,request:createNodeRequest(),retries:1,retryBackoffMs:20,timeoutMs:2000}).start();
   await wait(1200);await o.up();await run;assert.ok(fs.readFileSync(dest).equals(payload));
  })}finally{await o.close()}
 });
 await reporter.test('offline longer than offlineWaitMs: stops as resumable (bytes and manifest kept), resume finishes the file',async()=>{
  const o=await flaky();
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'long.bin');
   const job=createFastDownload({url:o.url,dest,request:createNodeRequest(),connections:4,sizePerConnection:MiB,retries:1,retryBackoffMs:20,timeoutMs:2000,offlineWaitMs:600});
   const run=job.start();assert.ok(await until(()=>job.snapshot().received>=MiB));
   o.down();await assert.rejects(run);
   assert.equal(job.phase,'failed');assert.ok(fs.existsSync(dest+'.kinanpart'),'bytes kept');assert.ok(fs.existsSync(dest+'.kinanpart.json'),'manifest kept');
   await o.up();await createFastDownload({url:o.url,dest,request:createNodeRequest(),resumeExisting:true}).start();
   assert.ok(fs.readFileSync(dest).equals(payload));
  })}finally{await o.close()}
 });
 await reporter.test('the list shows "waiting for connection" in Arabic and English',()=>{
  const root=path.join(__dirname,'..');
  const ctl=fs.readFileSync(path.join(root,'electron','downloads-controller.js'),'utf8');assert.match(ctl,/record\.waiting=/,'controller copies the job\'s waiting state onto the record');
  assert.match(ctl,/isOnline:/,'controller passes isOnline to the engine');assert.match(ctl,/powerMonitor/,'controller wakes waiting jobs on power resume');
  const ui=require('./ui-source.js').partSource('app-managers.js');assert.match(ui,/downloadWaitingNetwork/,'downloadDetail shows it');
  const i18n=fs.readFileSync(path.join(root,'ui','i18n.js'),'utf8');const hits=i18n.match(/downloadWaitingNetwork["']?\s*:\s*["']([^"']+)["']/g)||[];
  assert.equal(hits.length,2,'one Arabic and one English definition');const ar=/[\u0600-\u06FF]/;assert.ok(hits.some(h=>ar.test(h)&&!/:\s*["'][^"']*[A-Za-z]/.test(h)),'Arabic text without Latin letters');
 });
 reporter.finish();
})().catch(e=>{process.stderr.write('test runner crashed: '+(e&&e.stack)+'\n');process.exitCode=1});
