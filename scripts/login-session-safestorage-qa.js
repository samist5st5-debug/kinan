'use strict';
const {createTempDir}=require('./fixtures/temp-dir');
// Audit 2026-12-06: electron/vault/login-session-store.js called the synchronous safeStorage.isEncryptionAvailable(), which
// Electron 45 deprecates (a warning in the log on every checkpoint). It now asks through safe-storage-check.js (the
// async isAsyncEncryptionAvailable, awaited once, cached) with the same behaviour: a checkpoint is written and restored
// only when the system can encrypt and the backend is not plain text. Since owner 2026-12-07 the checkpoint is also
// encrypted / decrypted with the async API (safe-crypto.js), and a checkpoint written by the old encryptString still
// restores. Run: node scripts/login-session-safestorage-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createLoginSessionStore}=require('../electron/vault/login-session-store.js');
const {dir,dispose}=createTempDir('kinan-login-ss-');
const {fakeSafeStorage,v10Encrypt}=require('./fake-safe-storage.js');
function fakeStorage({available=true,backend='gnome_libsecret'}={}){
 const s=fakeSafeStorage({available,backend,delay:30});let syncCalls=0;
 for(const name of ['isEncryptionAvailable','encryptString','decryptString']){const original=s[name];s[name]=(...a)=>{syncCalls++;return original(...a)}}
 Object.defineProperty(s,'syncCalls',{get:()=>syncCalls});Object.defineProperty(s,'asyncCalls',{get:()=>s.calls.available});
 return s;
}
const cookie={name:'sid',value:'v',domain:'.shop.example',path:'/',secure:true,httpOnly:true,session:true};
function fakeSession(cookies){const set=[];return {set,cookies:{on(){},get:async q=>q&&q.session?cookies:[],set:async c=>{set.push(c)},flushStore:async()=>{}},flushStorageData(){}}}
(async()=>{
 try{
  // Fresh store, the async answer not known yet: the checkpoint waits for it (no sync call) and writes.
  const ss=fakeStorage(),file=path.join(dir,'a.json');
  const store=createLoginSessionStore({session:fakeSession([cookie]),safeStorage:ss,file});
  await store.checkpoint();
  assert.equal(ss.syncCalls,0,'no deprecated synchronous safeStorage call');assert.ok(ss.calls.encrypt>=1,'encryptStringAsync is used');
  assert.ok(!fs.readFileSync(file,'utf8').includes('"sid"'),'the checkpoint is encrypted');
  assert.ok(ss.asyncCalls>=1,'the async check is used');
  assert.ok(fs.existsSync(file),'the checkpoint is still written (no behaviour change)');
  // Restore with a fresh safeStorage object (next start): waits for the async answer, then restores.
  const ss2=fakeStorage(),ses=fakeSession([]);
  await createLoginSessionStore({session:ses,safeStorage:ss2,file}).restore();
  assert.equal(ss2.syncCalls,0);assert.equal(ses.set.length,1,'the sign-in cookie is restored');
  // If a profile is cleared while Chromium lists existing cookies, never replay the old snapshot.
  {
   const f=path.join(dir,'cleared.json'),session=fakeSession([]);
   fs.copyFileSync(file,f);
   const manager=createLoginSessionStore({session,safeStorage:ss2,file:f});
   session.cookies.get=async()=>{manager.purge();return []};
   await manager.restore();
   assert.equal(session.set.length,0,'purge must cancel an in-flight restore');
   assert(!fs.existsSync(f));
  }
  // A transient lock is not a successful deletion. Retry on the next explicit purge.
  {
   const f=path.join(dir,'locked.json'),session=fakeSession([]);
   fs.copyFileSync(file,f);
   const manager=createLoginSessionStore({session,safeStorage:ss2,file:f});
   const unlink=fs.unlinkSync,warn=console.warn,logs=[];
   try{
    console.warn=(...args)=>logs.push(args.join(' '));
    fs.unlinkSync=target=>{
     if(target===f)throw Object.assign(Error('PRIVATE_FIXTURE'),{code:'EBUSY'});
     return unlink(target);
    };
    manager.purge();
    assert(fs.existsSync(f));
    await manager.restore();
    assert.equal(session.set.length,0,'a pending purge blocks stale sign-ins');
   }finally{fs.unlinkSync=unlink;console.warn=warn}
   manager.purge();
   assert(!fs.existsSync(f),'purge retries a locked checkpoint');
   assert(logs.some(line=>line.includes('EBUSY'))&&logs.every(line=>!line.includes('PRIVATE_FIXTURE')));
  }
  {
   const session=fakeSession([]),warn=console.warn,logs=[];
   session.cookies.set=async()=>{throw Error('PRIVATE_FIXTURE')};
   try{
    console.warn=(...args)=>logs.push(args.join(' '));
    await createLoginSessionStore({session,safeStorage:ss2,file}).restore();
   }finally{console.warn=warn}
   assert(logs.length===1&&!logs[0].includes('PRIVATE_FIXTURE'),'cookie errors omit private details');
  }
  // Fails closed exactly as before: no encryption, or plain-text backend.
  for(const opts of [{available:false},{backend:'basic_text'}]){
   const s3=fakeStorage(opts),f=path.join(dir,'x-'+Object.keys(opts)[0]+'.json');
   await createLoginSessionStore({session:fakeSession([cookie]),safeStorage:s3,file:f}).checkpoint();
   assert.equal(fs.existsSync(f),false,'nothing written when '+JSON.stringify(opts));assert.equal(s3.syncCalls,0);
  }
  // A checkpoint written by the old synchronous encryptString (same "v10" format) restores through the async API.
  {const old=path.join(dir,'old.json');fs.writeFileSync(old,JSON.stringify({version:1,data:v10Encrypt(JSON.stringify({at:Date.now(),cookies:[cookie]})).toString('base64')}));
   const s4=fakeStorage(),ses4=fakeSession([]);await createLoginSessionStore({session:ses4,safeStorage:s4,file:old}).restore();
   assert.equal(ses4.set.length,1,'an old checkpoint is restored');assert.equal(s4.syncCalls,0);}
  // A runtime without the async API counts as no protection: nothing written (fail closed).
  const legacy={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from('enc:'+s),decryptString:b=>String(b).slice(4)},lf=path.join(dir,'legacy.json');
  await createLoginSessionStore({session:fakeSession([cookie]),safeStorage:legacy,file:lf}).checkpoint();assert.equal(fs.existsSync(lf),false);
  const src=fs.readFileSync(path.join(__dirname,'..','electron','vault','login-session-store.js'),'utf8');
  assert.ok(!/safeStorage\.(isEncryptionAvailable|encryptString|decryptString)\(/.test(src),'no direct synchronous call left in the store');
  console.log('PASS login session safeStorage: async encryption check (awaited, cached), same fail-closed behaviour, no deprecated sync call.');
 }finally{dispose()}
})().catch(e=>{console.error('FAIL login session safeStorage:',e.message);process.exit(1)});
