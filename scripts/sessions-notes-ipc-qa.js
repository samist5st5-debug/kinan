'use strict';
// Behaviour of the sessions and notes IPC module on its own (moved out of main.js): named sessions are saved from the
// real window state, listed, renamed, deleted and opened in a new window; notes keep a draft target, announce only when a
// note appears or disappears, roll back when saving fails, and private windows can do none of it.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {registerSessionsNotesIpc}=require('../electron/sessions-notes-ipc.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-sessions-notes-'));
(async()=>{try{
 const channels={},opened=[];let store={savedSessions:[],siteNotes:{}},notifies=0,diskOK=true,saveAnswer={canceled:false,filePath:path.join(dir,'notes.md')};
 const HOME='kinan://home',BOOKMARKS='kinan://bookmarks',SETTINGS='kinan://settings';
 const api=registerSessionsNotesIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,persist:()=>{return diskOK},notifyAll:()=>{notifies++},
  safeWebURL:url=>/^https?:\/\//.test(url),openWindow:(home,restore)=>opened.push({home,restore}),HOME,BOOKMARKS,SETTINGS,
  dialog:{showSaveDialog:async()=>saveAnswer},nativeText:key=>key,app:{getPath:()=>dir}});
 const expected=['sessions-list','session-save','session-update','session-rename','session-delete','session-open','note-get','note-set','notes-list','note-delete','notes-export'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the same eleven channels as before the move');
 assert.equal(api.sessionUrlAllowed(HOME),true);assert.equal(api.sessionUrlAllowed(SETTINGS),true);assert.equal(api.sessionUrlAllowed('https://a.example/'),true);assert.equal(api.sessionUrlAllowed('javascript:alert(1)'),false,'backup restore may not smuggle an unsafe address');
 const tab=(id,url,extra={})=>({id,url,title:'T'+id,pinned:false,groupId:null,loading:false,...extra});
 const window1={private:false,activeId:1,groups:[{id:'g1',name:'Work',color:'blue'}],tabs:[tab(1,'https://a.example/'),tab(2,'https://b.example/',{groupId:'g1'})],noteTargets:null};
 const priv={...window1,private:true};
 // Sessions.
 diskOK=false;
 assert.equal(await channels['session-save'](window1,'Rejected'),false);
 assert.deepEqual(store.savedSessions,[],'no phantom session after a rejected save');
 diskOK=true;
 assert.deepEqual(channels['sessions-list'](priv),[],'a private window sees none');assert.equal(await channels['session-save'](priv,'x'),false);
 const id=await channels['session-save'](window1,'Morning');assert(typeof id==='string'&&id.startsWith('s'),'saved under a new id');
 assert.equal(channels['sessions-list'](window1).length,1);assert.equal(channels['sessions-list'](window1)[0].name,'Morning');
 const original=structuredClone(store.savedSessions);
 diskOK=false;
 for(const action of ['session-rename','session-update','session-delete']){
  assert.equal(await channels[action]({...window1,tabs:window1.tabs.slice(0,1)},id,'Changed'),false);
  assert.deepEqual(store.savedSessions,original,action+' rolls back');
 }
 diskOK=true;
 assert.equal(await channels['session-save'](window1,'Bad group','nope'),false,'an unknown group is refused');
 assert.equal(typeof await channels['session-save'](window1,'Group only','g1'),'string');assert.equal(channels['sessions-list'](window1).length,2);
 assert.equal(await channels['session-rename'](window1,id,'Early'),true);assert.equal(channels['sessions-list'](window1).find(s=>s.id===id).name,'Early');assert.equal(await channels['session-rename'](priv,id,'Hacked'),false);assert.equal(await channels['session-rename'](window1,{},'x'),false);
 window1.tabs.push(tab(3,'https://c.example/'));assert.equal(await channels['session-update'](window1,id),true);
 assert.equal(channels['session-open'](window1,id),true);assert.equal(opened.length,1);assert.equal(opened[0].home,HOME);assert.equal(opened[0].restore.namedSession,true);assert(opened[0].restore.tabs.some(t=>t.url==='https://c.example/'),'the update was saved');
 assert.equal(channels['session-open'](window1,'missing'),false);assert.equal(channels['session-open'](priv,id),false);assert.equal(opened.length,1);
 assert.equal(await channels['session-delete'](priv,id),false);assert.equal(await channels['session-delete'](window1,id),true);assert(!channels['sessions-list'](window1).some(s=>s.id===id));
 // Notes: a draft keeps its page even when the active tab changes; announced only when a note appears or disappears.
 const note={private:false,activeId:1,tabs:[{id:1,url:'https://alpha.example/',title:'Alpha'},{id:2,url:'https://beta.example/',title:'Beta'}]};
 assert.deepEqual(channels['note-get']({...note,private:true}),{available:false});
 const draft=channels['note-get'](note);assert.equal(draft.available,true);assert(draft.destination);note.activeId=2;
 notifies=0;assert.equal(await channels['note-set'](note,'site','Alpha note',draft.destination),true);assert.equal(notifies,1,'a new note is announced (the address-bar dot)');
 assert(store.siteNotes['site:alpha.example'],'the note went to the draft\'s page, not the active tab');assert(!store.siteNotes['site:beta.example']);
 assert.equal(await channels['note-set'](note,'site','Alpha note, edited',draft.destination),true);assert.equal(notifies,1,'typing on an existing note is not announced');
 assert.equal(await channels['note-set'](note,'site','x','unknown'),false);assert.equal(await channels['note-set']({...note,private:true},'site','x',draft.destination),false);assert.equal(await channels['note-set'](note,'galaxy','x',draft.destination),false);assert.equal(await channels['note-set'](note,'site',5,draft.destination),false);
 diskOK=false;const kept=store.siteNotes['site:alpha.example'].text;assert.equal(await channels['note-set'](note,'site','Lost',draft.destination),false);assert.equal(store.siteNotes['site:alpha.example'].text,kept,'a failed save is rolled back');diskOK=true;
 const found=channels['notes-list'](note,'alpha');assert.equal(found.length,1);assert.deepEqual(channels['notes-list']({...note,private:true}),[]);
 const exported=await channels['notes-export'](note);assert.equal(exported.status,'saved');assert(fs.readFileSync(saveAnswer.filePath,'utf8').includes('Alpha'),'the Markdown export holds the note');
 assert.equal((await channels['notes-export']({...note,private:true})).status,'unavailable');
 notifies=0;assert.equal(await channels['note-delete']({...note,private:true},'site:alpha.example'),false);assert.equal(await channels['note-delete'](note,'site:alpha.example'),true);assert.equal(notifies,1,'removing a note is announced');assert.deepEqual(store.siteNotes,{});
 assert.equal((await channels['notes-export'](note)).status,'empty','nothing to export');
 store={savedSessions:[],siteNotes:{}};assert.equal(await channels['session-save'](window1,'After restore')!==false,true,'the handlers follow a store main replaced');
 console.log('PASS sessions and notes IPC module: eleven channels as before, sessions saved/listed/renamed/updated/opened/deleted, draft-bound notes announced only on appear/disappear, rollback on failed save, export, private windows refused, replaced store followed.');
}finally{fs.rmSync(dir,{recursive:true,force:true})}})().catch(error=>{console.error(error);process.exitCode=1});
