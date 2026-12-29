'use strict';
// Behaviour of the vault IPC module on its own (moved out of main.js): the redacted list, reveal/copy behind a fresh
// native confirmation every time, vault lock during confirmation, save/remove/duplicates announced to every window,
// the Chrome password import, and private windows refused.
const assert=require('node:assert/strict');
const {registerVaultIpc}=require('../electron/vault/vault-ipc.js');
const VAULT=require('../electron/vault/secure-vault.js');
(async()=>{
 const channels={};let entries=[VAULT.normalizeEntry({id:'a',category:'password',origin:'https://example.com',username:'alice',password:'secret-a'}),VAULT.normalizeEntry({id:'b',category:'password',origin:'https://example.com',username:'bob',password:'secret-b'})],saves=0,told=0,answer=0,dialogs=0,clip='',locked=false,during=null;
 const clipboard={writeText:async t=>{clip=t},readText:()=>clip,clear:()=>{clip=''}};
 const dialog={showMessageBox:async()=>{dialogs++;const hook=during;during=null;if(hook)hook();return{response:answer}},showOpenDialog:async()=>({canceled:true,filePaths:[]})};
 registerVaultIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},vaultEntries:()=>locked?[]:entries.map(e=>({...e})),saveVault:next=>{saves++;entries=next;return true},
  profiles:new Map([[1,{}],[2,{}]]),notify:()=>{told++},nativeText:key=>key,dialog,clipboard});
 const expected=['vault-list','vault-password-action','vault-save','vault-duplicates','vault-remove-duplicates','vault-remove','vault-import-passwords'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the same seven channels as before the move');
 const normal={private:false,win:{}},priv={private:true,win:{}};
 assert.deepEqual(channels['vault-list'](priv),[],'nothing listed in a private window');
 assert(channels['vault-list'](normal).every(e=>!JSON.stringify(e).includes('secret-a')&&!JSON.stringify(e).includes('secret-b')),'the list never carries a password');
 // Reveal/copy: fresh confirmation every time (even repeated same entry), default refuse, private refused.
 assert.equal((await channels['vault-password-action'](priv,'a','reveal')).ok,false);assert.equal(dialogs,0);
 answer=1;const refused=await channels['vault-password-action'](normal,'a','reveal');assert.equal(refused.ok,false);assert.equal(refused.cancelled,true);assert.equal(dialogs,1);
 answer=0;assert.equal((await channels['vault-password-action'](normal,'a','reveal')).value,'secret-a');assert.equal(dialogs,2);
 assert.equal((await channels['vault-password-action'](normal,'a','reveal')).value,'secret-a');assert.equal(dialogs,3,'repeating the same reveal asks again');
 assert.equal((await channels['vault-password-action'](normal,'b','reveal')).value,'secret-b');assert.equal(dialogs,4,'second entry also confirms');
 assert.equal((await channels['vault-password-action'](normal,'a','copy')).ok,true);assert.equal(clip,'secret-a');assert.equal(dialogs,5,'copy does not reuse the reveal approval');
 assert.equal((await channels['vault-password-action'](normal,'a','copy')).ok,true);assert.equal(dialogs,6,'repeating the same copy asks again');
 assert.equal((await channels['vault-password-action'](normal,'a','copy-username')).ok,true);assert.equal(clip,'alice');assert.equal(dialogs,6,'the user name needs no confirmation');
 answer=1;const beforeCancel=clip;const cancelledCopy=await channels['vault-password-action'](normal,'b','copy');assert.equal(cancelledCopy.ok,false);assert.equal(cancelledCopy.cancelled,true);assert.equal(clip,beforeCancel,'cancelled copy writes nothing');assert.equal(dialogs,7);answer=0;
 // A locked vault returns or writes nothing, including when it locks while the dialog is open.
 locked=true;const beforeLock=clip,lockDialogs=dialogs;
 assert.equal(JSON.stringify(await channels['vault-password-action'](normal,'a','reveal')),'{"ok":false}','locked vault reveals nothing');
 assert.equal(JSON.stringify(await channels['vault-password-action'](normal,'a','copy')),'{"ok":false}','locked vault copies nothing');
 assert.equal(clip,beforeLock);assert.equal(dialogs,lockDialogs,'no dialog or secret from a locked vault');locked=false;
 during=()=>{locked=true};assert.equal(JSON.stringify(await channels['vault-password-action'](normal,'a','reveal')),'{"ok":false}','lock during confirmation reveals nothing');assert.equal(dialogs,lockDialogs+1);assert.equal(locked,true);locked=false;
 during=()=>{locked=true};assert.equal(JSON.stringify(await channels['vault-password-action'](normal,'a','copy')),'{"ok":false}','lock during confirmation copies nothing');assert.equal(dialogs,lockDialogs+2);assert.equal(clip,beforeLock);assert.equal(locked,true);locked=false;
 assert.equal((await channels['vault-password-action'](normal,'a','bogus')).ok,false);assert.equal((await channels['vault-password-action'](normal,'missing','reveal')).ok,false);assert.equal(dialogs,lockDialogs+2);
 // Save, remove: saved and every window told; private refused.
 assert.equal(await channels['vault-save'](priv,{category:'password',origin:'https://b.example',username:'carol',password:'pw'}),false);assert.equal(saves,0);
 assert.equal(await channels['vault-save'](normal,{category:'password',origin:'https://b.example',username:'carol',password:'pw'}),true);assert.equal(saves,1);assert.equal(told,2);assert.equal(entries.length,3);
 const id=entries.find(e=>e.origin==='https://b.example').id;
 assert.equal(await channels['vault-remove'](priv,id),false);assert.equal(await channels['vault-remove'](normal,'missing'),false);assert.equal(await channels['vault-remove'](normal,id),true);assert.equal(entries.length,2);assert.equal(told,4);
 assert.deepEqual(channels['vault-duplicates'](priv),[]);assert.equal(await channels['vault-remove-duplicates'](priv,''),0);
 // Import: private and a cancelled picker change nothing.
 assert.equal((await channels['vault-import-passwords'](priv)).status,'private');assert.equal((await channels['vault-import-passwords'](normal)).status,'canceled');assert.equal(saves,2,'nothing saved by a refused or cancelled import');
 console.log('PASS vault IPC module: seven channels as before, redacted list, fresh reveal/copy confirmation including repeats, cancellation and vault lock block values/clipboard, save/remove announced, import guarded, private windows refused.');
})().catch(error=>{console.error(error);process.exitCode=1});
