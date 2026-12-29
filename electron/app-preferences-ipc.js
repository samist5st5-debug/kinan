'use strict';
const {liveStore}=require('./live-store.js');
// Application preferences IPC (language, new tab, profile name, system info, default apps, performance, reset, browser preferences), moved out of main.js with the handler code unchanged. Normal windows only where they write.
const I18N = require('../ui/i18n.js');
const SHORTCUTS=require('../ui/shortcuts.js');
const TAB_SLEEP=require('./tab-sleep.js');
const os=require('node:os');
const LOAD_TIMINGS=require('./load-timings.js');
const {createDefaultBrowserReader}=require('./default-browser.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerAppPreferencesIpc({handle,getStore,storeWriter,app,dialog,shell,APPLICATION_VERSION,searchHome,HOME,nativeText,newTab,notify,profiles,services}){
 const store=liveStore(getStore);
 const defaultBrowser=createDefaultBrowserReader({isDefaultProtocolClient:protocol=>app.isDefaultProtocolClient(protocol)});
 const notifyEvery=()=>{for(const profile of profiles.values())notify(profile)};
handle('set-language',(p,lang)=>{
  if(!I18N.supported.includes(lang))return false;
  // language.changed updates the jump list, window titles, shells (window-controller.js) and Hark cards (hark-controller.js).
  return storeWriter.update({apply:s=>{s.language=lang},source:'set-language'}).ok;
});
handle('new-tab',(p,u,accountId)=>newTab(p,u||(store.newTabMode==='kinan'?HOME:searchHome()),false,typeof accountId==='string'?accountId:null));
handle('profile-update',(p,name)=>{
  if(typeof name!=='string')return false;
  const normalized=name.trim().slice(0,48);
  if(!normalized)return false;
  return storeWriter.update({apply:s=>{s.localProfile={name:normalized}},notify:notifyEvery}).ok;
});
handle('system-info',()=>{
  const metrics=app.getAppMetrics();
  const memoryKb=metrics.reduce((sum,item)=>sum+(item.memory?.workingSetSize||0),0);
  return {
    version:APPLICATION_VERSION,
    platform:process.platform,arch:process.arch,
    logicalProcessors:os.cpus().length,
    memoryMB:Math.round(memoryKb/1024),
    processCount:metrics.length,
    storage:'local',
    loads:LOAD_TIMINGS.summary()
  };
});
// Windows 10/11 never lets an app make itself the default browser silently; the closest is opening KINAN's own
// page in Settings › Default apps, where one "Set default" press does it. The installer registers KINAN under
// RegisteredApplications as "KINAN Browser" in HKCU for a per-user install and HKLM for a per-machine one. A
// Windows build that does not know the parameter opens the Default apps list instead.
const defaultAppsUri=()=>'ms-settings:defaultapps?'+(/[\\/]AppData[\\/]Local[\\/]/i.test(process.execPath)?'registeredAppUser':'registeredAppMachine')+'='+encodeURIComponent('KINAN Browser');
// Windows keeps the default browser choice to itself (a signed UserChoice), so KINAN only reads it here (its ProgId
// against the installer's KINANBrowserHTML, default-browser.js) and opens the Settings page below; nothing sets it silently.
handle('default-browser-state',()=>defaultBrowser.state());
handle('system-default-apps',()=>process.platform==='win32'?
  shell.openExternal(defaultAppsUri()).catch(()=>shell.openExternal('ms-settings:defaultapps')).then(()=>true,()=>false):false);
handle('performance-preference',(p,key,value)=>{
  if(!p.private&&key==='tabSleepMinutes'&&TAB_SLEEP.CHOICES.includes(value)){
    return storeWriter.update({apply:s=>{s.tabSleepMinutes=value},notify:notifyEvery}).ok;
  }
  if(!p.private&&key==='tabSleepNever'&&Array.isArray(value)){
    const hosts=TAB_SLEEP.normalizeHosts(value);
    return storeWriter.update({apply:s=>{s.tabSleepNever=hosts},notify:notifyEvery}).ok;
  }
  if(!p.private&&key==='hardwareAcceleration'&&[0,1].includes(value)){
    return storeWriter.update({apply:s=>{s.hardwareAcceleration=value===1;delete s.hardwareAccelerationAutoOff;if(value===1){delete s.hardwareVideoDecode;delete s.hardwareVideoDecodeAutoOff}},notify:notifyEvery}).ok;
  }
  if(p.private||key!=='restoreTabLimit'||![10,20,35].includes(value))return false;
  return storeWriter.update({apply:s=>{s.restoreTabLimit=value},notify:notifyEvery}).ok;
});
handle('browser-settings-reset',async p=>{
  const yes=nativeText('kxResetConfirm'),cancel=nativeText('cancel');
  const result=await dialog.showMessageBox(p.win,{
    type:'warning',buttons:[cancel,yes],defaultId:0,cancelId:0,danger:true,noLink:true,
    title:nativeText('kxResetSettings'),message:nativeText('kxResetWarning')
  });
  if(result.response!==1)return false;
  // The ad blocker saves its own switch through the service manager; the rest is one change.
  await services.updateSettings('kinan.adblock',{enabled:true});
  return storeWriter.update({apply:s=>{
    s.searchEngine='google';s.startupMode='restore';s.newTabMode='google';delete s.httpsFirst;delete s.downloadScan;delete s.stripTracking;delete s.pipKeepPlaying;delete s.quickPeekNoHistory;
    s.downloadAskLocation=false;s.restoreTabLimit=35;s.adBlockEnabled=true;
    s.sitePermissions={};s.sitePermissionTimes={};s.shortcuts=SHORTCUTS.defaults();
  },notify:notifyEvery}).ok;
});
handle('browser-preference',(p,key,value)=>{
  const allowed={
    searchEngine:['google','duckduckgo','bing','brave','qwant','startpage'],
    startupMode:['restore','home','google'],
    newTabMode:['google','kinan'],
    // Security switches (0.9.79): HTTPS first (security-pages.js) and Defender's scan of finished downloads.
    httpsFirst:[true,false],
    downloadScan:[true,false],
    // Remove known tracking parameters (utm_*, fbclid, gclid...) and link pings (tracking-params.js); on by default.
    stripTracking:[true,false],
    // Keep a Picture-in-Picture video playing when the site pauses it without a click (page-preload.js); on by default.
    pipKeepPlaying:[true,false],
    // Quick Peek: peeks are not recorded in history unless opened as a tab (quick-peek.js); on by default.
    quickPeekNoHistory:[true,false],
    // Printing: keep Windows' own print dialog for every print request (print-preview.js); off by default.
    windowsPrintDialog:[true,false]
  };
  if(!allowed[key]?.includes(value))return false;
  return storeWriter.update({apply:s=>{s[key]=value},notify:notifyEvery}).ok;
});
}
module.exports={registerAppPreferencesIpc};
