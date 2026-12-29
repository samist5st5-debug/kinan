'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
const {createVpnBroker}=require('../electron/vpn/vpn-broker.js');
const {createKinanVpnBridge}=require('../electron/vpn/kinan-vpn.js');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-setup-unit-')),exe=path.join(root,'KINAN Browser.exe'),ini=path.join(root,'kinan-install.ini');
const {readInstallationPreferences,forgetUsageConsent}=require('../electron/installation-preferences.js');
assert.equal(readInstallationPreferences(exe),null);
for(const enabled of [0,1]){fs.writeFileSync(ini,'[KINAN]\r\nDesktopShortcut='+enabled+'\r\nStartMenuShortcut='+(1-enabled)+'\r\n');assert.deepEqual(readInstallationPreferences(exe),{desktopShortcut:!!enabled,startMenuShortcut:!enabled})}
fs.writeFileSync(ini,'\ufeff[KINAN]\r\nDesktopShortcut=0\r\n','utf16le');assert.deepEqual(readInstallationPreferences(exe),{desktopShortcut:false,startMenuShortcut:false});
fs.writeFileSync(ini,'[KINAN]\nDesktopShortcut=yes');assert.equal(readInstallationPreferences(exe),null);
// An ini left by an older setup still carries the removed usage-data choice: it is ignored.
fs.writeFileSync(ini,'[KINAN]\r\nAnonymousUsageData=1\r\nDesktopShortcut=1\r\nStartMenuShortcut=1\r\n');assert.deepEqual(readInstallationPreferences(exe),{desktopShortcut:true,startMenuShortcut:true});
fs.writeFileSync(ini,'[KINAN]\r\nAnonymousUsageData=1\r\n');assert.equal(readInstallationPreferences(exe),null,'the old key alone is not a preference');
// A profile that stored the old choice loses it; other stored values stay.
{const store={installationPreferences:{anonymousUsageData:true,desktopShortcut:true,startMenuShortcut:false},other:1};
 assert.equal(forgetUsageConsent(store),true);assert.deepEqual(store,{installationPreferences:{desktopShortcut:true,startMenuShortcut:false},other:1});
 assert.equal(forgetUsageConsent(store),false);assert.equal(forgetUsageConsent({}),false);assert.equal(forgetUsageConsent({installationPreferences:null}),false);}
const vpn=path.join(root,'vpn');fs.mkdirSync(vpn);fs.writeFileSync(path.join(vpn,'KINAN VPN Broker.exe'),'test fixture, never executed');
let calls=0,lastArgs,proxy;
function spawnFixture(file,args,options){
 calls++;lastArgs=args;assert.equal(options.shell,false);assert.equal(options.windowsHide,true);
 proxy=new EventEmitter();proxy.stdout=new EventEmitter();proxy.stdin=new EventEmitter();
 proxy.stdin.end=()=>setImmediate(()=>proxy.emit('exit',0));
 proxy.stdin.write=line=>{const req=JSON.parse(line);assert.equal(req.action,'connect');setImmediate(()=>proxy.stdout.emit('data',Buffer.from(JSON.stringify({requestId:req.requestId,ok:true,status:'connected',verified:true})+'\n')))};
 setImmediate(()=>proxy.stdout.emit('data',Buffer.from('{"ready":true,"protocol":2}\n')));return proxy;
}
async function deadline(promise,ms=1000){
 let timer;
 try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('broker promise did not settle')),ms)})])}
 finally{clearTimeout(timer)}
}
function lifecycleFixture(extra={}){
 const children=[];
 const broker=createVpnBroker({platform:'win32',resourcesPath:root,...extra,spawnProcess:()=>{
  const child=new EventEmitter();
  child.stdout=new EventEmitter();child.stdin=new EventEmitter();child.writes=[];child.ended=false;
  child.stdin.end=()=>{child.ended=true};
  child.stdin.write=line=>{child.writes.push(JSON.parse(line))};
  child.answer=message=>child.stdout.emit('data',Buffer.from(JSON.stringify(message)+'\n'));
  children.push(child);return child;
 }});
 return {broker,children};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{try{
 // Socket/process fakes only: even when the child never emits exit, closing settles every pending request.
 {
  const {broker,children}=lifecycleFixture();
  const pending=broker.request('connect','fixture');
  await tick();children[0].answer({ready:true,protocol:2});await tick();
  assert.equal(children[0].writes.length,1);
  const queued=broker.request('disconnect','fixture');
  broker.close();
  assert.equal(children[0].ended,true);
  assert.deepEqual(await deadline(pending),{ok:false,error:'broker-closed'});
  assert.deepEqual(await deadline(queued),{ok:false,error:'broker-closed'});
 }
 {
  const {broker,children}=lifecycleFixture();
  const pending=broker.request('connect','fixture');
  await tick();broker.close();
  assert.equal(children[0].ended,true);
  assert.deepEqual(await deadline(pending),{ok:false,error:'broker-closed'});
 }
 {
  const {broker,children}=lifecycleFixture({startupTimeoutMs:25,requestTimeoutMs:25});
  const first=broker.request('connect','fixture');
  assert.deepEqual(await deadline(first),{ok:false,error:'elevation-timeout'});
  assert.equal(children[0].ended,true);
  assert.equal(await broker.request('status','fixture'),null,'status does not re-elevate after timeout');
  const second=broker.request('connect','fixture');
  await tick();
  assert.equal(children.length,2,'next deliberate action may start a fresh broker even if the previous child never exited');
  children[0].emit('exit',0);children[0].answer({ready:true,protocol:2});
  children[1].answer({ready:true,protocol:2});
  await tick();
  assert.equal(children[1].writes.length,1);
  assert.deepEqual(await deadline(second),{ok:false,error:'broker-timeout'});
  const third=broker.request('connect','fixture');
  await tick();children[2].answer({ready:true,protocol:2});await tick();
  children[1].answer({requestId:1,ok:false});children[2].answer({requestId:1,ok:true});
  assert.deepEqual(await deadline(third),{ok:true},'late output from a retired child cannot answer a fresh operation');
  broker.close();
 }
 {
  const {broker,children}=lifecycleFixture();
  const legacy=broker.request('connect','fixture');
  await tick();children[0].answer({ready:true});
  assert.deepEqual(await deadline(legacy),{ok:false,error:'broker-version'});
  assert.equal(children[0].writes.length,0,'incompatible helpers never receive a request');
  const initial=broker.request('connect','fixture');
  await tick();children[1].answer({ready:true,protocol:2});await tick();
  children[1].answer({ok:true,requestId:1});
  assert.deepEqual(await deadline(initial),{ok:true});
  const next=broker.request('disconnect','fixture');
  await tick();assert.equal(children[1].writes[1].requestId,2);
  children[1].answer({ok:true,requestId:1});
  assert.deepEqual(await deadline(next),{ok:false,error:'broker-protocol'},'a duplicate cannot acknowledge the next operation');
  assert.equal(children[1].ended,true);
  broker.close();
 }
 const broker=createVpnBroker({platform:'win32',resourcesPath:root,spawnProcess:spawnFixture});
 assert.equal(await broker.request('status','p12345678'),null);assert.equal(calls,0,'Reading Settings does not elevate');
 const key='A'.repeat(43)+'=';
 const text='[Interface]\nPrivateKey = '+key+'\nAddress = 10.0.0.2/32\n[Peer]\nPublicKey = '+key+'\nEndpoint = vpn.example.com:51820\nAllowedIPs = 0.0.0.0/0\n';
 const safe=require('./fake-safe-storage.js').fakeSafeStorage();let container;
 const service=createKinanVpnBridge({platform:'win32',resourcesPath:root,userDataPath:root,safeStorageModule:safe,broker});
 const imported=await service.importProfile(null,'Free profile',text,c=>{container=c;return true});assert(imported.ok);
 const result=await service.change(container,'connect',imported.profile.id,()=>false);assert(result.ok&&result.verified);assert.deepEqual(lastArgs,['--client'],'Secrets never appear in process arguments');
 assert(!fs.existsSync(path.join(root,'kinan-vpn-tunnels')),'Embedded engine does not write a plaintext user config');
 service.close();await new Promise(r=>setTimeout(r,10));
 console.log('PASS install choices UTF-8/UTF-16 parsing (no usage-data choice; old key and stored copy dropped), no elevation on status, fixed broker command line, actual imported-profile dispatch, handshake result propagation, no plaintext config and broker teardown. Native Windows/UAC/tunnel execution is a separate test.');
 }finally{fs.rmSync(root,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
