'use strict';
// Profile saves (0.9.118): ordinary changes no longer block the main process on a synchronous write + fsync.
// persist() hands the change to the existing background writer (persistSoon -> saveProfileStoreAsync: temp file,
// fsync, rename), so an abrupt exit loses at most the debounce. persistNow() is the async durable write used for quit,
// Windows session end, relaunch/update install, a crash, and replacing the profile (backup restore, browser import).
// Runs the real code from electron/main.js against the real profile-store.js in a temporary folder.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const PS=require('../electron/profile-store.js');
const safeStorage=require('./fake-safe-storage.js').fakeSafeStorage();
const main=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
const from=main.indexOf('let persistenceErrorNotified'),to=main.indexOf('// Every user change to the saved profile goes through here');
assert(from>0&&to>from,'persistence block found in electron/main.js');
const block=main.slice(from,to);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-persist-')),file=path.join(dir,'kinan-data.json');
let syncWrites=0,asyncWrites=0;
const ctx=vm.createContext({console,setTimeout,clearTimeout,performance,SAFE_MODE:false,safeStorage,storePath:file,store:{bookmarks:[],n:0},profiles:new Map(),
 saveProfileStore:(...a)=>{syncWrites++;return PS.saveProfileStore(...a)},saveProfileStoreAsync:(...a)=>{asyncWrites++;return PS.saveProfileStoreAsync(...a)}});
vm.runInContext(block+';profileReady=true;globalThis.api={persist,persistNow,flushPersist,state:()=>({persistTimer,backgroundSave})};',ctx);
const {api}=ctx;
const onDisk=async()=>{const envelope=JSON.parse(fs.readFileSync(file,'utf8'));assert.equal(envelope.format,'kinan-profile');return (await PS.loadProfileStoreAsync(file,{safeStorage})).value};
// Deterministic deadlines: a short save moves the existing deadline earlier, never later.
{
 let now=0,next=0,writes=0;
 const scheduled=new Map();
 const fake=vm.createContext({SAFE_MODE:false,performance:{now:()=>now},
  setTimeout:(fn,ms)=>{scheduled.set(++next,{fn,due:now+ms});return next},
  clearTimeout:id=>scheduled.delete(id)});
 const scheduling=main.slice(from,main.indexOf('function persistInBackground(){',from));
 vm.runInContext(scheduling+';function persistInBackground(){record()}globalThis.schedule=persistSoon;',fake);
 fake.record=()=>{writes++};
 fake.schedule(1500);now=100;fake.schedule(300);now=200;fake.schedule(300);
 assert.deepEqual([...scheduled.values()].map(entry=>entry.due),[400],'one timer with the earliest deadline');
 const [id,entry]=scheduled.entries().next().value;
 now=400;scheduled.delete(id);entry.fn();
 assert.equal(writes,1,'only the surviving timer starts a writer');
 fake.schedule(300);
 assert.deepEqual([...scheduled.values()].map(job=>job.due),[700],'a later change can schedule a new save');
}
(async()=>{
 assert.equal(typeof api.persistNow,'function','persistNow() is the async durable save');
 ctx.store.n=1;assert.equal(api.persist(),true);
 assert.equal(syncWrites,0,'persist() does not write synchronously');assert(api.state().persistTimer,'a background save is scheduled');
 await new Promise(r=>setTimeout(r,450));await api.state().backgroundSave;
 assert.equal(asyncWrites,1);assert.equal((await onDisk()).n,1,'written within the debounce');
 assert.deepEqual(fs.readdirSync(dir).filter(f=>f.endsWith('.tmp')),[],'atomic: no temporary file left');
 // Many quick changes: one write.
 for(let i=2;i<=20;i++){ctx.store.n=i;api.persist()}
 await new Promise(r=>setTimeout(r,450));await api.state().backgroundSave;
 assert.equal(asyncWrites,2,'coalesced');assert.equal((await onDisk()).n,20);
 // Quit with a change still waiting: flushPersist awaits the encrypted write.
 ctx.store.n=21;api.persist();await api.flushPersist();
 assert.equal(syncWrites,0);assert.equal(asyncWrites,3);assert.equal((await onDisk()).n,21,'quit loses nothing');assert(!api.state().persistTimer);
 assert(fs.existsSync(file+'.bak'),'the previous profile is kept as .bak');
 // Ordinary quit awaits the async save through independent jobs; EndSession only requests it.
 const quit=main.slice(main.indexOf("app.on('before-quit'"),main.indexOf("const flushForSessionEnd"));
 assert(quit.includes("await flushPersist()")&&quit.includes("Promise.allSettled"),"ordinary quit waits for durable profile work");
 const endSession=main.slice(main.indexOf('const prepareSessionEnd'),main.indexOf('await pageGate.wait();',main.indexOf('const prepareSessionEnd')));
 assert(endSession.includes('persistNow({stillCurrent:()=>performance.now()<deadline})')&&endSession.includes('query-session-end')&&!endSession.includes('preventDefault'), 'Windows starts a bounded checkpoint without vetoing shutdown');
 let release, entered; const held=new Promise(r=>{release=r}), started=new Promise(r=>{entered=r});
 const real=ctx.saveProfileStoreAsync; let writes=0;
 ctx.saveProfileStoreAsync=async(...args)=>{ writes++;if(writes===1){entered();await held;}return real(...args);};
 ctx.store.n=22;const durable=api.persistNow();await started;ctx.store.n=23;api.persist();
 await new Promise(r=>setTimeout(r,350));assert.equal(writes,1,'background must wait behind durable');
 release();assert.equal(await durable,true);assert.equal(await api.flushPersist(),true);assert.equal((await onDisk()).n,23);
 const relaunch=main.match(/onRelaunch:\(\)=>\{([^}]+)\}/);
 assert(relaunch&&relaunch[1]==='lifecycle.updateLaunchPending=false;lifecycle.relaunching=true;flushPersist()', 'relaunch clears admission gate, sets relaunching, then requests pending profile work in order');
 const relaunchLifecycle={updateLaunchPending:true,relaunching:false};let relaunchFlush=0;
 vm.runInNewContext('(()=>{'+relaunch[1]+'})()', {lifecycle:relaunchLifecycle,flushPersist(){assert.equal(relaunchLifecycle.updateLaunchPending,false);assert.equal(relaunchLifecycle.relaunching,true);relaunchFlush++}});
 assert.equal(relaunchFlush,1,'successful relaunch requests persistence exactly once after state transition');
 assert(main.includes("registerBackupIpc({handle,getStore:()=>store,mutate:mutateProfile")&&main.includes("persist:persistNow,profiles,getFileIcon"),"restore and import use durable persistence");
 const others=(main.match(/(?<![\w.])persist\(\)/g)||[]).length;
 console.log('PASS background profile saves: persist() debounced to the atomic background writer ('+others+' plain calls in main.js), persistNow() only for quit, session end, relaunch/update, crash and profile replacement; nothing lost on quit; no temp files.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
