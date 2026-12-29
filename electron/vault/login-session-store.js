'use strict';
const fs=require('node:fs'),path=require('node:path');
const {saveProfileStoreAsync}=require('../profile-store.js');
const SAFE=require('../safe-crypto.js');
const {fileErrorCode}=require('../error-log.js');
// Only normal-profile session cookies need a restore checkpoint. Chromium owns
// persistent cookies, IndexedDB and localStorage. Never extend cookie expiry,
// retain deleted cookies, or export any credentials to the renderer.
function createLoginSessionStore({session,safeStorage,file,enabled=()=>true}){
 let timer=null,restoring=false,queue=Promise.resolve(),epoch=0,lastFingerprint='',restoreAborted=false;
 // Keep unresolved rows from the existing encrypted checkpoint alongside fresh
 // session rows, without extending the original checkpoint lease. The v1 format
 // remains readable by older builds; an explicit purge invalidates both groups.
 let failedRestoreCookies=new Map();
 const MAX_ROWS=5000,MAX_DATA=12*1024*1024,MAX_AGE=30*86400000;
 // Absence and unsupported data are different states. Keep unreadable snapshots
 // intact until a successful read or an explicit purge, including on downgrade.
 let protectedSnapshot=false;
 const cookieIdentity=c=>JSON.stringify([c.name,c.domain,c.path||'/']);
 // A checkpoint (a flush when KINAN closes early, hark/startup) waits for a restore still running, so the saved
 // sign-ins on disk are never replaced by the half-restored cookies.
 let restored=Promise.resolve();
 // Whether a checkpoint may be on disk (one from an earlier run counts). Cookies are removed in bursts (hundreds on
 // some pages); the files are deleted on the first removal, not again on every event (periodic-jank, 2026-12).
 let maybeOnDisk=true,purgePending=false;
 // Electron 45 deprecates the synchronous safeStorage calls: the checkpoint is encrypted and decrypted with the async API
 // (safe-crypto.js; availability awaited once, cached, primed after app ready). Same rule as before: only with real
 // encryption, never the plain-text backend.
 const available=()=>SAFE.ready(safeStorage);
 function purge(){
  epoch++;protectedSnapshot=false;lastFingerprint='';if(timer){clearTimeout(timer);timer=null}
  if(!maybeOnDisk){failedRestoreCookies.clear();return}
  purgePending=false;
  for(const target of [file,file+'.bak']){
   try{fs.unlinkSync(target)}
   catch(error){
    if(error.code==='ENOENT')continue;
    purgePending=true;
    console.warn('Session checkpoint removal failed:',fileErrorCode(error));
   }
  }
  maybeOnDisk=purgePending;
  if(!purgePending)failedRestoreCookies.clear();
 }
 function checkpoint(){
  if(purgePending)purge();
  const generation=epoch;
  queue=queue.catch(()=>{}).then(()=>restored).then(async()=>{
   if(!enabled()){purge();return}
   if(purgePending||restoreAborted||protectedSnapshot||!await available())return;
   const all=failedRestoreCookies.size?await session.cookies.get({}):null;
   const cookies=all?all.filter(c=>c.session===true):await session.cookies.get({session:true});
   if(generation!==epoch)return;
   const pending=new Map(),now=Date.now();let oldest=now;
   if(failedRestoreCookies.size){
    if(!all)return;
    const current=new Set(all.filter(c=>!c.partitionKey).map(cookieIdentity));
    for(const [key,entry] of failedRestoreCookies){
     // A different path or partition is not a replacement. Retire only at the
     // original expiry, exact live identity, or explicit purge; never replay here.
     if(current.has(key)||now-entry.at>MAX_AGE)continue;
     if(entry.at>now)return; // clock moved backwards; retain last valid encrypted snapshot
     pending.set(key,entry);cookies.push({...entry.cookie,_kinanDeferredAt:entry.at});oldest=Math.min(oldest,entry.at);
    }
   }
   // Do not silently evict either the deferred rows or the newly captured rows.
   if(cookies.length>MAX_ROWS)return;
   const fingerprint=JSON.stringify([pending.size?oldest:null,cookies]);
   if(fingerprint===lastFingerprint&&await fs.promises.access(file).then(()=>true,()=>false))return;
   const data=await SAFE.encrypt(safeStorage,JSON.stringify({at:oldest,activeAt:now,cookies}),{remember:false});
   if(typeof data!=='string'||data.length>MAX_DATA)return;
   // The disk work runs in the background (it ran every few quiet seconds on a busy site and held the main
   // process on two fsyncs). A removal while it runs (purge: a new epoch) wins: the rename is then skipped.
   await fs.promises.mkdir(path.dirname(file),{recursive:true});
   if(generation!==epoch)return;
   maybeOnDisk=true;
   if(!await saveProfileStoreAsync(file,{version:1,data},undefined,()=>generation===epoch))return;
   if(generation!==epoch)return;
   lastFingerprint=fingerprint;failedRestoreCookies=pending;
   // A predecessor could resurrect an explicitly removed login cookie.
   await fs.promises.unlink(file+'.bak').catch(()=>{});
  });return queue;
 }
 function schedule(){
  if(restoring)return;
  if(timer)clearTimeout(timer);
  timer=setTimeout(()=>{timer=null;checkpoint().catch(error=>console.warn('Session checkpoint unavailable:',fileErrorCode(error)))},4000);
 }
 function restore({signal}={}){
  restoreAborted=signal?.aborted===true;
  const stopped=()=>{restoreAborted=true};
  signal?.addEventListener('abort',stopped,{once:true});
  const run=restoreNow(signal).finally(()=>signal?.removeEventListener('abort',stopped));
  restored=run.catch(()=>{});
  return run;
 }
 async function restoreNow(signal){
  // A purge invalidates the snapshot even if an asynchronous read is already in progress.
  const generation=epoch;
  const cancelled=()=>signal?.aborted||generation!==epoch||purgePending;
  if(cancelled())return;
  if(!enabled()){purge();return}
  restoring=true;
  try{
   let size;
   try{size=fs.statSync(file).size}catch(error){if(error.code==='ENOENT'){protectedSnapshot=false;return}throw error}
   protectedSnapshot=true;
   if(size>MAX_DATA+1024||!await available()||cancelled())return;
   const container=JSON.parse(fs.readFileSync(file,'utf8'));
   if(container.version!==1||typeof container.data!=='string'||container.data.length>MAX_DATA)return;
   const saved=JSON.parse(await SAFE.decrypt(safeStorage,container.data,{remember:false}));
   if(cancelled())return;
   if(!Number.isFinite(saved.at))return;
   if(!Array.isArray(saved.cookies)||saved.cookies.length>MAX_ROWS)return;
   // v1's original at is the oldest lease for downgrade safety. New reads
   // distinguish the fresh group so expired deferred rows cannot expire it too.
   const activeAt=saved.activeAt===undefined?saved.at:saved.activeAt;
   if(!Number.isFinite(activeAt)||activeAt<saved.at)return;
   const valid=[];
   for(const cookie of saved.cookies){
    if(!cookie||typeof cookie!=='object')return;
    const lease=cookie._kinanDeferredAt===undefined?activeAt:cookie._kinanDeferredAt;
    if(!Number.isFinite(lease)||lease<saved.at||lease>activeAt)return;
    if(Date.now()-lease<=MAX_AGE)valid.push({cookie,lease});
   }
   if(!valid.length&&Date.now()-activeAt>MAX_AGE)return purge();
   protectedSnapshot=false;
   const existing=await session.cookies.get({});
   for(const {cookie,lease} of valid){
    if(cancelled())return;
    if(!cookie.session||!cookie.domain||cookie.partitionKey)continue;
    if(existing.some(x=>!x.partitionKey&&cookieIdentity(x)===cookieIdentity(cookie)))continue;
    const hostname=String(cookie.domain).replace(/^\./,'');
    const url=(cookie.secure?'https://':'http://')+hostname+(cookie.path||'/');
    const details={url,name:cookie.name,value:cookie.value,path:cookie.path||'/',secure:!!cookie.secure,httpOnly:!!cookie.httpOnly,sameSite:cookie.sameSite||'unspecified'};
    if(!cookie.hostOnly)details.domain=cookie.domain;
    try{await session.cookies.set(details)}catch(error){if(!cancelled())failedRestoreCookies.set(cookieIdentity(cookie),{cookie,at:lease});console.warn('Saved sign-in cookie not restored:',fileErrorCode(error))}
   }
  }catch(error){restoreAborted=true;console.warn('Saved login session could not be restored:',fileErrorCode(error))}
  finally{restoring=false}
 }
 async function flush(){
  if(timer){clearTimeout(timer);timer=null}
  await checkpoint();await session.cookies.flushStore();session.flushStorageData();
 }
 session.cookies.on('changed',(_event,_cookie,cause,removed)=>{
  // Invalidate the old checkpoint immediately on deletion/expiry, including
  // the small interval before a replacement snapshot reaches disk. An
  // 'overwrite' is only the removal half of a cookie update, not a deletion.
  // An explicit removal or expiry can race an awaited cookies.set during restore.
  // Advance the generation immediately so no later saved row is replayed.
  if(removed&&cause!=='overwrite')purge();
  schedule();
 });
 return{restore,flush,purge,checkpoint};
}
module.exports={createLoginSessionStore};
