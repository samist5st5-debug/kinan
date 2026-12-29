'use strict';
// Opt-in clipboard manager: up to 50 texts copied on this computer, kept in the profile
// (store.clipboardHistory, encrypted with Electron safeStorage) so they survive a restart. A private window never reads, writes or pastes them: every
// channel is 'deny' in electron/channel-policy.js, the shell hides the button there, and the watcher below stops
// recording while a private window is focused. A vault secret is never recorded: text that is (or contains) a saved
// password, card number or passport number is skipped, so a password copied from the vault — cleared again after
// 30 seconds by vault-ipc.js — never lands in the history. Images are not recorded, only text.
const {randomUUID}=require('node:crypto');
const SAFE=require('./safe-crypto.js');
const VERSION=1,MAX_BLOB=8*1024*1024;
const MAX_ITEMS=50,MAX_TEXT=10000,POLL_MS=800;

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// clipboard         Electron's, passed in so the module runs (and is tested) without Electron
// getStore()        current profile data (main replaces the object on restore, so it is read on every use)
// storeWriter       the one way to change the saved profile
// getVaultSecrets() the saved secrets (passwords, card numbers, passport numbers), never sent to the shell
// isPrivateFocused() whether a private window holds the keyboard focus right now
// app, persistNow   clearForQuit() is called by main only once the quit is decided (a cancelled quit,
//                   e.g. at the downloads confirmation, must keep the history): with "clear on close"
//                   the history is wiped before the profile is written for the last time
function registerClipboardIpc({handle,clipboard,getStore,storeWriter,getVaultSecrets,isPrivateFocused,app,persistNow,safeStorage,profileWritable=()=>true}){
 let items=[],profile=null,loadedRaw,epoch=0,queue=Promise.resolve();
 let lastText=null,lastWritten=null,timer=null;
 const publicItems=()=>items.map(i=>({id:i.id,text:i.text,pinned:i.pinned,at:i.at}));
 function run(task){
  const next=queue.then(task,task);
  queue=next.catch(()=>{});
  return next;
 }
 async function save(next,soon,store,expected,ticket,capture){
  let sealed;
  try{sealed={version:VERSION,method:'safeStorage',data:await SAFE.encrypt(safeStorage,JSON.stringify(next),{remember:false})}}catch{return false}
  // Restore, clear-on-close, or profile replacement while encrypting invalidates the pending write.
  if(ticket!==epoch||!profileWritable()||getStore()!==store||store.clipboardHistory!==expected)return false;
  if(capture!==undefined&&!canRead(capture))return false;
  try{
   const result=storeWriter.update({source:'clipboard',soon:soon===true,apply:s=>{s.clipboardHistory=sealed}});
   if(!result.ok&&result.error!=='unchanged')return false;
   profile=store;loadedRaw=sealed;items=next;
   return true;
  }catch{return false}
 }
 async function load(){
  if(!profileWritable())return false;
  const store=getStore(),raw=store.clipboardHistory,ticket=epoch;
  if(store===profile&&raw===loadedRaw)return SAFE.available(safeStorage);
  // No other profile's rows are visible during a retry or a failed migration.
  profile=null;loadedRaw=undefined;items=[];
  if(!await SAFE.ready(safeStorage))return false;
  if(ticket!==epoch||!profileWritable()||getStore()!==store||store.clipboardHistory!==raw)return false;
  if(Array.isArray(raw)&&raw.length){
   // Keep the old array untouched until protection and the profile update both succeed.
   return save(normalizeItems(raw),false,store,raw,ticket);
  }
  let restored=[];
  if(raw!=null&&!Array.isArray(raw)){
   if(raw.version!==VERSION||raw.method!=='safeStorage'||typeof raw.data!=='string'||!raw.data||raw.data.length>MAX_BLOB)return false;
   try{
    const clear=JSON.parse(await SAFE.decrypt(safeStorage,raw.data,{remember:false}));
    if(!Array.isArray(clear)||clear.length>MAX_ITEMS)return false;
    restored=normalizeItems(clear);
    if(restored.length!==clear.length)return false;
   }catch{return false}
  }
  if(ticket!==epoch||!profileWritable()||getStore()!==store||store.clipboardHistory!==raw)return false;
  profile=store;loadedRaw=raw;items=restored;
  return true;
 }
 function saveCurrent(next,soon=false){return save(next,soon,profile,loadedRaw,epoch)}
 function secrets(){
  try{const list=getVaultSecrets?.();return Array.isArray(list)?list.filter(s=>typeof s==='string'&&s.length>0):null}catch{return null}
 }
 function isSecret(text){
  const list=secrets();
  if(!list)return true; // unknown sensitivity: do not retain this clipboard entry
  for(const secret of list){
   if(text===secret||text.trim()===secret)return true;
   if(secret.length>=8&&text.includes(secret))return true;
   if(secret.length<8){
    // Short saved secrets only match standalone tokens, not embedded parts of ordinary words.
    const literal=secret.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if(new RegExp('(?:^|[^\\p{L}\\p{M}\\p{N}_])'+literal+'(?:$|[^\\p{L}\\p{M}\\p{N}_])','u').test(text))return true;
   }
  }
  return false;
 }
 // One copy, newest first; a pinned item is never pushed out by newer copies.
 async function record(text,capture){
  if(!canRead(capture))return false;
  if(typeof text!=='string'||!text.trim()||text.length>MAX_TEXT)return false;
  if(text===lastWritten){lastWritten=null;lastText=text;return false}
  lastText=text;
  if(isSecret(text)||!await load()||!canRead(capture))return false;
  const existing=items.find(i=>i.text===text);
  const next=items.filter(i=>i.text!==text);
  next.unshift(existing?{...existing,at:Date.now()}:{id:randomUUID(),text,pinned:false,at:Date.now()});
  while(next.length>MAX_ITEMS){
   const drop=next.map((i,index)=>({i,index})).reverse().find(x=>!x.i.pinned);
   next.splice(drop?drop.index:next.length-1,1);
  }
  return save(next,true,profile,loadedRaw,epoch,capture);
 }
 // Invalidate pending clipboard reads and automatic saves on every pause.
 // The first successful read after a pause is a baseline, never a new copy.
 let generation=0,reading=null;
 function pause(){
  generation++;lastText=null;lastWritten=null;
 }
 function stop(){
  if(timer!==null)clearInterval(timer);
  timer=null;pause();
 }
 function canRead(capture){
  if(timer===null||capture!==generation)return false;
  if(!profileWritable()||getStore().clipboardRecording!==true){stop();return false}
  if(isPrivateFocused?.()){pause();return false}
  return true;
 }
 async function poll(){
  const capture=generation;
  if(reading===capture||!canRead(capture))return false;
  reading=capture;
  try{
   let text;
   try{text=await clipboard.readText()}catch{return false}
   if(!canRead(capture)||typeof text!=='string')return false;
   if(lastText===null||text===lastText){lastText=text;return false}
   if(!text.trim()||text.length>MAX_TEXT){lastText='';return false}
   return await run(()=>record(text,capture));
  }finally{if(reading===capture)reading=null}
 }
 function syncRecording(){
  if(!profileWritable()||getStore().clipboardRecording!==true){stop();return}
  if(timer!==null)return;
  timer=setInterval(()=>{void poll()},POLL_MS);
  timer.unref?.();
  void poll();
 }
 // Even a private focus shorter than a polling interval must break continuity.
 app?.on?.('browser-window-focus',(_event,win)=>{
  if(timer===null)return;
  if(isPrivateFocused?.(win))pause();
  else if(lastText===null)void poll();
 });
 app?.on?.('browser-window-blur',()=>{
  if(timer!==null&&lastText===null)void poll();
 });
 handle('clipboard-get',()=>run(async()=>{
  const ok=await load();
  return{ok,items:ok?publicItems():[],recording:timer!==null,clearOnClose:getStore().clipboardClearOnClose===true};
 }));
 handle('clipboard-paste',(p,id)=>run(async()=>{
  if(!await load())return{ok:false,error:'saveFailed'};
  const item=typeof id==='string'?items.find(i=>i.id===id):null;
  if(!item)return{ok:false,error:'not-found'};
  lastWritten=item.text;
  try{await clipboard.writeText(item.text)}catch{lastWritten=null;return{ok:false,error:'failed'}}
  return{ok:true};
 }));
 handle('clipboard-pin',(p,id,pinned)=>run(async()=>{
  if(!await load())return{ok:false,error:'saveFailed'};
  const item=typeof id==='string'?items.find(i=>i.id===id):null;
  if(!item)return{ok:false,error:'not-found'};
  const pin=pinned===true;
  if(pin!==item.pinned&&!await saveCurrent(items.map(i=>i===item?{...i,pinned:pin}:i)))return{ok:false,error:'saveFailed'};
  return{ok:true,pinned:pin};
 }));
 handle('clipboard-remove',(p,id)=>run(async()=>{
  if(!await load())return{ok:false,error:'saveFailed'};
  const next=typeof id==='string'?items.filter(i=>i.id!==id):items;
  if(next.length===items.length)return{ok:false,error:'not-found'};
  if(!await saveCurrent(next))return{ok:false,error:'saveFailed'};
  return{ok:true};
 }));
 handle('clipboard-clear',()=>run(async()=>{
  if(!await load())return{ok:false,error:'saveFailed'};
  const kept=items.filter(i=>i.pinned);
  if(kept.length!==items.length&&!await saveCurrent(kept))return{ok:false,error:'saveFailed'};
  return{ok:true};
 }));
 handle('clipboard-settings-set',(p,settings)=>{
  // The original boolean setting controls only clear-on-close, never consent.
  if(typeof settings?.recording==='boolean'){
   const recording=settings.recording;
   if(!recording)stop();
   if(!profileWritable())return{ok:false,error:'saveFailed'};
   const result=storeWriter.update({source:'clipboard',apply:s=>{s.clipboardRecording=recording}});
   if(!result.ok&&result.error!=='unchanged')return{ok:false,error:'saveFailed',recording:timer!==null};
   syncRecording();
   return{ok:true,recording:timer!==null};
  }
  if(typeof settings!=='boolean')return{ok:false,error:'invalid'};
  if(!profileWritable())return{ok:false,error:'saveFailed'};
  const on=settings;
  const result=storeWriter.update({source:'clipboard',apply:s=>{s.clipboardClearOnClose=on}});
  if(!result.ok&&result.error!=='unchanged')return{ok:false,error:'saveFailed'};
  return{ok:true,clearOnClose:on};
 });
 let clearedForQuit=false;
 function clearForQuit(){
  if(clearedForQuit||!profileWritable()||getStore().clipboardClearOnClose!==true)return;
  clearedForQuit=true;
  stop();epoch++;items=[];profile=null;loadedRaw=undefined;
  try{getStore().clipboardHistory=[]}catch{}
  try{if(typeof persistNow==='function')persistNow()}catch{}
 }
 app?.on?.('will-quit',stop);
 syncRecording();
 return{poll,stop,syncRecording,clearForQuit,items:()=>publicItems()};
}
function normalizeItems(raw){
 if(!Array.isArray(raw))return[];
 const seen=new Set(),out=[];
 for(const item of raw){
  if(!item||typeof item.text!=='string'||!item.text.trim()||item.text.length>MAX_TEXT)continue;
  if(seen.has(item.text))continue;
  seen.add(item.text);
  out.push({id:typeof item.id==='string'&&item.id?item.id:randomUUID(),text:item.text,pinned:item.pinned===true,at:typeof item.at==='number'?item.at:0});
 }
 return out.slice(0,MAX_ITEMS);
}
module.exports={registerClipboardIpc,MAX_ITEMS};
