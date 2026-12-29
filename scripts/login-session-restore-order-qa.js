'use strict';
// Real checkpoint code, synthetic in-memory cookie events and fake secure storage.
const {createLoginSessionStore}=require('../electron/vault/login-session-store');
const {fakeSafeStorage,v10Decrypt}=require('./fake-safe-storage');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{EventEmitter}=require('node:events');
const assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'session-restore-order-'));
const cookie=name=>({name,domain:'127.0.0.1',path:'/',value:'fixture',hostOnly:true,httpOnly:true,secure:false,session:true});
async function run(kind){
 const file=path.join(dir,kind+'.json'),cookies=new EventEmitter();
 let current=[cookie('first'),cookie('second')],sets=0;
 const session={cookies,flushStorageData(){}};
 cookies.get=async()=>structuredClone(current);cookies.flushStore=async()=>{};
 const make=()=>createLoginSessionStore({session,file,safeStorage:fakeSafeStorage()});
 await make().checkpoint();const before=fs.readFileSync(file);
 current=[];const manager=make(),ac=new AbortController();
 let resume,started;const block=new Promise(r=>resume=r),entered=new Promise(r=>started=r);
 cookies.set=async d=>{sets++;if(sets===1){started();await block}if(kind==='failure'&&sets===1)throw Error('fixture');
   current.push(cookie(d.name))};
 const restore=manager.restore({signal:ac.signal});await entered;
 const save=manager.checkpoint();
 if(kind==='abort')ac.abort();
 if(kind==='purge')manager.purge();
 if(kind==='delete'||kind==='expire'||kind==='overwrite')cookies.emit('changed',{},cookie('second'),{delete:'explicit',expire:'expired',overwrite:'overwrite'}[kind],true);
 resume();await restore;await save;
 if(['delete','expire','purge'].includes(kind)){
  assert.equal(sets,1,'stale restore continued after '+kind);
  assert(!fs.existsSync(file),'old checkpoint survived '+kind);
  assert(!fs.existsSync(file+'.bak'));assert(!current.some(x=>x.name==='second'));
 }else if(kind==='failure'){
  const decode=bytes=>JSON.parse(v10Decrypt(Buffer.from(JSON.parse(bytes).data,'base64')));
  const prior=decode(before),saved=decode(fs.readFileSync(file));
  assert.deepEqual(saved.cookies.map(x=>x.name).sort(),['first','second']);
  assert.equal(saved.at,prior.at,'failed row lease was extended');
  assert.equal(saved.cookies.find(x=>x.name==='first')._kinanDeferredAt,prior.at);
 }else if(kind==='abort'){
  assert(fs.readFileSync(file).equals(before),'aborted checkpoint was displaced');
 }else{assert.equal(sets,2);assert.equal(current.length,2)}
 console.log('PASS',kind);
}
(async()=>{for(const k of ['normal','overwrite','abort','failure','purge','delete','expire']){
 try{await run(k)}catch(e){console.error('FAIL',k,e.message);process.exitCode=1}
}})().catch(e=>{console.error(e);process.exitCode=1});
