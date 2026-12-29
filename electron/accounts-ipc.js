'use strict';
const {liveStore}=require('./live-store.js');
const {fileErrorCode}=require('./error-log.js');
// Account management IPC (settings > profile): list, create, rename, recolor, clear the data of, and delete an account.
// Moved out of main.js with the handler code unchanged. Normal windows only; a private window has no persistent accounts.
// Link routing and the tab-group functions stay in main.js with the tab code they work on.
const ACC=require('./accounts.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore()        current profile data (main replaces the object on restore, so it is read on every use)
// storeWriter   change, save, then tell (store-writer.js);  persistSoon()   save shortly; notifyLive() tells every window that still exists
// windows()         every window's state; closeTab(owner,tabId,record) closes one tab
// accountSession(id), accountSessions (Map), accountLogins (Map)   the sessions and sign-in stores accounts own
function registerAccountsIpc({handle,getStore,storeWriter,persistSoon,notifyLive,windows,closeTab,accountSession,accountSessions,accountLogins}){
 const store=liveStore(getStore);
 // Accounts (settings > profile). Normal windows only; a private window has no persistent accounts.
 const accountsReply=()=>({accounts:ACC.publicList(store.accounts),colors:ACC.COLORS,max:ACC.MAX_ACCOUNTS});
 const accountsDone=result=>{if(!result.ok)return{ok:false,error:result.error};return storeWriter.update({apply:s=>{s.accounts=result.list},notify:notifyLive}).ok?{ok:true,...accountsReply()}:{ok:false,error:'saveFailed'}};
 handle('accounts-list',p=>p.private?{accounts:[],colors:ACC.COLORS,max:0,private:true}:accountsReply());
 handle('account-create',(p,name,color)=>accountsDone(ACC.createAccount(store.accounts,name,{color})));
 handle('account-rename',(p,id,name)=>accountsDone(ACC.renameAccount(store.accounts,id,name)));
 handle('account-recolor',(p,id,color)=>accountsDone(ACC.recolorAccount(store.accounts,id,color)));
 async function clearAccountData(id){
   const ses=accountSession(id);if(!ses)return false;
   try{accountLogins.get(id)?.purge();await ses.clearStorageData();await ses.clearCache();accountLogins.get(id)?.purge();return true}catch(error){console.warn('Account data could not be cleared:',fileErrorCode(error));return false}
 }
 handle('account-clear',async(p,id)=>{
   if(!ACC.find(store.accounts,id))return{ok:false,error:'missing'};
   return await clearAccountData(id)?{ok:true}:{ok:false,error:'failed'};
 });
 handle('account-delete',async(p,id)=>{
   if(!ACC.find(store.accounts,id))return{ok:false,error:'missing'};
   for(const owner of windows()){
     if(owner.win.isDestroyed())continue;
     for(const tab of owner.tabs.filter(x=>x.accountId===id))closeTab(owner,tab.id,false);
     owner.closedTabs=owner.closedTabs.filter(c=>c.accountId!==id&&!(c.members||[]).some(m=>m.accountId===id)&&!(c.batch||[]).some(m=>m.accountId===id));
   }
   // Its data goes first; if that fails the account stays, so nothing is left behind unreachable.
   if(!await clearAccountData(id))return{ok:false,error:'failed'};
   const done=accountsDone(ACC.removeAccount(store.accounts,id));
   if(done.ok){accountSessions.delete(id);accountLogins.get(id)?.purge();accountLogins.delete(id);store.accountRoutes=ACC.forgetAccount(store.accountRoutes,id);persistSoon()}
   return done;
 });
}
module.exports={registerAccountsIpc};
