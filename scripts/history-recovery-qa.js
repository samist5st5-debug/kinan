'use strict';
// Windows: node .\scripts\history-recovery-qa.js
// No Electron, userData lookup or network. All writes confined to this new fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const {prepareEncryption}=require('../electron/safe-storage-check.js');
const {createUpgradeSnapshot}=require('../electron/upgrade-snapshot.js');
const {saveProfileStoreAsync,loadProfileStoreAsync}=require('../electron/profile-store.js');
const {registerBrowsingDataIpc}=require('../electron/browsing-data-ipc.js');
const {renewHistoryRecovery}=require('../electron/history-recovery.js');
async function checkOptIn(){
 const channels={},store={history:[],floatingHistory:[]};
 let calls=0,saved=true;
 registerBrowsingDataIpc({handle:(name,fn)=>{channels[name]=fn},getStore:()=>store,
  profiles:new Map(),persist:async()=>saved,renewRecovery:async()=>{calls++;return 'cancelled'}});
 const clear=request=>channels['clear-browsing-data']({},request);
 const all={range:'all',types:['history']};
 await clear(all);
 await clear({...all,range:'hour',renewRecovery:true});
 await clear({...all,types:['downloads'],renewRecovery:true});
 saved=false;
 await clear({...all,renewRecovery:true});
 assert.equal(calls,0);
 saved=true;
 assert.equal((await clear({...all,renewRecovery:true})).recovery,'cancelled');
 assert.equal(calls,1);
}
async function run(){
 await checkOptIn();
 const safeStorage=fakeSafeStorage();
 await prepareEncryption(safeStorage);
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'kinan-k11-')));
 assert.deepEqual(fs.readdirSync(root),[]);
 const file=path.join(root,'kinan-data.json'),legacy=file+'.bak',backup=file+'.protected.bak';
 const visit={url:'https://visit.invalid/',title:'Synthetic',at:Date.now()};
 const clean={language:'ar',history:[],floatingHistory:[],bookmarks:[{title:'Keep',url:'https://keep.invalid/'}],
  downloads:[{id:'keep'}],uiPreferences:{scale:1},futureField:{nested:[1,2]}};
 const old={...clean,history:[visit],floatingHistory:[visit]};
 for(const target of [file,legacy])fs.writeFileSync(target,JSON.stringify(old),{flag:'wx'});
 const config={directory:root,version:'0.9.171',migration:'profile-protection-v1'};
 const slot=path.join(root,'recovery',config.version+'-'+config.migration);
 const archived=path.join(slot,'kinan-data.json');
 const other=[path.join(root,'export.json'),path.join(root,'kinan-tasks.json')];
 for(const target of other)fs.writeFileSync(target,'{}',{flag:'wx'});
 assert.equal(createUpgradeSnapshot(config).status,'created');
 other.push(path.join(slot,'kinan-tasks.json'),path.join(slot,'unknown.json'));
 fs.writeFileSync(other.at(-1),'{}',{flag:'wx'});
 for(const value of [old,clean])assert.equal(await saveProfileStoreAsync(file,value,undefined,()=>true,{safeStorage}),true);
 const original=[legacy,backup,archived,archived+'.bak',path.join(slot,'manifest.json')].map(name=>[name,fs.readFileSync(name)]);
 const unchanged=()=>{for(const [name,bytes] of original)assert.deepEqual(fs.readFileSync(name),bytes)};
 let active=true,asked=0;
 const renew=(confirm,extra={})=>renewHistoryRecovery({file,safeStorage,current:()=>active,
  confirm:async count=>{asked++;assert.equal(count,4);return confirm()},...extra});
 let decryptions=0;
 const failSecond=fakeSafeStorage({failDecrypt:()=>++decryptions===2});
 await prepareEncryption(failSecond);
 decryptions=0;
 assert.equal(await renew(()=>true,{safeStorage:failSecond}),'failed');
 assert.equal(decryptions,2);
 assert.equal(asked,0);unchanged();
 assert.equal(await renew(()=>false),'cancelled');unchanged();
 assert.equal(await renew(()=>{active=false;return true}),'failed');unchanged();active=true;
 const unlink=fs.unlinkSync;
 let result;
 try{
  fs.unlinkSync=name=>{if(name===archived)throw Error('synthetic-lock');return unlink(name)};
  result=await renew(()=>true);
 }finally{fs.unlinkSync=unlink}
 assert.equal(result,'partial');
 assert.equal(fs.existsSync(archived),true);
 assert.equal(createUpgradeSnapshot(config).status,'existing');
 assert.equal(await renewHistoryRecovery({file,safeStorage,current:()=>true,confirm:async n=>n===2}),'done');
 for(const name of [legacy,archived,archived+'.bak'])assert.equal(fs.existsSync(name),false);
 for(const name of other)assert.equal(fs.readFileSync(name,'utf8'),'{}');
 assert.equal(createUpgradeSnapshot(config).status,'existing');
 assert.equal(JSON.parse(fs.readFileSync(backup,'utf8')).format,'kinan-profile');
 fs.writeFileSync(file,'{bad');
 const recovered=await loadProfileStoreAsync(file,{safeStorage});
 assert.equal(recovered.status,'recovered');
 assert.deepEqual(recovered.value,clean);
 console.log('PASS K-11 opt-in, failure, cancellation, stale save, partial removal, retry, full recovery');
}
run().catch(error=>{console.error(error);process.exitCode=1});
