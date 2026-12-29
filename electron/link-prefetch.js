'use strict';
// Link prefetch on hover (feature 100): when the pointer rests on a link, the
// document is fetched through the tab's own session (session-fetch.js), so the
// request carries the same cookies, cache, ad-block filtering and VPN proxy
// routing as the click that may follow. Nothing is rendered and no script
// runs; the answer only warms the HTTP cache, and only when the server allows
// caching. Leaving the link, navigating, closing the tab or turning the
// setting off cancels the request.
//
// What is never prefetched (documented heuristics, checked in this order):
//   - anything that is not http/https, or carries credentials in the address;
//   - plain http, unless the page itself is http on the same origin (the
//     HTTPS-first rule would ask before opening it, so it is not warmed);
//   - the page already open, including a fragment-only link;
//   - a link with a download attribute, a non-HTML type, or a file extension
//     that means a download (archive, installer, document, media);
//   - an action address: a path segment or query key that names logging out,
//     deleting, approving, confirming, paying or a similar verb, an /api/
//     path, or a generic action/do/cmd/op query key. A GET there could change
//     state on the server, so hovering must never fire it.
// The caller additionally refuses private windows, a turned-off setting,
// ad-blocked hosts and harmful sites before calling hover().
const DOWNLOAD_EXTENSIONS=new Set(('zip rar 7z tar gz tgz bz2 xz zst iso img dmg pkg deb rpm msi exe apk bin '+
 'pdf doc docx xls xlsx ppt pptx odt ods odp epub mobi csv mp3 mp4 mkv avi mov wav flac ogg webm').split(' '));
const ACTION_WORDS=new Set(('logout log-out signout sign-out delete remove destroy approve confirm checkout '+
 'payment pay purchase order unsubscribe deactivate revoke cancel-account close-account reset-password '+
 'verify-email activate subscribe follow unfollow like vote report block mute').split(' '));
const ACTION_QUERY_KEYS=new Set(['action','do','cmd','op','logout','delete','confirm']);

function prefetchEligibility(rawUrl,{currentUrl='',download=false,type=''}={}){
 let url,current=null;
 try{url=new URL(String(rawUrl||''))}catch{return{ok:false,reason:'invalid'}}
 try{current=new URL(String(currentUrl||''))}catch{}
 if(!['http:','https:'].includes(url.protocol))return{ok:false,reason:'scheme'};
 if(url.username||url.password)return{ok:false,reason:'credentials'};
 if(!url.hostname)return{ok:false,reason:'invalid'};
 if(url.protocol==='http:'&&!(current&&current.protocol==='http:'&&current.origin===url.origin))
  return{ok:false,reason:'insecure'};
 if(current&&current.origin===url.origin&&current.pathname===url.pathname&&current.search===url.search)
  return{ok:false,reason:'same-document'};
 if(download)return{ok:false,reason:'download'};
 const mime=String(type||'').split(';')[0].trim().toLowerCase();
 if(mime&&mime!=='text/html'&&mime!=='application/xhtml+xml')return{ok:false,reason:'download'};
 const last=url.pathname.split('/').filter(Boolean).pop()||'';
 const dot=last.lastIndexOf('.');
 if(dot>0&&DOWNLOAD_EXTENSIONS.has(last.slice(dot+1).toLowerCase()))return{ok:false,reason:'download'};
 const segments=url.pathname.toLowerCase().split('/').filter(Boolean)
  .map(segment=>{try{return decodeURIComponent(segment)}catch{return segment}});
 if(segments.includes('api'))return{ok:false,reason:'action'};
 for(const segment of segments){
  const stem=segment.replace(/\.[a-z0-9]+$/,'');
  if(ACTION_WORDS.has(stem))return{ok:false,reason:'action'};
  for(const word of ACTION_WORDS)if(stem.startsWith(word+'-')||stem.startsWith(word+'_'))return{ok:false,reason:'action'};
 }
 for(const key of url.searchParams.keys())if(ACTION_QUERY_KEYS.has(key.toLowerCase()))return{ok:false,reason:'action'};
 url.hash='';
 return{ok:true,url:url.href};
}

// fetchImpl(session,url,init) is sessionFetch. One prefetch per tab key and a
// small global cap; a hover that cannot start is dropped, never queued, so a
// stale link is not fetched after the pointer has moved on.
function createLinkPrefetch({fetchImpl,maxConcurrent=2,maxBytes=2*1024*1024,timeoutMs=10000,repeatMs=60000,now=Date.now}={}){
 const active=new Map(),recent=new Map();
 const cancel=(key,url)=>{
  const entry=active.get(key);
  if(!entry||(url&&entry.url!==url))return false;
  active.delete(key);
  try{entry.controller.abort()}catch{}
  return true;
 };
 async function run(key,entry){
  const timer=setTimeout(()=>{try{entry.controller.abort()}catch{}},timeoutMs);
  timer.unref?.();
  try{
   const response=await fetchImpl(entry.session,entry.url,{
    signal:entry.controller.signal,credentials:'include',redirect:'follow',cache:'default',
    headers:{Accept:'text/html,application/xhtml+xml','Sec-Purpose':'prefetch',Referer:entry.currentUrl||entry.url}
   });
   const mime=String(response?.headers?.get?.('content-type')||'').split(';')[0].trim().toLowerCase();
   if(mime&&mime!=='text/html'&&mime!=='application/xhtml+xml'){
    try{await response.body?.cancel()}catch{}
    return;
   }
   // Read the body so the cache entry completes, but never without a cap: a
   // document larger than the cap is cut off and simply not warmed.
   const reader=response?.body?.getReader?.();
   if(reader){
    let read=0;
    for(;;){
     const {done,value}=await reader.read();
     if(done)break;
     read+=value?.byteLength||0;
     if(read>maxBytes){try{await reader.cancel()}catch{}break}
    }
   }
   recent.set(key,{url:entry.url,at:now()});
  }catch{
   // A failed or cancelled prefetch is silent: the click behaves as before.
  }finally{
   clearTimeout(timer);
   if(active.get(key)===entry)active.delete(key);
  }
 }
 return{
  hover(key,session,rawUrl,options={}){
   if(key==null||!session||typeof fetchImpl!=='function')return{ok:false,reason:'unavailable'};
   const verdict=prefetchEligibility(rawUrl,options);
   if(!verdict.ok){cancel(key);return verdict}
   const running=active.get(key);
   if(running&&running.url===verdict.url)return{ok:true,url:verdict.url,already:true};
   const done=recent.get(key);
   if(done&&done.url===verdict.url&&now()-done.at<repeatMs)return{ok:true,url:verdict.url,recent:true};
   cancel(key);
   if(active.size>=maxConcurrent)return{ok:false,reason:'busy'};
   const entry={url:verdict.url,session,currentUrl:String(options.currentUrl||''),controller:new AbortController()};
   active.set(key,entry);
   void run(key,entry);
   return{ok:true,url:verdict.url};
  },
  leave:(key,rawUrl)=>{
   let url='';
   try{const parsed=new URL(String(rawUrl||''));parsed.hash='';url=parsed.href}catch{}
   return cancel(key,url||undefined);
  },
  cancelKey:key=>{recent.delete(key);return cancel(key)},
  cancelAll:()=>{for(const key of[...active.keys()])cancel(key);recent.clear()},
  activeCount:()=>active.size
 };
}
module.exports={prefetchEligibility,createLinkPrefetch,DOWNLOAD_EXTENSIONS,ACTION_WORDS};
