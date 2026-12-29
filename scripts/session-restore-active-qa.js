'use strict';
// Audit 2026-12-06: session restore could activate the wrong tab. The saved activeIndex counted every saved tab, but
// restore first drops tabs it will not open (an address no longer allowed, the tab limit) and then used the old index
// on the shorter list; saving with a tab limit could also leave the active tab out. The active tab is now followed by
// identity through filtering and the limit. Run: node scripts/session-restore-active-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const S=require('../electron/saved-sessions.js');
const web=u=>/^https:\/\//.test(u)||u==='kinan://home';
const t=n=>({url:'https://site'+n+'.example/'});
// 1. A dropped tab before the active one: the same page is active after restore.
{const restore={activeIndex:3,tabs:[t(0),{url:'javascript:alert(1)'},t(2),t(3),t(4)]};
 const plan=S.restorePlan(restore,{limit:35,allowedUrl:web});
 assert.equal(plan.tabs[plan.activeIndex].url,'https://site3.example/','the previously active page is active');}
// 2. Restore limit smaller than the session, active tab inside it: unchanged; beyond it: the active tab is kept.
{const tabs=Array.from({length:15},(_,i)=>t(i));
 let plan=S.restorePlan({activeIndex:4,tabs},{limit:10,allowedUrl:web});assert.equal(plan.tabs.length,10);assert.equal(plan.tabs[plan.activeIndex].url,'https://site4.example/');
 plan=S.restorePlan({activeIndex:12,tabs},{limit:10,allowedUrl:web});assert.equal(plan.tabs.length,10);
 assert.equal(plan.tabs[plan.activeIndex].url,'https://site12.example/','an active tab beyond the limit is still restored and active');}
// 3. Saving: with a limit, the active tab is always part of what is saved, and its index points at it.
{const live=Array.from({length:30},(_,i)=>({id:100+i,...t(i)}));
 const saved=S.tabsToSave(live,100+25,20);
 assert.equal(saved.tabs.length,20);assert.equal(saved.tabs[saved.activeIndex].url,'https://site25.example/','the saved index points at the active tab');
 const plain=S.tabsToSave(live,100+3,20);assert.equal(plain.tabs[plain.activeIndex].url,'https://site3.example/');}
// 4. A named session (cleanWindow via snapshot/normalize) keeps its active tab when a tab is dropped.
{const win={activeId:9,groups:[],tabs:[{id:1,url:'file:///x'},{id:2,...t(2)},{id:9,...t(9)},{id:5,...t(5)}]};
 const snap=S.snapshot(win,{allowedUrl:web});assert.equal(snap.tabs[snap.activeIndex].url,'https://site9.example/');}
// 5. Production uses the shared plan (restore) and the shared save.
{const read=f=>fs.readFileSync(path.join(__dirname,'..','electron',f),'utf8');
 assert.ok(/SAVED_SESSIONS\.restorePlan\(/.test(read('window-controller.js')),'window restore uses restorePlan');
 assert.ok(/SAVED_SESSIONS\.tabsToSave\(/.test(read('main.js')),'session save uses tabsToSave');}
console.log('PASS session restore active tab: the previously active tab is the one activated, through dropped tabs and the tab limit.');
