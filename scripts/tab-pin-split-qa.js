'use strict';
// Stress (tabs): pinning (or unpinning) one half of a split pins both halves; the strip draws the pair as one item,
// and one pinned half left the other behind in the unpinned part of the strip.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {registerWindowTabsIpc}=require('../electron/window-tabs-ipc.js');
const handlers={},noop=()=>{};
registerWindowTabsIpc({handle:(n,f)=>{handlers[n]=f},getStore:()=>({}),searchHome:()=>'',HOME:'kinan://home',activateRelativeTab:noop,closeTab:noop,
 createWindow:noop,localPage:()=>false,navigate:noop,newTab:noop,notify:noop,reloadWebsiteTab:noop,resizeView:noop,restoreClosedTab:noop,
 saveWebsitePage:noop,showTab:noop,toggleHark:noop,updateGroup:noop});
const p={tabs:[{id:1,pinned:true},{id:2},{id:3,groupId:'g'},{id:4,groupId:'g'}],groups:[{id:'g'}],split:{ids:[3,4],rtl:false},activeId:4};
handlers['pin-tab'](p,4,true);
assert.deepEqual(p.tabs.map(t=>[t.id,!!t.pinned,t.groupId||null]),[[1,true,null],[3,true,null],[4,true,null],[2,false,null]],'both halves pinned, together');
handlers['pin-tab'](p,3,false);
assert(p.tabs.filter(t=>[3,4].includes(t.id)).every(t=>!t.pinned),'unpinning one half unpins both');
const i3=p.tabs.findIndex(t=>t.id===3);assert.equal(p.tabs[i3+1].id,4,'the pair stays side by side');
p.split=null;handlers['pin-tab'](p,2,true);assert.equal(p.tabs.find(t=>t.id===3).pinned,false,'no split: only that tab');
const menus=fs.readFileSync(path.join(__dirname,'..','electron','context-menus.js'),'utf8');
assert(menus.includes("p.split?.ids.includes(tab.id)&&p.split.ids.includes(t.id)"),'the pin shortcut pins both halves too');
console.log('PASS split pin: pinning one half of a split pins the pair.');
