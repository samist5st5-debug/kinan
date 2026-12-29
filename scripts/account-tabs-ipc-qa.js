'use strict';
// Behaviour of the account tabs IPC module on its own (moved out of main.js): the add-account / group-item / new-tab menus
// are built only for valid tabs, list the accounts that are free, respect the group limit, and private windows get nothing.
const assert=require('node:assert/strict');
const {registerAccountTabsIpc}=require('../electron/account-tabs-ipc.js');
const ACC=require('../electron/accounts.js');
(async()=>{
 const channels={},events=[];let menus=[];
 const store={accounts:[{id:'aaaaaaaaaaa1',name:'Work',color:ACC.COLORS[0]},{id:'aaaaaaaaaaa2',name:'Home',color:ACC.COLORS[1]}],newTabMode:'google'};
 registerAccountTabsIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,searchHome:()=>'https://g.example/',HOME:'kinan://home',
  addAccountToTab:(p,id,key)=>{events.push('add:'+id+':'+key);return true},closeSiteGroup:(p,id)=>events.push('closegroup:'+id),closeTab:(p,id)=>events.push('close:'+id),detachSiteTab:(p,id)=>events.push('detach:'+id),
  nativeText:x=>x,newTab:(p,url,pin,account)=>events.push('tab:'+url+':'+account),popupNativeMenu:async(p,items)=>{menus.push(items)},safeWebURL:u=>/^https?:/.test(u)});
 assert.deepEqual(Object.keys(channels).sort(),['account-add-to-tab','account-detach','account-menu','close-site-group'],'only the channels with a UI caller (the tab menu adds the account picked in it; the mini tab menu goes through account-menu, the row button and the command bar through account-detach)');
 const p={private:false,tabs:[{id:1,url:'https://a.example',pinned:false},{id:2,url:'kinan://home',pinned:false},{id:3,url:'https://p.example',pinned:true}]};
 channels['close-site-group'](p,1);p.tabs.push({id:4,url:'https://a.example',pinned:false,siteGroup:'g'});assert.equal(channels['account-menu'](p,'group-item',4),true);for(const item of menus.at(-1))item.click();assert.deepEqual(events,['closegroup:1','close:4','detach:4'],'the group item menu closes or detaches one account');p.tabs.pop();
 assert.equal(channels['account-menu']({...p,private:true},'new-tab',1),false);assert.equal(channels['account-menu'](p,'bogus',1),false);assert.equal(channels['account-menu'](p,'add-account',99),false,'an unknown tab gets no menu');
 assert.equal(channels['account-menu'](p,'add-account',2),false,'a local page cannot join an account');assert.equal(channels['account-menu'](p,'add-account',3),false,'a pinned tab cannot join an account');
 assert.equal(channels['account-menu'](p,'add-account',1),true);const add=menus.at(-1).map(i=>i.label).filter(Boolean);assert(add.includes('Work')&&add.includes('Home')&&!add.includes('accountsMain'),'every free account is offered, not the one the tab is already on');
 menus.at(-1).find(i=>i.label==='Work').click();assert.equal(events.at(-1),'add:1:aaaaaaaaaaa1');
 assert.equal(channels['account-menu'](p,'group-item',1),false,'a tab outside a site group has no group menu');
 events.length=0;assert.equal(channels['account-menu'](p,'new-tab',1),true);const nt=menus.at(-1);nt.find(i=>i.label==='Home').click();nt.find(i=>i.label==='accountsMain').click();assert.deepEqual(events,['tab:https://g.example/:aaaaaaaaaaa2','tab:https://g.example/:undefined']);
 store.newTabMode='kinan';events.length=0;channels['account-menu'](p,'new-tab',1);menus.at(-1).find(i=>i.label==='Work').click();assert.deepEqual(events,['tab:kinan://home:aaaaaaaaaaa1'],'the new-tab choice decides the page');
 {const q={...p,tabs:[{id:7,url:'https://q.example',pinned:false},{id:8,url:'kinan://home',pinned:false},{id:9,url:'https://r.example',pinned:true}]};
  assert.equal(channels['account-add-to-tab'](q,7,'nope'),false,'an unknown account is refused');assert.equal(channels['account-add-to-tab'](q,8,'aaaaaaaaaaa1'),false,'a local page cannot join');assert.equal(channels['account-add-to-tab'](q,9,'aaaaaaaaaaa1'),false,'a pinned tab cannot join');assert.equal(channels['account-add-to-tab'](q,99,'aaaaaaaaaaa1'),false,'an unknown tab is refused');assert.equal(channels['account-add-to-tab'](q,7,7),false,'a key must be text');
  events.length=0;assert.equal(channels['account-add-to-tab'](q,7,'aaaaaaaaaaa1'),true);assert.deepEqual(events,['add:7:aaaaaaaaaaa1'],'a free account is added to the tab');}
 store.accounts=[];channels['account-menu'](p,'new-tab',1);assert(menus.at(-1).some(i=>i.label==='accountMenuNone'),'no accounts says so');
 console.log('PASS account tabs IPC module: four channels, account key checked, menus only for valid tabs, free accounts offered, new-tab follows the page choice, private windows refused.');
})().catch(error=>{console.error(error);process.exitCode=1});
