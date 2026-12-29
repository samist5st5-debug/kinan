'use strict';
const {liveStore}=require('./live-store.js');
// Named sessions and site notes IPC, moved out of main.js with the handler code unchanged. Sessions: save this window or a
// tab group under a name and open it later in a new window. Notes: one note per site and/or page, from the address bar.
// Everything is for normal windows only; a private window never reads or writes either.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const SAVED_SESSIONS=require('./saved-sessions.js'),NOTES=require('./site-notes.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore()        current profile data (main replaces the object on restore, so it is read on every use)
// persist(), notifyAll()   save the profile and tell every window
// openWindow(HOME,restore)   opens a new window with a saved session
// Returns sessionUrlAllowed, which backup restore uses to validate saved sessions.
function registerSessionsNotesIpc({handle,getStore,persist,mutate,notifyAll,safeWebURL,openWindow,HOME,BOOKMARKS,SETTINGS,dialog,nativeText,app}){
 const store=liveStore(getStore);
 mutate??=require('./profile-mutation.js').createProfileMutation({getStore,persist});
 // Named sessions (see saved-sessions.js): save this window or one tab group under a name,
 // open it later in a new window. Nothing is saved from private windows.
 const sessionUrlAllowed=url=>url===HOME||url===BOOKMARKS||url===SETTINGS||safeWebURL(url);
 const savedSessions=()=>SAVED_SESSIONS.normalizeSessions(store.savedSessions,sessionUrlAllowed);
 async function storeSessions(makeList){
  return !!await mutate(()=>{const list=makeList();return list?{savedSessions:list}:null});
 }
 handle('sessions-list',p=>savedSessions().map(SAVED_SESSIONS.summary));
 handle('session-save',async(p,name,groupId)=>{
   if(groupId!=null&&(typeof groupId!=='string'||!p.groups.some(g=>g.id===groupId)))return false;
   const window=SAVED_SESSIONS.snapshot(p,{groupId:groupId||null,allowedUrl:sessionUrlAllowed});
   const id='s'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
   return await storeSessions(()=>SAVED_SESSIONS.add(savedSessions(),{id,name,window,kind:groupId?'group':'window'}))?id:false;
 });
 handle('session-update',async(p,id)=>{
   if(typeof id!=='string')return false;
   return await storeSessions(()=>SAVED_SESSIONS.replace(savedSessions(),id,SAVED_SESSIONS.snapshot(p,{allowedUrl:sessionUrlAllowed})));
 });
 handle('session-rename',async(p,id,name)=>!p.private&&typeof id==='string'&&await storeSessions(()=>SAVED_SESSIONS.rename(savedSessions(),id,name)));
 handle('session-delete',async(p,id)=>!p.private&&typeof id==='string'&&await storeSessions(()=>SAVED_SESSIONS.remove(savedSessions(),id)));
 handle('session-open',(p,id)=>{
   if(typeof id!=='string')return false;
   const session=savedSessions().find(s=>s.id===id);if(!session)return false;
   openWindow(HOME,{...session.window,namedSession:true});return true;
 });
 // Site notes (see site-notes.js): one note per site and/or per page, from the address bar.
 // Normal windows only; the reader page counts as its article's address.
 const noteTarget=p=>{const t=p.tabs.find(x=>x.id===p.activeId);return t?{tab:t,url:t.reader?.url||t.url}:null};
 // Windows are told only when a note appears or disappears (the address-bar dot); typing just saves.
 async function saveNotes(makeNotes,key){
   let changed=false;
   const saved=await mutate(target=>{
    const next=makeNotes(target.siteNotes);if(!next)return null;
    changed=!key||!!target.siteNotes?.[key]!==!!next[key];
    return {siteNotes:next};
   });
   if(!saved)return false;
   if(changed)notifyAll();
   return true;
 }
 handle('note-get',p=>{
   const target=noteTarget(p);if(p.private||!target||!safeWebURL(target.url))return{available:false};
   const destination=crypto.randomUUID();
   if(!p.noteTargets)p.noteTargets=new Map();
   p.noteTargets.set(destination,{url:target.url,tab:{title:target.tab.title}});
   while(p.noteTargets.size>64)p.noteTargets.delete(p.noteTargets.keys().next().value);
   return{available:true,destination,...NOTES.notesFor(NOTES.normalizeNotes(store.siteNotes),target.url)};
 });
 handle('note-set',async(p,scope,text,destination)=>{
   const target=typeof destination==='string'?p.noteTargets?.get(destination):null;if(p.private||!target||!safeWebURL(target.url)||!['site','page'].includes(scope)||typeof text!=='string')return false;
   return await saveNotes(notes=>NOTES.setNote(notes,target.url,scope,text,{title:target.tab.title}),NOTES.keyFor(target.url,scope));
 });
 handle('notes-list',(p,query)=>NOTES.listNotes(store.siteNotes,typeof query==='string'?query.slice(0,200):''));
 handle('note-delete',async(p,key)=>!p.private&&typeof key==='string'&&await saveNotes(notes=>NOTES.removeNote(notes,key)));
 handle('notes-export',async p=>{
   const list=NOTES.listNotes(store.siteNotes);if(!list.length)return{status:'empty'};
   const chosen=await dialog.showSaveDialog(p.win,{title:nativeText('notesExport'),
     defaultPath:path.join(app.getPath('downloads'),'KINAN-Notes.md'),filters:[{name:'Markdown',extensions:['md']}]});
   if(chosen.canceled||!chosen.filePath)return{status:'cancelled'};
   try{await fs.promises.writeFile(chosen.filePath,NOTES.toMarkdown(list,{heading:nativeText('notesAllTitle'),siteLabel:nativeText('noteScopeSite'),pageLabel:nativeText('noteScopePage')}),'utf8');return{status:'saved'}}
   catch{return{status:'failed'}}
 });
 return{sessionUrlAllowed};
}
module.exports={registerSessionsNotesIpc};
