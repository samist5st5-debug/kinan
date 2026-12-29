'use strict';
// Behaviour of the autofill settings IPC module on its own (moved out of main.js): answering a save offer (save, not now,
// never for this site), the never-save list, with private windows refused, stale or foreign offers ignored, and every window told.
const assert=require('node:assert/strict');
const {registerAutofillIpc}=require('../electron/vault/autofill-ipc.js');
(async()=>{
 const channels={};let store={autoSavePasswords:true,autofillNeverSites:[]},entries=[],saves=0,told=0;
 registerAutofillIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,notify:()=>told++,persist:()=>{return true},profiles:new Map([[1,{}],[2,{}]]),
  saveVault:next=>{saves++;entries=next;return true},vaultEntries:()=>entries.map(e=>({...e}))});
 assert.deepEqual(Object.keys(channels).sort(),['autofill-never-list','autofill-never-remove','autofill-save-response'],'the same three channels as before the move');
 const offer=(extra={})=>({entry:{category:'password',origin:'https://example.com',username:'alice',password:'pw',title:'example.com'},digest:'d'+Math.random(),at:Date.now(),tabId:5,origin:'https://example.com',choices:null,...extra});
 const page=(over={})=>({private:false,activeId:5,autofillCandidates:new Map(),dismissedAutofill:new Set(),...over});
 let p=page();p.autofillCandidates.set('t',offer());
 assert.equal(await channels['autofill-save-response'](page({private:true}),'t',true),false);assert.equal(await channels['autofill-save-response'](p,'missing',true),false);
 assert.equal(await channels['autofill-save-response'](p,'t',true),true);assert.equal(saves,1);assert.equal(entries.length,1);assert.equal(told,2,'every window is told');assert(!p.autofillCandidates.has('t'),'an offer is single use');
 p=page({activeId:9});p.autofillCandidates.set('t',offer());assert.equal(await channels['autofill-save-response'](p,'t',true),false,'an offer from another tab is refused');assert.equal(saves,1);
 p=page();p.autofillCandidates.set('t',offer({at:Date.now()-700000}));assert.equal(await channels['autofill-save-response'](p,'t',true),false,'a stale offer is refused');
 p=page();const dig=offer();p.autofillCandidates.set('t',dig);assert.equal(await channels['autofill-save-response'](p,'t',false),true);assert(p.dismissedAutofill.has(dig.digest),'"Not now" remembers the exact data');
 store.autoSavePasswords=false;p=page();p.autofillCandidates.set('t',offer());assert.equal(await channels['autofill-save-response'](p,'t',true),false,'saving switched off refuses');store.autoSavePasswords=true;
 p=page();p.autofillCandidates.set('a',offer());p.autofillCandidates.set('b',offer({origin:'https://example.com'}));p.autofillCandidates.set('c',offer({origin:'https://other.example'}));
 assert.equal(await channels['autofill-save-response'](p,'a','never'),true);assert.deepEqual(channels['autofill-never-list'](page()),['https://example.com']);assert(!p.autofillCandidates.has('b')&&p.autofillCandidates.has('c'),'the other offers for that site go too');
 assert.deepEqual(channels['autofill-never-list'](page({private:true})),[]);
 assert.equal(channels['autofill-never-remove'](page({private:true}),'https://example.com'),false);assert.equal(channels['autofill-never-remove'](page(),5),false);assert.equal(channels['autofill-never-remove'](page(),'https://nothing.example'),false);
 assert.equal(channels['autofill-never-remove'](page(),'https://example.com'),true);assert.deepEqual(channels['autofill-never-list'](page()),[]);
 console.log('PASS autofill IPC module: three channels as before, save/not-now/never answered, single-use fresh offers of the right tab only, never list managed, private windows refused, every window told.');
})().catch(error=>{console.error(error);process.exitCode=1});
