'use strict';
const fs=require('node:fs'),f=fs.promises,path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createDownloadsController}=require(process.env.KINAN_HELD_ROOT?path.join(process.env.KINAN_HELD_ROOT,'electron/downloads-controller.js'):'../electron/downloads-controller.js');
const wait=async pred=>{for(let i=0;i<300;i++){if(pred())return;await new Promise(r=>setTimeout(r,10))}throw Error('fixture timeout')};
const cases=['existing-new','existing-second-cancel','existing-cancel','existing-completed-cancel','late-collision','quit-publication','private-collision','normal-new','direct-source-swap','unsupported-link'];
async function run(name){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-held-new-')),target=path.join(dir,'old.exe'),other=path.join(dir,'new.exe'),store={downloads:[],downloadAskLocation:true,downloadFolder:dir,uiPreferences:{fastDownloadEnabled:false}},session={};
 const existing=name.startsWith('existing');if(existing)fs.writeFileSync(target,'OLD');if(name==='existing-second-cancel')fs.writeFileSync(other,'OTHER');
 let saved='',resumed=0,picks=0,marks=[],scans=[],dialogs=[],quit=false,enter=false,release;const gate=new Promise(r=>{release=r});
 const privateMode=name==='private-collision',profiles=new Map(),item=new EventEmitter();
 const win={isDestroyed:()=>false,isFocused:()=>true,webContents:{isDestroyed:()=>false,send(){}}};if(privateMode)profiles.set(1,{private:true,networkSession:session,win,tabs:[]});
 const controller=createDownloadsController({getStore:()=>store,app:{getPath:()=>dir},dialog:{
  showSaveDialog:async()=>({filePath:picks++?other:target,canceled:false}),showMessageBox:async(...a)=>{const opt=a.at(-1);dialogs.push(opt);
   assert.notEqual(opt.message,'downloadHeldReplaceQuestion');if(opt.message==='downloadHeldNameOccupied'){assert.deepEqual(opt.buttons,['downloadHeldChooseName','cancel']);assert.equal(fs.readFileSync(picks===1?target:other,'utf8'),picks===1?'OLD':'OTHER');return {response:name==='existing-cancel'||name==='existing-completed-cancel'||picks>1?1:0}}
   return {response:0};
  }},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:()=>!privateMode,profiles,recoverForcedDownload(){},safeWebURL:()=>true,
  downloadSafety:{platform:'win32',mark:async file=>{marks.push(file);return true},realtime:{state:()=> 'off'},scanner:{scan:async file=>{scans.push(file);return {state:'clean'}}}}});
 Object.assign(item,{getFilename:()=> 'fixture.exe',getMimeType:()=> 'application/octet-stream',getURL:()=> 'https://fixture.invalid/file.exe',getTotalBytes:()=>3,getReceivedBytes:()=>3,getSavePath:()=>saved,setSavePath:p=>saved=p,pause(){},resume(){resumed++},isPaused:()=>false,canResume:()=>false,cancel(){item.emit('done',null,'cancelled')}});
 const orig=f.link;
 try{
  controller.trackDownload(session,item,null);fs.writeFileSync(saved,'NEW');
  if(name==='existing-completed-cancel')item.emit('done',null,'completed');
  if(['existing-cancel','existing-second-cancel','existing-completed-cancel'].includes(name)){
   await wait(()=>!controller.activeDownloads.size);assert.equal(store.downloads.length,0);assert.equal(fs.readFileSync(target,'utf8'),'OLD');assert.equal(fs.readFileSync(saved,'utf8'),'NEW');assert.equal(marks.length,0);if(name==='existing-second-cancel')assert.equal(fs.readFileSync(other,'utf8'),'OTHER');
   const warning=dialogs.at(-1);assert.equal(warning.message,name==='existing-completed-cancel'?'downloadHeldNameRetained':'downloadHeldNameFailed');
   assert.equal(warning.detail.includes(saved),name==='existing-completed-cancel');return;
  }
  await wait(()=>resumed);
  if(name==='late-collision'||privateMode)fs.writeFileSync(target,'LATE');
  if(name==='direct-source-swap')f.link=async(a,b,...rest)=>{if(a===saved){fs.renameSync(saved,saved+'.original');fs.writeFileSync(saved,'BAD',{flag:'wx'})}return orig(a,b,...rest)};
  if(name==='unsupported-link')f.link=async(a,b,...rest)=>{if(a===saved)throw Object.assign(Error('ENOTSUP'),{code:'ENOTSUP'});return orig(a,b,...rest)};
  if(name==='quit-publication')f.link=async(a,b,...rest)=>{if(a===saved){enter=true;await gate}return orig(a,b,...rest)};
  item.emit('done',null,'completed');
  if(name==='quit-publication'){await wait(()=>enter);controller.keepUnfinishedDownloads();quit=true;release()}
  await wait(()=>!controller.activeDownloads.size);await new Promise(r=>setTimeout(r,35));
  if(name==='existing-new'||name==='normal-new'){
   const chosen=name==='existing-new'?other:target;assert.equal(store.downloads[0].status,'completed');assert.equal(store.downloads[0].path,chosen);assert.equal(store.downloads[0].filename,path.basename(chosen));assert.equal(fs.readFileSync(chosen,'utf8'),'NEW');assert(!fs.existsSync(saved));assert.deepEqual(marks,[chosen]);assert.deepEqual(scans,[chosen]);assert.equal(picks,name==='existing-new'?2:1);
   if(name==='existing-new')assert.equal(fs.readFileSync(target,'utf8'),'OLD');
  }else if(name==='direct-source-swap'){
   assert.equal(fs.readFileSync(saved+'.original','utf8'),'NEW');assert.equal(fs.readFileSync(saved,'utf8'),'BAD');
   assert.equal(store.downloads[0].status,'interrupted');assert.equal(store.downloads[0].path,'');assert.deepEqual(marks,[]);assert.deepEqual(scans,[]);
  }else if(name==='unsupported-link'){
   assert.equal(fs.readFileSync(saved,'utf8'),'NEW');assert(!fs.existsSync(target));assert.equal(store.downloads[0].status,'interrupted');assert.equal(store.downloads[0].path,saved);assert.deepEqual(marks,[]);assert.deepEqual(scans,[]);
  }else{
   assert.equal(fs.readFileSync(saved,'utf8'),'NEW');assert.deepEqual(marks,[]);assert.deepEqual(scans,[]);
   if(privateMode){assert.equal(store.downloads.length,0);assert.equal(fs.readFileSync(target,'utf8'),'LATE');assert(dialogs.some(d=>d.message==='downloadHeldNameRetained'))}
   else{const row=store.downloads[0];assert.equal(row.status,'interrupted');assert.equal(row.path,saved);if(!quit){assert.equal(fs.readFileSync(target,'utf8'),'LATE');assert(dialogs.some(d=>d.message==='downloadHeldNameRetained'))}}
  }
 }finally{f.link=orig;fs.rmSync(dir,{recursive:true,force:true})}
}
(async()=>{let failed=0;for(const name of cases){try{await run(name);console.log('PASS',name)}catch(e){failed++;console.error('FAIL',name,e.message)}}if(failed)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=1});
