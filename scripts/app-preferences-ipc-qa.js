'use strict';
// Behaviour of the application preferences IPC module on its own (moved out of main.js): language, new tab, profile name,
// performance limits, browser preferences and the confirmed reset, with private windows refused and every window told.
const assert=require('node:assert/strict');
const {registerAppPreferencesIpc}=require('../electron/app-preferences-ipc.js');
(async()=>{
 const channels={},events=[];let diskOK=true;let store={language:'ar',newTabMode:'google',searchEngine:'bing',restoreTabLimit:20,adBlockEnabled:false,sitePermissions:{a:1}},answer=1;
 const win={isDestroyed:()=>false,setTitle:t=>events.push('title:'+t),webContents:{send:(c,v)=>events.push(c+':'+v)}};
 registerAppPreferencesIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,storeWriter:require('../electron/store-writer.js').createStoreWriter({getStore:()=>store,persist:()=>{return diskOK},events:{emitForKeys:(source,keys)=>events.push('event:'+source+':'+keys.join())}}),APPLICATION_VERSION:'1.2.3',searchHome:()=>'https://google.example/',HOME:'kinan://home',
  nativeText:x=>x,newTab:(p,url,pinned,account)=>{events.push('tab:'+url+':'+account);return 1},notify:()=>events.push('notify'),persist:()=>{return diskOK},profiles:new Map([[1,{win,private:false}]]),
  services:{updateSettings:async(id,v)=>events.push('service:'+id+':'+v.enabled)},
  app:{getAppMetrics:()=>[{memory:{workingSetSize:2048}},{memory:{workingSetSize:2048}}]},dialog:{showMessageBox:async()=>({response:answer})},shell:{openExternal:async()=>{}}});
 assert.deepEqual(Object.keys(channels).sort(),['browser-preference','browser-settings-reset','default-browser-state','new-tab','performance-preference','profile-update','set-language','system-default-apps','system-info'],'the eight channels from before the move, plus default-browser-state');
 const normal={private:false,win:{}},priv={private:true,win:{}};
 assert.equal(channels['set-language'](normal,'xx'),false,'an unsupported language is refused');events.length=0;assert.equal(channels['set-language'](normal,'en'),true);assert.equal(store.language,'en');assert.deepEqual(events,['event:set-language:language'],'a saved language fires language.changed (the windows and Hark follow it)');
 events.length=0;channels['new-tab'](normal,'https://x.example','work');channels['new-tab'](normal,null,5);store.newTabMode='kinan';channels['new-tab'](normal);assert.deepEqual(events,['tab:https://x.example:work','tab:https://google.example/:null','tab:kinan://home:null'],'the account id must be a string; the new-tab choice decides the default page');
 assert.equal(channels['profile-update'](priv,'Eve'),false);assert.equal(channels['profile-update'](normal,'   '),false);assert.equal(channels['profile-update'](normal,'  '+'n'.repeat(60)+'  '),true);assert.equal(store.localProfile.name.length,48,'the name is trimmed and limited');
 assert.equal(channels['performance-preference'](normal,'restoreTabLimit',99),false);assert.equal(channels['performance-preference'](normal,'restoreTabLimit',10),true);assert.equal(store.restoreTabLimit,10);assert.equal(channels['performance-preference'](priv,'restoreTabLimit',35),false);
 assert.equal(channels['browser-preference'](priv,'searchEngine','google'),false);assert.equal(channels['browser-preference'](normal,'searchEngine','altavista'),false,'only listed values');assert.equal(channels['browser-preference'](normal,'bogus','x'),false);assert.equal(channels['browser-preference'](normal,'searchEngine','brave'),true);assert.equal(store.searchEngine,'brave');
 const info=channels['system-info']();assert.equal(info.version,'1.2.3');assert.equal(info.processCount,2);assert.equal(info.memoryMB,4);
 const before=JSON.stringify(store);assert.equal(await channels['browser-settings-reset'](priv),false);answer=0;assert.equal(await channels['browser-settings-reset'](normal),false);assert.equal(JSON.stringify(store),before,'declining the confirmation resets nothing');
 answer=1;events.length=0;assert.equal(await channels['browser-settings-reset'](normal),true);assert.equal(store.searchEngine,'google');assert.equal(store.adBlockEnabled,true);assert.deepEqual(store.sitePermissions,{});assert(events.includes('service:kinan.adblock:true'),'the ad blocker follows the reset');
 assert.equal(typeof (await channels['system-default-apps']()),'boolean');
 if(process.platform!=='win32')assert.deepEqual(await channels['default-browser-state'](normal),{supported:false,isDefault:false},'the default browser is only read on Windows');
 diskOK=false;assert.equal(channels['profile-update'](normal,'Disk'),false,'a failed save is reported');assert.equal(channels['browser-preference'](normal,'searchEngine','google'),false);events.length=0;assert.equal(channels['set-language'](normal,'ar'),false);assert.deepEqual(events,[],'a failed save fires nothing');diskOK=true;
 console.log('PASS application preferences IPC module: eight channels as before plus the read-only default browser state, language follows to every window, new tab choice, profile name limited, performance and browser values checked, confirmed reset, private windows refused.');
})().catch(error=>{console.error(error);process.exitCode=1});
