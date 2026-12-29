'use strict';
const {liveStore}=require('./live-store.js');
// Chrome import IPC (settings > import), moved out of main.js with the handler code unchanged: the bookmark import from the first Chrome profile found. Normal windows only.
const CHROME_IMPORT=require('./chrome-import.js');
const BROWSER_IMPORT=require('./browser-import.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
// getFileIcon(file,options) is Electron's app.getFileIcon, passed in (channel modules never require electron).
function registerChromeImportIpc({handle,getStore,notify,persist,profiles,getFileIcon}){
 const store=liveStore(getStore);
 const mutate=require('./profile-mutation.js').createProfileMutation({getStore,persist});
handle('chrome-import-bookmarks',async(p,profileId)=>{
  const profilesFound=CHROME_IMPORT.discoverChromeProfiles();
  const profile=profilesFound.find(x=>x.id===profileId)||profilesFound[0];
  if(!profile?.exists.bookmarks)return{status:'unavailable'};
  try{
    const imported=CHROME_IMPORT.parseChromeBookmarksFile(profile.bookmarks);
    let added=0,folderCount=0;
    const result=await mutate(target=>{
      const existing=new Set(target.bookmarks.map(x=>x.url)),usedIds=new Set(target.bookmarkFolders.map(x=>x.id));
      const folderMap=new Map(),stamp='chrome-'+Date.now().toString(36);
      let index=0;
      const folders=imported.folders.slice(0,Math.max(0,400-target.bookmarkFolders.length)).map(folder=>{
        let id;do{id=stamp+'-'+(index++)}while(usedIds.has(id));
        usedIds.add(id);folderMap.set(folder.id,id);return{id,name:folder.name,parentId:folder.parentId};
      }).map(folder=>({...folder,parentId:folder.parentId?folderMap.get(folder.parentId)||null:null}));
      const bookmarks=[],room=Math.max(0,10000-target.bookmarks.length);
      for(const item of imported.bookmarks){
        if(bookmarks.length>=room)break;
        if(existing.has(item.url))continue;
        existing.add(item.url);
        bookmarks.push({...item,folderId:item.folderId?folderMap.get(item.folderId)||null:null});
      }
      added=bookmarks.length;folderCount=folders.length;
      return {bookmarkFolders:[...target.bookmarkFolders,...folders],bookmarks:[...target.bookmarks,...bookmarks]};
    });
    if(!result)return{status:'failed'};
    if(result.changedKeys.length)for(const view of profiles.values())notify(view);
    return{status:'imported',added,folders:folderCount,skipped:imported.bookmarks.length-added,profile:profile.name};
  }catch(error){return{status:'failed',error:error.message}}
});
// Import from every browser found on this computer (browser-import.js). Sources are found again on every list, the
// renderer gets ids, names, counts and the browser's own icon (from its executable) but never a path, and the run
// takes only ids from the last list. folderNames carries the localized "Imported from …" folder name per source.
let lastSources=[];
const iconCache=new Map();
async function browserIcon(exe){
  if(!exe)return'';
  if(iconCache.has(exe))return iconCache.get(exe);
  let url='';
  try{if(getFileIcon)url=(await getFileIcon(exe,{size:'normal'})).toDataURL()}catch{}
  iconCache.set(exe,url);return url;
}
handle('browser-import-sources',async()=>{
  try{lastSources=BROWSER_IMPORT.discoverSources()}catch{lastSources=[]}
  return Promise.all(lastSources.map(async s=>({id:s.id,browser:s.browser,profile:s.profile,count:s.count,icon:await browserIcon(s.exe)})));
});
handle('browser-import-run',async(p,ids,folderNames)=>{
  const wanted=Array.isArray(ids)?ids.map(String).slice(0,40):[];
  const chosen=lastSources.filter(s=>wanted.includes(s.id));
  if(!chosen.length)return{status:'unavailable'};
  const picks=[],failed=[];
  for(const source of chosen){
    try{picks.push({source,tree:BROWSER_IMPORT.readSource(source),folderName:String(folderNames?.[source.id]||'').slice(0,80)})}
    catch{failed.push(source.id)}
  }
  if(!picks.length)return{status:'failed',failed};
  const result=BROWSER_IMPORT.mergeSources(store,picks);
  persist();for(const view of profiles.values())notify(view);
  return{status:'imported',...result,failed};
});
}
module.exports={registerChromeImportIpc};
