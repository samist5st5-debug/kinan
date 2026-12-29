'use strict';
const {appSource}=require('./ui-source.js');
// Password save offer: "Never for this site", change-password forms identified by the current password,
// choosing which login to update when the page has no user name, and the offer surviving navigation.
// Runs the real main-process handlers (as autofill-qa.js does) and checks the shell wiring. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const A=require('../electron/vault/autofill-policy.js'),VAULT=require('../electron/vault/secure-vault.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const source=read('electron/main.js')+require('./ipc-modules-source.js');
const listeners={},handlers={},offers=[];
const owner={p:{private:false,activeId:1,win:{webContents:{send:(...args)=>offers.push(args[1])}}},tab:{id:1}};
const site='https://login.example.test';
let currentURL=site+'/account',entries=[
 VAULT.normalizeEntry({category:'password',origin:site,username:'alice',password:'old-a'}),
 VAULT.normalizeEntry({category:'password',origin:site,username:'bob',password:'old-b'})];
const sender={getURL:()=>currentURL,send:()=>{}};
const store={};let persisted=0;
const context=vm.createContext({URL,Date,Map,Set,crypto,console,AUTOFILL:A,VAULT,store,profiles:new Map([[1,owner.p]]),
 ipcMain:{on:(id,fn)=>listeners[id]=fn,handle:(id,fn)=>handlers[id]=fn},findPageOwner:s=>s===sender?owner:null,findProfile:()=>owner.p,
 vaultEntries:()=>JSON.parse(JSON.stringify(entries)),saveVault:value=>{entries=JSON.parse(JSON.stringify(value));return true},
 notify:()=>{},persist:()=>{persisted++;return true},safeWebURL:value=>!!A.webOrigin(value),state:()=>({})});
const slice=(from,to)=>{const a=source.indexOf(from),b=source.indexOf(to,a);assert(a>0&&b>a,'slice '+from);vm.runInContext(source.slice(a,b).replace(/^register\w+Ipc\(.*\);$/gm,''),context)};
slice('function matchingVault(','function state(');
require('./page-channels-harness.js')(listeners,context);context.guardChannels=require('../electron/channel-policy.js').guardChannels;context.fromTopFrame=()=>true;vm.runInContext(source.match(/^const handle=.*$/m)[0],context);
// A login is offered only after the sign-in looks successful (fix/browsing-weaknesses): the page then reports that
// its password boxes are gone. Without that report nothing reaches the shell.
const submit=values=>{const before=offers.length;listeners['kinan:page-form-candidate']({sender},{origin:A.webOrigin(currentURL),category:'password',values});
 assert.equal(offers.length,before,'no save offer before the sign-in succeeds');listeners['kinan:page-login-outcome']({sender},{formPresent:false,inPlace:true,changed:!!values.currentPassword})};
require('../electron/vault/autofill-ipc.js').registerAutofillIpc({handle:vm.runInContext('handle',context),getStore:()=>context.store,notify:context.notify,persist:context.persist,profiles:context.profiles,saveVault:context.saveVault,vaultEntries:context.vaultEntries});
(async()=>{
const respond=(token,answer,choice)=>handlers['kinan:autofill-save-response']({sender:{}},token,answer,choice);
const byUser=name=>entries.find(e=>e.username===name);

// Change-password form with no user name: the current password says which login changes.
owner.tab.loginUsername={origin:site,username:'alice',at:Date.now()};
submit({password:'new-b',currentPassword:'old-b'});
owner.tab.loginUsername=null;
let offer=offers.at(-1);assert.equal(offer.existingId,byUser('bob').id,'current password identifies the login');
assert(!JSON.stringify(offers).includes('old-b')&&!JSON.stringify(offers).includes('new-b'),'no password ever reaches the shell');
assert(await respond(offer.token,true));assert.equal(byUser('bob').password,'new-b');assert.equal(entries.length,2,'updated, not duplicated');
assert(!JSON.stringify(entries).includes('currentPassword'),'the current password is never stored');

const accepted=offers.length;
submit({username:'alice',password:'attempt',currentPassword:'new-b'});
submit({password:'attempt',currentPassword:'unknown'});
assert.equal(offers.length,accepted,'never guess from a conflicting user or unmatched current password');
listeners['kinan:page-form-candidate']({sender},{origin:site,category:'password',values:{password:'attempt',currentPassword:'old-a'}});
listeners['kinan:page-login-outcome']({sender},{formPresent:false,inPlace:true});
assert.equal(offers.length,accepted,'disappearance alone is not success for a change');
// No user name and nothing to match: the user picks the login (only offered ones can be picked).
submit({password:'brand-new'});
offer=offers.at(-1);assert.equal(offer.existingId,'');assert.deepEqual(offer.choices.map(c=>c.label).sort(),['alice','bob']);
assert(!JSON.stringify(offer.choices).includes('old-a'),'choices carry labels only');
assert.equal(await respond(offer.token,true,'forged-id'),false,'a login that was not offered cannot be chosen');
submit({password:'brand-new-2'});offer=offers.at(-1);
assert(await respond(offer.token,true,byUser('alice').id));
assert.equal(byUser('alice').password,'brand-new-2');assert.equal(byUser('alice').username,'alice','keeps its own user name');assert.equal(entries.length,2);
submit({password:'third'});offer=offers.at(-1);assert(await respond(offer.token,true,''),'"New login" saves a separate entry');assert.equal(entries.length,3);

// A password-only sign-in step with a password already saved: nothing to offer.
const count=offers.length;submit({password:'brand-new-2'});assert.equal(offers.length,count);

// Never for this site: saved for good, and the site is never offered again; other sites still are.
submit({username:'carol',password:'c1'});offer=offers.at(-1);
assert(await respond(offer.token,'never'));assert.deepEqual(store.autofillNeverSites,[site]);assert(persisted>0);
const before=offers.length;submit({username:'dave',password:'d1'});assert.equal(offers.length,before,'never means never for that site');
currentURL='https://other.example.test/login';submit({username:'erin',password:'e1'});assert.equal(offers.length,before+1,'other sites unaffected');
assert.deepEqual(A.normalizeNeverSites([site,site,'javascript:x','https://a.test/path','https://a.test',42]),[site,'https://a.test'],'only exact web origins');
assert(A.neverSave([site],site)&&!A.neverSave([site],'https://other.example.test')&&!A.neverSave(undefined,site));

// Wiring: the shell parks the offer instead of answering it, and only explicit buttons answer.
const app=appSource(),html=read('ui/index.html'),pre=read('electron/page-preload.js'),preload=read('electron/preload.js'),kx=read('ui/kinan-experience.js');
const nav=app.slice(app.indexOf('if(lastActivePageKey!==null && activePageChanged){'),app.indexOf('if(tabContextId &&'));
assert(!nav.includes('closeAutofillBubble(')&&nav.includes('hideAutofillBubble()'),'navigating never answers "Not now"');
assert(!/if\(e\.key==='Escape'\)\{closeAutofillBubble/.test(app),'Escape only tucks the offer away');
assert(app.includes("if(!e.target.closest('#autofillSaveBubble,#passwordKey'))hideAutofillBubble();"),'a click elsewhere tucks it away');
assert(app.includes("const answer=action==='save'?true:action==='never'?'never':false;"),'only the buttons answer');
assert(html.includes('id="passwordKey"')&&app.includes("$('passwordKey').onclick="),'the key brings the offer back');
assert(pre.includes('if(current&&current!==values.password)values.currentPassword=current;'),'change-password forms send the current password apart');
for(const name of ['autofill-never-list','autofill-never-remove']){assert(source.includes("handle('"+name+"'"));assert(preload.includes("'"+name+"'"))}
assert(kx.includes("group('vaultNeverTitle'")&&/if\(section==='autofill'\)\{?void loadNeverSites\(\)/.test(kx),'the Never list loads with the autofill section');
console.log('OK password save offer: survives navigation (key reopens it), Never for this site, change-password by current password, choose which login.');
})().catch(e=>{console.error(e);process.exit(1)});
