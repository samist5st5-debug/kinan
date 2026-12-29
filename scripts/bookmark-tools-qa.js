'use strict';
// Bookmark manager tools: view-only sorting, duplicate detection, and the explorer wiring that keeps
// the saved order untouched. Node only (the explorer file is evaluated with a stub window).
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const source=read('ui/bookmarks-explorer.js'),context={window:{},URL,URLSearchParams,Intl};
vm.runInNewContext(source,context);
const tools=context.window.KINAN_BOOKMARK_TOOLS;
assert(tools&&typeof context.window.KINAN_BOOKMARKS_EXPLORER==='function','explorer and tools load together');

const saved=[
 {url:'https://b.example/',title:'Beta',addedAt:200},
 {url:'https://www.a.example/x',title:'alpha'},
 {url:'https://c.example/',title:'Gamma',addedAt:300},
 {url:'https://a.example/y',title:'Alpha 2'},
 {url:'https://d.example/',title:'',addedAt:100},
];
const order=list=>list.map(b=>b.url);
const before=JSON.stringify(saved);
assert.deepEqual(order(tools.sortBookmarks(saved,'manual')),order(saved),'manual = saved order');
assert.deepEqual(order(tools.sortBookmarks(saved,'unknown')),order(saved),'unknown sort falls back to saved order');
assert.deepEqual(Array.from(tools.sortBookmarks(saved,'name','en'),b=>b.title||b.url),['alpha','Alpha 2','Beta','https://d.example/','Gamma']);
const mixed=[{url:'https://x.example/',title:'Zed'},{url:'https://y.example/',title:'باء'},{url:'https://z.example/',title:'Alpha'}];
assert.equal(tools.sortBookmarks(mixed,'name','ar')[0].title,'باء','Arabic names first in Arabic');
assert.equal(tools.sortBookmarks(mixed,'name','en')[0].title,'Alpha','Latin names first in English');
assert.deepEqual(order(tools.sortBookmarks(saved,'site')),['https://www.a.example/x','https://a.example/y','https://b.example/','https://c.example/','https://d.example/'],'site ignores www and keeps ties stable');
assert.deepEqual(order(tools.sortBookmarks(saved,'newest')),['https://c.example/','https://b.example/','https://d.example/','https://www.a.example/x','https://a.example/y'],'undated bookmarks follow in saved order');
assert.equal(JSON.stringify(saved),before,'sorting never changes the saved list');
assert.equal(tools.sortBookmarks(null,'name').length,0);

// Same page under different addresses.
const key=tools.duplicateKey;
assert.equal(key('https://www.Example.com/path/'),key('http://example.com/path'));
assert.equal(key('https://example.com/p?b=2&a=1'),key('https://example.com/p?a=1&b=2'));
assert.equal(key('https://example.com/p?utm_source=x&id=5#top'),key('https://example.com/p?id=5'));
assert.equal(key('https://example.com:443/'),key('https://example.com'));
assert.notEqual(key('https://example.com/a'),key('https://example.com/b'));
assert.notEqual(key('https://example.com/?id=1'),key('https://example.com/?id=2'));
assert.notEqual(key('https://example.com:8080/'),key('https://example.com/'));
assert.notEqual(key('https://example.com/Page'),key('https://example.com/page'),'paths keep their case');
assert.equal(key('kinan://home'),'');assert.equal(key('not a url'),'');

const groups=tools.duplicateGroups([
 {url:'https://example.com/a',folderId:null},{url:'https://www.example.com/a/',folderId:'f1'},
 {url:'https://other.com/'},{url:'http://example.com/a?utm_medium=mail'},{url:'javascript:void(0)'}
]);
assert.equal(groups.length,1);
assert.deepEqual(Array.from(groups[0].items,b=>b.url),['https://example.com/a','https://www.example.com/a/','http://example.com/a?utm_medium=mail'],'first in saved order is kept');
assert.equal(tools.duplicateGroups(null).length,0);

// Wiring: the sort is stored in the browser only, drag-reorder is off while a sort or the
// duplicate review is shown, and removing duplicates uses the normal confirmation (with Undo).
assert(source.includes("localStorage.setItem('kinan-bookmark-sort-v1',sort)"),'sort is a per-viewer view setting');
assert(source.includes("if(row&&sort==='manual'&&!dupes&&!dragged.urls.includes(row.dataset.bmUrl))"),'no reorder drop in sorted or duplicate views');
assert(source.includes("if(urls.length)edit({type:'remove',urls});return;"),'duplicates removed via the confirmed delete');
assert(source.includes("e.target.closest('.bm-name,button,input,select,a,.bm-context-menu,.bm-dupe-head')"),'rubber band never starts on a bookmark name');
assert(source.includes("if(band||data.private||editor"),'a rubber band never turns into a bookmark drag');
const main=read('electron/main.js')+require('./ipc-modules-source.js'); // the bookmark channels live in their own module
assert(main.includes('{url,title:name,folderId,addedAt:Date.now()}'),'new bookmarks record when they were added');
console.log('OK bookmark tools: view-only sort (name/site/newest), duplicate detection, rubber band, saved order untouched.');
