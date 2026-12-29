'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {createLoginSessionStore}=require('../electron/vault/login-session-store');
const {fakeSafeStorage,v10Encrypt,v10Decrypt}=require('./fake-safe-storage');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'restore-protected-'));
const fixture=(name,other={})=>({session:true,name,value:'value-'+name,domain:'127.0.0.1',path:'/',hostOnly:true,httpOnly:true,secure:false,...other});
async function run(mode){
 const file=path.join(root,mode+'.json'),part=fixture('a',{partitionKey:{topLevelSite:'https://test.invalid'}}),original=fixture('a');
 const rows=mode.startsWith('partition')?[part]:[],set=[];
 const session={cookies:{on(){},async get(){return structuredClone(rows)},async set(d){
  set.push(d.name);if(mode==='partition-refused')throw Error('synthetic');
  rows.push(fixture(d.name));
 }},flushStorageData(){}};
 const store=createLoginSessionStore({session,safeStorage:fakeSafeStorage(),file});
 const saved={at:Date.now(),cookies:[original]};
 if(mode==='future-payload'){saved.cookies={schema:2,items:[original]}}
 if(mode==='row-limit')saved.cookies=Array.from({length:5001},(_,i)=>fixture('row'+i));
 const container={version:mode==='future-version'?2:1,data:v10Encrypt(JSON.stringify(saved)).toString('base64')};
 if(mode==='wrong-type')container.data={encrypted:'fixture'};
 if(mode==='over-size')container.data='x'.repeat(12*1024*1024+1);
 fs.writeFileSync(file,JSON.stringify(container),{flag:'wx'});
 const before=fs.readFileSync(file);
 await store.restore();rows.push(fixture('later'));
 await Promise.all([store.checkpoint(),store.checkpoint()]);
 if(mode==='partition'){
  assert.deepEqual(set,['a'],'partitioned cookie masked unpartitioned identity');
  const data=JSON.parse(v10Decrypt(Buffer.from(JSON.parse(fs.readFileSync(file)).data,'base64')));
  assert(data.cookies.some(x=>x.name==='a'&&!x.partitionKey));
 }else if(mode==='partition-refused'){
  assert.deepEqual(set,['a']);
  const data=JSON.parse(v10Decrypt(Buffer.from(JSON.parse(fs.readFileSync(file)).data,'base64')));
  assert(data.cookies.some(x=>x.name==='a'&&!x.partitionKey&&x.value===original.value));
  assert(data.cookies.some(x=>x.name==='later'));
  assert.equal(data.at,saved.at);
 }else{
  assert(fs.readFileSync(file).equals(before),'unreadable data overwritten on later save');
  assert.equal(set.length,0);
 }
 store.purge();
 assert(!fs.existsSync(file),'explicit purge must remain effective');
 rows.length=0;rows.push(fixture('new'));
 await store.checkpoint();
 const replacement=JSON.parse(v10Decrypt(Buffer.from(JSON.parse(fs.readFileSync(file)).data,'base64')));
 assert.deepEqual(replacement.cookies.map(c=>c.name),['new'],'purge must not revive the previous snapshot or freeze new writes');
 console.log('PASS',mode);
}
(async()=>{for(const k of ['future-version','wrong-type','over-size','future-payload','row-limit','partition','partition-refused']){
 try{await run(k)}catch(e){console.error('FAIL',k,e.message.split('\n')[0]);process.exitCode=1}
}})().catch(e=>{console.error(e);process.exitCode=1});
