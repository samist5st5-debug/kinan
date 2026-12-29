'use strict';
/*
 * ABP/uBlock-syntax filtering: network rules (block and neutered "redirect"
 * resources), element hiding CSS, and uBlock Origin scriptlets.
 *
 * Scriptlet CODE comes only from the bundled, version-pinned uBlock Origin
 * resources library (assets/adblock/ubo-resources.json, shipped with the
 * engine version it matches). Filter lists may be refreshed online, but they
 * can only name bundled scriptlets and pass them arguments; no JavaScript is
 * ever downloaded or executed from the network.
 */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {FiltersEngine,Request}=require('@ghostery/adblocker');
const {Worker}=require('node:worker_threads');
const ENGINE_VERSION=(()=>{try{return require('@ghostery/adblocker/package.json').version}catch{return 'unknown'}})();

// Lists carrying uBlock scriptlet rules are taken from Ghostery's mirror of
// uBlock Origin, which URL-encodes scriptlet arguments as this engine expects
// (raw uBlock lists would yield broken scriptlets). Lists without scriptlets
// come from their maintainers.
const GHOSTERY='ghostery:';
// [file, update source, group, minimum lines for a believable download]
const LISTS=[
 ['easylist.txt','https://easylist.to/easylist/easylist.txt','ads',1000],
 ['easyprivacy.txt',GHOSTERY+'easyprivacy','ads',1000],
 ['liste-ar.txt','https://easylist-downloads.adblockplus.org/Liste_AR.txt','ads',300],
 ['ubo-filters.txt',GHOSTERY+'ublock-filters','ads',1000],
 ...['2020','2021','2022','2023','2024','2025','2026'].map(y=>['ubo-filters-'+y+'.txt',GHOSTERY+'ublock-filters-'+y,'ads',100]),
 ['ubo-badware.txt',GHOSTERY+'ublock-badware','ads',500],
 ['ubo-privacy.txt',GHOSTERY+'ublock-privacy','ads',500],
 ['ubo-quick-fixes.txt',GHOSTERY+'ublock-quick-fixes','ads',50],
 ['ubo-resource-abuse.txt',GHOSTERY+'ublock-abuse','ads',20],
 ['easylist-cookie.txt',GHOSTERY+'easylist-cookie','cookies',1000],
 ['ubo-annoyances-cookies.txt',GHOSTERY+'ublock-annoyances-cookies','cookies',500],
];
const RESOURCES='ubo-resources.json';
// KINAN's own exceptions, added after every list so no list update can undo them.
// YouTube checks static.doubleclick.net/instream/ad_status.js on the first visit; the lists swap it for an
// empty data: script, the player aborts the check and shows an error inside the video box until it retries.
// Allowed only when YouTube itself asks for it; every other site still gets the stand-in.
// The YouTube player also pings www.youtube.com/generate_204 (its connection check before the first frame) and posts its
// playback quality to /api/stats/qoe. The privacy lists block both; the player then waits on them, the video starts seconds
// late and YouTube shows «Experiencing interruptions?» (sami, 2026-11-25). Neither carries ads; the other trackers stay blocked.
// YouTube's own event log (POST /youtubei/v1/log_event) is cancelled by uBlock's privacy list. It carries no ads, and
// EasyPrivacy leaves it open on youtube.com on purpose: a silent event log reads as an ad blocker, the player holds the
// video back and raises «هل ينقطع التشغيل؟» again (sami, 2026-12-04). Open only when YouTube itself asks; ads stay blocked.
const KINAN_RULES=[
 '@@||static.doubleclick.net/instream/ad_status.js$script,xhr,domain=youtube.com|youtube-nocookie.com',
 '@@||youtube.com/generate_204$domain=youtube.com|youtube-nocookie.com',
 '@@||youtube.com/api/stats/qoe$domain=youtube.com|youtube-nocookie.com',
 '@@||youtube.com/youtubei/v1/log_event$domain=youtube.com|youtube-nocookie.com',
 '@@||youtube-nocookie.com/youtubei/v1/log_event$domain=youtube.com|youtube-nocookie.com',
].join('\n');
// Popup-only rules ($popup) name addresses that must never open as a new window (pop-unders, click-catchers).
// The network engine ignores that option, so these rules are read separately (popupRules) and matched only
// against window destinations and script-made tab redirects (ad-blocker.js isPopupBlocked).
// KINAN's own: domains seen opening from click-catching overlays inside streaming players (2026-11 report).
const KINAN_POPUP_RULES=[
 '||cjgelphjcvfzdd.com^$popup',
 '||balesi.com^$popup',
 '||traveldiscountzone.com^$popup',
];
// The downloaded lists are not signed (their publishers sign nothing), so what a changed list could do is limited here:
//  - no list supplies CSS declarations; keep ordinary element hiding and its exceptions only;
//  - scriptlets that need trust (set any cookie, rewrite replies or text) only from uBlock's lists, as uBlock does.
function trustedScriptlets(resourcesText){
 const out=new Set();
 try{for(const s of JSON.parse(resourcesText).scriptlets||[])if(s.requiresTrust||/^trusted-/.test(s.name))for(const n of [s.name,...(s.aliases||[])])out.add(String(n).replace(/\.js$/,''))}catch{}
 return out;
}
function sanitizeList(listName,text,trusted){
 const own=listName.startsWith('ubo-');
 return String(text).split('\n').filter(line=>{
  const raw=line.trim();
  if(raw.startsWith('!'))return true;
  const rule=/(#@?[?$%]?#)(.*)$/.exec(raw);if(!rule)return true;
  const [,separator,selector]=rule;
  if(separator!=='##'&&separator!=='#@#')return false;
  const body=selector.trim();
  const scriptlet=/^\+js\(\s*["']?([^,"')\s]*)/.exec(body);
  if(scriptlet){const name=scriptlet[1].replace(/\.js$/,'');return own||!(name.startsWith('trusted-')||trusted.has(name))}
  // Ghostery supports style declarations even with extended selectors disabled.
  return !body.startsWith('^')&&!/[{}]|:style\(/.test(body);
 }).join('\n');
}
const POPUP_DROP=new Set(['popup','doc','document','subdocument','frame','script','xhr','image','media','other','all']);
// "||ads.example^$popup,third-party" -> "||ads.example^$document,third-party" (and @@ exceptions alike), so the
// filter engine can match it against a page request. Rules without $popup are not popup rules.
function popupRules(text){
 const out=[];
 for(const raw of String(text||'').split(/\r?\n/)){
  const line=raw.trim();if(!line||line.startsWith('!')||line.includes('##')||line.includes('#@#')||line.includes('#?#'))continue;
  const at=line.lastIndexOf('$');if(at<=0)continue;
  const options=line.slice(at+1).split(',');if(!options.includes('popup'))continue;
  out.push(line.slice(0,at)+'$'+['document',...options.filter(o=>!POPUP_DROP.has(o))].join(','));
 }
 return out;
}
const OPTIONS={loadCosmeticFilters:true,loadNetworkFilters:true,loadExtendedSelectors:false,enableHtmlFiltering:false,loadCSPFilters:false};
const MAX=12*1024*1024,TOTAL_MAX=40*1024*1024;
const looksLikeList=text=>/^(?:\[Adblock[^\]]*\]|!)/.test(text.replace(/^﻿/,''));

function parseBadware(text){
 const out=new Set();
 for(const raw of String(text||'').split(/\r?\n/)){
  const m=raw.trim().match(/^\|\|([a-z0-9.-]+\.[a-z0-9-]{2,})\^(?:\$([a-z0-9,~_=-]*))?$/i);if(!m)continue;
  const opts=(m[2]||'').split(',').filter(Boolean);
  if(opts.some(o=>o.startsWith('~')||o.startsWith('domain=')))continue;
  if(opts.length&&!opts.some(o=>/^(doc|document|all)$/.test(o)))continue;
  out.add(m[1].toLowerCase());
 }
 return out;
}
// Use the same preparation, cache checks and rule validation in both paths.
// A worker sends only the validated binary and the small lookup tables. No
// list publication, cache writes or preference changes happen in the worker.
async function prepareFilters({texts,resources,variant,file},transfer=false){
 const compiledBadware=parseBadware(texts.get('ubo-badware.txt'));
 const trusted=trustedScriptlets(resources?.text||'');
 const chosen=LISTS.filter(([,, group])=>group==='ads'||variant).map(([name])=>texts.has(name)?sanitizeList(name,texts.get(name),trusted):'').filter(Boolean);
 const text=chosen.concat(KINAN_RULES).join('\n');if(text.length>TOTAL_MAX)throw Error('filters-too-large');
 const key=crypto.createHash('sha256').update(ENGINE_VERSION).update(JSON.stringify(OPTIONS)).update(resources?.checksum||'').update(text).digest();
 let next=null,bytes=null;
 if(file)try{
  const data=await fs.promises.readFile(file);
  if(data.length>32&&data.subarray(0,32).equals(key)){
   bytes=new Uint8Array(data.subarray(32));next=FiltersEngine.deserialize(bytes);
  }
 }catch{next=null;bytes=null}
 const cached=!!next;
 if(!cached){
  next=FiltersEngine.parse(text,OPTIONS);if(resources)next.updateResources(resources.text,resources.checksum);
  // Verify the serialized form actually consumed by the main process.
  if(transfer){bytes=next.serialize();next=FiltersEngine.deserialize(bytes)}
 }
 const f=next.getFilters(),size=f.networkFilters.length+f.cosmeticFilters.length;
 if(size<1000)throw Error('filters-incomplete');
 const popupSource=LISTS.filter(([,, group])=>group==='ads').map(([name])=>texts.get(name)).filter(Boolean).flatMap(popupRules);
 return {cached,key,compiledBadware,popupSource,size,...(transfer?{bytes}:{next})};
}
function createFilterEngine({directory,fetchImpl=global.fetch,bundled=path.join(__dirname,'..','..','assets','adblock')}={}){
 let engine=FiltersEngine.empty(OPTIONS),count=0,updatedAt=0,refreshing,refreshController=null,incompleteRefresh=false,cookies=false,resources=null;
 const scriptCache=new Map();
 // List texts (~6 MB, ~13 MB as strings) are only held while a compile needs them, then dropped. A warm start never
 // reads them: the engine comes from the cache, found by the list files' size and mtime (fastKey), with the popup
 // rules and badware hosts saved beside it. That avoided the +100–130 MB spike of every start (RAM audit 0.9.165).
 const texts=new Map();let listNames=[],popupSource=[];
 // Compiling ~8 MB of lists takes a moment, so the compiled engine is cached
 // on disk keyed by the exact inputs and reused on the next start.
 // With and without the cookie-banner lists are two engines, each in its own file: starting with
 // either setting, or switching it, finds its cache instead of compiling again (about a second).
 const cacheFile=variant=>directory?path.join(directory,variant?'engine-cache-cookies.bin':'engine-cache.bin'):'';
 // Whole sites the uBlock Badware list blocks as documents (||host^$doc / ||host^): checked for the page itself,
 // before it opens, so the warning page can stand in for it (security-pages.js). A path rule stays a network rule.
 let badwareHosts=new Set();
 // Built on first use from the same list texts, and again after a list update (a few thousand rules, ~50 ms).
 let popupEngine=null,popupKey=null;
 function popupMatcher(){
  if(popupEngine&&popupKey===popupSource)return popupEngine;
  const rules=[...popupSource,...popupRules(KINAN_POPUP_RULES.join('\n'))];
  popupEngine=FiltersEngine.parse(rules.join('\n'),{loadCosmeticFilters:false,loadNetworkFilters:true,loadExtendedSelectors:false,enableHtmlFiltering:false,loadCSPFilters:false});
  popupKey=popupSource;return popupEngine;
 }
 // Whether a window (or a script-made tab redirect) to url, opened by the page at sourceUrl, is a known popup ad.
 function popup(url,sourceUrl=''){
  try{
   if(!/^https?:/.test(String(url)))return false;
   const r=popupMatcher().match(Request.fromRawDetails({url,type:'main_frame',sourceUrl:/^https?:/.test(String(sourceUrl))?sourceUrl:''}));
   return !!r.match&&!r.exception;
  }catch{return false}
 }
 function badware(url){
  let host='';try{const u=new URL(url);if(!/^https?:$/.test(u.protocol))return '';host=u.hostname.toLowerCase()}catch{return ''}
  for(let h=host;h.includes('.');h=h.slice(h.indexOf('.')+1))if(badwareHosts.has(h))return h;
  return '';
 }
 // A failed worker falls back to the same checks on the main thread.
 function prepareInWorker(workerData){
  return new Promise((resolve,reject)=>{
   const worker=new Worker(path.join(__dirname,'adblock-compile-worker.js'),{workerData});
   let done=false;const finish=(fn,v)=>{if(done)return;done=true;try{worker.terminate()}catch{}fn(v)};
   worker.once('message',m=>m?.ok&&m.bytes?finish(resolve,m):finish(reject,Error(m?.error||'worker-failed')));
   worker.once('error',e=>finish(reject,e));
   worker.once('exit',code=>finish(reject,Error('worker-exit-'+code)));
  });
 }
 // Download refresh inputs outside the queue. Shared list text, the live engine and its
 // cache sidecar are only read or changed by one queued operation at a time.
 let publication=Promise.resolve(),started=false,activeCookies=null;
 function publish(task){
  const next=publication.then(task);
  publication=next.catch(()=>{});
  return next;
 }
 // fastKey(): what a warm start can check without reading a list: which file each list comes from, its size and
 // mtime, the resources file, the settings and this code's rules. Any change there means a real compile.
 async function fastKey(variant){
  const h=crypto.createHash('sha256').update('kinan-fast-1\n'+ENGINE_VERSION+'\n'+JSON.stringify(OPTIONS)+'\n'+variant+'\n'+KINAN_RULES+'\n'+KINAN_POPUP_RULES.join('\n')+'\n'+sanitizeList+popupRules);
  const stamp=async file=>{try{const st=await fs.promises.stat(file);return st.isFile()?st.size+':'+st.mtimeMs:''}catch{return ''}};
  h.update('R'+await stamp(path.join(bundled,RESOURCES)));
  for(const [name] of LISTS){let tag='-';
   for(const [which,dir] of [['d',directory],['b',bundled]]){if(!dir)continue;const st=await stamp(path.join(dir,name));
    if(st&&Number(st.split(':')[0])<=MAX){tag=which+st;break}}
   h.update('\n'+name+'='+tag)}
  return h.digest('hex');
 }
 const sideFile=variant=>cacheFile(variant)?cacheFile(variant)+'.json':'';
 let lastKey=null;
 async function writeSide(variant){
  const file=sideFile(variant);if(!file||!lastKey)return;
  try{await fs.promises.mkdir(directory,{recursive:true});
   const data=JSON.stringify({v:1,fast:await fastKey(variant),key:lastKey.toString('hex'),lists:listNames,popup:popupSource,badware:[...badwareHosts]});
   await fs.promises.writeFile(file+'.tmp',data);await fs.promises.rename(file+'.tmp',file)}catch{}
 }
 // The warm path: engine, popup rules and badware hosts from disk; true when it worked.
 async function loadFast(variant){
  try{
   const file=sideFile(variant);if(!file)return false;
   const side=JSON.parse(await fs.promises.readFile(file,'utf8'));
   if(side?.v!==1||side.fast!==await fastKey(variant)||!Array.isArray(side.lists)||!side.lists.length)return false;
   const data=await fs.promises.readFile(cacheFile(variant));
   if(data.length<=32||data.subarray(0,32).toString('hex')!==side.key)return false;
   const next=FiltersEngine.deserialize(new Uint8Array(data.subarray(32)));
   const f=next.getFilters(),size=f.networkFilters.length+f.cosmeticFilters.length;if(size<1000)return false;
   engine=next;count=size;activeCookies=variant;scriptCache.clear();lastKey=Buffer.from(data.subarray(0,32)); // Keep the key without retaining the entire cache file.
   listNames=side.lists.map(String);popupSource=(side.popup||[]).map(String);popupEngine=null;
   badwareHosts=new Set((side.badware||[]).map(String));lastCompile='cache';
   await readCachedFreshness();
   return true;
  }catch{return false}
 }
 // Texts back in memory for a compile (cookie switch, refresh) after a warm start or after they were dropped.
 async function ensureTexts(){if(texts.size)return;for(const [name] of LISTS){const text=await readList(name);if(text)texts.set(name,text)}}
 async function compile({variant,sync=false,side=true,signal}={}){
  scriptCache.clear();
  const file=cacheFile(variant),input={texts,resources,variant,file};
  let result,next;
  if(!sync)try{
   result=await prepareInWorker(input);
   next=FiltersEngine.deserialize(result.bytes);
  }catch{next=null}
  if(!next){result=await prepareFilters(input);next=result.next}
  const {cached,size,compiledBadware}=result,key=Buffer.from(result.key);
  signal?.throwIfAborted();
  lastCompile=cached?'cache':result.bytes?'worker':'main';activeCookies=variant;
  if(compiledBadware.size)badwareHosts=compiledBadware;
  engine=next;count=size;scriptCache.clear();lastKey=key;listNames=[...texts.keys()];
  popupSource=result.popupSource;popupEngine=null;
  if(!cached&&file)try{
   const bytes=result.bytes||next.serialize();
   await fs.promises.mkdir(directory,{recursive:true});
   await fs.promises.writeFile(file+'.tmp',Buffer.concat([key,bytes]));await fs.promises.rename(file+'.tmp',file);
  }catch{}
  if(side)await writeSide(variant);
  return size;
 }
 let lastCompile='';
 async function readList(name){
  for(const dir of [directory,bundled]){
   if(!dir)continue;
   try{
    const file=path.join(dir,name),stat=await fs.promises.stat(file);if(stat.size>MAX)continue;
    const text=await fs.promises.readFile(file,'utf8');if(!looksLikeList(text))continue;
    return text;
   }catch{}
  }
  return '';
 }
 function initialize(options={}){
  if(typeof options.cookies==='boolean')cookies=options.cookies;
  started=true;
  return publish(()=>initializeVariant({...options,variant:cookies}));
 }
 async function initializeVariant(options){
  const {variant}=options;
  try{const text=await fs.promises.readFile(path.join(bundled,RESOURCES),'utf8');resources={text,checksum:crypto.createHash('sha256').update(text).digest('hex')}}
  catch{resources=null}
  if(await loadFast(variant))return count;
  await readCachedFreshness();
  for(const [name] of LISTS){const text=await readList(name);if(text)texts.set(name,text)}
  if(texts.size)try{await compile(options)}finally{texts.clear()}
  return count;
 }
 async function resolveSource(source,signal){
  if(!source.startsWith(GHOSTERY))return source;
  const name=source.slice(GHOSTERY.length),base='https://cdn.ghostery.com/adblocker/resources/'+name+'/';
  const r=await fetchImpl(base+'metadata.json',{signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),redirect:'error'});
  if(!r.ok)throw Error('filters-metadata');
  const text=await r.text();if(text.length>256*1024)throw Error('filters-metadata');
  const revision=JSON.parse(text)?.revisions?.at?.(-1);
  if(typeof revision!=='string'||!/^[A-Za-z0-9._-]{1,128}$/.test(revision))throw Error('filters-metadata');
  return base+revision+'/list.txt';
 }
 async function download(source,minLines,signal){
  const url=await resolveSource(source,signal);
  const r=await fetchImpl(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(18000)]),redirect:'error'});
  if(!r.ok||Number(r.headers.get('content-length'))>MAX)throw Error('filters-download');
  let bytes=0;const chunks=[];
  for await(const b of r.body){signal.throwIfAborted();bytes+=b.length;if(bytes>MAX)throw Error('filters-too-large');chunks.push(Buffer.from(b))}
  const text=Buffer.concat(chunks).toString('utf8');
  if(!looksLikeList(text)||text.split('\n').length<minLines)throw Error('filters-invalid');
  return text;
 }
 const refreshMarker=()=>path.join(directory,'filter-refresh-incomplete');
 async function readCachedFreshness(){
  updatedAt=0;
  if(!directory)return;
  try{
   if(fs.existsSync(refreshMarker()))return;
   const dates=await Promise.all(LISTS.map(async([name])=>{
    const stat=await fs.promises.stat(path.join(directory,name));
    if(!stat.isFile()||!stat.size||stat.size>MAX||stat.mtimeMs>Date.now())throw Error('filters-incomplete');
    return stat.mtimeMs;
   }));
   updatedAt=Math.min(...dates);
  }catch{}
 }
 // Lists update independently: one unreachable list keeps its last copy,
 // but the result remains stale and a later scheduled check will still retry it.
 async function refresh(force=false){
  if(refreshing)return refreshing;
  if(!force&&!incompleteRefresh&&count&&Date.now()-updatedAt<3*86400000)return {ok:true,rules:count,cached:true};
  const refresh=new AbortController(),{signal}=refresh;refreshController=refresh;
  refreshing=(async()=>{
   const fresh=new Map();let failed=0;
   const markIncomplete=async()=>{
    incompleteRefresh=true;
    if(directory){await fs.promises.mkdir(directory,{recursive:true});await fs.promises.writeFile(refreshMarker(),'incomplete\n')}
   };
   await Promise.all(LISTS.map(async([name,url,,minLines])=>{try{fresh.set(name,await download(url,minLines,signal))}catch{failed++}}));
   return publish(async()=>{
    if(signal.aborted)return {ok:false,rules:count,error:'disabled'};
    const variant=cookies;
    if(!fresh.size){await markIncomplete().catch(()=>{});return {ok:false,rules:count,error:'filter-update-failed'};}
    await markIncomplete().catch(()=>{});
    await ensureTexts();
    if(signal.aborted){texts.clear();return {ok:false,rules:count,error:'disabled'};}
    for(const [name,text] of fresh)texts.set(name,text);
    try{await compile({variant,side:false,signal})}catch{return {ok:false,rules:count,error:signal.aborted?'disabled':'filter-update-failed'}}
    finally{texts.clear()}
    if(signal.aborted)return {ok:false,rules:count,error:'disabled'};
    try{
     if(directory){
      await markIncomplete();
      for(const [name,text] of fresh){
       signal.throwIfAborted();
       const file=path.join(directory,name);await fs.promises.writeFile(file+'.tmp',text);await fs.promises.rename(file+'.tmp',file);
      }
      await writeSide(variant);
      signal.throwIfAborted();
      if(!failed)await fs.promises.rm(refreshMarker(),{force:true});
     }
    }catch{return {ok:false,rules:count,updated:fresh.size,failed,error:signal.aborted?'disabled':'filter-cache-failed'}}
    if(!failed){updatedAt=Date.now();incompleteRefresh=false;}
    return {ok:true,rules:count,updated:fresh.size,failed,partial:failed>0};
   });
  })().finally(()=>{refreshing=null;refreshController=null});
  return refreshing;
 }
 function match(details){
  try{
   const types={mainFrame:'main_frame',subFrame:'sub_frame',xhr:'xmlhttprequest',webSocket:'websocket',cspReport:'csp_report'};
   const type=types[details.resourceType]||details.resourceType||'other';
   if(type==='main_frame')return {match:false};
   return engine.match(Request.fromRawDetails({url:details.url,type,sourceUrl:details.initiator||details.referrer||details.frame?.url||''}));
  }catch{return {match:false}}
 }
 function query(url,{tokens={},injection=false,base=true,dom=true}={}){
  if(!/^https?:/.test(url))return {styles:'',scripts:[]};
  const r=Request.fromRawDetails({url,type:'main_frame'});
  const result=engine.getCosmeticsFilters({url,hostname:r.hostname,domain:r.domain,classes:tokens.classes||[],ids:tokens.ids||[],
   getBaseRules:base,getInjectionRules:injection,getExtendedRules:false,getRulesFromDOM:dom,getRulesFromHostname:true});
  return {styles:result.styles||'',scripts:Array.isArray(result.scripts)?result.scripts:[]};
 }
 function cosmetics(url,tokens={}){try{return query(url,{tokens}).styles}catch{return ''}}
 // Scriptlets for a page, to run in the page's main world before its own scripts.
 // Scriptlets depend only on the host, and every page asks for them synchronously before it starts, so they are
 // kept per host (the last 64) instead of being worked out again on each navigation.
 function scripts(url){
  try{
   if(!resources)return [];
   const host=new URL(url).hostname;
   if(scriptCache.has(host)){const hit=scriptCache.get(host);scriptCache.delete(host);scriptCache.set(host,hit);return hit}
   const found=query(url,{injection:true,base:false,dom:false}).scripts;
   scriptCache.set(host,found);if(scriptCache.size>64)scriptCache.delete(scriptCache.keys().next().value);
   return found;
  }catch{return []}
 }
 function setCookieBlocking(value){value=!!value;if(value===cookies)return cookies;cookies=value;
  if(started||count)pending=publish(async()=>{
   const variant=cookies;
   if(activeCookies===variant||await loadFast(variant))return;
   await ensureTexts();if(texts.size)try{await compile({variant})}finally{texts.clear()}
  }).catch(()=>{});
  return cookies}
 let pending=Promise.resolve();
 return {initialize,refresh,cancelRefresh:()=>refreshController?.abort(),whenCompiled:()=>pending,match,badware,popup,cosmetics,scripts,setCookieBlocking,
  status:()=>({rules:count,updatedAt,compiledBy:lastCompile,scriptlets:!!resources,cookies,lists:[...listNames],textsHeld:texts.size>0})};
}
module.exports={prepareFilters,sanitizeList,trustedScriptlets,createFilterEngine,LISTS,KINAN_RULES,KINAN_POPUP_RULES,popupRules};
