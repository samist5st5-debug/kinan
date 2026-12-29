'use strict';
// Resume in every case: pause/resume, quit or crash or sleep mid-download (manifest), a file that changed on the
// server, a server without ranges, a link that expired. Chrome's rule: resume with If-Range = strong ETag, else
// Last-Modified; a 200 instead of 206 or a changed validator starts over from zero cleanly; the final name only ever
// holds the complete, size-checked file.
//   node scripts/test-fast-download-restart.js
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),child=require('node:child_process');
const {createFastDownload,createNodeRequest}=require('../electron/fast-download');
const {withTempDir,fileIn,createReporter}=require('./fast-download-test-server.js');
const {createOrigin,MiB}=require('./fast-download-origin.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return true;await wait(10)}return false}
const base={request:createNodeRequest(),connections:4,sizePerConnection:MiB,progressIntervalMs:20,retryBackoffMs:20,timeoutMs:3000};

if(process.argv[2]==='worker'){
 // A KINAN that gets killed: downloads until the parent SIGKILLs it (no suspend, no clean exit).
 const job=createFastDownload({...base,url:process.argv[3],dest:process.argv[4],onProgress:s=>process.send?.({received:s.received})});
 job.start().catch(()=>{});
}else{
const reporter=createReporter('KINAN fast download — resume in every case');
(async()=>{
 await reporter.test('pause then resume continues from the written bytes (nothing fetched twice)',async()=>{
  const o=await createOrigin();
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'pause.bin'),job=createFastDownload({...base,url:o.url,dest});
   const run=job.start();assert.ok(await until(()=>job.snapshot().received>=3*MiB));
   job.pause();await run;assert.equal(job.phase,'paused');const kept=job.snapshot().received;await wait(200);const servedAtPause=o.st.served; // in-flight bytes the server already sent are not counted as re-sent
   assert.ok(fs.existsSync(dest+'.kinanpart')&&!fs.existsSync(dest),'only the temp file exists while paused');
   await job.resume();assert.equal(job.phase,'done');
   assert.ok(fs.readFileSync(dest).equals(o.bytes()),'exact file');
   const after=o.st.served-servedAtPause;assert.ok(after<=o.size-kept,'after resume only the missing bytes were sent ('+after+' <= '+(o.size-kept)+')');
  })}finally{await o.close()}
 });

 // Quit, crash or sleep: the process dies mid-download; the next start continues from the manifest.
 async function killMidway(o,dest){
  const p=child.fork(__filename,['worker',o.url,dest],{stdio:['ignore','ignore','inherit','ipc']});let got=0,gone=false;p.on('message',m=>{got=m.received});
  const exited=new Promise(r=>p.once('exit',()=>{gone=true;r()}));
  const ok=await until(()=>gone||got>=2*MiB&&fs.existsSync(dest+'.kinanpart.json'),8000);
  p.kill('SIGKILL');await exited;return {ok:ok&&got>=2*MiB,got};
 }
 for(const validators of ['strong','weak','lastmod']){
  await reporter.test(`killed mid-download (${validators==='strong'?'strong ETag':validators==='weak'?'weak ETag + Last-Modified':'Last-Modified only'}): resumes from the manifest with the right If-Range`,async()=>{
   const o=await createOrigin({validators});
   try{await withTempDir(async dir=>{
    const dest=fileIn(dir,'killed.bin');const {ok}=await killMidway(o,dest);
    assert.ok(ok,'a manifest was saved while downloading');assert.equal(fs.existsSync(dest),false,'no final file after the kill');
    const manifest=JSON.parse(fs.readFileSync(dest+'.kinanpart.json','utf8'));const kept=manifest.segments.reduce((a,x)=>a+x.received,0);
    o.st.ifRange.length=0;const servedBefore=o.st.served;
    await createFastDownload({...base,url:o.url,dest,resumeExisting:true}).start();
    assert.ok(fs.readFileSync(dest).equals(o.bytes()),'exact file');assert.equal(fs.existsSync(dest+'.kinanpart.json'),false);
    assert.ok(o.st.served-servedBefore<=o.size-kept+1,'continued from the manifest ('+(o.st.served-servedBefore)+' <= '+(o.size-kept)+' bytes)');
    const want=validators==='strong'?'"v1"':new Date(Date.UTC(2026,0,1)).toUTCString();
    assert.ok(o.st.ifRange.length&&o.st.ifRange.every(x=>x===want),'If-Range '+JSON.stringify([...new Set(o.st.ifRange)])+' should be '+want+' (strong ETag, else Last-Modified; never a weak ETag)');
   })}finally{await o.close()}
  });
 }
 await reporter.test('the file changed on the server while KINAN was closed: starts over from zero, ends with the new file, says so',async()=>{
  const o=await createOrigin();
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'changed.bin');assert.ok((await killMidway(o,dest)).ok);
   o.st.version=2;let said=null;
   const job=createFastDownload({...base,url:o.url,dest,resumeExisting:true,onProgress:s=>{if(s.restarted)said=s.restarted}});
   await job.start();assert.equal(job.phase,'done');assert.ok(fs.readFileSync(dest).equals(o.bytes(2)),'exactly the new file, nothing of the old one');
   assert.equal(said,'file-changed','the item says it started over because the file changed');
  })}finally{await o.close()}
 });
 await reporter.test('the file changes mid-download (200 to If-Range): starts over cleanly instead of failing',async()=>{
  const o=await createOrigin();
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'mid.bin'),job=createFastDownload({...base,url:o.url,dest});
   const run=job.start();assert.ok(await until(()=>job.snapshot().received>=2*MiB));
   o.st.version=2;o.dropAll();await run;
   assert.equal(job.phase,'done');assert.ok(fs.readFileSync(dest).equals(o.bytes(2)),'exactly the new file');assert.equal(job.snapshot().restarted,'file-changed');
  })}finally{await o.close()}
 });
 await reporter.test('no validator at all: kept as resumable after a kill, then started over from zero (never glued)',async()=>{
  const o=await createOrigin({validators:'none'});
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'none.bin');assert.ok((await killMidway(o,dest)).ok,'a manifest is saved even without a validator, so the item is listed after a restart');
   o.st.version=2;const job=createFastDownload({...base,url:o.url,dest,resumeExisting:true});await job.start();
   assert.ok(fs.readFileSync(dest).equals(o.bytes(2)),'a whole file from zero');assert.equal(job.snapshot().restarted,'no-validator');
  })}finally{await o.close()}
 });
 await reporter.test('the server stopped allowing ranges while KINAN was closed: one stream from zero, exact file',async()=>{
  const o=await createOrigin();
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'norange.bin');assert.ok((await killMidway(o,dest)).ok);o.st.ranges=false;
   const job=createFastDownload({...base,url:o.url,dest,resumeExisting:true});await job.start();
   assert.ok(fs.readFileSync(dest).equals(o.bytes()));assert.equal(fs.existsSync(dest+'.kinanpart'),false);assert.equal(fs.existsSync(dest+'.kinanpart.json'),false);
  })}finally{await o.close()}
 });
 await reporter.test('the list says when a download started over (Arabic and English)',()=>{
  const root=path.join(__dirname,'..');const i18n=fs.readFileSync(path.join(root,'ui','i18n.js'),'utf8');
  const hits=i18n.match(/downloadRestartedChanged["']?\s*:\s*["']([^"']+)["']/g)||[];assert.equal(hits.length,2,'one Arabic and one English definition');
  assert.ok(hits.some(h=>/[\u0600-\u06FF]/.test(h)&&!/:\s*["'][^"']*[A-Za-z]/.test(h)),'Arabic without Latin letters');
  assert.match(require('./ui-source.js').partSource('app-managers.js'),/downloadRestartedChanged/);
  assert.match(fs.readFileSync(path.join(root,'electron','downloads-controller.js'),'utf8'),/record\.restarted=/);
 });

 // A server without ranges: one stream; a drop restarts it from zero (it cannot continue mid-file) and the item says so.
 await reporter.test('no range support, connection dropped mid-stream: starts over from zero, exact file, says so',async()=>{
  const o=await createOrigin({ranges:false});
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'single-drop.bin');let said=null;
   const job=createFastDownload({...base,url:o.url,dest,onProgress:s=>{if(s.restarted)said=s.restarted}});
   const run=job.start();assert.ok(await until(()=>job.snapshot().received>=2*MiB));o.dropAll();await run;
   assert.equal(job.phase,'done');assert.ok(fs.readFileSync(dest).equals(o.bytes()));assert.equal(said,'no-range','the item says it had to start over');
  })}finally{await o.close()}
 });
 await reporter.test('no range support, internet gone for a while: waits for the network, then starts over from zero',async()=>{
  const o=await createOrigin({ranges:false});
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'single-outage.bin');let waited=false;
   const job=createFastDownload({...base,url:o.url,dest,retries:1,onProgress:s=>{if(s.waiting==='network')waited=true}});
   const run=job.start();assert.ok(await until(()=>job.snapshot().received>=2*MiB));
   o.down();await wait(2000);assert.equal(job.phase,'running','still running after 2 s offline');assert.ok(waited,'showed waiting for connection');
   await o.up();await run;assert.ok(fs.readFileSync(dest).equals(o.bytes()));assert.equal(fs.existsSync(dest+'.kinanpart'),false);
  })}finally{await o.close()}
 });
 await reporter.test('the list says a no-range download started over (Arabic and English)',()=>{
  const root=path.join(__dirname,'..');const i18n=fs.readFileSync(path.join(root,'ui','i18n.js'),'utf8');
  const hits=i18n.match(/downloadRestartedNoRange["']?\s*:\s*["']([^"']+)["']/g)||[];assert.equal(hits.length,2,'one Arabic and one English definition');
  assert.ok(hits.some(h=>/[\u0600-\u06FF]/.test(h)&&!/:\s*["'][^"']*[A-Za-z]/.test(h)),'Arabic without Latin letters');
  assert.match(require('./ui-source.js').partSource('app-managers.js'),/downloadRestartedNoRange/);
 });

 // A signed link that expired (403/410 on resume): the bytes stay, the item says "link expired", and the same file
 // fetched again from the page (a fresh link) continues from them.
 await reporter.test('link expired on resume (403): bytes and manifest kept, clear error; a fresh link continues from them',async()=>{
  const o=await createOrigin();
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'expired.bin');assert.ok((await killMidway(o,dest)).ok);
   const kept=JSON.parse(fs.readFileSync(dest+'.kinanpart.json','utf8')).segments.reduce((a,x)=>a+x.received,0);
   o.st.expired=403;const job=createFastDownload({...base,url:o.url,dest,resumeExisting:true});
   await assert.rejects(job.start(),/download-link-expired/);
   assert.equal(job.snapshot().error,'download-link-expired');
   assert.ok(fs.existsSync(dest+'.kinanpart')&&fs.existsSync(dest+'.kinanpart.json'),'bytes and manifest kept');assert.equal(fs.existsSync(dest),false);
   const servedBefore=o.st.served;
   await createFastDownload({...base,url:o.base+'/g.bin?sig=fresh',dest,resumeExisting:true,adoptUrl:true}).start();
   assert.ok(fs.readFileSync(dest).equals(o.bytes()),'exact file');assert.ok(o.st.served-servedBefore<=o.size-kept+1,'continued from the kept bytes');
  })}finally{await o.close()}
 });
 await reporter.test('link expires while paused (410 on resume): bytes kept, link-expired error',async()=>{
  const o=await createOrigin();
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'gone.bin'),job=createFastDownload({...base,url:o.url,dest});
   const run=job.start();assert.ok(await until(()=>job.snapshot().received>=2*MiB));job.pause();await run;
   o.st.expired=410;await assert.rejects(job.resume(),/download-link-expired/);
   assert.ok(fs.existsSync(dest+'.kinanpart')&&fs.existsSync(dest+'.kinanpart.json'),'bytes and manifest kept');
  })}finally{await o.close()}
 });
 await reporter.test('a brand-new download refused with 403 still fails cleanly with nothing left behind',async()=>{
  const o=await createOrigin();o.st.expired=403;
  try{await withTempDir(async dir=>{
   const dest=fileIn(dir,'refused.bin');await assert.rejects(createFastDownload({...base,url:o.url,dest}).start(),/download-http-403/);
   assert.equal(fs.existsSync(dest+'.kinanpart'),false);assert.equal(fs.existsSync(dest+'.kinanpart.json'),false);
  })}finally{await o.close()}
 });
 await reporter.test('KINAN: "link expired" in the list (Arabic and English), Retry from the page adopts the kept bytes',()=>{
  const root=path.join(__dirname,'..');const i18n=fs.readFileSync(path.join(root,'ui','i18n.js'),'utf8');
  const hits=i18n.match(/downloadLinkExpired["']?\s*:\s*["']([^"']+)["']/g)||[];assert.equal(hits.length,2,'one Arabic and one English definition');
  assert.ok(hits.some(h=>/[\u0600-\u06FF]/.test(h)&&!/:\s*["'][^"']*[A-Za-z]/.test(h)),'Arabic without Latin letters');
  assert.match(require('./ui-source.js').partSource('app-managers.js'),/downloadLinkExpired/);
  const ctl=fs.readFileSync(path.join(root,'electron','downloads-controller.js'),'utf8');
  assert.match(ctl,/record\.expired=/,'the record says the link expired');assert.match(ctl,/adoptUrl:true/,'a new download of the same file adopts the kept bytes');
  assert.ok(fs.existsSync(path.join(root,'scripts','fast-download-expired-runtime.js')),'Electron runtime check exists');
 });
 reporter.finish();
})().catch(e=>{process.stderr.write('test runner crashed: '+(e&&e.stack)+'\n');process.exitCode=1});
}
