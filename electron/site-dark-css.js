'use strict';
// The one request site dark mode makes: a stylesheet the page already links from another origin. The dark library may
// not read such a sheet itself (no CORS), so without this half of a page stayed light (x.com).
// What it hands back ends up inside the page, so a page could ask for any address to read it. Therefore:
//   - no cookies, no HTTP sign-in, no referrer; the page's own session, so its proxy and the ad blocker still apply
//   - only a text/css answer, bounded in size and time
//   - an https page gets https only, and a public page never reaches this computer or the local network;
//     every redirect hop is checked again
// shortcut: the address is resolved before the request, so a DNS answer that changes between the two is not caught;
// pinning the resolved address would need a custom resolver.
const {BlockList,isIP}=require('node:net');
const MAX_BYTES=4*1024*1024,TIMEOUT=10000,MAX_HOPS=4;
const PRIVATE=new BlockList();
for(const [address,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',3]])PRIVATE.addSubnet(address,bits,'ipv4');
for(const [address,bits] of [['::',96],['fc00::',7],['fe80::',10],['fec0::',10],['ff00::',8],['2002::',16],['64:ff9b::',96],['64:ff9b:1::',48]])PRIVATE.addSubnet(address,bits,'ipv6');
const bare=host=>String(host).replace(/^\[|\]$/g,'').replace(/\.$/,'').toLowerCase();
// unknown: the answer when the name does not resolve, chosen by the caller so that it refuses.
async function isPrivateHost(hostname,resolve,unknown){
 const host=bare(hostname);
 if(!host||host==='localhost'||/\.(localhost|local|lan|internal|home\.arpa)$/.test(host))return true;
 let addresses=[host];
 if(!isIP(host)){try{addresses=await resolve(host)}catch{return unknown}}
 if(!addresses?.length||addresses.some(a=>!isIP(a)))return unknown;
 return addresses.some(a=>PRIVATE.check(a,isIP(a)===6?'ipv6':'ipv4'));
}
async function allowedTarget(target,pageUrl,resolve){
 let to,from;try{to=new URL(target);from=new URL(pageUrl)}catch{return false}
 if(to.protocol!=='https:'&&to.protocol!=='http:')return false;
 if(to.username||to.password||(from.protocol==='https:'&&to.protocol!=='https:'))return false;
 // A local address is reached only by a page that is itself, as typed, that same local host. The page's name is never
 // looked up for this: a name that also answers a private address must not open the local network (DNS rebinding).
 const own=bare(from.hostname);
 if(bare(to.hostname)===own&&(own==='localhost'||own.endsWith('.localhost')||(isIP(own)&&PRIVATE.check(own,isIP(own)===6?'ipv6':'ipv4'))))return true;
 return !await isPrivateHost(to.hostname,resolve,true);
}
async function readBounded(response,limit){
 const chunks=[];let size=0;
 for await(const chunk of response.body||[]){size+=chunk.length;if(size>limit)throw Error('css-too-large');chunks.push(chunk)}
 return Buffer.concat(chunks).toString('utf8');
}
// sessionFetch is electron/session-fetch.js: fetch through one Electron session.
async function fetchStylesheet({sessionFetch,session,url,pageUrl,limit=MAX_BYTES}){
 // Behind a proxy (KINAN VPN) the name is the proxy's to resolve: looking it up here would show it to the local DNS.
 // A public stand-in keeps the checks on literal addresses and local names.
 const lookup=async host=>(await session.resolveHost(host)).endpoints.map(e=>e.address);
 const resolveFor=async address=>{
  let route='DIRECT';try{if(typeof session.resolveProxy==='function')route=String(await session.resolveProxy(address))}catch{route='UNKNOWN'}
  return route==='DIRECT'?lookup:async()=>['93.184.216.34'];
 };
 const signal=AbortSignal.timeout(TIMEOUT);
 let target=String(url);
 for(let hop=0;hop<=MAX_HOPS;hop++){
  if(!await allowedTarget(target,pageUrl,await resolveFor(target)))throw Error('css-refused');
  const response=await sessionFetch(session,target,{credentials:'omit',redirect:'manual',signal,headers:{accept:'text/css,*/*;q=0.1'}});
  if(response.status>=300&&response.status<400){
   const next=response.headers.get('location');
   if(!next)throw Error('css-redirect');
   target=new URL(next,target).href;continue;
  }
  if(!response.ok||!/^text\/css\b/i.test(String(response.headers.get('content-type')||'').trim())){
   void response.body?.cancel().catch(()=>{});throw Error('css-not-css');
  }
  return readBounded(response,limit);
 }
 throw Error('css-redirect');
}
module.exports={fetchStylesheet,allowedTarget,isPrivateHost,MAX_BYTES};
