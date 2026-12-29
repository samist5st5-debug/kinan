'use strict';
const {appSource}=require('./ui-source.js');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(dir,f),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'), // the bookmark channels live in their own module
  preload=read('electron/preload.js'),ui=appSource();
const html=read('ui/index.html'),explorer=read('ui/bookmarks-explorer.js');
const css=read('ui/bookmarks-explorer.css'),preview=read('web-preview/preview-bridge.js');
const build=read('scripts/build-web-preview.js');
const translations=require(path.join(dir,'ui/i18n.js')).translations;
for(const f of ['electron/main.js','electron/preload.js','ui/app.js','ui/bookmarks-explorer.js','web-preview/preview-bridge.js'])new Function(read(f));
assert(main.includes("const BOOKMARKS = 'kinan://bookmarks'"),'Internal Explorer URL must be recognized');
assert(main.includes('if(value===BOOKMARKS||value===SETTINGS)return value'),'Explorer route must be parsed locally');
assert(main.includes('if(!localPage(url)){')&&main.includes('    else attachView(p,t,url);'),'Internal page must not load in external WebContentsView');
assert(main.includes("if(id==='bookmark')"),'Ctrl+D must be captured while websites are focused');
assert(main.includes("p.win.webContents.send('kinan:quick-bookmark'"),'Ctrl+D must contact trusted browser UI');
assert(ui.includes('SHORTCUTS.match(browser.shortcuts,e)'),'Ctrl+D must work when browser chrome is focused');
assert(ui.includes("function quickBookmarkDialog("),'Quick save must show bilingual name/folder picker');
assert(ui.includes("id=\"bmQuickSaveForm\""),'Quick bookmark form missing');
assert(ui.includes('api.bookmarkSave({url,title,folderId,explicitPrivateSave:browser.private===true})'),'Quick save must be idempotent with selected folder');
assert(main.includes("handle('bookmark-save'"),'Bookmark save/upsert action missing');
assert(main.includes("handle('bookmark-reorder-selected'"),'Bookmark sort action missing');
for(const ipc of ['bookmark-save','bookmark-update','bookmarkReorderSelected'])assert(preload.includes(ipc.includes('-')?"'"+ipc+"'":ipc),'Missing '+ipc+' preload');
assert(html.includes('id="bookmarkExplorerView"')&&html.includes('src="bookmarks-explorer.js"'),
  'Native browser must mount real Explorer component');
assert(build.includes("'bookmarks-explorer.css'")&&build.includes("'bookmarks-explorer.js'"),
  'Hosted preview must load the exact shared Explorer');
assert(ui.includes("openBookmarksExplorer()")&&ui.includes("api.newTab('kinan://bookmarks')"),
  'Bookmarks manager must open a browser tab, not a detached dialog');
assert(explorer.includes('bookmarkFolders')&&explorer.includes("role=\"list\""),
  'Explorer should navigate folders and show real saved sites');
assert(explorer.includes('data-bm-drop-folder')&&explorer.includes('bookmarkReorderSelected('),
  'Drag-and-drop must move/reorder saved sites');
assert(explorer.includes("if(item&&e.key==='F2')"),'F2 rename must be supported');
assert(explorer.includes("if(item&&e.key==='Delete')"),'Delete needs explicit confirmation form');
assert(explorer.includes('bookmarkFolderDeleteTree('),'Folder deletion must be available');
assert(css.includes('.bm-workspace')&&css.includes('.bm-sidebar')&&css.includes('.bm-details'),
  'Explorer UI must have actual side tree, details view and responsive layout');
assert(preview.includes("raw===bookmarksPage")&&preview.includes('bookmarkSave:async'),
  'Web preview must support internal Explorer and local bookmarks');
for(const key of ['bookmarkExplorer','bookmarkExplorerGrid','bookmarkExplorerDetails','bookmarkExplorerQuickSave',
  'bookmarkExplorerEdit','bookmarkExplorerSave','bookmarkExplorerSelectFolder','bookmarkExplorerSearch']){
  assert(translations.ar[key] && translations.en[key], 'Missing bilingual label: '+key);
  assert(!/[\u0600-\u06ff]/.test(translations.en[key]),'Unexpected Arabic in English: '+key);
}
console.log('OK Explorer bookmarks: internal page, Ctrl+D, folder picker, rename/reorder, preview and RTL/LTR.');
