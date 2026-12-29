'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {createDownloadsController}=require('../electron/downloads-controller.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const waitUntil=async pred=>{for(let i=0;i<250;i++){if(pred())return;await new Promise(r=>setTimeout(r,10))}throw Error('fixture timeout')};
const err=code=>Object.assign(new Error(code),{code});
const CASES=['exdev-race','same-volume-race','exdev-failclosed','same-volume-success','staging-never-attempted','no-link-failclosed','no-link-race','retry-retained','quit-complete','quit-pending','quit-private',
 'quit-pending-reused','quit-completed-reused','picker-reused','picker-aliased','picker-inplace','reported-short','changed-during-progress','picker-missing','same-identity-resume','changed-identity-resume'];
async function runCase(name){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-held-integrity-'));let settlePick,called=false;const notices=[];
 const answer=new Promise(resolve=>{settlePick=resolve});
 const picked=path.join(dir,'chosen.txt'),store={downloadAskLocation:true,downloadFolder:dir,downloads:[],uiPreferences:{fastDownloadEnabled:false}};
 const normal=name!=='quit-private',ses={};
 const oldHold=path.join(dir,'fixture.txt.prior.kinan-hold');
 if(name==='retry-retained'){
  fs.writeFileSync(oldHold,'previous held bytes');
  store.downloads.push({id:'prior',status:'interrupted',path:oldHold,url:'https://fixture.invalid/fixture.txt',filename:'fixture.txt'});
 }
 const controller=createDownloadsController({
  getStore:()=>store,app:{getPath:()=>dir},dialog:{showSaveDialog:()=>{called=true;return answer},showMessageBox:async options=>{notices.push(options);return {response:0}}},
  forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},
  persistentSession:()=>normal,profiles:new Map(),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u),downloadSafety:{platform:'linux',mark:async()=>true}
 });
 const item=new EventEmitter();let savePath='',canceled=0,resumed=0;
 Object.assign(item,{getFilename:()=> 'fixture.txt',getMimeType:()=> 'text/plain',getURL:()=> 'https://fixture.invalid/fixture.txt',
  getTotalBytes:()=>12,getReceivedBytes:()=>12,getSavePath:()=>savePath,setSavePath:p=>{savePath=p},pause(){},resume(){resumed++},
  isPaused:()=>true,cancel(){
   canceled++;
   // Model Chromium settling its partial before notifying JS. The controller
   // must not try to remove an unrelated arrival on the cancelled path.
   if(name.startsWith('quit-pending')){
    fs.renameSync(savePath,savePath+'.native');
    if(name==='quit-pending-reused')fs.writeFileSync(savePath,'unrelated!!!',{flag:'wx'});
   }
   item.emit('done',null,'cancelled');
  }});
 const original={rename:fs.promises.rename,link:fs.promises.link,copyFile:fs.promises.copyFile};
 let staged='',foreignTemp='';
 try{
  controller.trackDownload(ses,item,null,undefined,undefined);
  await waitUntil(()=>called);
  assert(savePath.endsWith('.kinan-hold'),'the actual controller chose a held path');
  if(name==='retry-retained'){
   assert.notEqual(savePath,oldHold,'retry must not reuse the previous retained path');
   fs.writeFileSync(savePath,'fixture body');item.emit('done',null,'completed');
   settlePick({canceled:true});await tick();await tick();
   assert.equal(fs.readFileSync(oldHold,'utf8'),'previous held bytes');
   assert(!fs.existsSync(savePath));
   return;
  }
  fs.writeFileSync(savePath,'fixture body');
  const replace=()=>{fs.renameSync(savePath,savePath+'.kept');fs.writeFileSync(savePath,'unrelated!!!',{flag:'wx'})};
  if(name.startsWith('picker-')||name==='reported-short'||name==='changed-during-progress'||name==='changed-identity-resume'){
   if(name==='changed-during-progress'||name==='changed-identity-resume'){item.emit('updated',null,'progressing');if(name==='changed-identity-resume'){item.emit('updated',null,'interrupted');item.resume()}replace()}
   if(name==='reported-short')fs.writeFileSync(savePath,'short');
   item.emit('done',null,'completed');
   if(name==='picker-reused')replace();
   if(name==='picker-aliased')fs.linkSync(savePath,savePath+'.alias');
   if(name==='picker-inplace')fs.writeFileSync(savePath,'short');
   if(name==='picker-missing')fs.unlinkSync(savePath);
   const retained=fs.existsSync(savePath)?fs.readFileSync(savePath):null;
   settlePick({canceled:false,filePath:picked});await waitUntil(()=>store.downloads.length===1);
   assert(!fs.existsSync(picked),'no publication of a rejected file');
   assert.equal(store.downloads[0].status,'interrupted');assert(!store.downloads[0].path);
   assert.deepEqual(fs.existsSync(savePath)?fs.readFileSync(savePath):null,retained);
   assert.equal(notices.length,1);assert.equal(notices[0].message,'downloadHeldNameFailed');
   assert(!notices[0].detail.includes(savePath),'unverified path is not advertised as recoverable');
   if(fs.existsSync(savePath+'.kept'))assert.equal(fs.readFileSync(savePath+'.kept','utf8'),'fixture body');
   return;
  }
  if(name.startsWith('quit-')){
   if(!name.startsWith('quit-pending'))item.emit('done',null,'completed');
   if(name==='quit-completed-reused')replace();
   const unrelated=path.join(dir,'not-owned.kinan-hold');fs.writeFileSync(unrelated,'other');
   controller.keepUnfinishedDownloads();
   const calls=resumed;settlePick({canceled:false,filePath:picked});await tick();await tick();
   assert.equal(resumed,calls,'late picker answer cannot revive download');
   if(name.endsWith('-reused'))assert.equal(fs.readFileSync(savePath,'utf8'),'unrelated!!!');
   else assert(!fs.existsSync(savePath),'owned held file cleaned on confirmed quit');
   assert.equal(fs.readFileSync(unrelated,'utf8'),'other','unowned similarly named file retained');
   assert(!fs.existsSync(picked));assert.equal(store.downloads.length,0);
   if(name.startsWith('quit-pending'))assert.equal(canceled,1);
   else assert.equal(canceled,0,'completed download is settled without canceling completed native item');
   return;
  }
  const noLink=name.startsWith('no-link-');
  const cross=noLink||name.startsWith('exdev-')||name==='staging-never-attempted';
  if(cross){
   fs.promises.link=async(src,dest,...rest)=>{
    if(src===savePath&&dest===picked){
     if(name.endsWith('-race'))fs.writeFileSync(picked,'unrelated',{flag:'wx'});
     throw err(noLink?'ENOTSUP':'EXDEV');
    }return original.link(src,dest,...rest)
   };
   fs.promises.copyFile=async()=>{assert.fail('temporary save-new must never use an unbound copy fallback')};
  }
  if(name==='same-volume-race')fs.promises.link=async(src,dest,...rest)=>{
   // Existing names are now declined in the picker. Inject this race only after an absent name was accepted.
   if(src===savePath&&dest===picked)fs.writeFileSync(picked,'unrelated',{flag:'wx'});
   return original.link(src,dest,...rest)
  };
  if(name==='same-identity-resume'){
   fs.writeFileSync(savePath,'fixture');item.emit('updated',null,'progressing');
   item.emit('updated',null,'interrupted');item.resume();
   fs.appendFileSync(savePath,' body');item.emit('updated',null,'progressing');
  }
  item.emit('done',null,'completed');settlePick({canceled:false,filePath:picked});
  await waitUntil(()=>store.downloads.length===1);
  const row=store.downloads[0];
  if(cross||name==='same-volume-race'){
   if(name.endsWith('-race'))assert.equal(fs.readFileSync(picked,'utf8'),'unrelated','destination is never replaced');
   else assert(!fs.existsSync(picked),'unsupported publication never creates a destination');
   assert.equal(row.status,'interrupted');assert.equal(row.path,savePath);
   assert.equal(notices.length,1);assert.equal(notices[0].message,'downloadHeldNameRetained');assert(notices[0].detail.includes(savePath));
   assert.equal(fs.readFileSync(savePath,'utf8'),'fixture body','original held bytes retained');
   assert(!staged&&!foreignTemp,'no unbound staging operation attempted');
  }else{
   assert.equal(row.status,'completed');assert.equal(row.path,picked);
   assert.equal(fs.readFileSync(picked,'utf8'),'fixture body');assert(!fs.existsSync(savePath));
   if(staged)assert(!fs.existsSync(staged));
  }
 }finally{Object.assign(fs.promises,original);fs.rmSync(dir,{recursive:true,force:true})}
}
(async()=>{let failed=0;for(const name of CASES){try{await runCase(name);console.log('PASS',name)}catch(e){failed++;console.error('FAIL',name,e.message)}}if(failed)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=1});
