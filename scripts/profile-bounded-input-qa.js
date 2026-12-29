'use strict';
// Real sparse files, fake safeStorage; never allocate a large oversized profile.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {loadProfileStore,loadProfileStoreAsync,saveProfileStoreAsync}=require('../electron/profile-store.js');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const profileCap=64*1024*1024,storedCap=Math.ceil(profileCap*1.4)+4096;
const caseDir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-profile-bounds-'));
const sparse=(file,size)=>{fs.writeFileSync(file,'');fs.truncateSync(file,size)};
const cases=[];
function test(name,fn){cases.push([name,fn])}
function isolated(name){const dir=path.join(caseDir,name);fs.mkdirSync(dir);return path.join(dir,'kinan-data.json')}
const refuseWhole=file=>{const sync=fs.readFileSync,asyncRead=fs.promises.readFile;let whole=0;
 // Prevent the original unbounded reader from actually allocating an oversize
 // buffer. The future-version sentinel also prevents touching fixture bytes.
 const refuse=()=>{whole++;throw Object.assign(Error('unexpected whole read'),{code:'KINAN_PROFILE_VERSION_UNSUPPORTED'})};
 fs.readFileSync=(p,...a)=>p===file?refuse():sync(p,...a);
 fs.promises.readFile=(p,...a)=>p===file?Promise.reject((()=>{try{refuse()}catch(e){return e}})()):asyncRead(p,...a);
 return {count:()=>whole,restore:()=>{fs.readFileSync=sync;fs.promises.readFile=asyncRead}};
};
const recoverTooBig=error=>error.code==='KINAN_PROFILE_RECOVERY_REQUIRED'&&error.cause.primary==='profile-too-large';
test('sync load oversized sparse profile fails before allocating',()=>{
 const file=isolated('sync-big');sparse(file,profileCap+1);const read=refuseWhole(file);
 try{assert.throws(()=>loadProfileStore(file),recoverTooBig);assert.equal(read.count(),0)}finally{read.restore()}
 assert.equal(fs.statSync(file).size,profileCap+1);
});
test('async load oversized sparse envelope fails before allocating',async()=>{
 const file=isolated('async-big');sparse(file,storedCap+1);const read=refuseWhole(file);
 try{await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage:fakeSafeStorage()}),recoverTooBig);assert.equal(read.count(),0)}finally{read.restore()}
 assert.equal(fs.statSync(file).size,storedCap+1);
});
test('size race after descriptor stat fails with limited probe and closed handle',async()=>{
 const file=isolated('grow');fs.writeFileSync(file,'{');
 const open=fs.promises.open;let grew=false,closed=false,read=0;
 fs.promises.open=async(p,...a)=>{const h=await open.call(fs.promises,p,...a);if(p===file){
  const stat=h.stat.bind(h),r=h.read.bind(h),close=h.close.bind(h);
  h.stat=async(...args)=>{const s=await stat(...args);if(!grew){grew=true;fs.truncateSync(file,storedCap+1)}return s};
  h.read=async(...args)=>{const got=await r(...args);read+=got.bytesRead;return got};
  h.close=async()=>{closed=true;return close()};
 }return h};
 const whole=refuseWhole(file);
 try{await assert.rejects(()=>loadProfileStoreAsync(file,{safeStorage:fakeSafeStorage()}),recoverTooBig);
  assert(grew&&closed);assert(read<=2);assert.equal(whole.count(),0);
 }finally{fs.promises.open=open;whole.restore()}
 assert.equal(fs.statSync(file).size,storedCap+1);
});
test('protected save refuses oversized current primary without quarantine or replacement',async()=>{
 const file=isolated('save-primary');sparse(file,storedCap+1);const whole=refuseWhole(file);
 try{await assert.rejects(()=>saveProfileStoreAsync(file,{language:'ar'},undefined,()=>true,{safeStorage:fakeSafeStorage()}),/profile-too-large/);
 assert.equal(whole.count(),0)}finally{whole.restore()}
 assert.equal(fs.statSync(file).size,storedCap+1);
 assert.deepEqual(fs.readdirSync(path.dirname(file)),['kinan-data.json']);
});
test('protected save refuses oversized legacy backup without replacing either copy',async()=>{
 const file=isolated('save-backup'),storage=fakeSafeStorage(),bak=file+'.bak';
 await saveProfileStoreAsync(file,{language:'ar'},undefined,()=>true,{safeStorage:storage});
 const before=fs.readFileSync(file);sparse(bak,storedCap+1);const whole=refuseWhole(bak);
 try{await assert.rejects(()=>saveProfileStoreAsync(file,{language:'en'},undefined,()=>true,{safeStorage:storage}),/profile-too-large/);
 assert.equal(whole.count(),0)}finally{whole.restore()}
 assert.deepEqual(fs.readFileSync(file),before);assert.equal(fs.statSync(bak).size,storedCap+1);
 assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(),['kinan-data.json','kinan-data.json.bak']);
});
test('valid protected primary and backup still load and rotate',async()=>{
 const file=isolated('valid'),storage=fakeSafeStorage();
 await saveProfileStoreAsync(file,{language:'ar'},undefined,()=>true,{safeStorage:storage});
 await saveProfileStoreAsync(file,{language:'en'},undefined,()=>true,{safeStorage:storage});
 assert.deepEqual((await loadProfileStoreAsync(file,{safeStorage:storage})).value,{language:'en'});
 assert.deepEqual((await loadProfileStoreAsync(file+'.bak',{safeStorage:storage})).value,{language:'ar'});
});
(async()=>{
 let failed=0;
 try{for(const [name,run] of cases){
  try{await run();console.log('PASS',name)}catch(error){failed++;console.error('FAIL',name,error.message)}
 }}finally{fs.rmSync(caseDir,{recursive:true,force:true})}
 if(failed)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1});
