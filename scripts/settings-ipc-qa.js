'use strict';
// Behaviour of the settings IPC module on its own (moved out of main.js): sign-in memory preference, autofill switches,
// interface preferences, shortcut changes and running a shortcut, with private windows refused and the replaced store followed.
const assert=require('node:assert/strict');
const {registerSettingsIpc}=require('../electron/settings-ipc.js');
(async()=>{
 const channels={},events=[];let diskOK=true;let store={autofillEnabled:true,autoSavePasswords:true,shortcuts:{},uiPreferences:{}},persists=0,purges=0,checkpoints=0,firstRunClaims=0;
 const logins={purge:()=>purges++,checkpoint:async()=>{checkpoints++}},accountLogins=new Map([['a',{purge:()=>purges++,checkpoint:async()=>{checkpoints++}}]]);
 registerSettingsIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,storeWriter:require('../electron/store-writer.js').createStoreWriter({getStore:()=>store,persist:()=>{persists++;return diskOK}}),getLoginSessions:()=>logins,accountLogins,
  applyShellZoom:(p,scale)=>events.push('zoom:'+scale),notify:()=>events.push('notify'),persist:()=>{persists++;return diskOK},profiles:new Map([[1,{}]]),runCommand:(p,id,target)=>events.push('run:'+id+':'+target),
  claimSetup:()=>{firstRunClaims++;return firstRunClaims===1},version:'1.2.3'});
 const expected=['ui-storage-recovery','login-session-preference','autofill-settings','ui-preferences','ui-preferences-set','shortcuts-set','shortcut-run'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the same seven channels as before the move');
 const normal={private:false,activeId:7},priv={private:true};
 const privateRead=channels['ui-preferences'](priv);
 assert.equal(privateRead.setup,false,'a private window never claims the setup');assert.equal(firstRunClaims,0);
 const firstRead=channels['ui-preferences'](normal);
 assert.equal(firstRead.setup,true,'the first normal window gets the setup');assert.equal(firstRead.version,'1.2.3');
 assert.equal(firstRead.onboardingSeen,undefined);assert.equal(firstRead.tourPreview,undefined);assert.equal(firstRead.welcome,undefined);
 assert.equal(channels['ui-preferences'](normal).setup,false,'only one window gets the setup in a session');
 assert.equal(channels['ui-preferences-set'](priv,{setupSeenVersion:'1.2.3'}),false,'a private window never saves the setup as seen');
 assert.equal(store.uiPreferences.setupSeenVersion,undefined);
 assert.equal(channels['ui-preferences-set'](normal,{setupSeenVersion:'1.2.3'}),true);
 assert.equal(store.uiPreferences.setupSeenVersion,'1.2.3');
 assert.equal(channels['ui-preferences'](normal).ui.setupSeenVersion,'1.2.3','the seen version is kept in the profile');
 assert.equal(channels['ui-storage-recovery'](priv),null);store.uiStorageRecovery={x:1};assert.deepEqual(channels['ui-storage-recovery'](normal),{x:1});
 assert.equal(await channels['login-session-preference'](priv,true),false);assert.equal(await channels['login-session-preference'](normal,'yes'),false);
 assert.equal(await channels['login-session-preference'](normal,false),true);assert.equal(store.restoreLoginSessions,false);assert.equal(purges,2,'turning it off clears the main and account sign-ins');
 assert.equal(await channels['login-session-preference'](normal,true),true);assert.equal(checkpoints,2,'turning it on saves them');
 assert.deepEqual(channels['autofill-settings'](priv,{autofillEnabled:false}),{autofillEnabled:true,autoSavePasswords:true});assert.equal(store.autofillEnabled,true,'private windows change nothing');
 const was=persists;assert.deepEqual(channels['autofill-settings'](normal,{autofillEnabled:false,autofillOnLoad:true,autoSavePasswords:'no'}),{autofillEnabled:false,autoSavePasswords:true});assert.equal(store.autofillOnLoad,true);assert.equal(persists,was+1);
 events.length=0;assert.equal(channels['ui-preferences-set'](priv,{dashboardLayout:{fontScale:'large'}}),false);assert.deepEqual(events,['zoom:large'],'the interface size still applies in a private window');
 assert.equal(channels['ui-preferences-set'](normal,null),false);
 assert.equal(channels['shortcuts-set'](priv,'x','y').ok,false);assert.equal(channels['shortcuts-set'](normal,'reset').ok,true);assert(store.shortcuts&&typeof store.shortcuts==='object');
 events.length=0;channels['shortcut-run'](normal,'new-tab');channels['shortcut-run'](normal,'new-tab',3);assert.deepEqual(events,['run:new-tab:7','run:new-tab:3'],'runs on the active tab unless one is named');
 store={autofillEnabled:'replaced',autoSavePasswords:true,shortcuts:{},uiPreferences:{}};assert.equal(channels['autofill-settings'](normal,{}).autofillEnabled,'replaced','the handlers follow a store main replaced');
 diskOK=false;assert.equal(channels['ui-preferences-set'](normal,{theme:'midnight'}),false,'a failed theme save is reported');assert.equal(channels['shortcuts-set'](normal,'reset').ok,false);diskOK=true;
 console.log('PASS settings IPC module: seven channels as before, sign-in memory purge/checkpoint, autofill switches, interface size in private windows, shortcuts, run on the right tab, replaced store followed.');
})().catch(error=>{console.error(error);process.exitCode=1});
