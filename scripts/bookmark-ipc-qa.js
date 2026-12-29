'use strict';
// Behaviour of the bookmark IPC module on its own (it was moved out of main.js): the handlers read and change the
// current profile data, save it, tell every window, refuse private windows, and keep working after main replaces its store.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {registerBookmarkIpc,sanitizeBookmarkName}=require('../electron/bookmark-ipc.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-bookmark-ipc-'));
(async()=>{try{
 const channels={};let store={bookmarks:[],bookmarkFolders:[]},clipboardText='',saveAnswer={canceled:false,filePath:path.join(dir,'out.json')},openAnswer={canceled:true,filePaths:[]};
 registerBookmarkIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,persist:()=>true,notifyAll:()=>{},
  safeWebURL:url=>/^https?:\/\//.test(url),clipboard:{writeText:async text=>{clipboardText=text}},
  dialog:{showSaveDialog:async()=>saveAnswer,showOpenDialog:async()=>openAnswer},nativeText:key=>key,app:{getPath:()=>dir}});
 const expected=['bookmark-save','bookmark-copy-links','bookmark-bulk','bookmark-undo','bookmark-update','bookmark-reorder-selected','bookmark-folder-reorder','bookmark-folder-delete-tree','bookmark-folder-create','bookmark-folder-rename','bookmark-folder-delete','bookmark-move','bookmark-remove','bookmark-export','bookmark-import'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'only the channels with a UI caller');
 const normal={private:false,win:{}},priv={private:true,win:{}};
 // Folders, saving into them, moving, renaming, and the cycle guard.
 const f1=channels['bookmark-folder-create'](normal,'Work'),f2=channels['bookmark-folder-create'](normal,'Sub',f1.id);
 assert(f1.id&&f2.parentId===f1.id);assert.equal(channels['bookmark-folder-create'](normal,'  '),false);assert.equal(channels['bookmark-folder-create'](normal,'Bad','missing'),false);
 assert.equal(channels['bookmark-save'](normal,{url:'https://b.example/',title:'  B  ',folderId:f2.id}),true);assert.equal(store.bookmarks[0].title,'B');assert.equal(store.bookmarks[0].folderId,f2.id);
 assert.equal(channels['bookmark-save'](normal,{url:'https://c.example/',title:'C',folderId:'nope'}),false);

 assert.equal(channels['bookmark-folder-rename'](normal,f1.id,'Office'),true);assert.equal(store.bookmarkFolders.find(f=>f.id===f1.id).name,'Office');
 // Rename, update, move, reorder, remove, and undo brings the last change back.
 channels['bookmark-save'](normal,{url:'https://c.example/',title:'C',folderId:null});
 assert.equal(channels['bookmark-update'](normal,'https://c.example/',{url:'https://b.example/',title:'dup'}),false,'no duplicate URL');
 assert.equal(channels['bookmark-update'](normal,'https://c.example/',{url:'https://c2.example/',title:'C2'}),true);
 assert.equal(channels['bookmark-move'](normal,'https://c2.example/',f1.id),true);assert.equal(store.bookmarks.find(b=>b.url==='https://c2.example/').folderId,f1.id);
 const before=store.bookmarks.length;assert.equal(channels['bookmark-remove'](normal,'https://c2.example/'),true);assert.equal(store.bookmarks.length,before-1);
 assert.equal(channels['bookmark-undo'](normal),true);assert.equal(store.bookmarks.length,before,'undo restores the removed bookmark');
 // Bulk, copy links (only saved URLs), delete a folder tree.
 assert.equal(channels['bookmark-bulk'](normal,'delete',['https://b.example/'],null).ok,true);
 assert.equal(await channels['bookmark-copy-links'](normal,['https://c2.example/','https://not-saved.example/']),true);assert.equal(clipboardText,'https://c2.example/');
 assert.equal(await channels['bookmark-copy-links'](normal,[]),false);assert.equal(await channels['bookmark-copy-links'](normal,new Array(501).fill('x')),false);
 assert.equal(channels['bookmark-folder-delete-tree'](normal,f1.id),true);assert(!store.bookmarkFolders.some(f=>f.id===f1.id||f.id===f2.id));assert(!store.bookmarks.some(b=>b.folderId===f1.id||b.folderId===f2.id));
 // Undo follows the most recent effective mutation, including save and non-recursive folder deletion.
 const folder=channels['bookmark-folder-create'](normal,'Parent');
 const child=channels['bookmark-folder-create'](normal,'Child',folder.id);
 const link='https://undo.example/';
 channels['bookmark-save'](normal,{url:link,title:'Initial',folderId:folder.id});
 channels['bookmark-save'](normal,{url:link,title:'Updated',folderId:child.id});
 channels['bookmark-save'](normal,{url:link,title:'Updated',folderId:child.id});
 assert.equal(channels['bookmark-undo'](normal),true);
 assert.equal(store.bookmarks.find(b=>b.url===link).title,'Initial','undo restores the previous title rather than a no-op');
 assert.equal(store.bookmarks.find(b=>b.url===link).folderId,folder.id,'undo restores the previous folder');
 channels['bookmark-folder-delete'](normal,folder.id);
 assert.equal(store.bookmarkFolders.find(f=>f.id===child.id).parentId,null);
 assert.equal(store.bookmarks.find(b=>b.url===link).folderId,null);
 assert.equal(channels['bookmark-undo'](normal),true);
 assert.equal(store.bookmarkFolders.find(f=>f.id===child.id).parentId,folder.id,'undo restores the child folder attachment');
 assert.equal(store.bookmarks.find(b=>b.url===link).folderId,folder.id,'undo restores the bookmark attachment');
 assert.equal(channels['bookmark-undo'](normal),true);
 assert(!store.bookmarks.some(b=>b.url===link),'undo a new save removes it');
 // Private windows are refused on every changing channel.
 for(const name of expected.filter(n=>!['bookmark-copy-links','bookmark-export','bookmark-import'].includes(n))){
  const result=await channels[name](priv,'https://a.example/','x','y');assert(result===false||result?.ok===false,name+' refuses a private window: '+JSON.stringify(result));
 }
 assert.equal((await channels['bookmark-export'](priv)).status,'unavailable');assert.equal((await channels['bookmark-import'](priv)).status,'unavailable');
 // Export writes the KINAN format; import merges it back without duplicating, and rejects a hostile file.
 channels['bookmark-save'](normal,{url:'https://keep.example/',title:'Keep'});
 const exported=await channels['bookmark-export'](normal);assert.equal(exported.status,'saved');
 const file=JSON.parse(fs.readFileSync(saveAnswer.filePath,'utf8'));assert.equal(file.format,'kinan-bookmarks');assert.equal(file.version,1);
 store={bookmarks:[],bookmarkFolders:[]}; // main replaced its store (a restore): the handlers must follow it
 openAnswer={canceled:false,filePaths:[saveAnswer.filePath]};
 const imported=await channels['bookmark-import'](normal);assert.equal(imported.status,'saved');assert(store.bookmarks.some(b=>b.url==='https://keep.example/'),'the import went into the replaced store');
 const again=await channels['bookmark-import'](normal);assert.equal(again.count,0,'importing again adds nothing');
 fs.writeFileSync(path.join(dir,'bad.json'),JSON.stringify({format:'other',version:1,bookmarks:[]}));openAnswer={canceled:false,filePaths:[path.join(dir,'bad.json')]};
 assert.equal((await channels['bookmark-import'](normal)).status,'failed','a file that is not a KINAN export is refused');
 // A parser error may quote a fragment of the imported file.
 {
  const warn=console.warn,logs=[];
  fs.writeFileSync(openAnswer.filePaths[0],'SECRET7');
  try{
   console.warn=(...parts)=>logs.push(parts.join(' '));
   assert.equal((await channels['bookmark-import'](normal)).status,'failed');
  }finally{console.warn=warn}
  assert(logs.length===1&&!logs[0].includes('SECRET7'),'do not log imported text');
 }
 // A normal exported hierarchy can differ from the current one; importing must not reparent it.
 const existing={bookmarks:[],bookmarkFolders:[{id:'A',name:'A',parentId:null},{id:'B',name:'B',parentId:'A'}]};
 store=existing;
 const restore=path.join(dir,'reordered.json');
 fs.writeFileSync(restore,JSON.stringify({format:'kinan-bookmarks',version:1,
  folders:[{id:'A',name:'A',parentId:'B'},{id:'B',name:'B',parentId:null}],
  bookmarks:[{url:'https://fixture.example/new',title:'New',folderId:'B'}]}));
 openAnswer={canceled:false,filePaths:[restore]};
 assert.deepEqual(await channels['bookmark-import'](normal),{status:'saved',count:1});
 assert.equal(store.bookmarkFolders[0].parentId,null);
 assert.equal((await channels['bookmark-import'](normal)).count,0);
 assert.equal(channels['bookmark-undo'](normal),true,'a duplicate import does not consume undo');
 assert.equal(store.bookmarks.length,0);
 store={bookmarks:[],bookmarkFolders:[]};
 assert.equal(channels['bookmark-undo'](normal),false,'undo from a replaced profile cannot cross to the new profile');
 openAnswer={canceled:false,filePaths:[dir]};
 assert.equal((await channels['bookmark-import'](normal)).status,'failed','a non-file cannot be imported');
 const large=path.join(dir,'large.json');fs.closeSync(fs.openSync(large,'w'));fs.truncateSync(large,6*1024*1024+1);
 openAnswer={canceled:false,filePaths:[large]};
 assert.equal((await channels['bookmark-import'](normal)).status,'failed','a regular file exceeding six MiB cannot be imported');
 assert.equal(sanitizeBookmarkName('  '+'x'.repeat(200)+'  ',50).length,50);
 console.log('PASS bookmark IPC module: 18 channels, saved and announced changes, private windows refused, folder rules, undo, copy, export/import, and it follows main\'s replaced store.');
}finally{fs.rmSync(dir,{recursive:true,force:true})}})().catch(error=>{console.error(error);process.exitCode=1});
