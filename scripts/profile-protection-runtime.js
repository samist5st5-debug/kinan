'use strict';
// Real Electron safeStorage on Windows with an isolated synthetic userData directory. No real profile,
// installed app, network or user data is used.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {app,safeStorage}=require('electron');
const SAFE=require('../electron/safe-crypto.js');
const {saveProfileStoreAsync,loadProfileStoreAsync}=require('../electron/profile-store.js');
const PROTECTION=require('../electron/profile-protection.js');
const deadline=setTimeout(()=>{console.error('profile protection runtime timed out');app.exit(1)},30000);
app.whenReady().then(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-profile-protect-win-'));
 const resolved=fs.realpathSync(root),tmp=fs.realpathSync(os.tmpdir());
 let exitCode=1;
 try{
  assert.equal(path.dirname(resolved).toLowerCase(),tmp.toLowerCase());
  assert(/^kinan-profile-protect-win-[a-z0-9]+$/i.test(path.basename(resolved)));
  app.setPath('userData',resolved);
  let encryptCalls=0,decryptCalls=0;
  const api={
   isAsyncEncryptionAvailable:()=>safeStorage.isAsyncEncryptionAvailable(),
   getSelectedStorageBackend:()=>safeStorage.getSelectedStorageBackend?.(),
   encryptStringAsync:text=>{encryptCalls++;return safeStorage.encryptStringAsync(text)},
   decryptStringAsync:bytes=>{decryptCalls++;return safeStorage.decryptStringAsync(bytes)}
  };
  assert.equal(await SAFE.ready(api),true,'real Windows safeStorage async protection is ready');
  const file=path.join(resolved,'kinan-data.json');
  const source='https://runtime-user:runtime-secret@example.test/path',clean='https://example.test/path';
  const value={language:'en',searchEngine:'google',history:[{url:source,title:'Open '+source,at:1}],clipboardHistory:['clipboard-windows-marker'],vault:{version:1,method:'safeStorage',data:'vault-windows-marker'},siteNotes:{'site:example.test':{text:'note-windows-marker',updatedAt:1}}};
  assert.equal(await saveProfileStoreAsync(file,value,undefined,()=>true,{safeStorage:api}),true);
  const raw=fs.readFileSync(file,'utf8'),envelope=JSON.parse(raw);
  assert.equal(envelope.format,PROTECTION.FORMAT);
  assert.equal(Buffer.from(envelope.data,'base64').subarray(0,3).toString(),'v10','Windows blob uses the Chromium v10 DPAPI format');
  for(const marker of ['runtime-user','runtime-secret','clipboard-windows-marker','vault-windows-marker','note-windows-marker'])assert(!raw.includes(marker),'protected file has no plaintext marker '+marker);
  const loaded=await loadProfileStoreAsync(file,{safeStorage:api});
  assert.equal(loaded.status,'primary');assert.deepEqual(loaded.value.history,[{url:clean,title:'Open '+clean,at:1}]);assert.equal(loaded.value.clipboardHistory[0],'clipboard-windows-marker');assert.equal(loaded.value.siteNotes['site:example.test'].text,'note-windows-marker');
  assert.ok(encryptCalls>=1,'write used real encryptStringAsync');assert.ok(decryptCalls>=1,'read used real decryptStringAsync');
  assert.equal(await saveProfileStoreAsync(file,{...loaded.value,searchEngine:'duckduckgo'},undefined,()=>true,{safeStorage:api}),true);
  assert.equal(JSON.parse(fs.readFileSync(file+'.bak','utf8')).format,PROTECTION.FORMAT);
  assert(!fs.readFileSync(file+'.bak','utf8').includes('clipboard-windows-marker'),'new local backup has no plaintext marker');
  console.log('PASS Windows profile protection runtime: real system safeStorage (v10/DPAPI) encrypted and decrypted a synthetic isolated profile and its new backup without plaintext; encrypt='+encryptCalls+' decrypt='+decryptCalls+'.');
  exitCode=0;
 }catch(error){console.error(error)}
 finally{
  clearTimeout(deadline);
  fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  app.exit(exitCode);
 }
});
