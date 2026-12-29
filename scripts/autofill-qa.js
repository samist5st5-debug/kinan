'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const A=require('../electron/vault/autofill-policy.js'),VAULT=require('../electron/vault/secure-vault.js');
const source=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
const listeners={},handlers={},sent=[],offers=[],notices=[];
const owner={p:{private:false,activeId:1,win:{webContents:{send:(...args)=>offers.push(args)}}},tab:{id:1}};
let currentURL='https://login.example.test/login',entries=[
 VAULT.normalizeEntry({category:'password',origin:'https://login.example.test',username:'Alice',password:' secret '}),
 VAULT.normalizeEntry({category:'password',origin:'http://login.example.test',username:'Wrong scheme',password:'wrong'}),
 VAULT.normalizeEntry({category:'password',origin:'https://login.example.test:8443',username:'Wrong port',password:'wrong'}),
 VAULT.normalizeEntry({category:'contact',fullName:'Test Person',email:'test@example.test'})];
const sender={getURL:()=>currentURL,send:(...args)=>sent.push(args)};
const context=vm.createContext({URL,Date,Map,Set,crypto,console,AUTOFILL:A,VAULT,store:{},profiles:new Map([[1,owner.p]]),
 ipcMain:{on:(id,fn)=>listeners[id]=fn,handle:(id,fn)=>handlers[id]=fn},findPageOwner:s=>s===sender?owner:null,findProfile:()=>owner.p,
 vaultEntries:()=>JSON.parse(JSON.stringify(entries)),saveVault:value=>{entries=JSON.parse(JSON.stringify(value));return true},notify:p=>notices.push(p),safeWebURL:value=>!!A.webOrigin(value)});
const matchStart=source.indexOf('function matchingVault('),matchEnd=source.indexOf('function state(',matchStart);
vm.runInContext(source.slice(matchStart,matchEnd),context);
require('./page-channels-harness.js')(listeners,context);context.guardChannels=require('../electron/channel-policy.js').guardChannels;context.fromTopFrame=()=>true;vm.runInContext(source.match(/^const handle=.*$/m)[0],context);
const request=payload=>listeners['kinan:page-autofill-request']({sender},payload);
request({category:'password',requestId:'one'});
assert.equal(listeners.picker.length,1,'Password suggestions require exact scheme/host/port');
assert(!JSON.stringify(sent).includes('secret'),'Suggestion lists never contain a password');
const suggestion=sent.at(-1)[1];
listeners['kinan:page-autofill-select']({sender},{requestId:'one',token:'forged'});
assert.equal(sent.length,1,'Unknown tokens cannot release secrets');
listeners['kinan:page-autofill-select']({sender},{requestId:'one',token:suggestion.token});
assert.equal(sent.at(-1)[1].values.password,' secret ');
assert(entries[0].lastUsedAt>0,'Usage timestamp is persisted with the actual decoded entries');
assert.equal(VAULT.normalizeEntry({origin:currentURL,password:' secret '}).password,' secret ','Password spaces are meaningful');
const count=sent.length;
listeners['kinan:page-autofill-select']({sender},{requestId:'one',token:suggestion.token});assert.equal(sent.length,count,'Offers are single-use');
request({category:'password',requestId:'two'});const stale=sent.at(-1)[1];
currentURL='https://other.example.test';
listeners['kinan:page-autofill-select']({sender},{requestId:'two',token:stale.token});assert.equal(sent.length,count+1,'Navigation invalidates offers');
owner.p.private=true;request({category:'contact',requestId:'private'});assert.equal(sent.length,count+2);assert.equal(sent.pop()[0],'kinan:page-autofill-choice','a saved contact requires selection, not automatic data release');owner.p.private=false;
context.store.autofillEnabled=false;request({category:'contact',requestId:'disabled'});assert.equal(sent.length,count+1);context.store.autofillEnabled=true;
currentURL='https://login.example.test';
// The save offer waits for the sign-in to succeed (the page reports its password boxes gone).
const candidate=(values,origin=currentURL)=>{listeners['kinan:page-form-candidate']({sender},{origin,category:'password',values});listeners['kinan:page-login-outcome']({sender},{formPresent:false,inPlace:true})};
candidate({username:'Alice',password:' secret '});assert.equal(offers.length,0,'Unchanged submissions do not prompt');
candidate({username:'Alice',password:'new secret'},'https://forged.example.test');assert.equal(offers.length,0,'Cannot save a secret for a forged origin');
candidate({username:'Alice',password:'new secret',cardNumber:'must not leak'});
assert.equal(offers.length,1);
const update=offers[0][1];assert.equal(update.existingId,entries[0].id);assert(!JSON.stringify(update).includes('new secret'));
assert(!JSON.stringify(update).includes('must not leak'),'Category fields cannot bleed across records');
require('../electron/vault/autofill-ipc.js').registerAutofillIpc({handle:vm.runInContext('handle',context),getStore:()=>context.store,notify:context.notify,persist:()=>true,profiles:context.profiles,saveVault:context.saveVault,vaultEntries:context.vaultEntries});
(async()=>{
const respond=(token,accept)=>handlers['kinan:autofill-save-response']({sender:{}},token,accept);
assert.equal(await respond('forged',true),false);assert(await respond(update.token,true));assert.equal(entries[0].password,'new secret');
candidate({username:'Bob',password:'discard'});const dismissed=offers.at(-1)[1];assert(await respond(dismissed.token,false));
const promptCount=offers.length;candidate({username:'Bob',password:'discard'});assert.equal(offers.length,promptCount,'Dismissed unchanged candidates do not nag');
candidate({username:'Bob',password:'changed'});owner.p.activeId=2;assert.equal(await respond(offers.at(-1)[1].token,true),false);owner.p.activeId=1;
assert.deepEqual(A.valuesFor('payment',{cardNumber:'1234',password:'exclude',cvv:'never'}),{cardNumber:'1234'});
assert(!A.label({category:'travel',passportNumber:'123456789',fullName:'Traveler'}).includes('123456789'),'Travel labels are masked');
console.log('PASS autofill: origin/owner/private checks, explicit single-use selection, scoped fields, readonly save/update, deduplication, exact password preservation.');
})().catch(e=>{console.error(e);process.exit(1)});
