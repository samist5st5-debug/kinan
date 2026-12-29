'use strict';
// Unexpected errors (0.9.118), against the real handler and recovery code in electron/main.js:
//  - the first uncaught exception checks the in-memory profile and, only if it is sound, saves it synchronously,
//    then suggests a restart once; later exceptions are only logged (no repeated prompts, no automatic relaunch);
//  - empty catch blocks on persistence and IPC paths now log what failed (vault-ipc.js is left as is: Windows Hello
//    work is postponed, and secure-vault.js has none worth logging).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..','electron',f),'utf8').replace(/\r\n/g,'\n');
const main=read('main.js');
const handler=(main.match(/process\.on\('uncaughtException',[^\n]*\n/)||[])[0];
const recovery=(main.match(/function recoverFromUncaught\(\)\{[\s\S]*?\n\}\n/)||[])[0];
assert(handler&&recovery,'uncaughtException handler and recoverFromUncaught() found');
const run=(store,{ready=true}={})=>{
 const log=[],saves=[],boxes=[],relaunch=[];
 const win={isDestroyed:()=>false};
 const stderr=[];
 const ctx=vm.createContext({fileErrorCode:require('../electron/error-log.js').fileErrorCode,process:{on:(n,f)=>{ctx.fire=f},stderr:{write:line=>stderr.push(line)}},errorLog:{write:(...a)=>log.push(a)},
  profileReady:ready,SAFE_MODE:false,store,persistNow:()=>{saves.push(JSON.stringify(store));return true},profiles:new Map([[1,{win}]]),
  isNonFatal:require('../electron/uncaught-policy.js').isNonFatal,nativeText:k=>k,dialog:{showMessageBox:(w,o)=>{boxes.push(o);return Promise.resolve({response:1})}},app:{relaunch:()=>relaunch.push(1),quit:()=>{}}});
 vm.runInContext('let uncaughtRecovered=false;'+recovery+handler,ctx);
 return {stderr,fire:e=>ctx.fire(e),log,saves,boxes,relaunch};
};
const sound={bookmarks:[],history:[],downloads:[],apps:[]};
let r=run(sound);
r.fire(Object.assign(Error('fixture'),{code:'ENOENT'}));
assert.deepEqual(r.log,[['uncaught','ENOENT']]);assert.deepEqual(r.stderr,['Uncaught: ENOENT\n']);
r.fire(Error('again'));r.fire(Error('third'));
assert.equal(r.saves.length,1,'saved once, on the first error');assert.equal(r.boxes.length,1,'restart suggested once');
assert.equal(r.boxes[0].message,'uncaughtTitle');assert.deepEqual([...r.boxes[0].buttons],['shellRestart','close']);
assert.equal(r.relaunch.length,0,'never relaunched without the person');
assert.equal(r.log.filter(x=>x[0]==='uncaught').length,3,'every error is still logged');
r=run({bookmarks:'broken',history:[]});r.fire(Error('boom'));
assert.equal(r.saves.length,0,'an unsound profile is not written over the good file');assert(r.log.some(x=>x[0]==='uncaught-profile-not-saved'));
r=run(sound,{ready:false});r.fire(Error('early'));assert.equal(r.saves.length,0,'nothing saved before the profile was read');
r=run(sound);r.fire(Object.assign(Error('pipe'),{code:'EPIPE'}));assert.equal(r.saves.length+r.boxes.length+r.log.length,0,'EPIPE ignored as before');
// Touching a page Chromium already destroyed (window.close() on a sign-in page, 2026-12-04) is logged, without the box,
// and a later real error still gets the one restart suggestion.
r=run(sound);r.fire(new TypeError("Cannot read properties of undefined (reading 'isDestroyed')"));r.fire(Error('Object has been destroyed'));
assert.equal(r.boxes.length+r.saves.length,0,'a non-fatal error shows no box');assert.equal(r.log.filter(x=>x[0]==='uncaught-nonfatal').length,2,'non-fatal errors are logged');
r.fire(Error('boom'));assert.equal(r.boxes.length,1,'a real error after them still suggests a restart once');
// Empty catches on persistence / vault / IPC paths now log.
const checks=[
 ['profile-store.js',/try\{fs\.unlinkSync\(path\.join\(dir,entry\)\);removed\+\+\}catch\(error\)\{console\.warn\(/],
 ['vault/login-session-store.js',/try\{await session\.cookies\.set\(details\)\}catch\(error\)\{if\(!cancelled\(\)\)failedRestoreCookies\.set\(cookieIdentity\(cookie\),\{cookie,at:lease\}\);console\.warn\('Saved sign-in cookie not restored:',fileErrorCode\(error\)\)\}/],
 ['backup-ipc.js',/BACKUP\.parse\([^\n]*\}catch\(error\)\{console\.warn\(/],
 ['cookies-ipc.js',/removed\+\+\}catch\(error\)\{console\.warn\(/],
 ['page-channels-ipc.js',/\}catch\(error\)\{console\.warn\('page-adblock-scripts/],
 ['page-channels-ipc.js',/\}catch\(error\)\{console\.warn\('page-control-click/],
];
for(const [file,re] of checks)assert(re.test(read(file)),file+': the failure is logged');
assert(/for\(const item of accountLogins\.values\(\)\)void item\.flush\(\)\.catch\(\(\)=>\{\}\)\}catch\(error\)\{errorLog\.write\(['"]session-end['"],['"]flush['"],fileErrorCode\(error\)\)\}/.test(main),'session-end flush failure logged');
console.log('PASS uncaught recovery: first error saves a sound profile once and suggests a restart once (no loop, no auto relaunch); persistence and IPC failures are logged.');
