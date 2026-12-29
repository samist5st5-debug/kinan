'use strict';
// Behaviour of the apps IPC module on its own (moved out of main.js): adding a program (exe/lnk only, optional icon, private
// refused), launching one that exists, removing one, and the site icon lookups, with every window told after a change.
const assert=require('node:assert/strict');
const {registerAppsIpc}=require('../electron/apps-ipc.js');
(async()=>{
 const channels={};let store={apps:[{id:'x',name:'Me',path:__filename},{id:'gone',name:'Gone',path:'/definitely/not/here.exe'}]},told=0,picks=[],opened=[];
 const service={getIcon:async url=>'icon:'+url,cache:{'a.example':'data:image/png;base64,AAAA','b.example':'data:image/jpeg;base64,AAAA'}};
 let acceptSave=true;
 const warn=console.warn;console.warn=()=>{};
 registerAppsIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,getSiteIconService:()=>service,
  dialog:{showOpenDialog:async()=>picks.shift()},shell:{openPath:async f=>{opened.push(f);return ''}},nativeImage:{createFromBuffer:()=>({isEmpty:()=>true})},nativeText:x=>x,notify:()=>told++,persist:()=>acceptSave,
  profiles:new Map([[1,{}],[2,{}]]),safeWebURL:u=>/^https?:/.test(u),systemAppIcon:async f=>'sys:'+f});
 assert.deepEqual(Object.keys(channels).sort(),['add-app','launch-app','remove-app','site-icon','site-icon-cached'],'the same five channels as before the move');
 const normal={private:false,win:{}},priv={private:true,win:{}};
 assert.equal(await channels['site-icon']({},5),'');assert.equal(await channels['site-icon']({},'x'.repeat(3000)),'');assert.equal(await channels['site-icon']({},'https://a.example'),'icon:https://a.example');
 assert.equal(channels['site-icon-cached'](priv,'https://a.example'),'');assert.equal(channels['site-icon-cached'](normal,'javascript:1'),'');assert.equal(channels['site-icon-cached'](normal,'https://a.example/page'),'data:image/png;base64,AAAA');assert.equal(channels['site-icon-cached'](normal,'https://b.example'),'','only PNG data URLs are returned');
 assert.equal(await channels['add-app'](priv),null);picks=[{canceled:true}];assert.equal(await channels['add-app'](normal),null);
 picks=[{canceled:false,filePaths:['C:/x/notes.txt']}];assert.equal(await channels['add-app'](normal),null,'only exe and lnk files are accepted');
 picks=[{canceled:false,filePaths:['C:/x/Tool.exe']},{canceled:true}];const entry=await channels['add-app'](normal);assert.equal(entry.name,'Tool');assert.equal(entry.icon,'sys:C:/x/Tool.exe');assert.equal(entry.customIcon,false);assert.equal(store.apps.length,3);assert.equal(told,2);
 picks=[{canceled:false,filePaths:['C:/x/Other.lnk']},{canceled:false,filePaths:['/no/such/icon.png']}];assert.equal((await channels['add-app'](normal)).customIcon,false,'an unreadable custom icon falls back to the program icon');
 assert.equal(await channels['launch-app']({},'x'),'');assert.deepEqual(opened,[__filename]);assert.equal(await channels['launch-app']({},'gone'),'appMissing');assert.equal(await channels['launch-app']({},'nobody'),'appMissing');
 const count=store.apps.length;channels['remove-app']({},'x');assert.equal(store.apps.length,count-1);assert(!store.apps.some(a=>a.id==='x'));
 store={apps:[{id:'z',name:'Z',path:__filename}]};assert.equal(await channels['launch-app']({},'z'),'','the handlers follow a store main replaced');
 const before=structuredClone(store.apps),messages=told;
 acceptSave=false;
 picks=[{canceled:false,filePaths:['C:/x/New.exe']},{canceled:true}];
 assert.equal(await channels['add-app'](normal),null);
 assert.deepEqual(store.apps,before);
 assert.equal(channels['remove-app'](normal,'z'),false);
 assert.deepEqual(store.apps,before);
 assert.equal(told,messages,'no announcements for rejected edits');
 acceptSave=true;
 assert.equal(channels['remove-app'](normal,'unknown'),false);
 assert.equal(told,messages);
 console.warn=warn;
 console.log('PASS apps IPC module: five channels as before, exe/lnk only with icon fallback, private refused, launch only what exists, remove, cached icons PNG only, every window told.');
})().catch(error=>{console.error(error);process.exitCode=1});
