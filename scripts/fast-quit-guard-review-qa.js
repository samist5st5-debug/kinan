'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{EventEmitter}=require('node:events');
const baseline=process.argv.includes('--baseline');
const tree=path.join(__dirname,baseline?'../original':process.argv.includes('--v1')?'../v1':process.argv.includes('--v2')?'../v2':'..');
const read=name=>fs.readFileSync(path.join(tree,'electron',name),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
let failed=0;
async function check(name,fn){try{await fn();console.log('PASS '+name)}catch(error){failed++;console.error('FAIL '+name+': '+error.message)}}
function section(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i);return s.slice(i,j)}
function loadController(){
 const filename=path.join(__dirname,'../electron/downloads-controller.js'),Module=require('node:module'),m=new Module(filename,module);
 m.filename=filename;m.paths=module.paths;m._compile(read('downloads-controller.js'),filename);
 return m.exports.createDownloadsController;
}
function ipcFixture(activeDownloads,extra={}){
 const handler={};const src=section(read('download-ipc.js')," handle('download-control'"," // Settings > Downloads:");
 vm.runInNewContext(src,{handle:(name,fn)=>handler[name]=fn,activeDownloads,store:{downloads:[]},resumeAvailable:()=>true,safeWebURL:()=>true,isInstallGate:()=>false,isRetryReserved:()=>false,reserveDownloadRetry:()=>null,notifyAll(){},dialog:null,nativeText:k=>k,...extra});
 return handler;
}
function mainFixture(mandatory){
 const source=read('main.js'),activeDownloads=new Map([[1,{record:{},item:{fast:true}}]]);
 let resolve,quit=0,args,messages=[];
 const pending=new Promise(r=>resolve=r),timers=new Set();
 const ctx={lifecycle:{relaunching:mandatory},activeDownloads,
  nativeDialog:{showMessageBox:async opt=>messages.push(opt.message)},nativeText:k=>k,console:{warn(){}},fileErrorCode:()=> 'FIXTURE',
  setTimeout:fn=>{const t={fn,unref(){}};timers.add(t);return t},clearTimeout:t=>timers.delete(t),
  hasPendingDownloadRetry:()=>false,retryConfirmedClose:f=>f(),stopFastDownloads:snapshot=>{args=snapshot;return pending}};
 vm.createContext(ctx);vm.runInContext(section(source,'function checkpointFastDownloads(','// Taskbar jump list'),ctx);
 ctx.checkpointFastDownloads(()=>quit++);
 return{ctx,activeDownloads,resolve,messages,get args(){return args},get quit(){return quit},expire:()=>{for(const t of timers)t.fn()}};
}
function installerFixture({allows=true,spawnResult='spawn'}={}){
 const handlers={},emitter=new EventEmitter(),serviceState={phase:'ready'},candidate={version:'1.2.3',file:'synthetic-setup.exe'};
 let spawn=0,releases=0,relaunch=0,gated=false,quit=0;
 const service={state:()=>serviceState,verifiedInstaller:async()=>candidate,onState(){},dispose(){},close(){}};
 const filename=path.join(__dirname,'../electron/update-feed-ipc.js');
 const sandbox={require:n=>n==='./update-service.js'?{createUpdateService:()=>service}:n==='./error-log.js'?{fileErrorCode:()=> 'FIXTURE'}:require(n),
  module:{exports:{}},process,console:{warn(){}},setTimeout,clearTimeout,setInterval,clearInterval};
 vm.runInNewContext(read('update-feed-ipc.js'),sandbox,{filename});
 emitter.quit=()=>quit++;emitter.isReady=()=>true;
 const register=sandbox.module.exports.registerUpdateFeedIpc;
 register({handle:(n,f)=>handlers[n]=f,dialog:{showMessageBox:async()=>({response:0})},app:emitter,profiles:new Map(),nativeText:k=>k,
  userData:'synthetic',publicKeyFile:'synthetic',currentVersion:'1.0',safeMode:true,autoCheck:false,getFeedUrl:()=>'',updateServiceFactory:()=>service,
  getAutoUpdate:()=>false,prepareRelaunch:()=>{if(!allows)return false;gated=true;return true},releaseRelaunch:()=>{gated=false;releases++},
  onRelaunch:()=>{relaunch++},execFileImpl:()=>{spawn++;const child=new EventEmitter();child.unref=()=>{};setImmediate(()=>child.emit(spawnResult,Error('fixture')));return child},
  setTimeoutImpl:(fn)=>{fn();return {unref(){}}}});
 return {handler:handlers['update-feed-install'],win:{isDestroyed:()=>false},stats:()=>({spawn,releases,relaunch,gated,quit})};
}
(async()=>{
 await check('IPC and snapshot isolation pending/late completion',async()=>{
  const create=loadController();let release,calls=[],persisted=0;
  const controller=create({getStore:()=>({}),persist:()=>persisted++});
  const item={fast:true,interrupt:()=>new Promise(r=>release=r),pause:()=>calls.push('pause'),resume:()=>calls.push('resume'),cancel:()=>calls.push('cancel')};
  const entry={item,record:{id:1,status:'interrupted',url:'https://fixture.invalid/'}};controller.activeDownloads.set(1,entry);
  const snapshot=[entry];const late={item:{fast:true,interrupt:async()=>calls.push('late')},record:{id:2,status:'progressing'}};
  controller.activeDownloads.set(2,late);const job=controller.stopFastDownloads(snapshot);await tick();
  const ipc=ipcFixture(controller.activeDownloads),p={private:false,win:{webContents:{downloadURL:()=>calls.push('retry')}}};
  assert.equal(ipc['download-control'](p,1,'resume'),false);assert.equal(ipc['download-control'](p,1,'cancel'),false);
  assert.equal(await ipc['download-retry'](p,1),false);assert.deepEqual(calls,[]);
  release();assert.equal(await job,true);assert.equal(persisted,1);assert.equal(entry.quitCheckpointPending,false);assert.equal(late.record.status,'progressing');
  assert.equal(ipc['download-control'](p,1,'resume'),true);assert.deepEqual(calls,['resume']);
 });
 await check('pending checkpoint removes automatic network retry',async()=>{
   const entry={record:{id:1,status:'progressing'},item:{resume(){calls++}},quitCheckpointPending:true,netWait:{since:0,next:0,tries:0}};
   let calls=0;const source=section(read('downloads-controller.js'),'function networkTick(){','async function stopFastDownloads');
   const waits=new Set([entry]);const ctx={Date:{now:()=>100},networkWaits:waits,activeDownloads:new Map([[1,entry]]),NETWORK_WAIT_MS:600000,networkTimer:null,
    endNetworkWait:x=>{x.netWait=null;waits.delete(x)},networkOnline:()=>true,scheduleDownloadUpdate(){},persist(){},clearInterval(){}};
   vm.runInNewContext(source+'\nnetworkTick()',ctx);assert.equal(calls,0);assert.equal(waits.size,0);
 });
 await check('main ordinary expiration keeps late save open',async()=>{
   const f=mainFixture(false);await tick();assert.equal(f.args?.length,1);f.expire();await tick();assert.equal(f.messages[0],'downloadsQuitPending');
   f.activeDownloads.clear();f.resolve(true);await tick();assert.equal(f.quit,0);assert.equal(f.ctx.lifecycle.fastDownloadQuitCheckpoint,null);
 });
 await check('mandatory installer waiting never expires or force quits',async()=>{
   const f=mainFixture(true);await tick();f.expire();await tick();assert.equal(f.messages[0],'downloadsQuitInstallerPending');assert.equal(f.quit,0);
   f.activeDownloads.clear();f.resolve(true);await tick();assert.equal(f.quit,1);
 });
 await check('installer preflight rejects before spawn',async()=>{
   const f=installerFixture({allows:false});const result=await f.handler({win:f.win},{userInitiated:true,confirmed:true});
   assert.equal(result.ok,false);assert.equal(f.stats().spawn,0);
 });
 await check('failed installer spawn releases gate and preserves session',async()=>{
   const f=installerFixture({spawnResult:'error'});const result=await f.handler({win:f.win},{userInitiated:true,confirmed:true});
   assert.equal(result.ok,false);assert.deepEqual(f.stats(),{spawn:1,releases:1,relaunch:0,gated:false,quit:0});
 });
 await check('successful installer spawn retains gate and quits',async()=>{
   const f=installerFixture();const result=await f.handler({win:f.win},{userInitiated:true,confirmed:true});
   assert.equal(result.ok,true);assert.deepEqual(f.stats(),{spawn:1,releases:0,relaunch:1,gated:true,quit:1});
 });
 await check('actual download controller gate refuses active transfer and blocks new ingress only while held',async()=>{
   const controller=loadController()({getStore:()=>({}),persist(){},noteDownloadRoute(){throw Error('new ingress reached')}});
   controller.activeDownloads.set(1,{item:{fast:true},record:{}});assert.equal(controller.beginInstallGate(),false);
   controller.activeDownloads.clear();assert.equal(controller.beginInstallGate(),true);
   let prevented=0,canceled=0;const item={cancel(){canceled++}};
   assert.equal(controller.trackDownload({},item,null,undefined,{preventDefault(){prevented++}}),false);
   assert.equal(prevented,1);assert.equal(canceled,1);
   controller.releaseInstallGate();assert.throws(()=>controller.trackDownload({},item,null),/new ingress reached/);
 });
 await check('terminal retry stays reserved until matching will-download; existing partial and corrupt manifest untouched',async()=>{
   const os=require('node:os'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-retry-qa-'));
   try{
    let started=0;const url='https://fixture.invalid/retry.bin',oldPath=path.join(dir,'old.bin');
    const oldPartial=oldPath+'.kinanpart',oldManifest=oldPath+'.kinanpart.json';
    fs.writeFileSync(oldPartial,'synthetic retained bytes');fs.writeFileSync(oldManifest,'malformed synthetic manifest');
    const store={downloads:[{id:1,status:'interrupted',url,path:oldPath,fast:true,expired:true}]};
    const controller=loadController()({getStore:()=>store,app:{getPath:()=>dir},dialog:{},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:()=>true,profiles:new Map(),recoverForcedDownload(){},safeWebURL:()=>true});
    const wc={downloadURL(){started++}},p={private:false,win:{webContents:wc}};
    const ipc=ipcFixture(controller.activeDownloads,{store,resumeAvailable:()=>false,isInstallGate:()=>controller.isInstallGate(),isRetryReserved:id=>controller.isRetryReserved?.(id)||false,reserveDownloadRetry:(...a)=>controller.reserveDownloadRetry?.(...a)});
    const retry=ipc['download-retry'](p,1);await tick();assert.equal(started,1);
    assert.equal(controller.beginInstallGate(),false,'installer must wait until actual will-download acceptance');
    let result;retry.then(r=>result=r);await tick();assert.equal(result,undefined);
    const itemFor=target=>{const item=new EventEmitter();Object.assign(item,{getURL:()=>target,getURLChain:()=>[target],getFilename:()=> 'retry.bin',getMimeType:()=> 'application/octet-stream',getTotalBytes:()=>100,getReceivedBytes:()=>0,setSavePath(){},getSavePath:()=>path.join(dir,'retry.bin'),isPaused:()=>false,canResume:()=>false,cancel(){throw Error('unexpected cancel')}});return item};
    assert.equal(controller.trackDownload({},itemFor(url),{},undefined,{preventDefault(){}}),true,'unrelated same-URL owner is independent');
    assert.equal(controller.trackDownload({},itemFor('https://fixture.invalid/other.bin'),wc,undefined,{preventDefault(){}}),true,'unrelated same-owner URL is independent');
    await tick();assert.equal(result,undefined);
    assert.equal(controller.trackDownload({},itemFor(url),wc,undefined,{preventDefault(){}}),true);
    assert.equal(await retry,true);assert.equal(controller.activeDownloads.size,3);assert.equal(controller.beginInstallGate(),false);
    assert.equal(fs.readFileSync(oldPartial,'utf8'),'synthetic retained bytes');assert.equal(fs.readFileSync(oldManifest,'utf8'),'malformed synthetic manifest');
   }finally{fs.rmSync(dir,{recursive:true,force:true})}
 });
 await check('resume-capable live partial is never canceled by Retry',async()=>{
   let canceled=0,reserved=0,messages=[];
   const activeDownloads=new Map([[1,{item:{fast:true,cancel(){canceled++}},record:{id:1,status:'interrupted',url:'https://fixture.invalid/'}}]]);
   const ipc=ipcFixture(activeDownloads,{resumeAvailable:()=>true,reserveDownloadRetry:()=>{reserved++;return null},dialog:{showMessageBox:async(_w,opt)=>messages.push(opt.message)}});
   const p={private:false,win:{webContents:{downloadURL(){throw Error('unexpected dispatch')}}}};
   assert.equal(await ipc['download-retry'](p,1),false);await tick();assert.equal(canceled,0);assert.equal(reserved,0);assert.deepEqual(messages,['downloadRetryActive']);
 });
 await check('non-resumable live Retry with never-settling cancel promptly refuses, no reservation/ownership mutation',async()=>{
   const controller=loadController()({getStore:()=>({}),persist(){}});let canceled=0,messages=[];
   const entry={item:{fast:true,cancel(){canceled++;return new Promise(()=>{})}},record:{id:1,status:'interrupted',url:'https://fixture.invalid/'}};
   controller.activeDownloads.set(1,entry);
   const ipc=ipcFixture(controller.activeDownloads,{resumeAvailable:()=>false,isInstallGate:()=>controller.isInstallGate(),reserveDownloadRetry:(...a)=>controller.reserveDownloadRetry(...a),dialog:{showMessageBox:async(_w,opt)=>messages.push(opt.message)}});
   const p={private:false,win:{webContents:{downloadURL(){throw Error('unexpected dispatch')}}}};
   let result;ipc['download-retry'](p,1).then(x=>{result=x});await tick();
   assert.equal(result,false,'must not await live cancellation');assert.equal(canceled,0);assert.deepEqual(messages,['downloadRetryActive']);
   assert.equal(controller.hasPendingDownloadRetry(),false);assert.equal(controller.activeDownloads.get(1),entry);assert.equal(controller.beginInstallGate(),false);
   // Separate real terminal completion, not a fabricated release of ownership.
   controller.activeDownloads.delete(1);assert.equal(controller.beginInstallGate(),true);controller.releaseInstallGate();
 });
 await check('no-event timeout returns false, releases global reservation and quarantines same owner+URL only',async()=>{
   const source=section(read('downloads-controller.js'),'const retryURL=','// Update consent');
   let expire,now=1000;const ctx={retryReservations:new Map(),installGate:false,checkpointInProgress:false,URL,Date:{now:()=>now},setTimeout:fn=>{expire=fn;return{unref(){}}},clearTimeout(){}};
   vm.createContext(ctx);vm.runInContext(source,ctx);
   const wc={},other={},url='https://fixture.invalid/',token=ctx.reserveDownloadRetry(1,wc,url);assert(token);
   assert.equal(ctx.reserveDownloadRetry(2,wc,url),null);
   const completion=token.dispatch();assert.equal(ctx.hasPendingDownloadRetry(),true);expire();assert.equal(await completion,false);assert.equal(ctx.hasPendingDownloadRetry(),false);
   assert.equal(ctx.reserveDownloadRetry(3,wc,url),null,'late first event cannot claim a second immediate reservation');
   const token2=ctx.reserveDownloadRetry(4,other,url);assert(token2);token2.finish(false);
   const token3=ctx.reserveDownloadRetry(5,wc,'https://fixture.invalid/other');assert(token3);token3.finish(false);
   assert.equal(ctx.consumeRetryQuiet(wc,url),true,'first matching late event consumes tombstone, not a new retry');
   const token4=ctx.reserveDownloadRetry(6,wc,url);assert(token4);const wait4=token4.dispatch();expire();assert.equal(await wait4,false);
   now+=60001;const token5=ctx.reserveDownloadRetry(7,wc,url);assert(token5);token5.finish(false);
 });
 await check('close consent refuses newly added or newly progressing transfer',async()=>{
   for(const mode of ['new','resumed']){
    let answer,called=0,notice=0;
    const controller=loadController()({getStore:()=>({}),persist(){},nativeText:k=>k,dialog:{showMessageBox(...a){const opt=a.at(-1);if(opt.message==='downloadsQuitChanged'){notice++;return Promise.resolve({response:0})}return new Promise(r=>answer=r)}}});
    const first={item:{fast:true},record:{id:1,status:'progressing'}};
    const second={item:{fast:true},record:{id:2,status:'interrupted'}};
    controller.activeDownloads.set(1,first);if(mode==='resumed')controller.activeDownloads.set(2,second);
    assert.equal(controller.confirmCloseWithDownloads(null,()=>called++),false);
    if(mode==='new')controller.activeDownloads.set(2,second);else second.record.status='progressing';
    answer({response:1});await tick();assert.equal(called,0,'old consent must not checkpoint new transfers');assert.equal(notice,1);
   }
 });
 if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
