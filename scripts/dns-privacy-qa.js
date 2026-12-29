'use strict';
// Encrypted DNS (electron/dns-privacy.js, electron/dns-ipc.js): the pure settings logic, the resolver
// wiring against fake Electron APIs, and the cross-file wiring (channels, policy, contract, preload,
// settings UI, i18n). Node only; no network, no Electron.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const dns=require('../electron/dns-privacy.js');
const {normalizeDnsSettings,normalizePatch,validateTemplate,templateFor,isExceptionHost,PROVIDERS,EXCEPTIONS}=dns;
// 1. Settings are normalized, never trusted.
assert.deepEqual(normalizeDnsSettings(null),{enabled:false,provider:'cloudflare',customTemplate:''});
assert.deepEqual(normalizeDnsSettings({enabled:true,provider:'google',customTemplate:'  https://x.example/dns-query  '}),
 {enabled:true,provider:'google',customTemplate:'https://x.example/dns-query'});
assert.equal(normalizeDnsSettings({provider:'nope'}).provider,'cloudflare','an unknown provider falls back');
assert.equal(normalizeDnsSettings({enabled:'yes'}).enabled,false,'enabled is a boolean only');
// 2. Patches change known keys only, and only when they actually change.
const current={enabled:false,provider:'cloudflare',customTemplate:''};
assert.deepEqual(normalizePatch('searchEngine',current),{error:'invalid'},'a non-object patch is refused');
assert.deepEqual(normalizePatch({},current).changed,false,'an empty patch changes nothing');
assert.deepEqual(normalizePatch({theme:'midnight'},current).changed,false,'unknown keys are ignored');
assert.equal(normalizePatch({enabled:true},current).settings.enabled,true);
assert.equal(normalizePatch({provider:'quad9'},current).settings.provider,'quad9');
assert.deepEqual(normalizePatch({provider:'custom'},current),{error:'invalid-template'},
 'a custom provider with no template is refused');
assert.equal(normalizePatch({provider:'custom',customTemplate:'https://dns.example.com/dns-query'},current).settings.customTemplate,
 'https://dns.example.com/dns-query');
assert.deepEqual(normalizePatch({customTemplate:'http://dns.example.com/dns-query'},current),{error:'invalid-template'},
 'a custom template is only checked once the provider is custom');
// 3. Templates: https only, no credentials, a /dns-query path, {?dns} allowed.
for(const bad of ['','http://dns.example.com/dns-query','https://user:pass@dns.example.com/dns-query',
 'https://dns.example.com/dns-query#frag','https://dns.example.com/other','https://dns.example.com/dns-query/x',
 'https://dns.example.com/dns-query#','https://dns.example.com/dns-query?dns=duplicate',
 'https://dns.example.com/dns-query?x=1{?dns}','https://dns.example.com/dns-query{variable}',
 'https:dns.example.com/dns-query','https://dns.example.com/dns-query?x=%',
 'not a url'])assert.equal(validateTemplate(bad).ok,false,bad||'(empty)');
for(const good of ['https://cloudflare-dns.com/dns-query','https://dns.google/dns-query',
 'https://dns.quad9.net/dns-query','https://dns.example.com/dns-query{?dns}'])
 assert.equal(validateTemplate(good).ok,true,good);
assert.equal(templateFor({provider:'cloudflare'}),PROVIDERS.cloudflare.template);
assert.equal(templateFor({provider:'custom',customTemplate:'https://dns.example.com/dns-query'}),'https://dns.example.com/dns-query');
assert.equal(normalizePatch({customTemplate:'https://dns.example.com/dns-query?x='+'a'.repeat(512)},current).error,'invalid-template');
assert.equal(normalizePatch({enabled:false},{enabled:true,provider:'custom'}).changed,true,'can stop a broken legacy custom resolver');
// 4. Local names are classified only; there is no Electron per-host enforcement.
for(const host of ['localhost','intranet.corp','printer.lan','x.local','sub.intranet.corp','printer','8.8.8.8','::1'])
 assert.equal(isExceptionHost(host),true,host);
for(const host of ['example.com','www.google.com','a.b.corp'])
 assert.equal(isExceptionHost(host),false,host);
assert.deepEqual([...EXCEPTIONS],['intranet.corp','.local','.lan']);
// 5. The resolver wiring, against fake Electron APIs.
const calls=[];
const fakeApp={ready:true,isReady(){return this.ready},configureHostResolver(options){calls.push(options)}};
const store={dns:{enabled:false,provider:'cloudflare',customTemplate:''}};
const privacy=dns.createDnsPrivacy({app:fakeApp,net:{},getStore:()=>store,
 getBrowserVpn:()=>({active:()=>false})});
assert.equal(privacy.apply(),true);
assert.deepEqual(calls.at(-1),{enableBuiltInResolver:true,secureDnsMode:'off',secureDnsServers:[]},
 'off while disabled');
store.dns={enabled:true,provider:'google',customTemplate:''};
assert.equal(privacy.apply(),true);
assert.deepEqual(calls.at(-1),{enableBuiltInResolver:true,secureDnsMode:'automatic',secureDnsServers:['https://dns.google/dns-query']},
 'automatic with the chosen provider, no guaranteed encryption or local-name exclusion');
assert.equal(privacy.state().effective,'doh');
privacy.setVpnActive(true);
assert.deepEqual(calls.at(-1),{enableBuiltInResolver:true,secureDnsMode:'off',secureDnsServers:[]},
 'a connected VPN pauses DoH: DNS already travels inside the tunnel');
assert.equal(privacy.state().effective,'paused-vpn');
assert.equal(privacy.state().vpnActive,true);
privacy.setVpnActive(false);
assert.equal(privacy.state().effective,'doh','DoH returns when the VPN disconnects');
assert.equal(privacy.setVpnActive(false),false,'an unchanged VPN state does not re-apply');
const notReady=dns.createDnsPrivacy({app:{isReady:()=>false,configureHostResolver(){throw Error('too early')}},net:{},getStore:()=>store});
assert.equal(notReady.apply(),false,'configureHostResolver is never called before ready');
// A profile with incomplete custom settings is not reported as encrypted DNS.
const noTemplate=dns.createDnsPrivacy({app:fakeApp,net:{},getStore:()=>({dns:{enabled:true,provider:'custom',customTemplate:''}})});
assert.equal(noTemplate.apply(),true,'the resolver safely applies off mode for this incomplete configuration');
assert.deepEqual(calls.at(-1).secureDnsServers,[]);
assert.equal(noTemplate.state().effective,'off');
assert.equal(noTemplate.state().error,'invalid-template');
// 6. The test asks one real DoH question and reads only the response header.
function dnsResponse(id,rcode,answers){
 const body=Buffer.alloc(12);body.writeUInt16BE(id,0);body.writeUInt16BE(0x8180|rcode,2);
 body.writeUInt16BE(1,4);body.writeUInt16BE(answers,6);return body;
}
async function runTests(){
 // Exercise the settings card channels with an in-memory profile and no network.
 {
  const handlers={},profile={dns:{...dns.DEFAULT_SETTINGS}},configs=[];
  const resolver=dns.createDnsPrivacy({getStore:()=>profile,
   app:{isReady:()=>true,configureHostResolver:config=>configs.push(config)},
   net:{fetch:async()=>{throw Error('simulated outage')}}});
  require('../electron/dns-ipc.js').registerDnsIpc({handle:(key,fn)=>{handlers[key]=fn},
   storeWriter:{update({apply}){apply(profile);return {ok:true}}},dnsPrivacy:resolver});
  const save=customTemplate=>handlers['dns-set'](null,{enabled:true,provider:'custom',customTemplate});
  assert.deepEqual(await save(''),{ok:false,error:'invalid-template'});
  assert.deepEqual(profile.dns,dns.DEFAULT_SETTINGS);
  assert.equal(configs.length,0);
  const template='https://resolver.invalid/dns-query';
  assert.equal((await save(template)).state.effective,'doh');
  assert.deepEqual(configs,[{enableBuiltInResolver:true,secureDnsMode:'automatic',secureDnsServers:[template]}]);
  assert.equal((await handlers['dns-test']()).error,'unreachable');
  const state=handlers['dns-state']();
  assert.equal(state.lastTest.ok,false);
  assert.equal(state.appliedMode,'automatic');
 }
 const pending=[];
 const changing=dns.createDnsPrivacy({app:fakeApp,net:{},getStore:()=>store,
  getFreeWarp:()=>({status:()=>new Promise(resolve=>pending.push(resolve))})});
 const older=changing.refreshVpnPause(),newer=changing.refreshVpnPause();
 assert.equal(changing.state().effective,'paused-vpn-unverified','an unfinished probe cannot enable DoH');
 assert.equal(calls.at(-1).secureDnsMode,'off');
 pending[1]({status:'connected'});
 assert.equal(await newer,true,'the latest VPN status sets the mode');
 pending[0]({status:'disconnected'});
 assert.equal(await older,false,'stale status does not overwrite a newer VPN state');
 assert.equal(changing.state().effective,'paused-vpn');
 // Absent providers and known unsupported providers are not errors, but loss of a supported
 // provider's state must keep DoH explicitly off until all providers can be verified.
 let warp={status:'unknown'},win={supported:true,profiles:[]},personal={supported:false,profiles:[]};
 const uncertain=dns.createDnsPrivacy({app:fakeApp,net:{},getStore:()=>store,
  getFreeWarp:()=>({status:async()=>warp}),getKinanVpn:()=>({state:async()=>personal}),getWindowsVpn:()=>({list:async()=>win})});
 await uncertain.refreshVpnPause();
 assert.equal(uncertain.state().effective,'paused-vpn-unverified');
 warp={status:'disconnected'};win={supported:true,error:'unavailable',profiles:[]};
 await uncertain.refreshVpnPause();assert.equal(uncertain.state().effective,'paused-vpn-unverified');
 win={supported:true,profiles:[]};personal={supported:true,recoveryRequired:true,profiles:[]};
 await uncertain.refreshVpnPause();assert.equal(uncertain.state().effective,'paused-vpn-unverified');
 personal={supported:true,profiles:[{status:'connecting'}]};
 await uncertain.refreshVpnPause();assert.equal(uncertain.state().effective,'paused-vpn');
 personal={supported:true,profiles:[{status:'disconnected'}]};
 await uncertain.refreshVpnPause();assert.equal(uncertain.state().effective,'doh');
 // The test builds its own query id, so the fake answers with whatever id the query carried.
 const echoNet={fetch:async url=>{
  assert.ok(url.startsWith('https://dns.google/dns-query?dns='),'the test queries the selected template');
  const query=Buffer.from(new URL(url).searchParams.get('dns').replace(/-/g,'+').replace(/_/g,'/'),'base64');
  return new Response(dnsResponse(query.readUInt16BE(0),0,1),{headers:{'content-type':'application/dns-message'}});
 }};
 const withNet=(net,settings)=>dns.createDnsPrivacy({app:fakeApp,net,getStore:()=>({dns:settings})});
 const ok=await withNet(echoNet,{enabled:true,provider:'google',customTemplate:''}).test();
 assert.equal(ok.ok,true,'a well-formed answer passes the test');
 const bad=await withNet({fetch:async()=>({status:200,headers:{get:()=>'text/html'},arrayBuffer:async()=>new ArrayBuffer(0)})},
  {enabled:true,provider:'google',customTemplate:''}).test();
 assert.deepEqual([bad.ok,bad.error],[false,'bad-response']);
 const down=await withNet({fetch:async()=>{throw Error('socket hang up')}}, {enabled:true,provider:'google',customTemplate:''}).test();
 assert.deepEqual([down.ok,down.error],[false,'unreachable']);
 const invalid=await withNet({fetch:async()=>{throw Error('no network')}}, {enabled:true,provider:'custom',customTemplate:'https://x/other'}).test();
 assert.deepEqual([invalid.ok,invalid.error],[false,'invalid-template'],'the test refuses a bad template before any request');
}
// 7. Cross-file wiring: channels, policy, contract, preload, settings UI, i18n.
function wiring(){
 const policy=require('../electron/channel-policy.js').POLICY;
 assert.deepEqual(policy['dns-state'],{private:'read-only',writes:'none'});
 assert.deepEqual(policy['dns-set'],{private:'deny',refuse:{ok:false,error:'private'},writes:'store'});
 assert.deepEqual(policy['dns-test'],{private:'read-only',writes:'none'});
 const contract=JSON.parse(read('scripts/contracts/private-channels.json'));
 assert.deepEqual(contract['dns-state'],{module:'dns-ipc.js',writesProfile:false});
 // The contract records what generic arguments observe; none is a real DoH patch, so dns-set reads false there
 // like other store writers (policy writes:'store' above is the authoritative classification).
 assert.deepEqual(contract['dns-set'],{module:'dns-ipc.js',writesProfile:false});
 assert.deepEqual(contract['dns-test'],{module:'dns-ipc.js',writesProfile:false});
 const preload=read('electron/preload.js');
 for(const name of ['dns-state','dns-set','dns-test'])assert.ok(preload.includes("'"+name+"'"),'preload exposes '+name);
 const main=read('electron/main.js');
 assert.ok(main.includes("require('./dns-privacy.js')"),'main loads dns-privacy');
 assert.ok(main.includes('registerDnsIpc({'), 'main registers the DNS channels');
 assert.ok(main.includes('dnsPrivacy.refreshVpnPause()'),'main applies DNS after the profile loads');
 assert.ok(main.includes('onVpnChange'), 'main is told when a VPN changes');
 assert.ok(main.includes("dns:{enabled:false,provider:'cloudflare',customTemplate:''}"),'a new profile starts with DoH off');
 assert.ok(main.includes('normalizeDnsSettings(store.dns)'),'an old profile gains the DNS setting on load');
 const experience=read('ui/kinan-experience.js');
 assert.ok(experience.includes("group('kxDnsTitle'"),'the privacy page has a DNS card');
 assert.ok(experience.includes("kxDnsTitle:['globe','green']"),'the DNS card has an icon tile');
 assert.ok(experience.includes('loadDns()'),'the privacy page loads the DNS state');
 assert.ok(experience.includes("link('dns-test','kxDnsTest')"),'the test button is wired (via link(), which emits data-kx-action)');
 const icons=read('ui/kinan-icons.js');
 assert.ok(/['"]globe['"]/.test(icons),'the DNS card reuses the globe icon, no new icon');
 const {translations}=require(path.join(root,'ui/i18n.js'));
 const keys=['kxDnsTitle','kxSub_kxDnsTitle','kxDnsEnable','kxDnsEnableNote','kxDnsProvider','kxDnsProviderCloudflare',
  'kxDnsProviderGoogle','kxDnsProviderQuad9','kxDnsProviderCustom','kxDnsCustomTemplate','kxDnsCustomTemplateNote',
  'kxDnsTest','kxDnsTesting','kxDnsOn','kxDnsOff','kxDnsPausedVpn','kxDnsPausedVpnUnverified','kxDnsTestOk','kxDnsTestFail','kxDnsInvalidTemplate',
  'kxDnsExceptions','kxDnsExceptionsNote'];
 for(const key of keys){
  assert.ok(typeof translations.ar[key]==='string'&&translations.ar[key].trim(),'Arabic i18n: '+key);
  assert.ok(typeof translations.en[key]==='string'&&translations.en[key].trim(),'English i18n: '+key);
 }
 for(const key of ['kxSub_kxDnsTitle','kxDnsEnableNote']){
  assert.match(translations.ar[key],/غير مشفّرة/);
  assert.match(translations.en[key],/unencrypted DNS/);
 }
 assert.match(translations.ar.kxDnsOn,/يفضّل/);
 assert.match(translations.en.kxDnsOn,/prefers/);
 // Provider names: Latin in English; in Arabic written in Arabic letters, as qa.js requires of every Arabic string
 // (no Latin words) and as main already writes كلاودفلير and جوجل (test build 2026-12-11; owner to confirm).
 for(const [key,name,ar] of [['kxDnsProviderCloudflare','Cloudflare','كلاودفلير'],['kxDnsProviderGoogle','Google','جوجل'],
  ['kxDnsProviderQuad9','Quad9','كواد9'],['kxDnsProviderCustom','Custom','مخصّص']]){
  assert.equal(translations.en[key],name,'English provider name: '+name);
  assert.equal(translations.ar[key],ar,'Arabic provider name in Arabic letters: '+name);
 }
}
runTests().then(()=>{wiring();console.log('PASS dns privacy: settings, resolver wiring, test, channels, policy, contract, preload, settings UI, i18n.');})
 .catch(error=>{console.error(error);process.exit(1)});
