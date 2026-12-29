'use strict';
// Clipboard manager watcher (electron/clipboard-ipc.js) with an asynchronous clipboard, as this Electron's is
// (readText() answers a Promise; owner 2026-12-11: nothing was ever recorded). External copies are recorded, a vault
// secret and a copy made while a private window is focused are not, pinned items survive the 50 cap, the panel's own
// paste is not recorded again, and "clear on close" empties the history before the profile is written.
const assert=require('node:assert/strict');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const {registerClipboardIpc,MAX_ITEMS}=require('../electron/clipboard-ipc.js');
(async()=>{
 let text='',privateFocused=false,persisted=0, vaultLocked=false;
 const store={clipboardHistory:[],clipboardClearOnClose:false},handlers={};
 let reads=0;
 const events={};
 const clipboard={readText:async()=>{reads++;return text},writeText:async value=>{text=value}};
 const storeWriter={update:({apply})=>{apply(store);return{ok:true}}};
 const api=registerClipboardIpc({handle:(name,fn)=>{handlers[name]=fn},clipboard,getStore:()=>store,storeWriter,safeStorage:fakeSafeStorage(),
  getVaultSecrets:()=>{if(vaultLocked)throw Error('locked');return ['S3cret-Passw0rd','4111111111111111','7a+b','pin']},isPrivateFocused:()=>privateFocused,
  app:{on:(event,fn)=>{events[event]=fn}},persistNow:()=>{persisted++}});
 const tick=()=>new Promise(r=>setTimeout(r,0));
 await tick();
 const copy=async value=>{text=value;await api.poll()};
 const recording=on=>handlers['clipboard-settings-set'](null,{recording:on});
 handlers['clipboard-settings-set'](null,true);
 handlers['clipboard-settings-set'](null,false);
 await copy('before consent');
 assert.equal(reads,0,'registration and polling do not read without consent');
 assert.equal((await handlers['clipboard-get']()).recording,false);
 assert.equal(recording(true).recording,true);await tick();
 await api.poll();assert.deepEqual(api.items(),[],'ignore the initial contents');
 await copy('hello from another program');
 assert.deepEqual(api.items().map(i=>i.text),['hello from another program'],'an outside copy is recorded');
 await copy('S3cret-Passw0rd');await copy('my card 4111111111111111 here');
 assert.equal(api.items().length,1,'a vault password or card number is never recorded');
 await copy('token 7a+b is copied');await copy('value: pin.');
 assert.equal(api.items().length,1,'delimited short vault secrets are not written');
 await copy('painting is ordinary');
 assert.equal(api.items().length,2,'a short secret may not hide arbitrary ordinary words');
 await handlers['clipboard-remove'](null,api.items()[0].id);
 assert.equal(store.clipboardHistory.method,'safeStorage','profile only holds the encrypted history');
 assert(!JSON.stringify(store.clipboardHistory).includes('hello from another program'));
 const beforePrivate=reads;
 privateFocused=true;events['browser-window-focus']();await copy('typed in a private window');
 assert.equal(reads,beforePrivate,'no reads while private');
 privateFocused=false;events['browser-window-blur']();await tick();await api.poll();
 privateFocused=true;events['browser-window-focus']();text='short private focus';
 privateFocused=false;events['browser-window-focus']();await tick();await api.poll();
 // A read that was still pending when recording stopped must not land after re-enabling.
 const originalRead=clipboard.readText;
 let release;
 clipboard.readText=()=>new Promise(resolve=>{release=resolve});
 const pending=api.poll();
 assert.equal(recording(false).recording,false);
 clipboard.readText=originalRead;
 const beforeOff=reads;await copy('copied while off');assert.equal(reads,beforeOff);
 assert.equal(recording(true).recording,true);await tick();await api.poll();
 release('stale pending read');await pending;
 assert.equal(api.items().length,1,'private, paused and stale clipboard contents are not recorded');
 const first=api.items()[0];
 assert.equal((await handlers['clipboard-pin'](null,first.id,true)).pinned,true);
 await copy('ordinary clipboard item');
 await copy(first.text);
 assert(api.items().some(i=>i.id===first.id&&i.pinned),'copying a pinned item again preserves its pin and identity');
 vaultLocked=true; await copy('clipboard fixture while storage is locked'); vaultLocked=false;
 assert(!api.items().some(i=>i.text==='clipboard fixture while storage is locked'),'the watcher pauses when sensitivity cannot be checked');
 for(let i=0;i<MAX_ITEMS+5;i++)await copy('item '+i);
 assert.equal(api.items().length,MAX_ITEMS,'at most '+MAX_ITEMS+' items');
 assert(api.items().some(i=>i.id===first.id&&i.pinned),'a pinned item is never pushed out');
 const target=api.items().find(i=>i.text==='item 30');
 assert.equal((await handlers['clipboard-paste'](null,target.id)).ok,true);
 assert.equal(text,'item 30','paste puts the text on the system clipboard');
 const before=api.items()[0].text;await api.poll();
 assert.equal(api.items()[0].text,before,'the panel\'s own paste is not recorded again as a new copy');
 await handlers['clipboard-pin'](null,target.id,true);
 const kept=api.items().filter(i=>i.pinned);
 api.clearForQuit();assert.equal(persisted,0,'clear on close off: a decided quit keeps the history');assert.equal(events['before-quit'],undefined,'no clearing before the quit is decided');
 for(let i=0;i<2;i++){
  assert.equal((await handlers['clipboard-clear']()).ok,true);
  assert.deepEqual((await handlers['clipboard-get']()).items,kept);
 }
 await handlers['clipboard-pin'](null,target.id,false);
 await handlers['clipboard-clear']();
 assert.deepEqual(api.items().map(i=>i.id),[first.id]);
 assert.equal((await handlers['clipboard-remove'](null,first.id)).ok,true);
 assert.equal((await handlers['clipboard-clear']()).ok,true);
 assert.deepEqual(api.items(),[]);
 await copy('close fixture');
 await handlers['clipboard-pin'](null,api.items()[0].id,true);
 handlers['clipboard-settings-set'](null,true);
 api.clearForQuit();
 assert.deepEqual(store.clipboardHistory,[],'clear on close empties the saved history');assert.equal(persisted,1);
 const old={id:'migration-check',text:'a legacy text',pinned:true,at:123};
 const legacy={clipboardHistory:[old]}, freshHandlers={};
 const make=(safeStorage,subject=legacy)=>registerClipboardIpc({handle:(name,fn)=>{freshHandlers[name]=fn},
  clipboard,getStore:()=>subject,safeStorage,storeWriter:{update:({apply})=>{apply(subject);return{ok:true}}},
  getVaultSecrets:()=>[],isPrivateFocused:()=>false});
 const off=make(fakeSafeStorage({available:false}));off.stop();
 const locked=await freshHandlers['clipboard-get']();
 assert.deepEqual(locked.items,[]);
 assert.deepEqual(legacy.clipboardHistory,[old],'legacy profile remains intact while protection is unavailable');
 const migrate=make(fakeSafeStorage());migrate.stop();
 const migrated=await freshHandlers['clipboard-get']();
 assert.deepEqual(migrated.items,[old]);
 assert.equal(legacy.clipboardHistory.method,'safeStorage');
 const restart=make(fakeSafeStorage());restart.stop();
 assert.deepEqual((await freshHandlers['clipboard-get']()).items,[old],'a fresh instance decodes the saved pin and timestamp');
 const sealed=legacy.clipboardHistory;
 const broken=make(fakeSafeStorage({failDecrypt:true}));broken.stop();
 assert.deepEqual((await freshHandlers['clipboard-get']()).items,[]);
 assert.equal(legacy.clipboardHistory,sealed,'decrypt failure does not overwrite protected history');
 console.log('OK clipboard watcher: async clipboard, vault secrets, private window, pin cap, own paste, clear on close');
})().catch(e=>{console.error(e);process.exit(1)});
