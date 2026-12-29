'use strict';
// The saved list: duplicates (one login on many preview addresses of one domain, the same data saved twice),
// cleaning them up (worked out in the main process, newest kept), editing without the secrets ever reaching
// the page (empty / masked secret keeps the saved one), and the page wiring. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const A=require('../electron/vault/autofill-policy.js'),VAULT=require('../electron/vault/secure-vault.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

assert.equal(A.parentDomain('https://emdadat-web-preview-2kw1qyhbz-emdadat.vercel.app'),'vercel.app');
assert.equal(A.parentDomain('https://accounts.splonline.com.sa'),'splonline.com.sa','two-level country domains keep the name');
assert.equal(A.parentDomain('https://www.absher.sa'),'absher.sa');assert.equal(A.parentDomain('http://192.168.1.5:8080'),'192.168.1.5');
assert.equal(A.parentDomain('nonsense'),'');

const e=(o)=>({...VAULT.normalizeEntry(o),createdAt:0,updatedAt:0});
let entries=[
 {...e({category:'password',origin:'https://same-app.vercel.app/a',username:'admin',password:'p1'}),id:'v1',updatedAt:1},
 {...e({category:'password',origin:'https://same-app.vercel.app/b',username:'admin',password:'p1'}),id:'v2',updatedAt:5},
 {...e({category:'password',origin:'https://same-app.vercel.app/c',username:'admin',password:'p1'}),id:'v3',updatedAt:3},
 {...e({category:'password',origin:'https://emdadat-web-preview-d.vercel.app',username:'admin',password:'other'}),id:'v4',updatedAt:9},
 {...e({category:'password',origin:'https://accounts.splonline.com.sa',username:'Cc2596',password:'x'}),id:'s1'},
 {...e({category:'password',origin:'https://accounts.splonline.com.sa',username:'Fazel',password:'x'}),id:'s2'},
 {...e({category:'contact',title:'Pinterest',email:'Sami@Example.com'}),id:'c1',updatedAt:1},
 {...e({category:'contact',title:'Shop',email:'sami@example.com '}),id:'c2',updatedAt:2},
 {...e({category:'password',origin:'https://www.pinterest.com',username:'sami@example.com',password:'q'}),id:'p1'}];
const groups=A.duplicateGroups(entries);
assert.equal(groups.length,2,'same login on one origin + the same contact; different accounts are not duplicates');
assert.deepEqual(groups[0],{category:'password',keepId:'v2',removeIds:['v3','v1'],count:3,domain:'same-app.vercel.app',label:'admin'},'newest kept');
assert.deepEqual({keep:groups[1].keepId,remove:groups[1].removeIds},{keep:'c2',remove:['c1']});
assert(!/"password"\s*:/.test(JSON.stringify(groups)),'no secret in the groups');
assert(!JSON.stringify(groups).includes('other'));

(async()=>{
// Main process: clean up one group / all, and edit.
const source=read('electron/main.js')+require('./ipc-modules-source.js'),handlers={};
const c=vm.createContext({URL,Date,Map,Set,crypto,console,AUTOFILL:A,VAULT,store:{},profiles:new Map([[1,{}]]),
 vaultEntries:()=>JSON.parse(JSON.stringify(entries)),saveVault:v=>{entries=JSON.parse(JSON.stringify(v));return true},notify:()=>{},
 handle:(n,f)=>handlers[n]=require('./contracts/enforced.js')(n,f)});
const i=source.indexOf("handle('vault-save',"),j=source.indexOf("handle('vault-import-passwords'",i);assert(i>0&&j>i);
vm.runInContext(source.slice(i,j),c);
const P={private:false};
assert.equal(handlers['vault-duplicates']({private:true}).length,0,'nothing in private windows');
assert.equal(await handlers['vault-remove-duplicates'](P,'c2'),1);assert(!entries.some(x=>x.id==='c1')&&entries.some(x=>x.id==='c2'));
assert.equal(await handlers['vault-remove-duplicates'](P,'not-a-group'),0,'a name that is not a group removes nothing');
assert.equal(await handlers['vault-remove-duplicates'](P,''),2);assert.deepEqual(entries.filter(x=>x.origin.includes('vercel')).map(x=>x.id).sort(),['v2','v4']);
assert.equal(await handlers['vault-remove-duplicates'](P,''),0,'nothing left to clean');

// Edit as the page sends it: secrets arrive empty or masked and must be kept; the change itself is saved.
entries.push({...e({category:'payment',title:'Card',cardholder:'Sami',cardNumber:'4111111111111111',expiry:'12/30'}),id:'k1',lastUsedAt:77});
const pub=id=>VAULT.publicEntry(entries.find(x=>x.id===id));
assert(await handlers['vault-save'](P,{...pub('v2'),username:'admin2'}));
let v2=entries.find(x=>x.id==='v2');assert.equal(v2.username,'admin2');assert.equal(v2.password,'p1','empty password keeps the saved one');
assert(await handlers['vault-save'](P,{...pub('k1'),expiry:'01/31'}));
const k1=entries.find(x=>x.id==='k1');assert.equal(k1.cardNumber,'4111111111111111','masked card number keeps the saved one');assert.equal(k1.expiry,'01/31');assert.equal(k1.lastUsedAt,77,'last used kept');
assert(await handlers['vault-save'](P,{...pub('v2'),password:'new-pass'}));assert.equal(entries.find(x=>x.id==='v2').password,'new-pass','a typed password replaces it');
const count=entries.length;assert(await handlers['vault-save'](P,{category:'contact',title:'New',email:'n@example.com'}));assert.equal(entries.length,count+1,'adding still adds');

// Page wiring.
const kx=read('ui/kinan-experience.js'),preload=read('electron/preload.js');
for(const n of ['vault-duplicates','vault-remove-duplicates'])assert(preload.includes("'"+n+"'"));
assert(kx.includes("if(e.target.getAttribute?.('id')==='vaultForm'){"),'the editor saves (its field named "id" hides form.id)');
assert(kx.includes('data-vault-edit="')&&kx.includes("showDialog(vaultForm(seed),'vault-editor')"),'each row can be edited');
assert(kx.includes('id="kxVaultSearch"')&&kx.includes('id="kxVaultType"')&&kx.includes('data-kx-vault-dupes'));
assert(kx.includes("seed.id?'vaultKeepPassword':''"),'the editor says an empty password keeps the current one');
// Grouped by site like Chrome, delete asked in the row, done in place (the list stays open).
assert(kx.includes("const vaultGroupKey=item=>item.category==='password'?'site:'+(vaultHost(item)||item.title||''):'kind:'+item.category;"));
const vaultHost=item=>{try{return new URL(item.origin).hostname.replace(/^www\./,'')}catch{return item.origin||''}};
assert.equal(vaultHost({origin:'https://www.absher.sa/login'}),vaultHost({origin:'https://absher.sa'}),'www and bare host share one site row');
assert(kx.includes("if(removeVault){vaultConfirm=removeVault.dataset.vaultRemove;drawVault();"),'the × asks first, in the row');
assert(kx.includes("if(ok){vaultCache=vaultCache.filter(x=>x.id!==id);drawVault();")&&!/data-vault-remove-yes[\s\S]{0,400}drawSettings\(\)/.test(kx),'deleting never redraws (and folds) the page');
assert(kx.includes("vaultListOpen=e.target.open;")&&kx.includes("(vaultListOpen?' open':'')"),'the list stays open across page redraws');
console.log('OK saved list: exact-origin duplicates and repeated data, newest kept, edit keeps secrets, search and type filter, grouped by site, delete confirmed in place.');
})().catch(e=>{console.error(e);process.exit(1)});
