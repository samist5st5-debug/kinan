'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {createTempDir}=require('./fixtures/temp-dir');
const {fakeSafeStorage,v10Decrypt,v10Encrypt}=require('./fake-safe-storage');
const {createLoginSessionStore}=require('../electron/vault/login-session-store');
const {dir,dispose}=createTempDir('kinan-login-progress-');
const row=(name,value,more={})=>({name,value,domain:'.fixture.invalid',path:'/',secure:true,httpOnly:true,session:true,...more});
const key=c=>JSON.stringify([c.name,c.domain,c.path,c.partitionKey||null]);
function fixture(initial=[],fail=new Set()){
 const cookies=new EventEmitter();let rows=structuredClone(initial);
 function put(c){rows=rows.filter(x=>key(x)!==key(c));rows.push(c)}
 cookies.get=async q=>structuredClone(q?.session?rows.filter(c=>c.session):rows);
 cookies.set=async d=>{if(fail.has(d.name)&&d.path==='/')throw Error('synthetic failure');put(row(d.name,d.value,{domain:d.domain||new URL(d.url).hostname,path:d.path}))};
 cookies.flushStore=async()=>{};
 return {cookies,put,flushStorageData(){}};
}
function write(file,saved){fs.writeFileSync(file,JSON.stringify({version:1,data:v10Encrypt(JSON.stringify(saved)).toString('base64')}),{flag:'wx'})}
function read(file){const c=JSON.parse(fs.readFileSync(file,'utf8'));assert.equal(c.version,1);return JSON.parse(v10Decrypt(Buffer.from(c.data,'base64')))}
const at=Date.now()-14*86400000;
const original=row('failed','old-fixture'),good=row('good','good-fixture'),fresh=row('new','new-fixture');
function manager(file,session){return createLoginSessionStore({session,file,safeStorage:fakeSafeStorage()})}
(async()=>{try{
 const file=path.join(dir,'session.json');write(file,{at,cookies:[original,good]});
 const session=fixture([],new Set(['failed'])),m=manager(file,session);await m.restore();session.put(fresh);await m.checkpoint();
 let saved=read(file);assert(saved.cookies.some(x=>key(x)===key(fresh)&&x.value===fresh.value),'new cookie lost when another restore fails');assert(saved.cookies.some(x=>key(x)===key(original)&&x.value===original.value),'deferred row lost');assert.equal(saved.at,at,'failed row lease must not be extended');
 session.put(row('failed','partition-only',{partitionKey:{topLevelSite:'https://other.invalid'}}));session.put(row('failed','other-path',{path:'/else'}));await m.checkpoint();saved=read(file);assert(saved.cookies.some(x=>key(x)===key(original)&&x.value===original.value));assert(saved.cookies.some(x=>x.path==='/else'));
 const after=fixture([],new Set(['failed'])),m2=manager(file,after);await m2.restore();assert((await after.cookies.get({})).some(x=>key(x)===key(fresh)));after.put(row('failed','replacement'));await m2.checkpoint();saved=read(file);assert(saved.cookies.some(x=>key(x)===key(original)&&x.value==='replacement'));assert(!saved.cookies.some(x=>x.value==='old-fixture'));assert(saved.at>at);
 const persistent=path.join(dir,'persistent.json');write(persistent,{at,cookies:[original,good]});const p=fixture([],new Set(['failed'])),pm=manager(persistent,p);await pm.restore();p.put(row('failed','permanent',{session:false}));p.put(fresh);await pm.checkpoint();saved=read(persistent);assert(!saved.cookies.some(x=>key(x)===key(original)));assert(saved.cookies.some(x=>key(x)===key(fresh)));
 const deleted=path.join(dir,'deleted.json');write(deleted,{at,cookies:[original,good]});const d=fixture([],new Set(['failed'])),dm=manager(deleted,d);await dm.restore();dm.purge();d.put(fresh);await dm.checkpoint();assert(!read(deleted).cookies.some(x=>key(x)===key(original)));
 // A 31-day-old deferred row must expire without discarding the fresh group.
 const expired=path.join(dir,'expired.json'),old=Date.now()-31*86400000;
 write(expired,{at:old,activeAt:Date.now()-86400000,cookies:[{...original,_kinanDeferredAt:old},fresh]});
 const e=fixture(),em=manager(expired,e);await em.restore();assert.deepEqual((await e.cookies.get({})).map(x=>x.name),['new']);await em.checkpoint();assert.deepEqual(read(expired).cookies.map(x=>x.name),['new']);
 // Never displace the old checkpoint on a size-limit overflow.
 const capped=path.join(dir,'limit.json');write(capped,{at,cookies:[original]});const before=fs.readFileSync(capped);
 const c=fixture(Array.from({length:5000},(_,i)=>row('r'+i,'fixture')),new Set(['failed'])),cm=manager(capped,c);await cm.restore();await cm.checkpoint();assert(fs.readFileSync(capped).equals(before),'row cap must preserve previous checkpoint rather than drop rows');
 // On demand, run the actual old KINAN reader with the current encrypted v1
 // snapshot. No old profile, credentials, or personal session is accessed.
 if(process.env.KINAN_LEGACY_REPO){
  const cp=require('node:child_process'),vm=require('node:vm'),{createRequire}=require('node:module');
  const code=cp.execFileSync('git',['-C',process.env.KINAN_LEGACY_REPO,'show','5345428e:electron/vault/login-session-store.js'],{encoding:'utf8'});
  const legacy={exports:{}};vm.runInThisContext('(function(require,module){'+code+'\n})')(createRequire(require.resolve('../electron/vault/login-session-store')),legacy);
  const f=path.join(dir,'downgrade.json');write(f,{at,cookies:[original,good]});const newest=fixture([],new Set(['failed'])),nm=manager(f,newest);await nm.restore();newest.put(fresh);await nm.checkpoint();
  const oldReader=fixture([],new Set(['failed'])),legacyManager=legacy.exports.createLoginSessionStore({session:oldReader,file:f,safeStorage:fakeSafeStorage()});await legacyManager.restore();assert((await oldReader.cookies.get({})).some(x=>key(x)===key(fresh)));assert(read(f).cookies.some(x=>x.value===original.value));await legacyManager.checkpoint();assert(read(f).cookies.some(x=>x.value===original.value));
  legacyManager.purge();await legacyManager.checkpoint();assert(!fs.existsSync(f)||!read(f).cookies.some(x=>x.value===original.value));const upgraded=fixture([fresh]),um=manager(f,upgraded);await um.restore();await um.checkpoint();assert(!read(f).cookies.some(x=>x.value===original.value));console.log('PASS actual 5345428e reader: fresh row recovered, deferred row retained on failed restore, explicit purge does not resurrect it');
 }
 console.log('PASS independent expiry of deferred row and bounded checkpoint refusal');
 console.log('PASS progress while one restore fails; original lease; partition and path identity; restart; replacement; persistent replacement; explicit purge');
 }finally{dispose()}})().catch(e=>{console.error(e);process.exitCode=1});
