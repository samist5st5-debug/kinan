'use strict';
const {appSource}=require('./ui-source.js');
// Tab sleeping: on by default (30 minutes), which tabs may sleep, waking on selection, and the wiring.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const T=require('../electron/tab-sleep.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
assert.equal(T.normalizeMinutes(undefined),30,'memory saver is on by default');assert.equal(T.normalizeMinutes(0),0,'an explicit 0 turns it off');assert.equal(T.normalizeMinutes(5),5,'short interval requires an explicit choice');assert.equal(T.normalizeMinutes(45),0);assert.equal(T.normalizeMinutes(60),60);
const now=10_000_000,old=now-61*60000,view={};
const tabs=[
 {id:1,view,lastActiveAt:old},                       // eligible
 {id:2,view,lastActiveAt:old},                       // active
 {id:3,view,lastActiveAt:old,pinned:true},
 {id:4,view,lastActiveAt:old,loading:true},
 {id:5,view,lastActiveAt:old,showingError:true},
 {id:6,view,lastActiveAt:old,reader:{url:'x'}},
 {id:7,view:null,lastActiveAt:old},                  // already unloaded / internal page
 {id:8,view,lastActiveAt:old,sleeping:true},
 {id:9,view,lastActiveAt:now-10*60000},              // recently used
 {id:10,view}];                                      // never shown: no timestamp
assert.deepEqual(T.candidates(tabs,{activeId:2,now,minutes:60}).map(t=>t.id),[1]);
assert.deepEqual(T.candidates(tabs,{activeId:2,now,minutes:5}).map(t=>t.id),[1,9],'short interval retains the existing exclusions');
assert.deepEqual(T.candidates(tabs,{activeId:2,now,minutes:0}),[],'nothing sleeps while off');
assert.deepEqual(T.candidates(tabs,{activeId:2,now,minutes:180}),[],'not idle long enough');
new Function('return '+T.UNSAVED_INPUT_CHECK);
const quickKeep=new Function('document','return '+T.QUICK_KEEP_CHECK);
assert(quickKeep({pictureInPictureElement:{}}),'picture in picture stays awake');
assert(quickKeep({querySelectorAll:()=>[{paused:false,ended:false}]}),'playing media stays awake even when muted');
assert(!quickKeep({querySelectorAll:()=>[]}), 'an idle page with no input may sleep');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),app=appSource(),kx=read('ui/kinan-experience.js');
assert(main.includes("if(target?.sleeping){target.sleeping=false;if(!target.view&&!localPage(target.url))attachView(p,target,target.url)}"),'selecting a sleeping tab loads it');
assert(main.includes("if(wc.isCurrentlyAudible?.()||p.fullscreenTabId===t.id)continue;"),'tabs playing sound stay awake');
assert(main.includes("if(unsaved||!ownsPage(p,t,wc)||t.id===p.activeId)continue;"),'typed text keeps a tab awake; check failures count as typed text');
assert(main.includes("const minutes=TAB_SLEEP.normalizeMinutes(store.tabSleepMinutes);if(!minutes||tabSleepRunning)return;"),'off = no work');
assert(main.includes("key==='tabSleepMinutes'&&TAB_SLEEP.CHOICES.includes(value)"),'setting validated');
assert(app.includes("(tab.sleeping?'is-sleeping ':'')")&&kx.includes('data-kx-performance="tabSleepMinutes"'));
// The sleeping mark (owner 2026-12-24, option B): a small crescent mostly outside the favicon, no plate or ring, a quiet
// text tone, and the favicon cut around it by a mask (the gap shows the tile's own background in every theme and strip).
const anatomy=read('ui/tab-anatomy.css');
assert(app.includes(`'<span class="tab-sleep-mark" aria-hidden="true">'+KinanIcons.svg('moon')`),'the sleep mark draws the moon');
assert(/"moon":\["[^"]+", 1, 1,/.test(read('ui/kinan-icons.js')),'moon is a filled icon that mirrors in RTL');
const markRule=(anatomy.match(/body \.tabstrip #tabs#tabs \.tab \.tab-sleep-mark\{([^}]*)\}/)||[])[1]||'';
const vars=(anatomy.match(/body \.tabstrip #tabs#tabs \.tab \.tab-symbol\{(--sleep-[^}]*)\}/)||[])[1]||'';
assert(markRule&&!/background|box-shadow|border|accent/.test(markRule),'no plate, ring or accent colour on the sleep mark');
assert(/color:color-mix\(in oklch,var\(--text\) 60%,var\(--surface\)\)/.test(markRule),'quiet text tone');
const px=k=>Number((vars.match(new RegExp('--sleep-'+k+':([0-9.]+)px'))||[])[1]);
assert(px('moon')<=8&&px('out')>=px('moon')/2,'moon at most 8px and mostly outside the favicon');
assert(px('cut')>=1&&px('cut')<=1.5,'a thin 1-1.5px cut');
assert(/:has\(>\.tab-sleep-mark\)>\.tab-mark\{[^}]*mask-image:radial-gradient/.test(anatomy),'favicon cut by a mask, not a fixed colour');
console.log('OK tab sleeping: on by default (30 min), safe candidates only, wakes on selection, settings option, small crescent mark.');
