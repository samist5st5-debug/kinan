'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const {loadProfileStore,loadProfileStoreAsync,saveProfileStore,saveProfileStoreAsync}=require('../electron/profile-store.js'),{createUpgradeSnapshot}=require('../electron/upgrade-snapshot.js');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const PROTECTION=require('../electron/profile-protection.js'),BACKUP=require('../electron/backup.js');
const moduleFile=path.join(__dirname,'../electron/profile-store.js'),moduleSource=fs.readFileSync(moduleFile,'utf8');
const fromStore=require('node:module').createRequire(moduleFile);
const {fileErrorCode}=require('../electron/error-log.js');
function failingStore(intercept){const m={exports:{}};vm.runInNewContext(moduleSource,{module:m,exports:m.exports,process,Buffer,console,require:name=>name==='node:fs'?new Proxy(fs,{get:(target,key)=>intercept[key]||target[key]}):fromStore(name)});return m.exports}
async function freshSafe(options={}){const s=fakeSafeStorage(options);await require('../electron/safe-storage-check.js').prepareEncryption(s);return s}
if(process.argv[2]==='--interrupt'){
 const file=process.argv[3],point=process.argv[4];let fired=false;
 const injected=failingStore({writeFileSync:(...args)=>{const value=fs.writeFileSync(...args);if(point==='temporary-written'&&!fired){fired=true;process.exit(61)}return value},renameSync:(from,to)=>{if(point==='before-primary-rename'&&to===file)process.exit(62);return fs.renameSync(from,to)}});
 injected.saveProfileStore(file,{bookmarks:[{title:'New'}]});process.exit(0);
}
if(process.argv[2]==='--interrupt-protected'){
 const file=process.argv[3],point=process.argv[4];
 (async()=>{
  const safe=await freshSafe();
  if(point==='temporary-written'){
   const realOpen=fs.promises.open;
   fs.promises.open=async(filePath,...args)=>{
    const handle=await realOpen.call(fs.promises,filePath,...args);
    if(typeof filePath==='string'&&filePath.startsWith(file+'.')&&!filePath.startsWith(file+'.bak.')&&filePath.endsWith('.tmp')){
     const write=handle.writeFile.bind(handle);
     handle.writeFile=async(...a)=>{const result=await write(...a);process.exit(63);return result};
    }
    return handle;
   };
  }
  if(point==='before-primary-rename'){
   const realRename=fs.renameSync;
   fs.renameSync=(from,to)=>{if(to===file)process.exit(64);return realRename(from,to)};
  }
  await saveProfileStoreAsync(file,{language:'ar',searchEngine:'qwant',history:[{url:'https://interrupted-dummy.test/',title:'Interrupted',at:99}]},undefined,()=>true,{safeStorage:safe});
  process.exit(0);
 })().catch(error=>{console.error(error);process.exit(66)});
}else if(process.argv[2]==='--interrupt'){
 // handled above
}else (async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-data-safety-')),file=path.join(dir,'kinan-data.json'),old={bookmarks:[{title:'Old'}],vault:{method:'safeStorage',data:'synthetic-cipher'},videoSkip:{enabled:false}};
 const pdir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-profile-protect-'));
 try{
  saveProfileStore(file,old);const original=fs.readFileSync(file);
  for(const code of ['ENOSPC','EACCES']){
   const failing=failingStore({writeFileSync:()=>{throw Object.assign(Error('fixture write failed'),{code})}});
   assert.throws(()=>failing.saveProfileStore(file,{bookmarks:[]}),e=>e.code===code);assert.deepEqual(loadProfileStore(file).value,old);assert.deepEqual(fs.readFileSync(file),original);
  }
  for(const point of ['temporary-written','before-primary-rename']){
   const worker=spawnSync(process.execPath,[__filename,'--interrupt',file,point],{encoding:'utf8'});assert([61,62].includes(worker.status),worker.stderr);assert.deepEqual(loadProfileStore(file).value,old);
  }
  fs.writeFileSync(path.join(dir,'kinan-tasks.json'),JSON.stringify({tasks:[],history:[]}));
  const isolated=path.join(pdir,'rolling');fs.mkdirSync(isolated);const rolling=path.join(isolated,'kinan-data.json');
  const legacy=Buffer.from(JSON.stringify({language:'ar',searchEngine:'google'}));fs.writeFileSync(rolling,legacy);fs.writeFileSync(rolling+'.bak',legacy);
  const isolatedSafe=await freshSafe();const put=engine=>saveProfileStoreAsync(rolling,{language:'ar',searchEngine:engine},undefined,()=>true,{safeStorage:isolatedSafe});
  const ordinary={directory:isolated,version:'0.9.171'};assert.equal(createUpgradeSnapshot(ordinary).status,'created');
  const migration={...ordinary,migration:'profile-protection-v1'};assert.equal(createUpgradeSnapshot(migration).status,'created');assert.equal(createUpgradeSnapshot(migration).status,'existing');
  const migrationFixtureBytes=path.join(isolated,'recovery/0.9.171-profile-protection-v1/kinan-data.json');assert.deepEqual(fs.readFileSync(migrationFixtureBytes),legacy);
  await put('bing');await put('qwant');await put('brave');assert.deepEqual(fs.readFileSync(rolling+'.bak'),legacy);
  assert.equal(JSON.parse(fs.readFileSync(rolling+'.protected.bak','utf8')).format,'kinan-profile');
  fs.writeFileSync(rolling+'.protected.bak','{damaged');assert.equal(await put('bing'),true);
  assert.equal(JSON.parse(fs.readFileSync(rolling+'.protected.bak','utf8')).format,'kinan-profile');
  fs.writeFileSync(rolling,'{damaged');const restored=await loadProfileStoreAsync(rolling,{safeStorage:isolatedSafe});assert.equal(restored.status,'recovered');assert.equal(restored.value.searchEngine,'brave');
  { const later=path.join(pdir,'later');fs.mkdirSync(later);const second={...migration,directory:later};
  assert.equal(createUpgradeSnapshot(second).status,'new-profile');fs.writeFileSync(path.join(later,'kinan-data.json'),legacy);
  assert.equal(createUpgradeSnapshot(second).status,'created');assert.equal(createUpgradeSnapshot(second).status,'existing');
  assert.deepEqual(fs.readFileSync(path.join(later,'recovery/0.9.171-profile-protection-v1-populated/kinan-data.json')),legacy); }
  fs.appendFileSync(migrationFixtureBytes,' ');assert.throws(()=>createUpgradeSnapshot(migration),/invalid-recovery-point/);
  console.log('PASS same-version snapshot verification and rolling protected recovery beside an unchanged legacy archive');
  const snapshot=createUpgradeSnapshot({directory:dir,version:'0.9.1-rc.7'});assert.equal(snapshot.status,'created');assert.deepEqual(fs.readFileSync(path.join(dir,'recovery/0.9.1-rc.7/kinan-data.json')),original);
  assert.equal(createUpgradeSnapshot({directory:dir,version:'0.9.1-rc.7'}).status,'existing');
  fs.writeFileSync(file,'{broken');assert.deepEqual(fs.readFileSync(path.join(dir,'recovery/0.9.1-rc.7/kinan-data.json')),original);fs.writeFileSync(file,original);
  const failingFS=new Proxy(fs,{get:(target,key)=>key==='writeFileSync'?()=>{throw Object.assign(Error('disk full'),{code:'ENOSPC'})}:target[key]});
  assert.throws(()=>createUpgradeSnapshot({directory:dir,version:'0.9.1-rc.8',fsModule:failingFS}),/disk full/);assert.deepEqual(fs.readFileSync(file),original);assert(!fs.existsSync(path.join(dir,'recovery/0.9.1-rc.8')));
  assert.throws(()=>createUpgradeSnapshot({directory:dir,version:'../../escape'}),/invalid-snapshot-version/);
  const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8'),handlers={};let toggles=0,store={bookmarks:[{title:'Keep'}],language:'ar',adBlockEnabled:true};const initial=store;
  require('../electron/backup-ipc.js').registerBackupIpc({handle:(name,fn)=>handlers[name]=fn,getStore:()=>store,setStore:next=>{store=next},persist:()=>false,backupValidators:{},profiles:new Map(),notify(){},windowTitle:()=>'',
   services:{updateSettings:async()=>{toggles++}},getAdBlocker:()=>({setCookieBlocking:()=>toggles++}),nativeText:x=>x,
   BACKUP:{MAX_BYTES:100,parse:()=>({}),plan:()=>({}),summary:()=>({bookmarks:1}),apply:()=>({bookmarks:[],adBlockEnabled:false})},fs:{promises:{stat:async()=>({size:2}),readFile:async()=>'{}'}},
   dialog:{showOpenDialog:async()=>({canceled:false,filePaths:['fixture']}),showMessageBox:async()=>({response:1})},app:{getPath:()=>''},path});
  assert.equal((await handlers['backup-import']({private:false})).status,'failed');assert.equal(store,initial,'a failed save restores the previous data');assert.equal(toggles,0);
  let quit=false,initialised=false,reported='';
  const ready=main.indexOf('app.whenReady().then(async()=>{'),bodyStart=ready+'app.whenReady().then(async()=>{'.length,bodyEnd=main.indexOf('  storePath=',bodyStart);
  const blocked={SAFE_MODE:false,fileErrorCode,require:()=>({createUpgradeSnapshot:()=>{throw Error('ENOSPC')}}),app:{getPath:()=>dir,quit:()=>{quit=true}},APPLICATION_VERSION:'0.9.1-rc.7',console:{error(){}},nativeText:key=>key,dialog:{showErrorBox:(_title,message)=>{reported=message}},initialise:()=>{initialised=true}};
  await vm.runInNewContext('(async()=>{'+main.slice(bodyStart,bodyEnd)+'initialise()})()',blocked);assert(quit);assert(!initialised);assert.equal(reported,'profileSnapshotBlocked');

  // --- Encrypted profile and local backups with synthetic data ---
  const safe=await freshSafe();
  const sourceUrl='https://dummy-user:dummy-pass@example.test/path?view=list#top',cleanUrl='https://example.test/path?view=list#top';
  const markerList=['dummy-user','dummy-pass','clipboard-dummy-marker','capture-dummy-marker','note-dummy-marker','account-dummy-marker','vault-dummy-marker','fields-dummy-marker','vpn-dummy-marker','kinan-vpn-dummy-marker','subtitles-dummy-marker'];
  const dummy={language:'ar',searchEngine:'google',
   history:[{url:sourceUrl,title:'Open '+sourceUrl,at:1}],floatingHistory:[{url:sourceUrl,title:'Open '+sourceUrl,at:2}],
   clipboardHistory:['clipboard-dummy-marker'],captureHistory:[{path:'capture-dummy-marker'}],
   siteNotes:{'site:example.test':{text:'note-dummy-marker',updatedAt:1}},
   accounts:[{id:'aabbccddeeff',name:'account-dummy-marker',color:'teal',createdAt:1}],
   vault:{version:1,method:'safeStorage',data:'vault-dummy-marker'},fieldHistory:{version:1,method:'safeStorage',data:'fields-dummy-marker'},
   browserVpnAccount:'vpn-dummy-marker',kinanVpn:{version:1,method:'safeStorage',data:'kinan-vpn-dummy-marker'},
   videoSubtitles:{enabled:true,secrets:'subtitles-dummy-marker'},bookmarks:[{url:'https://bookmark-dummy.test/',title:'Bookmark'}],
   savedSessions:[{id:'s1',name:'Session',savedAt:1,window:{activeIndex:0,groups:[],tabs:[{url:sourceUrl,title:'Open '+sourceUrl}]}}]};
  const assertProtectedText=(text,label)=>{for(const marker of markerList)assert(!text.includes(marker),label+' must not contain '+marker);assert.equal(JSON.parse(text).format,PROTECTION.FORMAT,label+' is a protected envelope')};
  const assertBackupExcludesSecrets=(value,label)=>{const text=JSON.stringify(BACKUP.build(value,{version:'fixture'}));for(const marker of ['vault-dummy-marker','fields-dummy-marker','vpn-dummy-marker','kinan-vpn-dummy-marker','subtitles-dummy-marker','clipboard-dummy-marker','capture-dummy-marker','account-dummy-marker','dummy-user','dummy-pass'])assert(!text.includes(marker),label+' must not contain '+marker)};

  // 1) New profile: write a protected document and read it back; history and floating history are cleaned before protection.
  const newFile=path.join(pdir,'kinan-data.json');
  assert.equal(await saveProfileStoreAsync(newFile,dummy,undefined,()=>true,{safeStorage:safe}),true);
  assertProtectedText(fs.readFileSync(newFile,'utf8'),'new primary');
  const loadedNew=await loadProfileStoreAsync(newFile,{safeStorage:safe});
  assert.equal(loadedNew.status,'primary');
  assert.deepEqual(loadedNew.value.history,[{url:cleanUrl,title:'Open '+cleanUrl,at:1}]);
  assert.equal(loadedNew.value.floatingHistory[0].url,cleanUrl);assert.equal(loadedNew.value.floatingHistory[0].title,'Open '+cleanUrl);
  assert.equal(loadedNew.value.clipboardHistory[0],'clipboard-dummy-marker');assert.equal(loadedNew.value.accounts[0].name,'account-dummy-marker');assert.equal(loadedNew.value.vault.data,'vault-dummy-marker');
  assertBackupExcludesSecrets(loadedNew.value,'portable backup');
  assert.equal(await saveProfileStoreAsync(newFile,{...loadedNew.value,searchEngine:'bing'},undefined,()=>true,{safeStorage:safe}),true);
  assertProtectedText(fs.readFileSync(newFile,'utf8'),'second primary');assertProtectedText(fs.readFileSync(newFile+'.bak','utf8'),'new local backup');
  assert.equal((await loadProfileStoreAsync(newFile,{safeStorage:safe})).value.searchEngine,'bing');
  assert.equal((await loadProfileStoreAsync(newFile+'.bak',{safeStorage:safe})).value.searchEngine,'google');

  // 2) Legacy profile migration: source remains readable/cleanable in memory and migrates on the next save.
  const legacyText=JSON.stringify(dummy),legacyFile=path.join(pdir,'legacy.json');
  fs.writeFileSync(legacyFile,legacyText);
  const migrated=await loadProfileStoreAsync(legacyFile,{safeStorage:safe});
  assert.equal(migrated.status,'primary');assert.deepEqual(migrated.value.history,[{url:cleanUrl,title:'Open '+cleanUrl,at:1}]);
  assert.equal(fs.readFileSync(legacyFile,'utf8'),legacyText,'reading a legacy source does not change it');
  assert.equal(await saveProfileStoreAsync(legacyFile,migrated.value,undefined,()=>true,{safeStorage:safe}),true);
  assertProtectedText(fs.readFileSync(legacyFile,'utf8'),'migrated primary');assertProtectedText(fs.readFileSync(legacyFile+'.bak','utf8'),'migrated backup');
  assert.deepEqual((await loadProfileStoreAsync(legacyFile,{safeStorage:safe})).value.history,migrated.value.history);

  // Queue the later operation before the first save resolves; it must plan after rollback.
  const memory={siteNotes:{initial:'note'},history:['existing']};
  const {createProfileMutation}=require('../electron/profile-mutation.js');
  const held=Promise.withResolvers(),started=Promise.withResolvers();let writes=0;
  const mutate=createProfileMutation({getStore:()=>memory,persist:()=>{if(++writes===1){started.resolve();return held.promise}return true}});
  const failed=mutate(()=>({siteNotes:{failed:'draft'}}));
  await started.promise;
  const later=mutate(current=>({siteNotes:{...current.siteNotes,later:'kept'}}));
  memory.history.push('newer history');
  held.resolve(false);assert.equal(await failed,null);
  assert.deepEqual((await later).changedKeys,['siteNotes']);
  assert.deepEqual(memory,{siteNotes:{initial:'note',later:'kept'},history:['existing','newer history']});
  const cas=createProfileMutation({getStore:()=>memory,persist:async()=>{memory.siteNotes.immediate='also kept';return false}});
  assert.equal(await cas(()=>({siteNotes:{...memory.siteNotes,independent:'draft'}})),null);
  assert.equal(memory.siteNotes.immediate,'also kept','rollback never replaces a concurrently edited key');
  // A future protected envelope is not corrupt, so neither recovery nor save can replace it.
  const futureFile=path.join(pdir,'future-profile.json');
  const futureText=JSON.stringify({format:PROTECTION.FORMAT,version:PROTECTION.VERSION+1,method:'future',data:'fixture'});
  const otherFormatText=JSON.stringify({format:'custom-fixture',version:99,searchEngine:'bing'});
  fs.writeFileSync(futureFile,futureText);
  fs.writeFileSync(futureFile+'.bak',otherFormatText);
  assert.throws(()=>loadProfileStore(futureFile),{code:'KINAN_PROFILE_VERSION_UNSUPPORTED'});
  await assert.rejects(()=>loadProfileStoreAsync(futureFile,{safeStorage:safe}),{code:'KINAN_PROFILE_VERSION_UNSUPPORTED'});
  assert.throws(()=>saveProfileStore(futureFile,{searchEngine:'google'}),{code:'KINAN_PROFILE_VERSION_UNSUPPORTED'});
  await assert.rejects(()=>saveProfileStoreAsync(futureFile,{searchEngine:'google'},undefined,()=>true,{safeStorage:safe}),{code:'KINAN_PROFILE_VERSION_UNSUPPORTED'});
  assert.equal(fs.readFileSync(futureFile,'utf8'),futureText);
  assert.equal(fs.readFileSync(futureFile+'.bak','utf8'),otherFormatText);
  assert.equal((await loadProfileStoreAsync(futureFile+'.bak',{safeStorage:safe})).value.format,'custom-fixture');
  // A locked protected primary must never fall through to its older plaintext backup.
  const lockedFile=path.join(dir,'locked-profile.json');
  fs.copyFileSync(newFile,lockedFile);
  fs.writeFileSync(lockedFile+'.bak',JSON.stringify({searchEngine:'google'}));
  const lockedPrimary=fs.readFileSync(lockedFile);
  const lockedBackup=fs.readFileSync(lockedFile+'.bak');
  const decryptLocked={...safe,decryptStringAsync:async()=>{throw Error('temporary store lock')}};
  await assert.rejects(()=>loadProfileStoreAsync(lockedFile,{safeStorage:decryptLocked}),{code:'KINAN_PROFILE_PROTECTION_LOCKED'});
  await assert.rejects(()=>saveProfileStoreAsync(lockedFile,{searchEngine:'test'},undefined,()=>true,{safeStorage:decryptLocked}),{code:'KINAN_PROFILE_PROTECTION_LOCKED'});
  assert.deepEqual(fs.readFileSync(lockedFile),lockedPrimary);
  assert.deepEqual(fs.readFileSync(lockedFile+'.bak'),lockedBackup);
  // 3) Old backup restore: source .bak and damaged primary remain unchanged while reading and after a new protected save.
  const migrationFile=path.join(pdir,'migration.json'),oldBak=JSON.stringify({...dummy,language:'en',history:[{url:sourceUrl,title:'Old backup '+sourceUrl,at:9}]});
  fs.writeFileSync(migrationFile,legacyText);fs.writeFileSync(migrationFile+'.bak',oldBak);const oldBakBytes=fs.readFileSync(migrationFile+'.bak');
  assert.equal(await saveProfileStoreAsync(migrationFile,(await loadProfileStoreAsync(migrationFile,{safeStorage:safe})).value,undefined,()=>true,{safeStorage:safe}),true);
  assertProtectedText(fs.readFileSync(migrationFile,'utf8'),'migrating primary');assert.deepEqual(fs.readFileSync(migrationFile+'.bak'),oldBakBytes,'old backup is left as it was');
  const restoreFile=path.join(pdir,'restore.json'),broken='{"language":';
  fs.writeFileSync(restoreFile,broken);fs.writeFileSync(restoreFile+'.bak',oldBak);const restoreBakBytes=fs.readFileSync(restoreFile+'.bak');
  // Explicit recovery is mandatory for an older plaintext source; refusal must not mutate either file.
  await assert.rejects(()=>loadProfileStoreAsync(restoreFile,{safeStorage:safe}),{code:'KINAN_PROFILE_RECOVERY_REQUIRED'});
  assert.deepEqual(fs.readFileSync(restoreFile+'.bak'),restoreBakBytes);assert.equal(fs.readFileSync(restoreFile,'utf8'),broken);
  let decisions=0;
  await assert.rejects(()=>loadProfileStoreAsync(restoreFile,{safeStorage:safe,confirmOlderRecovery:()=>{decisions++;return false}}),{code:'KINAN_PROFILE_RECOVERY_CANCELLED'});
  assert.equal(decisions,1);assert.deepEqual(fs.readFileSync(restoreFile+'.bak'),restoreBakBytes);assert.equal(fs.readFileSync(restoreFile,'utf8'),broken);
  assert.equal(fs.existsSync(restoreFile+'.protected.bak'),false,'no protected backup was published without consent');
  const recovered=await loadProfileStoreAsync(restoreFile,{safeStorage:safe,confirmOlderRecovery:()=>{decisions++;return true}});
  assert.equal(decisions,2,'explicit consent obtained once for each attempted recovery');
  assert.equal(recovered.status,'recovered');assert.deepEqual(recovered.value.history,[{url:cleanUrl,title:'Old backup '+cleanUrl,at:9}]);
  assert.deepEqual(fs.readFileSync(restoreFile+'.bak'),restoreBakBytes,'restore source .bak unchanged');assert.equal(fs.readFileSync(restoreFile,'utf8'),broken,'damaged primary unchanged by read');
  assert.equal(await saveProfileStoreAsync(restoreFile,{...recovered.value,searchEngine:'duckduckgo'},undefined,()=>true,{safeStorage:safe}),true);
  assertProtectedText(fs.readFileSync(restoreFile,'utf8'),'restored active primary');assert.deepEqual(fs.readFileSync(restoreFile+'.bak'),restoreBakBytes,'old backup source remains unchanged after protected save');
  const corrupt=fs.readdirSync(pdir).filter(name=>name.startsWith('restore.json.corrupt-'));assert.equal(corrupt.length,1);assert.equal(fs.readFileSync(path.join(pdir,corrupt[0]),'utf8'),broken);
  assert.equal((await loadProfileStoreAsync(restoreFile,{safeStorage:safe})).value.searchEngine,'duckduckgo');

  // 4) Failed encryption and interrupted saves preserve the healthy primary and backup.
  const beforePrimary=fs.readFileSync(newFile),beforeBak=fs.readFileSync(newFile+'.bak');
  for(const options of [{available:false},{failEncrypt:true}]){
   const failingCrypto=await freshSafe(options);
   await assert.rejects(()=>saveProfileStoreAsync(newFile,{...loadedNew.value,searchEngine:'qwant'},undefined,()=>true,{safeStorage:failingCrypto}),/profile-protection-unavailable/);
   assert.deepEqual(fs.readFileSync(newFile),beforePrimary);assert.deepEqual(fs.readFileSync(newFile+'.bak'),beforeBak);
  }
  for(const absent of [undefined,null,{}]){
   await assert.rejects(()=>saveProfileStoreAsync(newFile,{...loadedNew.value,searchEngine:'qwant'},undefined,()=>true,{safeStorage:absent}),/profile-protection-unavailable/);
   assert.deepEqual(fs.readFileSync(newFile),beforePrimary,'explicit protection never writes plaintext');
   assert.deepEqual(fs.readFileSync(newFile+'.bak'),beforeBak);
  }
  let worker=spawnSync(process.execPath,[__filename,'--interrupt-protected',newFile,'temporary-written'],{encoding:'utf8'});
  assert.equal(worker.status,63,worker.stderr);assert.deepEqual(fs.readFileSync(newFile),beforePrimary);assert.deepEqual(fs.readFileSync(newFile+'.bak'),beforeBak);
  worker=spawnSync(process.execPath,[__filename,'--interrupt-protected',newFile,'before-primary-rename'],{encoding:'utf8'});
  assert.equal(worker.status,64,worker.stderr);assert.deepEqual(fs.readFileSync(newFile),beforePrimary);
  const afterInterrupt=await loadProfileStoreAsync(newFile,{safeStorage:safe});assert.equal(afterInterrupt.status,'primary');assert.equal(afterInterrupt.value.searchEngine,'bing');assert.equal(afterInterrupt.value.history[0].url,cleanUrl);
  assert.notEqual((await loadProfileStoreAsync(newFile+'.bak',{safeStorage:safe})).value.searchEngine,'qwant','the interrupted value is not in the backup');
  console.log('PASS data safety: ENOSPC/EACCES, two interrupted writer processes, independent verified version checkpoint, failed restore rollback, encrypted new profile, legacy migration, old-backup restore without source change, failed-encryption rollback and interrupted protected saves.');
 }finally{fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(pdir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
