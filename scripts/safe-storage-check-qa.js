'use strict';
// B15: Electron 45 deprecates safeStorage.isEncryptionAvailable() in favour of the async isAsyncEncryptionAvailable(), and
// (owner 2026-12-07) encryptString / decryptString in favour of encryptStringAsync / decryptStringAsync. The check lives in
// electron/safe-storage-check.js (async, primed at startup, cached); encryption in electron/safe-crypto.js. A runtime
// without the async API counts as unavailable: no deprecated synchronous call is left anywhere in electron/.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const CHECK=require('../electron/safe-storage-check.js');
const VPN=require('../electron/vpn/kinan-vpn.js');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
// No deprecated synchronous safeStorage call in the application (comments aside).
for(const file of require('./electron-files.js').electronFiles()){
 const code=read('electron/'+file).split(/\r?\n/).filter(line=>!/^\s*(\/\/|\*)/.test(line)).join('\n');
 assert(!/\.(isEncryptionAvailable|encryptString|decryptString)\s*\(/.test(code),'electron/'+file+' calls a deprecated synchronous safeStorage method');
}
assert(/prepareEncryption\(safeStorage\)/.test(read('electron/main.js')),'main primes the async check before the VPNs start');
assert(/await SAFE\.warm\(safeStorage,/.test(read('electron/main.js')),'main decrypts the stored blobs before the first window');
const modern=(ok,{delay=0}={})=>{const s=fakeSafeStorage({available:ok,delay});Object.defineProperty(s,'asked',{get:()=>s.calls.available});return s};
(async()=>{
 // Not known yet: report unavailable (never plain text), start the async check, and answer from the cache afterwards.
 {const s=modern(true,{delay:5});
  assert.equal(CHECK.encryptionAvailable(s),false,'unknown counts as unavailable');
  assert.equal(await CHECK.prepareEncryption(s),true);assert.equal(CHECK.encryptionAvailable(s),true);
  assert.equal(await CHECK.prepareEncryption(s),true);assert.equal(s.asked,1,'the async check runs once and is cached');}
 {const s=modern(false);await CHECK.prepareEncryption(s);assert.equal(CHECK.encryptionAvailable(s),false);
  assert.equal((await VPN.encodeProfiles([],s)).method,'unavailable','no encryption, nothing saved');}
 {const s={isAsyncEncryptionAvailable:()=>Promise.reject(Error('x')),isEncryptionAvailable(){throw Error('sync')}};
  assert.equal(await CHECK.prepareEncryption(s),false,'a failing check is unavailable');}
 // A runtime without the async API: unavailable, and the sync call is never made.
 assert.equal(CHECK.encryptionAvailable({isEncryptionAvailable:()=>{throw Error('deprecated sync call made')}}),false);
 assert.equal(await CHECK.prepareEncryption({isEncryptionAvailable:()=>{throw Error('deprecated sync call made')}}),false);
 assert.equal(CHECK.encryptionAvailable(null),false);
 // kinan-vpn: profiles round-trip and state() reports protection.
 {const s=modern(true);await CHECK.prepareEncryption(s);
  const conf='[Interface]\nPrivateKey=yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk=\nAddress=10.0.0.2/32\n[Peer]\nPublicKey=xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg=\nAllowedIPs=0.0.0.0/0\nEndpoint=198.51.100.1:51820\n';
  let saved=null;
  const bridge=VPN.createKinanVpnBridge({platform:'linux',safeStorageModule:s,userDataPath:require('node:os').tmpdir(),broker:{available:()=>false,request:async()=>null,close(){}}});
  const imported=await bridge.importProfile(null,'Home',conf,c=>{saved=c;return true});
  assert.equal(imported.ok,true,'import saves an encrypted profile: '+JSON.stringify(imported));assert.equal(saved.method,'safeStorage');
  const state=await bridge.state(saved);assert.equal(state.protectionAvailable,true);assert.equal(state.profiles.length,1);
  const fresh=modern(true);const late=VPN.createKinanVpnBridge({platform:'linux',safeStorageModule:fresh,broker:{available:()=>false,request:async()=>null,close(){}}});
  const lateState=await late.state(saved);
  assert.equal(lateState.protectionAvailable,true,'state() waits for the async check instead of reporting no protection');assert.equal(lateState.profiles.length,1);}
 // browser-vpn-setup: the WARP account is encrypted and read back; never stored without protection.
 {const s=modern(true);await CHECK.prepareEncryption(s);const store={};
  const setup=require('../electron/vpn/browser-vpn-setup.js').createBrowserVpnSetup({getStore:()=>store,persist:()=>true,safeStorage:s});
  assert.equal(await setup.saveBrowserVpnAccount({id:'a'}),true);assert.deepEqual(setup.browserVpnAccount(),{id:'a'});
  assert(!Buffer.from(store.browserVpnAccount,'base64').toString('latin1').includes('"id"'),'the account is encrypted');
  const next=modern(true);await CHECK.prepareEncryption(next);const store1={browserVpnAccount:store.browserVpnAccount};
  const setup1=require('../electron/vpn/browser-vpn-setup.js').createBrowserVpnSetup({getStore:()=>store1,persist:()=>true,safeStorage:next});
  assert.deepEqual(await setup1.browserVpnAccountAsync(),{id:'a'},'read back after a restart');assert.deepEqual(setup1.browserVpnAccount(),{id:'a'});
  const off=modern(false);await CHECK.prepareEncryption(off);const store2={browserVpnAccount:store.browserVpnAccount};
  const setup2=require('../electron/vpn/browser-vpn-setup.js').createBrowserVpnSetup({getStore:()=>store2,persist:()=>true,safeStorage:off});
  assert.equal(setup2.browserVpnAccount(),null);assert.equal(await setup2.saveBrowserVpnAccount({id:'b'}),false,'never stores the key unencrypted');
  assert.equal(store2.browserVpnAccount,store.browserVpnAccount,'the stored account is left as it was');}
 // secure-vault.js and video-subtitles.js: fail closed on Windows (never a plaintext vault, never plaintext secrets), and
 // Linux basic_text (a fixed key, no protection) counts as unavailable, as the old sync encryptor said.
 {const VAULT=require('../electron/vault/secure-vault.js'),SUBS=require('../electron/subtitles/video-subtitles.js');
  const asWindows=async fn=>{const d=Object.getOwnPropertyDescriptor(process,'platform');Object.defineProperty(process,'platform',{value:'win32'});try{return await fn()}finally{Object.defineProperty(process,'platform',d)}};
  const entry=[{category:'password',origin:'https://example.com',username:'a',password:'b'}];
  const subsOn=s=>{let blob='';return SUBS.createSecretStore({safeStorage:s,getBlob:()=>blob,setBlob:b=>{blob=b;return true}})};
  {const s=modern(true,{delay:5});
   assert.equal(VAULT.encryptionAvailable(s),false,'vault: unknown counts as unavailable');
   assert.equal(VAULT.protectionState(s,'win32'),'unavailable');
   await CHECK.prepareEncryption(s);
   assert.equal(VAULT.encryptionAvailable(s),true);assert.equal(VAULT.protectionState(s,'win32'),'os');
   const enc=await asWindows(()=>VAULT.encode(entry,s));assert.equal(enc.method,'safeStorage');
   const back=VAULT.read(enc,s);assert.equal(back.ok,true);assert.equal(back.entries[0].username,'a');
   const subs=subsOn(s);assert.deepEqual(await subs.write({subdlKey:'k'}),{ok:true});assert.equal(subs.read().subdlKey,'k');assert.equal(subs.available(),true);}
  {const s=modern(false);await CHECK.prepareEncryption(s);
   assert.equal((await asWindows(()=>VAULT.encode(entry,s))).method,'unavailable','vault: no plaintext on Windows without protection');
   assert.deepEqual(await subsOn(s).write({subdlKey:'k'}),{ok:false,error:'no-encryption'});}
  {const s=fakeSafeStorage({failEncrypt:true});await CHECK.prepareEncryption(s);
   await assert.rejects(()=>asWindows(()=>VAULT.encode(entry,s)),/Encryption is not available/,'an encryptor that fails throws (the caller keeps the old vault)');
   assert.deepEqual(await subsOn(s).write({subdlKey:'k'}),{ok:false,error:'no-encryption'});}
  if(process.platform==='linux'){const s=fakeSafeStorage({backend:'basic_text'});await CHECK.prepareEncryption(s);
   assert.equal(VAULT.encryptionAvailable(s),false,'basic_text is not protection');
   assert.notEqual((await VAULT.encode(entry,s)).method,'safeStorage','basic_text: never claimed as protected');
   assert.deepEqual(await subsOn(s).write({subdlKey:'k'}),{ok:false,error:'no-encryption'});}
  assert.equal(VAULT.encryptionAvailable({isEncryptionAvailable:()=>true}),false,'no async API: unavailable');
  assert.equal(VAULT.encryptionAvailable(null),false);}
 console.log('safe-storage check QA passed');
})().catch(e=>{console.error(e);process.exit(1)});
