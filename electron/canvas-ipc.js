'use strict';
// Spatial canvas «اللوح المكاني» channels (ui/canvas.js). Every channel acts on the
// sender's own window (`handle` gives p): its tabs, its groups, its pictures. The boards are saved in the profile file
// (canvas-store.js); a private window gets the default boards in memory only and canvas-save refuses it.
// Image clips are kept out of the profile (canvas-media.js): the profile holds a small reference, the data URL lives
// in canvas-media.json next to it, and both are joined again when the boards are read.
const CANVAS=require('./canvas-store.js');
const MEDIA=require('./canvas-media.js');
const SAVED_SESSIONS=require('./saved-sessions.js');
const SNAPSHOTS=require('./tab-snapshots.js');
const {liveContents}=require('./page-state.js');
const {join:joinGroup}=require('./tab-groups.js');
const {nextGroupColor,validGroupColor}=require('./group-colors.js');
const PNG_PREFIX='data:image/png;base64,',MAX_EXPORT=40*1024*1024;
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
// http(s) addresses only, at most 2000 characters (the same rule the saved boards use).
const {webUrl}=CANVAS;

// handle(name,fn)  main's channel wrapper; getStore() current profile data; storeWriter the profile writer.
// allGroupIds() the ids of every open window's tab groups (canvas-state passes them to the board).
// dialog, app, fs, path, nativeText   Electron's and Node's, passed in so canvas-export runs (and is tested) without Electron.
function registerCanvasIpc({handle,getStore,storeWriter,showTab,notify,dialog,app,fs,path,nativeText=k=>k,newTab,closeTab,getStorePath=()=>'',allGroupIds=()=>null}){
 const saved=()=>CANVAS.normalize(getStore().canvas);
 handle('canvas-state',p=>{
  if(p?.private)return{private:true,...CANVAS.defaults()};
  const boards=saved();
  // groupIds: the tab groups of every open window, so the board can tell a deleted group (its frame goes) from a
  // group that lives in another window (its frame stays). null when main does not pass them.
  const ids=allGroupIds();
  return{private:false,...boards,boards:MEDIA.hydrate(getStorePath(),boards.boards),groupIds:Array.isArray(ids)?ids:null};
 });
 // The profile keeps only image references; the pictures go to canvas-media.json. `rev` grows on every real change,
 // so a second window that saves over a newer board is told instead of silently replacing it.
 handle('canvas-save',(p,data,rev)=>{
  if(!CANVAS.valid(data))return{ok:false,error:'invalid'};
  const existing=saved();
  if(Number.isInteger(rev)&&rev!==existing.rev)return{ok:false,error:'conflict',rev:existing.rev};
  const packed=MEDIA.pack(getStorePath(),Array.isArray(data.boards)?data.boards:[]);
  if(!packed)return{ok:false,error:'media'};
  const wanted=CANVAS.normalize({active:data.active,boards:packed,rev:existing.rev});
  if(JSON.stringify({active:existing.active,boards:existing.boards})===JSON.stringify({active:wanted.active,boards:wanted.boards}))return{ok:true,rev:existing.rev};
  wanted.rev=existing.rev+1;
  const result=storeWriter.update({source:'canvas',apply:s=>{s.canvas=wanted}});
  return result.ok?{ok:true,rev:wanted.rev}:{ok:false,error:result.error||'saveFailed'};
 });
 // Pictures for the cards: the tabs on screen are pictured now, every other tab answers its last picture (or none).
 // `tabIds` (optional) limits the live capture to the cards the board is actually showing.
 handle('canvas-snapshot',async(p,payload={})=>{
  p.tabSnapshotsOn=true;
  const only=Array.isArray(payload?.tabIds)?new Set(payload.tabIds.filter(id=>Number.isInteger(id))):null;
  const shown=p.tabs.filter(t=>{const wc=liveContents(t);return wc&&p.win.contentView.children.includes(t.view)&&(!only||only.has(t.id))});
  for(const t of shown)try{await SNAPSHOTS.take(p,t,{covered:!!p.overlayOpen})}catch{} // under the open board a blank frame never replaces a picture
  const out={};for(const t of p.tabs){const pic=SNAPSHOTS.get(p,t);if(pic)out[t.id]=pic}
  return out;
 });
 // A frame on the board is a tab group: put these tabs in group `groupId` ('new' makes one, null takes them out).
 handle('canvas-group',(p,payload={})=>{
  const ids=Array.isArray(payload.tabIds)?payload.tabIds.filter(id=>typeof id==='number').slice(0,200):[];
  const tabs=ids.map(id=>p.tabs.find(t=>t.id===id)).filter(Boolean);
  let groupId=payload.groupId;
  if(groupId===null){for(const t of tabs)t.groupId=null;notify(p);return{ok:true,groupId:null}}
  if(groupId==='new'){
   groupId=newId();
   p.groups.push({id:groupId,name:typeof payload.name==='string'?payload.name.slice(0,80):'',color:validGroupColor(payload.color)?payload.color:nextGroupColor(p.groups.length),collapsed:false});
  }
  const group=p.groups.find(g=>g.id===groupId);if(!group)return{ok:false,error:'group'};
  if(typeof payload.name==='string')group.name=payload.name.slice(0,80);
  if(validGroupColor(payload.color))group.color=payload.color;
  for(const t of tabs){t.pinned=false;joinGroup(p,t,groupId)}
  notify(p);return{ok:true,groupId};
 });
 // «Open group as tabs»: the group unfolds in the tab strip and its first tab comes to the front.
 handle('canvas-open-group',(p,groupId)=>{
  const group=p.groups.find(g=>g.id===groupId),first=p.tabs.find(t=>t.groupId===groupId);
  if(!group||!first)return false;
  group.collapsed=false;p.activeId=first.id;showTab(p);notify(p);return true;
 });
 // «Open the board's tabs»: every page that is not open right now comes back as a tab (the ones already open stay).
 handle('canvas-open-tabs',(p,payload={})=>{
  const urls=[...(Array.isArray(payload.urls)?payload.urls:[])].map(webUrl).filter(Boolean).slice(0,50);
  if(!urls.length)return{ok:true,opened:0};
  const before=new Set(p.tabs.map(t=>t.id));
  for(const url of urls){try{newTab(p,url,false)}catch{}}
  const fresh=p.tabs.filter(t=>!before.has(t.id));
  if(fresh.length){p.activeId=fresh[0].id;showTab(p);notify(p)}
  return{ok:true,opened:fresh.length};
 });
 // «Close the board's tabs»: only the sender window's own tabs, and only the ones it named.
 handle('canvas-close-tabs',(p,payload={})=>{
  const ids=[...(Array.isArray(payload.tabIds)?payload.tabIds:[])].filter(id=>Number.isInteger(id)).slice(0,200);
  const closing=ids.filter(id=>p.tabs.some(t=>t.id===id));
  for(const id of closing)closeTab(p,id,false);
  if(closing.length)notify(p);
  return{ok:true,closed:closing.length};
 });
 // «Save the board as a session»: the board's open tabs and its link cards under the board's name, opened later
 // from the saved sessions list. Normal windows only (the channel policy refuses it for a private window).
 handle('canvas-save-session',(p,payload={})=>{
  const name=SAVED_SESSIONS.cleanName(payload.name);
  if(!name)return false;
  const ids=new Set((Array.isArray(payload.tabIds)?payload.tabIds:[]).filter(id=>Number.isInteger(id)));
  const urls=(Array.isArray(payload.urls)?payload.urls:[]).map(webUrl).filter(Boolean);
  const tabs=[...p.tabs.filter(t=>ids.has(t.id)),...urls.map(url=>({url}))];
  if(!tabs.length)return false;
  const window=SAVED_SESSIONS.snapshot({tabs,groups:p.groups||[],activeId:p.activeId},{allowedUrl:webUrl});
  if(!window)return false;
  const list=SAVED_SESSIONS.normalizeSessions(getStore().savedSessions,webUrl);
  const id='s'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  const next=SAVED_SESSIONS.add(list,{id,name,window});
  if(!next)return false;
  const result=storeWriter.update({source:'canvas-session',apply:s=>{s.savedSessions=next}});
  return result.ok?id:false;
 });
 // «Export as PNG»: the shell draws the board into a PNG; main asks where to save it (Downloads by default) and
 // writes it. Only a PNG data URL is taken, at most MAX_EXPORT bytes of base64; the name is made file-safe.
 handle('canvas-export',async(p,payload={})=>{
  const data=typeof payload.data==='string'?payload.data:'';
  if(!data.startsWith(PNG_PREFIX)||data.length>MAX_EXPORT||!/^[A-Za-z0-9+/=]+$/.test(data.slice(PNG_PREFIX.length)))return{ok:false,error:'invalid'};
  const name=String(payload.name||'').replace(/[\u0000-\u001f\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim().slice(0,60)||'KINAN';
  const chosen=await dialog.showSaveDialog(p.win,{title:nativeText('cvExport'),defaultPath:path.join(app.getPath('downloads'),name+'.png'),filters:[{name:'PNG',extensions:['png']}]}).catch(()=>({canceled:true}));
  if(chosen.canceled||!chosen.filePath)return{ok:false,error:'cancelled'};
  try{await fs.promises.writeFile(chosen.filePath,Buffer.from(data.slice(PNG_PREFIX.length),'base64'));return{ok:true}}
  catch{return{ok:false,error:'failed'}}
 });
}
module.exports={registerCanvasIpc};
