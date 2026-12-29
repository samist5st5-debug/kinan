'use strict';
const {liveStore}=require('./live-store.js');
const {fileErrorCode}=require('./error-log.js');
// Cookie manager and site-data IPC (settings > privacy), moved out of main.js with the handler code unchanged. Sites with
// cookies, the cookies of one site, removing one cookie or all of a site's, clearing a site's data or all site data.
// Values never reach the page. Normal windows only. Each tool works on one account at a time, except clearing all site data.
const COOKIES=require('./cookie-manager.js');
const ACC=require('./accounts.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore()        current profile data (main replaces the object on restore, so it is read on every use)
// persist()         save the profile
// accountSession(id), accountLogins (Map)   an account's session and sign-in store
// getLoginSessions()   the main session's sign-in store (it is created after startup, so it is read when needed)
function registerCookiesIpc({handle,getStore,persist,accountSession,accountLogins,getLoginSessions,safeWebURL}){
 const store=liveStore(getStore);
 const loginSessionsNow=()=>getLoginSessions();
 // Cookie manager (settings > privacy): sites with cookies, the cookies of one site, removing one
 // cookie or all of a site's cookies. Values never reach the page. Normal profile only.
 // Each tool but «all site data» works on one account at a time: the main one (no account given) or an account's own session.
 function sessionOfAccount(p,accountId){
   if(accountId==null||accountId===''||accountId==='main')return p.networkSession;
   return p.private||typeof accountId!=='string'?null:accountSession(accountId);
 }
 const loginStoreOf=accountId=>accountId&&accountId!=='main'?accountLogins.get(accountId):loginSessionsNow();
 const profileCookies=async(p,accountId)=>{const ses=sessionOfAccount(p,accountId);if(!ses)return[];try{return await ses.cookies.get({})}catch{return []}};
 handle('cookies-sites',async(p,accountId)=>COOKIES.groupBySite(await profileCookies(p,accountId)));
 handle('cookies-for-site',async(p,site,accountId)=>p.private||!COOKIES.validSite(site)?[]:COOKIES.cookiesFor(await profileCookies(p,accountId),site));
 handle('cookie-remove',async(p,target,accountId)=>{
   if(!target||typeof target!=='object')return false;
   const ses=sessionOfAccount(p,accountId);if(!ses)return false;
   const cookie=COOKIES.findExact(await profileCookies(p,accountId),{name:String(target.name??''),domain:String(target.domain??''),path:String(target.path??'/')});
   const url=cookie&&COOKIES.removalUrl(cookie);if(!url)return false;
   try{await ses.cookies.remove(url,cookie.name);return true}catch{return false}
 });
 handle('cookies-remove-site',async(p,site,accountId)=>{
   if(!COOKIES.validSite(site))return false;
   const ses=sessionOfAccount(p,accountId);if(!ses)return false;
   const matching=(await profileCookies(p,accountId)).filter(c=>COOKIES.belongsTo(c,site));
   let removed=0;
   for(const cookie of matching){const url=COOKIES.removalUrl(cookie);if(!url)continue;try{await ses.cookies.remove(url,cookie.name);removed++}catch(error){console.warn('Cookie not removed:',fileErrorCode(error))}}
   return removed===matching.length;
 });
 // Clearing a site's data works on the session the page runs in, so a tab in an account clears that account's copy of the site.
 handle('clear-site-data',async(p,origin,types,accountId)=>{
   if(!safeWebURL(origin))return false;
   const ses=sessionOfAccount(p,accountId);if(!ses)return false;
   const allowed=new Set(['cookies','localstorage','indexdb','websql','serviceworkers','cachestorage','shadercache','filesystem']);
   const storages=Array.isArray(types)?types.filter(x=>allowed.has(x)):['cookies','localstorage','indexdb','serviceworkers','cachestorage'];
   const logins=loginStoreOf(accountId);
   if(storages.includes('cookies'))logins?.purge();
   await ses.clearStorageData({origin:new URL(origin).origin,storages});
   await logins?.checkpoint();
   return true;
 });
 handle('clear-all-site-data',async p=>{
   // The UI currently shares Electron's default storage partition. Preserve
   // only KINAN's own keys before clearing web origins, including uploaded icons
   // and wallpaper. If backup fails, no data is cleared.
   const snapshot=await p.win.webContents.executeJavaScript(`(()=>{
     const out={};for(const key of ['kinan-home-v1','kinan-wallpaper-v1','kinan-language-v1']){
       const value=localStorage.getItem(key);if(value!==null)out[key]=value;
     }return out;
   })()`);
   if(!snapshot||typeof snapshot!=='object')return false;
   store.uiStorageRecovery=snapshot;
   if(!persist())return false;
   try{
     if(!p.private)loginSessionsNow()?.purge();
     const storages=['cookies','localstorage','indexdb','websql','serviceworkers','cachestorage','shadercache','filesystem'];
     await p.networkSession.clearStorageData({storages});
     await p.networkSession.clearCache();
     // "All" includes every saved site account: each has a session and saved sign-ins of its own.
     if(!p.private)for(const {id} of ACC.normalizeAccounts(store.accounts)){
       const ses=accountSession(id);if(!ses)continue;
       accountLogins.get(id)?.purge();await ses.clearStorageData({storages});await ses.clearCache();
     }
   }finally{
     if(!p.win.isDestroyed())await p.win.webContents.executeJavaScript(`(()=>{
       const saved=${JSON.stringify(snapshot)};
       for(const [key,value] of Object.entries(saved))localStorage.setItem(key,value);
     })()`);
   }
   return true;
 });
}
module.exports={registerCookiesIpc};
