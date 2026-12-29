'use strict';
const {fileErrorCode}=require('./error-log.js');
const {liveStore}=require('./live-store.js');
// Download list IPC (open, show in folder, pause/resume/cancel, remove, clear, icon, source, ask-where), moved out of main.js
// with the handler code unchanged. What main owns and passes in: the live downloads map, the preview service, the profile data,
// and the few helpers the handlers need. The drag-out icon cache moved here too; main's drag channel asks for it.
const fs=require('node:fs'),path=require('node:path');
const EDITOR_FILES=require('./editor-files.js');
const {executableKind,downloadScanBlocked}=require('./download-safety.js');
const {watchFileWindow}=require('./external-file-focus.js');

// handle(name,fn)     registers a shell channel (main's wrapper: rejects any sender that is not a KINAN window)
// getStore()          current profile data (main replaces the object on restore, so it is read on every use)
// storeWriter   change, save, then tell (store-writer.js);  notifyAll()  tell every window
// activeDownloads     Map of downloads in progress (owned by the download handler in main)
// state(p)            what a window is shown: finished and running downloads
// openTab(p,url)      opens a page in a window
function registerDownloadIpc({handle,getStore,storeWriter,notifyAll,activeDownloads,downloadPreview,resumeAvailable,state,openTab,safeWebURL,shell,nativeImage,app,dialog=null,nativeText=k=>k,imageEditorReady=async()=>false,isInstallGate=()=>false,reserveDownloadRetry=()=>null,isRetryReserved=()=>false}){
 const store=liveStore(getStore);
 // Drag a finished download from the list onto a page, the desktop or a folder: the icon shown while dragging.
 const dragIcons=new Map();
 const genericDragIcon=()=>nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==').resize({width:32,height:32});
 handle('download-source',(p,id)=>{
   const active=activeDownloads.get(id);const item=p.private?(active?.networkSession===p.networkSession?active.record:null):store.downloads.find(d=>d.id===id)||(!active?.private?active?.record:null);
   if(!item||!safeWebURL(item.url))return false;openTab(p,item.url);return true;
 });
 handle('downloads-folder',()=>shell.openPath(app.getPath('downloads')));
 handle('download-preference',(p,choose)=>{
   return storeWriter.update({apply:s=>{s.downloadAskLocation=!!choose},notify:notifyAll}).ok;
 });
 handle('download-control',(p,id,action)=>{
   const download=activeDownloads.get(id);
   if(!download||download.quitCheckpointPending||isRetryReserved(id)||!['pause','resume','cancel'].includes(action))return false;
   if(!!download.private!==!!p.private)return false;
   if(p.private&&download.networkSession!==p.networkSession)return false;
   if((action==='pause'||action==='cancel')&&download.item.isPublishing?.())return false;
   if(action==='pause'){
     if(download.record.status!=='progressing')return false;
     // The person's own pause: KINAN never resumes it by itself (downloads-controller's wait for the network).
     const wasPaused=download.userPaused;
     download.userPaused=true;
     try{if(download.item.pause()===false){download.userPaused=wasPaused;return false}}catch{download.userPaused=wasPaused;return false}
     download.clearNetworkWait?.();
   }
   if(action==='resume'){
     if(!resumeAvailable(download.item,download.record.status))return false;
     download.userPaused=false;
     download.item.resume();
   }
   if(action==='cancel')download.item.cancel();
   // Reflect the command at once; Chromium's own 'updated' event may lag.
   if(action==='pause'){download.record.status='paused';download.record.speed=0}
   if(action==='resume')download.record.status='progressing';
   notifyAll();
   return true;
 });
 // Removing a finished entry deletes only the history row, never the file.
 // Retry is a fresh request for a terminal history item. Never turn Retry
 // into an awaited destructive cancel of a live transfer.
 function retryNotice(p,key){
   if(!dialog||!p.win||p.win.isDestroyed?.())return;
   const options={type:'warning',title:nativeText('downloadRetry'),message:nativeText(key),buttons:[nativeText('close')],defaultId:0,cancelId:0,noLink:true};
   void Promise.resolve().then(()=>dialog.showMessageBox(p.win,options)).catch(()=>{});
 }
 handle('download-retry',async(p,id)=>{
   const live=activeDownloads.get(id),d=live?.record||store.downloads.find(x=>x.id===id),url=d?.sourceUrl||d?.url;
   if(isInstallGate()||!d||live?.quitCheckpointPending||!!live?.private!==!!p.private||!['interrupted','cancelled'].includes(d.status)||!safeWebURL(url))return false;
   // Resume keeps the current job and bytes. If the user actually wants a
   // fresh attempt, the separate Cancel action must finish first. Retry
   // itself neither cancels nor waits on an uncertain live writer.
   if(live){if(!p.private||live.networkSession===p.networkSession)retryNotice(p,'downloadRetryActive');return false}
   const wc=p.win?.webContents;
   if(!wc||p.win.isDestroyed?.()||wc.isDestroyed?.())return false;
   const reservation=reserveDownloadRetry(id,wc,url);
   if(!reservation){retryNotice(p,'downloadRetryWait');return false}
   try{
     if(isInstallGate()||p.win.isDestroyed?.()||wc.isDestroyed?.())return false;
     const current=activeDownloads.get(id);
     if(current)return false;
     const accepted=reservation.dispatch();
     wc.downloadURL(url);
     const observed=await accepted;if(!observed)retryNotice(p,'downloadRetryUnconfirmed');return observed;
   }catch{return false}finally{reservation.finish(false)}
 });
 // Settings > Downloads: the folder new downloads go to.
 handle('download-folder-choose',async p=>{
   const current=typeof store.downloadFolder==='string'&&store.downloadFolder?store.downloadFolder:app.getPath('downloads');
   const picked=await dialog.showOpenDialog(p.win,{defaultPath:current,properties:['openDirectory','createDirectory']}).catch(()=>({canceled:true}));
   if(picked.canceled||!picked.filePaths?.[0])return false;
   return storeWriter.update({apply:s=>{s.downloadFolder=picked.filePaths[0]},notify:notifyAll}).ok;
 });
 handle('download-remove',(p,id)=>{
   if(typeof id!=='string'||activeDownloads.has(id))return false;
   return storeWriter.update({apply:s=>{
     const before=s.downloads.length;s.downloads=s.downloads.filter(d=>d.id!==id);
     return s.downloads.length!==before;
   },notify:notifyAll}).ok;
 });
 // Settings > Downloads > sites allowed to start several downloads in a row (downloads-controller.js asks once
 // per page and remembers "Always allow"). Removing a site makes it ask again.
 handle('multi-download-remove',(p,origin)=>{
  if(typeof origin!=='string')return false;
  return storeWriter.update({apply:s=>{s.multiDownloadAllowed=(Array.isArray(s.multiDownloadAllowed)?s.multiDownloadAllowed:[]).filter(x=>x!==origin)},notify:notifyAll}).ok;
 });
 handle('downloads-clear',p=>{
   return storeWriter.update({apply:s=>{s.downloads=[]},notify:notifyAll}).ok;
 });
 handle('download-icon',async(p,id)=>{
  const item=state(p).downloads.find(d=>d.id===id);
  if(!item?.path||downloadScanBlocked(item))return '';
  // A thumbnail for images, the system icon for everything else (see download-preview.js).
  const preview=await downloadPreview.preview(item.path);
  // Keep a small icon of the file for dragging it out of the list.
  try{if(typeof preview==='string'&&preview.startsWith('data:image/')){dragIcons.set(id,nativeImage.createFromDataURL(preview).resize({width:48}));if(dragIcons.size>200)dragIcons.delete(dragIcons.keys().next().value)}}catch{}
  return preview;
 });
 // Windows keeps the window that had the keyboard focus in front of a program it starts: a file opened from the list
 // appeared and then dropped behind KINAN a moment later, as if it had been minimized. Once the file is handed to its
 // own program, KINAN lets go of the focus, so that window stays where it opened (as it does from Explorer).
 const handOverFocus=p=>{try{if(p?.win&&!p.win.isDestroyed())p.win.blur()}catch{}};
 // A file opened on Windows is handed over by watchFileWindow (external-file-focus.js): it lowers KINAN only once the
 // file's own document window is really there, so that window is not pushed behind. handOverFocus remains for Show in
 // folder and for other systems.
 // A double-click on a name (or two quick clicks on Open / Show in folder) asked twice and opened the file twice: the
 // second ask, while the first is still opening or within a second after it opened, gets the first answer.
 const opening=new Map();
 // Same window only; keep the in-flight answer while the disk and native action settle.
 const once=(kind,fn,cooldown=1000)=>(p,id)=>{
  const key=kind+'\n'+id,earlier=opening.get(key);if(earlier&&earlier.p===p)return earlier.answer;
  const answer=fn(p,id),entry={p,answer};opening.set(key,entry);
  const forget=ok=>{if(opening.get(key)!==entry)return;if(ok!==true||cooldown===0){opening.delete(key);return}const t=setTimeout(()=>{if(opening.get(key)===entry)opening.delete(key)},cooldown);t.unref?.()};
  if(answer&&typeof answer.then==='function')answer.then(forget,()=>{if(opening.get(key)===entry)opening.delete(key)});else forget(answer);
  return answer;
 };
 const fileExists=async file=>{try{await fs.promises.access(file);return true}catch{return false}};
 const completedFile=(id,file)=>{
  const row=store.downloads.find(d=>d.id===id);
  return row?.status==='completed'&&row.path===file&&!downloadScanBlocked(row);
 };
 // Opening a file from the list: one Defender flagged is never opened; a file that runs code (exe, msi, bat, ps1...)
 // asks first, in KINAN's own box, with where it came from and what Defender said.
 handle('download-open-file',once('file',async(p,id)=>{
  const row=store.downloads.find(d=>d.id===id);
  if(!row?.path)return false;
  // Snapshot only the stored fields used here. The live row must still authorize this path after each wait.
  const item={path:row.path,url:row.url,scan:row.scan},file=item.path;
  const stillAllowed=()=>!p.win?.isDestroyed?.()&&completedFile(id,file);
  if(!stillAllowed()||!await fileExists(file)||!stillAllowed())return false;
  if(executableKind(file)&&dialog){
   let host='';try{host=new URL(item.url).hostname}catch{}
   const said=item.scan==='clean'?nativeText('downloadRunScanClean'):item.scan==='scanning'?nativeText('downloadRunScanBusy'):item.scan==='realtime'?nativeText('downloadRunScanRealtime'):nativeText('downloadRunScanNone');
   // KINAN's box: the question as its title, the site as its chip, the file in its own row and Defender's word as a pill.
   const {response}=await dialog.showMessageBox(p.win,{type:'warning',title:nativeText('downloadRunTitle'),
    message:nativeText('downloadRunTitle'),site:host,icon:'app-open',well:{icon:'file',title:path.basename(file)},
    note:{tone:item.scan==='clean'?'ok':'warn',text:said},detail:(host?nativeText('downloadRunFrom').replace(/{host}|{الموقع}/g,host)+'\n':'')+nativeText('downloadRunDetail'),
    buttons:[nativeText('downloadRunOpen'),nativeText('downloadRunFolder'),nativeText('downloadRunCancel')],defaultId:2,cancelId:2,noLink:true});
   if(response!==0&&response!==1)return true;
   if(!stillAllowed()||!await fileExists(file)||!stillAllowed())return false;
   if(response===1){shell.showItemInFolder(item.path);return true}
  }
  // Arm the observer before openPath: its promise is not a window-ready signal. No blur here on Windows; the opener
  // that appeared and then dropped behind KINAN is exactly what the observer fixes.
  const watch=watchFileWindow(p.win,item.path);
  const opened=!(await shell.openPath(item.path));
  if(!opened)watch.cancel();
  else if(process.platform!=='win32')handOverFocus(p);
  return opened;
 }));
 handle('download-edit-image',once('image-edit',async(p,id)=>{
  if(p.private||typeof id!=='string')return false;
  const file=store.downloads.find(d=>d.id===id)?.path;
  const stillAllowed=()=>!p.win?.isDestroyed?.()&&completedFile(id,file);
  if(typeof file!=='string'||!path.isAbsolute(file)||EDITOR_FILES.kindOf(file)!=='picture'||!stillAllowed())return false;
  try{
   if(!await imageEditorReady(p)||!stillAllowed())return false;
   const picture=await EDITOR_FILES.readPicture(file);
   if(!picture.ok||!stillAllowed())return false;
   const wc=p.win.webContents;if(!wc||wc.isDestroyed())return false;
   wc.send('kinan:open-image-editor',{dataUrl:picture.dataUrl,name:picture.name,token:picture.token});
   return true;
  }catch{return false}
 },0));
 handle('download-open',once('folder',async(p,id)=>{
   const item=store.downloads.find(d=>d.id===id),file=item?.path;
   if(!file||item.status!=='completed'||downloadScanBlocked(item)||!await fileExists(file)||p.win?.isDestroyed?.())return false;
   // This only reveals the containing folder. It does not open or drag the download itself.
   if(!store.downloads.some(d=>d.id===id&&d.path===file&&d.status==='completed'&&!downloadScanBlocked(d)))return false;
   shell.showItemInFolder(file);handOverFocus(p);return true;
 }));
 // Drag a finished download out of a list onto a page (an upload box), the desktop or a folder. One path for the main
 // window's lists (download-drag below) and the floating downloads window (floating-browser-feature.js): only a
 // finished download of this profile that still exists, never one Defender flagged and kept (never opened from the
 // list, so never dragged out either). Answers whether the drag started, so a list can say a refused one.
 function dragOut(contents,id){
  if(!contents||typeof contents.startDrag!=='function'||typeof id!=='string')return false;
  const item=store.downloads.find(d=>d.id===id);
  if(!item||item.status!=='completed'||typeof item.path!=='string'||!path.isAbsolute(item.path))return false;
  if(downloadScanBlocked(item))return false;
  try{if(!fs.statSync(item.path).isFile())return false}catch{return false}
  try{contents.startDrag({file:item.path,icon:dragIcons.get(id)||genericDragIcon()});return true}catch(error){console.warn('Dragging a download failed:',fileErrorCode(error));return false}
 }
 // The list sends only the download's id; main's handle() already took the sender as this window (p.win.webContents).
 handle('download-drag',(p,id)=>!!p&&!p.private&&dragOut(p.win?.webContents,id));
 return{dragIcon:id=>dragIcons.get(id)||genericDragIcon(),dragOut};
}
module.exports={registerDownloadIpc};
