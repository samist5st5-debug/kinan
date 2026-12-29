'use strict';
/* Bookmark import from the other browsers on this computer: the Chromium family (Chrome, Edge, Brave, Vivaldi, Opera,
 * Opera GX, Chromium) read from each profile's `Bookmarks` JSON (profile names from `Local State`), and Firefox read from
 * a copy of each profile's places.sqlite through node:sqlite (Firefox may hold the file open, so the database and its
 * -wal are copied first and the originals are never opened). Only bookmarks: no passwords, history or cookies.
 * Nothing leaves the computer. Paths follow %LOCALAPPDATA% / %APPDATA%, so tests point them at a temporary folder. */
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');

const MAX_LINKS=10000,MAX_FOLDERS=400;
// [id, root under LOCALAPPDATA or APPDATA, single profile (Opera keeps its profile in the root itself), executables]
const CHROMIUM=[
 ['chrome','local',['Google','Chrome','User Data'],false,[['programs','Google','Chrome','Application','chrome.exe'],['programsX86','Google','Chrome','Application','chrome.exe'],['local','Google','Chrome','Application','chrome.exe']]],
 ['edge','local',['Microsoft','Edge','User Data'],false,[['programsX86','Microsoft','Edge','Application','msedge.exe'],['programs','Microsoft','Edge','Application','msedge.exe']]],
 ['brave','local',['BraveSoftware','Brave-Browser','User Data'],false,[['programs','BraveSoftware','Brave-Browser','Application','brave.exe'],['local','BraveSoftware','Brave-Browser','Application','brave.exe']]],
 ['vivaldi','local',['Vivaldi','User Data'],false,[['local','Vivaldi','Application','vivaldi.exe'],['programs','Vivaldi','Application','vivaldi.exe']]],
 ['opera','roaming',['Opera Software','Opera Stable'],true,[['local','Programs','Opera','opera.exe'],['local','Programs','Opera','launcher.exe']]],
 ['operaGx','roaming',['Opera Software','Opera GX Stable'],true,[['local','Programs','Opera GX','opera.exe'],['local','Programs','Opera GX','launcher.exe']]],
 ['chromium','local',['Chromium','User Data'],false,[['local','Chromium','Application','chrome.exe']]]
];
const FIREFOX_EXE=[['programs','Mozilla Firefox','firefox.exe'],['programsX86','Mozilla Firefox','firefox.exe']];

function bases(env=process.env){
 const home=os.homedir();
 return {local:env.LOCALAPPDATA||path.join(home,'AppData','Local'),roaming:env.APPDATA||path.join(home,'AppData','Roaming'),
  programs:env.ProgramFiles||env.PROGRAMFILES||'C:\\Program Files',programsX86:env['ProgramFiles(x86)']||'C:\\Program Files (x86)'};
}
const readJSON=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return null}};
const safeURL=value=>{
 const url=String(value||'').slice(0,2048);
 try{const parsed=new URL(url);return ['http:','https:'].includes(parsed.protocol)?{url:parsed.href,host:parsed.hostname}:null}catch{return null}
};
function firstExisting(b,list){for(const [base,...parts] of list){const file=path.join(b[base],...parts);if(fs.existsSync(file))return file}return null}

// The Chromium tree, split into the bookmark bar and everything else (other + mobile), as {folders, bookmarks}
// with folder ids local to this read. A URL seen twice inside one source is kept once.
function readChromiumBookmarks(file){
 const data=readJSON(file);if(!data?.roots)throw Error('Unreadable Bookmarks file');
 const out={bar:{folders:[],bookmarks:[]},other:{folders:[],bookmarks:[]}},seen=new Set();let seq=0;
 const walk=(node,parentId,into)=>{
  if(!node||typeof node!=='object')return;
  if(node.type==='url'){
   const safe=safeURL(node.url);if(!safe||seen.has(safe.url))return;seen.add(safe.url);
   into.bookmarks.push({url:safe.url,title:String(node.name||safe.host).trim().slice(0,120)||safe.host,folderId:parentId});return;
  }
  if(node.type==='folder'){
   const id='f'+(++seq);into.folders.push({id,name:String(node.name||'').trim().slice(0,80),parentId});
   for(const child of Array.isArray(node.children)?node.children:[])walk(child,id,into);
  }
 };
 for(const child of data.roots.bookmark_bar?.children||[])walk(child,null,out.bar);
 for(const root of [data.roots.other,data.roots.synced])for(const child of root?.children||[])walk(child,null,out.other);
 return out;
}

// Firefox: places.sqlite copied with its -wal (unsaved changes of a running Firefox), read, and the copy removed.
function readFirefoxBookmarks(file){
 const {DatabaseSync}=require('node:sqlite');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-ff-'));const copy=path.join(dir,'places.sqlite');
 try{
  fs.copyFileSync(file,copy);
  for(const extra of ['-wal'])if(fs.existsSync(file+extra))fs.copyFileSync(file+extra,copy+extra);
  const db=new DatabaseSync(copy);
  let rows;
  try{rows=db.prepare('SELECT b.id,b.type,b.parent,b.position,b.title,b.guid,p.url FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id=b.fk ORDER BY b.parent,b.position').all()}
  finally{db.close()}
  const byParent=new Map();for(const row of rows){if(!byParent.has(row.parent))byParent.set(row.parent,[]);byParent.get(row.parent).push(row)}
  const rootId=guid=>rows.find(r=>r.guid===guid)?.id;
  const out={bar:{folders:[],bookmarks:[]},other:{folders:[],bookmarks:[]}},seen=new Set();
  const walk=(parent,parentId,into,depth)=>{
   if(depth>20)return;
   for(const row of byParent.get(parent)||[]){
    if(row.type===1){
     const safe=safeURL(row.url);if(!safe||seen.has(safe.url))continue;seen.add(safe.url);
     into.bookmarks.push({url:safe.url,title:String(row.title||safe.host).trim().slice(0,120)||safe.host,folderId:parentId});
    }else if(row.type===2){
     const id='ff'+row.id;into.folders.push({id,name:String(row.title||'').trim().slice(0,80),parentId});walk(row.id,id,into,depth+1);
    }
   }
  };
  const bar=rootId('toolbar_____');if(bar!=null)walk(bar,null,out.bar,0);
  for(const guid of ['menu________','unfiled_____','mobile______']){const id=rootId(guid);if(id!=null)walk(id,null,out.other,0)}
  return out;
 }finally{try{fs.rmSync(dir,{recursive:true,force:true})}catch{}}
}
const countOf=tree=>tree.bar.bookmarks.length+tree.other.bookmarks.length;

// Every source found, with its bookmark count; a profile with none is left out.
function discoverSources(env=process.env){
 const b=bases(env),sources=[];
 for(const [browser,base,parts,single,exes] of CHROMIUM){
  const root=path.join(b[base],...parts);if(!fs.existsSync(root))continue;
  const exe=firstExisting(b,exes);
  const dirs=single?[{dir:'',name:''}]:(()=>{
   const cache=readJSON(path.join(root,'Local State'))?.profile?.info_cache||{};
   let names=Object.keys(cache);
   if(!names.length)try{names=fs.readdirSync(root).filter(n=>n==='Default'||/^Profile \d+$/.test(n))}catch{}
   return names.slice(0,20).map(dir=>({dir,name:String(cache[dir]?.name||'').slice(0,60)}));
  })();
  for(const {dir,name} of dirs){
   const file=path.join(root,dir,'Bookmarks');if(!fs.existsSync(file))continue;
   try{const count=countOf(readChromiumBookmarks(file));if(count)sources.push({id:browser+':'+(dir||'-'),browser,profile:name,count,file,exe})}catch{}
  }
 }
 const ffRoot=path.join(b.roaming,'Mozilla','Firefox'),ini=path.join(ffRoot,'profiles.ini');
 if(fs.existsSync(ini)){
  const exe=firstExisting(b,FIREFOX_EXE);
  let section=null;const profiles=[];
  for(const line of fs.readFileSync(ini,'utf8').split(/\r?\n/)){
   const head=line.match(/^\[(.+)\]$/);if(head){section=/^Profile\d+$/.test(head[1])?{}:null;if(section)profiles.push(section);continue}
   const kv=line.match(/^([^=]+)=(.*)$/);if(section&&kv)section[kv[1].trim()]=kv[2].trim();
  }
  for(const p of profiles.slice(0,20)){
   if(!p.Path)continue;
   const dir=p.IsRelative==='0'?p.Path:path.join(ffRoot,...p.Path.split(/[\\/]/));
   const file=path.join(dir,'places.sqlite');if(!fs.existsSync(file))continue;
   try{const count=countOf(readFirefoxBookmarks(file));if(count)sources.push({id:'firefox:'+p.Path,browser:'firefox',profile:String(p.Name||'').slice(0,60),count,file,exe})}catch{}
  }
 }
 // A profile is named only when its browser has more than one.
 for(const s of sources)if(sources.filter(x=>x.browser===s.browser).length<2)s.profile='';
 return sources;
}
function readSource(source){return source.browser==='firefox'?readFirefoxBookmarks(source.file):readChromiumBookmarks(source.file)}

// Merges the chosen sources into the store. Each source gets one folder named by the renderer ("Imported from Edge");
// when KINAN had no bookmarks yet, the first source's bookmark bar goes straight onto KINAN's bar, as other browsers do.
// URLs already in KINAN (or brought by an earlier source in this run) are skipped.
function mergeSources(store,picks,{now=Date.now()}={}){
 const existing=new Set(store.bookmarks.map(x=>x.url));
 let barFree=!store.bookmarks.length&&!store.bookmarkFolders.length;
 const stamp='imp-'+now.toString(36);let seq=0,added=0,skipped=0,folders=0;const done=[];
 const room=()=>store.bookmarks.length<MAX_LINKS;
 const place=(tree,parentId)=>{
  const ids=new Map();
  for(const f of tree.folders){
   if(store.bookmarkFolders.length>=MAX_FOLDERS)break;
   const id=stamp+'-'+(++seq);ids.set(f.id,id);
   store.bookmarkFolders.push({id,name:f.name||'…',parentId:f.parentId?ids.get(f.parentId)||parentId:parentId});folders++;
  }
  for(const b of tree.bookmarks){
   if(existing.has(b.url)){skipped++;continue}
   if(!room())break;
   existing.add(b.url);store.bookmarks.push({url:b.url,title:b.title,folderId:b.folderId?ids.get(b.folderId)||parentId:parentId});added++;
  }
 };
 for(const pick of picks){
  const {source,folderName}=pick;let tree=pick.tree;
  const before=added;
  if(barFree&&tree.bar.bookmarks.length+tree.bar.folders.length){place(tree.bar,null);barFree=false;tree={bar:{folders:[],bookmarks:[]},other:tree.other}}
  if(tree.bar.bookmarks.length+tree.bar.folders.length+tree.other.bookmarks.length+tree.other.folders.length&&store.bookmarkFolders.length<MAX_FOLDERS){
   const id=stamp+'-'+(++seq);store.bookmarkFolders.push({id,name:String(folderName||'').slice(0,80)||'…',parentId:null});folders++;
   place(tree.bar,id);place(tree.other,id);
   // An import folder left empty (everything was already in KINAN) is removed again.
   if(!store.bookmarks.some(b=>b.folderId===id)&&!store.bookmarkFolders.some(f=>f.parentId===id)){store.bookmarkFolders=store.bookmarkFolders.filter(f=>f.id!==id);folders--}
  }
  done.push({id:source.id,added:added-before});
 }
 // Folders that ended up holding nothing at all (every link inside was a duplicate) are dropped, innermost first.
 for(let pass=0;pass<25;pass++){
  const empty=store.bookmarkFolders.filter(f=>f.id.startsWith(stamp)&&!store.bookmarks.some(b=>b.folderId===f.id)&&!store.bookmarkFolders.some(c=>c.parentId===f.id));
  if(!empty.length)break;const gone=new Set(empty.map(f=>f.id));store.bookmarkFolders=store.bookmarkFolders.filter(f=>!gone.has(f.id));folders-=gone.size;
 }
 return {added,skipped,folders,sources:done};
}
module.exports={discoverSources,readSource,mergeSources};
