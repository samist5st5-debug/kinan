'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const {loadProfileStoreAsync,saveProfileStoreAsync}=require('../electron/profile-store.js');
const P=require('../electron/profile-protection.js');
const primaryCorrupt='{synthetic primary corrupt',backupCorrupt='{synthetic protected backup corrupt';
const old={language:'ar',history:[],note:'synthetic older recoverable data'};
async function withFixture(fn,{protectedBackup=true,legacyProtected=false}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-explicit-recovery-')),file=path.join(dir,'kinan-data.json'),safeStorage=fakeSafeStorage();
 try{
  fs.writeFileSync(file,primaryCorrupt);if(protectedBackup)fs.writeFileSync(file+'.protected.bak',backupCorrupt);
  const legacy=JSON.stringify(legacyProtected?await P.protectProfile(old,safeStorage):old);
  fs.writeFileSync(file+'.bak',legacy);
  const before=()=>Object.fromEntries(fs.readdirSync(dir).sort().map(name=>[name,fs.readFileSync(path.join(dir,name),'utf8')]));
  await fn({dir,file,safeStorage,legacy,before});
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
async function accepted({dir,file,safeStorage,legacy,before},olderExists){
 let approvals=0;const state=before();
 const loaded=await loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:async()=>{approvals++;assert.deepEqual(before(),state,'no mutation before decision');return true}});
 assert.equal(approvals,1,'explicit confirmation is mandatory');
 assert.equal(loaded.status,'recovered');
 assert.deepEqual(loaded.value,old);
 assert.equal(fs.readFileSync(file,'utf8'),primaryCorrupt,'corrupt primary untouched until normal save');
 assert.equal(fs.readFileSync(file+'.bak','utf8'),legacy,'legacy recovery bytes preserved');
 const encrypted=JSON.parse(fs.readFileSync(file+'.protected.bak','utf8'));
 assert.equal(encrypted.format,P.FORMAT);assert.deepEqual(await P.unprotectProfile(encrypted,safeStorage),old);
 if(olderExists){const archive=fs.readdirSync(dir).find(name=>name.startsWith('kinan-data.json.protected.bak.corrupt-'));assert(archive,'corrupt protected backup archived');assert.equal(fs.readFileSync(path.join(dir,archive,path.basename(file)+'.protected.bak'),'utf8'),backupCorrupt)}
 assert.equal(await saveProfileStoreAsync(file,{...old,language:'en'},undefined,()=>true,{safeStorage}),true);
 assert.equal(await saveProfileStoreAsync(file,{...old,note:'newer'},undefined,()=>true,{safeStorage}),true,'future saves must be usable');
 assert.equal((await loadProfileStoreAsync(file,{safeStorage})).status,'primary');
 assert.equal(fs.readFileSync(file+'.bak','utf8'),legacy);
}
(async()=>{
 await withFixture(value=>accepted(value,true));
 await withFixture(value=>accepted(value,false),{protectedBackup:false});
 await withFixture(value=>accepted(value,true),{legacyProtected:true});
 await withFixture(async({file,safeStorage,before})=>{
  const state=before();let approvals=0;
  await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage}),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED');
  assert.deepEqual(before(),state);
  await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>{approvals++;return false}}),e=>e.code==='KINAN_PROFILE_RECOVERY_CANCELLED');
  assert.equal(approvals,1);assert.deepEqual(before(),state);
 });
 await withFixture(async({file,safeStorage,before})=>{
  let approvals=0;
  await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>{
   approvals++;fs.writeFileSync(file+'.bak',JSON.stringify({...old,note:'external change'}));return true;
  }}),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED');
  assert.equal(approvals,1);assert.equal(before()['kinan-data.json.protected.bak'],backupCorrupt);
 });
 await withFixture(async({file,safeStorage,before})=>{
  const locked={format:P.FORMAT,method:'safeStorage',version:1,data:'invalid ciphertext'};
  fs.writeFileSync(file+'.protected.bak',JSON.stringify(locked));
  const state=before();let prompts=0;
  await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>{prompts++;return true}}),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED');
  assert.equal(prompts,0);assert.deepEqual(before(),state,'unreadable encrypted backup not overwritten');
  fs.writeFileSync(file,JSON.stringify(locked));const lockedState=before();
  await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>{prompts++;return true}}),e=>e.code==='KINAN_PROFILE_PROTECTION_LOCKED');
  assert.equal(prompts,0);assert.deepEqual(before(),lockedState);
 });
 await withFixture(async({file,safeStorage,before})=>{
  const future={format:P.FORMAT,version:P.VERSION+1,method:'safeStorage',data:'future'};
  fs.writeFileSync(file+'.protected.bak',JSON.stringify(future));let prompts=0;const state=before();
  await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>{prompts++;return true}}),e=>e.code==='KINAN_PROFILE_VERSION_UNSUPPORTED');
  assert.equal(prompts,0);assert.deepEqual(before(),state);
 });
 await withFixture(async({file,safeStorage,before})=>{
  const encrypted=await P.protectProfile(old,safeStorage);fs.writeFileSync(file+'.protected.bak',JSON.stringify(encrypted));
  let prompts=0;const state=before();
  assert.deepEqual((await loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>{prompts++;return false}})).value,old);
  assert.equal(prompts,0);assert.deepEqual(before(),state);
 });
 await withFixture(async({file,safeStorage,before})=>{
  let prompts=0;const state=before();const actual=safeStorage.encryptStringAsync;
  safeStorage.encryptStringAsync=async()=>{throw Error('fixture denied encryption')};
  await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>{prompts++;return true}}),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED');
  safeStorage.encryptStringAsync=actual;
  assert.equal(prompts,1);assert.deepEqual(before(),state,'encryption failure preserves all sources');
 });
 // Failure after exclusive creation still leaves the source files byte-for-byte intact.
 await withFixture(async({file,safeStorage,before})=>{
  const state=before(),orig=fs.promises.open;let injected=0;
  fs.promises.open=async function(target,flags,...rest){
   const handle=await orig.call(this,target,flags,...rest);
   if(flags==='wx'&&String(target).startsWith(file+'.protected.bak.')&&String(target).endsWith('.tmp')){
    handle.sync=async()=>{injected++;throw Error('fixture fsync failure')};
   }
   return handle;
  };
  try{
   await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>true}),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED');
   assert.equal(injected,1);assert.deepEqual(before(),state);
  }finally{fs.promises.open=orig}
 });
 // Fault injection at the actual filesystem calls, not at an approximate timer.
 const newer={...old,note:'synthetic newer protected checkpoint'};
 const newer2={...old,note:'synthetic later destination'};
 async function protectedText(value,safeStorage){return JSON.stringify(await P.protectProfile(value,safeStorage))}
 function archived(dir,file){
  return fs.readdirSync(dir).filter(n=>n.startsWith(path.basename(file)+'.protected.bak.corrupt-'))
   .map(n=>path.join(dir,n,path.basename(file)+'.protected.bak')).filter(n=>fs.existsSync(n));
 }
 function assertSources(file,legacy){assert.equal(fs.readFileSync(file,'utf8'),primaryCorrupt);assert.equal(fs.readFileSync(file+'.bak','utf8'),legacy)}
 async function expectRefusal(file,safeStorage){await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>true}),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED')}
 // A late arrival at hard-link publication, with and without the original corrupt slot.
 for(const occupied of [false,true])await withFixture(async({dir,file,safeStorage,legacy})=>{
  const slot=file+'.protected.bak',late=await protectedText(newer,safeStorage),real=fs.promises.link;let injected=0;
  fs.promises.link=async function(src,dst){if(dst===slot&&injected===0){injected++;fs.writeFileSync(slot,late,{flag:'wx'})}return real.call(this,src,dst)};
  try{await expectRefusal(file,safeStorage);assert.equal(injected,1);assert.equal(fs.readFileSync(slot,'utf8'),late);assertSources(file,legacy);
   if(occupied)assert.equal(fs.readFileSync(archived(dir,file)[0],'utf8'),backupCorrupt);
   else assert.equal(archived(dir,file).length,0);
   assert.deepEqual((await loadProfileStoreAsync(file,{safeStorage})).value,newer);
  }finally{fs.promises.link=real}
 },{protectedBackup:occupied});
 // Replacement immediately before the actual move must be archived and never interpreted as the approved old data.
 // Restoration succeeds exclusively, refuses another late destination, or fails while retaining the archive.
 for(const mode of ['restore','late-destination','restore-fails'])await withFixture(async({dir,file,safeStorage,legacy})=>{
  const slot=file+'.protected.bak',changed=await protectedText(newer,safeStorage),late=await protectedText(newer2,safeStorage);
  const rename=fs.renameSync,link=fs.promises.link;let moved=0,restored=0;
  fs.renameSync=function(src,dst){if(src===slot){moved++;fs.writeFileSync(slot,changed)}return rename.call(this,src,dst)};
  fs.promises.link=async function(src,dst){
   if(dst===slot){restored++;
    if(mode==='late-destination')fs.writeFileSync(slot,late,{flag:'wx'});
    if(mode==='restore-fails')throw Object.assign(Error('synthetic denied restore'),{code:'EACCES'});
   }
   return link.call(this,src,dst);
  };
  try{await expectRefusal(file,safeStorage);assert.equal(moved,1);assert.equal(restored,1);assertSources(file,legacy);
   const archives=archived(dir,file);assert.equal(archives.length,1);assert.equal(fs.readFileSync(archives[0],'utf8'),changed);
   if(mode==='restore-fails')assert.equal(fs.existsSync(slot),false);
   else{assert.equal(fs.statSync(slot).nlink,1);assert.notEqual(fs.statSync(slot).ino,fs.statSync(archives[0]).ino);assert.equal(fs.readFileSync(slot,'utf8'),mode==='restore'?changed:late);assert.deepEqual((await loadProfileStoreAsync(file,{safeStorage})).value,mode==='restore'?newer:newer2)}
  }finally{fs.renameSync=rename;fs.promises.link=link}
 });
 // Failure while publishing into a now-vacant slot must restore the corrupt
 // archive as an independent inode, allowing another explicit recovery attempt.
 await withFixture(async({dir,file,safeStorage,legacy})=>{
  const slot=file+'.protected.bak',real=fs.promises.link;let calls=0;
  fs.promises.link=async function(src,dst){if(dst===slot&&++calls===1)throw Object.assign(Error('synthetic refused publish'),{code:'EACCES'});return real.call(this,src,dst)};
  try{await expectRefusal(file,safeStorage);assert.equal(calls,2);
   const archive=archived(dir,file)[0];assert.equal(fs.readFileSync(archive,'utf8'),backupCorrupt);assert.equal(fs.readFileSync(slot,'utf8'),backupCorrupt);
   assert.equal(fs.statSync(slot).nlink,1);assert.notEqual(fs.statSync(slot).ino,fs.statSync(archive).ino,'restored slot has independent identity');
   assertSources(file,legacy);
  }finally{fs.promises.link=real}
  assert.deepEqual((await loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>true})).value,old);
  assert.equal(archived(dir,file).length,2);for(const archive of archived(dir,file))assert.equal(fs.readFileSync(archive,'utf8'),backupCorrupt);
  assertSources(file,legacy);
 });
 // Even when both publication and restoration fail, the preserved archive is
 // available and a new explicit attempt can safely publish into the empty slot.
 await withFixture(async({dir,file,safeStorage,legacy})=>{
  const slot=file+'.protected.bak',real=fs.promises.link;let calls=0;
  fs.promises.link=async function(src,dst){if(dst===slot){calls++;throw Object.assign(Error('synthetic refused link'),{code:'EACCES'})}return real.call(this,src,dst)};
  try{await expectRefusal(file,safeStorage);assert.equal(calls,2);assert.equal(fs.existsSync(slot),false);
   assert.equal(fs.readFileSync(archived(dir,file)[0],'utf8'),backupCorrupt);assertSources(file,legacy);
  }finally{fs.promises.link=real}
  assert.deepEqual((await loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>true})).value,old);
  assert.equal(fs.readFileSync(archived(dir,file)[0],'utf8'),backupCorrupt);assertSources(file,legacy);
 });
 // Existing archive namespace collision: retry a fresh directory, never modify the sentinel.
 await withFixture(async({dir,file,safeStorage,legacy})=>{
  const mkdir=fs.mkdirSync;let collision=null;
  fs.mkdirSync=function(target,opts){
   if(!collision&&target.startsWith(file+'.protected.bak.corrupt-')){
    collision=target;mkdir.call(this,target,opts);fs.writeFileSync(path.join(target,'other-writer'),'synthetic sentinel');
   }
   return mkdir.call(this,target,opts);
  };
  try{const recovered=await loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>true});
   assert.deepEqual(recovered.value,old);assert(collision);assert.equal(fs.readFileSync(path.join(collision,'other-writer'),'utf8'),'synthetic sentinel');
   assertSources(file,legacy);assert.equal(fs.readFileSync(archived(dir,file)[0],'utf8'),backupCorrupt);
  }finally{fs.mkdirSync=mkdir}
 });
 // A foreign archive member in an otherwise newly reserved directory is not overwritten.
 await withFixture(async({dir,file,safeStorage,legacy})=>{
  const mkdir=fs.mkdirSync;let targetFile=null;
  fs.mkdirSync=function(target,opts){const result=mkdir.call(this,target,opts);
   if(target.startsWith(file+'.protected.bak.corrupt-')){targetFile=path.join(target,path.basename(file)+'.protected.bak');fs.writeFileSync(targetFile,'synthetic collision',{flag:'wx'})}
   return result;
  };
  try{await expectRefusal(file,safeStorage);assert(targetFile);assert.equal(fs.readFileSync(targetFile,'utf8'),'synthetic collision');
   assert.equal(fs.readFileSync(file+'.protected.bak','utf8'),backupCorrupt);assertSources(file,legacy);
   assert.equal(archived(dir,file).length,1);
  }finally{fs.mkdirSync=mkdir}
 });
 // An actual child-process interruption at the archive move (no JS finally handlers).
 // Both the original corrupt primary and older backup remain; the moved slot is recoverable
 // by its archive path, and a second explicit decision is still required.
 await withFixture(async({dir,file,safeStorage,legacy})=>{
  const childSource="const fs=require('node:fs');const f=process.argv[1],r=fs.renameSync;fs.renameSync=function(a,b){r.call(this,a,b);if(a===f+'.protected.bak')process.exit(79)};require(process.argv[2]).loadProfileStoreAsync(f,{safeStorage:require(process.argv[3]).fakeSafeStorage(),confirmOlderRecovery:()=>true}).then(()=>process.exit(80),()=>process.exit(81));";
  const child=require('node:child_process').spawnSync(process.execPath,['-e',childSource,file,require.resolve('../electron/profile-store.js'),require.resolve('./fake-safe-storage.js')],{encoding:'utf8'});
  assert.equal(child.status,79,child.stderr||'child must terminate exactly after archive move');
  assertSources(file,legacy);assert.equal(fs.existsSync(file+'.protected.bak'),false);
  const archives=archived(dir,file);assert.equal(archives.length,1);assert.equal(fs.readFileSync(archives[0],'utf8'),backupCorrupt);
  await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage}),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED');
  const retried=await loadProfileStoreAsync(file,{safeStorage,confirmOlderRecovery:()=>true});
  assert.deepEqual(retried.value,old);assert.equal(fs.readFileSync(archives[0],'utf8'),backupCorrupt);assertSources(file,legacy);
 });
 // Exercise the actual startup invocation before profile adoption, with a fake native
 // dialog. SAFE_MODE must neither show the question nor alter any recovery source.
 const vm=require('node:vm'),I18N=require('../ui/i18n.js');
 const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8').replace(/\r\n/g,'\n');
 const start=main.indexOf('const loaded=await loadProfileStoreAsync(storePath,'),end=main.indexOf('if(loaded.value)',start);
 assert(start>=0&&end>start);
 for(const lang of ['ar','en'])await withFixture(async({file,safeStorage,before})=>{
  const state=before(),prompts=[];
  const run=SAFE_MODE=>vm.runInNewContext('(async()=>{'+main.slice(start,end)+'return loaded})()',{
   loadProfileStoreAsync,storePath:file,safeStorage,SAFE_MODE,nativeText:key=>I18N.t(lang,key),
   nativeDialog:{showMessageBox:async options=>{prompts.push(options);return {response:0}}}});
  await assert.rejects(()=>run(true),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED');
  assert.equal(prompts.length,0);
  await assert.rejects(()=>run(false),e=>e.code==='KINAN_PROFILE_RECOVERY_CANCELLED');
  assert.equal(prompts.length,1);assert.equal(prompts[0].defaultId,0);assert.equal(prompts[0].cancelId,0);
  assert.equal(prompts[0].buttons[1],I18N.t(lang,'profileRecoveryOlderAccept'));
  assert.equal(prompts[0].detail,I18N.t(lang,'profileRecoveryOlderDetail'));assert.deepEqual(before(),state);
  assert.notEqual(prompts[0].detail,'profileRecoveryOlderDetail');
 });
 console.log('PASS explicit older backup recovery: consent, refusal, changed candidate, lock/future envelope, fail-closed encryption and preserved sources');
})().catch(e=>{console.error(e);process.exitCode=1});
