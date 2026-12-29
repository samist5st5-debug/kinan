'use strict';
// Behaviour of the Chrome import IPC module on its own (moved out of main.js): profiles found, bookmark import that skips
// what is already saved, keeps folder parents, honours the limits, announces the change, and refuses private windows.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const modulePath=require.resolve('../electron/chrome-import-ipc.js'),importPath=require.resolve('../electron/chrome-import.js');
const parseActualChrome=require(importPath).parseChromeBookmarksFile;
let found=[{id:'Default',name:'Person 1',bookmarks:'/x/Bookmarks',exists:{bookmarks:true}}],parsed={folders:[{id:'f1',name:'Work',parentId:null},{id:'f2',name:'Sub',parentId:'f1'}],bookmarks:[{url:'https://a.example',title:'A',folderId:'f2'},{url:'https://dup.example',title:'Dup',folderId:null}]},fail=false;
require.cache[importPath]={id:importPath,filename:importPath,loaded:true,exports:{discoverChromeProfiles:()=>found,parseChromeBookmarksFile:()=>{if(fail)throw Error('unreadable');return parsed}}};
const {registerChromeImportIpc}=require(modulePath);
const channels={};let store={bookmarks:[{url:'https://dup.example',title:'Dup'}],bookmarkFolders:[]},told=0,persists=0,persist=()=>true;
registerChromeImportIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,notify:()=>told++,persist:()=>{persists++;return persist()},profiles:new Map([[1,{}],[2,{}]])});
(async()=>{
 assert.deepEqual(Object.keys(channels).sort(),['browser-import-run','browser-import-sources','chrome-import-bookmarks'],'the Chrome import plus the import from every browser found');
 const normal={private:false},priv={private:true};
 assert.deepEqual(await channels['chrome-import-bookmarks'](priv),{status:'private'});
 found=[{id:'Default',name:'Person 1',bookmarks:'/x/Bookmarks',exists:{bookmarks:false}}];assert.deepEqual(await channels['chrome-import-bookmarks'](normal,'Default'),{status:'unavailable'},'no bookmarks file, nothing imported');
 found[0].exists.bookmarks=true;fail=true;assert.equal((await channels['chrome-import-bookmarks'](normal,'Default')).status,'failed');assert.equal(store.bookmarks.length,1,'a failed read changes nothing');fail=false;
 const done=await channels['chrome-import-bookmarks'](normal,'Default');
 assert.equal(done.status,'imported');assert.equal(done.added,1);assert.equal(done.skipped,1,'what is already saved is skipped');assert.equal(done.folders,2);assert.equal(done.profile,'Person 1');
 assert.equal(store.bookmarks.length,2);assert.equal(store.bookmarkFolders.length,2);const sub=store.bookmarkFolders.find(f=>f.name==='Sub'),work=store.bookmarkFolders.find(f=>f.name==='Work');assert.equal(sub.parentId,work.id,'folder parents are kept');assert.equal(store.bookmarks.find(b=>b.url==='https://a.example').folderId,sub.id);
 assert(persists>=1&&told===2,'saved and every window told');
 // Caps: only actually imported bookmarks/folders count, and a bookmark assigned to a
 // truncated folder becomes unfiled rather than pointing at a missing id.
 store={bookmarkFolders:Array.from({length:399},(_,i)=>({id:'existing-'+i,name:'F'+i,parentId:null})),
  bookmarks:Array.from({length:9999},(_,i)=>({url:'https://old.example/'+i,title:'Old',folderId:null}))};
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-chrome-import-qa-'));
 try{
  const leaf=(url,name)=>({type:'url',url,name});
  const file=path.join(root,'Bookmarks');
  fs.writeFileSync(file,JSON.stringify({roots:{bookmark_bar:{children:[
   {type:'folder',name:'Truncated',children:[leaf('https://new.example/a','A')]},
   leaf('https://new.example/b','B'),leaf('https://old.example/1','Duplicate')
  ]},other:{children:[]}}}));
  parsed=parseActualChrome(file);
  assert.equal(parsed.folders.length,2);assert.equal(parsed.bookmarks.length,3);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
 const before=structuredClone(store),notifications=told;
 let release,settled=false;
 persist=()=>new Promise(resolve=>{release=resolve});
 const pending=channels['chrome-import-bookmarks'](normal,'Default').then(r=>{settled=true;return r});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(settled,false,'no import success before the durable save resolves');
 assert.equal(told,notifications,'no notification before a durable save');
 store.unrelated={newer:true}; // independent profile edit while the import's save is pending
 release(false);assert.equal((await pending).status,'failed');assert.deepEqual(store,{...before,unrelated:{newer:true}},'failed save rolls back both lists without discarding other data');assert.equal(told,notifications);
 persist=()=>true;const limited=await channels['chrome-import-bookmarks'](normal,'Default');
 assert.deepEqual([limited.added,limited.folders,limited.skipped],[1,1,2],'actual counts include duplicate and cap skips');
 assert.equal(store.bookmarkFolders.length,400);assert.equal(store.bookmarks.length,10000);
 assert.equal(store.bookmarks.at(-1).folderId,null,'truncated folder must not be referenced');
 // Existing over-limit profiles must never accidentally import using a negative slice.
 store.bookmarkFolders.push({id:'oversized-folder',name:'Old',parentId:null});store.bookmarks.push({url:'https://over.example/'});
 const full=structuredClone(store),noRoom=await channels['chrome-import-bookmarks'](normal,'Default');
 assert.deepEqual([noRoom.added,noRoom.folders,noRoom.skipped],[0,0,3]);assert.deepEqual(store,full);
 // A failed import that was waiting for disk must not resurrect an old profile
 // after the profile itself has been replaced.
 store={bookmarks:[],bookmarkFolders:[]};
 persist=()=>new Promise(resolve=>{release=resolve});
 const replacing=channels['chrome-import-bookmarks'](normal,'Default');
 await new Promise(resolve=>setImmediate(resolve));
 assert(store.bookmarks.length>0,'fixture has a pending mutation');
 const replacement={bookmarks:[{url:'https://replacement.example'}],bookmarkFolders:[{id:'replacement-folder',name:'New'}]};
 store=replacement;release(false);
 assert.equal((await replacing).status,'failed');
 assert.equal(store,replacement);assert.deepEqual(store.bookmarks,[{url:'https://replacement.example'}]);
 assert.equal(store.bookmarkFolders[0].id,'replacement-folder');

 console.log('PASS Chrome import IPC module: its channels, import skips saved bookmarks and keeps folder parents, failures change nothing, every window told, private windows refused.');
})().catch(error=>{console.error(error);process.exitCode=1});
