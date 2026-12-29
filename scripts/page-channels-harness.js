'use strict';
// Registers the page channels module (electron/page-channels-ipc.js) for a test that builds its own fake main-process
// context: whatever the test context provides is passed on, everything else is a harmless default.
const {registerPageChannelsIpc}=require('../electron/page-channels-ipc.js');
module.exports=(listeners,context,extra={})=>{
 // Extracted main-channel wrappers use the same exact floating-sender resolver as production.
 context.floatingSender=require('../electron/floating/floating-browser-feature.js').floatingSender;
 context.floatingBrowser=null;
 return registerPageChannelsIpc({
 showOffer:({rows,choose})=>{
  listeners.picker=rows;
  choose(0);
  return ()=>{};
 },
 onPage:(name,fn)=>{listeners[name]=fn},getStore:()=>context.store,getAdBlocker:()=>null,adBlockOn:()=>false,blockingOffForPage:()=>false,
 fieldMemory:{enabledFor:()=>false,memory:{},readable:true,save(){return true}},findPageOwner:context.findPageOwner||(()=>null),matchingVault:context.matchingVault||(()=>[]),
 nativeText:context.nativeText||(key=>key),safeWebURL:context.safeWebURL||(()=>true),saveVault:context.saveVault||(()=>true),showPageContextMenu(){},setWebsiteFullscreen(){},
 vaultEntries:context.vaultEntries||(()=>[]),...extra});
};
