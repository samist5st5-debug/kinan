'use strict';
// Actual production IPC / response entrypoints and real temporary sparse files;
// no network access, VPN, or user profile. A fake body counts whole reads,
// incremental reads, cancellation and lock release, without large allocations.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {registerAppsIpc}=require('../electron/apps-ipc.js');
const {createDnsPrivacy}=require('../electron/dns-privacy.js');
const {verifyBrowserTunnel}=require('../electron/vpn/cloudflare-warp.js');
const {registerVpnIpc}=require('../electron/vpn/vpn-ipc.js');
const {createStoreWriter}=require('../electron/store-writer.js');
const {parseConfig}=require('../electron/vpn/kinan-vpn.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-input-qa-'));
const sparse=(name,size)=>{const file=path.join(dir,name);fs.writeFileSync(file,'');fs.truncateSync(file,size);return file};
function fixtureBody(chunks,{contentType='application/dns-message',length=null}={}){
 const stats={whole:0,read:0,cancel:0,release:0};
 let index=0;
 const body={getReader:()=>({
  read:async()=>{stats.read++;return index<chunks.length?{done:false,value:chunks[index++]}:{done:true}},
  cancel:async()=>{stats.cancel++},releaseLock:()=>stats.release++
 }),cancel:async()=>stats.cancel++};
 const response={status:200,headers:{get:key=>key==='content-type'?contentType:key==='content-length'?length:null},body,
  arrayBuffer:async()=>{stats.whole++;return Uint8Array.from(Buffer.concat(chunks)).buffer},
  text:async()=>{stats.whole++;return Buffer.concat(chunks).toString('utf8')}};
 return {response,stats};
}
const fakeApp={isReady:()=>true,configureHostResolver(){}};
const dnsHeaders=id=>{const b=Buffer.alloc(12);b.writeUInt16BE(id,0);b.writeUInt16BE(0x8180,2);b.writeUInt16BE(1,4);b.writeUInt16BE(1,6);return b};
async function dnsTest(make){
 let fixture;const p=createDnsPrivacy({app:fakeApp,net:{fetch:async url=>{
  const q=Buffer.from(new URL(url).searchParams.get('dns'),'base64url');fixture=make(dnsHeaders(q.readUInt16BE(0)));return fixture.response
 }},getStore:()=>({dns:{enabled:true,provider:'google'}})});
 const result=await p.test();return {result,...fixture};
}
async function apps(icon,mutate){
 const channels={},store={apps:[]};let picks=[{canceled:false,filePaths:['fixture.exe']},{canceled:false,filePaths:[icon]}],decoded=0;
 registerAppsIpc({handle:(n,h)=>channels[n]=h,getStore:()=>store,getSiteIconService:()=>null,dialog:{showOpenDialog:async()=>picks.shift()},
  shell:{},nativeImage:{createFromBuffer:b=>{decoded++;return {isEmpty:()=>false,resize:()=>({toDataURL:()=>b.toString()})}}},
  nativeText:x=>x,notify(){},persist:()=>true,profiles:new Map(),safeWebURL:()=>true,systemAppIcon:async()=> 'fallback'});
 if(mutate)mutate();
 const result=await channels['add-app']({win:{}});
 return {result,decoded};
}
async function vpn(file){
 const handlers={},store={kinanVpn:null};let imported=0;
 registerVpnIpc({handle:(n,h)=>handlers[n]=h,getStore:()=>store,storeWriter:createStoreWriter({getStore:()=>store,persist:()=>true}),getKinanVpn:()=>({importProfile:(_s,_name,text)=>{
  imported++;try{parseConfig(text);return{ok:true}}catch{return{ok:false,error:'invalid-config'}}
 }}),getBrowserTunnel:()=>null,getBrowserVpn:()=>null,dialog:{showOpenDialog:async()=>({filePaths:[file]})},
 shell:{},freeWarp:{},nativeText:x=>x,notify(){},persist:()=>true,profiles:new Map(),windowsVpn:{}});
 const result=await handlers['kinan-vpn-import']({win:{}});
 return {result,imported};
}
const cases=[];
const test=(name,fn)=>cases.push([name,fn]);
test('app icon oversize refused without whole read or decode',async()=>{
 const file=sparse('oversize.png',2*1024*1024+1);let whole=0,reads=0;
 const sync=fs.readFileSync,asyncRead=fs.promises.readFile,open=fs.promises.open;
 fs.readFileSync=(p,...args)=>{if(p===file){whole++;throw Error('unexpected whole read')}return sync(p,...args)};
 fs.promises.readFile=async(p,...args)=>{if(p===file){whole++;throw Error('unexpected whole read')}return asyncRead(p,...args)};
 fs.promises.open=async(p,...args)=>{const h=await open.call(fs.promises,p,...args);if(p===file){const r=h.read.bind(h);h.read=(...a)=>{reads++;return r(...a)}}return h};
 try{const {result,decoded}=await apps(file);assert.equal(result.customIcon,false);assert.equal(decoded,0);assert.equal(whole,0);assert.equal(reads,0)}
 finally{fs.readFileSync=sync;fs.promises.readFile=asyncRead;fs.promises.open=open}
});
test('real icon valid bytes still reach decoder',async()=>{
 const file=path.join(dir,'valid.png');fs.writeFileSync(file,'synthetic icon');
 const {result,decoded}=await apps(file);assert.equal(decoded,1);assert.equal(result.icon,'synthetic icon');
});
test('app growing after descriptor stat refused',async()=>{
 const file=sparse('grow.png',1),open=fs.promises.open;let closed=false,reads=0,grew=false;
 fs.promises.open=async(p,...args)=>{const h=await open.call(fs.promises,p,...args);if(p===file){
  const stat=h.stat.bind(h),r=h.read.bind(h),close=h.close.bind(h);
  h.stat=async(...a)=>{const s=await stat(...a);if(!grew){grew=true;fs.truncateSync(file,2*1024*1024+1)}return s};
  h.read=async(...a)=>{const got=await r(...a);reads+=got.bytesRead;return got};
  h.close=async()=>{closed=true;return close()};
 }return h};
 try{const {result,decoded}=await apps(file);assert(grew);assert(closed);assert.equal(decoded,0);assert.equal(result.customIcon,false);assert(reads<=2*1024*1024+1,reads)}
 finally{fs.promises.open=open}
});
test('DNS advertised oversize refuses before body read',async()=>{
 const {result,stats}=await dnsTest(h=>fixtureBody([h],{length:'65536'}));
 assert.equal(result.ok,false);assert.equal(stats.whole,0);assert.equal(stats.read,0);assert.equal(stats.cancel,1);
});
test('DNS stream growth despite misleading length is bounded',async()=>{
 const {result,stats}=await dnsTest(h=>fixtureBody([h,Buffer.alloc(65535),Buffer.from('unused')],{length:'12'}));
 assert.equal(result.ok,false);assert.equal(stats.whole,0);assert.equal(stats.read,2);assert.equal(stats.cancel,1);assert.equal(stats.release,1);
});
test('DNS well formed split response passes',async()=>{
 const {result,stats}=await dnsTest(h=>fixtureBody([h.subarray(0,4),h.subarray(4)]));
 assert.equal(result.ok,true);assert.equal(stats.whole,0);assert.equal(stats.release,1);
});
test('DNS and WARP accept valid Uint8Array chunks from another realm',async()=>{
 const vm=require('node:vm');
 const cross=b=>vm.runInNewContext('new Uint8Array(bytes)',{bytes:[...b]});
 const {result,stats}=await dnsTest(h=>fixtureBody([cross(h.subarray(0,4)),cross(h.subarray(4))]));
 assert.equal(result.ok,true);assert.equal(stats.whole,0);assert.equal(stats.release,1);
 const {response,stats:traceStats}=fixtureBody([cross(Buffer.from('warp=')),cross(Buffer.from('on\n'))]);
 assert.equal(await verifyBrowserTunnel({fetch:async()=>response}),true);assert.equal(traceStats.whole,0);assert.equal(traceStats.release,1);
});
test('WARP browser trace advertised oversize refuses before body',async()=>{
 const {response,stats}=fixtureBody([Buffer.from('warp=on\n')],{length:'24577'});
 assert.equal(await verifyBrowserTunnel({fetch:async()=>response}),false);assert.equal(stats.whole,0);assert.equal(stats.read,0);assert.equal(stats.cancel,1);
});
test('WARP browser trace refuses chunked oversize',async()=>{
 const {response,stats}=fixtureBody([Buffer.from('warp=on\n'),Buffer.alloc(24576),Buffer.from('unused')]);
 assert.equal(await verifyBrowserTunnel({fetch:async()=>response}),false);assert.equal(stats.whole,0);assert.equal(stats.read,2);assert.equal(stats.cancel,1);assert.equal(stats.release,1);
});
test('WARP valid split trace passes; malformed does not',async()=>{
 const {response,stats}=fixtureBody([Buffer.from('warp='),Buffer.from('on\n')]);
 assert.equal(await verifyBrowserTunnel({fetch:async()=>response}),true);assert.equal(stats.whole,0);assert.equal(stats.release,1);
 assert.equal(await verifyBrowserTunnel({fetch:async()=>fixtureBody([Buffer.from('warp=off\n')]).response}),false);
 assert.equal(await verifyBrowserTunnel({fetch:async()=>new Response('warp=on\n'+' '.repeat(8192))}),false,'original character cap still applies below byte ceiling');
});
test('VPN oversized import refuses before any whole read or parser',async()=>{
 const file=sparse('oversize.conf',3*32*1024+1),read=fs.promises.readFile,open=fs.promises.open;let whole=0,reads=0;
 fs.promises.readFile=async(p,...a)=>{if(p===file){whole++;throw Error('unexpected whole read')}return read(p,...a)};
 fs.promises.open=async(p,...a)=>{const h=await open.call(fs.promises,p,...a);if(p===file){const r=h.read.bind(h);h.read=(...a)=>{reads++;return r(...a)}}return h};
 try{const {result,imported}=await vpn(file);assert.deepEqual(result,{ok:false,error:'invalid-config'});assert.equal(imported,0);assert.equal(whole,0);assert.equal(reads,0)}
 finally{fs.promises.readFile=read;fs.promises.open=open}
});
test('VPN growth after stat refuses and closes descriptor',async()=>{
 const file=sparse('grow.conf',1),open=fs.promises.open;let closed=false,reads=0,grew=false;
 fs.promises.open=async(p,...args)=>{const h=await open.call(fs.promises,p,...args);if(p===file){
  const stat=h.stat.bind(h),r=h.read.bind(h),close=h.close.bind(h);
  h.stat=async(...a)=>{const s=await stat(...a);if(!grew){grew=true;fs.truncateSync(file,3*32*1024+1)}return s};
  h.read=async(...a)=>{const got=await r(...a);reads+=got.bytesRead;return got};
  h.close=async()=>{closed=true;return close()};
 }return h};
 try{const {result,imported}=await vpn(file);assert(grew);assert(closed);assert.equal(imported,0);assert.deepEqual(result,{ok:false,error:'invalid-config'});assert(reads<=3*32*1024+1,reads)}
 finally{fs.promises.open=open}
});
test('VPN valid synthetic config including unicode comments remains valid',async()=>{
 const key='A'.repeat(43)+'=',other='B'.repeat(43)+'=';
 const source='[Interface]\nPrivateKey = '+key+'\nAddress = 10.0.0.2/32\n[Peer]\nPublicKey = '+other+'\nEndpoint = vpn.example.test:51820\nAllowedIPs = 0.0.0.0/0\n';
 const file=path.join(dir,'valid.conf');fs.writeFileSync(file,'# '+'界'.repeat(16000)+'\n'+source);
 assert(fs.statSync(file).size>32*1024);assert(new TextDecoder().decode(fs.readFileSync(file)).length<32*1024);
 assert.deepEqual(await vpn(file),{result:{ok:true},imported:1});
});
(async()=>{
 let failed=0;
 for(const [name,run] of cases){try{await run();console.log('PASS',name)}catch(error){failed++;console.error('FAIL',name,error.message)}}
 fs.rmSync(dir,{recursive:true,force:true});
 if(failed)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1});
