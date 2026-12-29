'use strict';
const {liveStore}=require('./live-store.js');
const {fileErrorCode}=require('./error-log.js');
// Bookmark and bookmark-folder IPC, moved out of main.js unchanged. The handlers keep their code; what changed is where
// they live and that the things they need from the rest of the app are passed in instead of read from main's scope.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {MAX_IMPORT_BYTES,importChromeHTML,applyBulk,reorderSiblings,folderTree,reorderBookmarks}=require('./bookmark-ops.js');

async function readBookmarkFile(file){
 const flags=process.platform==='win32'?'r':fs.constants.O_RDONLY|(fs.constants.O_NONBLOCK||0);
 const handle=await fs.promises.open(file,flags);
 try{
  const info=await handle.stat(),size=info.size;
  if(size>MAX_IMPORT_BYTES||!info.isFile())throw Error('Invalid bookmark import file');
  const input=Buffer.alloc(size+1);
  let offset=0;
  while(offset<input.length){
   const {bytesRead}=await handle.read(input,offset,input.length-offset,offset);
   if(!bytesRead)break;
   offset+=bytesRead;
  }
  if(offset!==size)throw Error('Bookmark file changed while reading');
  return input.toString('utf8',0,offset);
 }finally{await handle.close()}
}

function sanitizeBookmarkName(value,max=70){
  return String(value||'').trim().slice(0,max);
}

// handle(name,fn)   registers a shell channel (main's wrapper, which rejects any sender that is not a KINAN window)
// getStore()        the current profile data; main replaces the object on restore, so it is read on every use
// persist(), notifyAll()   save the profile and tell every window
function registerBookmarkIpc({handle,getStore,persist,notifyAll,safeWebURL,clipboard,dialog,nativeText,app}){
 // The handlers below were written against a variable named store. This view follows main's current object.
 const store=liveStore(getStore);
 const bookmarkUndo=[];let undoStore;
 function currentUndo(){
  const current=getStore();
  if(current!==undoStore){bookmarkUndo.length=0;undoStore=current}
  return bookmarkUndo;
 }
 function snapshotBookmarks(){
  currentUndo();
  bookmarkUndo.unshift({bookmarks:store.bookmarks.map(x=>({...x})),folders:store.bookmarkFolders.map(x=>({...x}))});
  bookmarkUndo.length=Math.min(bookmarkUndo.length,20);
 }
 function broadcastSavedBookmarks(){
   persist();notifyAll();
 }
 function readSafeBookmarkImport(payload){
   if(!payload||typeof payload!=='object'||payload.format!=='kinan-bookmarks'||
      payload.version!==1||!Array.isArray(payload.bookmarks))throw Error('Invalid KINAN backup');
   if(payload.bookmarks.length>10000||!Array.isArray(payload.folders)||payload.folders.length>400)
     throw Error('Too many bookmarks');
   const folders=[],seen=new Set();
   for(const item of payload.folders){
     const name=sanitizeBookmarkName(item?.name,50);
     const id=sanitizeBookmarkName(item?.id,60);
     if(!id||!name||seen.has(id))continue;
     seen.add(id);folders.push({id,name,parentId:sanitizeBookmarkName(item?.parentId,60)||null});
   }
   const entries=[],urls=new Set();
   for(const item of payload.bookmarks){
     const url=String(item?.url||'').slice(0,2048);
     if(!safeWebURL(url)||urls.has(url))continue;
     const title=sanitizeBookmarkName(item.title||url);
     const folderId=folders.some(folder=>folder.id===item.folderId)?item.folderId:null;
     urls.add(url);entries.push({url,title,folderId});
   }
   // Keep only existing parents and reject cycles in imported hierarchy.
   for(const item of folders){
     if(item.parentId===item.id||!folders.some(f=>f.id===item.parentId))item.parentId=null;
     const visited=new Set([item.id]);let p=item.parentId;
     while(p){
       if(visited.has(p)){item.parentId=null;break}
       visited.add(p);p=folders.find(f=>f.id===p)?.parentId||null;
     }
   }
   return {folders,bookmarks:entries};
 }
 handle('bookmark-save',(p,data)=>{
   if(p.private){
    const active=p.tabs?.find(t=>t.id===p.activeId);
    if(data?.explicitPrivateSave!==true||!active||data.url!==(active.reader?.url||active.url))return false;
   }
   const url=String(data?.url||'').slice(0,2048);
   if(!safeWebURL(url))return false;
   const name=sanitizeBookmarkName(data.title||url,120);
   const folderId=data.folderId||null;
   if(folderId!==null&&!store.bookmarkFolders.some(f=>f.id===folderId))return false;
   const existing=store.bookmarks.find(b=>b.url===url);
   if(existing&&existing.title===name&&(existing.folderId||null)===folderId)return true;
   snapshotBookmarks();
   if(existing){existing.title=name;existing.folderId=folderId}
   else store.bookmarks.push({url,title:name,folderId,addedAt:Date.now()});
   broadcastSavedBookmarks();
   return true;
 });
 handle('bookmark-copy-links',async(p,urls)=>{
   if(!Array.isArray(urls)||urls.length>500)return false;
   const saved=new Set(store.bookmarks.map(b=>b.url));
   const chosen=urls.filter(u=>typeof u==='string'&&saved.has(u)).slice(0,500);
   if(!chosen.length)return false;
   try{await clipboard.writeText(chosen.join('\n'));return true}
   catch(error){console.warn('Clipboard write failed:',fileErrorCode(error));return false}
 });
 handle('bookmark-bulk',(p,action,urls,folderId=null)=>{
   if(folderId!==null&&!store.bookmarkFolders.some(f=>f.id===folderId))return{ok:false,changed:0};
   try{
     const outcome=applyBulk(store.bookmarks,action,urls,folderId);
     if(!outcome.changed)return{ok:true,changed:0};
     snapshotBookmarks();store.bookmarks=outcome.bookmarks;
     broadcastSavedBookmarks();return{ok:true,changed:outcome.changed};
   }catch{return{ok:false,changed:0}}
 });
 handle('bookmark-undo',p=>{
   if(!currentUndo().length)return false;
   const previous=bookmarkUndo.shift();
   store.bookmarks=previous.bookmarks;
   store.bookmarkFolders=previous.folders;
   broadcastSavedBookmarks();return true;
 });
 handle('bookmark-update',(p,oldURL,data)=>{
   const item=store.bookmarks.find(b=>b.url===oldURL),url=String(data?.url||'').slice(0,2048),title=sanitizeBookmarkName(data?.title,120);
   if(!item||!title||!safeWebURL(url)||store.bookmarks.some(b=>b!==item&&b.url===url))return false;
   snapshotBookmarks();item.url=url;item.title=title;broadcastSavedBookmarks();return true;
 });
 handle('bookmark-reorder-selected',(p,urls,targetURL,after=false)=>{
   const result=reorderBookmarks(store.bookmarks,urls,targetURL,after);if(!result)return false;
   snapshotBookmarks();store.bookmarks=result;broadcastSavedBookmarks();return true;
 });
 handle('bookmark-folder-reorder',(p,id,targetId,after=false)=>{
   const result=reorderSiblings(store.bookmarkFolders,id,targetId,after);
   if(!result)return false;
   snapshotBookmarks();store.bookmarkFolders=result;broadcastSavedBookmarks();return true;
 });
 handle('bookmark-folder-delete-tree',(p,id)=>{
   const ids=folderTree(store.bookmarkFolders,id);if(!ids.size)return false;
   snapshotBookmarks();
   store.bookmarkFolders=store.bookmarkFolders.filter(f=>!ids.has(f.id));
   store.bookmarks=store.bookmarks.filter(b=>!ids.has(b.folderId));
   broadcastSavedBookmarks();return true;
 });
 handle('bookmark-folder-create',(p,name,parentId=null)=>{
   if(store.bookmarkFolders.length>=100)return false;
   const clean=sanitizeBookmarkName(name,50);
   if(!clean)return false;
   if(parentId!==null&&!store.bookmarkFolders.some(f=>f.id===parentId))return false;
   const entry={id:'f'+Date.now().toString(36)+Math.random().toString(36).slice(2,7),name:clean,parentId};
   snapshotBookmarks();store.bookmarkFolders.push(entry);broadcastSavedBookmarks();return entry;
 });
 handle('bookmark-folder-rename',(p,id,name)=>{
   const folder=store.bookmarkFolders.find(f=>f.id===id);
   const clean=sanitizeBookmarkName(name,50);
   if(!folder||!clean)return false;
   snapshotBookmarks();folder.name=clean;broadcastSavedBookmarks();return true;
 });
 handle('bookmark-folder-delete',(p,id)=>{
   const index=store.bookmarkFolders.findIndex(folder=>folder.id===id);
   if(index<0)return false;
   snapshotBookmarks();
   store.bookmarkFolders.splice(index,1);
   for(const entry of store.bookmarkFolders)if(entry.parentId===id)entry.parentId=null;
   for(const entry of store.bookmarks)if(entry.folderId===id)entry.folderId=null;
   broadcastSavedBookmarks();return true;
 });
 handle('bookmark-move',(p,url,folderId)=>{
   const bookmark=store.bookmarks.find(b=>b.url===url);
   if(!bookmark||!(folderId===null||folderId===''||store.bookmarkFolders.some(f=>f.id===folderId)))
     return false;
   snapshotBookmarks();bookmark.folderId=folderId||null;
   broadcastSavedBookmarks();return true;
 });
 handle('bookmark-remove',(p,url)=>{
   const before=store.bookmarks.length;
   if(!store.bookmarks.some(b=>b.url===url))return false;
   snapshotBookmarks();store.bookmarks=store.bookmarks.filter(b=>b.url!==url);
   if(before===store.bookmarks.length)return false;
   broadcastSavedBookmarks();return true;
 });
 handle('bookmark-export',async p=>{
   const chosen=await dialog.showSaveDialog(p.win,{
     title:nativeText('bookmarkExport'),
     defaultPath:path.join(app.getPath('downloads'),'KINAN-Bookmarks.json'),
     filters:[{name:'JSON',extensions:['json']}]
   });
   if(chosen.canceled||!chosen.filePath)return{status:'cancelled'};
   try{
     const data={format:'kinan-bookmarks',version:1,folders:store.bookmarkFolders,
       bookmarks:store.bookmarks};
     fs.writeFileSync(chosen.filePath,JSON.stringify(data,null,2),'utf8');
     return{status:'saved',count:data.bookmarks.length};
   }catch{return{status:'failed'}}
 });
 handle('bookmark-import',async p=>{
   const chosen=await dialog.showOpenDialog(p.win,{
     title:nativeText('bookmarkImport'),
     properties:['openFile'],filters:[{name:'Bookmarks',extensions:['json','html','htm']}]
   });
   if(chosen.canceled||!chosen.filePaths[0])return{status:'cancelled'};
   try{
     const file=chosen.filePaths[0],input=await readBookmarkFile(file);
     const incoming=/\.html?$/i.test(file)?
       readSafeBookmarkImport(importChromeHTML(input)):
       readSafeBookmarkImport(JSON.parse(input));
     const current=new Set(store.bookmarks.map(b=>b.url));
     const folders=new Map(store.bookmarkFolders.map(f=>[f.id,f]));
     const additions=[],idMap=new Map(),created=new Map();
     for(const folder of incoming.folders){
       const duplicate=folders.get(folder.id);
       if(duplicate?.name===folder.name){idMap.set(folder.id,duplicate.id);continue}
       if(folders.size>=100)continue;
       let nextId=folder.id;
       while(folders.has(nextId))nextId='f'+crypto.randomUUID();
       const entry={id:nextId,name:folder.name,parentId:null};
       additions.push(entry);
       created.set(folder.id,entry);
       folders.set(nextId,entry);
       idMap.set(folder.id,nextId);
     }
     for(const original of incoming.folders){
       const entry=created.get(original.id);
       // An import can attach new folders to existing ones, never reparent them.
       if(entry)entry.parentId=idMap.get(original.parentId)||null;
     }
     const links=[];
     for(const entry of incoming.bookmarks){
       if(current.has(entry.url))continue;
       links.push({...entry,folderId:idMap.get(entry.folderId)||null});
       current.add(entry.url);
     }
     if(additions.length||links.length){
       snapshotBookmarks();store.bookmarkFolders.push(...additions);store.bookmarks.push(...links);
       broadcastSavedBookmarks();
     }
     return{status:'saved',count:links.length};
   }catch(e){console.warn('Invalid bookmarks import:',e instanceof SyntaxError?'INVALID_JSON':fileErrorCode(e));return{status:'failed'}}
 });
}
module.exports={registerBookmarkIpc,sanitizeBookmarkName};
