'use strict';
// Encrypted DNS (DNS-over-HTTPS, DoH) for KINAN (owner 2026-12-10).
// Mechanism, verified against the Electron docs on 2026-12-10: there are NO --dns-over-https-mode /
// --dns-over-https-templates command-line switches in Chromium. Those names are Chrome profile prefs
// (dns_over_https.mode / dns_over_https.templates) and enterprise policies, which Electron does not expose.
// The Electron API is app.configureHostResolver({secureDnsMode, secureDnsServers}): process-global, and it
// must be called after the ready event. There is no per-session DoH in Electron.
// KINAN uses secureDnsMode 'automatic' on purpose, not 'secure': a public provider's NXDOMAIN is a final
// answer in both modes, so 'secure' would break every name that exists only in local DNS outright, while
// 'automatic' falls back to the system resolver when the secure lookup fails at the transport level.
// Local names (EXCEPTIONS): Chromium's resolver never sends localhost, IP literals, single-label names or
// .local (mDNS) names to a DoH server. For .lan / intranet.corp Electron exposes no per-name exclusion
// (Chrome's dns_over_https.excluded_domains pref is not available in Electron), so a name that exists only
// in local DNS can still fail while DoH is on: the settings page says so plainly, and one click pauses DoH.
// When any VPN is connected DoH pauses: the tunnel already carries DNS inside it (the in-browser tunnel
// uses 1.1.1.1 / 1.0.0.1), so DoH would add nothing and could show the choice of resolver outside the tunnel.
// DoH never applies to destinations routed through a proxy: the proxy resolves those itself.
const {readBoundedResponse,cancelBody}=require('./bounded-input.js');
// Maximum DNS wire-message size, including EDNS responses.
const MAX_DNS_RESPONSE_BYTES=65535;
const PROVIDERS=Object.freeze({
 cloudflare:{template:'https://cloudflare-dns.com/dns-query'},
 google:{template:'https://dns.google/dns-query'},
 quad9:{template:'https://dns.quad9.net/dns-query'},
 custom:{template:''}
});
const PROVIDER_IDS=Object.freeze(Object.keys(PROVIDERS));
// Examples of local names. Not browser-wide per-host exclusions; see the comment above.
const EXCEPTIONS=Object.freeze(['intranet.corp','.local','.lan']);
const DEFAULT_SETTINGS=Object.freeze({enabled:false,provider:'cloudflare',customTemplate:''});
const TEST_HOST='example.com',TEST_TIMEOUT_MS=8000,MAX_TEMPLATE_LENGTH=512;
function isObject(value){return !!value&&typeof value==='object'&&!Array.isArray(value)}
function normalizeDnsSettings(value){
 const input=isObject(value)?value:{};
 const provider=PROVIDER_IDS.includes(input.provider)?input.provider:'cloudflare';
 const custom=typeof input.customTemplate==='string'?input.customTemplate.trim():'';
 return {enabled:input.enabled===true,provider,
  customTemplate:custom.length<=MAX_TEMPLATE_LENGTH?custom:''};
}
// A patch from the settings page: only known keys with the right types change anything. Anything else is
// ignored, so a stray call can never flip the setting or write the profile.
function normalizePatch(patch,current){
 if(!isObject(patch))return {error:'invalid'};
 const next={...normalizeDnsSettings(current)};
 let changed=false;
 if(typeof patch.enabled==='boolean'&&patch.enabled!==next.enabled){next.enabled=patch.enabled;changed=true}
 if(typeof patch.provider==='string'&&PROVIDER_IDS.includes(patch.provider)&&patch.provider!==next.provider){
  next.provider=patch.provider;changed=true}
 if(typeof patch.customTemplate==='string'){
  const template=patch.customTemplate.trim();
  if(template.length>MAX_TEMPLATE_LENGTH)return {error:'invalid-template'};
  if(template!==next.customTemplate){next.customTemplate=template;changed=true}}
 if((next.enabled&&next.provider==='custom')||patch.provider==='custom'||typeof patch.customTemplate==='string'){
  const checked=validateTemplate(next.customTemplate);
  if(!checked.ok)return {error:checked.error}}
 return {settings:next,changed};
}
// A DoH template is an RFC 8484 URI template: https only, no credentials, no fragment, and a path ending in
// /dns-query, optionally with the {?dns} variable Chromium templates allow.
function validateTemplate(raw){
 if(typeof raw!=='string'||!raw.trim())return {ok:false,error:'invalid-template'};
 const value=raw.trim();
 if(value.length>MAX_TEMPLATE_LENGTH)return {ok:false,error:'invalid-template'};
 // The {?dns} variable is part of the RFC 8484 template, not of the URL: strip it before parsing,
 // or the '?' would start the query string and the path check below would fail.
 const getTemplate=value.endsWith('{?dns}');
 const withoutVariable=getTemplate?value.slice(0,-'{?dns}'.length):value;
 if(/[{}\\\u0000-\u0020\u007f]/.test(withoutVariable)||/%(?![a-f\d]{2})/i.test(withoutVariable))return {ok:false,error:'invalid-template'};
 let url;try{url=new URL(withoutVariable)}catch{return {ok:false,error:'invalid-template'}}
 if(!/^https:\/\/[^/]/i.test(withoutVariable)||url.protocol!=='https:'||!url.hostname||url.username||url.password||withoutVariable.includes('#'))return {ok:false,error:'invalid-template'};
 if(url.searchParams.has('dns')||(getTemplate&&withoutVariable.includes('?')))return {ok:false,error:'invalid-template'};
 if(!/\/dns-query$/.test(url.pathname))return {ok:false,error:'invalid-template'};
 return {ok:true,template:value};
}
function templateFor(settings){
 const clean=normalizeDnsSettings(settings);
 return clean.provider==='custom'?clean.customTemplate:PROVIDERS[clean.provider].template;
}
// True when Chromium's resolver would never send this name to a DoH server anyway, or when the name is one
// of the local exceptions. Used by the settings page note and by future callers; the resolver itself has no
// per-name exclusion in Electron, so this is a classifier, not an enforcement hook (see the header).
function isExceptionHost(raw){
 if(typeof raw!=='string')return false;
 const host=raw.trim().toLowerCase().replace(/\.$/,'');
 if(!host)return false;
 if(host==='localhost'||host==='intranet.corp')return true;
 if(host.endsWith('.local')||host.endsWith('.lan')||host.endsWith('.intranet.corp'))return true;
 if(!host.includes('.'))return true; // a single label: the system resolver's search domains answer it
 if(/^\d+\.\d+\.\d+\.\d+$/.test(host)||host.includes(':'))return true; // an IP literal, not a name
 return false;
}
// The smallest valid DNS question: one A query for TEST_HOST. The response check below only reads the
// header (matching id, RCODE, answer count), never the addresses.
function dnsQuery(id,host){
 const labels=host.split('.');
 const question=labels.reduce((n,label)=>n+1+label.length,0)+1+4;
 const buf=Buffer.alloc(12+question);
 buf.writeUInt16BE(id,0);buf.writeUInt16BE(0x0100,2);buf.writeUInt16BE(1,4);
 let offset=12;
 for(const label of labels){buf[offset++]=label.length;buf.write(label,offset,'ascii');offset+=label.length}
 buf[offset++]=0;buf.writeUInt16BE(1,offset);buf.writeUInt16BE(1,offset+2);
 return buf;
}
const toBase64Url=buf=>buf.toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function queryUrl(template,query){
 if(template.includes('{?dns}'))return template.replace('{?dns}','?dns='+toBase64Url(query));
 return template+(template.includes('?')?'&dns=':'?dns=')+toBase64Url(query);
}
function createDnsPrivacy({app,net,getStore,getBrowserVpn=()=>null,getFreeWarp=()=>null,getKinanVpn=()=>null,getWindowsVpn=()=>null,onStateChange=()=>{}}){
 let vpnState='inactive',appliedMode='off',lastApplyError=null,lastTest=null,vpnRefresh=0;
 const settings=()=>normalizeDnsSettings(getStore().dns);
 const effective=()=>{
  const current=settings();
  if(!current.enabled)return {mode:'off',reason:'off',template:''};
  if(vpnState!=='inactive')return {mode:'off',reason:vpnState==='active'?'vpn':'vpn-unverified',template:''};
  const checked=validateTemplate(templateFor(current));
  return checked.ok?{mode:'automatic',reason:'doh',template:checked.template}:{mode:'off',reason:'invalid-template',template:''};
 };
 function apply(){
  if(!app.isReady())return false;
  const target=effective();
  try{
   // enableBuiltInResolver is off by default on Windows: without it the secure lookup has no resolver
   // to run on. It only changes which resolver code runs, not where names go.
   app.configureHostResolver({enableBuiltInResolver:true,
    secureDnsMode:target.mode==='off'?'off':'automatic',
    secureDnsServers:target.mode==='off'?[]:[target.template]});
   appliedMode=target.mode;lastApplyError=target.reason==='invalid-template'?'invalid-template':null;return true;
  }catch(error){lastApplyError=error?.message||String(error);return false}
 }
 function applySettings(next){
  // The caller saved `next` already; apply() reads the store, so this only exists to make the order
  // explicit at the call site. It returns whether the resolver accepted the change.
  void next;return apply();
 }
 function setVpnState(next){
  if(next===vpnState)return false;
  vpnState=next;apply();
  try{onStateChange()}catch{}
  return true;
 }
 function setVpnActive(active){
  ++vpnRefresh;
  return setVpnState(active===true?'active':active===false?'inactive':'unknown');
 }
 // An unavailable result for a provider that exists is not evidence of a disconnected VPN.
 // An absent provider or an explicitly unsupported platform does not block the resolver.
 function presence(status,inactive){
  if(['connected','connecting','disconnecting'].includes(status))return 'active';
  return inactive.includes(status)?'inactive':'unknown';
 }
 async function check(getProvider,inspect){
  try{const provider=getProvider();return provider==null?'inactive':await inspect(provider)}
  catch{return 'unknown'}
 }
 function listPresence(result,inactive){
  if(result?.supported===false)return 'inactive';
  if(!Array.isArray(result?.profiles)||result.error||result.recoveryRequired)return 'unknown';
  const modes=result.profiles.map(item=>presence(item?.status,inactive));
  return modes.includes('active')?'active':modes.includes('unknown')?'unknown':'inactive';
 }
 async function refreshVpnPause(){
  const id=++vpnRefresh;
  // Pause immediately while checking an inactive state. If already known active/unknown, keep it paused
  // until the newer observation resolves; a failed or stale probe cannot re-enable DoH.
  if(vpnState==='inactive')setVpnState('checking');
  else if(appliedMode!=='off')apply();
  const modes=await Promise.all([
   check(getBrowserVpn,provider=>{
    const active=provider.active();
    return active===true?'active':presence(provider.state?.().status??(active===false?'disconnected':''),['disconnected']);
   }),
   check(getFreeWarp,async provider=>presence((await provider.status()).status,['disconnected','missing','unsupported'])),
   check(getKinanVpn,async provider=>listPresence(await provider.state(getStore().kinanVpn),['disconnected','unsupported'])),
   check(getWindowsVpn,async provider=>listPresence(await provider.list(),['disconnected']))
  ]);
  if(id!==vpnRefresh)return false;
  return setVpnState(modes.includes('active')?'active':modes.includes('unknown')?'unknown':'inactive');
 }
 function state(){
  const current=settings(),target=effective();
  return {enabled:current.enabled,provider:current.provider,customTemplate:current.customTemplate,
   template:target.template||templateFor(current),exceptions:[...EXCEPTIONS],
   effective:!current.enabled?'off':vpnState==='active'?'paused-vpn':vpnState!=='inactive'?'paused-vpn-unverified':
    (target.reason==='doh'&&appliedMode==='automatic'?'doh':'off'),
   vpnActive:vpnState==='active',appliedMode,lastTest,error:lastApplyError};
 }
 async function test(){
  const current=settings(),checked=validateTemplate(templateFor(current));
  if(!checked.ok)return {ok:false,error:checked.error,ms:0};
  const started=Date.now(),id=Math.floor(Math.random()*65536);
  const url=queryUrl(checked.template,dnsQuery(id,TEST_HOST));
  let timer=null;
  try{
   if(typeof net.fetch!=='function')return {ok:false,error:'unavailable',ms:Date.now()-started};
   const controller=new AbortController();
   timer=setTimeout(()=>controller.abort(),TEST_TIMEOUT_MS);
   const response=await net.fetch(url,{headers:{accept:'application/dns-message'},signal:controller.signal});
   const ms=Date.now()-started;
   if(response.status!==200){await cancelBody(response);return lastTest={ok:false,error:'unreachable',ms}}
   const type=String(response.headers.get('content-type')||'');
   if(!type.includes('application/dns-message')){await cancelBody(response);return lastTest={ok:false,error:'bad-response',ms}}
   const body=await readBoundedResponse(response,MAX_DNS_RESPONSE_BYTES);
   if(body.length<12||body.readUInt16BE(0)!==id)return lastTest={ok:false,error:'bad-response',ms};
   if((body.readUInt16BE(2)&0x000f)!==0||body.readUInt16BE(6)===0)return lastTest={ok:false,error:'bad-response',ms};
   return lastTest={ok:true,ms};
  }catch(error){
   const ms=Date.now()-started;
   return lastTest={ok:false,error:error?.name==='AbortError'?'timeout':error?.code==='EFBIG'?'bad-response':'unreachable',ms};
  }finally{if(timer)clearTimeout(timer)}
 }
 return {settings,normalizePatch,validateTemplate,templateFor,isExceptionHost,apply,applySettings,setVpnActive,refreshVpnPause,state,test};
}
module.exports={createDnsPrivacy,normalizeDnsSettings,normalizePatch,validateTemplate,templateFor,isExceptionHost,PROVIDERS,PROVIDER_IDS,EXCEPTIONS,DEFAULT_SETTINGS};
