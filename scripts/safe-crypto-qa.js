'use strict';
// safeStorage async migration (owner 2026-12-07): data written by the old synchronous encryptString must read back
// through the new code (electron/safe-crypto.js -> decryptStringAsync), and nothing is ever written without protection.
// FIXTURES were written by Electron 45.5.0's safeStorage.encryptString (Linux, --password-store=basic with
// setUsePlainTextEncryption, "v10" + Chromium's fixed Linux key) on 2026-12-07. Windows uses the same "v10" prefix with
// its DPAPI-protected key for both APIs (electron/safe-crypto.js header); that is NOT verified on Windows here.
// Node part: the fixtures through safe-crypto.js and every store that reads them, with scripts/fake-safe-storage.js
// (which implements that format and throws on the deprecated sync calls). Electron part (scripts/safe-crypto-runtime.js,
// spawned headless): the same fixtures through the real decryptStringAsync, and encryptStringAsync output read back.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{spawnSync}=require('node:child_process');
const SAFE=require('../electron/safe-crypto.js'),CHECK=require('../electron/safe-storage-check.js'),VAULT=require('../electron/vault/secure-vault.js');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const FIXTURES={
 vault:{"text": "{\"version\":1,\"entries\":[{\"id\":\"e1\",\"category\":\"password\",\"origin\":\"https://example.com\",\"username\":\"سماح\",\"password\":\"p@ss\"}]}", "blob": "djEwEZw6dxRbm4oRmTLOxDjDUS9c7PR8ONzdFWPCnBgFPWqI++OJ98Oq5tRMX23hPiPq+AJylous3YQuvIL4+H/+Z2lqU+7Yt1GDmudCo1rTuC9wSu7Xn16NKmoQh6YLj8cnTOU16RtFQgJDj74qMJ7wiPE0TXAqgJMYdA22km5ZrrKa2CwdBVbEhW3ObcN9OOgD"},
 field:{"text": "{\"example.com\":{\"q\":[\"hello\"]}}", "blob": "djEw5ie98AaRgg+DKUCNNFF7ldwQrXRvq3SbNwYcVzPneM4="},
 vpn:{"text": "{\"privateKey\":\"k\",\"id\":\"acc\"}", "blob": "djEwDVdefBnHzWxyD8ihQZJEA8Uj4JtfmQaolgPPvg/l1so="},
 subs:{"text": "{\"subdlKey\":\"fixture-key\",\"osUser\":\"sami\"}", "blob": "djEwvkIbW4aiEZz4lmyNlQtiAw0Q+6d1VnLfnZn6Jyb1NKEIH/9w71P3qCaueuk8ZN6f"},
 profiles:{"text": "{\"version\":1,\"profiles\":[]}", "blob": "djEw/8rfNnGAjuFk59j7tBWRr9EOlXNTTl9DaNFqcDWSglY="},
 login:{"text": "{\"at\":1,\"cookies\":[{\"name\":\"sid\",\"value\":\"v\",\"domain\":\".shop.example\",\"path\":\"/\",\"secure\":true,\"httpOnly\":true,\"session\":true}]}", "blob": "djEw6VJzGaYqP2r9VAh9c2JV5HurU49h9u4cbz5I/Qk1UqUtOQUV5m8jt3k7z1pzpPFjsdCkyHdxhGI4S5tTZjaD9rAdlNiIWqgHk6WemUFdhKhP5JJ2IFDyczcSwwkC/XOtusmf4pu6Uqim12Iit22TSuDSjN49qn8oTicjHPbNm8ujw3EL0InV0o9AKUqDMPEv"}
};
(async()=>{
 const fresh=async(o)=>{const s=fakeSafeStorage(o);await CHECK.prepareEncryption(s);return s};
 // 1. Every fixture decrypts to its text, in a fresh process (nothing cached), and stays readable synchronously after warm.
 {const s=await fresh();
  for(const [name,{text,blob}] of Object.entries(FIXTURES)){
   assert.equal(Buffer.from(blob,'base64').subarray(0,3).toString(),'v10',name+': old blob is v10');
   assert.equal(SAFE.peek(s,blob,{start:false}),undefined,name+': not decrypted yet reads as unknown, never empty');
   assert.equal(await SAFE.decrypt(s,blob),text,name+': old sync blob reads through the async API');
  }
  const s2=await fresh();assert.equal(await SAFE.warm(s2,Object.values(FIXTURES).map(f=>f.blob)),Object.keys(FIXTURES).length);
  for(const [name,{text,blob}] of Object.entries(FIXTURES))assert.equal(SAFE.peek(s2,blob),text,name+': warm makes it readable synchronously');}
 // 2. The stores read their old data.
 {const s=await fresh();const raw={version:1,method:'safeStorage',data:FIXTURES.vault.blob};
  assert.equal(VAULT.read(raw,s).error,'KINAN_VAULT_LOCKED','vault before start-up decrypt: locked, not empty');
  const r=await VAULT.readAsync(raw,s);assert.equal(r.ok,true);assert.equal(r.entries[0].username,'سماح');assert.equal(r.entries[0].password,'p@ss');}
 {const s=await fresh();const store={fieldHistory:{version:1,method:'safeStorage',data:FIXTURES.field.blob}};
  await SAFE.warm(s,[store.fieldHistory.data]);
  // field-history.normalize drops values older than a year; the fixture text has none, so only readability is checked.
  const fm=require('../electron/vault/field-memory.js').createFieldMemory({getStore:()=>store,persist:()=>true,persistSoon(){},safeStorage:s});fm.reload();assert.equal(fm.readable,true,'old field memory is readable');}
 {const s=await fresh();const store={browserVpnAccount:FIXTURES.vpn.blob};
  const setup=require('../electron/vpn/browser-vpn-setup.js').createBrowserVpnSetup({getStore:()=>store,persist:()=>true,safeStorage:s});
  assert.deepEqual(await setup.browserVpnAccountAsync(),{privateKey:'k',id:'acc'});}
 {const s=await fresh();let blob=FIXTURES.subs.blob;
  const subs=require('../electron/subtitles/video-subtitles.js').createSecretStore({safeStorage:s,getBlob:()=>blob,setBlob:b=>{blob=b;return true}});
  await SAFE.warm(s,[blob]);assert.equal(subs.read().subdlKey,'fixture-key');
  assert.deepEqual(await subs.write({osKey:'new'}),{ok:true});assert.equal(subs.read().osUser,'sami','an update keeps the old keys');assert.notEqual(blob,FIXTURES.subs.blob);}
 {const s=await fresh();assert.deepEqual(await require('../electron/vpn/kinan-vpn.js').decodeProfiles({version:1,method:'safeStorage',data:FIXTURES.profiles.blob},s),[]);}
 {const s=await fresh();const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-sc-'));
  try{const file=path.join(dir,'login.json');fs.writeFileSync(file,JSON.stringify({version:1,data:FIXTURES.login.blob}));
   // The fixture checkpoint is dated 1970: the store purges it as expired, which proves it was decrypted and parsed.
   const set=[];await require('../electron/vault/login-session-store.js').createLoginSessionStore({session:{cookies:{on(){},get:async()=>[],set:async c=>set.push(c),flushStore:async()=>{}},flushStorageData(){}},safeStorage:s,file}).restore();
   assert.equal(fs.existsSync(file),false,'old checkpoint decrypted (and purged as older than 30 days)');}finally{fs.rmSync(dir,{recursive:true,force:true})}}
 // 3. Fail closed: no protection (or Linux basic_text, or no async API) -> encrypt refuses; an unreadable blob is never
 // replaced by an empty one; a written blob is never the plain text.
 {for(const s of [await fresh({available:false}),...(process.platform==='linux'?[await fresh({backend:'basic_text'})]:[]),{isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from(t)}])
   await assert.rejects(()=>SAFE.encrypt(s,'secret'),/unavailable/);
  const s=await fresh({failDecrypt:true});await assert.rejects(()=>SAFE.decrypt(s,FIXTURES.vault.blob));
  assert.equal(SAFE.failed(s,FIXTURES.vault.blob),true);assert.equal(VAULT.read({version:1,method:'safeStorage',data:FIXTURES.vault.blob},s).error,'KINAN_VAULT_RECOVERY_REQUIRED');
  const ok=await fresh();const blob=await SAFE.encrypt(ok,'secret');assert(!Buffer.from(blob,'base64').toString('latin1').includes('secret'));
  assert.equal(SAFE.peek(ok,blob),'secret','a blob just written reads back at once');}
 // 4. Real Electron (headless): the fixtures through decryptStringAsync, and new blobs round-trip.
 // The fixtures go through a file, not a stdin pipe: on Windows Electron's GUI process starts with an empty stdin, so
 // spawnSync input never arrives (measured 2026-12-07; Node children get it, Electron does not). stdin remains for Linux.
 {const fixturesFile=path.join(os.tmpdir(),'kinan-safe-crypto-'+process.pid+'.json');
  fs.writeFileSync(fixturesFile,JSON.stringify(FIXTURES));
  let r;
  try{r=spawnSync(require('electron'),['--no-sandbox','--disable-gpu','--ozone-platform=headless','--password-store=basic',path.join(__dirname,'safe-crypto-runtime.js')],
   {encoding:'utf8',timeout:30000,input:JSON.stringify(FIXTURES),env:{...process.env,ELECTRON_DISABLE_SANDBOX:'1',KINAN_SAFE_CRYPTO_FIXTURES_FILE:fixturesFile}});}
  finally{fs.rmSync(fixturesFile,{force:true});}
  if(r.status!==0||!r.stdout.includes('PASS safe-crypto runtime'))throw Error('runtime: '+r.stdout+'\n'+r.stderr.split('\n').filter(l=>!/dbus|ERROR:|Fontconfig/.test(l)).join('\n'));
  console.log(r.stdout.trim().split('\n').filter(l=>l.startsWith('PASS')).join('\n'));}
 console.log('PASS safe-crypto: '+Object.keys(FIXTURES).length+' blobs written by the old encryptString read through the async API and every store; fail closed; no deprecated sync call.');
})().catch(e=>{console.error(e);process.exit(1)});
