'use strict';
// NTFS fixtures. Exercise controller decisions, not the machine's scanner or network.
const fs=require('node:fs'),f=fs.promises,path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createDownloadsController}=require('../electron/downloads-controller');
const {downloadScanBlocked}=require('../electron/download-safety');
const wait=async pred=>{for(let i=0;i<400;i++){if(pred())return;await new Promise(r=>setTimeout(r,10))}throw Error('fixture timeout')};
async function run(name){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'held-boundary-')),target=path.join(dir,'target.exe');
 const store={downloads:[],downloadAskLocation:true,downloadFolder:dir,uiPreferences:{fastDownloadEnabled:true}};
 const ses={},profiles=new Map(),priv=name==='private-quit',item=new EventEmitter(),dialogs=[],scans=[];
 let held,resumed=false,release,entered=false,answer,closed=0;
 const waitLink=new Promise(r=>release=r);
 const swap=()=>{fs.renameSync(target,target+'.retained');fs.writeFileSync(target,'BAD',{flag:'wx'})};
 const win={isDestroyed:()=>false,isFocused:()=>true,webContents:{isDestroyed:()=>false,send(){}}};
 if(priv)profiles.set(1,{private:true,networkSession:ses,win,tabs:[]});
 const ctrl=createDownloadsController({getStore:()=>store,app:{getPath:()=>dir},profiles,
  dialog:{showSaveDialog:async()=>({filePath:target,canceled:false}),showMessageBox:async(...a)=>{
   const opts=a.at(-1);dialogs.push(opts.message);
   if(name==='confirm-during'&&dialogs.length===1)return new Promise(resolve=>{answer=resolve});
   return {response:1};
  }},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{},nativeText:k=>k,
  noteDownloadRoute(){},notify(){},persist(){},persistentSession:()=>!priv,recoverForcedDownload(){},safeWebURL:()=>true,
  downloadSafety:{platform:'win32',realtime:{state:()=> 'off'},mark:async()=>{
   if(name==='swap-mark')swap();
   if(name==='mark-time')fs.utimesSync(target,new Date(),new Date(Date.now()+10000));
   if(name==='zone-stream'){
    const marked=await require('../electron/download-safety').markDownload(target,{platform:'win32',url:'http://127.0.0.1/file.exe'});
    if(!marked)throw Error('fixture marking unavailable');
   }
   return true;
  },scanner:{scan:async file=>{
   scans.push(fs.readFileSync(file,'utf8'));
   if(name==='swap-scan')swap();
   if(name==='quarantine'){fs.renameSync(target,target+'.isolated');return {state:'threat',removed:true,threat:'dummy'}}
   return {state:'clean'};
  }}}});
 Object.assign(item,{getFilename:()=> 'fixture.exe',getMimeType:()=> 'application/octet-stream',getURL:()=> 'http://127.0.0.1/file.exe',getTotalBytes:()=>3,getReceivedBytes:()=>3,getSavePath:()=>held,setSavePath:p=>held=p,pause(){},resume(){resumed=true},isPaused:()=>false,canResume:()=>false,cancel(){item.emit('done',null,'cancelled')}});
 const original=f.link,request=()=>{if(ctrl.confirmCloseWithDownloads(null,()=>closed++))closed++};
 const closing=name.includes('quit')||name==='confirm-during';
 try{
  ctrl.trackDownload(ses,item,null);fs.writeFileSync(held,'NEW');await wait(()=>resumed);
  if(name==='confirm-during'){request();await wait(()=>answer)}
  if(closing)f.link=async(a,b,...args)=>{if(a===held){entered=true;await waitLink}return original(a,b,...args)};
  item.emit('done',null,'completed');
  if(closing){
   await wait(()=>entered);
   if(answer)answer({response:1});else request();
   await new Promise(r=>setImmediate(r));release();
  }
  await wait(()=>!ctrl.activeDownloads.size);
  if(!priv)await wait(()=>store.downloads[0]?.scan!=='scanning');
  const row=store.downloads[0];
  if(closing){assert.equal(closed,0,'close proceeded while held publication pending');assert(dialogs.includes('downloadsQuitPublishing'));if(priv)assert.equal(store.downloads.length,0)}
  if(name==='zone-stream')assert.match(fs.readFileSync(target+':Zone.Identifier','utf8'),/ZoneId=3/);
  if(name.startsWith('swap-')){
   assert(!scans.includes('BAD'),'foreign bytes submitted to scanner');
   assert(downloadScanBlocked(row,'win32'),'foreign target retained clean verdict');
   assert.notEqual(row.status,'completed');assert(!row.path);
  }else if(name==='quarantine'){assert.equal(row.scan,'threat');assert(row.removed);assert(downloadScanBlocked(row,'win32'))}
  else if(!priv){assert.equal(row.scan,'clean');assert.deepEqual(scans,['NEW'])}
  console.log('PASS',name);
 }finally{release();f.link=original}
}
(async()=>{for(const k of ['normal','mark-time',...(process.platform==='win32'?['zone-stream']:[]),'swap-mark','swap-scan','quarantine','quit','private-quit','confirm-during']){
 try{await run(k)}catch(e){console.error('FAIL',k,e.message);process.exitCode=1}
}})().catch(e=>{console.error(e);process.exitCode=1});
