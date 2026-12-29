'use strict';
// Cascading submenus in KINAN's own menus (ui/menu-submenu.js): placement per reading direction, and the tab menu
// wired to them instead of click-to-open <details> groups. The live hover/keyboard check is npm run check:submenu.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const SPLIT=new Set(['ui/app.js','ui/app-toolbar.js','ui/app-panels.js','ui/app-managers.js','ui/app-events.js']); // split plan phase 3: these read with their ui/features parts
const root=path.join(__dirname,'..'),read=f=>(SPLIT.has(f)?require('./ui-source.js').partSource(f.slice(3)):fs.readFileSync(path.join(root,f),'utf8')).replace(/\r\n/g,'\n');
const S=require('../ui/menu-submenu.js');
const W=1440,menu={menuLeft:600,menuRight:900,width:200,viewport:W};
assert.equal(S.placeX({...menu,rtl:true}),398,'Arabic: the submenu opens to the left of the menu');
assert.equal(S.placeX({...menu,rtl:false}),902,'English: the submenu opens to the right of the menu');
assert.equal(S.placeX({...menu,rtl:true,menuLeft:100,menuRight:400}),402,'Arabic flips right when the left has no room');
assert.equal(S.placeX({...menu,rtl:false,menuLeft:1130,menuRight:1430}),928,'English flips left when the right has no room');
assert.equal(S.placeX({rtl:false,menuLeft:20,menuRight:1420,width:200,viewport:W}),1232,'no room either side: kept inside the window');
assert(S.OPEN_DELAY>0&&S.OPEN_DELAY<=300,'hover opens after a short delay');
const html=read('ui/index.html');
assert(html.indexOf('src="menu-submenu.js"')>0&&html.indexOf('src="menu-submenu.js"')<html.indexOf('src="app.js"'),'the submenu module loads before the shell');
assert(read('scripts/build-web-preview.js').includes("'menu-submenu.js'"),'the web preview ships the submenu module');
const managers=require('./ui-source.js').partSource('app-managers.js').replace(/\r\n/g,'\n'),tabMenu=managers.slice(managers.indexOf('function showTabContext'),managers.indexOf('async function tabContextAction'))+managers.slice(managers.indexOf('// UI audit B3: a page or address-bar menu'),managers.indexOf('function saveResult')); // split plan phase 3: the same code, now in app-managers.js and ui/features/tab-context-menu.js
assert(!/<details|<summary/.test(tabMenu),'the tab menu has no click-to-open disclosure groups');
for(const key of ['kxSplitArrange','tabGroups','tabCloseMore'])assert(tabMenu.includes("sub('"+key+"'"),key+' is a hover submenu');
assert(tabMenu.includes('KINAN_SUBMENU.attach('),'the tab menu is watched for submenus');
// No other custom menu keeps a <details> disclosure group.
for(const f of ['ui/app.js','ui/app-toolbar.js','ui/app-managers.js','ui/app-events.js','ui/app-panels.js'])assert(!read(f).includes('<details'),f+' has no <details> menu group');
const events=require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n');
assert(/closest\('#tabContext,#kxSubmenu'\)\)closeTabContext\(\)/.test(events),'a press in the floating submenu is inside the tab menu');
assert(/closest\('#tabs,#tabContext,#kxSubmenu,/.test(events),'right-click in the submenu does not open the page menu');
const css=read('ui/tab-management.css');
assert(/#kxSubmenu\.kx-submenu\{position:fixed/.test(css),'the submenu floats outside the scrolling, blurred menu');
assert(!/\.tab-context-menu details/.test(read('ui/experience-v2.css')),'no styles left for the old disclosure groups');
console.log('submenu QA passed');
