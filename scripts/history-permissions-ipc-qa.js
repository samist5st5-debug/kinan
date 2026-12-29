'use strict';
// Behaviour of the history and site-permission IPC module on its own (moved out of main.js): searches and periods, removing
// one visit or a selection, permission get/set/list/reset with the time of each choice, private windows refused,
// and the handlers follow a store that main replaced.
const assert=require('node:assert/strict');
const {registerHistoryPermissionsIpc,SITE_PERMISSION_KINDS}=require('../electron/history-permissions-ipc.js');
const channels={};let store,all=0,one=[];
const day=86400000,now=Date.now();
store={history:[{url:'https://a.example/x',title:'Alpha page',at:now-1000},{url:'https://b.example/y',title:'Beta',at:now-3*day},{url:'https://c.example/z',title:'Gamma',at:now-20*day}],sitePermissions:{}};
registerHistoryPermissionsIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,storeWriter:require('../electron/store-writer.js').createStoreWriter({getStore:()=>store,persist:()=>{return true}}),persist:()=>{return true},notify:p=>one.push(p),notifyAll:()=>{all++},safeWebURL:url=>/^https?:\/\//.test(url)});
const expected=['private-site-cookies','private-suggest','history-query','history-remove','history-remove-selected','history-forget','history-retention-get','history-retention-set','site-permission-get','site-permission-set','site-permissions-list','site-permissions-reset'];
assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the seven channels from before the move, history-forget, and the two retention channels');
const normal={private:false,id:'w'},priv={private:true};
// History: search (url or title), periods, private window sees nothing.
assert.equal(channels['history-query'](normal).length,3);
assert.deepEqual(channels['history-query'](normal,'ALPHA').map(h=>h.url),['https://a.example/x'],'case-insensitive search in the title');
assert.deepEqual(channels['history-query'](normal,'b.example').map(h=>h.url),['https://b.example/y'],'and in the address');
assert.equal(channels['history-query'](normal,'','today').length,1);assert.equal(channels['history-query'](normal,'','week').length,2);
assert.deepEqual(channels['history-query'](priv),[]);assert.equal(channels['history-query'](normal,'x'.repeat(500)).length,0,'a very long query is cut, not an error');
// Removing: one visit by url and time; a selection; the right window is told.
assert.equal(channels['history-remove'](priv,'https://a.example/x',store.history[0].at),false);
assert.equal(channels['history-remove'](normal,'https://a.example/x',999),false,'the time must match');
assert.equal(channels['history-remove'](normal,'https://a.example/x',store.history[0].at),true);assert.equal(store.history.length,2);assert.equal(all,1,'every window is told');
assert.equal(channels['history-remove-selected'](priv,[{url:'https://b.example/y',at:store.history[0].at}]),false);
assert.equal(channels['history-remove-selected'](normal,new Array(501).fill({url:'u',at:1})),false,'too many at once');
assert.equal(channels['history-remove-selected'](normal,[{url:store.history[0].url,at:store.history[0].at},{url:5,at:'x'},null]),true);assert.equal(store.history.length,1);assert.equal(all,2,'bulk removal also refreshes the shared history');assert.deepEqual(one,[]);
// Permissions: only known kinds and values on safe addresses; each choice is timed; default removes it.
assert.equal(channels['site-permission-set'](priv,'https://s.example/p','geolocation','allow'),false);
assert.equal(channels['site-permission-set'](normal,'https://s.example/p','teleport','allow'),false);assert.equal(channels['site-permission-set'](normal,'https://s.example/p','geolocation','maybe'),false);assert.equal(channels['site-permission-set'](normal,'javascript:1','geolocation','allow'),false);
assert.equal(channels['site-permission-set'](normal,'https://s.example/p','geolocation','allow'),true);assert.equal(channels['site-permission-set'](normal,'https://s.example/q','notifications','block'),true);
assert.equal(store.sitePermissions['https://s.example'].geolocation,'allow');assert(store.sitePermissionTimes['https://s.example'].geolocation>=now,'the time of the choice is kept');
assert.deepEqual(channels['site-permission-get'](normal,'https://s.example/anything'),{origin:'https://s.example',geolocation:'allow',notifications:'block'});assert.equal(channels['site-permission-get'](normal,'not a url'),null);assert.equal(channels['site-permission-get'](normal,'javascript:1'),null);
const list=channels['site-permissions-list'](normal);assert.deepEqual(list,[{origin:'https://s.example',permissions:{geolocation:'allow',notifications:'block'}}]);assert.deepEqual(channels['site-permissions-list'](priv),[]);
store.sitePermissions['https://t.example']={geolocation:'allow',hacked:'allow',notifications:'default'};assert.deepEqual(channels['site-permissions-list'](normal).find(x=>x.origin==='https://t.example').permissions,{geolocation:'allow'},'unknown kinds and non allow/block values are not listed');
assert.equal(channels['site-permission-set'](normal,'https://s.example/p','geolocation','default'),true);assert.equal(store.sitePermissions['https://s.example'].geolocation,undefined);assert.equal(store.sitePermissionTimes['https://s.example'].geolocation,undefined);
assert.equal(channels['site-permissions-reset'](priv,'https://s.example'),false);assert.equal(channels['site-permissions-reset'](normal,'https://nobody.example'),false);assert.equal(channels['site-permissions-reset'](normal,'https://s.example'),true);assert(!('https://s.example' in store.sitePermissions)&&!('https://s.example' in store.sitePermissionTimes));
assert(SITE_PERMISSION_KINDS.includes('popups')&&SITE_PERMISSION_KINDS.length===8);
store={history:[{url:'https://new.example/',title:'New',at:now}],sitePermissions:{}};assert.equal(channels['history-query'](normal).length,1,'the handlers follow a store main replaced');
console.log('PASS history and permissions IPC module: seven channels as before, search/periods, remove one or a selection (right windows told), permission kinds and values checked and timed, list and reset, private windows refused, replaced store followed.');

// history-forget (batch 3 suggestions): a page's every visit, or a search's every results page; private refused.
{
 store.history=[{url:'https://www.google.com/search?q=Kinan+browser',at:5},{url:'https://www.bing.com/search?q=kinan%20BROWSER',at:4},{url:'https://p.example/',at:3},{url:'https://p.example/',at:2},{url:'https://q.example/',at:1}];
 assert.equal(channels['history-forget'](priv,{kind:'history',url:'https://p.example/'}),false,'private windows change nothing');
 assert.equal(channels['history-forget'](normal,{kind:'history',url:'https://p.example/'}),true);assert.deepEqual(store.history.map(h=>h.at),[5,4,1],'every visit of the page');
 assert.equal(channels['history-forget'](normal,{kind:'search',query:'kinan browser'}),true);assert.deepEqual(store.history.map(h=>h.at),[1],'every results page of the words, any engine');
 assert.equal(channels['history-forget'](normal,{kind:'tab',url:'https://q.example/'}),false,'only history and search rows');
 assert.equal(channels['history-forget'](normal,{kind:'history',url:'file:///c'}),false);
 console.log('PASS history-forget: page and search suggestions removed from history, private refused.');
}

// «Keep local history» (feat/history-retention): the default keeps everything, a private window may
// read but not change it, and saving the choice prunes the store and hides what it would drop in queries.
{
 store.historyRetention='unlimited';
 store.history=[{url:'https://a.example/now',at:now},{url:'https://b.example/3days',at:now-3*day},{url:'https://c.example/20days',at:now-20*day}];
 assert.equal(channels['history-retention-get'](normal),'unlimited','the default keeps everything');
 assert.equal(channels['history-retention-get'](priv),'unlimited','a private window reads the default answer');
 assert.equal(channels['history-retention-set'](priv,'month'),false,'a private window cannot change a general setting');
 assert.equal(channels['history-retention-set'](normal,'nonsense'),true,'an unknown choice normalizes to the default, nothing new to save');
 assert.deepEqual(store.history.map(h=>h.url),['https://a.example/now','https://b.example/3days','https://c.example/20days'],'nothing dropped yet');
 assert.equal(channels['history-retention-set'](normal,'week'),true);assert.deepEqual(store.history.map(h=>h.url),['https://a.example/now','https://b.example/3days'],'saving the choice drops what is older than a week');
 assert.equal(channels['history-query'](normal).length,2,'the query hides what the choice would drop');
 assert.equal(channels['history-retention-set'](normal,'day'),true);assert.deepEqual(store.history.map(h=>h.url),['https://a.example/now'],'a shorter window drops more');
 assert.equal(channels['history-retention-set'](normal,'unlimited'),true);assert.deepEqual(store.history.map(h=>h.url),['https://a.example/now'],'back to keeping everything: what was dropped stays dropped');
 assert.equal(channels['history-query'](normal,'','today').length,1);assert.equal(channels['history-query'](normal,'','week').length,1,'periods still apply on top of the window');
 console.log('PASS history retention: default keeps everything, private refused, saving prunes the store and the queries.');
}