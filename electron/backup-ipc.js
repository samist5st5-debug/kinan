'use strict';
const {fileErrorCode}=require('./error-log.js');
const {liveStore}=require('./live-store.js');
// Backup export and restore IPC (settings > backup), moved out of main.js. The handler code is unchanged except where it
// replaced or passed on the whole `store` or read `adBlocker` (now setStore/getStore()/getAdBlocker, because main owns them). Export writes one file;
// restore only adds what is missing, after a native confirmation, and rolls back if the save fails. Normal windows only.
const DEFAULT_BACKUP=require('./backup.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore(), setStore(next)   current profile data, and main's replacement of it after a restore
// persist()   save the profile; backupValidators   main's validators for restored data
// profiles (Map), notify(profile)   every window is told after a restore; events (internal-events.js) store.replaced
// services   the managed service registry; getAdBlocker()   the ad blocker engine once it exists
// BACKUP   the backup rules (main uses the real ones; a test may pass its own)
// dialog, app, fs, path   Electron's and Node's, passed in so the module runs (and is tested) without Electron
function registerBackupIpc({handle,getStore,persist,mutate,backupValidators,profiles,notify,services,getAdBlocker,nativeText,dialog,app,fs,path,APPLICATION_VERSION,events,BACKUP=DEFAULT_BACKUP}){
 const store=liveStore(getStore);
 mutate??=require('./profile-mutation.js').createProfileMutation({getStore,persist});
handle('backup-export',async p=>{
  const stamp=new Date().toISOString().slice(0,10);
  const chosen=await dialog.showSaveDialog(p.win,{title:nativeText('backupExport'),
    defaultPath:path.join(app.getPath('downloads'),'KINAN-Backup-'+stamp+'.json'),filters:[{name:'JSON',extensions:['json']}]});
  if(chosen.canceled||!chosen.filePath)return{status:'cancelled'};
  try{await fs.promises.writeFile(chosen.filePath,JSON.stringify(BACKUP.build(getStore(),{version:APPLICATION_VERSION}),null,1),'utf8');return{status:'saved'}}
  catch{return{status:'failed'}}
});
handle('backup-import',async p=>{
  const picked=await dialog.showOpenDialog(p.win,{title:nativeText('backupImport'),properties:['openFile'],filters:[{name:'JSON',extensions:['json']}]});
  if(picked.canceled||!picked.filePaths?.length)return{status:'cancelled'};
  let data=null;
  try{const stat=await fs.promises.stat(picked.filePaths[0]);if(stat.size<=BACKUP.MAX_BYTES)data=BACKUP.parse(await fs.promises.readFile(picked.filePaths[0],'utf8'))}catch(error){console.warn('Backup file not read:',fileErrorCode(error))}
  if(!data)return{status:'invalid'};
  const plan=BACKUP.plan(getStore(),data,backupValidators),count=BACKUP.summary(plan);
  if(!Object.values(count).some(Boolean)&&!plan.readerPrefs&&!plan.shortcuts)return{status:'nothing'};
  const lines=[['bookmarks','backupBookmarks'],['folders','backupFolders'],['sessions','sessionsTitle'],['notes','notesAllTitle'],
    ['allowedSites','blockReportManage'],['permissions','sitePermissions'],['prefs','backupPrefs'],['boards','canvasTitle'],['siteStyles','siteStyles'],['siteDark','siteDarkTitle']].filter(([k])=>count[k]).map(([k,label])=>nativeText(label)+': '+count[k]);
  const answer=await dialog.showMessageBox(p.win,{type:'question',buttons:[nativeText('cancel'),nativeText('backupRestore')],defaultId:1,cancelId:0,danger:true,noLink:true,
    title:nativeText('backupImport'),message:nativeText('backupConfirm'),detail:lines.join('\n')||nativeText('backupPrefs')});
  if(answer.response!==1)return{status:'cancelled'};
  let before,stale=false;
  const result=await mutate(target=>{
   const latest=BACKUP.plan(target,data,backupValidators);
   if(!require('node:util').isDeepStrictEqual(latest,plan)){stale=true;return null}
   before={adBlockEnabled:target.adBlockEnabled,adBlockCookies:target.adBlockCookies};
   return BACKUP.apply(target,latest,backupValidators);
  });
  if(!result)return{status:stale?'nothing':'failed'};
  if(store.adBlockEnabled!==before.adBlockEnabled)await services.updateSettings('kinan.adblock',{enabled:store.adBlockEnabled!==false});
  if(store.adBlockCookies!==before.adBlockCookies)getAdBlocker()?.setCookieBlocking(store.adBlockCookies===true);
  // store.replaced, then the events of the restored keys (a restored language renames the windows, a restored theme repaints Hark).
  const {changedKeys}=result;
  events.emit('store.replaced',{source:'backup-import',changedKeys,windowScope:'all'});
  events.emitForKeys('backup-import',changedKeys);
  for(const view of profiles.values())if(!view.win.isDestroyed())notify(view);
  return{status:'restored',count};
});
}
module.exports={registerBackupIpc};
