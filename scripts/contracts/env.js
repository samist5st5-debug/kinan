'use strict';
// Shared harness for the behaviour contracts: registers a real channel module against a profile that is really
// written to disk (electron/profile-store.js), with disk faults that can be switched on, and counts what the
// windows are told. Contracts look only at what the user and the disk see, never at how a module does it.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const ROOT=path.join(__dirname,'..','..');
const storePath=path.join(ROOT,'electron/profile-store.js');
const storeSource=fs.readFileSync(storePath,'utf8');
const storeRequire=require('node:module').createRequire(storePath);
// A copy of profile-store.js whose fs calls can be made to fail (disk full, no permission, file locked).
function faultyProfileStore(fault){
 const failing={
  ENOSPC:{writeFileSync:()=>{throw Object.assign(Error('disk full'),{code:'ENOSPC'})}},
  EACCES:{openSync:(file,...rest)=>{if(String(file).includes('.tmp')||/wx/.test(String(rest[0])))throw Object.assign(Error('permission denied'),{code:'EACCES'});return fs.openSync(file,...rest)}},
  EBUSY:{renameSync:()=>{throw Object.assign(Error('resource busy or locked'),{code:'EBUSY'})}}
 }[fault]||{};
 const m={exports:{}};
 vm.runInNewContext(storeSource,{module:m,exports:m.exports,process,Buffer,console:{warn(){},error(){},log(){}},
  require:name=>name==='node:fs'||name==='fs'?new Proxy(fs,{get:(t,k)=>failing[k]||t[k]}):storeRequire(name)});
 return m.exports;
}
const real=require(path.join(ROOT,'electron/profile-store.js'));
const {createStoreWriter}=require(path.join(ROOT,'electron/store-writer.js'));
const {createInternalEvents,EVENTS}=require(path.join(ROOT,'electron/internal-events.js'));
const {guardChannels}=require(path.join(ROOT,'electron/channel-policy.js'));
// Anything a module asks for that a contract does not care about: callable, readable, awaitable as nothing.
const stub=new Proxy(function(){},{get:(_,k)=>k==='then'?undefined:k===Symbol.iterator?function*(){}:stub,apply:()=>undefined});
function makeEnv(initial={},{policyMode='enforce'}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-contract-')),file=path.join(dir,'kinan-data.json');
 let store=structuredClone(initial),fault=null;const told=[];const channels={};const policyWarnings=[];
 // Internal events count as telling the windows (their listeners in the controllers do the telling).
 const events=createInternalEvents();for(const name of EVENTS)events.on(name,()=>told.push(name));
 real.saveProfileStore(file,store);
 const env={
  file,channels,told,policyWarnings,
  get store(){return store},set store(v){store=v},
  setFault(code){fault=code;env.lastSaveError=null},
  disk(){return real.loadProfileStore(file).value},
  persist(){
   env.lastSaveError=null;
   try{(fault?faultyProfileStore(fault):real).saveProfileStore(file,store);return true}
   catch(error){env.lastSaveError=error.code;return false}
  },
  cleanup(){fs.rmSync(dir,{recursive:true,force:true})}
 };
 const window={id:1,private:false,win:{id:1,isDestroyed:()=>false,setTitle(){},webContents:{isDestroyed:()=>false,send:(ch)=>told.push(ch)}}};
 env.normal=window;env.private={...window,id:2,private:true};
 env.deps=(extra={})=>new Proxy({
  // Channels are registered through the same private-window policy guard as main.js uses.
  handle:guardChannels((name,fn)=>{channels[name]=fn},{mode:policyMode,warn:message=>policyWarnings.push(message)}),getStore:()=>store,setStore:v=>{store=v},
  persist:()=>env.persist(),persistSoon:()=>{},storeWriter:createStoreWriter({getStore:()=>store,persist:()=>env.persist(),events}),events,
  notify:()=>told.push('notify'),notifyAll:()=>told.push('notifyAll'),notifySelection:()=>told.push('notifySelection'),notifyLive:()=>told.push('notifyLive'),
  // Floating windows are mocked here; their real adapter and windows are checked in floating-browser-{qa,runtime}.
  getFeature:()=>({toggle:enabled=>typeof enabled==='boolean'?createStoreWriter({getStore:()=>store,persist:()=>env.persist()}).update({apply:s=>{s.floatingBrowserEnabled=enabled}}).ok:store.floatingBrowserEnabled===true,navigate:()=>false,action:()=>false,collapse:()=>true}),
  profiles:new Map([[1,window]]),windows:new Map([[1,window]]),activeDownloads:new Map(),accountLogins:new Map(),accountSessions:new Map(),
  safeWebURL:u=>{try{return['http:','https:'].includes(new URL(u).protocol)}catch{return false}},nativeText:k=>k,
  updateJumpList(){},windowTitle:()=>'KINAN',applyShellZoom(){},
  ...extra
 },{get:(t,k)=>k in t?t[k]:stub,has:()=>true});
 return env;
}
// A channel reply means success when it is true or {ok:true}; anything else is a refusal or a failure.
const succeeded=r=>r===true||(!!r&&typeof r==='object'&&r.ok===true);
module.exports={makeEnv,succeeded,faultyProfileStore,ROOT};
