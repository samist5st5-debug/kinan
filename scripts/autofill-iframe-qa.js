'use strict';
// Audit 2026-12-06: autofill never reached fields inside iframes (a sign-in or card form embedded in a page). The
// request came from the frame, but main matched saved data against the TOP page's origin and answered the top frame.
// Now the frame that asked is matched by its own origin, and suggestions and values go to that frame only; a frame
// that navigated away, another frame, or the top page cannot take the values. Run: node scripts/autofill-iframe-qa.js
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const A=require('../electron/vault/autofill-policy.js'),VAULT=require('../electron/vault/secure-vault.js');
const listeners={},top=[],asked=[],saveOffers=[];
const owner={p:{private:false,activeId:1,win:{isDestroyed:()=>false,webContents:{send:(channel,payload)=>{if(channel==='kinan:autofill-save-candidate')saveOffers.push(payload)}}}},tab:{id:1}};
const entries=[VAULT.normalizeEntry({category:'password',origin:'https://login.bank.example',username:'sami',password:'frame-pw'}),
 VAULT.normalizeEntry({category:'password',origin:'https://shop.example',username:'top',password:'top-pw'})];
const sender=Object.assign(new EventEmitter(),{getURL:()=>'https://shop.example/checkout',send:(...a)=>top.push(a)});
const frame=(url,pid=4,rid=9)=>{const got=[];return {url,processId:pid,routingId:rid,got,send:(...a)=>got.push(a),isDestroyed:()=>false}};
require('./page-channels-harness.js')(listeners,{store:{},findPageOwner:s=>s===sender?owner:null,
 matchingVault:(origin,kind)=>{asked.push(origin);return entries.filter(e=>e.category===kind&&A.sameSite(e.origin,origin))},
 vaultEntries:()=>entries,saveVault:()=>true});
const on=(name,payload,senderFrame)=>listeners['kinan:'+name]({sender,senderFrame},payload);
// 1. A password field inside the bank's sign-in iframe: matched by the iframe's origin, answered in the iframe.
const bank=frame('https://login.bank.example/embed');
on('page-autofill-request',{category:'password',field:'username',requestId:'r1'},bank);
assert.deepEqual(asked,['https://login.bank.example'],'matched against the frame\'s own origin, not the top page');
const sug=bank.got.find(m=>m[0]==='kinan:page-autofill-choice');
assert.ok(sug&&listeners.picker.length===1,'the picker shows one entry');
assert.equal(top.length,0,'the top page gets nothing');
// 2. Another frame (or the top page) cannot pick the frame's offer.
const other=frame('https://login.bank.example/embed',4,10);
on('page-autofill-select',{requestId:'r1',token:sug[1].token},other);
assert.equal(other.got.length,0,'a different frame cannot take the values');
on('page-autofill-select',{requestId:'r1',token:sug[1].token});
assert.equal(top.length,0,'the top page cannot take the values');
// 3. The same frame picks it: values go to that frame only.
on('page-autofill-select',{requestId:'r1',token:sug[1].token},bank);
const data=bank.got.find(m=>m[0]==='kinan:page-autofill-data');
assert.ok(data&&data[1].values.password==='frame-pw','the frame is filled with its own site\'s login');
assert.equal(top.length,0);
// 4. A frame that navigated to another origin between offer and pick gets nothing.
asked.length=0;const moving=frame('https://login.bank.example/embed',5,1);
on('page-autofill-request',{category:'password',field:'username',requestId:'r2'},moving);
const s2=moving.got.find(m=>m[0]==='kinan:page-autofill-choice');moving.url='https://evil.example/';moving.got.length=0;
on('page-autofill-select',{requestId:'r2',token:s2[1].token},moving);
assert.equal(moving.got.length,0,'navigated frame gets no values');
// 5. An opaque frame (about:blank, srcdoc, sandboxed) gets nothing.
asked.length=0;const blank=frame('about:srcdoc',6,1);
on('page-autofill-request',{category:'password',field:'username',requestId:'r3'},blank);
assert.equal(blank.got.length+asked.length+top.length,0,'no origin, no autofill');
// 6. The top page itself still works as before.
asked.length=0;on('page-autofill-request',{category:'password',field:'username',requestId:'r4'});
assert.deepEqual(asked,['https://shop.example']);assert.ok(top.some(m=>m[0]==='kinan:page-autofill-choice'));
const loginFrame={...frame('https://login.bank.example/embed',7,3),parent:{}};
on('page-form-candidate',{category:'password',origin:'https://login.bank.example',values:{username:'fixture-account',password:'fixture-only'}},loginFrame);
on('page-login-outcome',{formPresent:false,inPlace:true},loginFrame);
assert.equal(saveOffers.length,1,'a successful in-place iframe sign-in produces its own save confirmation');
assert.equal(saveOffers[0].origin,'https://login.bank.example');
// A normal same-origin embedded sign-in can change its renderer document and still be confirmed.
const host={frameTreeNodeId:10,frameToken:'top-document',url:'https://shop.example/checkout'};
sender.mainFrame=host;
const old={...frame('https://login.bank.example/embed',8,1),frameTreeNodeId:11,parent:host};
host.framesInSubtree=[host,old];
on('page-login-username',{origin:'https://login.bank.example',username:'same-frame-account'},old);
on('page-form-candidate',{category:'password',origin:'https://login.bank.example',values:{password:'fixture-only-2'}},old);
const next={...frame('https://login.bank.example/welcome',9,2),frameTreeNodeId:11,parent:host};
host.framesInSubtree=[host,next];
sender.emit('did-frame-navigate',{},next.url,200,'OK',false,9,2);
assert.equal(next.got.length,0,'waits until the committed frame loads');
sender.emit('did-frame-finish-load',{},false,9,2);
const check=next.got.find(m=>m[0]==='kinan:page-login-check');
assert.ok(check?.[1],'the check is sent to the new document of the same frame');
assert.equal(saveOffers.length,1,'navigation by itself does not produce a save offer');
on('page-login-outcome',{formPresent:false,inPlace:false,check:check[1]},next);
assert.equal(saveOffers.length,2);
assert.equal(owner.p.autofillCandidates.get(saveOffers[1].token).entry.username,'same-frame-account');
assert.equal(sender.listenerCount('did-frame-finish-load'),0,'proof listener is removed after a result');

// A frame can keep its routing IDs and origin while the document changes.
{
 const field={...frame('https://login.bank.example/embed',15,22),frameToken:'document-a'};
 const request=id=>{
  on('page-autofill-request',{category:'password',field:'username',requestId:id},field);
  return {requestId:id,token:field.got.at(-1)[1].token};
 };
 const old=request('old-document');
 field.frameToken='document-b';
 on('page-autofill-select',old,field);
 assert(!field.got.some(([name])=>name==='kinan:page-autofill-data'),'replaced document cannot use an old offer');
 const stale=request('old-field');
 on('page-autofill-request',{category:'password',requestId:'generate',generate:true},field);
 on('page-autofill-select',stale,field);
 assert(!field.got.some(([name])=>name==='kinan:page-autofill-data'),'password generation replaces saved suggestions');
 const fresh=request('new-field');
 on('page-autofill-select',fresh,field);
 on('page-autofill-select',fresh,field);
 assert.equal(field.got.filter(([name])=>name==='kinan:page-autofill-data').length,1);
}
console.log('PASS autofill iframe: a frame is matched by its own origin and only it gets the suggestions and values.');
