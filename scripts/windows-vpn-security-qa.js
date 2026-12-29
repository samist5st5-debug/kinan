'use strict';
const assert=require('node:assert/strict');
const {createWindowsVpnBridge,safeProfileName,parseProfiles,QUERY}=require('../electron/vpn/windows-vpn.js');
assert(safeProfileName('VPN الشركة'));
for(const name of ['/disconnect','-help','../../bad','x\ny',''])assert(!safeProfileName(name),name);
assert(!/EncodedCommand|FromBase64String|Invoke-Expression|DownloadString/i.test(QUERY));
assert.equal(parseProfiles('not JSON').length,0);
assert.equal(parseProfiles('{"Name":"Office","ConnectionStatus":"Connected","TunnelType":"Ikev2","SplitTunneling":true}')[0].status,'connected');
async function main(){
 const unsupported=createWindowsVpnBridge({platform:'linux'});
 assert.equal((await unsupported.list()).supported,false);
 assert.equal((await unsupported.change('connect','Office')).ok,false);
 const calls=[];let active=false;
 const runner=(exe,args,opt,done)=>{
  calls.push({exe,args,opt});
  if(exe.toLowerCase().endsWith('powershell.exe'))
   done(null,JSON.stringify({Name:'Office',ConnectionStatus:active?'Connected':'Disconnected',TunnelType:'Ikev2',SplitTunneling:true}));
  else if(exe.toLowerCase().endsWith('rasdial.exe')){
   active=args.length===1;done(null,'');}
  else done(Error('unexpected executable'));
 };
 const vpn=createWindowsVpnBridge({platform:'win32',runner,windowsRoot:'C:\\Windows'});
 assert.equal((await vpn.list()).profiles[0].status,'disconnected');
 assert.equal((await vpn.change('connect','Unknown')).error,'missing');
 assert.equal((await vpn.change('connect','Office')).ok,true);
 assert.equal((await vpn.change('disconnect','Office')).ok,true);
 assert.equal((await vpn.change('connect','-help')).ok,false);
 assert(calls.every(c=>c.opt.shell===false&&c.opt.windowsHide===true));
 assert(calls.every(c=>!c.args.some(a=>/password|username|EncodedCommand|Bypass/i.test(a))));
 assert(calls.filter(c=>c.exe.toLowerCase().endsWith('rasdial.exe')).length===2);
 const ps=calls.find(c=>c.exe.toLowerCase().endsWith('powershell.exe'));
 assert(ps.args.includes('-NoProfile')&&ps.args.includes('-Command'));
 const failed=createWindowsVpnBridge({
   platform:'win32',windowsRoot:'C:\\Windows',
   runner:(_exe,_args,_opt,done)=>done(Error('access-denied'))
 });
 assert.equal((await failed.list()).error,'unavailable');
 assert.equal((await failed.change('connect','Office')).error,'unavailable');
 if(process.platform==='win32'){
  // Read-only native Windows integration probe: never dial any real profile.
  const native=await createWindowsVpnBridge().list();
  assert.equal(native.supported,true);
  assert(Array.isArray(native.profiles));
  if(native.error)console.warn('Windows VPN native query unavailable on runner; no connection attempted');
  else console.log('Windows VPN native read-only enumeration OK ('+native.profiles.length+' profiles)');
 }
 console.log('PASS: real Windows VPN command is fixed, auditable, credential-free and not Base64 encoded.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
