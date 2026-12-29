'use strict';
// Child of scripts/safe-crypto-qa.js (Electron, headless, --password-store=basic). Reads the fixtures (written by the old
// synchronous encryptString on Linux, under Chromium's fixed plain-text key) from stdin or KINAN_SAFE_CRYPTO_FIXTURES_FILE
// and decrypts them through electron/safe-crypto.js with the REAL decryptStringAsync; then a blob written by
// encryptStringAsync reads back. The old blobs and the basic_text assertion are Linux-only: on Windows the same "v10"
// prefix is DPAPI, so those ciphertexts cannot be opened (the round-trip below still proves the real Windows API).
// basic_text is "unavailable" to safe-crypto.js (no protection), so the backend name is reported as a keyring here.
const {app,safeStorage}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const SAFE=require('../electron/safe-crypto.js');
const deadline=setTimeout(()=>{console.error('safe-crypto runtime timed out');app.exit(1)},25000);
// Windows: Electron's GUI process does not always get a spawnSync input pipe, so the parent may hand the fixtures
// over as a file (KINAN_SAFE_CRYPTO_FIXTURES_FILE); stdin stays the Linux way.
const fixtureFile=process.env.KINAN_SAFE_CRYPTO_FIXTURES_FILE;
let input='';process.stdin.on('data',d=>input+=d);
const stdinDone=new Promise(r=>process.stdin.on('end',r));
app.whenReady().then(async()=>{
 try{
  await stdinDone;if(fixtureFile)input=fs.readFileSync(fixtureFile,'utf8');const FIXTURES=JSON.parse(input);
  const real={isAsyncEncryptionAvailable:()=>safeStorage.isAsyncEncryptionAvailable(),getSelectedStorageBackend:()=>'gnome_libsecret',
   encryptStringAsync:t=>safeStorage.encryptStringAsync(t),decryptStringAsync:b=>safeStorage.decryptStringAsync(b)};
  assert.equal(await SAFE.ready(real),true,'async encryption available');
  const linuxKey=process.platform==='linux';
  if(linuxKey)for(const [name,{text,blob}] of Object.entries(FIXTURES))assert.equal(await SAFE.decrypt(real,blob),text,name+': real decryptStringAsync reads the old blob');
  const blob=await SAFE.encrypt(real,'نص سري');assert.equal(Buffer.from(blob,'base64').subarray(0,3).toString(),'v10','new blobs keep the v10 format');
  const again={...real};assert.equal(await SAFE.decrypt(again,blob),'نص سري');
  if(linuxKey)assert.equal(await SAFE.ready(safeStorage),false,'the real basic_text backend counts as no protection');
  console.log('PASS safe-crypto runtime: '+(linuxKey?Object.keys(FIXTURES).length+' old blobs via real decryptStringAsync; ':'')+'encryptStringAsync round-trip (v10) on '+process.platform);
  clearTimeout(deadline);app.exit(0);
 }catch(e){console.error(e);app.exit(1)}
});
