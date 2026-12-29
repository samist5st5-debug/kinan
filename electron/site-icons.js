'use strict';
/* Bounded HTTPS favicon discovery, local PNG cache and no request credentials.
 * Only website resources and its declared icons are requested; no hostname providers. */
const {isIP}=require('node:net');
const {imageDimensions,svgDimensions,pictureFits}=require('./capture/image-dimensions.js');
const MAX_BYTES=350_000,MAX_DATA=450_000,WINDOW_ICONS=200;
// Quick Peek adoption and ordinary tabs use the same window-local LRU.
function rememberWindowIcon(map,source,data){
 map.delete(source);map.set(source,data);
 while(map.size>WINDOW_ICONS)map.delete(map.keys().next().value);
}
function normalizeSite(input){
 try{
  const u=new URL(String(input||'')),host=u.hostname.toLowerCase().replace(/\.$/,'');
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password||(u.port&&u.port!=='443')||!host||isIP(host)||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||!host.includes('.')||!/^[a-z0-9.-]+$/.test(host))return null;
  return{host,origin:'https://'+host};
 }catch{return null}
}
// fromPage: an icon a tab's page declared, read through that tab's own session, may be any http(s) address the page
// itself could load (a local or http-only site); the shared cache keeps only public HTTPS sites.
function iconURL(raw,base,fromPage=false){
 try{const u=new URL(raw,base);if(fromPage?!['https:','http:'].includes(u.protocol)||u.username||u.password:u.protocol!=='https:'||!normalizeSite(u.href))return '';u.hash='';return u.href}catch{return ''}
}
async function readResponse(url,fetcher,html=false,fromPage=false,choiceSignal=null){
 let next=iconURL(url,undefined,fromPage);if(!next)throw Error('Unsafe icon URL');
 const timeout=AbortSignal.timeout(5000),signal=choiceSignal?AbortSignal.any([timeout,choiceSignal]):timeout;
 for(let redirects=0;redirects<=3;redirects++){
  const resp=await fetcher(next,{method:'GET',redirect:'manual',signal,credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:html?'text/html':'image/png,image/x-icon,image/vnd.microsoft.icon,image/jpeg,image/webp,image/*;q=0.8'}});
  if([301,302,303,307,308].includes(resp.status)){
   const location=iconURL(resp.headers.get('location'),next,fromPage);await resp.body?.cancel();
   if(!location)throw Error('Unsafe icon redirect');next=location;continue;
  }
  if(!resp.ok){await resp.body?.cancel();throw Error('Icon HTTP '+resp.status)}
  const type=(resp.headers.get('content-type')||'').toLowerCase();
  if(type&&(html?!type.includes('text/html'):!type.startsWith('image/')&&!type.includes('octet-stream'))){await resp.body?.cancel();throw Error('Unexpected icon content')}
  if(Number(resp.headers.get('content-length')||0)>MAX_BYTES){await resp.body?.cancel();throw Error('Oversized icon')}
  const reader=resp.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();throw Error('Oversized response')}chunks.push(Buffer.from(value))}}finally{reader.releaseLock()}
  if(!size)throw Error('Empty icon');return{bytes:Buffer.concat(chunks),url:next};
 }
 throw Error('Too many icon redirects');
}
function discoverIcons(html,base){
 const result=[];
 for(const tag of html.match(/<link\b[^>]*>/gi)||[]){
  const attrs={};for(const m of tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs[m[1].toLowerCase()]=m[2]??m[3]??m[4];
  if(!/(?:^|\s)(?:icon|apple-touch-icon|apple-touch-icon-precomposed)(?:\s|$)/i.test(attrs.rel||''))continue;
  const url=iconURL((attrs.href||'').replace(/&amp;/g,'&'),base);if(url&&!result.includes(url))result.push(url);
  if(result.length===6)break;
 }
 return result;
}
function iconMime(bytes){
 if(bytes.length>=6&&bytes.readUInt16LE(0)===0&&bytes.readUInt16LE(2)===1)return 'image/x-icon';
 if(/^GIF8[79]a/.test(bytes.toString('ascii',0,6)))return 'image/gif';
 if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'image/webp';
 if(/<svg(?:\s|>)/i.test(bytes.toString('utf8',0,Math.min(bytes.length,2000))))return 'image/svg+xml';
 return '';
}
function createWebsiteIconService(nativeImage,existing={},save=()=>{},fetcher=globalThis.fetch,decodeImage=null){
 const cache=existing&&typeof existing==='object'&&!Array.isArray(existing)?existing:{},pending=new Map();
 async function download(url,sourceFetcher=fetcher,fromPage=false,choiceSignal=null){
  const {bytes}=await readResponse(url,sourceFetcher,false,fromPage,choiceSignal);
  choiceSignal?.throwIfAborted();
  const size=imageDimensions(bytes)||svgDimensions(bytes);
  if(size&&!pictureFits(size))throw Error('Oversized icon');
  const image=nativeImage.createFromBuffer(bytes);
  const mime=iconMime(bytes);
  const png=image.isEmpty()&&decodeImage&&mime?await decodeImage(bytes,mime):!image.isEmpty()?image.resize({width:48,height:48,quality:'best'}).toDataURL():'';
  if(!png.startsWith('data:image/png;base64,')||png.length>MAX_DATA)throw Error('Invalid PNG');return png;
 }
 function put(host,icon){cache[host]=icon;const keys=Object.keys(cache);while(keys.length>130){const evicted=keys.shift();delete cache[evicted];remembered.delete(evicted)}try{save()}catch{}return icon}
 // Only the first validated icon wins. Stop the other response bodies before they buffer or decode more pixels.
 async function first(urls){
  const choice=new AbortController();
  try{return await Promise.any(urls.map(url=>download(url,fetcher,false,choice.signal)))}catch{return ''}finally{choice.abort()}
 }
 // Every page load reports its favicon. A site whose icon is cached from the same
 // address is not fetched, decoded or saved again; one fetch per address at a time.
 const remembered=new Map(),fetching=new Map();
 function cached(host){return typeof cache[host]==='string'&&cache[host].startsWith('data:image/png;base64,')&&cache[host].length<MAX_DATA}
 async function remember(page,url,sourceFetcher=fetcher){
  const site=normalizeSite(page),resource=iconURL(url);if(!site||!resource)return '';
  if(cached(site.host)&&remembered.get(site.host)===resource)return cache[site.host];
  const key=site.host+'\n'+resource;
  if(fetching.has(key))return fetching.get(key);
  const task=(async()=>{
   try{const icon=await download(resource,sourceFetcher);remembered.set(site.host,resource);return cache[site.host]===icon?icon:put(site.host,icon)}
   catch{return ''}
  })().finally(()=>fetching.delete(key));
  fetching.set(key,task);return task;
 }
 async function getIcon(url){
  const site=normalizeSite(url);if(!site)return '';
  if(cached(site.host))return cache[site.host];
  if(pending.has(site.host))return pending.get(site.host);
  const task=(async()=>{
   let icon=await first([site.origin+'/favicon.ico',site.origin+'/apple-touch-icon.png',site.origin+'/favicon.png']);
   if(!icon)try{const page=await readResponse(site.origin+'/',fetcher,true);icon=await first(discoverIcons(page.bytes.toString('utf8'),page.url))}catch{}
   return icon?put(site.host,icon):'';
  })().catch(()=>'').finally(()=>pending.delete(site.host));pending.set(site.host,task);return task;
 }
 // download(): the icon as a validated, size-capped PNG data: URL, saved nowhere (a tab's icon read through its own session).
 return{getIcon,remember,cache,download};
}
module.exports={createWebsiteIconService,normalizeSite,discoverIcons,iconURL,rememberWindowIcon};
