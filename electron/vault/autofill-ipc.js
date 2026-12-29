'use strict';
const {liveStore}=require('../live-store.js');
// Autofill settings IPC (save offers and never-save sites), moved out of main.js with the handler code unchanged. The page side (offers, suggestions, form candidates) stays in main.js with the page channels.
const AUTOFILL=require('./autofill-policy.js');
const VAULT=require('./secure-vault.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerAutofillIpc({handle,getStore,notify,persist,profiles,saveVault,vaultEntries}){
 const store=liveStore(getStore);
// accept: true = save (or update the login named by choiceId when the page had no user name),
// false = "Not now" for this exact data, 'never' = never offer again for this site.
handle('autofill-save-response',async(p,token,accept,choiceId)=>{
 const pending=p.autofillCandidates?.get(token);if(!pending||p.private)return false;
 p.autofillCandidates.delete(token);
 if(accept==='never'){
  store.autofillNeverSites=AUTOFILL.normalizeNeverSites([pending.origin,...(store.autofillNeverSites||[])]);
  for(const [key,value] of p.autofillCandidates)if(value.origin===pending.origin)p.autofillCandidates.delete(key);
  return persist();
 }
 if(accept!==true){p.dismissedAutofill.add(pending.digest);if(p.dismissedAutofill.size>100)p.dismissedAutofill.delete(p.dismissedAutofill.values().next().value);return true}
 if(store.autoSavePasswords===false||Date.now()-pending.at>600000||pending.tabId!==p.activeId)return false;
 let raw=pending.entry;
 if(pending.choices&&typeof choiceId==='string'&&choiceId){
  // Only a login that was offered for this site can be chosen; it keeps its own user name.
  if(!pending.choices.some(x=>x.id===choiceId))return false;
  const chosen=vaultEntries().find(x=>x.id===choiceId&&x.category==='password');if(!chosen)return false;
  raw={...chosen,password:pending.entry.password,title:pending.entry.title};
 }
 const entry=VAULT.normalizeEntry(raw);if(!entry)return false;
 const entries=vaultEntries(),index=entries.findIndex(x=>x.id===entry.id);
 if(index>=0)entries[index]=entry;else entries.unshift(entry);
 if(!await saveVault(entries))return false;
 for(const profile of profiles.values())notify(profile);return true;
});
handle('autofill-never-list',p=>AUTOFILL.normalizeNeverSites(store.autofillNeverSites));
handle('autofill-never-remove',(p,origin)=>{
  if(typeof origin!=='string')return false;
  const before=AUTOFILL.normalizeNeverSites(store.autofillNeverSites);
  store.autofillNeverSites=before.filter(x=>x!==origin);
  return store.autofillNeverSites.length!==before.length&&persist();
});
}
module.exports={registerAutofillIpc};
