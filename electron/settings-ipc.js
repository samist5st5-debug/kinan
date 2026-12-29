'use strict';
const {liveStore}=require('./live-store.js');
// Interface settings IPC (settings > privacy/autofill/appearance/shortcuts), moved out of main.js with the handler code unchanged: the saved-state recovery notice, sign-in restore preference, autofill switches, interface preferences and shortcut changes. Normal windows only.
const SHORTCUTS=require('../ui/shortcuts.js');
const {sanitizeUiPreferences,mergeUiPreferences}=require('./ui-preferences.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerSettingsIpc({handle,getStore,storeWriter,getLoginSessions,accountLogins,applyShellZoom,notify,profiles,runCommand,claimSetup,version}){
 const store=liveStore(getStore);
handle('ui-storage-recovery',p=>store.uiStorageRecovery||null);
handle('login-session-preference',async(p,enabled)=>{
 if(typeof enabled!=='boolean')return false;
 if(!storeWriter.update({apply:s=>{s.restoreLoginSessions=enabled}}).ok)return false;
 if(!enabled){getLoginSessions()?.purge();for(const item of accountLogins.values())item.purge()}
 else{await getLoginSessions()?.checkpoint();for(const item of accountLogins.values())await item.checkpoint()}
 for(const profile of profiles.values())notify(profile);return true;
});
handle('autofill-settings',(p,settings={})=>{
  if(p.private||!settings||typeof settings!=='object')return{autofillEnabled:store.autofillEnabled,autoSavePasswords:store.autoSavePasswords};
  // The reply is always what is saved now: after a failed save it shows the previous values again.
  storeWriter.update({apply:s=>{
    if(typeof settings.autofillEnabled==='boolean')s.autofillEnabled=settings.autofillEnabled;
    if(typeof settings.autoSavePasswords==='boolean')s.autoSavePasswords=settings.autoSavePasswords;
    if(typeof settings.autofillOnLoad==='boolean')s.autofillOnLoad=settings.autofillOnLoad;
    if(typeof settings.fieldHistoryEnabled==='boolean')s.fieldHistoryEnabled=settings.fieldHistoryEnabled;
  },notify:()=>{for(const profile of profiles.values())notify(profile)}});
  return{autofillEnabled:store.autofillEnabled,autoSavePasswords:store.autoSavePasswords};
});
handle('ui-preferences',p=>({ui:store.uiPreferences,language:store.language,searchEngine:store.searchEngine||'google',setup:!p.private&&claimSetup?.()===true,version:String(version||'')}));
// The shell's copy of its preferences, merged field by field (newest change wins, see ui-preferences.js), so a
// window with an older copy or a late debounced write never undoes a newer edit. Also used by the synchronous flush
// a window sends while it closes (main.js, kinan:ui-preferences-flush).
function saveUiPreferences(p,raw){
  if(!p||p.private)return false;
  const next=sanitizeUiPreferences(raw);
  if(!next)return false;
  // Merge only permitted keys, preserving unrelated saved application data.
  return storeWriter.update({apply:s=>{s.uiPreferences=mergeUiPreferences(s.uiPreferences,next)},source:'ui-preferences-set'}).ok; // theme.changed repaints open Hark cards (hark-controller.js)
}
handle('ui-preferences-set',(p,raw)=>{
  applyShellZoom(p,raw?.dashboardLayout?.fontScale);
  return saveUiPreferences(p,raw);
});
handle('shortcuts-set',(p,id,key)=>{
  const result=id==='reset'?{ok:true,bindings:SHORTCUTS.defaults()}:SHORTCUTS.change(store.shortcuts,id,key);
  if(!result.ok)return result;
  const saved=storeWriter.update({apply:s=>{s.shortcuts=result.bindings},notify:()=>{for(const profile of profiles.values())notify(profile)}});
  return saved.ok?result:{ok:false,error:'saveFailed'};
});
handle('shortcut-run',(p,id,targetId)=>runCommand(p,id,Number.isInteger(targetId)?targetId:p.activeId));
return{saveUiPreferences};
}
module.exports={registerSettingsIpc};
