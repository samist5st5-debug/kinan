'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createFilterEngine,LISTS}=require('./adblock-engine.js');

const SOURCE_URL='https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts';
const SOURCE_URLS=[
 SOURCE_URL,
 'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/multi.txt'
];
const MAX_CACHE_BYTES=18*1024*1024;
const MAX_DOWNLOAD_BYTES=20*1024*1024;
const MAX_RULES=260000;
const STALE_MS=3*24*60*60*1000;
const CACHE_HEADER='# KINAN_ADBLOCK_V4';
const FALLBACK=[
 'doubleclick.net','googlesyndication.com','googleadservices.com','2mdn.net',
 'googletagservices.com','google-analytics.com','adservice.google.com','ads.youtube.com',
 'amazon-adsystem.com','adnxs.com','adsrvr.org','criteo.com','criteo.net',
 'outbrain.com','taboola.com','pubmatic.com','rubiconproject.com','openx.net',
 'casalemedia.com','scorecardresearch.com'
];

function validDomain(value){
 return typeof value==='string'&&value.length>3&&value.length<254&&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value);
}
function domainFromRule(raw){
 let line=String(raw||'').trim();
 if(!line||line.startsWith('!')||line.startsWith('[')||line.startsWith('#')||line.startsWith('@@'))return '';
 // Only whitespace-delimited hosts comments are comments. A '#' touching the
 // rule can mark cosmetic syntax or a URL fragment, not an unconditional ban.
 const comment=line.startsWith('||')?-1:line.search(/\s+#(?![#@$?%])/);
 if(comment>=0)line=line.slice(0,comment).trimEnd();
 const anchored=/^\|\|([a-z0-9.-]+)\^$/i.exec(line);
 const hosts=/^(?:0\.0\.0\.0|127\.0\.0\.1|::1)\s+([a-z0-9.-]+)$/i.exec(line);
 // Otherwise only a plain DNS name is acceptable; never strip filter
 // operators, modifiers, path or resource qualifiers to turn a rule into a name.
 const candidate=(anchored?.[1]??hosts?.[1]??line).toLowerCase().replace(/\.$/,'');
 return validDomain(candidate)?candidate:'';
}
let parseCount=0;
function parseHosts(text,{includeFallback=true}={}){
 return fillHosts(text,new Set(includeFallback?FALLBACK:[]));
}
function fillHosts(text,out){
 parseCount++;
 if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>MAX_DOWNLOAD_BYTES)return out;
 // Line by line, never splitting the whole text: the 4.8 MB list as an array of 300k lines was ~16 MB of startup garbage.
 for(let at=0;at<text.length&&out.size<MAX_RULES;){
  let end=text.indexOf('\n',at);if(end<0)end=text.length;
  const raw=text.charCodeAt(end-1)===13?text.slice(at,end-1):text.slice(at,end);at=end+1;
  const domain=domainFromRule(raw);
  if(!domain||domain==='localhost'||domain==='localhost.localdomain'||domain==='broadcasthost')continue;
  out.add(domain);
 }
 return out;
}
// Live large lists only. Public parsing and refresh merging still use Sets.
// A validated rule is ASCII, at most 253 bytes. Store a one-byte length
// followed by the literal bytes. The table holds offsets, never hash verdicts.
class HostIndex{
 constructor(capacity){
  this.slots=new Uint32Array(1<<19); // below half full at MAX_RULES
  this.bytes=new Uint8Array(capacity);
  this.used=0;this.size=0;this.overflow=new Set();
 }
 // Bounded probing keeps even pathologically clustered inputs inexpensive.
 // An empty slot is zero. An occupied slot points just past the length byte.
 probe(host,start,hash){
  const slots=this.slots,bytes=this.bytes,len=host.length-start;
  let slot=(hash^(hash>>>16))&(slots.length-1);
  for(let n=0;n<48;n++,slot=(slot+1)&(slots.length-1)){
   const at=slots[slot];
   if(!at)return slot;
   if(bytes[at-1]!==len)continue;
   let i=0;
   while(i<len&&bytes[at+i]===host.charCodeAt(start+i))i++;
   if(i===len)return slot;
  }
  return -1;
 }
 add(host){
  let hash=2166136261;
  for(let i=host.length-1;i>=0;i--)hash=Math.imul(hash^host.charCodeAt(i),16777619);
  const slot=this.probe(host,0,hash);
  if(slot<0){
   if(!this.overflow.has(host)){this.overflow.add(host);this.size++}
   return;
  }
  if(this.slots[slot])return;
  const len=host.length;
  if(this.used+1+len>this.bytes.length)throw Error('hosts-capacity');
  this.bytes[this.used++]=len;this.slots[slot]=this.used;
  for(let i=0;i<len;i++)this.bytes[this.used++]=host.charCodeAt(i);
  this.size++;
 }
 has(host,suffixes=false){
  // Reverse hashing reuses each suffix; a match always compares all bytes.
  let hash=2166136261,seenDot=false;
  for(let i=host.length-1;i>=0;i--){
   const c=host.charCodeAt(i);
   if(suffixes&&c===46){
    if(seenDot){
     const slot=this.probe(host,i+1,hash);
     if(slot<0?this.overflow.has(host.slice(i+1)):this.slots[slot]!==0)return true;
    }
    seenDot=true; // a single label cannot be a validated rule
   }
   hash=Math.imul(hash^c,16777619);
  }
  const slot=this.probe(host,0,hash);
  return slot<0?this.overflow.has(host):this.slots[slot]!==0;
 }
}
const COMPACT_AT=2*1024*1024;
function parseRuntimeHosts(text){
 if(typeof text!=='string'||text.length<COMPACT_AT||text.length>MAX_DOWNLOAD_BYTES)return parseHosts(text);
 // Each accepted name fits its input line, plus a final separator and the built-ins.
 const out=new HostIndex(text.length+1+FALLBACK.reduce((n,s)=>n+s.length+1,0));
 for(const domain of FALLBACK)out.add(domain);
 return fillHosts(text,out);
}
function hostBlocked(domains,hostname){
 let host=String(hostname||'').toLowerCase().replace(/\.$/,'');
 if(!validDomain(host))return false;
 if(domains instanceof HostIndex)return domains.has(host,true);
 for(;;){
  if(domains.has(host))return true;
  const dot=host.indexOf('.');
  if(dot<0)return false;
  host=host.slice(dot+1);
 }
}
async function readLimitedText(response){
 const declared=Number(response.headers?.get?.('content-length')||0);
 if(declared>MAX_DOWNLOAD_BYTES)throw Error('list-too-large');
 if(!response.body?.getReader){
  const text=await response.text();
  if(Buffer.byteLength(text,'utf8')>MAX_DOWNLOAD_BYTES)throw Error('list-too-large');
  return text;
 }
 const reader=response.body.getReader(),chunks=[];let bytes=0;
 try{
  for(;;){
   const {value,done}=await reader.read();if(done)break;
   bytes+=value.byteLength;
   if(bytes>MAX_DOWNLOAD_BYTES)throw Error('list-too-large');
   chunks.push(Buffer.from(value));
  }
 }finally{reader.releaseLock()}
 return Buffer.concat(chunks).toString('utf8');
}
const REFRESH_DELAY_MS=3*60*1000;
// Lists older than this (a fresh install has only the bundled copy, which is never newer than the build)
// are refreshed soon after start, instead of after the usual few minutes.
const EARLY_REFRESH_DELAY_MS=25*1000,EARLY_REFRESH_AGE_MS=3*24*60*60*1000;
// Compiling takes about a second on the main thread: it waits for pages that are still loading, but never longer than this.
const BUSY_WAIT_MS=10*1000,BUSY_POLL_MS=500;
// A browser left open for days still updates its lists: they are checked again on this timer (refresh() downloads only
// what has gone stale).
const REPEAT_REFRESH_MS=6*60*60*1000;
// Start-up (hark/startup): the listener is attached before the lists are loaded; a request that arrives first waits in
// it (hold()) until initialize() finishes, but never longer than this. Pages wait for the ad blocker the same time.
const EARLY_HOLD_MS=3000,MAX_HELD_REQUESTS=256;
function createAdBlocker({cachePath,fetchImpl=global.fetch,pageAllowed=null,onBlocked=null,pagesBusy=null,now=Date.now,mainFrameGate=null,repeatMs=REPEAT_REFRESH_MS,holdMs=EARLY_HOLD_MS}={}){
 // Optional hooks for the block report. A failing hook never changes a decision.
 const allowedPage=(details,ses)=>{try{return typeof pageAllowed==='function'&&pageAllowed(details,ses)===true}catch{return false}};
 const reportBlocked=details=>{try{if(typeof onBlocked==='function')onBlocked(details)}catch{}};
 if(typeof cachePath!=='string'||!path.isAbsolute(cachePath))throw Error('invalid-adblock-cache');
 let domains=new Set(FALLBACK),enabled=true,ready=false,updatedAt=0,blocked=0,refreshing=null,startupRefresh=null,startupRefreshDelay=0,repeatRefresh=null;
 const attached=new WeakSet();
 // Early requests held in the listener while the lists load (hold() → initialize() or holdMs releases them).
 let holding=false,held=[],holdTimer=null,refreshController=null;
 function release(){
  holding=false;if(holdTimer){clearTimeout(holdTimer);holdTimer=null}
  for(const waiting of held.splice(0))waiting();
 }
 function hold(){
  if(!enabled||loaded||holding)return false;
  holding=true;holdTimer=setTimeout(release,holdMs);holdTimer.unref?.();return true;
 }
 const filters=createFilterEngine({directory:path.dirname(cachePath),fetchImpl});

 async function loadBundled(){
  try{
   const text=await fs.promises.readFile(path.join(__dirname,'..','..','assets','adblock','hosts.txt'),'utf8');
   const parsed=parseRuntimeHosts(text);if(parsed.size<=FALLBACK.length)return false;
   domains=parsed;ready=true;return true;
  }catch{return false}
 }

 async function loadCached(){
  try{
   const stat=await fs.promises.stat(cachePath);
   if(!stat.isFile()||stat.size<=0||stat.size>MAX_CACHE_BYTES)return false;
   const text=await fs.promises.readFile(cachePath,'utf8');
   // Older caches contain already flattened rules and cannot be revalidated.
   if(!text.startsWith(CACHE_HEADER+'\n'))return false;
   const parsed=parseRuntimeHosts(text);
   if(parsed.size<=FALLBACK.length)return false;
   domains=parsed;ready=true;updatedAt=stat.mtimeMs||Date.now();return true;
  }catch{return false}
 }
 async function downloadSource(url,signal){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),14000);
  try{
   const response=await fetchImpl(url,{signal:AbortSignal.any([signal,controller.signal]),redirect:'follow',
    headers:{Accept:'text/plain,*/*;q=0.5'}});
   if(!response?.ok)throw Error('download-failed');
   return parseHosts(await readLimitedText(response));
  }finally{clearTimeout(timer)}
 }
 async function refresh(force=false){
  if(!enabled)return{ok:false,error:'disabled',rules:domains.size};
  // Refresh both independently even if hosts are cached. On an explicit refresh,
  // wait for both so Settings cannot report complete success after a partial refresh.
  const filterResult=filters.refresh(force).catch(()=>({ok:false,error:'filter-update-failed'}));
  const result=await refreshHosts(force);
  if(!force)return result;
  const network=await filterResult;
  const partial=network.partial===true||Number.isInteger(result.sources)&&result.sources<SOURCE_URLS.length;
  return{...result,ok:result.ok&&network.ok&&!partial,partial,filters:network,
   ...(!result.ok?{}:partial?{error:'partial-update'}:!network.ok?{error:network.error}:{})};
 }
 async function refreshHosts(force){
  if(refreshing)return refreshing;
  if(!force&&ready&&Date.now()-updatedAt<STALE_MS)return{ok:true,rules:domains.size,cached:true};
  const refresh=new AbortController();refreshController=refresh;
  refreshing=(async()=>{
   try{
    if(typeof fetchImpl!=='function')return{ok:false,error:'fetch-unavailable',rules:domains.size};
    const settled=await Promise.allSettled(SOURCE_URLS.map(url=>downloadSource(url,refresh.signal)));
    if(refresh.signal.aborted)return{ok:false,error:'disabled',rules:domains.size};
    const merged=new Set(FALLBACK);let successful=0;
    for(const result of settled){
     if(result.status!=='fulfilled')continue;
     successful++;
     for(const domain of result.value){
      if(merged.size>=MAX_RULES)break;
      merged.add(domain);
     }
    }
    if(!successful||merged.size<5000)return{ok:false,error:'list-invalid',rules:domains.size};
    // The cache combines all hosts sources. Keep the previous complete list when a source is unavailable.
    if(successful<SOURCE_URLS.length)return{ok:false,error:'partial-update',rules:domains.size,sources:successful};
    await fs.promises.mkdir(path.dirname(cachePath),{recursive:true});
    const temp=cachePath+'.tmp';
    const normalized=CACHE_HEADER+'\n'+[...merged].sort().join('\n')+'\n';
    if(Buffer.byteLength(normalized,'utf8')>MAX_CACHE_BYTES)throw Error('cache-too-large');
    // Build before persisting. Keep the previous live list until the write succeeds.
    let next=merged;
    if(normalized.length>=COMPACT_AT){
     next=new HostIndex(normalized.length);
     for(const domain of merged)next.add(domain);
    }
    try{
     await fs.promises.writeFile(temp,normalized,'utf8');
     refresh.signal.throwIfAborted();
     await fs.promises.rename(temp,cachePath);
    }finally{await fs.promises.rm(temp,{force:true}).catch(()=>{})}
    if(refresh.signal.aborted)return{ok:false,error:'disabled',rules:domains.size};
    domains=next;ready=true;updatedAt=Date.now();
    return{ok:true,rules:domains.size,cached:false,sources:successful};
   }catch(error){
    return{ok:false,error:refresh.signal.aborted?'disabled':error?.name==='AbortError'?'timeout':'update-failed',rules:domains.size};
   }finally{refreshing=null;refreshController=null}
  })();
  return refreshing;
 }
 function attach(ses){
  if(!ses?.webRequest||attached.has(ses))return false;
  ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,callback)=>{
   // The page itself is never an ad: it only passes KINAN's security gate (security-pages.js: harmful sites, the
   // proceed links of warning pages, HTTPS first), which works whether or not ad blocking is on.
   if(details.resourceType==='mainFrame'){
    let answer=null;try{answer=typeof mainFrameGate==='function'?mainFrameGate(details):null}catch{answer=null}
    callback(answer||{});return;
   }
   // A frame of a harmful site is cancelled by the same gate even with blocking off; when it lets the frame through
   // (a site the person proceeded to, or a site the list does not know) the usual filtering still runs below.
   if(details.resourceType==='subFrame'){
    let answer=null;try{answer=typeof mainFrameGate==='function'?mainFrameGate(details):null}catch{answer=null}
    if(answer&&answer.cancel){callback({cancel:true});return}
   }
   if(!enabled||allowedPage(details,ses)){callback({});return}
   // At capacity, decide immediately using the currently available rules (never an unconditional allow).
   if(holding&&held.length<MAX_HELD_REQUESTS){held.push(()=>{try{decide(details,callback,ses)}catch{}});return}
   decide(details,callback,ses);
  });
  attached.add(ses);return true;
 }
 function decide(details,callback,ses){
   if(!enabled||allowedPage(details,ses)){callback({});return}
   try{
    const url=new URL(details.url);
    const youtubeAds=/(^|\.)(?:youtube\.com|youtube-nocookie\.com)$/i.test(url.hostname)&&/^\/(?:pagead(?:\/|$)|api\/stats\/ads(?:\/|$)|get_midroll_info(?:\/|$))/.test(url.pathname);
    const decision=filters.match(details);
    // A $redirect rule serves a harmless stand-in (e.g. an empty script) so
    // pages that depend on the ad script keep working instead of breaking.
    if(!decision.exception&&decision.match&&decision.redirect?.dataUrl&&details.resourceType!=='subFrame'){blocked++;reportBlocked(details);callback({redirectURL:decision.redirect.dataUrl});return}
    if(!decision.exception&&(decision.match||hostBlocked(domains,url.hostname)||youtubeAds)){blocked++;reportBlocked(details);callback({cancel:true});return}
   }catch{}
   callback({});
 }
 function setEnabled(value){
  const wasEnabled=enabled;enabled=!!value;
  if(!enabled){
   release();
   if(startupRefresh){clearTimeout(startupRefresh);startupRefresh=null}
   if(repeatRefresh){clearInterval(repeatRefresh);repeatRefresh=null}
   refreshController?.abort();
   filters.cancelRefresh();
  }else if(!wasEnabled&&loaded)scheduleRefreshes();
  return enabled;
 }
 function status(){return{enabled,ready,hostsParses,compiledBy:filters.status().compiledBy,rules:domains.size+filters.status().rules,networkRules:filters.status().rules,scriptlets:filters.status().scriptlets,cookies:filters.status().cookies,blocked,updatedAt,source:SOURCE_URL,sources:SOURCE_URLS,filterSources:LISTS.map(x=>x[1])}}
 // Switching blocking off and on again starts the service again: the lists are already compiled then, and
 // compiling them again held the main process for most of a second on every switch-on (stress 0.9.119).
 let loaded=false,hostsParses=0;
 async function initialize(options={}){
  if(loaded&&ready&&filters.status().rules>0)return status();
  try{
  await filters.initialize(options).catch(()=>{});
  // The downloaded cache replaces the bundled list entirely, so the bundled one is parsed only when there is
  // no usable cache (each parse of the hosts list is ~300 ms on the main thread; stress 0.9.119).
  const parsesBefore=parseCount;
  if(!await loadCached())await loadBundled();
  hostsParses=parseCount-parsesBefore;
  loaded=true;
  }finally{release()}
  scheduleRefreshes();
  return status();
 }
 function scheduleRefreshes(){
  if(!enabled)return;
  // Downloaded lists are compiled on the main thread (about a second): not while the first pages load, but a
  // few minutes after start. The bundled or cached lists block from the first request.
  // Only one start-up refresh is ever waiting.
  const busy=()=>{try{return typeof pagesBusy==='function'&&pagesBusy()===true}catch{return false}};
  // A turn that lands while pages are loading is left to the next one.
  if(!repeatRefresh){repeatRefresh=setInterval(()=>{if(!busy())void refresh(false)},repeatMs);repeatRefresh.unref?.()}
  if(!startupRefresh){
   const newest=Math.max(updatedAt||0,filters.status().updatedAt||0);
   const delay=now()-newest>EARLY_REFRESH_AGE_MS?EARLY_REFRESH_DELAY_MS:REFRESH_DELAY_MS;
   const run=waitedSince=>{
    if(busy()&&now()-waitedSince<BUSY_WAIT_MS){startupRefresh=setTimeout(()=>run(waitedSince),BUSY_POLL_MS);startupRefresh.unref?.();return}
    startupRefresh=null;void refresh(false);
   };
   startupRefresh=setTimeout(()=>run(now()),delay);startupRefresh.unref?.();
   startupRefreshDelay=delay;
  }
 }
 // A window destination or a script-made tab redirect: the hosts lists, plus the popup-only ($popup) rules of the
 // filter lists and KINAN's own popup list. Pages themselves are never checked against $popup rules.
 const isPopupBlocked=(url,sourceUrl)=>{
  if(!enabled)return false;
  try{if(hostBlocked(domains,new URL(url).hostname))return true}catch{return false}
  try{return filters.popup(url,sourceUrl)===true}catch{return false}
 };
 return{attach,hold,setEnabled,status,refresh,initialize,isPopupBlocked,badware:url=>{try{return filters.badware(url)}catch{return ''}},startupRefreshDelay:()=>startupRefreshDelay,cosmetics:(url,tokens)=>enabled?filters.cosmetics(url,tokens):'',
  scripts:url=>enabled?filters.scripts(url):[],setCookieBlocking:value=>filters.setCookieBlocking(value),isBlocked:url=>{
  try{return enabled&&hostBlocked(domains,new URL(url).hostname)}catch{return false}
 }};
}
module.exports={MAX_RULES,MAX_DOWNLOAD_BYTES,MAX_HELD_REQUESTS,EARLY_HOLD_MS,EARLY_REFRESH_DELAY_MS,REFRESH_DELAY_MS,createAdBlocker,parseHosts,parseRuntimeHosts,hostBlocked,domainFromRule,SOURCE_URLS,FALLBACK,CACHE_HEADER};
