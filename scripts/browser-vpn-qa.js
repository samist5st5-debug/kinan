'use strict';
// In-browser VPN: WARP registration parsing, config injection safety, consent,
// routing of every session, WebRTC leak policy, fail-closed tunnel loss,
// proxy credentials scoped to the tunnel, encrypted-only account storage.
const assert=require('node:assert/strict');
const {registerWarp,profileFrom,endpointFrom}=require('../electron/vpn/warp-registration.js');
const {renderTunnelConfig,validTunnelProfile,createBrowserTunnel}=require('../electron/vpn/browser-tunnel.js');
const {createBrowserVpn}=require('../electron/vpn/browser-vpn.js');
const KEY='A'.repeat(42)+'E=';

(async()=>{
 // Registration: only the public key leaves the device; response is validated.
 let sent;
 const payload={id:'5b4a8b9c-1111-2222-3333-444455556666',token:'t0k',config:{interface:{addresses:{v4:'172.16.0.2',v6:'2606:4700:110:8a36::1'}},
  peers:[{public_key:'bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=',endpoint:{v4:'162.159.192.1:0',v6:'[2606:4700:d0::a29f:c001]:0',host:'engage.cloudflareclient.com:2408'}}]}};
 const profile=await registerWarp({fetchImpl:async(url,init)=>{sent={url,init};return new Response(JSON.stringify(payload),{status:200})}});
 const body=JSON.parse(sent.init.body);
 assert.equal(sent.init.method,'POST');assert.match(body.key,/^[A-Za-z0-9+/]{43}=$/);
 assert(!sent.init.body.includes(profile.privateKey),'The private key is never sent');
 assert.notEqual(body.key,profile.privateKey);
 assert.deepEqual(profile.addresses,['172.16.0.2/32','2606:4700:110:8a36::1/128']);
 assert.equal(profile.endpoint,'162.159.192.1:2408');assert(validTunnelProfile(profile));
 assert.equal(endpointFrom({endpoint:{host:'engage.cloudflareclient.com:2408'}}),'engage.cloudflareclient.com:2408');
 await assert.rejects(registerWarp({fetchImpl:async()=>new Response('no',{status:429})}),/http-429/);
 assert.throws(()=>profileFrom({id:'x',config:{}},KEY),/incomplete/);
 assert.throws(()=>profileFrom({...payload,config:{...payload.config,peers:[{public_key:'bad\n[Peer]'}]}},KEY));

 // Config rendering refuses anything that could inject directives.
 const base={privateKey:KEY,peerPublicKey:KEY,addresses:['10.0.0.1/32'],endpoint:'1.2.3.4:2408'};
 const creds={port:4000,username:'kinanabcdefgh',password:'abcdefghijklmnopqrstuvwxyz012345'};
 assert.match(renderTunnelConfig(base,creds),/\[http\]\nBindAddress = 127\.0\.0\.1:4000\nUsername = kinanabcdefgh/);
 for(const bad of [{endpoint:'1.2.3.4:2408\nPostUp=calc'},{addresses:['10.0.0.1/32\n[Socks5]']},{privateKey:'x'},{dns:['1.1.1.1;rm']},{mtu:9000}])
  assert.throws(()=>renderTunnelConfig({...base,...bad},creds),/invalid/);
 assert.throws(()=>renderTunnelConfig(base,{...creds,password:'short'}),/credentials/);
 assert(!/0\.0\.0\.0:/.test(renderTunnelConfig(base,creds)),'The proxy listens on loopback only');

 // An orderly disconnect may only be claimed after the process exits. All process and port
 // operations here are benign fixtures; the executable file is not run.
 {
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vpn-stop-')),exe=path.join(dir,'fixture');
  try{
   fs.writeFileSync(exe,'fixture');const child=new EventEmitter();
   child.stdin=new (require('node:stream').Writable)({write(_chunk,_enc,cb){cb()}});
   child.kill=()=>true;
   const engine=createBrowserTunnel({executable:exe,spawnImpl:()=>child,allocatePort:async()=>4000,awaitPort:async()=>{},stopTimeoutMs:15});
   await engine.start(base);
   await assert.rejects(engine.stop(),/tunnel-stop-unverified/);
   assert.equal(engine.running(),true,'the unconfirmed process is still tracked');
   await assert.rejects(engine.start(base),/tunnel-running/);
   child.kill=()=>{child.emit('exit',0);return true};
   await engine.stop();
   assert.equal(engine.running(),false,'actual exit confirms the stop');
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
 }

 // Orchestration.
 const make=({consent=true,verifyResult=true,canSave=true}={})=>{
  const sessions=[{rules:null,setProxy(c){this.rules=c},closeAllConnections(){},clearHostResolverCache(){}},{rules:null,setProxy(c){this.rules=c}}];
  const page=url=>({policy:'',reloads:0,url,setWebRTCIPHandlingPolicy(v){this.policy=v},getURL(){return this.url},reload(){this.reloads++}});
  const contents=[page('https://www.facebook.com/'),page('file:///kinan/hark.html')];
  let account=null,registered=0,started=0,stopped=0,asked=0;
  const tunnel={running:false,available:()=>true,async start(p){started++;assert.equal(p,account);this.running=true;return {port:4567,username:'kinanuser01',password:'p'.repeat(32)}},async stop(){stopped++;this.running=false}};
  const vpn=createBrowserVpn({tunnel,register:async()=>{registered++;return {...base}},loadAccount:()=>account,
   saveAccount:a=>{if(!canSave)return false;account=a;return true},sessions:()=>sessions,contents:()=>contents,
   confirmTerms:async()=>{asked++;return consent},verify:async()=>verifyResult});
  return {vpn,sessions,contents,tunnel,counts:()=>({registered,started,stopped,asked}),account:()=>account};
 };
 let t=make({consent:false});
 assert.deepEqual(await t.vpn.connect({primary:t.sessions[0]}),{ok:false,error:'cancelled'});
 assert.equal(t.counts().registered,0,'No account without consent');assert.equal(t.counts().started,0);

 t=make();
 assert.deepEqual(await t.vpn.connect({primary:t.sessions[0]}),{ok:true,status:'connected'});
 assert.equal(t.counts().asked,1);assert.equal(t.counts().registered,1);
 for(const s of t.sessions)assert.equal(s.rules.proxyRules,'http://127.0.0.1:4567','Every window, private ones included, uses the tunnel');
 assert.equal(t.contents[0].policy,'disable_non_proxied_udp','WebRTC cannot leak the real IP');
 assert.equal(t.contents[0].reloads,1,'An open web page reloads so a WebSocket from before the VPN does not stay on the direct route');
 assert.equal(t.contents[1].reloads,0,'Local pages are not reloaded');
 assert.deepEqual(t.vpn.credentialsFor({isProxy:true,host:'127.0.0.1',port:4567}),{username:'kinanuser01',password:'p'.repeat(32)});
 assert.equal(t.vpn.credentialsFor({isProxy:true,host:'127.0.0.1',port:9999}),null,'Credentials only for our proxy');
 assert.equal(t.vpn.credentialsFor({isProxy:false,host:'127.0.0.1',port:4567}),null,'Never sent to websites');
 t.vpn.tunnelExited();
 assert.equal(t.vpn.state().status,'connected');assert.equal(t.vpn.state().verified,false);
 assert.equal(t.sessions[0].rules.proxyRules,'http://127.0.0.1:4567','Tunnel loss fails closed (no silent direct traffic)');
 assert.deepEqual(await t.vpn.disconnect(),{ok:true,status:'disconnected'});
 for(const s of t.sessions)assert.equal(s.rules.mode,'direct');assert.equal(t.contents[0].policy,'default');
 assert.equal(t.contents[0].reloads,2,'Disconnect reloads too, so no page keeps a tunnel socket');
 await t.vpn.connect({primary:t.sessions[0]});assert.equal(t.counts().asked,1,'Consent is asked once; the saved account is reused');
 await t.vpn.reset();assert.equal(t.account(),null);assert.equal(t.vpn.state().status,'disconnected');

 t=make({verifyResult:false});
 assert.deepEqual(await t.vpn.connect({primary:t.sessions[0]}),{ok:false,error:'browser-unreachable'});
 assert.equal(t.sessions[0].rules.mode,'direct','A tunnel that does not verify is rolled back');assert.equal(t.contents[0].reloads,0,'A failed connect reloads nothing');assert.equal(t.counts().stopped,1);

 t=make({canSave:false});
 assert.deepEqual(await t.vpn.connect({primary:t.sessions[0]}),{ok:false,error:'protection'});
 assert.equal(t.counts().started,0,'Without encrypted storage the key is not used or kept');

 // Failed routing must stop the engine, finish the transition and allow retry.
 const fixture=()=>{
  let failProxy=false,failDirect=false,failStop=false,closeFailures=0,started=0,stopped=0,running=false;
  const ses={rules:null,calls:0,async setProxy(rules){this.calls++;if(rules.mode==='direct'?failDirect:failProxy)throw Error('network-failure');this.rules=rules},async closeAllConnections(){if(closeFailures>0){closeFailures--;throw Error('close-failed')}}};
  const tunnel={available:()=>true,async start(){if(running)throw Error('tunnel-running');started++;running=true;return creds},async stop(){if(failStop)throw Error('stop-failed');stopped++;running=false}};
  const sessions=[ses],vpn=createBrowserVpn({tunnel,register:async()=>base,loadAccount:()=>base,saveAccount:()=>true,
   sessions:()=>sessions,contents:()=>[],confirmTerms:async()=>true,verify:async()=>true});
  return {vpn,ses,sessions,fail:(options)=>{({failProxy=failProxy,failDirect=failDirect,failStop=failStop,closeFailures=closeFailures}=options)},counts:()=>({started,stopped,running})};
 };
 let f=fixture();f.fail({failProxy:true});
 assert.equal((await f.vpn.connect({primary:f.ses})).ok,false);
 assert.equal(f.vpn.state().status,'disconnected');assert.equal(f.counts().running,false);
 f.fail({failProxy:false});assert.equal((await f.vpn.connect({primary:f.ses})).ok,true);
 assert.equal(f.counts().started,2,'Failed routing leaves no orphan engine');
 const before=f.ses.calls;await Promise.all([f.vpn.applySession(f.ses),f.vpn.applySession(f.ses)]);
 assert.equal(f.ses.calls,before,'Requests reuse the current route without closing active connections');
 const late={calls:0,async setProxy(rules){this.calls++;this.rules=rules}};f.sessions.push(late);
 await Promise.all([f.vpn.applySession(late),f.vpn.applySession(late)]);
 assert.equal(late.calls,1,'Concurrent first requests share one setup');assert.equal(late.rules.proxyRules,'http://127.0.0.1:4000');
 f.fail({failDirect:true});assert.equal((await f.vpn.disconnect()).ok,false);
 assert.equal(f.vpn.state().status,'connected');assert.equal(f.vpn.state().verified,false);
 assert.equal(late.rules.proxyRules,'http://127.0.0.1:4000','Failed cleanup restores the blocking proxy');
 f.fail({failDirect:false});assert.equal((await f.vpn.disconnect()).ok,true);
 assert.equal(f.vpn.state().status,'disconnected');assert.equal(late.rules.mode,'direct');
 f=fixture();f.fail({closeFailures:1});
 assert.equal((await f.vpn.connect({primary:f.ses})).ok,false,'Connection cleanup failures are contained');
 assert.equal(f.vpn.state().status,'disconnected');assert.equal(f.counts().running,false);
 assert.equal((await f.vpn.connect({primary:f.ses})).ok,true,'A connection-close failure permits retry');
 await f.vpn.disconnect();
 f=fixture();await f.vpn.connect({primary:f.ses});f.fail({failStop:true});
 assert.equal((await f.vpn.reset()).ok,false,'Reset must not hide a failed shutdown');
 assert.equal(f.vpn.state().status,'connected');assert.equal(f.counts().running,true);
 f.fail({failStop:false});assert.equal((await f.vpn.disconnect()).ok,true);

 console.log('PASS in-browser VPN: public-key-only registration, injection-safe config, consent once, all sessions routed, WebRTC leak policy, fail-closed tunnel loss, scoped proxy credentials, verification rollback, encrypted-only storage.');
})().catch(e=>{console.error(e);process.exit(1)});
