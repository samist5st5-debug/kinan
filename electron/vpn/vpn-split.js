'use strict';
// Per-site split tunnelling for the KINAN in-browser VPN (browser-vpn.js).
//
// The tunnel stays one proxy for the whole session; a site is split out of it
// through Chromium's proxy bypass list, never through a second tunnel or a
// second session. The default route is the tunnel: only a site the user
// names goes direct, and only while the KINAN in-browser VPN is the active
// provider (WARP and Windows VPN are system-wide and never see these rules).
//
// Safety notes, kept here so a later reader cannot miss them:
//  - The bypass list is Chromium's comma-separated proxyBypassRules; each
//    direct DNS name is listed twice (host and *.host) so the site and its
//    subdomains both go direct, and nothing else does.
//  - The Cloudflare trace host is never bypassed: connect() verifies the
//    tunnel through it, so bypassing it would make every connect fail as
//    browser-unreachable. A rule naming it is refused with 'trace-host'.
//  - A direct site resolves through the system DNS and shows its domain to
//    the network: that is what "direct" means, and the Settings text says so.
//  - The store keeps only {host:'direct'}; a site with no rule is a tunnel
//    site. There is no rule that can switch a site to direct by accident.
const {isIP}=require('node:net');
const {getDomain}=require('tldts-experimental');
const PSL_OPTIONS={allowPrivateDomains:true,extractHostname:false};
const MAX_SPLIT_RULES=500;
const TRACE_HOSTS=new Set(['www.cloudflare.com','cloudflare.com']);
const HOST_LABEL=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function normalizeHost(value){
 if(typeof value!=='string')return null;
 let host=value.trim().toLowerCase();
 if(host.startsWith('*.'))host=host.slice(2);
 if(host.endsWith('.'))host=host.slice(0,-1);
 if(!host||host.length>253)return null;
 if(host.includes('://')||host.includes('/')||host.includes(':')||host.includes(' '))return null;
 if(host.split('.').some(label=>!HOST_LABEL.test(label)))return null;
 // Only explicit hosts/registrable domains, never a whole public suffix, including shared
 // private hosting suffixes. The PSL default rule still allows dotted private names (host.lan,
 // host.example), while a bare label adds no new bypass beyond Chromium's existing <local>.
 // Preserve explicit IPv4 literals as exact addresses; IPv6 input remains unsupported here.
 return isIP(host)===4||getDomain(host,PSL_OPTIONS)?host:null;
}
// The stored rules, cleaned: only valid hosts, only 'direct', never the
// trace host, at most MAX_SPLIT_RULES (sorted, so the cut is deterministic).
function normalizeSplitRules(value){
 const rules={};
 if(!value||typeof value!=='object'||Array.isArray(value))return rules;
 for(const host of Object.keys(value).sort()){
  if(Object.keys(rules).length>=MAX_SPLIT_RULES)break;
  const clean=normalizeHost(host);
  if(!clean||TRACE_HOSTS.has(clean)||value[host]!=='direct')continue;
  rules[clean]='direct';
 }
 return rules;
}
// A rule covers its host and every subdomain of it, and nothing else.
function routeForHost(rules,host){
 const clean=normalizeHost(host);
 if(!clean)return 'tunnel';
 let at=clean;
 for(;;){
  if(rules[at]==='direct'&&normalizeHost(at)&&(at===clean||!isIP(at)))return 'direct';
  const dot=at.indexOf('.');
  if(dot<0)return 'tunnel';
  at=at.slice(dot+1);
 }
}
// Chromium's proxyBypassRules: comma-separated, '<local>' first. The trace
// host is dropped even if it somehow reached this list (defence in depth).
function splitBypassRules(rules){
 const clean=normalizeSplitRules(rules),parts=['<local>'];
 for(const host of Object.keys(clean)){
  if(TRACE_HOSTS.has(host))continue;
  parts.push(host);if(!isIP(host))parts.push('*.'+host);
 }
 return parts.join(',');
}
// One rule change against the stored rules: 'direct' adds it, 'tunnel'
// removes it (the default). Nothing else is written.
function splitChange(rules,host,route){
 const clean=normalizeHost(host);
 if(!clean)return {ok:false,error:'invalid-host'};
 if(route!=='direct'&&route!=='tunnel')return {ok:false,error:'invalid-route'};
 if(TRACE_HOSTS.has(clean))return {ok:false,error:'trace-host'};
 const next=normalizeSplitRules(rules);
 if(route==='direct'){
  if(!next[clean]&&Object.keys(next).length>=MAX_SPLIT_RULES)return {ok:false,error:'too-many'};
  next[clean]='direct';
 }else delete next[clean];
 return {ok:true,rules:next,host:clean,route};
}
function splitRulesEqual(a,b){
 const x=normalizeSplitRules(a),y=normalizeSplitRules(b),kx=Object.keys(x);
 return kx.length===Object.keys(y).length&&kx.every(host=>y[host]==='direct');
}
function listSplitRules(rules){return Object.keys(normalizeSplitRules(rules)).sort()}
module.exports={MAX_SPLIT_RULES,TRACE_HOSTS,normalizeHost,normalizeSplitRules,routeForHost,splitBypassRules,splitChange,splitRulesEqual,listSplitRules};
