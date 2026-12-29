'use strict';
// KINAN's own message box. showMessageBox(win, options) has Electron's shape and answer ({response, checkboxChecked})
// but draws the box inside the window's shell (#dialogRoot .modal, the current theme) instead of a Windows dialog.
// The native box stays only when there is no shell to draw in: no window, the shell is loading or crashed, or it does
// not acknowledge within ACK_MS. File pickers are not message boxes and stay native.
const {dialog,ipcMain}=require('electron');
const {fromTopFrame}=require('./channel-policy.js');
const ACK_MS=1500;
let resolveWindow=()=>null,seq=0;const pending=new Map();
// Process-local counters only. Never retain messages, fields or window references.
const stats={acknowledged:0,timedOut:0,lateAck:0,windowGone:0,sendFailed:0};
const expired=new WeakMap();
function dialogStats(){return {...stats}}
function setWindowResolver(fn){resolveWindow=typeof fn==='function'?fn:()=>null}
function clean(options){
  const o=options||{},buttons=(Array.isArray(o.buttons)&&o.buttons.length?o.buttons:['OK']).map(String);
  const index=(v,fallback)=>Number.isInteger(v)&&v>=0&&v<buttons.length?v:fallback;
  return {type:['none','info','error','question','warning'].includes(o.type)?o.type:'none',title:String(o.title||''),
    message:String(o.message||''),detail:String(o.detail||''),buttons,defaultId:index(o.defaultId,0),
    cancelId:index(o.cancelId,buttons.length>1?buttons.length-1:0),danger:!!o.danger,checkboxLabel:String(o.checkboxLabel||''),checkboxChecked:!!o.checkboxChecked,
    // Text fields (KINAN's own box only; the sign-in box of a site asking for a user name and password): at most 4,
    // 'text' or 'password'. Their values come back as answer.values, never logged.
    fields:(Array.isArray(o.fields)?o.fields:[]).slice(0,4).map(f=>({name:String(f?.name||'').replace(/[^\w-]/g,'').slice(0,32),
      label:String(f?.label||'').slice(0,80),type:f?.type==='password'?'password':'text',value:String(f?.value||'').slice(0,1024)})).filter(f=>f.name),
    // How KINAN's own box draws it (dialog v3, 2026-12-16); a native box ignores these (nativeOptions folds the text in):
    // site = the host that asks (shown as the chip under the title), icon = a KinanIcons name for the tile, tone = danger
    // or ok for a red or green tile, well = one detail row (a file, an app and its link), note = a small ok/warn pill.
    site:String(o.site||'').replace(/[^\w.:\-\[\]]/g,'').slice(0,253),icon:/^[a-z][a-z-]{0,31}$/.test(String(o.icon||''))?String(o.icon):'',
    tone:['danger','ok'].includes(o.tone)?o.tone:'',
    well:o.well&&typeof o.well==='object'?{icon:/^[a-z][a-z-]{0,31}$/.test(String(o.well.icon||''))?String(o.well.icon):'file',
      title:String(o.well.title||'').slice(0,200),meta:String(o.well.meta||'').slice(0,200),code:String(o.well.code||'').slice(0,400)}:null,
    note:o.note&&typeof o.note==='object'&&o.note.text?{tone:o.note.tone==='ok'?'ok':'warn',text:String(o.note.text).slice(0,200)}:null};
}
// A native box has no well or note: their text joins the detail so nothing is lost on the fallback.
function nativeOptions(options){
  const o=options||{},extra=[o.well?.title,o.well?.meta,o.well?.code,o.note?.text].filter(Boolean).map(String);
  if(!extra.length)return options;
  return {...o,detail:[String(o.detail||''),...extra].filter(Boolean).join('\n')};
}
function nativeBox(win,options){options=nativeOptions(options);return win&&!win.isDestroyed()?dialog.showMessageBox(win,options):dialog.showMessageBox(options)}
function settle(id,answer){const entry=pending.get(id);if(!entry)return;pending.delete(id);clearTimeout(entry.timer);entry.cleanup();entry.resolve(answer)}
ipcMain.on('kinan:dialog-ack',(event,id)=>{
  if(!fromTopFrame(event))return;
  const entry=pending.get(id);
  if(!entry){
    if(expired.get(event.sender)?.delete(id))stats.lateAck++;
    return;
  }
  if(event.sender!==entry.wc||entry.acked)return;
  stats.acknowledged++;
  entry.acked=true;
  clearTimeout(entry.timer);
});
ipcMain.on('kinan:dialog-answer',(event,id,response,checked,values)=>{
  const e=pending.get(id);if(!e||event.sender!==e.wc||!fromTopFrame(event))return;
  const r=Number.isInteger(response)&&response>=0&&response<e.box.buttons.length?response:e.box.cancelId;
  const answer={response:r,checkboxChecked:!!checked};
  if(e.box.fields.length)answer.values=Object.fromEntries(e.box.fields.map(f=>[f.name,typeof values?.[f.name]==='string'?values[f.name].slice(0,1024):'']));
  settle(id,answer)});
// windowOrOptions: a BrowserWindow (Electron order) or the options alone (then the focused KINAN window is used).
const LOAD_WAIT_MS=10000;
// A shell still loading (a window just opened) is waited for, up to LOAD_WAIT_MS, before falling back.
function shellReady(wc){
  if(!wc||wc.isDestroyed()||wc.isCrashed?.())return Promise.resolve(false);
  if(!wc.isLoading())return Promise.resolve(true);
  return new Promise(done=>{const finish=ok=>{clearTimeout(timer);wc.removeListener('did-finish-load',loaded);wc.removeListener('destroyed',lost);done(ok)};
    const loaded=()=>finish(true),lost=()=>finish(false),timer=setTimeout(()=>finish(false),LOAD_WAIT_MS);
    wc.once('did-finish-load',loaded);wc.once('destroyed',lost)});
}
async function fallback(id,entry,win,options){
  const {wc,box,resolve}=entry;
  stats.timedOut++;
  const ids=expired.get(wc)||new Set();
  ids.add(id);
  if(ids.size>64)ids.delete(ids.values().next().value);
  expired.set(wc,ids);
  pending.delete(id);
  entry.cleanup();
  const cancelled={response:box.cancelId,checkboxChecked:false};
  if(box.fields.length)cancelled.values={};
  try{
    wc.send('kinan:dialog-cancel',id);
    if(box.fields.length||win.isDestroyed()||wc.isDestroyed())return resolve(cancelled);
    resolve(await nativeBox(win,options));
  }catch{resolve(cancelled)}
}
async function showMessageBox(windowOrOptions,maybeOptions){
  const win=maybeOptions===undefined&&windowOrOptions&&typeof windowOrOptions.isDestroyed!=='function'?null:windowOrOptions;
  const options=maybeOptions===undefined&&!win?windowOrOptions:maybeOptions;
  let p=null;try{p=resolveWindow(win)}catch{}
  const wc=p?.ui?.webContents;
  const fieldsWanted=Array.isArray(options?.fields)&&options.fields.length>0;
  const owner=win||p?.win;
  const ready=process.env.KINAN_NATIVE_MESSAGE_BOXES!=='1'&&p&&!owner?.isDestroyed()&&await shellReady(wc);
  // The window can close while its shell loads. Never move its question to another window.
  if(owner?.isDestroyed()){
    stats.windowGone++;
    return {response:clean(options).cancelId,checkboxChecked:false,...(fieldsWanted?{values:{}}:{})};
  }
  if(!ready){
    // A native box has no text fields: a question that needs them is answered "cancel".
    if(fieldsWanted)return {response:clean(options).cancelId,checkboxChecked:false,values:{}};
    return nativeBox(owner,options);
  }
  const id=++seq,box=clean(options);
  return new Promise(resolve=>{
    const cancel=()=>settle(id,{response:box.cancelId,checkboxChecked:box.checkboxChecked,...(box.fields.length?{values:{}}:{})});
    const gone=()=>{if(pending.has(id)){stats.windowGone++;cancel()}};
    wc.once('destroyed',gone);wc.once('did-start-loading',gone);wc.once('render-process-gone',gone);
    const entry={resolve,wc,box,acked:false,cleanup:()=>{wc.removeListener('destroyed',gone);wc.removeListener('did-start-loading',gone);wc.removeListener('render-process-gone',gone)}};
    entry.timer=setTimeout(()=>{
      if(entry.acked||!pending.has(id))return;
      if(wc.isDestroyed()||p.win.isDestroyed()){gone();return}
      return fallback(id,entry,p.win,options);
    },ACK_MS);
    pending.set(id,entry);
    try{
      if(p.win.isMinimized())p.win.restore();
      if(pending.has(id))wc.send('kinan:dialog',{id,...box});
    }catch{stats.sendFailed++;cancel()}
  });
}
module.exports={showMessageBox,setWindowResolver,dialogStats};
