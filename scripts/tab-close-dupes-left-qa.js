'use strict';
// Tabs+: "Close duplicate tabs" keeps the active (or first) copy of each URL; "Close tabs to the left/right" closes the
// strip's start side (left in LTR, right in RTL). Pinned tabs always stay.
const assert=require('node:assert/strict');
const {registerWindowTabsIpc}=require('../electron/window-tabs-ipc.js');
const i18n=require('../ui/i18n.js');
const handlers={};
const closeTab=(p,id)=>{p.tabs=p.tabs.filter(t=>t.id!==id)};
registerWindowTabsIpc({handle:(n,f)=>{handlers[n]=f},getStore:()=>({}),searchHome:()=>'https://www.google.com/',HOME:'kinan://home',
 activateRelativeTab(){},closeTab,createWindow(){},localPage:u=>/^kinan:/.test(u),navigate(){},newTab(){},notify(){},reloadWebsiteTab(){},
 resizeView(){},restoreClosedTab(){},saveWebsitePage(){},showTab(){},toggleHark(){},updateGroup(){}});
const mk=()=>({tabs:[{id:1,url:'https://a/',pinned:true},{id:2,url:'https://a/'},{id:3,url:'https://b/'},{id:4,url:'https://a/'},{id:5,url:'https://b/'},{id:6,url:'https://c/'}],activeId:5});
let p=mk();handlers['close-tabs'](p,5,'duplicates');
assert.deepEqual(p.tabs.map(t=>t.id),[1,5,6],'pinned a/ kept as the first copy, active b/ kept, other copies closed');
p=mk();p.tabs[0].pinned=false;p.activeId=6;handlers['close-tabs'](p,6,'duplicates');
assert.deepEqual(p.tabs.map(t=>t.id),[1,3,6],'no active copy: the first stays');
p=mk();handlers['close-tabs'](p,4,'before');
assert.deepEqual(p.tabs.map(t=>t.id),[1,4,5,6],'start side closed, pinned kept');
assert.equal(handlers['close-tabs'](p,4,'bogus'),false);
const src=require('./ui-source.js').partSource('app-managers.js');
assert(src.includes("row('close-before','tabCloseBefore')")&&src.includes("row('close-duplicates','tabCloseDuplicates')"));
assert.equal(i18n.translations.en.tabCloseBefore,'Close tabs to the left');
assert.equal(i18n.translations.ar.tabCloseBefore,'إغلاق التبويبات على اليمين','RTL start side is the right');
console.log('PASS tab close duplicates / start side: keeps active-or-first, RTL-aware, pinned stay.');
