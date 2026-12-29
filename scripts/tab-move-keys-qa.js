'use strict';
// Stress (tabs): Ctrl+Shift+PageUp/PageDown ("move tab left/right") follow the screen. In Arabic the strip reads right
// to left, so "left" moved the tab to the right; a tab at the edge of its group bounced back inside it (now it leaves
// the group, as in Chrome); a pinned tab stays among pinned tabs.
const assert=require('node:assert/strict');
const {createContextMenus}=require('../electron/context-menus.js');
const {arrange}=require('../electron/tab-groups.js');
let store={language:'en'};
const {runCommand}=createContextMenus({getStore:()=>store,notify:p=>arrange(p),showTab(){},nativeText:k=>k});
const make=()=>({tabs:[{id:1,pinned:true},{id:2},{id:3,groupId:'g'},{id:4,groupId:'g'},{id:5}],groups:[{id:'g'}],activeId:2});
const ids=p=>p.tabs.map(t=>t.id+(t.groupId?'g':''));
let p=make();runCommand(p,'moveTabRight',2);assert.deepEqual(ids(p),['1','3g','4g','2','5'],'English: right is the next tab (past the group)');
p=make();assert.equal(runCommand(p,'moveTabLeft',2),false,'an unpinned tab does not move among the pinned ones');
p=make();runCommand(p,'moveTabRight',4);assert.deepEqual(ids(p),['1','2','3g','4','5'],'the last tab of a group leaves it to the right');
p=make();runCommand(p,'moveTabLeft',3);assert.deepEqual(ids(p),['1','2','3','4g','5'],'the first tab of a group leaves it to the left');
p=make();runCommand(p,'moveTabRight',3);assert.deepEqual(ids(p),['1','2','4g','3g','5'],'inside a group it moves within the group');
store={language:'ar'};
p=make();assert.equal(runCommand(p,'moveTabLeft',5),false,'Arabic: left from the last (leftmost) tab does nothing');
p=make();runCommand(p,'moveTabRight',5);assert.deepEqual(ids(p),['1','2','5','3g','4g'],'Arabic: right passes the whole group');
p=make();runCommand(p,'moveTabLeft',2);assert.deepEqual(ids(p),['1','3g','4g','2','5'],'Arabic: left is the next tab on a right-to-left strip');
store={language:'en'};p=make();runCommand(p,'moveTabLeft',5);assert.deepEqual(ids(p),['1','2','5','3g','4g'],'English: left passes the whole group');
console.log('PASS move tab keys: screen direction in Arabic, group edges and pinned tabs.');
