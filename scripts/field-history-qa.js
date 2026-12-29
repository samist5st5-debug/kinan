'use strict';
// Field memory (Chrome-style autocomplete): per site and field, prefix suggestions, most used first,
// card numbers never kept, limits, damaged data, forgetting, and the wiring (encrypted on disk,
// never in private windows, handlers declared after handle()). Node only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const F=require('../electron/vault/field-history.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

assert.equal(F.siteKey('https://www.Docs.example:8443/form'),'https://docs.example:8443');
assert.equal(F.siteKey('https://docs.example/a'),F.siteKey('https://www.docs.example/b'),'www shares the memory');
assert.equal(F.siteKey('kinan://home'),'');assert.equal(F.siteKey('file:///C:/x'),'');

const site='https://docs.example',t0=1_000_000_000_000;
let m=F.record({},site+'/new',[{key:'National_ID',value:' 1023456789 '},{key:'driver_name',value:'سامي'},{key:'ref',value:'4111 1111 1111 1111'},{key:'',value:'x'},{key:'big',value:'x'.repeat(300)}],t0);
assert.deepEqual(Object.keys(m[site]).sort(),['driver_name','national_id'],'empty keys, card numbers and long values are not kept');
m=F.record(m,site,[{key:'national_id',value:'1099887766'},{key:'driver_name',value:'سالم'}],t0+10);
m=F.record(m,site,[{key:'national_id',value:'1023456789'}],t0+20);
assert.deepEqual(F.suggest(m,site,'national_id','10',t0+30),['1023456789','1099887766'],'most used first');
assert.deepEqual(F.suggest(m,site,'National_ID','102',t0+30),['1023456789']);
assert.deepEqual(F.suggest(m,site,'national_id','1023456789',t0+30),[],'never the exact text already typed');
assert.deepEqual(F.suggest(m,site,'driver_name','سا',t0+30),['سالم','سامي'],'Arabic prefixes; equal use → most recent first');
assert.deepEqual(F.suggest(m,site,'driver_name','',t0+30).length,2,'an empty field lists its values');
assert.deepEqual(F.suggest(m,'https://other.example','national_id','10',t0+30),[],'other sites never see them');
assert.deepEqual(F.suggest(m,site,'mobile','05',t0+30),[],'one field never sees another field');
assert.deepEqual(F.suggest(m,site,'national_id','',t0+F.UNUSED_MS+100),[],'unused for a year: forgotten');
assert.deepEqual(F.suggest(F.normalize(m,t0+F.UNUSED_MS+100),site,'national_id',''),[]);
assert(F.looksLikeCard('4111-1111-1111-1111')&&!F.looksLikeCard('1023456789')&&!F.looksLikeCard('4111111111111112'));

const forgot=F.forget(m,site,'driver_name','سامي');
assert.deepEqual(F.suggest(forgot,site,'driver_name','',t0+30),['سالم']);assert.equal(F.forget(m,site,'driver_name','nobody'),null);
assert.deepEqual(F.summary(m),[{site,fields:2,values:4}]);
assert.equal(F.clearSite(m,site)[site],undefined);assert.equal(F.clearSite(m,'https://none.example'),null);

let many={};for(let i=0;i<80;i++)many=F.record(many,site,[{key:'k',value:'v'+i}],t0+i);
assert.equal(many[site].k.length,F.MAX_VALUES,'50 values per field');
assert.deepEqual(F.normalize(null),{});assert.deepEqual(F.normalize({'bad site':{a:[{v:'x',n:1,at:t0}]},[site]:{'Bad Key':[{v:'x',n:1,at:t0}],ok:[{v:'y',at:t0},{v:5}]}},t0),{[site]:{ok:[{v:'y',n:1,at:t0}]}});

const main=read('electron/main.js')+require('./ipc-modules-source.js'),memory=read('electron/vault/field-memory.js'),pre=read('electron/page-preload.js'),preload=read('electron/preload.js'),kx=read('ui/kinan-experience.js');
assert(main.indexOf("handle('field-history-sites'")>main.indexOf('const handle=('),'handlers come after handle() is declared');
assert(memory.includes("{version:1,method:'safeStorage',data:await SAFE.encrypt(safeStorage,text)}")&&!/\b(en|de)cryptString\(/.test(memory),'encrypted on disk (async safeStorage API)');
assert(memory.includes("if(!fieldMemoryReadable||!VAULT.encryptionAvailable(safeStorage))return false;"),'failed read/encryption cannot delete existing ciphertext');
assert(memory.includes("enabledFor:p=>!!p&&!p.private&&store.fieldHistoryEnabled!==false"),'off in private windows and when turned off');
assert(main.includes('fieldMemory.flush();'),'saved on quit');
for(const name of ['field-history-sites','field-history-clear'])assert(preload.includes("'"+name+"'"));
assert(pre.includes("if((!phone&&(ac==='off'||(!ac&&formAc==='off')))||")&&pre.includes("if(meta&&(meta.category==='password'||meta.category==='payment'))return '';"),'autocomplete=off, passwords and cards are never remembered');
assert(pre.includes("if(!key||!value||!touched.has(input))continue;"),'only what the user typed or picked');
const send=pre.match(/const SEND_WORDS=(\/.*\/i);/)[1],cancel=pre.match(/const CANCEL_WORDS=(\/.*\/i);/)[1];
const SEND=eval(send),CANCEL=eval(cancel);
for(const w of ['تحقق','استعلام','بحث','السابق','التالي','Verify','Back'])assert(SEND.test(w),w+' remembers');
assert(!SEND.test('Feedback'),'"back" only as a word');
for(const w of ['إلغاء طلب الإنشاء','إغلاق','Cancel'])assert(CANCEL.test(w),w+' never remembers');
assert(pre.includes('if(event.isTrusted&&!CANCEL_WORDS.test(words)){captureForm(event.target);rememberFields(event.target)}'),'a cancel submit saves nothing');
assert(pre.includes("const key=memoryKey(input)||((input.readOnly||input.disabled)&&noted&&noted.value===value?noted.key:'');"),'a field locked after Verify keeps what the user typed');
assert(pre.includes("document.addEventListener('focusout',event=>{if(event.isTrusted)noteTyped(event.target)},true);"));
assert(kx.includes('data-vault-toggle="fieldHistoryEnabled"')&&kx.includes("(b.fieldHistoryEnabled!==false?'checked':'')"));
assert(pre.includes("return m?.category==='password'&&!m.newPassword"),'masked payment fields never trigger onload login fill');
// Test the real preload classifier with both labelled and masked payment controls.
{
 class Input{ constructor(type,attrs={}){Object.assign(this,{type},attrs)} getAttribute(name){return this[name]||null} }
 const ctx=vm.createContext({HTMLInputElement:Input,HTMLTextAreaElement:class{}});
 const segment=(from,to)=>pre.slice(pre.indexOf(from),pre.indexOf(to,pre.indexOf(from)));
 vm.runInContext(segment('const CODE_FIELD=','function closeSuggestions()')+segment('const MEMORY_TYPES=','let memoryTimer=null')+segment('function fieldIdentity(','function bindFields('),ctx);
 for(const [input,field] of [
  [new Input('tel',{name:'number',placeholder:'رقم البطاقة'}),'cardNumber'],
  [new Input('password',{name:'opaque',labels:[{textContent:'شهر/سنة'}]}),'expiry'],
  [new Input('text',{name:'opaque','aria-label':'اسم حامل البطاقة'}),'cardholder'],
  [new Input('password',{name:'opaque',labels:[{textContent:'رمز الأمان'}]}),null],
  [new Input('tel',{name:'opaque',autocomplete:'cc-exp-month'}),null],
  [new Input('tel',{name:'cc_number'}),'cardNumber'],
 ]){assert.equal(ctx.fieldMeta(input)?.field??null,field);assert.equal(ctx.memoryKey(input),'');}
 const mobile=new Input('tel',{name:'mobile',placeholder:'رقم الجوال'});
 assert.equal(ctx.fieldMeta(mobile).field,'phone');assert.equal(ctx.memoryKey(mobile),'mobile');
 const email=new Input('email',{name:'email',autocomplete:'email'});
 const month=new Input('tel',{name:'month',autocomplete:'cc-exp-month'});
 const year=new Input('tel',{name:'year',autocomplete:'cc-exp-year'});
 const expiry=new Input('password',{name:'opaque',placeholder:'MM/YY'});
 const cvv=new Input('password',{name:'opaqueSecret',autocomplete:'cc-csc'});
 const login=new Input('password',{name:'loginSecret',autocomplete:'current-password'});
 const roles=elements=>JSON.stringify(ctx.fields({elements}).map(({input,meta})=>[input.name,meta.category,meta.field]));
 assert.equal(roles([email,expiry,cvv]),JSON.stringify([['email','contact','email'],['opaque','payment','expiry']]),'masked expiry does not imply a login');
 assert.equal(roles([email,month,year,expiry,cvv]),roles([email,expiry,cvv]),'split expiry is not a username');
 assert.equal(roles([email,month,year,expiry,cvv,login]),JSON.stringify([['email','password','username'],['opaque','payment','expiry'],['loginSecret','password','password']]),'an actual password still uses the real login field');
 assert.equal(roles([email,login]),JSON.stringify([['email','password','username'],['loginSecret','password','password']]),'normal sign-in remains available');
 const retargeted=new Input('password',{name:'opaque'}),original=ctx.fieldIdentity(retargeted);
 retargeted.labels=[{textContent:'MM/YY'}];
 assert.notEqual(ctx.fieldIdentity(retargeted),original,'a field retargeted to an expiry invalidates the pending offer');
}
// Behaviour with the async safeStorage API (owner 2026-12-07): written encrypted, read back after a restart once main
// has decrypted it (warm), unreadable data is never replaced, nothing written without protection, flush on quit.
(async()=>{
 const {fakeSafeStorage}=require('./fake-safe-storage.js'),SAFE=require('../electron/safe-crypto.js'),CHECK=require('../electron/safe-storage-check.js');
 const {createFieldMemory}=require('../electron/vault/field-memory.js');const T=Date.now();
 const make=(store,safeStorage)=>{let saved=0;const fm=createFieldMemory({getStore:()=>store,persist:()=>{saved++;return true},persistSoon:()=>{saved++},safeStorage});return {fm,saved:()=>saved}};
 const s1=fakeSafeStorage();await CHECK.prepareEncryption(s1);const store={};
 {const {fm}=make(store,s1);fm.reload();fm.memory=F.record({},site,[{key:'national_id',value:'1023456789'}],T);
  assert.equal(await fm.save(true),true);assert.equal(store.fieldHistory.method,'safeStorage');
  assert(!Buffer.from(store.fieldHistory.data,'base64').toString('latin1').includes('1023456789'),'never plain text on disk');}
 {const s2=fakeSafeStorage();await CHECK.prepareEncryption(s2);const {fm}=make(store,s2);
  await SAFE.warm(s2,[store.fieldHistory.data]);fm.reload();
  assert.deepEqual(F.suggest(fm.memory,site,'national_id','10',T+1),['1023456789'],'read back after a restart (warmed)');
  fm.memory=F.record(fm.memory,site,[{key:'national_id',value:'1099887766'}],T+2);fm.save();
  const before=store.fieldHistory.data;assert.equal(await fm.flush(),true,'a pending save is written on quit');assert.notEqual(store.fieldHistory.data,before);}
 {const broken=fakeSafeStorage({failDecrypt:true});await CHECK.prepareEncryption(broken);const data=store.fieldHistory.data;
  const {fm}=make(store,broken);await SAFE.warm(broken,[data]);fm.reload();assert.equal(fm.readable,false);
  fm.memory={x:1};assert.equal(await fm.save(true),false);assert.equal(store.fieldHistory.data,data,'unreadable ciphertext is never replaced');}
 {const off=fakeSafeStorage({available:false});await CHECK.prepareEncryption(off);const empty={};const {fm}=make(empty,off);fm.reload();
  fm.memory=F.record({},site,[{key:'a',value:'b'}],T);assert.equal(await fm.save(true),false);assert.equal(empty.fieldHistory,undefined,'nothing written without protection');}
 console.log('OK field memory: per site/field prefix suggestions, most used first, no cards/passwords/codes, 1-year expiry, encrypted, private windows excluded.');
})().catch(e=>{console.error(e);process.exit(1)});
