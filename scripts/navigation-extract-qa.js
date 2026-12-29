'use strict';
/* Audit B-ش4 (navigation): the duplicate-group edge walk was extracted unchanged from targetIndex.
   This check pins the event order and the success/failure result of traverse() with a fake history:
   one gesture lands on the far edge of a duplicate group, and a destroyed page, a bad direction or
   no different page fails without any navigation call. No navigation decision or site policy changes. */
const assert=require('node:assert/strict');
const {targetIndex,traverse}=require('../electron/navigation.js');
function fakePage(urls,active,events){
 return{isDestroyed:()=>false,navigationHistory:{
  getAllEntries:()=>{events.push('entries');return urls.map(url=>({url}))},
  getActiveIndex:()=>{events.push('active');return active},
  goToIndex:index=>{events.push('go:'+index)}
 }};
}
// Back over a duplicate group: entries a b b c, active c -> land on the first b (far edge).
let events=[];
assert.equal(traverse(fakePage(['a','b','b','c'],3,events),-1),true);
assert.deepEqual(events,['entries','active','go:1'],'back lands on the far edge, in order');
// Forward over a duplicate group: active a -> land on the last b.
events=[];
assert.equal(traverse(fakePage(['a','b','b','c'],0,events),1),true);
assert.deepEqual(events,['entries','active','go:2'],'forward lands on the far edge, in order');
// Same-URL run at the current page is skipped to a different page.
events=[];
assert.equal(traverse(fakePage(['a','b','b','b'],3,events),-1),true);
assert.deepEqual(events,['entries','active','go:0'],'scripted duplicates of the current page are skipped');
// Failures: no navigation call is made.
for(const [label,page,direction] of [
 ['destroyed page',{isDestroyed:()=>true,navigationHistory:{}},-1],
 ['missing page',null,-1],
 ['bad direction',fakePage(['a','b'],1,events=[]),0],
 ['only duplicates behind',fakePage(['a','a','a'],2,events=[]),-1],
 ['nothing ahead',fakePage(['a','b'],1,events=[]),1]
]){
 events=[];
 assert.equal(traverse(page,direction),false,label+' fails');
 assert(!events.some(event=>event.startsWith('go:')),label+' makes no navigation call');
}
assert.equal(targetIndex(null,-1),-1);
assert.equal(targetIndex({getAllEntries:()=>{throw Error('gone')},getActiveIndex:()=>0},-1),-1,'a throwing history fails closed');
console.log('PASS navigation extract: duplicate-group edge order pinned, success and failure results unchanged.');
