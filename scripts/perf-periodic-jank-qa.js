'use strict';
// Periodic main-process stalls ("KINAN hangs a moment every so often, then comes back"). The repeating work that
// held the main thread on the disk is checked here with the real modules and a counting fs (no Electron needed):
//  1. Sign-in checkpoint (login-session-store.js): cookies change all the time on busy sites; every quiet 4 s the
//     session cookies were written with a synchronous durable save (copy + write + two fsync + renames) and every
//     removed cookie deleted the files again synchronously. Now: the save runs in the background (only the atomic
//     rename is synchronous) and a burst of removals deletes the files once.
//  2. Background profile save (profile-store.js saveProfileStoreAsync, every profile change): a rename that Windows
//     Defender briefly holds was retried with Atomics.wait (the main thread frozen up to 145 ms per save), and the
//     stat/fsync calls around it were synchronous. Now the retries wait asynchronously and re-check that no newer
//     save started; only the rename itself stays synchronous.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
let watching=false,syncCalls=[],promiseDelay=null;
const countingFs=new Proxy(fs,{get(target,key){
 const value=target[key];
 if(key==='promises')return new Proxy(target.promises,{get(p,k){const fn=p[k];if(typeof fn!=='function')return fn;return async(...args)=>{if(promiseDelay)await promiseDelay(k);return fn.apply(p,args)}}});
 if(typeof value==='function'&&/Sync$/.test(String(key)))return(...args)=>{if(watching)syncCalls.push(String(key));return value.apply(target,args)};
 return value;
}});
let atomicWaits=0;
const countingAtomics=new Proxy(Atomics,{get(target,key){if(key==='wait')return(...args)=>{atomicWaits++;return target.wait(...args)};return target[key]}});
function load(rel,extraRequire={}){
 const file=path.join(root,rel),source=fs.readFileSync(file,'utf8'),m={exports:{}};
 const fromModule=require('node:module').createRequire(file);
 vm.runInNewContext(source,{module:m,exports:m.exports,process,Buffer,console,setTimeout,clearTimeout,setImmediate,SharedArrayBuffer,Int32Array,Atomics:countingAtomics,
  require:name=>name==='node:fs'?countingFs:Object.prototype.hasOwnProperty.call(extraRequire,name)?extraRequire[name]:fromModule(name)});
 return m.exports;
}
const PS=load('electron/profile-store.js');
const {createLoginSessionStore}=load('electron/vault/login-session-store.js',{'../profile-store.js':PS,'../safe-crypto.js':require('../electron/safe-crypto.js')});
const onlyRename=calls=>calls.filter(name=>name!=='renameSync');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-jank-qa-'));
 try{
  // 1. Sign-in checkpoint.
  const file=path.join(dir,'logins','kinan-login-session-default.json');
  let cookies=[{name:'sid',value:'a',domain:'.example.com',path:'/',secure:true,httpOnly:true,session:true}],changed=null;
  const session={cookies:{on:(event,fn)=>{if(event==='changed')changed=fn},get:async()=>cookies.map(c=>({...c})),flushStore:async()=>{}},flushStorageData(){}};
  const safeStorage=require('./fake-safe-storage.js').fakeSafeStorage({backend:'dpapi'});
  const logins=createLoginSessionStore({session,safeStorage,file});
  const readBack=()=>JSON.parse(require('./fake-safe-storage.js').v10Decrypt(Buffer.from(JSON.parse(fs.readFileSync(file,'utf8')).data,'base64'))).cookies.map(c=>c.value);
  watching=true;syncCalls=[];await logins.checkpoint();watching=false;
  assert.deepEqual(readBack(),['a'],'the first checkpoint is written');
  assert.deepEqual(onlyRename(syncCalls),[],'first sign-in checkpoint: no synchronous disk work besides the atomic rename (was: '+syncCalls.join(', ')+')');
  cookies[0].value='b';
  watching=true;syncCalls=[];await logins.checkpoint();watching=false;
  assert.deepEqual(readBack(),['b'],'a changed cookie is checkpointed again');
  assert.equal(fs.existsSync(file+'.bak'),false,'no predecessor that could bring back a removed sign-in');
  assert.deepEqual(onlyRename(syncCalls),[],'repeat sign-in checkpoint: no synchronous disk work besides the atomic rename (was: '+syncCalls.join(', ')+')');
  watching=true;syncCalls=[];await logins.checkpoint();watching=false;
  assert.deepEqual(syncCalls,[],'an unchanged checkpoint touches nothing synchronously');
  // A burst of removed cookies (sites delete hundreds): the checkpoint is gone at once, deleted once.
  watching=true;syncCalls=[];
  for(let i=0;i<200;i++)changed({}, {name:'t'+i}, 'explicit', true);
  watching=false;
  assert.equal(fs.existsSync(file),false,'a removed cookie deletes the checkpoint immediately');
  assert(syncCalls.filter(n=>n==='unlinkSync').length<=2,'200 removed cookies delete the checkpoint files once, not '+syncCalls.filter(n=>n==='unlinkSync').length+' times');
  // A removal while a checkpoint is being written: the old sign-ins never come back.
  cookies[0].value='c';await logins.checkpoint();assert.deepEqual(readBack(),['c']);
  cookies[0].value='d';let purgeDuring=false;
  promiseDelay=async k=>{if(k==='open'&&!purgeDuring){purgeDuring=true;changed({}, {name:'sid'}, 'explicit', true)}};
  await logins.checkpoint();promiseDelay=null;
  assert.equal(fs.existsSync(file),false,'a removal during a background checkpoint wins: nothing is written back');
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(n=>n.endsWith('.tmp')),[],'no temporary sign-in files left');
  await logins.flush();
  assert.deepEqual(readBack(),['d'],'the next checkpoint (flush at quit) writes the current sign-ins');

  // 2. Background profile save.
  const profile=path.join(dir,'kinan-data.json');
  PS.saveProfileStore(profile,{n:1});
  assert.equal(await PS.saveProfileStoreAsync(profile,{n:2}),true);
  watching=true;syncCalls=[];assert.equal(await PS.saveProfileStoreAsync(profile,{n:3}),true);watching=false;
  assert.deepEqual(onlyRename(syncCalls),[],'background profile save: no synchronous stat/fsync around the write (was: '+syncCalls.join(', ')+')');
  // Windows Defender holds the file for a moment: the retry waits without freezing the main thread.
  const realRename=fs.renameSync;let locked=3,ticks=0;
  fs.renameSync=(a,b)=>{if(locked-->0)throw Object.assign(Error('locked'),{code:'EBUSY'});return realRename(a,b)};
  const ticker=setInterval(()=>ticks++,5);
  try{atomicWaits=0;assert.equal(await PS.saveProfileStoreAsync(profile,{n:4}),true)}finally{fs.renameSync=realRename;clearInterval(ticker)}
  assert.equal(atomicWaits,0,'a locked rename is not retried with Atomics.wait (the main thread was frozen meanwhile)');
  assert.equal(JSON.stringify(PS.loadProfileStore(profile).value),'{"n":4}');
  // A newer save that lands while a background rename waits on a lock is never replaced by the older one.
  locked=1;let current=true;
  fs.renameSync=(a,b)=>{if(locked-->0){current=false;PS.saveProfileStore(profile,{n:6});throw Object.assign(Error('locked'),{code:'EPERM'})}return realRename(a,b)};
  try{assert.equal(await PS.saveProfileStoreAsync(profile,{n:5},undefined,()=>current),false)}finally{fs.renameSync=realRename}
  assert.equal(JSON.stringify(PS.loadProfileStore(profile).value),'{"n":6}','the newer save stays');
  assert.deepEqual(fs.readdirSync(dir).filter(n=>n.endsWith('.tmp')),[],'no temporary profile files left');
  // 3. Optional stall trace (stall-trace.js): off by default; on, a timer or event that holds the main thread is named.
  const TRACE=require('../electron/stall-trace.js'),{EventEmitter}=require('node:events');
  assert.equal(TRACE.enabled({argv:['electron','.'],env:{}}),false,'the stall trace is off by default');
  assert.equal(TRACE.enabled({argv:['kinan.exe','--kinan-stall-trace'],env:{}}),true);
  assert.equal(TRACE.enabled({argv:[],env:{KINAN_STALL_TRACE:'1'}}),true);
  const main=fs.readFileSync(path.join(root,'electron','main.js'),'utf8');
  assert(main.includes("{const STALL_TRACE=require('./stall-trace.js');if(STALL_TRACE.enabled())STALL_TRACE.install({write:(...parts)=>errorLog.write(...parts)})}"),'main.js installs the trace only when asked');
  const lines=[];let clock=0;const fakeTimers={setTimeout:(fn,ms)=>{fn();return 1},setInterval:(fn)=>{fn();return 2},setImmediate:fn=>{fn();return 3}};
  fakeTimers.setTimeout.custom='kept';
  class Probe extends EventEmitter{}
  const proto=Object.create(EventEmitter.prototype);Object.setPrototypeOf(Probe.prototype,proto);
  const trace=TRACE.install({write:(...parts)=>lines.push(parts.join(' ')),now:()=>clock,timers:fakeTimers,emitterPrototype:proto});
  assert.equal(fakeTimers.setTimeout.custom,'kept','properties of the original timer function are kept');
  fakeTimers.setTimeout(function slowSave(){clock+=420},10);
  fakeTimers.setInterval(()=>{clock+=5},1000);
  const probe=new Probe();probe.on('ipc-message',()=>{clock+=260});probe.emit('ipc-message',{},'kinan:slow-channel');
  probe.on('quick',()=>{clock+=1});probe.emit('quick');
  trace.uninstall();
  assert.equal(lines.length,2,'only the slow timer and the slow event are logged: '+lines.join(' | '));
  assert(/^main-stall-trace setTimeout 400ms .*perf-periodic-jank-qa\.js/.test(lines[0]),'a slow timer is named with where it was scheduled: '+lines[0]);
  assert(/^main-stall-trace Probe ipc-message kinan:slow-channel 250ms$/.test(lines[1]),'a slow IPC event is named with its channel: '+lines[1]);
  assert.equal(typeof fakeTimers.setTimeout.custom,'string');assert.equal(Object.prototype.hasOwnProperty.call(proto,'emit'),false,'uninstall restores the emitter');assert.equal(EventEmitter.prototype.emit,require('node:events').EventEmitter.prototype.emit);
  console.log('PASS periodic jank: sign-in checkpoints and background profile saves keep the disk work off the main thread (only the atomic rename is synchronous), removed cookies delete the checkpoint once, locked renames wait asynchronously and never overwrite a newer save; the optional stall trace (off by default) names a slow timer or IPC event.');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error('PERIODIC JANK QA FAILED:',error.message);process.exitCode=1});
