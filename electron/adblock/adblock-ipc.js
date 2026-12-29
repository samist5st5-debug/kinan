'use strict';
const {liveStore}=require('../live-store.js');
// Ad blocker IPC (status, on/off, cookie blocking, refresh, the per-page block report and the sites where blocking is off), moved out of
// main.js. Ordinary controls use the service manager; private controls only modify their temporary session.
const BLOCK_REPORT=require('./block-report.js');
const PRIVATE=require('./private-adblock.js');

// handle(name,fn)   main's channel wrapper;  getStore()  current profile data;  storeWriter  change, save, then tell (store-writer.js);  notifyAll()  tell every window
// getAdBlocker(), getAdblockService(), getUnsavedBlocked()   read when needed (they are created after startup or change)
// services          the service manager;  pageOwners  Map of page owners;  blockReport  the live per-page counter
// adBlockOn(), pageUrlOf(owner)   helpers that stay in main.js

function registerAdblockIpc({handle,getStore,storeWriter,notifyAll,getAdBlocker,getAdblockService,getUnsavedBlocked,services,pageOwners,blockReport,adBlockOn,pageUrlOf}){
 const store=liveStore(getStore);
 const pending=new WeakMap();
 const active=p=>p?.private?PRIVATE.state(p.networkSession)?.enabled===true:store.adBlockEnabled!==false&&adBlockOn();
 const inform=(scope=null)=>{
   for(const owner of pageOwners.values()){
    if(scope&&owner?.p?.networkSession!==scope)continue;
    const wc=owner?.tab?.view?.webContents;
    if(wc&&!wc.isDestroyed())wc.send('kinan:page-adblock-state',{enabled:active(owner.p)&&!BLOCK_REPORT.siteAllowed(owner.p?.private?PRIVATE.state(owner.p.networkSession)?.sites:store.adBlockAllowedSites,pageUrlOf(owner))});
   }
   notifyAll();
 };
 handle('adblock-status',p=>{const state=getAdBlocker()?.status()||{enabled:false,ready:false,rules:0,blocked:0};return {...state,enabled:active(p),...(p?.private?{blocked:0}:{})}});
 handle('adblock-set-enabled',async(p,value)=>{
   if(!getAdblockService()||typeof value!=='boolean')return false;
   if(p?.private){
     const ses=p.networkSession,state=PRIVATE.state(ses);if(!state||state.closed)return false;
     const next=(pending.get(ses)||Promise.resolve()).catch(()=>{}).then(async()=>{
       if(PRIVATE.state(ses)!==state)return false;
       if(!await getAdblockService().setPrivate(ses,value))return false;
       if(PRIVATE.state(ses)!==state){getAdblockService().releasePrivate(ses);return false}
       PRIVATE.setEnabled(ses,value);inform(ses);return true;
     });
     pending.set(ses,next);return next;
   }
   // The service manager saves the choice and starts or stops blocking, one change at a time.
   const changed=await services.updateSettings('kinan.adblock',{enabled:value});if(!changed.ok)return false;
   inform();
   return true;
 });
 handle('adblock-set-cookies',(p,value)=>{
   if(typeof value!=='boolean')return false;
   return storeWriter.update({apply:s=>{s.adBlockCookies=value},notify:()=>getAdBlocker()?.setCookieBlocking(value)}).ok;
 });
 handle('adblock-refresh',async()=>getAdBlocker()?getAdBlocker().refresh(true):{ok:false,error:'unavailable'});
 // Block report for the active page, and the sites where blocking is off.
 const activeTabOf=p=>p.tabs.find(t=>t.id===p.activeId)||null;
 handle('adblock-report',p=>{
   const t=activeTabOf(p),wc=t?.view?.webContents,url=t?pageUrlOf({tab:t}):'';
   const site=BLOCK_REPORT.siteKey(url),live=wc&&!wc.isDestroyed()?blockReport.report(wc.id):{count:0,domains:[]};
   return{enabled:active(p),ready:!!getAdBlocker()?.status().ready,site,
     siteOff:!!site&&BLOCK_REPORT.siteAllowed(p.private?PRIVATE.state(p.networkSession)?.sites:store.adBlockAllowedSites,url),count:live.count,domains:live.domains,
     totals:p.private?null:BLOCK_REPORT.addTotals(store.adBlockTotals,getUnsavedBlocked()),private:!!p.private};
 });
 handle('adblock-site-off',(p,off)=>{
   if(typeof off!=='boolean')return false;
   const t=activeTabOf(p),url=t?pageUrlOf({tab:t}):'';
   if(!BLOCK_REPORT.siteKey(url))return false;
   if(p.private){if(!PRIVATE.setSite(p.networkSession,url,off))return false;inform(p.networkSession);return true}
   return storeWriter.update({apply:s=>{s.adBlockAllowedSites=BLOCK_REPORT.setSiteAllowed(s.adBlockAllowedSites,url,off)}}).ok;
 });
 handle('adblock-allowed-sites',p=>BLOCK_REPORT.normalizeSites(p?.private?PRIVATE.state(p.networkSession)?.sites:store.adBlockAllowedSites));
 handle('adblock-allowed-remove',(p,site)=>{
   if(typeof site!=='string')return false;
   if(p.private){const state=PRIVATE.state(p.networkSession);if(!state||!state.sites.includes(site))return false;state.sites=state.sites.filter(x=>x!==site);inform(p.networkSession);return true}
   return storeWriter.update({apply:s=>{
     const before=BLOCK_REPORT.normalizeSites(s.adBlockAllowedSites);
     s.adBlockAllowedSites=before.filter(x=>x!==site);
     return s.adBlockAllowedSites.length!==before.length;
   }}).ok;
 });
}
module.exports={registerAdblockIpc};
