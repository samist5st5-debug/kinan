'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createAppIcons}=require('../electron/app-icons.js');
const {createFieldMemory}=require('../electron/vault/field-memory.js');
const {createKinanVpnBridge,encodeProfiles,parseConfig}=require('../electron/vpn/kinan-vpn.js');
const {fakeSafeStorage}=require('./fake-safe-storage.js');

const root='C:\\Users\\Private Fixture';
function fail(path,code='EACCES'){
  throw Object.assign(new Error('Access denied: '+path),{code,path});
}
function capture(t){
  const warnings=[];
  t.mock.method(console,'warn',(...args)=>warnings.push(args));
  return warnings;
}

test('shortcut and icon failures keep only system codes',async t=>{
  const warnings=capture(t);
  const link=root+'\\Private.lnk';
  t.mock.method(fs,'statSync',()=>({mtimeMs:1}));
  t.mock.method(fs,'existsSync',path=>path!==link);
  const icons=createAppIcons({getStore:()=>({}),appIconCache:new Map(),
    shell:{readShortcutLink:path=>fail(path)},app:{getFileIcon:path=>fail(path,'PrivateCode')}});
  assert.equal(await icons.systemAppIcon(link),'');
  assert.equal(await icons.systemAppIcon(root+'\\Private.txt'),'');
  assert.deepEqual(warnings,[
    ['Unable to resolve shortcut icon:','EACCES'],
    ['Windows icon extraction failed:','UNKNOWN']
  ]);
});

test('field history persistence failure hides profile path',async t=>{
  const warnings=capture(t);
  const safeStorage=fakeSafeStorage();
  assert.ok(await require('../electron/safe-crypto.js').ready(safeStorage));
  const fields=createFieldMemory({getStore:()=>({}),safeStorage,
    persist:()=>fail(root+'\\profile.json')});
  assert.equal(await fields.save(true),false);
  assert.deepEqual(warnings,[['Field history save failed:','EACCES']]);
});

test('VPN recovery and config cleanup omit private details',async t=>{
  const warnings=capture(t);
  const safe=fakeSafeStorage();
  const key='A'.repeat(43)+'=';
  const config=parseConfig('[Interface]\nPrivateKey = '+key+'\nAddress = 10.8.0.2/32\n[Peer]\nPublicKey = '+key+'\nAllowedIPs = 0.0.0.0/0\nEndpoint = vpn.example.com:51820\n');
  const id='p12345678';
  const encoded=await encodeProfiles([{id,name:'Private Fixture',config}],safe);
  const locked=fakeSafeStorage();
  t.mock.method(locked,'decryptStringAsync',async()=>fail('Private Fixture','EPERM'));
  const bridge=storage=>createKinanVpnBridge({platform:'win32',safeStorageModule:storage,
    userDataPath:root,broker:{available:()=>false},fsModule:{statSync:()=>({isFile:()=>false}),unlinkSync:path=>fail(path)}});
  assert.equal((await bridge(locked).state(encoded)).recoveryRequired,true);
  assert.deepEqual(await bridge(safe).removeProfile(encoded,id,()=>true),{ok:true});
  assert.deepEqual(warnings,[
    ['KINAN VPN profiles decrypt failed:','EPERM'],
    ['KINAN VPN config cleanup failed:','EACCES']
  ]);
});
