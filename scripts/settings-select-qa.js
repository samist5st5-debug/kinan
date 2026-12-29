'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const listeners=new Map();
const document={body:{},addEventListener(name,fn,capture){
  assert.equal(capture,true);
  assert(!listeners.has(name));
  listeners.set(name,fn);
}};
class Select {}
const box={scrollHeight:600,clientHeight:300,scrollTop:0,getBoundingClientRect:()=>({bottom:350})};
const target=Object.assign(new Select(),{parentElement:box,options:Array(12),getBoundingClientRect:()=>({bottom:270})});
const source=fs.readFileSync(path.join(__dirname,'../ui/settings/03-core-select.js'),'utf8');
vm.runInNewContext(source,{document,HTMLSelectElement:Select,innerHeight:300,getComputedStyle:()=>({overflowY:'auto'})});
assert.equal(listeners.size,2);
const down=listeners.get('mousedown'),key=listeners.get('keydown');
down({target,button:1});key({target,key:'ArrowDown'});
assert.equal(box.scrollTop,0);
down({target,button:0});assert.equal(box.scrollTop,300);
box.scrollTop=0;target.disabled=true;key({target,key:'Enter'});assert.equal(box.scrollTop,0);
target.disabled=false;target.options=[];
key({target,key:'Enter'});assert.equal(box.scrollTop,0);
target.options=[1];key({target,key:'ArrowDown',altKey:true});assert.equal(box.scrollTop,36);
console.log('PASS settings select mouse, keyboard, disabled and viewport limits');
