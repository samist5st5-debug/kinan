'use strict';
// Executables require an explicit Defender result even with real-time protection enabled.
 // Other files retain the real-time shortcut; a completed transfer cannot open while its scan is pending.
//   node scripts/download-defender-realtime-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const safety=require('../electron/download-safety.js');
const {createDownloadsController}=require('../electron/downloads-controller.js');
const {createFastDownload,createNodeRequest}=require('../electron/fast-download');
const {makePayload,startServer,withTempDir,fileIn,createReporter}=require('./fast-download-test-server.js');
const reporter=createReporter('KINAN downloads — Defender real-time and Mark of the Web');
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));await new Promise(r=>setTimeout(r,30))};
class Item extends EventEmitter{
 constructor(url,name,total=500){super();this.url=url;this.name=name;this.total=total;this.state='progressing';this.savePath=''}
 getFilename(){return this.name}getMimeType(){return 'application/octet-stream'}getURL(){return this.url}getURLChain(){return [this.url]}
 getTotalBytes(){return this.total}getReceivedBytes(){return this.state==='completed'?this.total:0}getSavePath(){return this.savePath}
 setSavePath(p){this.savePath=p}setSaveDialogOptions(){}isPaused(){return false}canResume(){return false}getState(){return this.state}pause(){}resume(){}cancel(){}
 complete(){fs.writeFileSync(this.savePath,'x'.repeat(this.total));this.state='completed';this.emit('done',{},'completed')}
}
function controller({realtime,privateWindow=false,downloadScan,answer=()=>Promise.resolve({response:0}),scannerReply=()=>Promise.resolve({state:'clean'})}){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-rt-'));const downloads=path.join(tmp,'Downloads');fs.mkdirSync(downloads);
 const store={downloads:[],multiDownloadAllowed:[],downloadAskLocation:false};if(downloadScan!==undefined)store.downloadScan=downloadScan;
 const page=new EventEmitter();page.id=3;page.getURL=()=>'https://site.example/page';page.getTitle=()=>'Page';page.isDestroyed=()=>false;
 const win={isDestroyed:()=>false,isFocused:()=>true,webContents:{isDestroyed:()=>false,send(){}}};
 const session={};const profile={win,tabs:[{view:{webContents:page}}],private:privateWindow,networkSession:session};
 const scans=[],marks=[];
 const scanner={scan(file){const rec=store.downloads.find(d=>d.path===file);scans.push({file,statusAtScan:rec&&rec.status});return scannerReply()}};
 const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>downloads},dialog:{showMessageBox:answer},
  forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},
  persistentSession:()=>!privateWindow,profiles:new Map([[1,profile]]),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u),
  downloadSafety:{platform:'win32',scanner,realtime:{state:()=>realtime},mark:(file,o)=>{marks.push({file,...o});return Promise.resolve(true)}}});
 const start=(url,name)=>{const item=new Item(url,name);ctl.trackDownload(session,item,page);return item};
 return {ctl,store,scans,marks,start,rows:()=>ctl.downloadList(profile),done:()=>fs.rmSync(tmp,{recursive:true,force:true})};
}
(async()=>{
 await reporter.test('a failed close retry does not approve a later attempt or checkpoint an active download',async()=>{
  let prompts=0;const c=controller({realtime:'on',answer:()=>Promise.resolve({response:++prompts===1?1:0})});
  try{
   c.start('https://fixture.example/one.bin','one.bin');
   let retryAccepted=false;
   assert.equal(c.ctl.confirmCloseWithDownloads(null,()=>{
    retryAccepted=c.ctl.confirmCloseWithDownloads(null);
    throw Error('synthetic cancelled close');
   }),false);
   await settle();
   assert.equal(retryAccepted,true);
   assert.equal(c.store.downloads.length,0);
   assert.equal(c.ctl.confirmCloseWithDownloads(null,()=>assert.fail('cancel does not retry')),false);
   await settle();assert.equal(prompts,2);
  }finally{c.done()}
 });
 await reporter.test('a failed scanner settles the completed item as unavailable',async()=>{
  const c=controller({realtime:'off',scannerReply:()=>Promise.reject(Error('synthetic scanner failure'))});
  try{
   c.start('https://fixture.example/one.bin','one.bin').complete();
   await settle();assert.equal(c.store.downloads[0].scan,'unavailable');
  }finally{c.done()}
 });
 await reporter.test('Mark of the Web on Windows: ZoneId=3 with the page and file addresses (like Chrome)',async()=>{
  const writes=[];const ok=await safety.markDownload('C:\\D\\big.exe',{url:'https://cdn.example/big.exe',referrer:'https://site.example/page',platform:'win32',read:()=>Promise.reject(new Error('none')),write:(f,t)=>{writes.push([f,t]);return Promise.resolve()}});
  assert.equal(ok,true);assert.equal(writes.length,1);assert.equal(writes[0][0],'C:\\D\\big.exe:Zone.Identifier');
  assert.equal(writes[0][1],'[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://site.example/page\r\nHostUrl=https://cdn.example/big.exe\r\n');
 });
 await reporter.test('private window: the mark without any address; non-web addresses are left out',async()=>{
  const writes=[];const write=(f,t)=>{writes.push(t);return Promise.resolve()},read=()=>Promise.reject(new Error('none'));
  await safety.markDownload('C:\\D\\a.exe',{url:'https://cdn.example/a.exe',referrer:'https://site.example/',private:true,platform:'win32',read,write});
  await safety.markDownload('C:\\D\\b.exe',{url:'blob:https://site.example/x',referrer:'file:///C:/x.html',platform:'win32',read,write});
  assert.deepEqual(writes,['[ZoneTransfer]\r\nZoneId=3\r\n','[ZoneTransfer]\r\nZoneId=3\r\n']);
 });
 await reporter.test('no Mark of the Web off Windows',async()=>{
  let wrote=false;const ok=await safety.markDownload('/tmp/a.exe',{url:'https://cdn.example/a.exe',platform:'linux',read:()=>Promise.resolve(''),write:()=>{wrote=true;return Promise.resolve()}});
  assert.equal(ok,false);assert.equal(wrote,false);
 });
 await reporter.test('real-time protection is read once, in the background, and cached',async()=>{
  let runs=0;const run=(answer)=>(_exe,_args,_o,cb)=>{runs++;setTimeout(()=>cb(null,answer,''),5)};
  const on=safety.createRealtimeProbe({platform:'win32',run:run('True\r\n')});assert.equal(on.state(),'unknown','unknown until the answer arrives');
  await on.ready;assert.equal(on.state(),'on');on.state();await on.ready;assert.equal(runs,1,'asked once');
  let clock=0,answer='True';const aging=safety.createRealtimeProbe({platform:'win32',run:(_e,_a,_o,cb)=>cb(null,answer,''),now:()=>clock,ttlMs:1000});await aging.ready;
  answer='False';assert.equal(aging.state(),'on','fresh answer is cached');clock=2000;aging.state();await new Promise(r=>setImmediate(r));assert.equal(aging.state(),'off','protection switched off later is noticed');
  const off=safety.createRealtimeProbe({platform:'win32',run:run('False\r\n')});await off.ready;assert.equal(off.state(),'off');
  const broken=safety.createRealtimeProbe({platform:'win32',run:(_e,_a,_o,cb)=>cb(new Error('no powershell'),'','')});await broken.ready;assert.equal(broken.state(),'unknown');
  runs=0;const linux=safety.createRealtimeProbe({platform:'linux',run:run('True')});await linux.ready;assert.equal(linux.state(),'unknown');assert.equal(runs,0,'nothing runs off Windows');
 });
 await reporter.test('legacy executable history is unverified without accessing the file or rescanning',async()=>{
  const c=controller({realtime:'on'});try{
   c.store.downloads.push({id:'legacy',filename:'inert.exe',path:'not-opened.exe',status:'completed',scan:'realtime'});
   const row=c.rows()[0];assert.equal(row.scan,'unavailable');assert.equal(row.scanRequired,true);
   assert.equal(safety.downloadScanBlocked(row,'win32'),true);assert.equal(c.scans.length,0);assert.equal(c.marks.length,0);
   assert.equal(c.store.downloads[0].scan,'realtime','original history is not rewritten');
  }finally{c.done()}
 });
 await reporter.test('real-time on: ordinary data retains the real-time fast path',async()=>{
  const c=controller({realtime:'on'});try{
   c.start('https://cdn.example/data.txt','data.txt').complete();await settle();
   assert.equal(c.store.downloads[0].scan,'realtime');assert.equal(c.scans.length,0);assert.equal(c.marks.length,1);
  }finally{c.done()}
 });
 for(const result of [{state:'clean'},{state:'threat',threat:'Synthetic:Test',removed:true},{state:'unavailable'},{state:'missing'}])
 await reporter.test('real-time on: executable waits for explicit '+result.state+' verdict',async()=>{
  let release;const c=controller({realtime:'on',scannerReply:()=>new Promise(resolve=>{release=resolve})});try{
   c.start('https://cdn.example/inert.exe','inert.exe').complete();await settle();
   const rec=c.store.downloads[0];assert.equal(rec.status,'completed');assert.equal(rec.scan,'scanning');
   assert.equal(c.scans.length,1);assert.equal(safety.downloadScanBlocked(rec),true);
   assert.equal(c.marks[0].url,'https://cdn.example/inert.exe');assert.equal(c.marks[0].referrer,'https://site.example/page');
   release(result);await settle();assert.equal(rec.scan,result.state);
   assert.equal(safety.downloadScanBlocked(rec),result.state!=='clean');
   if(result.state==='threat'){assert.equal(rec.threat,result.threat);assert.equal(rec.removed,true)}
  }finally{c.done()}
 });
 for(const realtime of ['off','unknown'])await reporter.test(`real-time ${realtime}: the extra scan runs in the background after "completed"`,async()=>{
  const c=controller({realtime});try{
   const item=c.start('https://cdn.example/big.exe','big.exe');item.complete();await settle();await settle();
   assert.equal(c.scans.length,1,'scanned once');assert.equal(c.scans[0].statusAtScan,'completed','the scan starts only after the item shows completed');
   assert.equal(c.store.downloads[0].scan,'clean');
  }finally{c.done()}
 });
 await reporter.test('real-time off but scanning turned off in Settings: no scan',async()=>{
  const c=controller({realtime:'off',downloadScan:false});try{c.start('https://cdn.example/a.exe','a.exe').complete();await settle();await settle();assert.equal(c.scans.length,0);assert.equal(c.marks.length,1);assert.equal(c.store.downloads[0].scan,'disabled')}finally{c.done()}
 });
 await reporter.test('private window: marked without addresses, not listed',async()=>{
  const c=controller({realtime:'on',privateWindow:true});try{c.start('https://cdn.example/a.exe','a.exe').complete();await settle();await settle();
   assert.equal(c.marks.length,1);assert.equal(c.marks[0].private,true);assert.equal(c.scans.length,1);assert.equal(c.store.downloads.length,0);assert.equal(c.rows()[0].scan,'clean');assert.equal(c.rows()[0].path,undefined);assert.equal(c.rows()[0].url,undefined)}finally{c.done()}
 });
 const payload=makePayload(3*1024*1024+17),origin=await startServer(payload),request=createNodeRequest();
 for(const [label,opts] of [['several connections',{connections:4,sizePerConnection:1<<20,minSegmentBytes:256*1024}],['one stream',{connections:1}]])
  await reporter.test(`fast engine (${label}): the mark is written on the temp file before the final rename`,()=>withTempDir(async dir=>{
   const dest=fileIn(dir,'big.exe'),seen=[];
   await createFastDownload({url:origin.base,dest,request,...opts,beforeRename:async temp=>{seen.push({temp,tempThere:fs.existsSync(temp),destThere:fs.existsSync(dest)})}}).start();
   assert.equal(seen.length,1,'called once');assert.equal(path.toNamespacedPath(path.resolve(seen[0].temp)),path.toNamespacedPath(path.resolve(dest+'.kinanpart')));
   assert.equal(seen[0].tempThere,true);assert.equal(seen[0].destThere,false,'before the file appears under its name');
   assert.ok(fs.readFileSync(dest).equals(payload));
  }));
 await origin.close();
 await reporter.test('controller hands the fast engine a mark-before-rename step and the UI knows "real-time"',()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','electron','downloads-controller.js'),'utf8');
  assert.match(src,/createFastItem\(\{[^]*?beforeRename:/,'fast items get beforeRename');
  const i18n=fs.readFileSync(path.join(__dirname,'..','ui','i18n.js'),'utf8');
  const ar=/"downloadRunScanRealtime":\s*"([^"]+)"/.exec(i18n.slice(i18n.indexOf('"ar"'))),all=[...i18n.matchAll(/"downloadRunScanRealtime":\s*"([^"]+)"/g)].map(m=>m[1]);
  assert.equal(all.length,2,'one Arabic and one English string');assert.ok(ar&&!/[A-Za-z]/.test(all.find(x=>/[\u0600-\u06ff]/.test(x))||'x'),'Arabic has no Latin letters');
  assert.ok(all.some(x=>/^[\x20-\x7e]+$/.test(x)),'English string present');
  assert.match(fs.readFileSync(path.join(__dirname,'..','electron','download-ipc.js'),'utf8'),/realtime[^\n]*downloadRunScanRealtime|downloadRunScanRealtime[^\n]*realtime/);
 });
 reporter.finish();
})().catch(e=>{process.stderr.write('test runner crashed: '+(e&&e.stack)+'\n');process.exitCode=1});
