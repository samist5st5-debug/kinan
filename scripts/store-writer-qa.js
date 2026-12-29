'use strict';
// Store writer: change, save, then tell; a failed save puts back every key the change touched (also nested),
// and nothing else; nobody is told about a change that was not saved. Node only.
const assert=require('node:assert/strict');
const {createStoreWriter}=require('../electron/store-writer.js');
let store={language:'ar',ui:{theme:'soft',look:{radius:'soft'}},history:[{url:'a'}],keep:1},disk=true,saves=0,soon=0,told=0;const changes=[];
const w=createStoreWriter({getStore:()=>store,persist:()=>{saves++;return disk},persistSoon:()=>soon++,onChange:k=>changes.push(k)});
// Saved: memory, one save, told once, changed keys reported.
let r=w.update({apply:s=>{s.language='en';s.ui.look.radius='round'},notify:()=>told++});
assert.deepEqual(r,{ok:true,changed:true});assert.equal(store.language,'en');assert.equal(store.ui.look.radius,'round');assert.equal(saves,1);assert.equal(told,1);assert.deepEqual(changes.at(-1),['language','ui']);
// Failed save: every touched key back (top level, nested, added, deleted), untouched keys left alone, nobody told.
const before=JSON.stringify(store);disk=false;
r=w.update({apply:s=>{s.language='fr';s.ui.theme='midnight';s.added=[1];delete s.keep;s.history.push({url:'b'})},notify:()=>told++});
assert.deepEqual(r,{ok:false,error:'saveFailed',rolledBack:true});assert.equal(JSON.stringify(store),before,'every touched key is restored');assert.equal(told,1,'nobody told about an unsaved change');assert(!('added' in store));
// Retry once the disk works.
disk=true;r=w.update({apply:s=>{s.language='fr'},notify:()=>told++});assert.equal(r.ok,true);assert.equal(store.language,'fr');assert.equal(told,2);
// A key only read is restored to the same value: reading never loses data.
disk=false;const big=store.history;r=w.update({apply:s=>{void s.history.length;s.language='xx'}});assert.equal(store.language,'fr');assert.deepEqual(store.history,big);disk=true;
// apply returning false: nothing saved, nothing told, nothing changed.
saves=0;r=w.update({apply:s=>{s.language='zz';return false},notify:()=>told++});assert.deepEqual(r,{ok:false,error:'unchanged'});assert.equal(store.language,'fr');assert.equal(saves,0);
// A throwing apply leaves the store as it was and rethrows.
assert.throws(()=>w.update({apply:s=>{s.language='bad';throw Error('boom')}}),/boom/);assert.equal(store.language,'fr');
// No-op change: saved but reported unchanged, onChange not called.
const n=changes.length;r=w.update({apply:s=>{s.language='fr'}});assert.deepEqual(r,{ok:true,changed:false});assert.equal(changes.length,n);
// Deferred (frequent, low value): persistSoon, no rollback, reply at once.
r=w.update({apply:s=>{s.history.push({url:'c'})},soon:true});assert.equal(r.deferred,true);assert.equal(soon,1);
// Nested updates are refused (one change, one save, one rollback).
assert.throws(()=>w.update({apply:()=>w.update({apply:()=>{}})}),/nested/);
// The store replaced by restore or reset is the one changed.
store={language:'ar'};r=w.update({apply:s=>{s.language='en'}});assert.equal(store.language,'en');
console.log('PASS store writer: save then tell, exact rollback of touched keys (nested, added, deleted), no notice on failure, retry, unchanged/deferred/nested cases, replaced store followed.');
