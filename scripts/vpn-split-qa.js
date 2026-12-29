'use strict';
// Per-site split tunnelling for the KINAN in-browser VPN: the bypass-list
// rules (electron/vpn/vpn-split.js) and their application in electron/vpn/browser-vpn.js.
// The dangerous directions are tested, not just the happy path: a rule that
// must never bypass the tunnel, a failed re-apply that must stay on the old
// route, and a dead tunnel that must keep pointing at the dead proxy.
// Node only; no tunnel, no Electron, no network.
const assert=require('node:assert/strict');
const {MAX_SPLIT_RULES,normalizeHost,normalizeSplitRules,routeForHost,splitBypassRules,splitChange,splitRulesEqual,listSplitRules}=require('../electron/vpn/vpn-split.js');
const {createBrowserVpn}=require('../electron/vpn/browser-vpn.js');

// --- The rules themselves -------------------------------------------------
assert.equal(normalizeHost('  Example.COM. '),'example.com');
assert.equal(normalizeHost('*.example.com'),'example.com');
assert.equal(normalizeHost('a-b.example-2.com'),'a-b.example-2.com');
for(const bad of [null,undefined,5,'',' ','https://example.com','example.com/path','example.com:443','exa mple.com','-bad.example','bad-.example','a..b','x'.repeat(254),'[::1]','example.com\nX'])assert.equal(normalizeHost(bad),null,'rejects: '+JSON.stringify(bad));
assert.deepEqual(normalizeSplitRules({'B.Example':'direct','bad host':'direct','x.example':'tunnel','www.cloudflare.com':'direct',a:'direct'}),{'b.example':'direct'});
assert.deepEqual(normalizeSplitRules(null),{});
assert.deepEqual(normalizeSplitRules(['a.example']),{},'an array is not rules');
const many={};for(let i=0;i<MAX_SPLIT_RULES+50;i++)many['h'+i+'.example']='direct';
assert.equal(Object.keys(normalizeSplitRules(many)).length,MAX_SPLIT_RULES,'the list is capped');
assert.equal(routeForHost({'example.com':'direct'},'example.com'),'direct');
assert.equal(routeForHost({'example.com':'direct'},'www.example.com'),'direct');
assert.equal(routeForHost({'example.com':'direct'},'deep.www.example.com'),'direct');
assert.equal(routeForHost({'example.com':'direct'},'other.com'),'tunnel');
assert.equal(routeForHost({'example.com':'direct'},'notexample.com'),'tunnel');
assert.equal(routeForHost({'example.com':'direct'},'example.com.evil.com'),'tunnel','a suffix of another domain is not the site');
assert.equal(routeForHost({},'example.com'),'tunnel');
assert.equal(routeForHost({'example.com':'direct'},'bad host'),'tunnel');
assert.equal(splitBypassRules({'b.example':'direct','a.example':'direct'}),'<local>,a.example,*.a.example,b.example,*.b.example');
assert.equal(splitBypassRules({'www.cloudflare.com':'direct'}),'<local>','the trace host is never bypassed, even by defence in depth');
assert.equal(splitBypassRules({}),'<local>');
for(const host of ['com','CO.UK.','*.github.io','a.ck','example','lan','printer']){
 assert.deepEqual(splitChange({},host,'direct'),{ok:false,error:'invalid-host'},host);
 assert.deepEqual(normalizeSplitRules({[host]:'direct'}),{},'persisted suffix ignored: '+host);
}
for(const host of ['*.work.example','router.lan','intranet.corp','project.github.io','www.ck','192.168.1.2'])
 assert.equal(splitChange({},host,'direct').ok,true,host);
assert.equal(splitBypassRules({'github.io':'direct','project.github.io':'direct','192.168.1.2':'direct'}),'<local>,192.168.1.2,project.github.io,*.project.github.io');
assert.equal(routeForHost({'github.io':'direct'},'project.github.io'),'tunnel','raw unnormalized rule cannot cover a hosting suffix');
assert.equal(routeForHost({'project.github.io':'direct'},'www.project.github.io'),'direct');
let c=splitChange({},'Example.COM','direct');
assert.deepEqual(c,{ok:true,rules:{'example.com':'direct'},host:'example.com',route:'direct'});
assert.deepEqual(splitChange(c.rules,'example.com','tunnel'),{ok:true,rules:{},host:'example.com',route:'tunnel'});
assert.deepEqual(splitChange({},'www.cloudflare.com','direct'),{ok:false,error:'trace-host'});
assert.deepEqual(splitChange({},'cloudflare.com','direct'),{ok:false,error:'trace-host'});
assert.deepEqual(splitChange({},'https://example.com','direct'),{ok:false,error:'invalid-host'});
assert.deepEqual(splitChange({},'example.com','sideways'),{ok:false,error:'invalid-route'});
assert.deepEqual(splitChange(many,'new.example','direct'),{ok:false,error:'too-many'});
assert.equal(splitRulesEqual({'a.example':'direct'},{'a.example':'direct'}),true);
assert.equal(splitRulesEqual({'a.example':'direct'},{}),false);
assert.deepEqual(listSplitRules({'b.example':'direct','a.example':'direct'}),['a.example','b.example']);

// --- The VPN applies them -------------------------------------------------
const BASE={privateKey:'A'.repeat(42)+'E=',peerPublicKey:'A'.repeat(42)+'E=',addresses:['10.0.0.1/32'],endpoint:'1.2.3.4:2408'};
const make=({rules={},isShown=()=>true}={})=>{
 const sessions=[{rules:null,calls:0,setProxy(c){this.calls++;this.rules=c},closeAllConnections(){},clearHostResolverCache(){}},
  {rules:null,calls:0,setProxy(c){this.calls++;this.rules=c},closeAllConnections(){},clearHostResolverCache(){}}];
 const page=url=>({url,reloads:0,policy:'',setWebRTCIPHandlingPolicy(v){this.policy=v},getURL(){return this.url},reload(){this.reloads++}});
 const contents=[page('https://www.direct.example/'),page('https://www.other.example/'),page('https://direct.example/x'),page('file:///kinan/hark.html')];
 const tunnel={available:()=>true,async start(){return{port:4567,username:'kinanuser01',password:'p'.repeat(32)}},async stop(){}};
 const vpn=createBrowserVpn({tunnel,register:async()=>BASE,loadAccount:()=>BASE,saveAccount:()=>true,
  sessions:()=>sessions,contents:()=>contents,confirmTerms:async()=>true,verify:async()=>true,
  getSplitRules:()=>rules,isShown});
 return {vpn,sessions,contents,setRules:r=>{rules=r}};
};
(async()=>{
 // A stored rule is applied on connect; a tab opens on its route at once.
 let t=make({rules:{'direct.example':'direct'}});
 assert.deepEqual(await t.vpn.connect({primary:t.sessions[0]}),{ok:true,status:'connected'});
 for(const s of t.sessions){
  assert.equal(s.rules.proxyRules,'http://127.0.0.1:4567');
  assert.equal(s.rules.proxyBypassRules,'<local>,direct.example,*.direct.example');
 }
 assert.equal(t.contents[0].policy,'disable_non_proxied_udp','WebRTC stays on the tunnel policy with a split route');
 // Changing a route re-applies every session and reloads only the tabs
 // whose route changed: the direct site's tab and its subdomain tab reload,
 // the tunnel tab and the local page do not.
 const callsBefore=t.sessions[0].calls;
 t.setRules({'direct.example':'direct','other.example':'direct'});
 const changed=await t.vpn.setSplitRules({'direct.example':'direct','other.example':'direct'});
 assert.equal(changed.ok,true);assert.equal(changed.changed,true);assert.equal(changed.applied,true);assert.equal(changed.reloaded,1,'only the other.example tab changed route');
 assert.equal(t.sessions[0].calls,callsBefore+1,'every session is re-applied once');
 assert.equal(t.sessions[0].rules.proxyBypassRules,'<local>,direct.example,*.direct.example,other.example,*.other.example');
 assert.equal(t.contents[0].reloads,1,'the direct.example tab reloaded on connect, not on this change');
 assert.equal(t.contents[1].reloads,2,'the other.example tab reloaded once on connect and once on its route change');
 assert.equal(t.contents[2].reloads,1,'the direct.example subdomain tab reloaded on connect, not on this change');
 assert.equal(t.contents[3].reloads,0,'local pages are never reloaded');
 // Removing a rule routes the site back through the tunnel and reloads it.
 t.setRules({'direct.example':'direct'});
 const back=await t.vpn.setSplitRules({'direct.example':'direct'});
 assert.equal(back.reloaded,1);assert.equal(t.contents[1].reloads,3);
 assert.equal(t.sessions[0].rules.proxyBypassRules,'<local>,direct.example,*.direct.example');
 // A no-op change touches nothing.
 const calls=t.sessions[0].calls;
 assert.deepEqual(await t.vpn.setSplitRules({'direct.example':'direct'}),{ok:true,changed:false,applied:true,reloaded:0});
 assert.equal(t.sessions[0].calls,calls,'no re-apply for identical rules');
 // Tunnel loss with a split stays fail-closed: the dead proxy stays, with
 // its bypass list, so tunnel sites fail instead of going direct.
 t.vpn.tunnelExited();
 assert.equal(t.vpn.state().status,'connected');assert.equal(t.vpn.state().verified,false);
 assert.equal(t.sessions[0].rules.proxyRules,'http://127.0.0.1:4567');
 assert.equal(t.sessions[0].rules.proxyBypassRules,'<local>,direct.example,*.direct.example');
 assert.deepEqual(t.vpn.state().splitDirect,['direct.example']);
 await t.vpn.disconnect();
 for(const s of t.sessions)assert.equal(s.rules.mode,'direct');
 // Rules set while disconnected are only recorded; the next connect applies them.
 t=make();
 t.setRules({'late.example':'direct'});
 assert.deepEqual(await t.vpn.setSplitRules({'late.example':'direct'}),{ok:true,changed:true,applied:false,reloaded:0});
 assert.equal(t.sessions[0].calls,0,'no session is touched while disconnected');
 assert.deepEqual(await t.vpn.connect({primary:t.sessions[0]}),{ok:true,status:'connected'});
 assert.equal(t.sessions[0].rules.proxyBypassRules,'<local>,late.example,*.late.example');
 // A change during a connect transition is refused, never half-applied.
 let release;const slowStart=new Promise(r=>{release=r});
 const t2=make();
 t2.vpn.connect; // (kept for clarity: the slow tunnel below drives the transition)
 const slowTunnel={available:()=>true,async start(){await slowStart;return{port:4567,username:'kinanuser01',password:'p'.repeat(32)}},async stop(){}};
 const slowVpn=createBrowserVpn({tunnel:slowTunnel,register:async()=>BASE,loadAccount:()=>BASE,saveAccount:()=>true,
  sessions:()=>t2.sessions,contents:()=>t2.contents,confirmTerms:async()=>true,verify:async()=>true,getSplitRules:()=>({})});
 const connecting=slowVpn.connect({primary:t2.sessions[0]});
 assert.deepEqual(await slowVpn.setSplitRules({'x.example':'direct'}),{ok:false,error:'busy'});
 release();assert.deepEqual(await connecting,{ok:true,status:'connected'});
 assert.equal(t2.sessions[0].rules.proxyBypassRules,'<local>','the refused change was not applied');
 // Start every tab shown so its connection revision is known. Then hide them.
 // Pure additions defer quiet pages only; direct removal always reloads promptly.
 const shown=new Set(),lazy=make({isShown:wc=>shown.has(wc)});
 for(const wc of lazy.contents)shown.add(wc);
 const audio={...lazy.contents[1],id:11,reloads:0,isCurrentlyAudible:()=>true};lazy.contents.push(audio);
 lazy.contents.forEach((wc,i)=>{wc.id=i+100});
 await lazy.vpn.connect({primary:lazy.sessions[0]});
 shown.clear();
 const added=await lazy.vpn.setSplitRules({'other.example':'direct'});
 assert.equal(added.reloaded,1,'the audible page reloads immediately');
 assert.equal(lazy.contents[1].reloads,1,'a hidden quiet page keeps its existing tunnel until shown');
 assert.equal(lazy.vpn.pageShown(lazy.contents[1]),true);
 assert.equal(lazy.vpn.pageShown(lazy.contents[1]),false);
 assert.equal((await lazy.vpn.setSplitRules({})).reloaded,2,'removing direct routing reloads hidden pages immediately');
 assert.equal(lazy.contents[1].reloads,3);
 // A failed re-apply is reported and keeps the old route on the session.
 const t3=make({rules:{'keep.example':'direct'}});
 await t3.vpn.connect({primary:t3.sessions[0]});
 const ses=t3.sessions[0],realSet=ses.setProxy.bind(ses);
 ses.setProxy=async c=>{if(c.proxyBypassRules&&c.proxyBypassRules.includes('fail.example'))throw Error('network-failure');return realSet(c)};
 t3.setRules({'keep.example':'direct','fail.example':'direct'});
 const failed=await t3.vpn.setSplitRules({'keep.example':'direct','fail.example':'direct'});
 assert.equal(failed.ok,false);assert.equal(failed.error,'apply-failed');
 for(const session of t3.sessions)
  assert.equal(session.rules.proxyBypassRules,'<local>,keep.example,*.keep.example','both the failed and successful sessions return to the previous route');
 assert.equal(t3.vpn.busy(),false,'the split transition releases its lock');
 assert.equal(t3.vpn.splitRules()['fail.example'],undefined,'the failed route is not advertised as configured');
 assert.equal(t3.vpn.state().status,'connected');
 // Fail one session in both the requested apply and the ordinary rollback; the others cannot keep the new bypass.
 for(const strictFails of [false,true]){
  const affected=make({rules:{'keep.example':'direct'}});
  const [first,second]=affected.sessions;
  await affected.vpn.connect({primary:first});
  const set=first.setProxy.bind(first);
  first.setProxy=async config=>{
   if(config.proxyBypassRules||strictFails&&config.proxyBypassRules==='')throw Error('failed fixture apply');
   set(config);
  };
  const result=await affected.vpn.setSplitRules({'other.example':'direct'});
  const safety=strictFails?'split-route-unknown':'split-quarantined';
  assert.deepEqual(result,{ok:false,error:safety,rollbackFailed:true});
  assert.equal(second.rules.proxyBypassRules,'','a session that accepted the new bypass is quarantined without direct exceptions');
  assert.equal(affected.vpn.state().splitSafety,safety);
  assert.equal(affected.vpn.state().verified,false,'protection is not reported as verified');
  assert.deepEqual(affected.vpn.state().splitDirect,[]);
  assert.deepEqual(await affected.vpn.setSplitRules({'another.example':'direct'}),{ok:false,error:safety});
  await affected.vpn.applySession({setProxy:config=>assert.equal(config.proxyBypassRules,'','new sessions remain quarantined')});
  first.setProxy=set;
  assert.deepEqual(await affected.vpn.disconnect(),{ok:true,status:'disconnected'});
  assert.equal(affected.vpn.state().splitSafety,undefined,'explicit disconnect releases quarantine');
 }
 console.log('PASS VPN split tunnelling: bypass-list rules, subdomain cover, trace host never bypassed, connect applies stored rules, route change re-applies sessions and reloads only changed tabs, tunnel loss stays fail-closed, busy refused, failed re-apply reported with the old route kept.');
})().catch(e=>{console.error(e);process.exit(1)});
