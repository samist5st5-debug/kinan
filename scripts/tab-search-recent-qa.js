'use strict';
// Tabs+: tab search lists tabs by last use (main stamps lastActiveAt and sends it) and a "Recently closed" section that
// reopens the clicked entry (restore-tab takes the entry's index).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {registerWindowTabsIpc}=require('../electron/window-tabs-ipc.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const handlers={};let restored=null;
registerWindowTabsIpc({handle:(n,f)=>{handlers[n]=f},getStore:()=>({}),searchHome:()=>'',HOME:'kinan://home',activateRelativeTab(){},closeTab(){},createWindow(){},
 localPage:()=>false,navigate(){},newTab(){},notify(){},reloadWebsiteTab(){},resizeView(){},restoreClosedTab:p=>{restored=p.closedTabs.shift();return true},
 saveWebsitePage(){},showTab(){},toggleHark(){},updateGroup(){}});
const p={tabs:[],closedTabs:[{url:'a'},{url:'b'},{url:'c'}]};
handlers['restore-tab'](p,2);assert.equal(restored.url,'c','index 2 reopens the third entry');assert.deepEqual(p.closedTabs.map(c=>c.url),['a','b']);
handlers['restore-tab'](p);assert.equal(restored.url,'a','no index reopens the newest');
handlers['restore-tab'](p,99);assert.equal(restored.url,'b','an index out of range falls back to the newest');
const main=read('electron/main.js');
assert(main.includes('lastActiveAt:t.lastActiveAt||0')&&main.includes('closedTabs:p.closedTabs.slice(0,10)'),'state carries last use and the closed list');
const tb=require('./ui-source.js').partSource('app-toolbar.js'),ev=require('./ui-source.js').partSource('app-events.js'),mg=require('./ui-source.js').partSource('app-managers.js');
assert(tb.includes('used(b)-used(a)')&&tb.includes('data-overflow-closed'),'tab search menu sorts by last use and lists closed tabs');
assert(mg.includes('return openTabOverflow()'),'command shares the live tab search');
const start=ev.indexOf("$('tabOverflowMenu').onclick="),end=ev.indexOf("$('windowClose').onclick=",start);
assert(start>=0&&end>start,'live click listener exists');
const menu={};let requested=null,closedMenu=false;
new Function('$','api','closeTabOverflow','notice',ev.slice(start,end))(
 () => menu,{restoreTab:index=>{requested=index;return Promise.resolve(true)}},()=>{closedMenu=true},()=>assert.fail('unexpected notice')
);
menu.onclick({target:{closest:sel=>sel==='[data-overflow-closed]'?{dataset:{overflowClosed:'2'}}:null}});
assert.equal(requested,2,'clicking a recently closed row forwards the row index');
assert.equal(closedMenu,true,'recently closed row closes the live popup');
const i18n=require('../ui/i18n.js');assert(i18n.translations.ar.tabSearchClosed&&i18n.translations.en.tabSearchClosed);
console.log('PASS tab search: last-used order and a recently closed section that reopens.');
