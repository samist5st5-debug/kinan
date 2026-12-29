'use strict';
// Sensitive suggestions are only offered on HTTPS pages.
const assert=require('node:assert/strict');
const harness=require('./page-channels-harness.js');
const card={id:'c1',category:'payment',cardNumber:'4111111111111111',title:'Visa'},contact={id:'k1',category:'contact',email:'a@b.example',title:'Me'};
function offers(url,category,field){
 const listeners={},sent=[];
 const sender={id:1,getURL:()=>url,send:(c,v)=>sent.push(v)};
 const tab={id:5},p={private:false,activeId:5};
 harness(listeners,{store:{},findPageOwner:s=>s===sender?{p,tab}:null,matchingVault:(o,c)=>[card,contact].filter(e=>e.category===c)});
 listeners['kinan:page-autofill-request']({sender},{category,field,requestId:'r1'});
 return sent.length?listeners.picker.length:-1;
}
assert.equal(offers('https://shop.example/pay','payment','cardNumber'),1,'card offered on https');
assert.equal(offers('http://shop.example/pay','payment','cardNumber'),-1,'card never offered on http');
assert.equal(offers('http://shop.example/pay','travel','passportNumber'),-1,'travel never offered on http');
assert.equal(offers('http://shop.example/form','contact','email'),-1,'contact is never offered on http');
assert.equal(offers('http://shop.example/form','password','username'),-1,'the password suggestion channel is not used on http');
assert.equal(offers('https://shop.example/form','contact','email'),1,'contact is offered on https');
console.log('PASS autofill https: sensitive data only on HTTPS pages.');
