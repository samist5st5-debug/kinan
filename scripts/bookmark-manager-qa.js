'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'), // the bookmark channels live in their own module
  preload=read('electron/preload.js');
const ui=appSource(),demo=read('web-preview/preview-bridge.js');
const css=read('ui/tab-management.css'),i18n=require(path.join(root,'ui/i18n.js'));
for(const key of ['bookmarkManager','bookmarkFolder','bookmarkFolders','bookmarkNewFolder',
  'bookmarkRename','bookmarkDeleteFolder','bookmarkUnfiled','bookmarkEmpty','bookmarkExport',
  'bookmarkImport','bookmarkExported','bookmarkImported','bookmarkImportFailed',
  'bookmarkMove','bookmarkRemove','bookmarkExplorerUpdated','bookmarkFolderName','bookmarkFolderInvalid']){
  assert(i18n.translations.ar[key]&&i18n.translations.en[key],key+' needs both languages');
  assert(!/[\u0600-\u06ff]/.test(i18n.translations.en[key]),key+' English should not contain Arabic');
}
assert(ui.includes("reloadBookmarkManager();notice('bookmarkExplorerUpdated')"),'Bookmark changes use current feedback');
assert(main.includes('bookmarkFolders:[]'),'Bookmark folders need persistent store');
assert(main.includes('if(!Array.isArray(store.bookmarkFolders))store.bookmarkFolders=[]'),
  'Old profiles need folder migration');
for(const method of ['bookmark-folder-create','bookmark-folder-rename','bookmark-folder-delete',
  'bookmark-move','bookmark-remove','bookmark-export','bookmark-import']){
  assert(main.includes("handle('"+method+"'"),method+' native action missing');
  assert(preload.includes("'"+method+"'"),method+' protected preload action missing');
}
assert(main.includes('if(entry.folderId===id)entry.folderId=null'),
  'Deleting a folder must never delete its bookmarks');
assert.equal(require('../electron/bookmark-ops.js').MAX_IMPORT_BYTES,6*1024*1024,'The import file ceiling must stay at six MiB');
assert(main.includes('size>MAX_IMPORT_BYTES')&&main.includes('handle.read(input,offset,input.length-offset,offset)'),'The same descriptor must enforce the import byte ceiling');
assert(main.includes('payload.bookmarks.length>10000'),'Imported entry count must be bounded');
assert(main.includes('if(!safeWebURL(url)||urls.has(url))continue'),
  'Non-web URLs and duplicate imports should be rejected');
assert(main.includes("if(current.has(entry.url))continue"),
  'Import must merge into existing bookmarks without duplicates');
assert(['bookmark-export','bookmark-import'].every(n=>require('../electron/channel-policy.js').POLICY[n].private==='deny'&&require('../electron/channel-policy.js').POLICY[n].refuse.status==='unavailable'),
  'Private mode must not export/import saved bookmark data');
assert(main.includes('bookmarkFolders:store.bookmarkFolders'),
  'Stored folder metadata must reach application UI');
assert(ui.includes('function bookmarksManager()'),'Working bookmark manager dialog required');
assert(ui.includes('class="bookmark-folder-heading"'),'Group saved websites by folder');
assert(ui.includes("e.target.id==='newBookmarkFolder'"),'Folder creation form must submit');
assert(ui.includes("e.target.matches('[data-bookmark-rename]')"),'Folder renaming must submit');
assert(ui.includes('api.bookmarkFolderDelete('),'Delete-folder button must call local model');
assert(ui.includes('api.bookmarkMove('),'Move-into-folder selector must call local model');
assert(ui.includes('api.bookmarkImport()')&&ui.includes('api.bookmarkExport()'),
  'Local bookmark backup actions must be wired');
assert((/data-menu-action=\\?"manage-bookmarks\\?"/).test(ui),'Bookmarks menu needs manager entry');
assert(main.includes("id==='bookmarks'||id==='settings'") && main.includes("id==='bookmarks'?BOOKMARKS:SETTINGS"),
  'WebContents Ctrl+Shift+O must open the first-party Explorer tab');
assert(demo.includes('bookmarkFolderCreate:async') && demo.includes('bookmarkFolderDelete:async'),
  'Web preview must simulate bookmark folder management without privileged file access');
assert(css.includes('.bookmark-folder-row')&&css.includes('.bookmark-manage-row'),
  'Bookmarks manager should remain legible in both directions');
for(const f of ['electron/main.js','electron/preload.js','ui/app.js','web-preview/preview-bridge.js'])
  new Function(read(f));
console.log('OK KINAN bookmark folders, additive JSON backup, bilingual manager and preview.');
