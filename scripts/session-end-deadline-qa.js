'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const {saveProfileStoreAsync,loadProfileStoreAsync}=require('../electron/profile-store.js');
const source=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8').replace(/\r\n/g,'\n');
function slice(from,to){const a=source.indexOf(from),b=source.indexOf(to,a);assert(a>=0&&b>a);return source.slice(a,b)}
async function scenario(ended){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-session-deadline-')),file=path.join(dir,'kinan-data.json');
 try{
  const safeStorage=fakeSafeStorage();
  const original={language:'ar',history:[]},changed={language:'en',history:[]};
  assert.equal(await saveProfileStoreAsync(file,original,undefined,()=>true,{safeStorage}),true);
  const originalEncrypt=safeStorage.encryptStringAsync;
  let release,started;const startedPromise=new Promise(r=>started=r),pause=new Promise(r=>release=r);
  safeStorage.encryptStringAsync=async text=>{started();await pause;return originalEncrypt(text)};
  let now=0,nextId=0;const timers=new Map();
  const ctx=vm.createContext({storePath:file,store:changed,safeStorage,profileReady:true,SAFE_MODE:false,saveProfileStoreAsync,profiles:new Map(),console,
   performance:{now:()=>now},setTimeout:(fn,delay)=>{const id=++nextId;timers.set(id,{fn,delay});return id},clearTimeout:id=>timers.delete(id),
   QUIT_FLUSH_MS:3000,lifecycle:{sessionReady:true},saveSessionWindows(){},siteIconSaveTimer:null,blockCounts:{flushPending(){}},errorLog:{write(){}},
   fileErrorCode:()=>'FIXTURE_ERROR',session:{defaultSession:{cookies:{flushStore:async()=>{}}}},loginSessions:{flush:async()=>{}},accountLogins:new Map()});
  vm.runInContext(slice('let persistenceErrorNotified=', '// The first uncaught exception:'),ctx);
  vm.runInContext(slice('let sessionEndCheckpoint=null,sessionEnded=false;', 'const registerSessionEnd='),ctx);
  vm.runInContext('persistSoon(300);prepareSessionEnd();',ctx);
  assert.equal(timers.size,0,'durable checkpoint cancelled the pending debounce');
  const inFlight=vm.runInContext('sessionEndCheckpoint',ctx);
  await startedPromise;
  if(ended)vm.runInContext('finishSessionEnd()',ctx);
  now=3001;release();assert.equal(await inFlight,false,'deadline prevents the stale publish');
  await Promise.resolve();
  assert.deepEqual((await loadProfileStoreAsync(file,{safeStorage})).value,original,'old durable profile preserved');
  if(ended){assert.equal(timers.size,0,'confirmed shutdown does not requeue');return}
  assert.equal(timers.size,1,'cancelled shutdown must requeue the interrupted profile write');
  assert.equal(vm.runInContext('sessionEndCheckpoint',ctx),null,'cancelled shutdown releases latch');
  const [id,timer]=timers.entries().next().value;timers.delete(id);timer.fn();
  await vm.runInContext('backgroundSave',ctx);
  assert.deepEqual((await loadProfileStoreAsync(file,{safeStorage})).value,changed,'pending changes survive cancelled shutdown');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
(async()=>{await scenario(false);await scenario(true);console.log('PASS session-end deadline: missed checkpoint preserves old data and retries only if shutdown cancelled; synthetic clock, storage and disk, real callbacks')})().catch(error=>{console.error(error);process.exitCode=1});
