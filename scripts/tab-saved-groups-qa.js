'use strict';
// Tabs+: "Save group" in a group's menu stores its name, colour and pages (saved sessions, JSON store); tab search lists
// saved groups to reopen or delete.
const assert=require('node:assert/strict');
const S=require('../electron/saved-sessions.js');
const win={activeId:2,groups:[{id:'g1',name:'Work',color:'blue'},{id:'g2',name:'Other',color:'red'}],tabs:[{id:1,url:'https://a.test/',groupId:'g1'},{id:2,url:'https://b.test/',groupId:'g1'},{id:3,url:'https://c.test/',groupId:'g2'}]};
const snap=S.snapshot(win,{groupId:'g1',allowedUrl:()=>true});
assert.deepEqual(snap.groups.map(g=>g.id),['g1'],'only the saved group is kept');assert.equal(snap.tabs.length,2);
const sum=S.summary({id:'s1',name:'Work',savedAt:1,window:snap});
assert.equal(sum.savedGroup,true);assert.equal(sum.color,'blue');assert.equal(sum.groups,1);
assert.equal(S.summary({id:'s2',name:'All',savedAt:1,window:S.snapshot(win,{allowedUrl:()=>true})}).savedGroup,undefined,'a whole window is not a saved group');
const mg=require('./ui-source.js').partSource('app-managers.js'),tb=require('./ui-source.js').partSource('app-toolbar.js'),ev=require('./ui-source.js').partSource('app-events.js');
assert(mg.includes("row('save','groupSave','save')")&&mg.includes("if(action==='save'){void saveGroupSession(id);return}"),'Save group in the group menu');
assert(tb.includes('function fillSavedGroups')&&tb.includes('s.savedGroup'),'tab search lists saved groups');
assert(ev.includes('api.sessionOpen(savedOpen.dataset.savedGroupOpen)')&&ev.includes('api.sessionDelete(savedDelete.dataset.savedGroupDelete)'),'open / delete');
const i18n=require('../ui/i18n.js');for(const k of ['groupSave','tabSavedGroups','tabSavedGroupDelete'])for(const l of ['ar','en'])assert(i18n.translations[l][k]);
// The saved-groups shortcut and tab search reuse the same menu wrapper. A delayed response may only
// populate the particular list that existed at the time of its request, even after a close and reopen.
const vm=require('node:vm'),pending=[],insertions=[];
let current={insertAdjacentHTML:(_where,html)=>insertions.push(['first',html])};
const menu={hidden:false,querySelector:()=>current};
const start=tb.indexOf('async function fillSavedGroups('),end=tb.indexOf('// One «active row»',start);
assert(start>=0&&end>start,'the test runs the actual renderer function');
const sandbox={api:{sessionsList:()=>new Promise(resolve=>pending.push(resolve))},esc:String,t:key=>key,
 KinanIcons:{svg:()=>''},filterTabSearch(){}};
vm.runInNewContext(tb.slice(start,end),sandbox);
(async()=>{
 const first=sandbox.fillSavedGroups(menu);
 menu.hidden=true;
 current={insertAdjacentHTML:(_where,html)=>insertions.push(['second',html])};
 menu.hidden=false;
 const second=sandbox.fillSavedGroups(menu);
 pending[1]([{savedGroup:true,name:'new',id:'new',tabs:1}]);await second;
 pending[0]([{savedGroup:true,name:'old',id:'old',tabs:1}]);await first;
 assert.equal(insertions.length,1,'only the current menu is populated');
 assert.equal(insertions[0][0],'second');
 assert.match(insertions[0][1],/data-saved-group-open="new"/);
 console.log('PASS saved tab groups: save, reopen/delete and ignore delayed results after closing the menu.');
})().catch(error=>{console.error(error);process.exitCode=1});
