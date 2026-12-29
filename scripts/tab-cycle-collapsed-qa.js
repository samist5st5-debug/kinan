'use strict';
// Stress (tabs): Ctrl+Tab / Ctrl+Shift+Tab skip the tabs inside a collapsed group (Chrome behaviour); before, the
// shortcut selected a tab the strip was hiding.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','electron','tabs-controller.js'),'utf8');
const body=src.slice(src.indexOf('function activateRelativeTab'),src.indexOf('function newTab'));
const activateRelativeTab=new Function('showTab',body+';return activateRelativeTab')(()=>{});
const make=()=>({activeId:1,groups:[{id:'g',collapsed:true}],tabs:[{id:1},{id:2,groupId:'g'},{id:3,groupId:'g'},{id:4}]});
let p=make();activateRelativeTab(p,1);assert.equal(p.activeId,4,'next skips the collapsed group');
activateRelativeTab(p,1);assert.equal(p.activeId,1,'wraps around');
activateRelativeTab(p,-1);assert.equal(p.activeId,4,'previous skips it too');
p=make();p.groups[0].collapsed=false;activateRelativeTab(p,1);assert.equal(p.activeId,2,'an open group is visited');
p=make();p.activeId=2;activateRelativeTab(p,1);assert.equal(p.activeId,4,'leaving a hidden active tab works');
p={activeId:1,groups:[{id:'g',collapsed:true}],tabs:[{id:1},{id:2,groupId:'g'}]};activateRelativeTab(p,1);assert.equal(p.activeId,1,'nothing else to visit');
console.log('PASS tab cycling: Ctrl+Tab skips tabs inside a collapsed group.');
