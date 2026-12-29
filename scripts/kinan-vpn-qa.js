'use strict';
const assert=require('node:assert/strict');
const {parseConfig,encodeProfiles,decodeProfiles,createKinanVpnBridge}=require('../electron/vpn/kinan-vpn.js');
const key='A'.repeat(43)+'=';
const valid='[Interface]\nPrivateKey = '+key+'\nAddress = 10.8.0.2/32\nDNS = 1.1.1.1\n\n[Peer]\nPublicKey = '+key+'\nAllowedIPs = 0.0.0.0/0, ::/0\nEndpoint = vpn.example.com:51820\nPersistentKeepalive = 25\n';
const parsed=parseConfig(valid);
assert.throws(()=>parseConfig(valid.replace('0.0.0.0/0, ::/0',Array.from({length:33},(_,i)=>'192.0.2.'+i+'/32').join(', '))),/invalid-config/,'oversized route lists are rejected, never silently shortened');
assert.equal(parsed.address,'10.8.0.2/32');
assert.equal(parsed.endpoint,'vpn.example.com:51820');
assert.deepEqual(parsed.allowedIPs,['0.0.0.0/0','::/0']);
assert.throws(()=>parseConfig(valid.replace('Endpoint = vpn.example.com:51820','Endpoint = https://bad.example')),/invalid-config/);
assert.throws(()=>parseConfig(valid.replace('PrivateKey = '+key,'PrivateKey = plain-text')),/invalid-config/);
// The async safeStorage API (owner 2026-12-07): encode/decode are async; never written without protection.
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const fake=fakeSafeStorage();
const profiles=[{id:'p12345678',name:'Personal',config:parsed}];
(async()=>{
const encoded=await encodeProfiles(profiles,fake);
assert.equal(encoded.method,'safeStorage');
assert(!Buffer.from(encoded.data,'base64').toString('latin1').includes(key),'the private key is never on disk in plain text');
assert.equal((await decodeProfiles(encoded,fakeSafeStorage()))[0].name,'Personal','read back in a fresh process');
assert.equal((await encodeProfiles(profiles,fakeSafeStorage({available:false}))).method,'unavailable');
assert.deepEqual(await decodeProfiles(encoded,fakeSafeStorage({failDecrypt:true})),[]);
const locked = createKinanVpnBridge({ platform: 'darwin', safeStorageModule: fakeSafeStorage({ failDecrypt: true }), resourcesPath: '/missing' });
const lockedState = await locked.state(encoded);
assert.equal(lockedState.recoveryRequired, true, 'an unreadable encrypted store is distinguishable from an empty store');
assert.equal((await locked.state(null)).recoveryRequired, false, 'a missing store starts empty');
const bridge=createKinanVpnBridge({platform:'darwin',safeStorageModule:fake,resourcesPath:'/missing',userDataPath:'/tmp'});
assert.equal(bridge.runtime(),'');
bridge.state(encoded).then(state=>{
 assert.equal(state.supported,false);
 assert.equal(state.profiles[0].endpoint,'vpn.example.com:51820');
 console.log('PASS personal KINAN VPN config validation, encrypted persistence and platform guard.');
}).catch(error=>{console.error(error);process.exitCode=1});
const calls=[];
const windowsBridge=createKinanVpnBridge({platform:'win32',safeStorageModule:fake,resourcesPath:'/fixture',userDataPath:'/fixture',
 fsModule:{statSync:()=>({isFile:()=>true})},runner:(exe,args,options,callback)=>{calls.push(args);callback(null,'STATE : 4 RUNNING')}});
windowsBridge.state(encoded).then(state=>{
 assert.equal(state.profiles[0].status,'connected');
 assert.deepEqual(calls[0],['query','WireGuardTunnel$KINAN-12345678'],'Query the actual WireGuard service, without renaming it');
}).catch(error=>{console.error(error);process.exitCode=1});
})().catch(error=>{console.error(error);process.exitCode=1});
