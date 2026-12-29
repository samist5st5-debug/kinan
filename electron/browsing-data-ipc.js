'use strict';
const {liveStore}=require('./live-store.js');
// Browsing data IPC (privacy summary, clearing history, cache, cookies and ranges), moved out of main.js with the handler code unchanged. Private windows keep nothing to clear.
const BROWSING_DATA=require('./browsing-data.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerBrowsingDataIpc({handle,getStore,storeWriter,clearCacheFor,clearCookiesFor,notify,persist,profiles,renewRecovery,canWrite=()=>true}){
 const store=liveStore(getStore);
handle('privacy-summary',async(p,range)=>{
  // A range switch needs only the list counts, not a cookie enumeration.
  if(range!==undefined)return BROWSING_DATA.rangeCounts(store,range);
  let cookies=0;try{cookies=(await p.networkSession.cookies.get({})).length}catch{}
  return{...BROWSING_DATA.rangeCounts(store,'all'),cookies,storagePath:p.networkSession.getStoragePath?.()||''};
});
// Clear browsing data for a time range (settings and the menu). Private windows keep nothing to clear.
handle('clear-browsing-data',async(p,request)=>{
  const job=BROWSING_DATA.plan(request);if(!job||!job.types.length)return{ok:false,error:'nothing'};
  const from=BROWSING_DATA.cutoff(job.range);
  const profileTypes=job.types.filter(id=>id!=='cache'&&id!=='cookies');
  let recovery;
  const cleared=[],pending=[],failed=[],skipped=[...job.skipped];
  if(!canWrite())return{ok:false,error:'read-only',range:job.range,cleared,pending,failed,skipped:[...skipped,...job.types]};
  if(profileTypes.length){
   const current=getStore();
   BROWSING_DATA.clearStore(current,profileTypes,from);
   // A failed write leaves the change in memory. Do not restore an old snapshot
   // over newer navigation, permission or download changes made during the save.
   let saved=false;
   try{saved=await persist(current)===true&&getStore()===current}catch{}
   (saved?cleared:pending).push(...profileTypes);
   for(const profile of profiles.values())notify(profile);
   if(saved&&job.range==='all'&&profileTypes.includes('history')&&request.renewRecovery===true){
    try{recovery=await renewRecovery(p,current)}catch{recovery='failed'}
   }
  }
  // Independent session operations can succeed even if saving the profile failed.
  for(const [id,clear] of [['cache',clearCacheFor],['cookies',clearCookiesFor]]){
   if(!job.types.includes(id))continue;
   try{if(await clear(p)===false)failed.push(id);else cleared.push(id)}
   catch{failed.push(id)}
  }
  const ok=!pending.length&&!failed.length;
  return{ok,...(recovery?{recovery}:{}),range:job.range,cleared,pending,failed,skipped,
   ...(!ok?{error:pending.length?'saveFailed':'clearFailed'}:{})};
});
// What is cleared when KINAN closes (main applies it in before-quit). Private windows keep nothing, so they cannot change it.
handle('clear-on-exit-get',()=>BROWSING_DATA.normalizeExit(store.clearOnExit));
handle('clear-on-exit-set',(p,settings)=>{
  const next=BROWSING_DATA.normalizeExit(settings);
  const result=storeWriter.update({apply:s=>{s.clearOnExit=next}});
  return result.ok?{ok:true,settings:next}:{ok:false,error:'saveFailed'};
});
}
module.exports={registerBrowsingDataIpc};
