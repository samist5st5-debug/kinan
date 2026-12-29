'use strict';
// Audit 2026-12-06: a server without ranges (no Accept-Ranges, no 206) loses the connection mid-file. The row stayed
// «downloading 6%» for good with a 5 MB .kinanpart left behind. A stream that cannot be continued now says so at once
// (the bytes count drops to zero: it will start over), restarts from zero a bounded number of times, and when it
// still cannot finish it fails as «interrupted» with Retry (not resumable) and removes its .kinanpart.
// Run: node scripts/download-no-range-drop-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const fd=require('../electron/fast-download');
const {createFastItem}=require('../electron/fast-download/browser');
const SIZE=5477152,CUT=Math.floor(SIZE*0.06);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-norange-'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=15000){const end=Date.now()+ms;while(Date.now()<end){const x=fn();if(x)return x;await delay(20)}throw Error('timed out: '+label)}
function origin(behaviour){
 let n=0;const server=http.createServer((req,res)=>{n++;behaviour(n,req,res)});
 return new Promise(r=>server.listen(0,'127.0.0.1',()=>r({url:'http://127.0.0.1:'+server.address().port+'/setup.exe',close:()=>new Promise(c=>{server.closeAllConnections?.();server.close(c)}),count:()=>n})));
}
const head=res=>res.writeHead(200,{'content-type':'application/octet-stream','content-length':SIZE});
const opts={request:fd.createNodeRequest(),retries:1,retryBackoffMs:50,timeoutMs:800,offlineWaitMs:1500,offlineRetryMaxMs:200,isOnline:()=>true,progressIntervalMs:50};
const leftovers=dest=>['.kinanpart','.kinanpart.json'].filter(s=>fs.existsSync(dest+s));
(async()=>{
 // 1. 6% then the connection drops, and the server cannot be reached again.
 {const o=await origin((n,req,res)=>{if(n===1){head(res);res.write(Buffer.alloc(CUT));setTimeout(()=>res.socket.destroy(),400);return}res.socket.destroy()});
  const dest=path.join(tmp,'drop.exe');const seen=[];
  const item=createFastItem({...opts,url:o.url,dest,filename:'drop.exe',total:SIZE,onProgress:s=>seen.push(s.received)});
  let status=null;item.on('done',(_e,s)=>{status=s});item.begin();
  await until(()=>item.getReceivedBytes()>=CUT,'6% arrived');
  await until(()=>item.getReceivedBytes()===0,'after the drop the row no longer claims 6% (it starts over)',3000);
  await until(()=>status,'the download ends instead of staying «downloading» forever');
  assert.equal(status,'interrupted');assert.equal(item.getState(),'interrupted');
  assert.equal(item.canResume(),false,'nothing to resume: the list offers Retry, not Resume');
  assert.deepEqual(leftovers(dest),[],'no .kinanpart left behind');
  await o.close();}
 // 2. A flaky line: every reconnect brings a little then drops again. Restarting from zero must not loop forever.
 {const o=await origin((n,req,res)=>{head(res);res.write(Buffer.alloc(n===1?CUT:200*1024));setTimeout(()=>res.socket.destroy(),30)});
  const dest=path.join(tmp,'flaky.exe');
  const item=createFastItem({...opts,url:o.url,dest,filename:'flaky.exe',total:SIZE});
  let status=null;item.on('done',(_e,s)=>{status=s});item.begin();
  await until(()=>status,'a stream that keeps dropping gives up after a few restarts',20000);
  assert.equal(status,'interrupted');assert.equal(item.canResume(),false);
  assert.ok(o.count()<=8,'bounded restarts ('+o.count()+' requests)');
  assert.deepEqual(leftovers(dest),[],'no .kinanpart left behind');
  await o.close();}
 // 3. A drop with the server back at once still restarts from zero and completes (the existing behaviour stays).
 {const o=await origin((n,req,res)=>{head(res);if(n===1){res.write(Buffer.alloc(CUT));setTimeout(()=>res.socket.destroy(),30);return}res.end(Buffer.alloc(SIZE,1))});
  const dest=path.join(tmp,'back.exe');
  const job=fd.createFastDownload({...opts,url:o.url,dest});await job.start();
  assert.equal(job.phase,'done');assert.equal(fs.statSync(dest).size,SIZE);assert.equal(job.snapshot().restarted,'no-range');
  assert.deepEqual(leftovers(dest),[]);await o.close();}
 // 4. Bytes had arrived (then were dropped to start over): the controller must not treat it as «could not start».
 {const ctl=fs.readFileSync(path.join(__dirname,'..','electron','downloads-controller.js'),'utf8');
  assert.match(ctl,/!item\.getReceivedBytes\(\)&&item\.snapshot\?\.\(\)\.restarted!=='no-range'&&/,'a restarted stream is not handed to the could-not-start fallback');}
 console.log('PASS download no-range drop: a stream that cannot resume drops to zero, restarts a bounded number of times, then ends «interrupted» with Retry and no .kinanpart.');
 process.exit(0);
})().catch(e=>{console.error('FAIL download no-range drop:',e.message);process.exit(1)});
