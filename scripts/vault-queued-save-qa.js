'use strict';
// Run the exact production vault queue together with its IPC handlers and real vault codec.
// Only generated credentials, fake safeStorage and a deterministic persistence failure are used.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const VAULT=require('../electron/vault/secure-vault.js');
const {registerVaultIpc}=require('../electron/vault/vault-ipc.js');
const {fakeSafeStorage}=require('./fake-safe-storage');
const source=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
const start=source.indexOf('function vaultEntries(strict=false){'),end=source.indexOf('function matchingVault(',start);
assert(start>=0&&end>start,'production queue entry points exist');
const fixture=id=>({id,category:'password',origin:'https://fixture.invalid',username:id,password:'synthetic-'+id});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
async function harness(firstOK){
 const safeStorage=fakeSafeStorage(),store={vault:await VAULT.encode([fixture('existing')],safeStorage)};
 const first=deferred(),entered=deferred();let writes=0,notices=0,durable=store.vault;
 const context={store,safeStorage,VAULT,structuredClone,SAFE_MODE:false,console:{warn(){}},fileErrorCode:()=> 'fixture',
  persistNow:async()=>{
   writes++;
   if(writes===1){entered.resolve();if(!await first.promise)return false}
   durable=store.vault;return true;
  }};
 const api=vm.runInNewContext(source.slice(start,end)+'\n({vaultEntries,saveVault})',context);
 const channels={};
 registerVaultIpc({handle:(name,fn)=>{channels[name]=fn},...api,profiles:new Map([[1,{}]]),notify:()=>notices++,nativeText:x=>x,dialog:{},clipboard:{}});
 const normal={private:false};
 const ids=entries=>Array.from(entries,e=>e.id).sort().join(',');
 return {
  save:id=>channels['vault-save'](normal,fixture(id)),
  remove:id=>channels['vault-remove'](normal,id),
  wait:()=>entered.promise,release:()=>first.resolve(firstOK),
  ids:()=>ids(api.vaultEntries(true)),disk:()=>ids(VAULT.read(durable,safeStorage).entries),
  writes:()=>writes,notices:()=>notices
 };
}
(async()=>{
 for(const deletion of process.argv.includes('--delete-only')?[true]:[false,true]){
  const h=await harness(false);
  const a=deletion?h.remove('existing'):h.save('failed');
  await h.wait();
  const b=h.save('later');
  h.release();
  assert.equal(await a,false,'first save failure must be reported');
  assert.equal(await b,false,'dependent snapshot cannot publish after a failed save');
  assert.equal(h.writes(),1,'no persistence attempt for dependent snapshot');
  assert.equal(h.notices(),0,'neither failed mutation is announced as saved');
  assert.equal(h.ids(),'existing','pending state clears to committed vault');
  assert.equal(h.disk(),'existing','committed data unchanged');
  assert.equal(await h.save('later'),true,'independent retry may succeed');
  assert.equal(h.ids(),'existing,later');
  assert.equal(h.disk(),'existing,later','retry excludes failed insertion or deletion');
  assert.equal(h.notices(),1);
 }
 const h=await harness(true),a=h.save('first');
 await h.wait();
 const b=h.save('second');h.release();
 assert.equal(await a,true);assert.equal(await b,true);
 assert.equal(h.disk(),'existing,first,second','successful ordered saves still compose');
 console.log('PASS vault queued saves: failure of insert/delete rejects dependent snapshot; durable retry; successful composition');
})().catch(error=>{console.error(error);process.exitCode=1});
