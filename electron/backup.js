'use strict';
// Backup: one JSON file with bookmarks, folders, saved sessions, site notes, ad-block exclusions,
// site permissions, shortcuts and browser preferences. NEVER included: passwords, history,
// downloads, cookies/sign-ins, VPN settings, desktop programs (machine-specific paths). Spatial canvas boards
// (store.canvas) travel too: a restored board whose id is already used by a board with content comes in as a copy.
// Restoring only ADDS what is missing (nothing is deleted or overwritten) except plain preferences,
// which take the backup's values after validation. Pure: main.js supplies validators and storage.
const {IMAGE_BUDGET}=require('./canvas-store.js');
const SITE_DARK=require('./site-dark-plan.js');
const {CHOICES:TAB_SLEEP_CHOICES}=require('./tab-sleep.js');

const FORMAT='kinan-backup',VERSION=1,MAX_BYTES=20*1024*1024;
// Credentials embedded in HTTP(S) URLs are secrets and never travel in a portable backup.
function cleanURL(value){
 if(typeof value!=='string')return value;
 try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||(!u.username&&!u.password))return value;u.username='';u.password='';return u.href}catch{return value}
}
function cleanBookmarks(list){
 if(!Array.isArray(list))return[];
 return list.map(item=>{if(!item||typeof item!=='object')return item;const url=cleanURL(item.url);return url===item.url?item:{...item,url,...(typeof item.title==='string'&&item.url?{title:item.title.replaceAll(item.url,()=>url)}:{})}});
}
function cleanSessions(list){
 if(!Array.isArray(list))return list;
 return list.map(session=>{
  if(!session||typeof session!=='object'||!session.window||!Array.isArray(session.window.tabs))return session;
  return{...session,window:{...session.window,tabs:session.window.tabs.map(tab=>{
   if(!tab||typeof tab!=='object')return tab;
   const url=cleanURL(tab.url);
   if(url===tab.url)return tab;
   return{...tab,url,...(typeof tab.title==='string'?{title:tab.title.replaceAll(tab.url,()=>url)}:{})};
  })}};
 });
}
const PERMISSIONS=['notifications','geolocation','media','clipboard-read','clipboard-sanitized-write','fullscreen','pointerLock','popups'];
const SENSITIVE=['geolocation','media','clipboard-read'];
const PREFS={
 searchEngine:v=>['google','duckduckgo','bing','brave','qwant','startpage'].includes(v),
 startupMode:v=>['restore','home','google'].includes(v),
 newTabMode:v=>['google','kinan'].includes(v),
 restoreTabLimit:v=>[10,20,35].includes(v),
 tabSleepMinutes:v=>TAB_SLEEP_CHOICES.includes(v),
 hardwareAcceleration:v=>typeof v==='boolean',
 language:v=>['ar','en'].includes(v),
 adBlockEnabled:v=>typeof v==='boolean',
 adBlockCookies:v=>typeof v==='boolean'
};

function build(store,{version='',now=Date.now()}={}){
 const prefs={};for(const key of Object.keys(PREFS))if(PREFS[key](store[key]))prefs[key]=store[key];
 return{format:FORMAT,version:VERSION,app:String(version||''),createdAt:new Date(now).toISOString(),
  bookmarks:cleanBookmarks(store.bookmarks),bookmarkFolders:Array.isArray(store.bookmarkFolders)?store.bookmarkFolders:[],
  savedSessions:Array.isArray(store.savedSessions)?cleanSessions(store.savedSessions):[],siteNotes:store.siteNotes&&typeof store.siteNotes==='object'?store.siteNotes:{},
  readerPrefs:store.readerPrefs||null,adBlockAllowedSites:Array.isArray(store.adBlockAllowedSites)?store.adBlockAllowedSites:[],
  sitePermissions:store.sitePermissions&&typeof store.sitePermissions==='object'?store.sitePermissions:{},shortcuts:store.shortcuts||null,prefs,
  // Site dark mode travels as settings (which sites, and how dark), never as page content.
  ...(store.siteDark&&typeof store.siteDark==='object'?{siteDark:SITE_DARK.normalizePrefs(store.siteDark)}:{}),
  siteStyles:store.siteStyles&&typeof store.siteStyles==='object'?store.siteStyles:{},
  ...(store.canvas&&typeof store.canvas==='object'&&Array.isArray(store.canvas.boards)?{canvas:store.canvas}:{})};
}

function parse(text){
 if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>MAX_BYTES)return null;
 let data;try{data=JSON.parse(text)}catch{return null}
 return data&&data.format===FORMAT&&Number.isInteger(data.version)&&data.version>=1&&data.version<=VERSION?data:null;
}

// Works out what restoring would add. `v` holds main.js validators and normalizers.
function plan(store,data,v){
 const out={bookmarks:[],folders:[],sessions:[],notes:{},allowedSites:[],permissions:{},prefs:{},readerPrefs:null,shortcuts:null,uiPreferences:null,boards:[],siteDark:null,siteStyles:{}};
 const folderIds=new Set((store.bookmarkFolders||[]).map(f=>f.id)),incomingFolders=[];
 for(const f of Array.isArray(data.bookmarkFolders)?data.bookmarkFolders:[]){
  if(!f||typeof f.id!=='string'||!/^[\w.:-]{1,80}$/.test(f.id)||folderIds.has(f.id))continue;
  const name=v.cleanName(f.name,80);if(!name)continue;
  incomingFolders.push({id:f.id,name,parentId:typeof f.parentId==='string'?f.parentId:null});folderIds.add(f.id);
 }
 // A folder whose parent is unknown becomes a top-level folder.
 out.folders=incomingFolders.map(f=>({...f,parentId:f.parentId&&folderIds.has(f.parentId)&&f.parentId!==f.id?f.parentId:null}))
  .slice(0,Math.max(0,400-(store.bookmarkFolders||[]).length));
 const kept=new Set([...(store.bookmarkFolders||[]).map(f=>f.id),...out.folders.map(f=>f.id)]);
 const parents=new Map([...(store.bookmarkFolders||[]),...out.folders].map(f=>[f.id,f.parentId]));
 for(const folder of out.folders){
  const seen=new Set([folder.id]);let parent=folder.parentId;
  while(parent){
   if(!kept.has(parent)||seen.has(parent)){folder.parentId=null;parents.set(folder.id,null);break}
   seen.add(parent);parent=parents.get(parent);
  }
 }
 const urls=new Set((store.bookmarks||[]).map(b=>b.url));
 for(const b of Array.isArray(data.bookmarks)?data.bookmarks:[]){
  const rawUrl=typeof b?.url==='string'?b.url:'';const url=cleanURL(rawUrl).slice(0,2048);if(!v.webUrl(url)||urls.has(url))continue;
  urls.add(url);
  const rawTitle=typeof b?.title==='string'?b.title.replaceAll(rawUrl,()=>url):(b?.title||url);
  out.bookmarks.push({url,title:v.cleanName(rawTitle,120)||url.slice(0,120),folderId:typeof b.folderId==='string'&&kept.has(b.folderId)?b.folderId:null,
   ...(Number.isFinite(b.addedAt)?{addedAt:b.addedAt}:{})});
 }
 out.bookmarks=out.bookmarks.slice(0,Math.max(0,10000-(store.bookmarks||[]).length));
 const sessionIds=new Set(v.sessions(store.savedSessions).map(s=>s.id));
 out.sessions=v.sessions(cleanSessions(data.savedSessions)).filter(s=>!sessionIds.has(s.id));
 const notes=v.notes(store.siteNotes);
 for(const [key,note] of Object.entries(v.notes(data.siteNotes)))if(!notes[key])out.notes[key]=note;
 const sites=new Set(v.sites(store.adBlockAllowedSites));
 out.allowedSites=v.sites(data.adBlockAllowedSites).filter(s=>!sites.has(s));
 // Site styles: a host already in the profile keeps its own rule; the file only fills in the others.
 if(typeof v.styles==='function'){
  const mine=v.styles(store.siteStyles),incoming=v.styles(data.siteStyles);
  // Existing styles must occupy the bounded store first; only additions that fit count.
  const kept=v.styles({...mine,sites:{...mine.sites,...Object.fromEntries(Object.entries(incoming.sites).filter(([host])=>!Object.hasOwn(mine.sites,host)))}});
  for(const [host,rule] of Object.entries(kept.sites))if(!Object.hasOwn(mine.sites,host))out.siteStyles[host]=rule;
 }
 const perms=data.sitePermissions&&typeof data.sitePermissions==='object'&&!Array.isArray(data.sitePermissions)?data.sitePermissions:{};
 for(const [origin,entry] of Object.entries(perms).slice(0,2000)){
  let clean='';try{const u=new URL(origin);clean=(u.protocol==='https:'||u.protocol==='http:')&&u.origin===origin?origin:''}catch{}
  if(!clean||!entry||typeof entry!=='object')continue;
  for(const [perm,value] of Object.entries(entry)){
   if(!PERMISSIONS.includes(perm)||!['allow','block'].includes(value)||store.sitePermissions?.[origin]?.[perm])continue;
   // A backup file must not silently grant camera/microphone, location or clipboard reading: the site asks again.
   if(value==='allow'&&SENSITIVE.includes(perm))continue;
   (out.permissions[origin]=out.permissions[origin]||{})[perm]=value;
  }
 }
 for(const [key,check] of Object.entries(PREFS))if(Object.hasOwn(data.prefs||{},key)&&check(data.prefs[key])&&data.prefs[key]!==store[key])out.prefs[key]=data.prefs[key];
 if(data.siteDark&&typeof data.siteDark==='object'){
  const incoming=SITE_DARK.normalizePrefs(data.siteDark);
  if(!require('node:util').isDeepStrictEqual(SITE_DARK.normalizePrefs(store.siteDark),incoming))out.siteDark=incoming;
 }
 if(data.readerPrefs&&typeof data.readerPrefs==='object')out.readerPrefs=v.readerPrefs(data.readerPrefs);
 if(data.shortcuts&&typeof data.shortcuts==='object')out.shortcuts=v.shortcuts(data.shortcuts);
 // Boards: an empty board with the same id (the three preset boards of a new profile) takes the backup's;
 // the same board twice adds nothing; a different board on a used id comes in as a copy under a new id.
 if(typeof v.canvas==='function'&&data.canvas&&typeof data.canvas==='object'&&Array.isArray(data.canvas.boards)){
  const mine=v.canvas(store.canvas).boards,ids=new Set(mine.map(b=>b.id)),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const empty=b=>!Object.keys(b.cards).length&&!b.frames.length&&!(b.notes||[]).length&&!(b.links||[]).length&&!(b.arrows||[]).length&&!(b.texts||[]).length&&!(b.images||[]).length;
  // Past the shared picture budget the store drops whatever comes last, which can be the person's own pictures:
  // restored boards bring only what fits in the room left.
  let room=IMAGE_BUDGET-mine.reduce((n,b)=>n+(b.images||[]).reduce((m,x)=>m+x.src.length,0),0);
  const fit=b=>({...b,images:(b.images||[]).filter(x=>x.src.length<=room&&(room-=x.src.length,true))});
  for(const b of v.canvas(data.canvas).boards){
   const at=mine.find(x=>x.id===b.id);
   if(at&&(same(at,b)||empty(b)))continue;
   if(mine.some(x=>x.id!==b.id&&same({...x,id:''},{...b,id:''})))continue;
   if(at&&!at.name&&empty(at)){out.boards.push({replace:true,board:fit(b)});continue}
   if(ids.size>=20)continue; // canvas-store.js MAX_BOARDS
   let id=b.id;for(let n=2;ids.has(id);n++)id=b.id.slice(0,34)+'-r'+n;
   ids.add(id);out.boards.push({replace:false,board:{...fit(b),id}});
  }
 }
 return out;
}
function summary(p){
 return{bookmarks:p.bookmarks.length,folders:p.folders.length,sessions:p.sessions.length,notes:Object.keys(p.notes).length,
  allowedSites:p.allowedSites.length,permissions:Object.values(p.permissions).reduce((n,x)=>n+Object.keys(x).length,0),prefs:Object.keys(p.prefs).length,
  boards:(p.boards||[]).length,siteStyles:Object.keys(p.siteStyles||{}).length,siteDark:p.siteDark?1:0};
}
// Returns the new store values to assign.
function apply(store,p,v){
 const perms=JSON.parse(JSON.stringify(store.sitePermissions&&typeof store.sitePermissions==='object'?store.sitePermissions:{}));
 for(const [origin,entry] of Object.entries(p.permissions))perms[origin]={...(perms[origin]||{}),...entry};
 return{
  bookmarkFolders:[...(store.bookmarkFolders||[]),...p.folders],bookmarks:[...(store.bookmarks||[]),...p.bookmarks],
  savedSessions:v.sessions([...v.sessions(store.savedSessions),...p.sessions]),siteNotes:{...v.notes(store.siteNotes),...p.notes},
  adBlockAllowedSites:v.sites([...v.sites(store.adBlockAllowedSites),...p.allowedSites]),sitePermissions:perms,...(typeof v.styles==='function'?{siteStyles:(()=>{const mine=v.styles(store.siteStyles);return v.styles({...mine,sites:{...mine.sites,...p.siteStyles}})})()}:{}),...p.prefs,
  ...(p.siteDark?{siteDark:p.siteDark}:{}),
  ...(p.readerPrefs?{readerPrefs:p.readerPrefs}:{}),...(p.shortcuts?{shortcuts:p.shortcuts}:{}),
  ...(p.uiPreferences?{uiPreferences:{...(store.uiPreferences||{}),...p.uiPreferences}}:{}),
  ...((p.boards||[]).length&&typeof v.canvas==='function'?{canvas:(()=>{const c=v.canvas(store.canvas),boards=[...c.boards];
   for(const {replace,board} of p.boards){const i=boards.findIndex(b=>b.id===board.id);if(replace&&i>=0)boards[i]=board;else boards.push(board)}
   return v.canvas({active:c.active,boards})})()}:{})
 };
}

module.exports={build,parse,plan,summary,apply,FORMAT,VERSION,MAX_BYTES};
