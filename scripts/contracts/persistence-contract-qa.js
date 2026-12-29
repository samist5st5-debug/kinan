'use strict';
// Behaviour contract for every channel that saves a user change.
//  Saved:   the reply is a success, the change is in memory and on disk, the windows are told.
//  Failed:  (disk full, no permission, file locked) the reply is a failure, the disk keeps the previous data,
//           memory goes back to the previous value, no window is told about a change, and a retry succeeds.
// Node only. It looks at replies, memory, the file on disk and window notices, never at module internals.
const assert=require('node:assert/strict'),path=require('node:path');
const {makeEnv,succeeded,ROOT}=require('./env.js');
const mod=name=>require(path.join(ROOT,'electron',name));
const ACC=mod('accounts.js');
const SPECS=[
 ['floating/floating-browser-ipc.js','registerFloatingBrowserIpc','floating-toggle',{floatingBrowserEnabled:false},(c,e)=>c['floating-toggle'](e.normal,true),s=>s.floatingBrowserEnabled,{silent:true}],
 // [module, register function, channel, initial store, call(channels,env), read(store), {silent: the calling window already shows it}]
 ['app-preferences-ipc.js','registerAppPreferencesIpc','set-language',{language:'ar'},(c,e)=>c['set-language'](e.normal,'en'),s=>s.language],
 ['app-preferences-ipc.js','registerAppPreferencesIpc','profile-update',{localProfile:{name:'Old'}},(c,e)=>c['profile-update'](e.normal,'New'),s=>s.localProfile?.name],
 ['app-preferences-ipc.js','registerAppPreferencesIpc','performance-preference: tab sleep',{tabSleepMinutes:30},(c,e)=>c['performance-preference'](e.normal,'tabSleepMinutes',0),s=>s.tabSleepMinutes],
 ['app-preferences-ipc.js','registerAppPreferencesIpc','performance-preference: restore limit',{restoreTabLimit:35},(c,e)=>c['performance-preference'](e.normal,'restoreTabLimit',10),s=>s.restoreTabLimit],
 ['app-preferences-ipc.js','registerAppPreferencesIpc','browser-preference',{searchEngine:'google'},(c,e)=>c['browser-preference'](e.normal,'searchEngine','bing'),s=>s.searchEngine],
 ['settings-ipc.js','registerSettingsIpc','ui-preferences-set',{uiPreferences:{theme:'soft'}},(c,e)=>c['ui-preferences-set'](e.normal,{theme:'midnight'}),s=>s.uiPreferences?.theme,{silent:true}],
 ['settings-ipc.js','registerSettingsIpc','login-session-preference',{restoreLoginSessions:true},(c,e)=>c['login-session-preference'](e.normal,false),s=>s.restoreLoginSessions],
 ['settings-ipc.js','registerSettingsIpc','shortcuts-set',{shortcuts:{}},(c,e)=>c['shortcuts-set'](e.normal,'reset'),s=>JSON.stringify(s.shortcuts)],
 ['download-ipc.js','registerDownloadIpc','download-preference',{downloadAskLocation:false},(c,e)=>c['download-preference'](e.normal,true),s=>s.downloadAskLocation],
 ['download-ipc.js','registerDownloadIpc','download-remove',{downloads:[{id:'a',filename:'a.txt',status:'completed'}]},(c,e)=>c['download-remove'](e.normal,'a'),s=>s.downloads.length],
 ['download-ipc.js','registerDownloadIpc','downloads-clear',{downloads:[{id:'a',filename:'a.txt',status:'completed'}]},(c,e)=>c['downloads-clear'](e.normal),s=>s.downloads.length],
 ['history-permissions-ipc.js','registerHistoryPermissionsIpc','history-remove-selected',{history:[{url:'https://a.example/',at:1},{url:'https://b.example/',at:2}]},(c,e)=>c['history-remove-selected'](e.normal,[{url:'https://a.example/',at:1}]),s=>s.history.length],
 ['history-permissions-ipc.js','registerHistoryPermissionsIpc','history-remove',{history:[{url:'https://a.example/',at:1}]},(c,e)=>c['history-remove'](e.normal,'https://a.example/',1),s=>s.history.length],
 ['history-permissions-ipc.js','registerHistoryPermissionsIpc','site-permission-set',{sitePermissions:{}},(c,e)=>c['site-permission-set'](e.normal,'https://a.example/x','geolocation','block'),s=>s.sitePermissions?.['https://a.example']?.geolocation||'',{silent:true}],
 ['browsing-data-ipc.js','registerBrowsingDataIpc','clear-on-exit-set',{clearOnExit:{}},(c,e)=>c['clear-on-exit-set'](e.normal,{history:true}),s=>s.clearOnExit?.history,{silent:true}],
 ['wallpaper-folder-ipc.js','registerWallpaperFolderIpc','wallpaper-folder-clear',{wallpaperFolder:'C:\\walls'},(c,e)=>c['wallpaper-folder-clear'](e.normal),s=>s.wallpaperFolder,{silent:true}],
 ['adblock/adblock-ipc.js','registerAdblockIpc','adblock-set-cookies',{adBlockCookies:false},(c,e)=>c['adblock-set-cookies'](e.normal,true),s=>s.adBlockCookies,{silent:true}],
 ['accounts-ipc.js','registerAccountsIpc','account-create',{accounts:[],accountRoutes:{}},(c,e)=>c['account-create'](e.normal,'Work',ACC.COLORS[1]),s=>(s.accounts||[]).length]
];
// Channels that still keep the new value in memory after a failed save. The store writer empties this list;
// a channel listed here that already rolls back, or one missing that does not, fails the contract.
const PENDING_ROLLBACK=new Set(require('./pending-rollback.json'));
(async()=>{
 const rolled=[],gaps=[];
 for(const [file,register,label,initial,call,read,opt={}] of SPECS){
  // Saved.
  let e=makeEnv(initial);mod(file)[register](e.deps());
  const before=read(e.store),r=await call(e.channels,e);
  assert(succeeded(r),label+': a saved change replies success');
  const after=read(e.store);assert.notDeepEqual(after,before,label+': the change is in memory');
  assert.deepEqual(read(e.disk()),after,label+': the change is on disk');
  if(!opt.silent)assert(e.told.length>0,label+': the windows are told');e.cleanup();
  // Failed, for each disk fault, then a retry once the disk works again.
  for(const fault of ['ENOSPC','EACCES','EBUSY']){
   e=makeEnv(initial);mod(file)[register](e.deps());e.setFault(fault);
   const r2=await call(e.channels,e);
   assert.equal(e.lastSaveError,fault,label+': exercise the selected disk fault, not a module loading error');
   assert(!succeeded(r2),label+' '+fault+': a failed save replies failure');
   assert.deepEqual(read(e.disk()),before,label+' '+fault+': the disk keeps the previous data');
   // Safety net: the whole store, not only the key this channel is about, must be as it was.
   const back=JSON.stringify(e.store)===JSON.stringify(initial)&&!e.told.length;
   (back?rolled:gaps).push(label);
   if(back){e.setFault(null);const again=await call(e.channels,e);assert(succeeded(again),label+': a retry succeeds');assert.deepEqual(read(e.disk()),after,label+': the retry is on disk')}
   e.cleanup();
  }
 }
 const gapSet=new Set(gaps);
 for(const label of gapSet)assert(PENDING_ROLLBACK.has(label),label+': memory keeps a failed change or a window was told (not listed as pending)');
 for(const label of PENDING_ROLLBACK)assert(gapSet.has(label),label+': already rolls back, remove it from pending-rollback.json');
 console.log('PASS persistence contract: '+SPECS.length+' saving channels × 3 disk faults; failure replied, disk kept'+(gapSet.size?', '+gapSet.size+' still pending memory rollback':', memory rolled back, nobody told, retry saved')+'.');
})().catch(e=>{console.error(e);process.exit(1)});
