'use strict';
// Opt-in synthetic benchmark for audit A-8.3/A-8.12. Real main.js state projection
// and profile writer, stubbed Electron/services and generated data, no real profile.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),{hash}=require('node:crypto');
const {saveProfileStore,saveProfileStoreAsync}=require('../electron/profile-store.js');
const {windowStateKey}=require('../electron/window-state-key.js');
const source=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
const start=source.indexOf('function state(p)'),end=source.indexOf('function saveSessionWindows()',start);
assert(start>=0&&end>start);
const rows=(count,make)=>Array.from({length:count},(_,i)=>make(i));
const url=i=>'https://example.test/page/'+i;
function fixture(tabs,bookmarks,iconBytes){
 const store={bookmarks:rows(bookmarks,i=>({id:i,title:'علامة Bookmark '+i,url:url(i)})),bookmarkFolders:[],apps:[],accounts:[],shortcuts:{},
  history:rows(bookmarks*2,i=>({title:'زيارة '+i,url:url(i),at:i})),downloads:[]};
 const p={activeId:0,private:false,groups:[],closedTabs:[],tabs:rows(tabs,i=>({id:i,title:'تبويب '+i,url:url(i),favicon:'data:image/png;base64,'+Buffer.alloc(iconBytes,i%256).toString('base64')}))};
 const ctx={SAFE_MODE:false,HARDWARE_ACCELERATION:true,store,siteIconRevision:0,adBlocker:null,safeStorage:null,
  SHORTCUTS:{bindings:x=>x},ACC:{publicList:x=>x},VAULT:{protectionState:()=> 'os'},TAB_SLEEP:{normalizeMinutes:()=>0,normalizeHosts:()=>[]},
  app:{getPath:()=>'/synthetic/Downloads'},downloadList:()=>[],vaultEntryCount:()=>0,siteAppOffer:()=>null,
  shellIcon:(_p,icon)=>icon,liveContents:()=>null,siteDark:{describe:()=>null},
  PAGE_BEHAVIOR:{resolve:()=>({allowCopy:true})},pageBehaviorNow:()=>({allowCopy:true}),pageState:()=>({}),URL};
 const state=vm.runInNewContext(source.slice(start,end)+'\nstate',ctx);
 return {make:()=>state(p),store};
}
function stats(times){const s=times.slice().sort((a,b)=>a-b);return {median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3)}}
function perCall(n,fn){
 for(let i=0;i<60;i++)fn();
 const out=[];
 for(let i=0;i<n;i++){const t=performance.now();fn();out.push(performance.now()-t)}
 return stats(out);
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-audit-state-'));
 try{for(const [name,tabs,bookmarks,iconBytes] of [['typical',24,150,256],['heavy',100,1500,2048]]){
  const {make,store}=fixture(tabs,bookmarks,iconBytes),state=make(),text=JSON.stringify(state),bytes=Buffer.byteLength(text);
  const file=path.join(dir,name+'.json');saveProfileStore(file,store);
  const disk=[],prepare=[];
  for(let i=0;i<16;i++){store.auditRevision=i;const t=performance.now();const write=saveProfileStoreAsync(file,store);prepare.push(performance.now()-t);await write;disk.push(performance.now()-t)}
  console.log(JSON.stringify({name,tabs,bookmarks,snapshotUtf8Bytes:bytes,profileBytes:fs.statSync(file).size,
   untunedKeyCodeUnits:text.length,retainedKeyCodeUnits:windowStateKey(state).length,
   stateProjectionMs:perCall(240,make),snapshotJSONMs:perCall(240,()=>JSON.stringify(state)),
   hashExtraMs:perCall(240,()=>hash('sha256',text,'base64url')),productionKeyMs:perCall(240,()=>windowStateKey(state)),
   profileSyncPreparationMs:stats(prepare),profileFullAsyncWriteMs:stats(disk)}));
 }}finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
