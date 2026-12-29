'use strict';
// Runs the real main-process handlers with a fake encrypted store and clipboard.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const VAULT=require('../electron/vault/secure-vault.js');
const source=fs.readFileSync(path.join(__dirname,'..','electron','vault','vault-ipc.js'),'utf8');
const entries=[VAULT.normalizeEntry({id:'alice',origin:'https://example.com',username:'alice',password:'a < & " secret'}),
 VAULT.normalizeEntry({id:'bob',origin:'https://example.com',username:'bob',password:'different'}),
 VAULT.normalizeEntry({id:'card',category:'payment',cardNumber:'4111111111111111'})];
const handlers={},writes=[],timers=[],dialogs=[];let failRead=false,failCopy=false,answer=0,clipText='',cleared=0,locked=false,lockOnDialog=false;
vm.runInNewContext(source.slice(source.indexOf("handle('vault-list',"),source.indexOf("handle('vault-save',")),{
 VAULT,handle:(name,fn)=>handlers[name]=fn,
 vaultEntries:()=>{if(failRead)throw Error('private storage error');return locked?[]:entries},
 nativeText:key=>key,setTimeout:(fn,ms)=>{timers.push({fn,ms});return{unref(){}}},
 dialog:{showMessageBox:async(win,options)=>{dialogs.push(options);if(lockOnDialog){locked=true;lockOnDialog=false}return{response:answer}}},
 clipboard:{writeText:value=>{if(failCopy)throw Error('private clipboard error');writes.push(value);clipText=value},readText:async()=>clipText,clear:()=>{cleared++;clipText=''}}
});
(async()=>{
const act=handlers['vault-password-action'],normal={private:false},privateWindow={private:true};
assert(handlers['vault-list'](normal).every(e=>e.password===''),'list never reveals passwords');
assert.equal((await act(normal,'alice','reveal')).value,entries[0].password);
assert.equal((await act(normal,'bob','reveal')).value,'different','ID selects just that account');
assert.equal(writes.length,0,'revealing never copies');
assert.equal((await act(normal,'alice','copy')).ok,true);assert.equal(writes[0],entries[0].password);
assert.equal(Object.keys(await act(normal,'bob','copy')).join(','),'ok','copy returns no secret');
assert.equal((await act(normal,'bob','copy-username')).ok,true);assert.equal(writes.at(-1),'bob');
for(const action of ['reveal','copy','copy-username']){
 const count=writes.length;
 for(const profile of [privateWindow,null,undefined])assert.equal((await act(profile,'alice',action)).ok,false);
 for(const id of ['missing','card',{},null,1])assert.equal((await act(normal,id,action)).ok,false);
 assert.equal(writes.length,count,'denied actions never touch the clipboard');
}
assert.equal((await act(normal,'alice','export-all')).ok,false);
failRead=true;assert.equal(JSON.stringify(await act(normal,'alice','reveal')),'{"ok":false}');failRead=false;
failCopy=true;assert.equal(JSON.stringify(await act(normal,'alice','copy')),'{"ok":false}');
// A password is shown or copied only after a fresh native confirmation each time; the user name needs none.
assert.equal(dialogs.length,5,'each password action asks once; the user name asks none');
assert.deepEqual(dialogs.map(d=>d.message),['vaultConfirmReveal','vaultConfirmReveal','vaultConfirmCopy','vaultConfirmCopy','vaultConfirmCopy']);
assert.equal(dialogs[0].defaultId,1,'the safe button is the default');assert.equal(dialogs[0].cancelId,1);
failCopy=false;answer=1;
const fresh={private:false},before=writes.length;
assert.equal(JSON.stringify(await act(fresh,'alice','reveal')),'{"ok":false,"cancelled":true}','declining the dialog reveals nothing');
assert.equal(JSON.stringify(await act(fresh,'alice','copy')),'{"ok":false,"cancelled":true}','declining the dialog copies nothing');
assert.equal(writes.length,before);assert.equal(dialogs.length,7);assert.equal(dialogs[2].message,'vaultConfirmCopy');
assert.equal((await act(fresh,'bob','copy-username')).ok,true,'the user name needs no confirmation');assert.equal(dialogs.length,7);
answer=0;
assert.equal((await act(fresh,'alice','reveal')).value,entries[0].password);assert.equal(dialogs.length,8,'each reveal asks independently');
assert.equal((await act(fresh,'alice','reveal')).value,entries[0].password);assert.equal(dialogs.length,9,'repeating the same reveal asks again');
assert.equal((await act(fresh,'bob','reveal')).value,'different');assert.equal(dialogs.length,10);
const d0=dialogs.length;assert.equal((await act(fresh,'alice','copy')).ok,true);assert.equal(dialogs.length,d0+1,'copy asks independently of the reveal before it');
assert.equal((await act(fresh,'alice','copy')).ok,true);assert.equal(dialogs.length,d0+2,'repeating the same copy asks again');
// A vault that locks while the confirmation is open must not reveal or copy the stale secret.
const lockfresh={private:false},writesBefore=writes.length,timersBefore=timers.length;
locked=true;assert.equal(JSON.stringify(await act(lockfresh,'alice','reveal')),'{"ok":false}','a locked vault reveals nothing');
assert.equal(JSON.stringify(await act(lockfresh,'alice','copy')),'{"ok":false}','a locked vault copies nothing');assert.equal(writes.length,writesBefore);locked=false;
lockOnDialog=true;const dlock=dialogs.length;assert.equal(JSON.stringify(await act(lockfresh,'alice','reveal')),'{"ok":false}','locking during confirmation reveals nothing');assert.equal(dialogs.length,dlock+1);
locked=false;lockOnDialog=true;assert.equal(JSON.stringify(await act(lockfresh,'bob','copy')),'{"ok":false}','locking during confirmation copies nothing');assert.equal(dialogs.length,dlock+2);assert.equal(writes.length,writesBefore);assert.equal(timers.length,timersBefore);locked=false;
// A copied password is removed from the clipboard after 30 seconds, only if the clipboard still holds it.
timers.length=0;cleared=0;const dcopy=dialogs.length;await act(fresh,'alice','copy');assert.equal(dialogs.length,dcopy+1);assert.equal(timers.length,1);assert.equal(timers[0].ms,30000);
timers[0].fn();await new Promise(r=>setTimeout(r,0));assert.equal(cleared,1,'the copied password is cleared (readText answers a Promise in this Electron)');assert.equal(clipText,'');
timers.length=0;await act(fresh,'alice','copy');clipText='something the person copied later';timers[0].fn();await new Promise(r=>setTimeout(r,0));assert.equal(cleared,1,'newer clipboard content is left alone');assert.equal(clipText,'something the person copied later');
timers.length=0;await act(fresh,'bob','copy-username');assert.equal(timers.length,0,'a user name is not cleared');
const preload=fs.readFileSync(path.join(__dirname,'../electron/preload.js'),'utf8');
assert(preload.includes("'vault-password-action'"),'available only through the shell bridge');
assert(!fs.readFileSync(path.join(__dirname,'../electron/page-preload.js'),'utf8').includes('vault-password-action'),'not exposed to web pages');
const i18nLine=fs.readFileSync(path.join(__dirname,'../ui/i18n.js'),'utf8').split(/\r?\n/).find(line=>line.includes('"vaultConfirmDetail"'));
assert(i18nLine&&!i18nLine.includes('20 ثانية')&&!i18nLine.includes('20 seconds'),'the confirmation dialog states that every reveal/copy asks again');
console.log('OK password actions: independent confirmation for every reveal/copy (including repeats), cancellation and vault lock (including during confirmation) block value/clipboard, two accounts, redacted listing/copy reply, exact clipboard text, private/invalid requests and error handling.');

})().catch(error=>{console.error(error);process.exitCode=1});
