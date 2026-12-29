'use strict';
// Saved form data (contact, address, card, travel): fields recognised by their own name / id / label /
// placeholder, the new fields, first + last name ↔ full name, and no duplicates across sites.
// Runs the real fieldMeta from page-preload.js and the real main-process handlers. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const A=require('../electron/vault/autofill-policy.js'),VAULT=require('../electron/vault/secure-vault.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

// Field recognition (the real fieldMeta).
const pre=read('electron/page-preload.js');
class Input{constructor(o={}){Object.assign(this,{type:'text',autocomplete:'',name:'',id:'',placeholder:'',disabled:false,readOnly:false,labels:[],aria:''},o)}getAttribute(k){return k==='aria-label'?this.aria:''}}
const ctx=vm.createContext({HTMLInputElement:Input,HTMLTextAreaElement:class{}});
const a=pre.indexOf('const CODE_FIELD='),b=pre.indexOf('\nfunction ',pre.indexOf('function fieldMeta(')+10);vm.runInContext(pre.slice(a,b),ctx);
const meta=o=>{const m=ctx.fieldMeta(new Input(o));return m?m.category+'.'+m.field:null};
const cases=[
 [{name:'first_name'},'contact.firstName'],[{name:'lname'},'contact.lastName'],[{name:'x3',labels:[{textContent:'الاسم الكامل:'}]},'contact.fullName'],
 [{name:'company'},'contact.organization'],[{name:'address',id:'f6'},'address.address'],[{name:'address2'},'address.address2'],
 [{name:'city',id:'f12'},'address.city'],[{name:'zip'},'address.postalCode'],[{placeholder:'المنطقة'},'address.region'],
 [{name:'country'},'address.country'],[{name:'cityTax'},null],[{name:'code'},null],[{placeholder:'الرمز'},null],
 [{autocomplete:'given-name'},'contact.firstName'],[{autocomplete:'postal-code'},'address.postalCode'],[{autocomplete:'address-level1'},'address.region'],
 [{type:'email',name:'mail'},'contact.email'],[{type:'tel',name:'x'},'contact.phone'],[{name:'cardnumber'},'payment.cardNumber']];
for(const [input,expected] of cases)assert.equal(meta(input),expected,JSON.stringify(input));

// Names: full name from parts, parts from the full name.
assert.deepEqual(A.fillValues('contact',{fullName:'Sami Ali Saad'}),{fullName:'Sami Ali Saad',firstName:'Sami',lastName:'Ali Saad'});
assert.deepEqual(A.fillValues('address',{firstName:'Sami',lastName:'Ali',city:'Riyadh'}),{firstName:'Sami',lastName:'Ali',city:'Riyadh',fullName:'Sami Ali'});
assert.deepEqual(A.fillValues('payment',{cardNumber:'4111'}),{cardNumber:'4111'});
const kept=VAULT.normalizeEntry({category:'address',postalCode:'12345',region:'الرياض',address2:'B5',firstName:'S',lastName:'A',organization:'I'});
for(const k of ['postalCode','region','address2','firstName','lastName','organization'])assert(kept[k],'vault keeps '+k);

// Same entry across sites.
const saved=[{category:'contact',fullName:'Sami',email:'Sami@Example.com',phone:'055 123 4567'},{category:'payment',cardNumber:'4111 1111 1111 1111'}];
assert.equal(A.sameEntry(saved,'contact',{email:'sami@example.com'}),saved[0],'identical subset');
assert.equal(A.sameEntry(saved,'contact',{email:'sami@example.com',phone:'0559999999'}),saved[0],'same email, new phone: an update');
assert.equal(A.sameEntry(saved,'contact',{phone:'0551234567',fullName:'S'}),saved[0],'same phone in another format');
assert.equal(A.sameEntry(saved,'contact',{email:'other@example.com'}),null);
assert.equal(A.sameEntry(saved,'payment',{cardNumber:'4111111111111111',expiry:'12/30'}),saved[1]);

// Main process: the same contact typed on a second site offers nothing; a change offers an update.
const source=read('electron/main.js')+require('./ipc-modules-source.js'),listeners={},handlers={},shell=[];
const owner={p:{private:false,activeId:1,win:{isDestroyed:()=>false,webContents:{send:(...x)=>shell.push(x)}}},tab:{id:1}};
let url='https://shop-one.example/checkout',entries=[];
const sender={getURL:()=>url,send:()=>{}};
const c2=vm.createContext({URL,Date,Map,Set,crypto,console,AUTOFILL:A,VAULT,store:{},profiles:new Map([[1,owner.p]]),
 ipcMain:{on:(i,f)=>listeners[i]=f,handle:(i,f)=>handlers[i]=f},findPageOwner:s=>s===sender?owner:null,findProfile:()=>owner.p,
 vaultEntries:()=>JSON.parse(JSON.stringify(entries)),saveVault:v=>{entries=JSON.parse(JSON.stringify(v));return true},notify:()=>{},persist:()=>true,safeWebURL:v=>!!A.webOrigin(v),nativeText:k=>k,state:()=>({})});
const slice=(x,y)=>{const i=source.indexOf(x),j=source.indexOf(y,i);assert(i>0&&j>i);vm.runInContext(source.slice(i,j).replace(/^register\w+Ipc\(.*\);$/gm,''),c2)};
slice('function matchingVault(','function state(');require('./page-channels-harness.js')(listeners,c2);c2.guardChannels=require('../electron/channel-policy.js').guardChannels;c2.fromTopFrame=()=>true;vm.runInContext(source.match(/^const handle=.*$/m)[0],c2);
const submit=(category,values)=>listeners['kinan:page-form-candidate']({sender},{origin:A.webOrigin(url),category,values,title:'t'});
require('../electron/vault/autofill-ipc.js').registerAutofillIpc({handle:vm.runInContext('handle',c2),getStore:()=>c2.store,notify:c2.notify,persist:()=>true,profiles:c2.profiles,saveVault:c2.saveVault,vaultEntries:c2.vaultEntries});
const respond=(t,x)=>handlers['kinan:autofill-save-response']({sender:{}},t,x);
submit('contact',{firstName:'Sami',lastName:'Ali',email:'sami@example.com'});
assert.equal(shell.length,1);respond(shell[0][1].token,true);assert.equal(entries.length,1);assert.equal(entries[0].fullName,'Sami Ali','full name made from the parts');
url='https://shop-two.example/order';submit('contact',{fullName:'Sami Ali',email:'sami@example.com'});
assert.equal(shell.length,1,'same data on another site: nothing to offer');
submit('contact',{email:'sami@example.com',phone:'0551112222'});
assert.equal(shell.at(-1)[1].existingId,entries[0].id,'a change is offered as an update of the same entry');
respond(shell.at(-1)[1].token,true);assert.equal(entries.length,1);assert.equal(entries[0].phone,'0551112222');assert.equal(entries[0].firstName,'Sami','other fields kept');
// Filling a form with separate first / last name fields from a saved full name.
listeners['kinan:page-autofill-request']({sender},{category:'contact',requestId:'r'});
const sent=[];sender.send=(...x)=>sent.push(x);
listeners['kinan:page-autofill-request']({sender},{category:'contact',requestId:'r2'});
listeners['kinan:page-autofill-select']({sender},{requestId:'r2',token:sent.at(-1)[1].token});
assert.equal(sent.at(-1)[1].values.firstName,'Sami');assert.equal(sent.at(-1)[1].values.lastName,'Ali');
// A phone field offers only entries that have a phone, labelled with the phone, never the site it came from.
entries.push(VAULT.normalizeEntry({category:'contact',title:'Pinterest',email:'pin@example.com'}));
listeners['kinan:page-autofill-request']({sender},{category:'contact',field:'phone',requestId:'r3'});
let got=listeners.picker;
assert.equal(got.length,1,'the email-only entry is not offered in a phone field');
assert.equal(got[0].label,'0551112222');assert.equal(got[0].detail,'','phone suggestion does not expose the saved name');
assert(!JSON.stringify(listeners.picker).includes('Pinterest'),'the saving site is never shown');
listeners['kinan:page-autofill-request']({sender},{category:'contact',field:'email',requestId:'r4'});
got=listeners.picker;assert.equal(got.length,2);assert(got.every(x=>/@/.test(x.label)));
assert(!JSON.stringify(got).includes('Pinterest'));
listeners['kinan:page-autofill-request']({sender},{category:'contact',field:'bogus',requestId:'r5'});
assert.equal(listeners.picker.length,2,'an unknown field falls back to every entry');
entries.push(VAULT.normalizeEntry({category:'contact',title:'Shop',email:'x@example.com',phone:'0500000000'}));
listeners['kinan:page-autofill-request']({sender},{category:'contact',field:'phone',requestId:'r6'});
assert.deepEqual(listeners.picker.map(x=>x.label).sort(),['0500000000','0551112222'],'phone suggestions show only numbers');
assert.deepEqual(listeners.picker.map(x=>x.detail),['',''],'phone suggestions carry neither names, emails nor site names in their details');
assert(pre.includes("ipcRenderer.send('kinan:page-autofill-request',{category,field:item.meta.field,requestId,fieldRect:fieldOfferRect(input)});"),'the page says which field asks');
console.log('OK saved form data: names/ids/labels/placeholders recognised, new fields, first+last ↔ full name, no duplicates across sites.');
