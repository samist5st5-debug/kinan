'use strict';
const {liveStore}=require('./live-store.js');
// Browsing history and per-site permission IPC, moved out of main.js with the handler code unchanged. History: search, remove
// one visit, remove a selection. Permissions: what a site was allowed or blocked, listed, set and reset. Private windows
// see and change none of it.
const HISTORY=require('./browsing-history.js');
const RETENTION=require('./history-retention.js');
const SUGGEST=require('../ui/suggest-core.js');
const SITE_PERMISSION_KINDS=['notifications','geolocation','media','clipboard-read','clipboard-sanitized-write','fullscreen','pointerLock','popups'];

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore()        current profile data (main replaces the object on restore, so it is read on every use)
// storeWriter   change, save, then tell (store-writer.js);  notifySelection() refreshes windows sharing the normal history
function registerHistoryPermissionsIpc({handle,getStore,storeWriter,notifyAll,notifySelection=notifyAll,safeWebURL}){
 const store=liveStore(getStore);
 // «Keep local history»: the choice itself is read by any window, but a private
 // window must never change a general setting (or drop shared history), so both are refused there.
 handle('history-retention-get',()=>RETENTION.normalize(store.historyRetention));
 handle('history-retention-set',(p,choice)=>{
  const value=RETENTION.normalize(choice);
  if(value===RETENTION.normalize(store.historyRetention))return true;
  return storeWriter.update({apply:s=>{
   s.historyRetention=value;
   s.history=RETENTION.keep(s.history,value);
  },notify:notifyAll}).ok;
 });
 handle('history-remove-selected',(p,items)=>{
   if(!Array.isArray(items)||items.length>500)return false;
   const keys=new Set(items.filter(x=>x&&typeof x.url==='string'&&Number.isFinite(x.at)).map(x=>JSON.stringify([x.url,x.at])));
   return storeWriter.update({apply:s=>{s.history=s.history.filter(x=>!keys.has(JSON.stringify([x.url,x.at])))},notify:notifySelection}).ok;
 });
 handle('history-query',(p,query='',period='all')=>{
   const q=String(query||'').toLocaleLowerCase().slice(0,120);
   // «Keep local history» also hides what the profile would have dropped already, so the dialog never shows visits past the chosen window.
   const since=Math.max(period==='today'?Date.now()-86400000:
     period==='week'?Date.now()-604800000:0,RETENTION.sinceMs(store.historyRetention));
   return store.history.filter(h=>(h.at||0)>=since &&
     (!q||String(h.url||'').toLocaleLowerCase().includes(q)||
       String(h.title||'').toLocaleLowerCase().includes(q))).slice(0,350)
     .map(h=>({...h,title:HISTORY.titleFor(h.url,h.title)}));
 });
 handle('history-remove',(p,url,at)=>{
   return storeWriter.update({apply:s=>{
     const original=s.history.length;
     s.history=s.history.filter(h=>!(h.url===url&&h.at===at));
     return s.history.length!==original;
   },notify:notifyAll}).ok;
 });
 // A suggestion removed from the address bar or the Home search box (its ×, or Shift+Delete): every visit of that page,
 // or every results page of those words, leaves the history. Private windows have no history to change.
 handle('history-forget',(p,item)=>{
   if(!item||typeof item!=='object'||!['search','history'].includes(item.kind))return false;
   const one={kind:item.kind,query:String(item.query||'').slice(0,200),url:String(item.url||'').slice(0,4096)};
   if(one.kind==='search'?!one.query:!/^https?:\/\//i.test(one.url))return false;
   return storeWriter.update({apply:s=>{
     const original=s.history.length;
     s.history=s.history.filter(h=>!SUGGEST.forgets(one,h));
     return s.history.length!==original;
   },notify:notifyAll}).ok;
 });
 handle('private-site-cookies',(p,url,value)=>{
  if(!require('./private-cookies.js').change(p,url,value))return false;
  notifyAll();return true;
 });
 // Local typed matches only. Never publish the normal history on the private state object.
 handle('private-suggest',(p,input)=>{
  if(!p.private||typeof input!=='string'||!input.trim()||input.length>512)return [];
  const words=input.trim().toLowerCase().split(/\s+/);
  return RETENTION.keep((store.history||[]).slice(0,100),store.historyRetention).filter(h=>safeWebURL(h.url)&&
   words.every(w=>(h.url+' '+(h.title||'')).toLowerCase().includes(w))).slice(0,4).map(({url,title})=>({url,title}));
 });
 handle('site-permission-get',(p,url)=>{
   try{
     const origin=new URL(url).origin;
     if(!safeWebURL(url))return null;
     return {origin,...(store.sitePermissions?.[origin]||{})};
   }catch{return null}
 });
 handle('site-permission-set',(p,url,permission,value)=>{
   if(!['notifications','geolocation','media','clipboard-read','clipboard-sanitized-write','fullscreen','pointerLock','popups'].includes(permission)||
     !['allow','block','default'].includes(value)||!safeWebURL(url))return false;
   const origin=new URL(url).origin;
   return storeWriter.update({apply:s=>{
     if(!s.sitePermissions||typeof s.sitePermissions!=='object')s.sitePermissions={};
     if(!s.sitePermissions[origin])s.sitePermissions[origin]={};
     if(value==='default')delete s.sitePermissions[origin][permission];
     else s.sitePermissions[origin][permission]=value;
     // When each choice was made, so "Clear browsing data" can clear the last hour / day / week of them.
     if(!s.sitePermissionTimes||typeof s.sitePermissionTimes!=='object')s.sitePermissionTimes={};
     if(!s.sitePermissionTimes[origin])s.sitePermissionTimes[origin]={};
     if(value==='default')delete s.sitePermissionTimes[origin][permission];else s.sitePermissionTimes[origin][permission]=Date.now();
   }}).ok;
 });
 // Every site with saved permissions (settings > privacy), and resetting one site to "ask". "Always open <app>"
 // (external:<scheme>, external-links.js) is listed with them and reset with the site.

 handle('site-permissions-list',p=>{
   if(!store.sitePermissions||typeof store.sitePermissions!=='object')return [];
   return Object.entries(store.sitePermissions).filter(([origin,entry])=>safeWebURL(origin)&&entry&&typeof entry==='object')
     .map(([origin,entry])=>({origin,permissions:Object.fromEntries(Object.entries(entry).filter(([k,v])=>(SITE_PERMISSION_KINDS.includes(k)||/^external:[a-z][a-z0-9+.-]{0,63}$/.test(k))&&['allow','block'].includes(v)))}))
     .filter(x=>Object.keys(x.permissions).length).sort((a,b)=>a.origin.localeCompare(b.origin)).slice(0,1000);
 });
 handle('site-permissions-reset',(p,origin)=>{
   if(typeof origin!=='string'||!store.sitePermissions||!Object.hasOwn(store.sitePermissions,origin))return false;
   return storeWriter.update({apply:s=>{delete s.sitePermissions[origin];if(s.sitePermissionTimes)delete s.sitePermissionTimes[origin]}}).ok;
 });
}
module.exports={registerHistoryPermissionsIpc,SITE_PERMISSION_KINDS};
