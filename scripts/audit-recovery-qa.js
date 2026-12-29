'use strict';
// Regression tests for failures reproduced in the read-only rc5 audit. Real
// product functions run against synthetic encrypted records and failing I/O.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const V=require('../electron/vault/secure-vault.js'),F=require('../electron/vault/field-history.js'),A=require('../electron/vault/autofill-policy.js'),B=require('../electron/backup.js'),N=require('../electron/site-notes.js');
// Windows checkouts may use CRLF; the slices below match LF text.
const readLF=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n');
const source=readLF('../electron/main.js');
const slice=(from,to,text=source)=>{const a=text.indexOf(from),b=text.indexOf(to,a);assert(a>=0&&b>a);return text.slice(a,b)};
const vaultSource=readLF('../electron/vault/vault-ipc.js');
const harkSource=readLF('../electron/hark-controller.js');
const vaultSlice=(from,to)=>slice(from,to,vaultSource);
(async()=>{
 const first={id:'old',category:'password',origin:'https://alpha.example',username:'alice',password:'old-value'};
 // The async safeStorage API (owner 2026-12-07): a fresh safeStorage per "process"; main decrypts at start (warm).
 const {fakeSafeStorage,v10Encrypt}=require('./fake-safe-storage.js'),SAFE=require('../electron/safe-crypto.js'),CHECK=require('../electron/safe-storage-check.js');
 let encryptFailure=false,diskFailure=false,writes=0;
 const original=await V.encode([first],fakeSafeStorage()),store={vault:original};
 const broken=fakeSafeStorage({failDecrypt:true});await CHECK.prepareEncryption(broken);await SAFE.warm(broken,[original.data]);
 const ctx={fileErrorCode:require('../electron/error-log.js').fileErrorCode,VAULT:V,safeStorage:broken,store,console,structuredClone,profiles:new Map(),notify(){},handle:(name,fn)=>ctx[name]=fn,SAFE_MODE:false,persistNow:()=>{writes++;return !diskFailure}};
 vm.createContext(ctx);vm.runInContext(slice('function vaultEntries(','function matchingVault('),ctx);
 vm.runInContext(vaultSlice("handle('vault-save',","handle('vault-duplicates'"),ctx);
 const next={origin:'https://beta.example',username:'bob',password:'new-value'};
 assert.equal(await ctx['vault-save']({private:false},next),false,'unreadable vault must refuse new writes');
 assert.equal(store.vault,original);assert.equal(writes,0);
 assert.throws(()=>ctx.vaultEntries(true),/KINAN_VAULT_RECOVERY_REQUIRED/);
 const working=fakeSafeStorage({failEncrypt:()=>encryptFailure});await CHECK.prepareEncryption(working);ctx.safeStorage=working;
 assert.throws(()=>ctx.vaultEntries(true),/KINAN_VAULT_LOCKED/,'not decrypted yet: locked, never empty');
 await SAFE.warm(working,[original.data]);assert.equal(ctx.vaultEntries()[0].username,'alice','original remains recoverable');
 encryptFailure=true;assert.equal(await ctx.saveVault([first]),false);assert.equal(store.vault,original);encryptFailure=false;
 diskFailure=true;assert.equal(await ctx['vault-save']({private:false},next),false);assert.equal(store.vault,original,'failed persistence rolls memory back');diskFailure=false;
 assert.equal(ctx.vaultEntries().length,1,'a failed save is not read back');
 assert.equal(await ctx['vault-save']({private:false},next),true);assert.equal(V.decode(store.vault,working).length,2);
 // Two saves in a row: the second starts from the first (read while the first is still being encrypted).
 {const slow=fakeSafeStorage({delay:20});await CHECK.prepareEncryption(slow);ctx.safeStorage=slow;await SAFE.warm(slow,[store.vault.data]);
  const a=ctx['vault-save']({private:false},{origin:'https://gamma.example',username:'c',password:'x'});
  const b=ctx['vault-save']({private:false},{origin:'https://delta.example',username:'d',password:'y'});
  assert.deepEqual([await a,await b],[true,true]);assert.equal(V.decode(store.vault,slow).length,4,'no save is lost');ctx.safeStorage=working;}
 assert.equal(V.read(original,fakeSafeStorage({available:false})).ok,false,'no plaintext fallback when decryption unavailable');
 for(const invalid of [{method:'unknown',data:'e30='},{method:'safeStorage',data:v10Encrypt('{"entries":null}').toString('base64')},{method:'safeStorage',data:v10Encrypt('{"version":99,"entries":[]}').toString('base64')}]){
  if(invalid.method==='safeStorage')await SAFE.warm(working,[invalid.data]);assert.equal(V.read(invalid,working).ok,false);}
 // Delete/import reflect persistence failure. Successful import returns counts, never entries.
 const handlers={};let notifications=0,saveOK=false;
 const imports={VAULT:V,CHROME_IMPORT:{parseChromePasswordsCsv:()=>[next]},vaultEntries:()=>[first],saveVault:()=>saveOK,profiles:new Map([[1,{}]]),notify:()=>notifications++,nativeText:x=>x,dialog:{showOpenDialog:async()=>({canceled:false,filePaths:['synthetic.csv']})},handle:(n,fn)=>handlers[n]=fn};
 vm.runInNewContext(vaultSlice("handle('vault-remove',","\n}\nmodule.exports"),imports);
 assert.equal(await handlers['vault-remove']({private:false},'old'),false);
 assert.equal((await handlers['vault-import-passwords']({private:false})).status,'failed');assert.equal(notifications,0);
 saveOK=true;const imported=await handlers['vault-import-passwords']({private:false});assert.equal(imported.status,'imported');assert(!('entries' in imported));assert(!JSON.stringify(imported).includes('old-value'));
 // Prototype-looking HTML field names are plain own properties through disk normalization.
 for(const key of ['__proto__','constructor','toString']){
  const memory=F.record({},'https://form.example',[{key,value:'fixture'}]);const cleaned=F.normalize(JSON.parse(JSON.stringify(memory)));
  assert.equal(Object.getPrototypeOf(memory['https://form.example']),Object.prototype);
  assert.deepEqual(F.suggest(cleaned,'https://form.example',key,'fi'),['fixture']);
 }
 let large={};const now=Date.now();
 for(let s=0;s<60;s++){
  const fields=Object.fromEntries(Array.from({length:200},(_,i)=>['f'+i,Array.from({length:10},(_,v)=>({v:'م'.repeat(100)+v,n:1,at:now}))]));
  large['https://s'+s+'.example']=fields;
 }
 const oldJSON=JSON.stringify(large);assert(Buffer.byteLength(oldJSON)>F.MAX_MEMORY_BYTES);
 assert.equal(F.record(large,'https://new.example',[{key:'new',value:'fixture'}]),large,'over-budget growth preserves old data');assert.equal(JSON.stringify(large),oldJSON);
 // Encrypted field memory also survives decryption failure and a failed explicit clear.
 const fieldRaw={version:1,method:'safeStorage',data:v10Encrypt(JSON.stringify(F.record({},'https://form.example',[{key:'name',value:'fixture'}]))).toString('base64')};
 const fieldStore={fieldHistory:fieldRaw};
 const fieldWith=safeStorage=>require('../electron/vault/field-memory.js').createFieldMemory({getStore:()=>fieldStore,persist:()=>!diskFailure,persistSoon(){},safeStorage});
 {const fm=fieldWith(broken);await SAFE.warm(broken,[fieldRaw.data]);fm.reload();assert.equal(await fm.save(true),false);assert.equal(fieldStore.fieldHistory,fieldRaw);}
 const fieldMemory=fieldWith(working);await SAFE.warm(working,[fieldRaw.data]);fieldMemory.reload();
 const fieldContext={FIELD_HISTORY:F,fieldMemory,handle:(n,fn)=>fieldContext[n]=fn};
 vm.createContext(fieldContext);vm.runInContext(slice("handle('field-history-clear',","handle('state'"),fieldContext);
 diskFailure=true;assert.equal(await fieldContext['field-history-clear']({private:false}),false);assert.equal(fieldStore.fieldHistory,fieldRaw);assert.equal(F.summary(fieldMemory.memory)[0].values,1);diskFailure=false;
 assert.equal(await fieldContext['field-history-clear']({private:false}),true);assert.equal(fieldStore.fieldHistory,undefined);
 // Exact origin and exact username protect independent tenants, schemes, ports and case-sensitive logins.
 const credential=(origin,id,username='alice')=>({...first,origin,id,username});
 for(const pair of [['https://alice.github.io','https://bob.github.io'],['https://a.vercel.app','https://b.vercel.app'],['https://app.example','http://app.example'],['https://app.example','https://app.example:8443'],['https://login.example','https://shop.example']])assert.equal(A.duplicateGroups([credential(pair[0],'a'),credential(pair[1],'b')]).length,0);
 assert.equal(A.duplicateGroups([credential('https://app.example','a','Alice'),credential('https://app.example','b','alice')]).length,0);
 assert.equal(A.duplicateGroups([credential('https://app.example/a','a'),credential('https://app.example/b','b')])[0].removeIds.length,1);
 // Every restored folder is reachable even with cycles and capacity-truncated parents.
 const validators={cleanName:(x,max)=>String(x||'').slice(0,max),webUrl:()=>true,sessions:x=>Array.isArray(x)?x:[],notes:N.normalizeNotes,sites:x=>Array.isArray(x)?x:[],readerPrefs:x=>x,shortcuts:x=>x};
 const reachable=(folders,existing=[])=>{const parents=new Map([...existing,...folders].map(f=>[f.id,f.parentId]));for(const f of folders){let id=f.id;const seen=new Set();while(id){assert(parents.has(id));assert(!seen.has(id),'acyclic folder tree');seen.add(id);id=parents.get(id)}}};
 const cyclic=B.plan({}, {bookmarkFolders:[{id:'a',name:'A',parentId:'b'},{id:'b',name:'B',parentId:'c'},{id:'c',name:'C',parentId:'a'}]},validators);reachable(cyclic.folders);assert.equal(cyclic.folders.length,3);
 const existing=Array.from({length:399},(_,i)=>({id:'old'+i,parentId:null}));const truncated=B.plan({bookmarkFolders:existing},{bookmarkFolders:[{id:'a',name:'A',parentId:'b'},{id:'b',name:'B'}]},validators);reachable(truncated.folders,existing);assert.equal(truncated.folders[0].parentId,null);
 // Run the actual note handlers: an issued alpha draft cannot silently retarget beta.
 const noteHandlers={},noteStore={siteNotes:{}},p={private:false,activeId:1,tabs:[{id:1,url:'https://alpha.example',title:'Alpha'},{id:2,url:'https://beta.example',title:'Beta'}]};let noteDiskOK=true;
 // the real module, not a slice of main.js text
 require('../electron/sessions-notes-ipc.js').registerSessionsNotesIpc({handle:(name,fn)=>noteHandlers[name]=fn,getStore:()=>noteStore,persist:()=>noteDiskOK,notifyAll(){},safeWebURL:x=>!!A.webOrigin(x),openWindow(){},HOME:'kinan://home',BOOKMARKS:'kinan://bookmarks',SETTINGS:'kinan://settings',dialog:{},nativeText:key=>key,app:{getPath:()=>''}});
 const draft=noteHandlers['note-get'](p);p.activeId=2;
 assert.equal(await noteHandlers['note-set'](p,'site','Alpha note',draft.destination),true);
 assert.equal(noteStore.siteNotes['site:alpha.example'].text,'Alpha note');assert(!noteStore.siteNotes['site:beta.example']);
 assert.equal(await noteHandlers['note-set'](p,'site','Bad','unknown'),false);assert.equal(await noteHandlers['note-set']({...p,private:true},'site','Bad',draft.destination),false);
 noteDiskOK=false;assert.equal(await noteHandlers['note-set'](p,'site','Unsaved',draft.destination),false);assert.equal(noteStore.siteNotes['site:alpha.example'].text,'Alpha note');
 noteDiskOK=true;
 const beta=noteHandlers['note-get'](p);
 const writesTogether=[noteHandlers['note-set'](p,'site','Alpha updated',draft.destination),
   noteHandlers['note-set'](p,'site','Beta note',beta.destination)];
 assert.deepEqual(await Promise.all(writesTogether),[true,true]);
 assert.equal(noteStore.siteNotes['site:alpha.example'].text,'Alpha updated');
 assert.equal(noteStore.siteNotes['site:beta.example'].text,'Beta note');
 const rawUrl='https://fixture-user:fixture-secret@site.example/path#part';
 const originalTab={url:rawUrl,title:'Open '+rawUrl};
 const exported=B.build({savedSessions:[{window:{tabs:[originalTab,{url:'https://clean.example/',title:'Keep'}]}}]});
 assert.deepEqual(exported.savedSessions[0].window.tabs,[{url:'https://site.example/path#part',title:'Open https://site.example/path#part'},{url:'https://clean.example/',title:'Keep'}]);
 assert.equal(originalTab.url,rawUrl,'portable export does not mutate the live tab');
 assert.equal(JSON.stringify(exported).includes('fixture-secret'),false);
 const mutate=require('../electron/profile-mutation.js').createProfileMutation;
 const shared={siteNotes:{},savedSessions:[],language:'ar'};let queuedWrites=0,done;
 const pause=new Promise(r=>{done=r});
 const queue=mutate({getStore:()=>shared,persist:async()=>{if(++queuedWrites===1){await pause;return false}return true}});
 const failing=queue(()=>({language:'en'})),notes=queue(()=>({siteNotes:{a:'retained'}})),session=queue(()=>({savedSessions:['fixture']}));
 await Promise.resolve();assert.equal(queuedWrites,1,'other operations wait for the in-flight durable write');
 done();assert.equal(await failing,null);await Promise.all([notes,session]);
 assert.deepEqual(shared,{siteNotes:{a:'retained'},savedSessions:['fixture'],language:'ar'});
 assert.equal(queuedWrites,3,'failure does not poison other durable mutations');
 // Hark's session goes through the same idempotent permission/download preparation.
 let tracked=0,attached=0;const callbacks={},ses={on:(n,fn)=>{assert(!callbacks[n]);callbacks[n]=fn},webRequest:{onResponseStarted:()=>{}},setPermissionCheckHandler:fn=>ses.check=fn,setPermissionRequestHandler:fn=>ses.request=fn,setUserAgent(){}};
 const permissionContext={harkServiceFor:()=>({service:{ownContents:()=>({signal:{aborted:false},on:(wc,event,fn)=>wc.on(event,fn),own(){}})}}),WeakSet,Set,URL,store:{sitePermissions:{}},mediaCatalog:{observe(){}},trackDownload:()=>tracked++,harkContents:new Set(),harkHintSessions:new WeakSet(),screenShare:null,browserUserAgent:'fixture',normalizeClientHints(){},process:{versions:{chrome:'1'}},browserVpn:null,adblock:{attach:()=>attached++}};
 vm.createContext(permissionContext);vm.runInContext(slice('const preparedDownloadSessions=', '\nreturn {',fs.readFileSync(path.join(__dirname,'../electron/downloads-controller.js'),'utf8')),permissionContext);
 permissionContext.getAdblock=()=>permissionContext.adblock;permissionContext.getBrowserVpn=()=>permissionContext.browserVpn;
 vm.runInContext(slice('function configureHarkContents(', 'function createHarkView(',harkSource),permissionContext);
 const contents={session:ses,once(){},on(){},setUserAgent(){},setWindowOpenHandler(){}};
 permissionContext.configureHarkContents({},contents);permissionContext.configureHarkContents({},contents);
 for(const permission of ['geolocation','notifications','media','clipboard-read','usb','display-capture'])assert.equal(ses.check(null,permission,'https://app.hark.com'),false);
 permissionContext.store.sitePermissions['https://app.hark.com']={media:'allow'};assert.equal(ses.check(null,'media','https://app.hark.com'),true);
 assert.equal(ses.check(null,'media','https://other.example'),false);callbacks['will-download']({}, {},{});assert.equal(tracked,1);assert(attached>0);
 // Async clipboard rejection must be reported before an operation returns success.
 const actions={};let resolveCopy;const pending=new Promise(resolve=>resolveCopy=resolve);
 const clip={handle:(n,fn)=>actions[n]=fn,vaultEntries:()=>[first],VAULT:V,clipboard:{writeText:()=>pending,readText:()=>'',clear:()=>{}},
  dialog:{showMessageBox:async()=>({response:0})},nativeText:key=>key,setTimeout:()=>({unref(){}})};
 vm.runInNewContext(vaultSlice("handle('vault-list',","handle('vault-save',"),clip);
 let completed=false;const copying=actions['vault-password-action']({private:false},'old','copy').then(value=>{completed=true;return value});await Promise.resolve();assert.equal(completed,false);resolveCopy();assert.equal((await copying).ok,true);
 clip.clipboard.writeText=async()=>{throw Error('clipboard unavailable')};assert.equal((await actions['vault-password-action']({private:false},'old','copy')).ok,false);
 // The error log redacts secrets. (The task-store recovery case went with the removed Tasks feature.)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-audit-recovery-'));
 try{
  const log=require('../electron/error-log.js').createErrorLog({directory:dir});log.write('test','https://alice:url-secret@example.test/reset/path-secret?token=query-secret',{password:'object-secret',nested:{access_token:'nested-secret'},message:'Bearer bearer-secret'});
  const recorded=fs.readFileSync(log.file,'utf8');for(const secret of ['url-secret','path-secret','query-secret','object-secret','nested-secret','bearer-secret'])assert(!recorded.includes(secret),secret+' must be redacted');assert(recorded.includes('example.test'));
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 // Exhausted first-party icon discovery must not disclose the host to public providers.
 const requests=[],service=require('../electron/site-icons.js').createWebsiteIconService({}, {},()=>{},async url=>{requests.push(url);return new Response(null,{status:404})});
 assert.equal(await service.getIcon('https://private-project.example.corp'),'');assert(requests.length>0);assert(requests.every(url=>new URL(url).hostname==='private-project.example.corp'));
 console.log('PASS audit recovery regressions: vault preservation/failing writes, exact origins, inherited field keys/budget, note destination, folder cycles, Hark permissions/downloads, async clipboard, log redaction and first-party icons.');
})().catch(error=>{console.error(error);process.exitCode=1});
