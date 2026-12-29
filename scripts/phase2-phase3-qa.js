'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'), // the bookmark, download and history channels live in their own modules
  preload=read('electron/preload.js'),
 ui=appSource(),book=read('ui/bookmarks-explorer.js'),
 html=read('ui/index.html'),preview=read('web-preview/preview-bridge.js');
const {importChromeHTML,applyBulk}=require(path.join(root,'electron/bookmark-ops.js'));
const locales=require(path.join(root,'ui/i18n.js')).translations;
const fixture=[
'<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>',
'<DT><H3>Projects</H3><DL><p>',
'<DT><A HREF="https://example.com/one?a=1&amp;b=2">Example &amp; One</A>',
'<DT><H3>Design</H3><DL><p>',
'<DT><A HREF="https://figma.com/file/123">Figma</A>',
'<DT><A HREF="javascript:alert(1)">Unsafe</A>',
'</DL><p></DL><p>',
'<DT><A HREF="https://github.com/">GitHub</A>',
'</DL><p>'].join('\n');
const result=importChromeHTML(fixture);
assert.equal(result.format,'kinan-bookmarks');
assert.equal(result.bookmarks.length,3,'Safe links and order');
assert.equal(result.folders.length,2);
assert.equal(result.folders[1].parentId,result.folders[0].id);
assert.equal(result.bookmarks[0].folderId,result.folders[0].id);
assert.equal(result.bookmarks[1].folderId,result.folders[1].id);
assert.equal(result.bookmarks[0].url,'https://example.com/one?a=1&b=2');
assert.throws(()=>importChromeHTML('garbage'));
assert.throws(()=>importChromeHTML('x'.repeat(7*1024*1024)));
const before=result.bookmarks.map(b=>({...b}));
const moved=applyBulk(before,'move',[before[0].url,before[1].url],'other-folder');
assert.equal(moved.changed,2);assert.equal(moved.bookmarks[0].folderId,'other-folder');
assert.equal(before[0].folderId,result.folders[0].id,'No in-place mutation');
const removed=applyBulk(moved.bookmarks,'delete',[before[1].url]);
assert.equal(removed.changed,1);assert.equal(removed.bookmarks.length,2);
assert.throws(()=>applyBulk(before,'delete',new Array(501).fill('https://example.com')));
for(const label of ['bookmarkMultiSelected','bookmarkSelectAll','bookmarkCut','bookmarkCopy',
 'bookmarkPaste','bookmarkUndo','bookmarkImportChrome','tabSearchTitle','tabSearchHint',
 'downloadShow','downloadPause','downloadResume','downloadCancel','downloadChooseLocation',
 'historySearch','historyToday','historyWeek','historyAll','sitePermissions',
 'sitePermissionNotifications','sitePermissionLocation','sitePermissionMedia']){
 assert(locales.ar[label]&&locales.en[label],'Missing translation '+label);
 assert(!/[A-Za-z]{2,}/.test(locales.ar[label]),'Latin leak '+label);
 assert(!/[\u0600-\u06ff]/.test(locales.en[label]),'Arabic leak '+label);
}
for(const action of ['bookmark-bulk','bookmark-undo','bookmark-copy-links','history-query',
 'history-remove','download-preference','download-control','download-open',
 'site-permission-get','site-permission-set']){
 assert(main.includes("handle('"+action+"'"),'Native IPC missing '+action);
 assert(preload.includes("'"+action+"'"),'Preload bridge missing '+action);
}
assert(book.includes("button('import-chrome','bookmarkImportChrome',disabled)"),'Bookmark Explorer uses the current Chrome import label');
assert(main.includes('importChromeHTML(input)'),'HTML import missing');
assert(main.includes('bookmarkUndo.unshift('),'Local undo missing');
assert(book.includes('e.shiftKey&&lastClickedURL'),'Shift selection missing');
assert(book.includes('selection.add(')&&book.includes('bookmarkBulk('),'Bulk UI missing');
assert(book.includes('api.bookmarkCopyLinks('),'OS clipboard copy missing');
assert(main.includes('store.sessionWindows=snapshot;persistSoon()')&&main.includes('flushPersist();'),'Session persistence missing');
assert(main.includes('filter(p=>!p.private'),'Private windows leaked');
assert(main.includes("store.startupMode==='restore'||!store.startupMode") && main.includes('Array.isArray(store.sessionWindows)'), 'Session startup must respect the selected restore mode');
assert(/for\(const windowState of (?:windows|valid)\)createWindow\(false,HOME,windowState,null,\{startupRestore:true\}\)/.test(main),'Multiple windows must restore with a dedicated startup slot per window');
assert(main.includes('const tabLimit=[10,20,35].includes(store.restoreTabLimit)')&&main.includes('SAVED_SESSIONS.tabsToSave(p.tabs,p.activeId,tabLimit)'),
 'Configurable bounded session cap missing');
assert(main.includes("win.on('close'"),'Final-window save missing');
assert(main.includes('item.setSaveDialogOptions('),'Download destination missing');
assert(main.includes("item.on('updated'"),'Download progress missing');
assert(main.includes('getReceivedBytes()'),'Download bytes missing');
assert(main.includes('setPermissionCheckHandler('),'Permission checks missing');
assert(main.includes('setPermissionRequestHandler('),'Permission request missing');
assert(main.includes("['notifications','geolocation','media']"),'Permission allowlist missing');
assert(ui.includes('function tabSearchDialog()'),'Tab search UI missing');
assert(main.includes("p.win.webContents.send('kinan:command',command)"),'Native shared command bridge missing');
assert(ui.includes('function downloadManager()')&&ui.includes('function historyManager()'),'History/download UI missing');
assert(ui.includes('sitePermissionSet('),'Per-site permissions UI missing');
assert(ui.includes('SHORTCUTS.match(browser.shortcuts,e)'),'Shortcuts missing');
assert(html.includes('browser-management.css')&&html.includes('id="tabSearchButton"'),'Browser controls missing');
assert(preview.includes('bookmarkBulk:async')&&preview.includes('historyQuery:async')&&
 preview.includes('sitePermissionSet:async'),'Preview adapter missing');
console.log('OK phase 2+3 Chrome HTML import, bulk undo, session, tabs, downloads, history, permissions.');
