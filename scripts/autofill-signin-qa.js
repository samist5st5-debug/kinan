'use strict';
const {appSource}=require('./ui-source.js');
// Passwords, second part: www and the bare host are one site, two-step sign-in, a suggested strong
// password saved without asking, fill on page load (off by default). Runs the real main-process
// handlers like autofill-qa.js. The page-helper side is checked in the source and in
// scripts/autofill-signin-runtime.js (real Electron, Windows). Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const A=require('../electron/vault/autofill-policy.js'),VAULT=require('../electron/vault/secure-vault.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const source=read('electron/main.js')+require('./ipc-modules-source.js');
const listeners={},handlers={},shell=[],page=[];
const owner={p:{private:false,activeId:1,win:{isDestroyed:()=>false,webContents:{send:(...a)=>shell.push(a)}}},tab:{id:1}};
let currentURL='https://www.shop.example/login',entries=[VAULT.normalizeEntry({category:'password',origin:'https://shop.example',username:'sami',password:'pw-1'})];
const sender={getURL:()=>currentURL,send:(...a)=>page.push(a)};
const store={};
const context=vm.createContext({URL,Date,Map,Set,crypto,console,AUTOFILL:A,VAULT,store,profiles:new Map([[1,owner.p]]),
 ipcMain:{on:(id,fn)=>listeners[id]=fn,handle:(id,fn)=>handlers[id]=fn},findPageOwner:s=>s===sender?owner:null,findProfile:()=>owner.p,
 vaultEntries:()=>JSON.parse(JSON.stringify(entries)),saveVault:v=>{entries=JSON.parse(JSON.stringify(v));return true},
 notify:()=>{},persist:()=>true,safeWebURL:v=>!!A.webOrigin(v),nativeText:k=>'['+k+']',state:()=>({})});
const slice=(from,to)=>{const a=source.indexOf(from),b=source.indexOf(to,a);assert(a>0&&b>a,from);vm.runInContext(source.slice(a,b).replace(/^register\w+Ipc\(.*\);$/gm,''),context)};
slice('function matchingVault(','function state(');
require('./page-channels-harness.js')(listeners,context);context.guardChannels=require('../electron/channel-policy.js').guardChannels;context.fromTopFrame=()=>true;vm.runInContext(source.match(/^const handle=.*$/m)[0],context);
// A login is offered once the page reports that the sign-in worked (its password boxes are gone).
const on=(name,payload)=>{listeners['kinan:'+name]({sender},payload);if(name==='page-form-candidate'&&payload?.category==='password')listeners['kinan:page-login-outcome']({sender},{formPresent:false,inPlace:true})};
const formOrigin=()=>A.webOrigin(currentURL);

// www and the bare host are one site; scheme, port and other subdomains are not.
assert(A.sameSite('https://www.shop.example','https://shop.example')&&A.sameSite('https://shop.example','https://www.shop.example'));
for(const other of ['http://shop.example','https://shop.example:8443','https://login.shop.example','https://shop.example.evil','javascript:x'])
 assert(!A.sameSite('https://shop.example',other),'not the same site: '+other);
on('page-autofill-request',{category:'password',requestId:'r1'});
assert.equal(listeners.picker.length,1,'a login saved on shop.example is offered on www.shop.example');
on('page-autofill-select',{requestId:'r1',token:page.at(-1)[1].token});
assert.equal(page.at(-1)[1].values.password,'pw-1');
on('page-form-candidate',{origin:formOrigin(),category:'password',values:{username:'sami',password:'pw-1'}});
assert.equal(shell.length,0,'same login on the www host: nothing to offer');

// Two-step sign-in: the user name from step one joins the password from step two (same tab, same site, 5 minutes).
currentURL='https://accounts.mail.example/identifier';
on('page-login-username',{origin:formOrigin(),username:'  me@mail.example '});
assert.equal(owner.tab.loginUsername.username,'me@mail.example');
on('page-login-username',{origin:'https://forged.example',username:'x'});assert.equal(owner.tab.loginUsername.username,'me@mail.example','origin must match the page');
currentURL='https://accounts.mail.example/challenge/pwd';
on('page-form-candidate',{origin:formOrigin(),category:'password',values:{password:'mail-pw'}});
let offer=shell.at(-1)[1];assert.equal(offer.label,'me@mail.example','the offer names the user from step one');
assert.equal(offer.choices.length,0);
owner.tab.loginUsername.at-=301000;currentURL='https://accounts.mail.example/again';
on('page-form-candidate',{origin:formOrigin(),category:'password',values:{password:'other-pw'}});
assert.notEqual(shell.at(-1)[1].label,'me@mail.example','after 5 minutes the user name is forgotten');
owner.tab.loginUsername=null;

(async()=>{
// A suggested strong password the user accepted is saved straight away, without the offer.
currentURL='https://new.example/signup';const before=shell.length;
on('page-form-candidate',{origin:formOrigin(),category:'password',values:{username:'new-user',password:'Gen-Pass-123!x'},generated:true});
await new Promise(r=>setTimeout(r,0)); // the vault save is async (safeStorage async API); the notice follows it
assert.equal(shell.length,before+1);assert.equal(shell.at(-1)[0],'kinan:autofill-generated-saved','a notice, not an offer');
assert.equal(entries.find(e=>e.username==='new-user').password,'Gen-Pass-123!x');
on('page-form-candidate',{origin:formOrigin(),category:'password',values:{username:'new-user',password:'Gen-Pass-123!x'},generated:true});
await new Promise(r=>setTimeout(r,0));
assert.equal(shell.length,before+1,'the same password again changes nothing');
// A suggested password next to the user name of a login already saved: the normal update offer, never a silent overwrite.
on('page-form-candidate',{origin:formOrigin(),category:'password',values:{username:'new-user',password:'Other-Gen-456?y'},generated:true});
assert.equal(shell.at(-1)[0],'kinan:autofill-save-candidate','an existing login is updated only through the offer');
assert.equal(shell.at(-1)[1].existingId,entries.find(e=>e.username==='new-user').id);
assert.equal(entries.find(e=>e.username==='new-user').password,'Gen-Pass-123!x','not overwritten without asking');
// The strong-password offer is made only where saving is allowed.
on('page-autofill-request',{category:'password',requestId:'g1',generate:true});
assert.equal(page.at(-1)[1].requestId,'g1');assert.equal(listeners.picker[0].label,'[vaultUseStrong]');
store.autofillNeverSites=['https://new.example'];const n=page.length;
on('page-autofill-request',{category:'password',requestId:'g2',generate:true});assert.equal(page.length,n,'no offer on a Never site');
store.autofillNeverSites=[];store.autoSavePasswords=false;on('page-autofill-request',{category:'password',requestId:'g3',generate:true});assert.equal(page.length,n,'no offer when saving is off');
store.autoSavePasswords=true;

// Fill on page load: only when turned on, https only, exactly one saved login, never in private windows.
currentURL='https://shop.example/login';
const load=id=>{const k=page.length;on('page-autofill-onload',{requestId:id});return page.length>k?page.at(-1):null};
assert.equal(load('a'),null,'off by default');
store.autofillOnLoad=true;
const filled=load('b');assert.equal(filled[0],'kinan:page-autofill-onload-data');assert.equal(filled[1].values.username,'sami');
entries.push(VAULT.normalizeEntry({category:'password',origin:'https://shop.example',username:'second',password:'pw-2'}));
assert.equal(load('c'),null,'two saved logins: the user chooses');
entries.pop();currentURL='http://shop.example/login';assert.equal(load('d'),null,'never on http');
currentURL='https://shop.example/login';owner.p.private=true;assert.equal(load('e'),null,'never in private windows');owner.p.private=false;
store.autofillEnabled=false;assert.equal(load('f'),null,'never when autofill is off');store.autofillEnabled=true;

// Page helper wiring (exercised in real Electron by autofill-signin-runtime.js).
const pre=read('electron/page-preload.js'),kx=read('ui/kinan-experience.js'),app=appSource(),preload=read('electron/preload.js');
assert(pre.includes('crypto.getRandomValues(b)')&&pre.includes("const sets=['abcdefghijkmnpqrstuvwxyz','ABCDEFGHJKLMNPQRSTUVWXYZ','23456789','-_.!@#$%*?']"),'strong passwords use the secure random source');
assert(pre.includes("const isGenerated=category==='password'&&!!generated&&generated.origin===origin()&&values.password===generated.value;"),'generated only when the field still holds it');
assert(pre.includes("if(meta.category!=='password'||meta.newPassword||meta.confirmation||input.value||data.values?.[meta.field]==null)continue;"),'load fill never overwrites typed text');
assert(kx.includes('data-vault-toggle="autofillOnLoad"')&&kx.includes("(b.autofillOnLoad===true?'checked':'')"),'setting is off unless turned on');
assert(app.includes('api.onAutofillGeneratedSaved?.(')&&preload.includes("'kinan:autofill-generated-saved'"));
console.log('OK passwords II: www = same site, two-step sign-in, suggested strong password saved, fill on load (opt-in, https, one login).');
})().catch(e=>{console.error(e);process.exit(1)});
