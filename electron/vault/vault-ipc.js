'use strict';
// The password vault IPC (settings > passwords), moved out of main.js with the handler code unchanged: the redacted list,
// reveal/copy behind a native confirmation, save, duplicates, removal and the Chrome password CSV import.
// A saved password never reaches a page except through vault-password-action. Normal windows only.
const VAULT=require('./secure-vault.js');
const AUTOFILL=require('./autofill-policy.js');
const CHROME_IMPORT=require('../chrome-import.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// vaultEntries(strict), saveVault(entries)   the vault's stored entries and their save (async: resolves to saved or not)
// profiles (Map), notify(profile)   every window is told after a change
// nativeText(key)   the text of a native dialog in the current language
// dialog, clipboard   Electron's, passed in so the module runs (and is tested) without Electron
function registerVaultIpc({handle,vaultEntries,saveVault,profiles,notify,nativeText,dialog,clipboard}){
handle('vault-list',p=>vaultEntries(true).map(VAULT.publicEntry));
// A password leaves the vault (shown or copied) only after the person confirms in a native dialog, which a
// compromised shell page cannot click. Every action asks again: an approval is never reused, even for the same entry
// straight afterwards. The user name is not a secret and needs no confirmation.
async function confirmVaultSecret(p,action){
 const {response}=await dialog.showMessageBox(p.win,{type:'question',title:nativeText('appName'),message:nativeText(action==='reveal'?'vaultConfirmReveal':'vaultConfirmCopy'),
  detail:nativeText('vaultConfirmDetail'),buttons:[nativeText('vaultConfirmYes'),nativeText('cancel')],defaultId:1,cancelId:1,noLink:true});
 return response===0;
}
// A copied password is removed from the clipboard after 30 seconds, only if the clipboard still holds that text.
function clearClipboardLater(secret){
 // readText() answers a Promise in this Electron (electron.d.ts); compared as a string it never matched, so the
 // password stayed on the clipboard (found with the clipboard manager, owner 2026-12-11).
 const timer=setTimeout(()=>{Promise.resolve().then(()=>clipboard.readText()).then(text=>{if(text===secret)clipboard.clear()}).catch(()=>{})},30000);
 timer?.unref?.();
}
// Explicit shell actions only: listing stays redacted, copying stays in main.
handle('vault-password-action',async(p,id,action)=>{
 if(!p||p.private||typeof id!=='string'||!['reveal','copy','copy-username'].includes(action))return {ok:false};
 try{
  let entry=vaultEntries().find(x=>x.id===id&&x.category==='password');
  if(!entry)return {ok:false};
  if(action!=='copy-username'){
   if(!(await confirmVaultSecret(p,action)))return {ok:false,cancelled:true};
   // The vault may lock, or the entry may change, while the native dialog is open.
   entry=vaultEntries().find(x=>x.id===id&&x.category==='password');
   if(!entry)return {ok:false};
  }
  if(action==='reveal')return {ok:true,value:entry.password};
  await clipboard.writeText(action==='copy'?entry.password:entry.username);
  if(action==='copy')clearClipboardLater(entry.password);
  return {ok:true};
 }catch{return {ok:false}}
});
handle('vault-save',async(p,raw)=>{
  if(!raw||typeof raw!=='object')return false;
  const entries=vaultEntries(),old=raw.id?entries.find(x=>x.id===String(raw.id)):null;
  if(old){
   // Editing: secrets are never sent to the settings page, so an empty or still-masked secret keeps
   // the saved one; when it was last used is kept too.
   raw={...raw,lastUsedAt:old.lastUsedAt,createdAt:old.createdAt};
   for(const key of ['password','cardNumber','passportNumber'])if(!String(raw[key]??'').trim()||String(raw[key]).startsWith('••••'))raw[key]=old[key];
  }
  const entry=VAULT.normalizeEntry(raw);if(!entry)return false;
  const index=entries.findIndex(x=>x.id===entry.id);
  const natural=index<0&&entry.category==='password'?entries.findIndex(x=>x.category==='password'&&x.origin===entry.origin&&x.username===entry.username):-1;
  const target=index>=0?index:natural;
  if(target>=0){entry.id=entries[target].id;entry.createdAt=entries[target].createdAt;entries[target]=entry}else entries.unshift(entry);
  if(!await saveVault(entries))return false;
  for(const profile of profiles.values())notify(profile);
  return true;
});
handle('vault-duplicates',p=>AUTOFILL.duplicateGroups(vaultEntries()));
// Removes the older copies of one group (named by the entry it keeps), or of every group. The groups are
// worked out here again, so the page can never name what gets removed.
handle('vault-remove-duplicates',async(p,keepId)=>{
  if(p.private)return 0;
  const groups=AUTOFILL.duplicateGroups(vaultEntries()).filter(g=>!keepId||g.keepId===String(keepId));
  const remove=new Set(groups.flatMap(g=>g.removeIds));if(!remove.size)return 0;
  const entries=vaultEntries(),next=entries.filter(x=>!remove.has(x.id));
  if(!await saveVault(next))return 0;
  for(const profile of profiles.values())notify(profile);
  return entries.length-next.length;
});
handle('vault-remove',async(p,id)=>{
  const entries=vaultEntries(),next=entries.filter(x=>x.id!==String(id||''));
  if(next.length===entries.length)return false;
  if(!await saveVault(next))return false;
  for(const profile of profiles.values())notify(profile);return true;
});
handle('vault-import-passwords',async p=>{
  const picked=await dialog.showOpenDialog(p.win,{title:nativeText('vaultImportChromePasswords'),properties:['openFile'],filters:[{name:'Chrome CSV',extensions:['csv']}]});
  if(picked.canceled||picked.filePaths.length!==1)return{status:'canceled'};
  try{
    const imported=CHROME_IMPORT.parseChromePasswordsCsv(picked.filePaths[0]);
    const result=VAULT.mergeImported(vaultEntries(true),imported);
    if(result.added||result.updated){
      if(!await saveVault(result.entries))return{status:'failed'};
      for(const profile of profiles.values())notify(profile);
    }
    return{status:'imported',added:result.added,updated:result.updated,skipped:result.skipped};
  }catch(error){return{status:'failed',error:error.message}}
});
}
module.exports={registerVaultIpc};
