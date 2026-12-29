'use strict';
// Stress (tabs): the other pane of a split is on screen, so tab sleep must never unload it (it went blank after the
// sleep timer while the person was using the first pane).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const TAB_SLEEP=require('../electron/tab-sleep.js');
const old=Date.now()-3*3600000,tab=id=>({id,view:{},lastActiveAt:old});
const tabs=[tab(1),tab(2),tab(3)];
assert.deepEqual(TAB_SLEEP.candidates(tabs,{activeId:1,minutes:30}).map(t=>t.id),[2,3]);
assert.deepEqual(TAB_SLEEP.candidates(tabs,{activeId:1,minutes:30,keepIds:[1,2]}).map(t=>t.id),[3],'the visible split pane stays awake');
const src=fs.readFileSync(path.join(__dirname,'..','electron','reader-sleep-controller.js'),'utf8');
assert.match(src,/keepIds:p\.split\?\.ids\.includes\(p\.activeId\)\?p\.split\.ids:\[\]/,'the controller passes the split pair');
console.log('PASS tab sleep: the other pane of a split never sleeps.');
