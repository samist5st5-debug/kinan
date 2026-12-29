'use strict';
// Stress (tabs): duplicating a pinned tab gives a pinned copy (it landed unpinned), and mute belongs to the tab: a
// sleeping tab can be muted and a woken page comes back muted (the new page view used to play sound again).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {registerWindowTabsIpc}=require('../electron/window-tabs-ipc.js');
const {pageState}=require('../electron/page-state.js');
const handlers={};let seq=10;
const newTab=(p,url)=>{const id=++seq;p.tabs.push({id,url});p.activeId=id;return id};
registerWindowTabsIpc({handle:(n,f)=>{handlers[n]=f},getStore:()=>({}),searchHome:()=>'https://www.google.com/',HOME:'kinan://home',
 activateRelativeTab(){},closeTab(){},createWindow(){},localPage:u=>/^kinan:/.test(u),navigate(){},newTab,notify(){},reloadWebsiteTab(){},
 resizeView(){},restoreClosedTab(){},saveWebsitePage(){},showTab(){},toggleHark(){},updateGroup(){}});
const p={tabs:[{id:1,url:'https://a.test/',pinned:true},{id:2,url:'https://b.test/'}],groups:[],activeId:2};
const copy=handlers['duplicate-tab'](p,1);
assert.deepEqual(p.tabs.map(t=>t.id),[1,copy,2],'the copy sits beside the source');
assert.equal(p.tabs[1].pinned,true,'a pinned tab duplicates as pinned');
assert.equal(handlers['mute-tab'](p,2,true),true,'a tab without a page view (asleep) can be muted');
assert.equal(p.tabs[2].muted,true);assert.equal(pageState(p.tabs[2]).muted,true,'the strip shows it muted while asleep');
let muted=null;p.tabs[2].view={webContents:{setAudioMuted:v=>{muted=v},isDestroyed:()=>false}};
handlers['mute-tab'](p,2,false);assert.equal(muted,false);assert.equal(p.tabs[2].muted,false);
// One tile, one speaker: a site group's accounts play in their own pages, so its mute covers all of them (muting only the
// shown one left the other account audible and the button looked broken).
const g={tabs:[{id:20,url:'https://c.test/',siteGroup:'g1'},{id:21,url:'https://c.test/',siteGroup:'g1'},{id:22,url:'https://d.test/'}],groups:[],activeId:20};
assert.equal(handlers['mute-tab'](g,21,true),true);assert.deepEqual(g.tabs.map(t=>!!t.muted),[true,true,false],'one tile mutes every account of its site');
handlers['mute-tab'](g,20,false);assert.deepEqual(g.tabs.map(t=>!!t.muted),[false,false,false],'and unmutes them together');
const ctrl=fs.readFileSync(path.join(__dirname,'..','electron','tabs-controller.js'),'utf8').replace(/\r\n/g,'\n');
assert(ctrl.includes('wc.setUserAgent(browserUserAgent);\n    if(t.muted)wc.setAudioMuted(true);'),'a new page view of a muted tab starts muted');
const menus=fs.readFileSync(path.join(__dirname,'..','electron','context-menus.js'),'utf8');
assert(menus.includes('item.pinned=!!tab.pinned')&&menus.includes('const targets=tab.siteGroup?p.tabs.filter(t=>t.siteGroup===tab.siteGroup):[tab],mute=!targets.every(t=>t.muted)'),'the shortcuts do the same, and a site group mutes its accounts together');
console.log('PASS tab duplicate/mute: pinned copies stay pinned; mute survives sleep.');
