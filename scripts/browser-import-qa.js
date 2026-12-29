'use strict';
// Import from other browsers (electron/browser-import.js) against a fake user folder: every Chromium profile and the
// Firefox profile is found with its count, a running Firefox's -wal is read, only http(s) links come in, duplicates are
// skipped, folders keep their parents, the first source's bar lands on an empty KINAN bar and the rest sit in one
// "Imported from …" folder per source.
const assert=require('node:assert/strict');
const {makeFixture}=require('./fixtures/browser-import-fixture.js');
const BI=require('../electron/browser-import.js');
const fx=makeFixture();
try{
 const sources=BI.discoverSources(fx.env);
 const by=id=>sources.find(s=>s.id===id);
 assert.deepEqual(sources.map(s=>s.id).sort(),['chrome:Default','chrome:Profile 1','edge:Default','firefox:Profiles/abcd.default-release','opera:-'].sort());
 assert.equal(by('chrome:Default').count,4,'javascript: link dropped, a URL twice in one source counted once');
 assert.equal(by('chrome:Default').profile,'شخصي','profile names from Local State');
 assert.equal(by('edge:Default').profile,'','a single profile is not named');
 assert.equal(by('firefox:Profiles/abcd.default-release').count,3,'Firefox rows read from the -wal, place: queries dropped');
 assert.equal(by('opera:-').count,1);
 const store={bookmarks:[],bookmarkFolders:[]};
 const pick=id=>({source:by(id),tree:BI.readSource(by(id)),folderName:'مستورد من '+id});
 const r=BI.mergeSources(store,[pick('chrome:Default'),pick('edge:Default'),pick('firefox:Profiles/abcd.default-release')],{now:1});
 assert.equal(r.added,4+2+3,'YouTube from Edge skipped as a duplicate');assert.equal(r.skipped,1);
 const top=store.bookmarks.filter(b=>b.folderId===null).map(b=>b.url);
 assert.deepEqual(top,['https://www.youtube.com/'],'Chrome bar links land on the empty KINAN bar');
 const work=store.bookmarkFolders.find(f=>f.name==='Work'),deep=store.bookmarkFolders.find(f=>f.name==='Deep');
 assert.equal(work.parentId,null,'a bar folder stays on the bar');assert.equal(deep.parentId,work.id,'nested folders keep their parent');
 const edgeFolder=store.bookmarkFolders.find(f=>f.name==='مستورد من edge:Default');assert(edgeFolder&&edgeFolder.parentId===null);
 assert.equal(store.bookmarks.find(b=>b.url==='https://www.bing.com/').folderId,edgeFolder.id,'later sources go into their own folder');
 const ffReading=store.bookmarkFolders.find(f=>f.name==='Reading');assert(ffReading,'Firefox folders kept');
 assert.equal(store.bookmarks.find(b=>b.url==='https://ff-folder.example.org/').folderId,ffReading.id);
 const again=BI.mergeSources(store,[pick('chrome:Default')],{now:2});
 assert.equal(again.added,0,'importing twice adds nothing');assert.equal(store.bookmarkFolders.filter(f=>f.id.startsWith('imp-2')).length,0,'and leaves no empty folders behind');
 console.log('PASS browser import: Chromium profiles and Firefox found with counts, -wal read, only http(s), duplicates skipped, folders kept, bar first, one folder per source, re-import adds nothing.');
}finally{fx.keepOpen.close();require('node:fs').rmSync(fx.root,{recursive:true,force:true})}
