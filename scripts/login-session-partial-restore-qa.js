'use strict';
// Exercise an individual cookie-set failure in the actual session checkpoint service.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createTempDir}=require('./fixtures/temp-dir');
const {fakeSafeStorage,v10Decrypt}=require('./fake-safe-storage');
const {createLoginSessionStore}=require('../electron/vault/login-session-store.js');
const {dir,dispose}=createTempDir('kinan-login-partial-');
const cookie=(name,value,extra={})=>({name,value,domain:'.fixture.invalid',path:'/',secure:true,httpOnly:true,session:true,...extra});
const originalFailed=cookie('failed','old-synthetic'),good=cookie('good','ok-synthetic'),newOther=cookie('other','new-synthetic');
const identity=c=>JSON.stringify([c.name,c.domain,c.path,c.partitionKey||null]);
function fakeSession(initial=[],failName=''){
 let current=structuredClone(initial);
 const put=c=>{
  const at=current.findIndex(v=>identity(v)===identity(c));
  if(at>=0)current[at]=c;else current.push(c);
 };
 return {put,cookies:{on(){},async get(q){return structuredClone(q?.session===true?current.filter(c=>c.session):current)},
  async set(details){
   if(details.name===failName)throw Error('SYNTHETIC_FAILURE');
   put(cookie(details.name,details.value,{domain:details.domain||new URL(details.url).hostname,path:details.path}));
  },async flushStore(){}},flushStorageData(){}};
}
function read(file){
 const container=JSON.parse(fs.readFileSync(file,'utf8'));
 return JSON.parse(v10Decrypt(Buffer.from(container.data,'base64'))).cookies;
}
async function seed(file){
 const session=fakeSession([originalFailed,good]);
 await createLoginSessionStore({session,safeStorage:fakeSafeStorage(),file}).checkpoint();
 return fs.readFileSync(file);
}
(async()=>{
 try{
  const file=path.join(dir,'partial.json'),original=await seed(file),session=fakeSession([],'failed');
  const manager=createLoginSessionStore({session,safeStorage:fakeSafeStorage(),file});
  await manager.restore();
  assert.equal((await session.cookies.get({})).length,1,'good cookie restored despite another failure');
  session.put(newOther);
  await manager.checkpoint();
  assert(read(file).some(c=>identity(c)===identity(originalFailed)&&c.value===originalFailed.value),'unrelated login must preserve recoverable row');
  assert(read(file).some(c=>identity(c)===identity(newOther)&&c.value===newOther.value),'unrelated new login must be checkpointed');
  session.put(cookie('failed','wrong-path',{path:'/other'}));
  session.put(cookie('failed','partitioned',{partitionKey:{topLevelSite:'https://other.invalid'}}));
  await manager.checkpoint();
  assert(read(file).some(c=>identity(c)===identity(originalFailed)&&c.value===originalFailed.value),'wrong path and partition do not resolve missing identity');
  assert(read(file).some(c=>c.path==='/other'&&c.value==='wrong-path'),'other valid path is saved');
  session.put(cookie('failed','replacement-synthetic'));
  await manager.checkpoint();
  assert(!fs.readFileSync(file).equals(original),'fresh login of same identity should release checkpoint lock');
  const saved=read(file);
  assert(saved.some(c=>c.name==='failed'&&!c.partitionKey&&c.path==='/'&&c.value==='replacement-synthetic'));
  assert(saved.some(c=>c.name==='good'&&c.value==='ok-synthetic'));
  assert(saved.some(c=>c.name==='other'&&c.value==='new-synthetic'));
  const after=fakeSession();
  await createLoginSessionStore({session:after,safeStorage:fakeSafeStorage(),file}).restore();
  assert((await after.cookies.get({})).some(c=>c.name==='failed'&&c.path==='/'&&c.value==='replacement-synthetic'),'later checkpoint restores replacement');
  const persistentFile=path.join(dir,'persistent.json'),persistentBefore=await seed(persistentFile);
  const persistentSession=fakeSession([],'failed');
  const persistentManager=createLoginSessionStore({session:persistentSession,safeStorage:fakeSafeStorage(),file:persistentFile});
  await persistentManager.restore();
  persistentSession.put(cookie('failed','persistent-synthetic',{session:false}));
  persistentSession.put(newOther);
  await persistentManager.checkpoint();
  assert(!fs.readFileSync(persistentFile).equals(persistentBefore));
  assert(!read(persistentFile).some(c=>c.name==='failed'),'persistent replacement is not stored as session cookie');
  assert(read(persistentFile).some(c=>c.name==='other'));
  // Explicit purge invalidates the earlier encrypted snapshot: no failed entry may be resurrected.
  const purged=path.join(dir,'purged.json');await seed(purged);
  const other=fakeSession([],'failed'),p=createLoginSessionStore({session:other,safeStorage:fakeSafeStorage(),file:purged});
  await p.restore();p.purge();assert(!fs.existsSync(purged));
  other.put(newOther);await p.checkpoint();
  assert(read(purged).some(c=>c.name==='other'));
  assert(!read(purged).some(c=>c.name==='failed'),'purged unrecovered cookie must not return');
  // The exact-identity release must never bypass a shutdown abort or an outer decrypt failure.
  for(const mode of ['abort','decrypt','unavailable']){
   const f=path.join(dir,mode+'.json'),before=await seed(f);
   const ses=fakeSession([cookie('failed','replacement-synthetic'),good,newOther]);
   const storage=fakeSafeStorage({failDecrypt:mode==='decrypt',available:mode!=='unavailable'});
   const m=createLoginSessionStore({session:ses,safeStorage:storage,file:f});
   const controller=new AbortController();if(mode==='abort')controller.abort();
   await m.restore({signal:controller.signal});await m.checkpoint();
   assert(fs.readFileSync(f).equals(before),mode+' must preserve original checkpoint');
  }
  console.log('PASS cookie partial restore: preserve unresolved row alongside fresh checkpoint until exact identity or purge; wrong-path/partition rejected; replacement restore; abort/decrypt fail closed');
 }finally{dispose()}
})().catch(error=>{console.error(error);process.exitCode=1});
