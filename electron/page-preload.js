'use strict';

// Small, isolated helper injected into web tabs. It never receives the vault
// itself; secrets are released only after selecting a saved suggestion.
const {ipcRenderer,webFrame,contextBridge}=require('electron');
// «Save this video» reads the frame's resource timing (context-menus.js playingStream); the default 250 entries fill up
// within minutes of playback and the newest segments would be missing. Every frame, before the page runs.
try{performance.setResourceTimingBufferSize(3000)}catch{}
// Clicks are recorded in EVERY frame (the views run this helper in subframes too, still sandboxed and isolated):
// a link with target=_blank, window.open from a button, or a middle/Ctrl-click inside a cross-origin iframe (a video
// player, an embedded widget) is a real request from the person, just as on the page itself. Only this block runs
// in subframes; everything else below is for the page (the top frame) alone.
// What was clicked: a real control, an element that looks clickable (its own onclick, a pointer cursor, a tabindex:
// cards that open from a div), or plain page space. popup-policy.js decides with this and the frame's site.
const CONTROL_SELECTOR='a[href],button,[role="button"],[role="link"],[role="menuitem"],[role="tab"],[role="option"],input[type="button"],input[type="submit"],input[type="image"],summary,label,select';
function clickKind(elements){
 const control=elements.map(node=>node.closest(CONTROL_SELECTOR)).find(Boolean);
 if(control)return control.disabled?'':'control';
 for(const node of elements.slice(0,8)){
  if(node===document.documentElement||node===document.body)break;
  if(node.hasAttribute('onclick')||(node.hasAttribute('tabindex')&&node.tabIndex>=0))return 'clickable';
  try{if(getComputedStyle(node).cursor==='pointer')return 'clickable'}catch{}
 }
 return 'plain';
}
function recordGesture(event){
 if(!event.isTrusted)return;
 if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return;
 if(event.type==='pointerdown'&&event.button!==0&&event.button!==1)return;
 // composedPath includes a control inside an open shadow root. event.target
 // alone sees only its host; record at pointerdown before a site's handler.
 const nodes=typeof event.composedPath==='function'?event.composedPath():[event.target];
 const elements=nodes.filter(node=>node instanceof Element);
 const link=elements.map(node=>node.closest('a[href]')).find(Boolean);
 // Every link click is told to the browser (a navigation to its own address is the person's choice and never
 // blocked); one that opens a window is the popup intent. target=name opens a window too.
 const named=link&&link.target&&!['_self','_top','_parent'].includes(link.target.toLowerCase());
 if(link)try{ipcRenderer.send('kinan:page-link-intent',{url:link.href,route:!/\bopener\b/i.test(link.rel||''),open:!!(named||event.ctrlKey||event.metaKey||event.shiftKey||event.button===1)})}catch{}
 let kind=clickKind(elements);
 const formInput=event.type==='keydown'&&event.key==='Enter'&&elements.find(node=>node.matches('input')&&node.form&&!node.disabled);
 if(formInput)kind='control';
 if(!kind||(event.type==='keydown'&&kind==='plain'))return;
 // Synchronous so it is recorded before a site's own pointer/click handler can call window.open.
 let answer=null;try{answer=ipcRenderer.sendSync('kinan:page-control-click',{kind,top:window===window.top})}catch{}
 // "Strip tracking" (on by default): a link's ping= (hyperlink auditing) is never sent.
 if(link&&answer&&typeof answer==='object'&&answer.noPing===true&&link.hasAttribute('ping'))link.removeAttribute('ping');
}
window.addEventListener('pointerdown',recordGesture,true);
window.addEventListener('keydown',recordGesture,true);
// Page behavior (page-behavior.js): this page's autoplay/copy choices, asked synchronously at document
// start like the ad-block scriptlets, so the guards below are registered before the page's own scripts.
// Every frame asks; main answers for the tab's site, and a private tab gets no saved per-site choice.
const pageBehavior=(()=>{try{return ipcRenderer.sendSync('kinan:page-behavior')||{}}catch{return{}}})();
// Media in every frame (V3): embedded players (YouTube/Vimeo/news iframes) get the same track map and right-click
// media lookup as the page itself; both only read the page. Coordinates are frame-local (pageCoordinates).
// «Save this video» (context-menus.js playingStream): which address each player's buffers were filled from. A media
// response the page reads whole (fetch arrayBuffer, XHR arraybuffer) is noted by address and size (the buffer itself
// only weakly), and a SourceBuffer append of that buffer (or one of the same size) tags the buffer with the address.
// __kinanMediaTracks(video) then gives the video and audio addresses of that one player, read-only.
const mediaTracks=`(()=>{
 try{
  if(window.__kinanMediaTracks||typeof MediaSource!=='function')return;
  const recent=[],note=(url,buf,size,mime='')=>{const len=buf?buf.byteLength:size;if(typeof url==='string'&&/^https?:/.test(url)&&len>4096){recent.push({url,len,mime:String(mime||'').split(';')[0].trim().toLowerCase(),ref:buf?new WeakRef(buf):null});if(recent.length>60)recent.shift()}};
  // A media response read as a stream (Instagram) is never one buffer of ours: its address and declared size are
  // noted when it arrives, and the player's append of that many bytes names it only when that size is unambiguous.
  const fetchPage=window.fetch;
  // Each chunk the page reads from such a body is linked to the response by identity (bodies -> readers -> chunks),
  // so a SourceBuffer append of that chunk names its address exactly, however the response was split (bug 13).
  const bodies=new WeakMap(),readers=new WeakMap(),chunks=new WeakMap();
  // Players that remux what they read (TikTok: a whole MP4 rebuilt as fMP4 in the page) append bytes no response had:
  // such an append is credited to the media response read in the same task (lastRead lives until the task ends).
  let lastRead=null,clearing=false;const readNow=info=>{lastRead=info;if(!clearing){clearing=true;setTimeout(()=>{lastRead=null;clearing=false},0)}};
  const mediaType=type=>/^(?:video|audio)[/]|^application[/]octet-stream/i.test(type);
  window.fetch=function(...a){return fetchPage.apply(this,a).then(r=>{try{const type=r.headers.get('content-type')||'',size=Number(r.headers.get('content-length'));if(mediaType(type)&&typeof r.url==='string'&&/^https?:/.test(r.url)){if(size>0)note(r.url,null,size,type);if(r.body)bodies.set(r.body,{url:r.url,mime:String(type).split(';')[0].trim().toLowerCase()})}}catch{}return r})};
  const getReader=ReadableStream.prototype.getReader;
  ReadableStream.prototype.getReader=function(...a){const reader=getReader.apply(this,a);try{const info=bodies.get(this);if(info)readers.set(reader,info)}catch{}return reader};
  if(typeof ReadableStreamDefaultReader==='function'){const readChunk=ReadableStreamDefaultReader.prototype.read;
   ReadableStreamDefaultReader.prototype.read=function(...a){const info=readers.get(this),out=readChunk.apply(this,a);if(!info)return out;
    return out.then(res=>{try{const v=res&&!res.done&&res.value;if(v&&typeof v==='object'&&v.byteLength){chunks.set(v.buffer||v,info);readNow(info)}}catch{}return res})}}
  const read=Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer=function(){const url=this.url,mime=this.headers?.get('content-type')||'';return read.call(this).then(b=>{try{note(url,b,0,mime)}catch{}return b})};
  // XHR: noted when the page reads the finished response (its own load handler runs before any listener of ours).
  const response=Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype,'response');
  if(response&&response.get)Object.defineProperty(XMLHttpRequest.prototype,'response',{...response,get(){const v=response.get.call(this);try{if(this.readyState===4&&v instanceof ArrayBuffer&&!recent.some(r=>r.ref?.deref()===v))note(this.responseURL,v,0,this.getResponseHeader('content-type'))}catch{}return v}});
  const sources=new Map(),tags=new WeakMap();
  const objectURL=URL.createObjectURL;
  URL.createObjectURL=function(o){const u=objectURL.call(this,o);try{if(o instanceof MediaSource){sources.set(u,new WeakRef(o));if(sources.size>50)sources.delete(sources.keys().next().value)}}catch{}return u};
  const add=MediaSource.prototype.addSourceBuffer;
  MediaSource.prototype.addSourceBuffer=function(mime){const sb=add.call(this,mime);try{tags.set(sb,{mime:String(mime).slice(0,100),url:''})}catch{}return sb};
  const append=SourceBuffer.prototype.appendBuffer;
  SourceBuffer.prototype.appendBuffer=function(d){
   try{const t=tags.get(this),buf=d&&(d.buffer||d),len=d&&d.byteLength;
    if(t&&buf&&len){
     const kind=mime=>/^audio\\//i.test(mime)?'audio':/^video\\//i.test(mime)?'video':'';
     // video/mp4 and octet-stream are containers for either track (Instagram serves its audio as video/mp4): only a
     // response explicitly of the other kind is refused for this buffer.
     const wanted=kind(t.mime),fits=r=>!wanted||!kind(r.mime)||kind(r.mime)===wanted||/[/](?:mp4|octet-stream|iso[.]segment)$/.test(r.mime);
     const linked=chunks.get(buf);
     if(linked&&fits(linked)){t.url=linked.url;t.run=[]}
     else{
      const matches=[...recent].reverse().filter(r=>r.len===len&&fits(r));
      const exact=matches.find(r=>r.ref?.deref()===buf),urls=[...new Set(matches.map(r=>r.url))];
      let hit=exact||(urls.length===1?matches[0]:null);
      // A copied chunk: the last consecutive appends of this buffer that add up to one noted response's size.
      t.run=[...(t.run||[]),len].slice(-24);
      if(!hit)for(let k=t.run.length,sum=0;k-->0;){sum+=t.run[k];if(k===t.run.length-1)continue;const m=recent.filter(r=>r.len===sum&&fits(r)),u=[...new Set(m.map(r=>r.url))];if(u.length===1){hit=m.at(-1);break}}
      if(hit){t.url=hit.url;t.run=[]}
      else if(lastRead&&fits(lastRead)){const v=t.votes||(t.votes=new Map());v.set(lastRead.url,(v.get(lastRead.url)||0)+1)}
     }
    }
   }catch{}
   return append.call(this,d);
  };
  Object.defineProperty(window,'__kinanMediaTracks',{value:el=>{
   try{const ms=el&&(el.srcObject instanceof MediaSource?el.srcObject:sources.get(el.currentSrc||el.src)?.deref());if(!ms)return [];
    // A remuxed track: the one response nearly all of its appends followed (never a split vote between two players).
    const voted=t=>{if(t.url||!t.votes)return t.url;const all=[...t.votes].sort((a,b)=>b[1]-a[1]),sum=all.reduce((s,x)=>s+x[1],0);return all[0][1]>=0.9*sum?all[0][0]:''};
    return [...ms.sourceBuffers].map(sb=>tags.get(sb)).filter(t=>t&&voted(t)).map(t=>({mime:t.mime,url:voted(t)}))}catch{return []}
  }});
 }catch{}
})();`;
try{webFrame.executeJavaScript(mediaTracks).catch(()=>{})}catch{}
// A page printing itself (a site's own Print button, a report page that calls window.print as it loads) — in every
// frame now: an iframe (a receipt, a label, a hidden script-written one) asks the same way and main prints the frame's
// own document in the preview. Chromium's own hand-off would open Windows' dialog beside KINAN's preview («this app
// does not support print preview»). The page's print goes to the same KINAN preview as Ctrl+P and the page menu
// (main.js → print-preview.js); a page KINAN has no tab for (a peek, a card) is told to keep the native dialog — the
// reply is answered by the top frame only, so it prints the whole page, never one frame twice.
// A window this preload never runs in (owner 2026-12-11, item 17: Windows' dialog still opened): a script-written
// about:blank or srcdoc iframe, or an about:blank popup its opener writes and prints (w.document.write(…); w.print()).
// The page reaches those through iframe.contentWindow, frames[n] and window.open's return value; each same-origin
// window it is handed gets the same print, which sends that window's own document (its HTML, no script) for the
// preview. A cross-origin window cannot be touched here; its own preload answers for it.
try{contextBridge.executeInMainWorld({args:[payload=>{try{ipcRenderer.send('kinan:page-print-request',payload&&typeof payload==='object'?(payload.html?.length>1000000?{tooLarge:true}:{html:typeof payload.html==='string'?payload.html:'',url:typeof payload.url==='string'?payload.url.slice(0,4097):'',base:typeof payload.base==='string'?payload.base.slice(0,4097):''}):undefined)}catch{}},nativePrint=>{try{ipcRenderer.on('kinan:print-native',()=>{try{nativePrint()}catch{}})}catch{}}],func:(request,onNative)=>{
 try{
  const native=window.print;if(typeof native!=='function'||window.__kinanPrint)return;
  Object.defineProperty(window,'print',{configurable:true,writable:true,enumerable:true,value:function print(){request()}});
  Object.defineProperty(window,'__kinanPrint',{value:true});
  onNative(window===window.top?()=>native.call(window):()=>{});
  const adopt=w=>{
   try{
    if(!w||w===window||w.__kinanPrint)return w;
    const doc=w.document;if(!doc)return w; // throws for a cross-origin window: left to its own preload
    Object.defineProperty(w,'print',{configurable:true,writable:true,enumerable:true,value:function print(){
     let html='',url='';try{html=w.document.documentElement.outerHTML;url=String(w.location.href)}catch{}
     request({html,url,base:String(location.href)})}});
    Object.defineProperty(w,'__kinanPrint',{value:true,configurable:true});
   }catch{}
   return w;
  };
  for(const C of [window.HTMLIFrameElement,window.HTMLFrameElement]){
   const d=C&&Object.getOwnPropertyDescriptor(C.prototype,'contentWindow');if(!d||!d.get)continue;
   const get=d.get;Object.defineProperty(C.prototype,'contentWindow',{...d,get(){return adopt(get.call(this))}});
  }
  const open=window.open;
  if(typeof open==='function')Object.defineProperty(window,'open',{configurable:true,writable:true,enumerable:true,value:function open_(...a){return adopt(open.apply(this,a))}});
  // Touching a navigating frame's initial blank window can leave its final same-origin
  // document without Electron's preload (including permission queries). Adopt the loaded
  // frame only, never its loading siblings. Keep frames[n].print for blank documents.
  const isFrame=f=>f instanceof HTMLIFrameElement||f instanceof HTMLFrameElement;
  const adoptBlank=f=>{
   const src=f.getAttribute('src')?.trim();
   if(!src||/^about:blank(?:[?#]|$)/i.test(src)||f.hasAttribute('srcdoc'))adopt(f.contentWindow);
  };
  try{new MutationObserver(records=>{
   if(!window.frames.length)return;
   for(const {addedNodes} of records)for(const node of addedNodes){
    if(isFrame(node))adoptBlank(node);
    else if(node.nodeType===1)for(const f of node.querySelectorAll('iframe,frame'))adoptBlank(f);
   }
  }).observe(document,{childList:true,subtree:true})}catch{}
  addEventListener('load',({target:f})=>{if(isFrame(f))adopt(f.contentWindow)},true);
 }catch{}
}})}catch{}
// window.close() in a tab's page asks KINAN (main.js kinan:page-close-request) instead of letting Electron destroy
// the page under its tab: Chrome's rule decides there (a tab with history stays, as hark.com's sign-in page expects).
// A page that is not a tab's (a peek, a card) is told to close natively. Top frame only: a frame cannot close a window.
try{if(window===window.top)contextBridge.executeInMainWorld({args:[()=>{try{ipcRenderer.send('kinan:page-close-request')}catch{}},nativeClose=>{try{ipcRenderer.on('kinan:close-native',()=>{try{nativeClose()}catch{}})}catch{}}],func:(request,onNative)=>{
 try{
  const native=window.close;if(typeof native!=='function'||window.__kinanClose)return;
  Object.defineProperty(window,'close',{configurable:true,writable:true,enumerable:true,value:function close(){request()}});
  Object.defineProperty(window,'__kinanClose',{value:true});
  onNative(()=>native.call(window));
 }catch{}
}})}catch{}
// Screen sharing in every frame: KINAN keeps the tracks a page got from getDisplayMedia, so its «stop sharing» bar can
// end them and tell the page, and learns when they have all ended. The page gets no IPC object.
try{contextBridge.executeInMainWorld({args:[()=>{try{ipcRenderer.send('kinan:page-share-ended')}catch{}},stop=>{ipcRenderer.on('kinan:share-stop',()=>{try{stop()}catch{}})}],func:(ended,onStop)=>{
 try{
  const proto=window.MediaDevices&&window.MediaDevices.prototype,native=proto&&proto.getDisplayMedia;if(typeof native!=='function')return;
  const live=new Set();
  const done=track=>{if(live.delete(track)&&!live.size)ended()};
  const keep=track=>{live.add(track);track.addEventListener('ended',()=>done(track));
   const stop=track.stop,clone=track.clone;
   track.stop=function(){stop.call(this);done(this)};
   track.clone=function(){const copy=clone.call(this);keep(copy);return copy}};
  proto.getDisplayMedia={getDisplayMedia(...args){return native.apply(this,args).then(stream=>{for(const track of stream.getTracks())keep(track);return stream})}}.getDisplayMedia;
  // stop() fires no «ended» event of its own; the site is told the way Chrome's own Stop button tells it.
  onStop(()=>{for(const track of [...live]){track.stop();track.dispatchEvent(new Event('ended'))}});
 }catch{}
}})}catch{}
// No taskbar badge from a website (Chrome badges only installed web apps): setAppBadge/clearAppBadge resolve and do nothing.
try{contextBridge.executeInMainWorld({func:()=>{try{const N=window.Navigator&&window.Navigator.prototype;if(!N||N.__kinanBadge)return;Object.defineProperty(N,'__kinanBadge',{value:true});for(const name of ['setAppBadge','clearAppBadge'])if(typeof N[name]==='function')Object.defineProperty(N,name,{configurable:true,writable:true,value:{[name](){return Promise.resolve()}}[name]})}catch{}}})}catch{}
// Permission queries in every frame (hark/permissions): Electron answers navigator.permissions.query from a yes/no
// check, so a site with no saved answer read "denied" although KINAN asks it on request. Only a "denied" answer is
// reconsidered, by KINAN's own decision for this frame's origin (kinan:page-permission-state, a tab's page only):
// prompt while nothing is saved, denied once blocked. Chromium's own refusals stay: an insecure page, a frame whose
// permission policy does not allow the feature, notifications in a cross-origin frame. The page gets a plain function
// through the isolated bridge (no IPC object), and the status object stays Chromium's own (instanceof, onchange).
try{contextBridge.executeInMainWorld({args:[name=>{try{const s=ipcRenderer.sendSync('kinan:page-permission-state',String(name));return s==='prompt'||s==='granted'?s:'denied'}catch{return 'denied'}}],func:ask=>{
 try{
  const P=window.Permissions,S=window.PermissionStatus;if(!P||!S||P.prototype.__kinanQuery)return;
  const nativeQuery=P.prototype.query,nativeState=Object.getOwnPropertyDescriptor(S.prototype,'state')?.get;if(typeof nativeQuery!=='function'||!nativeState)return;
  const FEATURE={geolocation:'geolocation',camera:'camera',microphone:'microphone','clipboard-read':'clipboard-read',notifications:''};
  const crossOrigin=()=>{try{return window.top!==window&&window.top.location.origin!==location.origin}catch{return true}};
  const askable=name=>{
   if(!Object.prototype.hasOwnProperty.call(FEATURE,name)||!window.isSecureContext)return false;
   if(name==='notifications')return !crossOrigin();
   const policy=document.permissionsPolicy||document.featurePolicy;
   try{return typeof policy?.allowsFeature==='function'?policy.allowsFeature(FEATURE[name]):window===window.top}catch{return false}
  };
  let cache=null;const decide=name=>{const now=Date.now();if(cache&&cache.name===name&&now-cache.at<500)return cache.value;const value=ask(name);cache={name,value,at:now};return value};
  const query=function query(descriptor){
   return nativeQuery.apply(this,arguments).then(status=>{
    const name=descriptor&&descriptor.name;
    if(nativeState.call(status)!=='denied'||!askable(name))return status;
    Object.defineProperty(status,'state',{configurable:true,enumerable:true,get(){const native=nativeState.call(this);return native!=='denied'?native:decide(name)==='prompt'?'prompt':native}});
    return status;
   });
  };
  Object.defineProperty(P.prototype,'query',{value:query,writable:true,configurable:true,enumerable:true});
  Object.defineProperty(P.prototype,'__kinanQuery',{value:true});
 }catch{}
}})}catch{}
// END permission queries
// Chrome plays YouTube with sound on arrival (its preloaded media engagement list); Electron has no such list, so under
// document-user-activation-required a video opened from the address bar, a link or another app stayed paused (YouTube
// asks before its player starts). The arriving YouTube page gets the activation Chrome's list stands for; others wait.
if(window===window.top&&pageBehavior.autoplay!=='block'&&/(?:^|\.)youtube\.com$/i.test(location.hostname))try{webFrame.executeJavaScript('0',true).catch(()=>{})}catch{}

// Picture in picture (bugs 14-16), in every frame. Chromium keeps one PiP window per browser and leaves its shape at
// the previous picture when the size changes inside one stream; sites (Instagram) pause or empty the floating video
// when it scrolls away. On entering PiP: the guard below is set from Settings (keep playing, default on), main is told
// (one PiP replaced another: a notice), a picture that no longer fits the window asks main to re-open PiP (<=1/s,
// main-world call with a user gesture), and a source the site cleared closes PiP instead of leaving a dead window.
// pipGuard runs in the page's own world: a pause() the page calls without a user gesture is ignored for the video in
// PiP (the PiP window's own pause button and the person's clicks still pause it).
const pipGuard=on=>`(()=>{try{let g=window.__kinanPipGuard;if(!g){const st={on:false},pause=HTMLMediaElement.prototype.pause;
 HTMLMediaElement.prototype.pause=function(){try{if(st.on&&document.pictureInPictureElement===this&&!(navigator.userActivation&&navigator.userActivation.isActive))return}catch{}return pause.apply(this,arguments)};
 g=v=>{st.on=!!v};Object.defineProperty(window,'__kinanPipGuard',{value:g})}g(${on?'true':'false'})}catch{}})()`;
window.addEventListener('enterpictureinpicture',event=>{
 const video=event.target;if(!(video instanceof HTMLVideoElement)||!event.isTrusted)return;
 let settings={};try{settings=ipcRenderer.sendSync('kinan:page-pip-settings')||{}}catch{}
 const keep=settings.keepPlaying!==false;try{webFrame.executeJavaScript(pipGuard(keep)).catch(()=>{})}catch{}
 ipcRenderer.send('kinan:page-pip',{on:true});
 const pip=event.pictureInPictureWindow;let asked=0;
 const fit=()=>{if(document.pictureInPictureElement!==video)return;const w=video.videoWidth,h=video.videoHeight,W=pip?.width,H=pip?.height;if(!w||!h||!W||!H)return;
  if(Math.abs(w/h-W/H)/(W/H)>0.05&&Date.now()-asked>1000){asked=Date.now();ipcRenderer.send('kinan:page-pip-reopen')}};
 const emptied=()=>{if(keep&&document.pictureInPictureElement===video)void document.exitPictureInPicture().catch(()=>{})};
 video.addEventListener('resize',fit);video.addEventListener('emptied',emptied);
 video.addEventListener('leavepictureinpicture',()=>{video.removeEventListener('resize',fit);video.removeEventListener('emptied',emptied);ipcRenderer.send('kinan:page-pip',{on:false})},{once:true});
},true);

// Restore native media actions when a site's handler prevents its context menu, and find the real media under
// a right-click: under overlays (elementsFromPoint), the largest srcset/<picture> candidate, lazy-load attributes,
// CSS background images, <canvas> and inline <svg>. Chromium's own menu only sees the element clicked.
const MEDIA_LAZY=['data-src','data-lazy-src','data-original','data-full','data-zoom-src','data-hi-res-src','data-large','data-url','data-lazy'];
const mediaAbs=v=>{try{return v?new URL(v,document.baseURI).href:''}catch{return ''}};
function largestSrcset(set){let best='',score=-1;for(const part of String(set||'').split(/,\s+(?=\S)/)){const [u,d='1x']=part.trim().split(/\s+/);const n=parseFloat(d)*(/x$/i.test(d)?10000:1)||0;if(u&&n>score){score=n;best=u}}return mediaAbs(best)}
function bestImageURL(img){
 const sets=[img.getAttribute('srcset'),img.getAttribute('data-srcset')];const picture=img.parentElement&&img.parentElement.tagName==='PICTURE'?img.parentElement:null;
 if(picture)for(const s of picture.querySelectorAll('source'))if(!s.type||/image\/(?:jpeg|png|webp|avif|gif)/i.test(s.type))sets.push(s.getAttribute('srcset'),s.getAttribute('data-srcset'));
 const all=sets.filter(Boolean).join(', '),best=all?largestSrcset(all):''; // largest candidate across img and <picture> sources
 const current=img.currentSrc||img.src||'';const placeholder=!current||/^data:/i.test(current)&&current.length<4096;
 if(!best||placeholder){for(const a of MEDIA_LAZY){const v=img.getAttribute(a);if(v&&!/^data:/i.test(v)){const u=mediaAbs(v.split(/\s+/)[0]);if(u)return u}}}
 return best||current;
}
function backgroundURL(el){try{const m=/url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(el).backgroundImage||'');return m?mediaAbs(m[1]):''}catch{return ''}}
function findMediaAt(x,y,nodes){
 const path=nodes.filter(n=>n instanceof Element&&n.matches('img,video,audio'));if(path[0])return path[0];
 // Text the user selected or a field they type in keeps Chromium's own menu.
 const target=nodes[0] instanceof Element?nodes[0]:null;if(String(window.getSelection()||'').trim()||target&&target.closest('input,textarea,select,[contenteditable=""],[contenteditable="true"]'))return null;
 let stack=[];try{stack=document.elementsFromPoint(x,y).slice(0,24)}catch{}
 for(const el of stack){if(el.matches('img,video,audio,canvas'))return el;if(el.tagName==='PICTURE'&&el.querySelector('img'))return el.querySelector('img');const svg=el.closest&&el.closest('svg');if(svg&&!svg.ownerSVGElement){const r=svg.getBoundingClientRect();if(r.width>=24&&r.height>=24)return svg}}
 for(const el of stack){if(el===document.documentElement||el===document.body)continue;const r=el.getBoundingClientRect();if(r.width>=48&&r.height>=48&&backgroundURL(el))return el}
 return null;
}
function describeMedia(hit){
 const tag=hit.tagName.toUpperCase();
 if(tag==='VIDEO'||tag==='AUDIO')return{mediaType:tag==='AUDIO'?'audio':'video',srcURL:hit.currentSrc||hit.src||mediaAbs(hit.querySelector('source[src]')?.getAttribute('src')),drm:!!hit.mediaKeys,
  // Chrome's player entries (V4) read these: Loop, Show controls and Picture in picture are checked as the player is.
  flags:{isLooping:!!hit.loop,isControlsVisible:!!hit.controls,isShowingPictureInPicture:document.pictureInPictureElement===hit,canShowPictureInPicture:tag==='VIDEO'&&document.pictureInPictureEnabled!==false&&!hit.disablePictureInPicture}};
 if(tag==='IMG')return{mediaType:'image',srcURL:bestImageURL(hit)};
 if(tag==='CANVAS'){try{const u=hit.toDataURL('image/png');return u.length<=2*1024*1024?{mediaType:'image',srcURL:u}:null}catch{return null}} // tainted canvas: nothing to save
 if(tag==='SVG'){try{const text=new window.XMLSerializer().serializeToString(hit);if(text.length>1024*1024)return null;return{mediaType:'image',srcURL:'data:image/svg+xml;base64,'+btoa(unescape(encodeURIComponent(text)))}}catch{return null}}
 const bg=backgroundURL(hit);return bg?{mediaType:'image',srcURL:bg}:null;
}
// A MediaSource (MSE) blob: URL cannot be read back; a file blob can. Probe it before offering "Save video".
const blobReadable=async src=>{if(!src.startsWith('blob:'))return false;try{const r=await fetch(src);const ok=r.ok;try{await r.body?.cancel()}catch{}return ok}catch{return false}};
let ownPlayerClick=null;
window.addEventListener('contextmenu',event=>{const own=ownPlayerClick;ownPlayerClick=null;if(own&&own.event===event&&!event.defaultPrevented)ipcRenderer.send('kinan:page-media-context',own.hint)},false);
window.addEventListener('contextmenu',event=>{
 if(!event.isTrusted)return;
 const nodes=event.composedPath(),x=event.clientX,y=event.clientY;
 const hit=findMediaAt(x,y,nodes)||[...document.querySelectorAll('video')].find(v=>{const r=v.getBoundingClientRect();return r.width>0&&r.height>0&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom});
 if(!hit)return;const info=describeMedia(hit);if(!info||!info.srcURL&&info.mediaType==='image')return;
 const native=nodes.includes(hit)&&hit.tagName==='IMG'?(hit.currentSrc||hit.src||''):'';
 const better=!nodes.includes(hit)||hit.tagName!=='IMG'&&hit.tagName!=='VIDEO'&&hit.tagName!=='AUDIO'||native&&native!==info.srcURL||info.drm===true;
 const link=(nodes.find(n=>n instanceof Element&&n.matches('a[href]'))||{}).href||'';
 // YouTube-style players open their own menu (a second right-click opens the browser's): never stack ours on top.
 const ownPlayer=hit.tagName==='VIDEO'&&!!hit.closest('#movie_player,.html5-video-player');
 if(better&&!ownPlayer)ipcRenderer.send('kinan:page-media-context',{hint:true,mediaType:info.mediaType,x,y}); // claims this right-click before Chromium's own menu arrives
 // A YouTube-style player decides in its own handler: the bubble listener below claims the right-click only when the
 // player let it through (its 2nd right-click), so Chromium's menu is not shown beside ours (V9).
 if(better&&ownPlayer)ownPlayerClick={event,hint:{hint:true,mediaType:info.mediaType,x,y}};
 setTimeout(async()=>{
  if(ownPlayer&&event.defaultPrevented)return;
  if(!better&&!event.defaultPrevented)return;
  const canSave=!info.drm&&info.srcURL.startsWith('blob:')?await blobReadable(info.srcURL):false;
  ipcRenderer.send('kinan:page-media-context',{mediaType:info.mediaType,srcURL:info.srcURL,x,y,canSave,drm:info.drm===true,linkURL:link,flags:info.flags||null});
 },0);
},true);

// Quick Peek (quick-peek.js): Alt+click or a long press on a link opens it in a card over this page. Every frame.
{
 const peekLink=event=>{const nodes=typeof event.composedPath==='function'?event.composedPath():[event.target];
  const a=nodes.filter(n=>n instanceof Element).map(n=>n.closest('a[href]')).find(Boolean);
  return a&&/^https?:/i.test(a.href)?a:null};
 const peekRect=a=>{if(window!==window.top)return null;const r=a.getBoundingClientRect();return{x:r.left,y:r.top,width:r.width,height:r.height}};
 const peek=a=>{try{ipcRenderer.send('kinan:page-quick-peek',{url:a.href,rect:peekRect(a)})}catch{}};
 // After a long press only that press's own click / menu is swallowed; a new press starts clean.
 let press=null,swallowUntil=0;
 const cancel=()=>{if(press){clearTimeout(press.timer);press=null}};
 window.addEventListener('click',event=>{
  if(Date.now()<swallowUntil){swallowUntil=0;event.preventDefault();event.stopImmediatePropagation();return}
  if(!event.altKey||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||!event.isTrusted)return;
  const a=peekLink(event);if(!a)return;event.preventDefault();event.stopImmediatePropagation();peek(a);
 },true);
 window.addEventListener('pointerdown',event=>{
  cancel();swallowUntil=0;if(event.button!==0||event.altKey||!event.isTrusted)return;const a=peekLink(event);if(!a)return;
  press={x:event.clientX,y:event.clientY,timer:setTimeout(()=>{press=null;swallowUntil=Date.now()+900;peek(a)},550)};
 },true);
 window.addEventListener('pointermove',event=>{if(press&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>8)cancel()},true);
 for(const name of ['pointerup','pointercancel','dragstart','scroll'])window.addEventListener(name,cancel,true);
 // Only the window losing focus cancels: pressing a link moves focus off the last focused element (its blur reaches
 // this capture listener too) and must not end the press.
 window.addEventListener('blur',event=>{if(event.target===window)cancel()},true);
 window.addEventListener('contextmenu',event=>{if(Date.now()<swallowUntil){event.preventDefault();event.stopImmediatePropagation()}},true);
}
// Page behavior enforcement, in this isolated world only: the page's own scripts are never rewritten
// or called. Registered after KINAN's media/Quick Peek context-menu listeners above, so those still
// claim a right-click first; before any page script, so a site's blockers never see the event.
// Autoplay 'block' is the strict layer over Chromium's document-activation policy (which already
// holds sound back): even muted media is paused until the person starts that player themselves —
// a trusted press on the media or its overlay, or Space/Enter on its focused control. A play the
// site starts on its own is paused on its play event; picture-in-picture is never touched.
{
 if(pageBehavior.autoplay==='block'){
  const allowed=new WeakSet();
  const markAt=(x,y,target)=>{
   const own=target instanceof Element?target.closest('video,audio'):null;
   if(own)allowed.add(own);
   for(const el of document.querySelectorAll('video,audio')){
    const r=el.getBoundingClientRect();
    if(r.width>0&&r.height>0&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)allowed.add(el);
   }
  };
  window.addEventListener('pointerdown',event=>{
   if(event.isTrusted&&event.button===0)markAt(event.clientX,event.clientY,event.target);
  },true);
  window.addEventListener('keydown',event=>{
   if(!event.isTrusted||![' ','Enter'].includes(event.key))return;
   const active=document.activeElement;
   if(active instanceof HTMLMediaElement){allowed.add(active);return}
   if(!(active instanceof Element)||!active.matches('button,[role="button"],input[type="button"],input[type="submit"]'))return;
   let box=active.parentElement;
   for(let depth=0;box&&depth<4;depth++,box=box.parentElement){
    const media=box.querySelectorAll('video,audio');
    if(media.length){media.forEach(el=>allowed.add(el));return}
   }
  },true);
  const hold=el=>{
   if(!(el instanceof HTMLMediaElement)||allowed.has(el))return;
   if(document.pictureInPictureElement===el)return;
   el.removeAttribute('autoplay');
   if(!el.paused)try{el.pause()}catch{}
  };
  window.addEventListener('play',event=>hold(event.target),true);
  window.addEventListener('playing',event=>hold(event.target),true);
  const scan=root=>{
   if(root instanceof HTMLMediaElement)hold(root);
   if(root&&typeof root.querySelectorAll==='function')root.querySelectorAll('video,audio').forEach(hold);
  };
  const observe=()=>{
   if(!document.documentElement)return;
   scan(document);
   new MutationObserver(records=>{
    for(const record of records){
     if(record.type==='attributes')hold(record.target);
     for(const node of record.addedNodes)if(node instanceof Element)scan(node);
    }
   }).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['autoplay']});
  };
  if(document.documentElement)observe();
  else window.addEventListener('DOMContentLoaded',observe,{once:true});
 }
 // Always allow copy/right-click for this site: stop the site's copy/cut/context-menu/selectstart
 // handlers (inline ones included) from cancelling the person's action, and restore text selection
 // the site switched off. Nothing is prevented here — the browser's own copy and menu proceed.
 // Shift+right-click always opens KINAN's menu (owner 2026-12-11), whatever the site or its switch:
 // on a web app left with its own menus (page-behavior.js OWN_MENU_APPS) or a site turned off, the
 // site's handlers never see that one press, so it cannot cancel or replace the browser's menu.
 window.addEventListener('contextmenu',event=>{if(event.isTrusted&&event.shiftKey)event.stopImmediatePropagation()},true);
 if(pageBehavior.allowCopy===true){
  const guard=event=>{if(event.isTrusted)event.stopImmediatePropagation()};
  for(const name of ['copy','cut','contextmenu','selectstart'])window.addEventListener(name,guard,true);
  window.addEventListener('keydown',event=>{
   if(event.isTrusted&&(event.ctrlKey||event.metaKey)&&['c','C','x','X'].includes(event.key))event.stopImmediatePropagation();
  },true);
  const sheet=document.createElement('style');
  sheet.textContent='*{-webkit-user-select:text!important;user-select:text!important}';
  const place=()=>{if(!sheet.isConnected&&document.documentElement)document.documentElement.append(sheet)};
  const watch=()=>{
   place();
   if(document.documentElement)new MutationObserver(place).observe(document.documentElement,{childList:true});
  };
  if(document.documentElement)watch();
  else window.addEventListener('DOMContentLoaded',watch,{once:true});
 }
}
// END page behavior
// Link prefetch on hover (feature 100): the top frame alone reports the pointer resting on a link for a moment;
// main decides whether anything is fetched (private window, setting, ad blocker, action addresses). Leaving the
// link reports at once so the request is cancelled. Nothing is fetched from here.
if(window===window.top){
 let hoverLink=null,hoverTimer=0;
 const hoverSend=(phase,link)=>{try{ipcRenderer.send('kinan:page-link-hover',
  {phase,url:link.href,download:link.hasAttribute('download'),type:link.type||''})}catch{}};
 const hoverLeave=()=>{clearTimeout(hoverTimer);hoverTimer=0;
  if(hoverLink){hoverSend('leave',hoverLink);hoverLink=null}};
 window.addEventListener('pointerover',event=>{
  if(!event.isTrusted)return;
  const nodes=typeof event.composedPath==='function'?event.composedPath():[event.target];
  const link=nodes.filter(node=>node instanceof Element).map(node=>node.closest('a[href]')).find(Boolean)||null;
  if(link===hoverLink)return;
  hoverLeave();hoverLink=link;
  if(link)hoverTimer=setTimeout(()=>{hoverTimer=0;if(hoverLink===link)hoverSend('enter',link)},120);
 },true);
 window.addEventListener('pointerout',event=>{
  if(!hoverLink)return;
  const nodes=typeof event.composedPath==='function'?event.composedPath():[event.target];
  const link=nodes.filter(node=>node instanceof Element).map(node=>node.closest('a[href]')).find(Boolean)||null;
  if(link===hoverLink&&!(event.relatedTarget instanceof Node&&hoverLink.contains(event.relatedTarget)))hoverLeave();
 },true);
 window.addEventListener('blur',hoverLeave);
}
if(window===window.top){
let chromeOverlayOpen=false;
function forwardChromeWheel(event){
 if(!chromeOverlayOpen||!event.isTrusted)return;
 event.preventDefault();event.stopImmediatePropagation();
 ipcRenderer.send('kinan:chrome-overlay-wheel',{x:event.clientX,y:event.clientY,
  deltaX:event.deltaX,deltaY:event.deltaY,deltaMode:event.deltaMode,
  shift:event.shiftKey,control:event.ctrlKey,alt:event.altKey,meta:event.metaKey});
}
// A <video>/<audio> that fails (decode error, unsupported source) is reported to the main process, which logs it and,
// after repeated decode failures, turns hardware video decoding off for the next start (hardware-acceleration.js).
// Code and the browser's short message only; at most 10 reports per page.
let mediaErrorReports=0;
window.addEventListener('error',event=>{
 const el=event.target;
 if(mediaErrorReports>=10||!(el instanceof HTMLMediaElement)||!el.error)return;
 mediaErrorReports++;
 try{ipcRenderer.send('kinan:page-media-error',{code:el.error.code,message:String(el.error.message||'').slice(0,200)})}catch{}
},true);
ipcRenderer.on('kinan:chrome-overlay',(_event,open)=>{
 const next=open===true;if(next===chromeOverlayOpen)return;chromeOverlayOpen=next;
 if(next)window.addEventListener('wheel',forwardChromeWheel,{capture:true,passive:false});
 else window.removeEventListener('wheel',forwardChromeWheel,true);
});
// uBlock scriptlets must run before the page's own scripts, so ask for them
// synchronously at document start. They arrive as one script, each in its own scope (scriptlet-bundle.js).
if(window===window.top&&/^https?:/.test(location.href)){
 try{
  const scripts=ipcRenderer.sendSync('kinan:page-adblock-scripts',location.href);
  if(Array.isArray(scripts))for(const script of scripts)if(typeof script==='string')void webFrame.executeJavaScript(script).catch(()=>{});
 }catch{}
}
// Electron cannot render Chromium's passkey autofill UI, so a page's
// "conditional" WebAuthn request (Google/OpenAI sign-in start it on load) falls
// back to a blocking Windows Security "insert your security key" dialog over
// the sign-in form. Keep conditional requests silent, as a browser without
// passkey autofill would; explicit passkey/security-key sign-in is untouched.
// Sandboxed preloads cannot require local files, so the guard is inlined.
const webauthnGuard=`(()=>{
 try{
  const Container=window.CredentialsContainer;
  if(!Container||!Container.prototype||Container.prototype.get.__kinanGuard)return;
  const nativeGet=Container.prototype.get;
  function get(options){
   if(options&&options.publicKey&&options.mediation==='conditional'){
    const signal=options.signal;
    return new Promise((_resolve,reject)=>{
     const abort=()=>reject(signal.reason||new DOMException('The operation was aborted.','AbortError'));
     if(signal){if(signal.aborted)return abort();signal.addEventListener('abort',abort,{once:true})}
    });
   }
   return nativeGet.apply(this,arguments);
  }
  get.__kinanGuard=true;
  Object.defineProperty(Container.prototype,'get',{value:get,writable:true,configurable:true,enumerable:true});
  const PKC=window.PublicKeyCredential;
  if(PKC&&PKC.isConditionalMediationAvailable){
   Object.defineProperty(PKC,'isConditionalMediationAvailable',{value:function isConditionalMediationAvailable(){return Promise.resolve(false)},writable:true,configurable:true,enumerable:true});
  }
 }catch{}
})();`;
// Same Client Hints as the HTTP headers (see browser-agent.js): Chrome-branded.
const hintVersion=process.versions.chrome||'0.0.0.0',hintMajor=hintVersion.split('.')[0];
const hintsGuard=`(()=>{
 try{
  // Chrome's page-visible legacy objects; Electron leaves window.chrome empty.
  const c=window.chrome||(window.chrome={});
  if(!c.app)c.app={isInstalled:false,InstallState:{DISABLED:'disabled',INSTALLED:'installed',NOT_INSTALLED:'not_installed'},
   RunningState:{CANNOT_RUN:'cannot_run',READY_TO_RUN:'ready_to_run',RUNNING:'running'},
   getDetails(){return null},getIsInstalled(){return false},runningState(){return 'cannot_run'}};
  if(!c.csi)c.csi=function csi(){const t=performance.timing;return{onloadT:t.loadEventEnd,startE:t.navigationStart,pageT:performance.now(),tran:15}};
  if(!c.loadTimes)c.loadTimes=function loadTimes(){const t=performance.timing;return{requestTime:t.navigationStart/1000,
   startLoadTime:t.navigationStart/1000,commitLoadTime:t.responseStart/1000,finishDocumentLoadTime:t.domContentLoadedEventEnd/1000,
   finishLoadTime:t.loadEventEnd/1000,firstPaintTime:0,firstPaintAfterLoadTime:0,navigationType:'Other',wasFetchedViaSpdy:true,
   wasNpnNegotiated:true,npnNegotiatedProtocol:'h2',wasAlternateProtocolAvailable:false,connectionInfo:'h2'}};
 }catch{}
 try{
  const UAData=window.NavigatorUAData;if(!UAData||UAData.prototype.__kinanHints)return;
  const list=v=>[{brand:'Chromium',version:v},{brand:'Google Chrome',version:v},{brand:'Not?A_Brand',version:'24'}];
  const major=${JSON.stringify(hintMajor)},full=${JSON.stringify(hintVersion)};
  const brands=Object.freeze(list(major).map(Object.freeze));
  Object.defineProperty(UAData.prototype,'brands',{get(){return brands},configurable:true,enumerable:true});
  const nativeHigh=UAData.prototype.getHighEntropyValues;
  Object.defineProperty(UAData.prototype,'getHighEntropyValues',{configurable:true,writable:true,enumerable:true,
   value:function getHighEntropyValues(hints){return nativeHigh.call(this,hints).then(v=>{
    if(v.brands)v.brands=list(major);if(v.fullVersionList)v.fullVersionList=list(full);return v})}});
  const nativeJSON=UAData.prototype.toJSON;
  Object.defineProperty(UAData.prototype,'toJSON',{configurable:true,writable:true,enumerable:true,
   value:function toJSON(){const v=nativeJSON.call(this);v.brands=list(major);return v}});
  Object.defineProperty(UAData.prototype,'__kinanHints',{value:true});
 }catch{}
})();`;
try{webFrame.executeJavaScript(webauthnGuard+hintsGuard).catch(()=>{})}catch{}

function origin(){try{return location.origin}catch{return''}}
let adObserver=null,adClassObserver=null,adReattach=null,adTimer=null;
const youtubeAdSelectors=[
  'ytd-display-ad-renderer','ytd-promoted-sparkles-web-renderer','ytd-in-feed-ad-layout-renderer',
  'ytd-ad-slot-renderer','ytd-banner-promo-renderer','ytd-action-companion-ad-renderer',
  'ytd-video-masthead-ad-advertiser-info-renderer','#player-ads','.ytp-ad-overlay-container',
  '.ytp-ad-text-overlay','yt-ad-slot-view-model','ytd-promoted-video-renderer',
  'ytd-mealbar-promo-renderer','.ytp-ad-image-overlay'
].join(',');
let filterCSS='',adEnabled=true,adCSSKey='',adCSSGeneration=0,adAppliedCSS=null;
function setAdBlockVisuals(enabled){
  if(adEnabled===enabled&&adAppliedCSS===filterCSS)return;
  adAppliedCSS=filterCSS;
  adEnabled=enabled;const generation=++adCSSGeneration;
  const previous=adCSSKey;
  const id='kinan-adblock-style';
  document.getElementById(id)?.remove();
  if(adObserver){adObserver.disconnect();adObserver=null}
  if(adClassObserver){adClassObserver.disconnect();adClassObserver=null}
  if(adTimer){clearInterval(adTimer);adTimer=null}
  if(adReattach){window.removeEventListener('yt-navigate-finish',adReattach);adReattach=null}
  if(!enabled){adCSSKey='';if(previous){try{webFrame.removeInsertedCSS(previous)}catch{}}return}
  const isYoutube=/^(?:www\.|m\.)?youtube\.com$/i.test(location.hostname)||/^(?:www\.)?youtube-nocookie\.com$/i.test(location.hostname);
  // Narrow vendor markers only: never hide broad classes such as "banner".
  const generic='ins.adsbygoogle,[data-ad-slot][data-ad-client],iframe[src*="doubleclick.net/"],iframe[src*="googlesyndication.com/"]';
  const css=filterCSS+'\n'+generic+(isYoutube?','+youtubeAdSelectors:'')+'{display:none!important;visibility:hidden!important;pointer-events:none!important}';
  // The new rules go in before the old ones come out. Removing first leaves the page one frame with no
  // hiding rules at all, so every slot the site keeps in its DOM springs open and shuts again. A page
  // whose own script keeps changing the DOM - a settings drawer, an infinite feed - asks for fresh
  // cosmetic rules again and again, and each exchange was one visible jolt.
  try{
    const key=webFrame.insertCSS(css,{cssOrigin:'user'});
    if(previous){try{webFrame.removeInsertedCSS(previous)}catch{}}
    if(generation!==adCSSGeneration){webFrame.removeInsertedCSS(key);return}
    adCSSKey=key;
  }catch{if(previous){try{webFrame.removeInsertedCSS(previous)}catch{}}adCSSKey=''}
  if(!isYoutube)return;
  // Skip buttons live in the player: only #movie_player is watched (the whole page only until it exists), and it is
  // searched only while an ad shows. YouTube replaces the player on navigation, so it is re-attached on
  // yt-navigate-finish (adReattach). Masthead/feed ads outside the player are hidden by the
  // stylesheet above, with no script. No timer.
  let watched=null;
  // While an ad shows, a 500 ms check catches the skip button turning visible (a style change no observer watches);
  // it stops as soon as the ad ends.
  const skip=()=>{if(!watched?.isConnected||!watched.matches('.ad-showing,.ad-interrupting')){if(adTimer){clearInterval(adTimer);adTimer=null}return}
   if(!adTimer)adTimer=setInterval(skip,500);
   watched.querySelectorAll('.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-skip-ad-button,.ytp-ad-overlay-close-button').forEach(button=>{try{if(button.getClientRects().length&&!button.disabled)button.click()}catch{}})};
  const attach=()=>{if(!adObserver)return;adObserver.disconnect();adClassObserver?.disconnect();watched=document.getElementById('movie_player');
   // childList for the skip button, and the player's own class for ad-showing: no subtree attribute watch, since the
   // player rewrites style on its progress bar and controls many times a second during playback.
   if(watched){adObserver.observe(watched,{subtree:true,childList:true});adClassObserver.observe(watched,{attributes:true,attributeFilter:['class']})}
   else adObserver.observe(document.documentElement,{subtree:true,childList:true});
   skip()};
  adObserver=new MutationObserver(()=>{const player=document.getElementById('movie_player');if(player&&player!==watched)attach();else skip()});
  adClassObserver=new MutationObserver(()=>skip());
  adReattach=attach;window.addEventListener('yt-navigate-finish',attach);attach();
}
// Suggestions live in a separate, closed shadow root. Never modify a field,
// append a button to its parent, or inject editable browser dialogs into sites.
let activeOffer=null,offerHost=null,offerRoot=null,selectedOffer=-1,requestSerial=0,lastGesture=0;
const touched=new WeakSet();
// Keep the selected account bound to the password input, never to a whole site.
const filledLogins=new WeakMap();
function rememberLoginField(input,meta,values){
 if(meta.field!=='password'||input.type!=='password'||!values.username)return;
 filledLogins.set(input,{username:values.username,scope:scopeFor(input),key:fieldIdentity(input),at:Date.now()});
}
// Check each hint independently. A code may be masked, split across boxes or marked as a login.
const CODE_FIELD=/(?:^|[^a-z])(?:[th]?otp(?:code|input|token|field|password)?|(?:2fa|mfa|verification|verify)|one[\s_-]*time|captcha|(?:2fa|mfa|sms|auth|verification|verify|security|login|access|confirmation)[\s_-]*(?:code|token|pin)|passcode|pin)(?![a-z])|^(?:code|رمز التحقق|رمز الدخول|الرمز المؤقت)$|(?:رمز|كود)\s*(?:ال)?(?:تحقق|تأكيد|تاكيد|دخول|مصادقة|مؤقت)|كلمة\s*(?:ال)?مرور\s*(?:ال)?مؤقت/i;
// Payment pages use tel/masked inputs and may omit autocomplete. Check the actual field labels first.
function paymentField(input){
 const by=input.getAttribute?.('aria-labelledby');
 const spoken=by&&by.trim().split(/\s+/).slice(0,4).map(id=>input.ownerDocument?.getElementById(id)?.textContent).join(' ');
 const ac=String(input.autocomplete||'').toLowerCase().split(/\s+/);
 const hints=[input.name,input.id,input.placeholder,input.getAttribute?.('aria-label'),spoken,...Array.from(input.labels||[]).slice(0,4).map(x=>x.textContent)].map(x=>String(x||'').normalize('NFKC').replace(/[\u0640\u064b-\u065f]/g,'').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/[_-]/g,' ').replace(/\s+/g,' ').trim());
 const has=re=>hints.some(h=>re.test(h));
 if(ac.includes('cc-csc')||has(/\b(?:cvv2?|cvc2?|csc|card verification (?:code|value)|card security code|security code)\b|رمز\s+(?:(?:ال)?أ?مان|التحقق)(?:\s+للبطاقة)?/u))return 'secret';
 if(ac.includes('cc-exp-month')||ac.includes('cc-exp-year')||has(/^(?:exp(?:iry|iration)? (?:month|year)|card exp(?:iry|iration)? (?:month|year)|شهر الانتهاء|سنة الانتهاء)[:* ]*$/u))return 'splitExpiry';
 if(ac.includes('cc-number')||has(/\b(?:card ?number|cc ?number|card no\.?|pan)\b|رقم\s+(?:ال)?بطاق/u))return 'cardNumber';
 if(ac.includes('cc-name')||has(/\b(?:card ?holder(?: name)?|card name|name on card)\b|حامل\s+(?:ال)?بطاق|الاسم\s+على\s+(?:ال)?بطاق/u))return 'cardholder';
 if(ac.includes('cc-exp')||has(/^(?:(?:card |cc )?exp(?:iry|iration)?(?: date)?|mm\s*\/\s*(?:yy|yyyy)|شهر\s*\/\s*سنة|تاريخ (?:انتهاء|الانتهاء|الصلاحية))[:* ]*$/u))return 'expiry';
 return '';
}
function codeField(input){
 if(paymentField(input)==='secret')return true;
 const by=input.getAttribute?.('aria-labelledby');
 const label=by&&by.split(/\s+/).slice(0,4).map(id=>input.ownerDocument?.getElementById(id)?.textContent).join(' ');
 const hints=[input.autocomplete,input.name,input.id,input.placeholder,input.getAttribute?.('aria-label'),label,input.labels?.[0]?.textContent];
 return hints.some(value=>CODE_FIELD.test(String(value||'').trim().replace(/([a-z])([A-Z])/g,'$1 $2').replace(/OTP([A-Z])/g,'OTP $1')));
}
function fieldMeta(input){
 if(!(input instanceof HTMLInputElement||input instanceof HTMLTextAreaElement)||input.disabled||input.readOnly)return null;
 if(codeField(input))return null;
 const type=(input.type||'text').toLowerCase();
 // `webauthn` supplements the field type; it is not the field type itself.
 let ac=(input.autocomplete||'').toLowerCase().split(/\s+/).filter(token=>token&&token!=='webauthn').at(-1);
 // Many sites put autocomplete="new-password" on every box to keep browsers out (the e-mail box included):
 // on a box that is not a password box it says nothing, and the box is read by its name and type instead.
 if(type!=='password'&&ac==='new-password')ac='';
 if(['hidden','search','button','submit','checkbox','radio','file'].includes(type)||['one-time-code','cc-csc'].includes(ac))return null;
 const payment=paymentField(input);
 if(payment==='splitExpiry')return null;
 if(payment&&input instanceof HTMLInputElement)return {category:'payment',field:payment};
 const map={'username':['password','username'],'current-password':['password','password'],'new-password':['password','password'],
 'email':['contact','email'],'tel':['contact','phone'],'tel-national':['contact','phone'],'name':['contact','fullName'],
 'given-name':['contact','firstName'],'family-name':['contact','lastName'],'organization':['contact','organization'],
 'address-line2':['address','address2'],'address-level1':['address','region'],'postal-code':['address','postalCode'],
 'cc-number':['payment','cardNumber'],'cc-name':['payment','cardholder'],'cc-exp':['payment','expiry'],
 'street-address':['address','address'],'address-line1':['address','address'],'address-level2':['address','city'],'country':['address','country'],'country-name':['address','country']};
 if(map[ac]){const newPassword=ac==='new-password'&&!signInPassword(input);
  return {category:map[ac][0],field:map[ac][1],newPassword,confirmation:newPassword&&/confirm|repeat|تأكيد/.test(input.name+' '+input.id)}}
 if(type==='password')return {category:'password',field:'password',newPassword:/new|confirm|repeat|جديد|تأكيد/i.test([input.name,input.id,input.placeholder,input.getAttribute('aria-label')].join(' '))&&!signInPassword(input)};
 if(input instanceof HTMLTextAreaElement)return null;
 const name=[input.name,input.id,input.getAttribute('aria-label')].join(' ').toLowerCase();
 if(type==='email'||/email|e-mail|بريد/.test(name))return {category:'contact',field:'email'};
 if(type==='tel'||/phone|mobile|هاتف|جوال/.test(name))return {category:'contact',field:'phone'};
 if(/^(?:user(?:name)?|login|account)(?:[-_]?name)?$/i.test(input.name||input.id))return {category:'password',field:'username'};
 const patterns=[[/card.?number|رقم.*بطاق/,'payment','cardNumber'],[/card.?name|حامل.*بطاق/,'payment','cardholder'],
 [/passport|جواز/,'travel','passportNumber'],[/frequent.?flyer/,'travel','frequentFlyer']];
 const found=patterns.find(([pattern])=>pattern.test(name.trim()));
 if(found)return {category:found[1],field:found[2]};
 // Each of the field's own words is checked on its own (name, id, label, placeholder): "city" is a
 // city field even when its id is "f12". The whole word must match, so "cityTax" is not a city.
 const words=[input.name,input.id,input.getAttribute('aria-label'),input.placeholder,input.labels?.[0]?.textContent]
  .map(x=>String(x||'').trim().toLowerCase().replace(/[\s_-]+/g,' ').replace(/[:*]+$/,'').trim()).filter(x=>x&&x.length<=40);
 const named=[[/^(?:first ?name|fname|given ?name|الاسم الأول|الاسم الاول)$/,'contact','firstName'],
  [/^(?:last ?name|lname|surname|family ?name|اسم العائلة|الاسم الأخير|اسم الأب)$/,'contact','lastName'],
  [/^(?:full ?name|your ?name|الاسم|الاسم الكامل|الاسم الثلاثي)$/,'contact','fullName'],
  [/^(?:company|company ?name|organi[sz]ation|الشركة|اسم الشركة|الجهة|المنشأة)$/,'contact','organization'],
  [/^(?:address ?2|address ?line ?2|apt|apartment|suite|العنوان 2)$/,'address','address2'],
  [/^(?:address|address ?1|address ?line ?1|street|street ?address|addr|العنوان|عنوان|الشارع|اسم الشارع)$/,'address','address'],
  [/^(?:city|town|المدينة|مدينة)$/,'address','city'],
  [/^(?:state|region|province|المنطقة|المحافظة)$/,'address','region'],
  [/^(?:zip|zip ?code|postal ?code|postcode|الرمز البريدي)$/,'address','postalCode'],
  [/^(?:country|الدولة|دولة|البلد)$/,'address','country']];
 for(const word of words){const hit=named.find(([pattern])=>pattern.test(word));if(hit)return {category:hit[1],field:hit[2]}}
 return null;
}
// A lone password box is a sign-in box, as Chrome reads it, even when the site marks it "new-password"
// (sites do it to stop browsers filling): two password boxes, or a page that says sign-up, make it a new one.
const SIGN_UP=/sign.?up|register|registration|create.?account|join|new.?account|إنشاء.?حساب|انشاء.?حساب|حساب.?جديد|تسجيل.?جديد|التسجيل|اشترك|اشتراك/i;
const SIGN_IN=/log.?in|sign.?in|signin|تسجيل.?الدخول|تسجيل.?دخول|دخول/i;
function signInPassword(input){
 const scope=scopeFor(input),boxes=[...(scope.elements||scope.querySelectorAll('input'))];
 if(boxes.filter(x=>x instanceof HTMLInputElement&&(x.type||'').toLowerCase()==='password'&&!x.disabled&&shown(x)&&!codeField(x)&&!paymentField(x)).length!==1)return false;
 const hints=[scope.id,scope.name,scope.getAttribute?.('action'),scope.getAttribute?.('aria-label'),location.pathname,
  ...[...(scope.querySelectorAll?.('button,input[type="submit"],[role="button"]')||[])].slice(0,6).map(x=>x.textContent||x.value)].join(' ');
 return SIGN_IN.test(hints)||!SIGN_UP.test(hints);
}
function scopeFor(input){return input.form||input.closest('[role="form"]')||input.parentElement?.closest('section,main,article')||document}
// The sign-in user name, found as Chrome does: the text / email / phone / number box just before the first
// password box, whatever the site calls it ("nationalId", "loginId", "mobile"). Codes and hidden boxes skipped.
const USER_TYPES=new Set(['','text','email','tel','number']);
const shown=x=>typeof x.getClientRects!=='function'||x.getClientRects().length>0;
// Filling: a field the user cannot see (zero size, transparent, hidden or pushed off the page) is never filled,
// so a site cannot collect saved data through invisible inputs next to the one the user picked.
function visibleField(x){
 if(!shown(x)||typeof x.getBoundingClientRect!=='function')return typeof x.getClientRects!=='function';
 const r=x.getBoundingClientRect();if(r.width<2||r.height<2||r.right+scrollX<=0||r.bottom+scrollY<=0)return false;
 for(let el=x;el&&el.nodeType===1;el=el.parentElement){const st=getComputedStyle(el);if(st.visibility==='hidden'||st.display==='none'||Number(st.opacity)<.05)return false}
 return true;
}
function userBox(x){
 return x instanceof HTMLInputElement&&!x.disabled&&!x.readOnly&&USER_TYPES.has((x.getAttribute('type')||'').toLowerCase())&&shown(x)
  &&!codeField(x)&&!paymentField(x)&&!/(?:search|filter|query|notes?|comments?|بحث|ملاحظات)/i.test([x.name,x.id,x.placeholder].join(' '));
}
function loginUserInput(all){
 const at=all.findIndex(x=>x instanceof HTMLInputElement&&(x.type||'').toLowerCase()==='password'&&!x.disabled&&shown(x)&&!codeField(x)&&!paymentField(x));
 for(let i=at-1;i>=0;i--)if(userBox(all[i])){
  const meta=fieldMeta(all[i]);
  if(!meta||['username','email','phone'].includes(meta.field))return all[i];
 }
 return null;
}
function fields(scope){
 const all=[...(scope.elements||scope.querySelectorAll('input,textarea'))],user=loginUserInput(all);
 const inputs=all.filter(x=>x===user||fieldMeta(x));
 const items=inputs.map(input=>{
  if(input===user)return {input,meta:{category:'password',field:'username'}};
  const meta=fieldMeta(input);
  return {input,meta};
 });
 // Apply the same role inference when offering, filling and capturing a change.
 const boxes=items.filter(x=>x.input.type==='password'&&x.meta.field==='password');
 const first=boxes[0]?.input;
 if(first&&!boxes[0].meta.newPassword&&(boxes.length===3||
    (boxes.length===2&&/current|old|حالي/i.test([first.autocomplete,first.name,first.id].join(' '))))){
  for(const {input,meta} of boxes.slice(1))if(input.autocomplete!=='current-password')meta.newPassword=true;
 }
 return items;
}
function closeSuggestions(){
 for(const parent of activeOffer?.anchorParents||[]){try{parent.removeEventListener('scroll',closeSuggestions,true);parent.removeEventListener('resize',closeSuggestions)}catch{}}
 if(activeOffer&&!activeOffer.history)ipcRenderer.send('kinan:page-autofill-dismiss',{requestId:activeOffer.requestId});
 offerHost?.remove();offerHost=null;offerRoot=null;activeOffer=null}
function placeSuggestions(){
 if(!offerHost||!activeOffer?.input?.isConnected)return closeSuggestions();
 const r=activeOffer.input.getBoundingClientRect(),width=Math.min(Math.max(88,r.width),296,innerWidth-16);
 const rtl=activeOffer.rtl,left=Math.max(8,Math.min(rtl?r.right-width:r.left,innerWidth-width-8)),below=innerHeight-r.bottom-8,above=r.top-8;
 const flip=below<56&&above>below;
 const space=Math.max(0,flip?above:below);
 Object.assign(offerHost.style,{left:left+'px',width:width+'px',top:flip?'auto':r.bottom+'px',bottom:flip?innerHeight-r.top+'px':'auto'});
 const list=offerRoot.querySelector('.list');
 list.style.maxHeight=Math.min(240,Math.max(0,space-8))+'px';
 offerHost.style.padding=flip?'0 0 8px':'8px 0 0';
 const arrow=offerRoot.querySelector('.tip');
 Object.assign(arrow.style,{left:rtl?'auto':'19px',right:rtl?'19px':'auto',top:flip?'auto':'4px',bottom:flip?'4px':'auto',transform:flip?'rotate(225deg)':'rotate(45deg)'});
 if(insecureHost)placeInsecureNote();
}
// A strong password for sign-up / change-password fields, made here with the system's secure random
// source. It goes into the page only when the user picks it.
let generated=null;
function randomIndex(n){const limit=256-256%n,b=new Uint8Array(1);do crypto.getRandomValues(b);while(b[0]>=limit);return b[0]%n}
function strongPassword(){
 const sets=['abcdefghijkmnpqrstuvwxyz','ABCDEFGHJKLMNPQRSTUVWXYZ','23456789','-_.!@#$%*?'],all=sets.join('');
 const chars=sets.map(set=>set[randomIndex(set.length)]);
 while(chars.length<16)chars.push(all[randomIndex(all.length)]);
 for(let i=chars.length-1;i>0;i--){const j=randomIndex(i+1);[chars[i],chars[j]]=[chars[j],chars[i]]}
 return chars.join('');
}
// First page of a two-step sign-in (a user name box and no password box yet): this site's saved logins
// are offered, then the field's usual suggestions if there are none.
function firstSignInStep(input,scope){
 const own=[input.name,input.id,input.placeholder,input.getAttribute('aria-label'),input.labels?.[0]?.textContent,input.getAttribute('autocomplete')].join(' ');
 if(!userBox(input)||/search|query|بحث|ابحث|find|filter|lookup|تصفية/i.test(own)||input.name==='q'||input.getAttribute('enterkeyhint')==='search'
  ||/^(?:searchbox|combobox)$/.test(input.getAttribute('role')||'')||input.closest('[role="search"],[role="menu"],[role="listbox"],[role="combobox"]'))return false;
 const all=[...(scope.elements||scope.querySelectorAll('input'))];
 if(all.some(x=>x instanceof HTMLInputElement&&(x.type||'').toLowerCase()==='password'))return false;
 if(all.filter(userBox).length>2)return false;
 // A lone text box is not a sign-in page by itself (a branch picker, a filter): it needs a sign of one, in the
 // box itself, its form, or the page address, as Chrome asks before offering saved logins.
 const identity=/user.?name|login|national.?id|identity|iqama|اسم المستخدم|هوية|إقامة|اقامة/i.test(own);
 const hints=[scope.id,scope.name,scope.getAttribute?.('action'),scope.getAttribute?.('aria-label'),
  ...[...scope.querySelectorAll('button,input[type="submit"]')].slice(0,6).map(x=>x.textContent||x.value)].join(' ');
 if(SIGN_UP.test(hints)&&!SIGN_IN.test(hints))return false;
 const login=SIGN_IN.test(hints)||/login|sign[-_]?in|\/auth\b|\/sso\b/i.test(location.hostname+location.pathname);
 const contact=/^(email|tel)$/.test(input.type)||/e-?mail|phone|mobile|بريد|جوال|هاتف/i.test(own);
 const next=/\b(?:next|continue)\b|التالي|متابعة|استمرار/i.test(hints);
 return identity||((login||next)&&(contact||/identifier/i.test(own)))||
  (SIGN_IN.test(hints)&&all.filter(userBox).length===1&&!fieldMeta(input));
}
// A script can repurpose a focused input without a blur. Keep only field identity
// and metadata, never the values, and check again after the asynchronous reply.
function fieldIdentity(input){
 return JSON.stringify([input.type,input.autocomplete,input.name,input.id,codeField(input),paymentField(input)]);
}
function bindFields(input,items){
 const identities=new Map(items.map(item=>[item.input,fieldIdentity(item.input)]));
 identities.set(input,fieldIdentity(input));
 return identities;
}
function sameOfferField(offer,input){
 return input.isConnected&&!input.disabled&&!input.readOnly&&scopeFor(input)===offer.scope&&
  offer.identities.get(input)===fieldIdentity(input)&&visibleField(input);
}
function offerStillCurrent(offer){
 return !!offer&&document.activeElement===offer.input&&sameOfferField(offer,offer.input);
}
function fieldOfferRect(input){
 if(!input?.isConnected)return null;
 let {x,y,width,height}=input.getBoundingClientRect();
 const parents=[];
 try{
  for(let view=window;view!==view.top;view=view.parent){
   const frame=view.frameElement,parent=view.parent;
   if(!frame||parents.length>=6||parent.getComputedStyle(frame).transform!=='none')return null;
   if(x<0||y<0||x+width>view.innerWidth||y+height>view.innerHeight)return null;
   const r=frame.getBoundingClientRect(),sx=r.width/frame.offsetWidth,sy=r.height/frame.offsetHeight;
   if(!Number.isFinite(sx)||!Number.isFinite(sy)||Math.min(sx,sy)<.25||Math.max(sx,sy)>4)return null;
   x=r.x+(frame.clientLeft+x)*sx;y=r.y+(frame.clientTop+y)*sy;width*=sx;height*=sy;parents.push(parent);
  }
  if(![x,y,width,height].every(Number.isFinite)||width<=0||height<=0)return null;
  if(parents.length&&activeOffer?.input===input){
   for(const parent of parents){parent.addEventListener('scroll',closeSuggestions,{capture:true,passive:true});parent.addEventListener('resize',closeSuggestions)}
   activeOffer.anchorParents=parents;
  }
  return{x,y,width,height};
 }catch{return null} // A cross-origin or changed frame keeps the owned fallback placement.
}
function requestSuggestions(input){
 if(codeField(input))return closeSuggestions();
 const scope=scopeFor(input),items=fields(scope),item=items.find(x=>x.input===input);
 const meta=item?.meta||fieldMeta(input);
 if((!meta||meta.category==='contact')&&firstSignInStep(input,scope)){
  const requestId=String(++requestSerial);
  closeSuggestions();activeOffer={input,scope,category:'password',requestId,identities:bindFields(input,items),signInStep:true,
   otherwise:meta&&item?()=>requestFieldData(input,scope,items,item):null};
  ipcRenderer.send('kinan:page-autofill-request',{category:'password',field:'username',requestId,fieldRect:fieldOfferRect(input)});
  return;
 }
 if(!meta)return requestHistory(input);
 if(meta.newPassword){
  if((input.type||'').toLowerCase()!=='password')return closeSuggestions();
  const requestId=String(++requestSerial);
  closeSuggestions();activeOffer={input,scope,category:'password',requestId,identities:bindFields(input,items),generate:true};
  ipcRenderer.send('kinan:page-autofill-request',{category:'password',requestId,generate:true,fieldRect:fieldOfferRect(input)});
  return;
 }
 if(!item)return;
 requestFieldData(input,scope,items,item);
}
function requestFieldData(input,scope,items,item){
 const category=item.meta.category,requestId=String(++requestSerial);
 closeSuggestions();activeOffer={input,scope,category,requestId,identities:bindFields(input,items)};
 ipcRenderer.send('kinan:page-autofill-request',{category,field:item.meta.field,requestId,fieldRect:fieldOfferRect(input)});
}
// Field memory (Chrome's autocomplete): a field suggests what was typed into it before on this site.
// Never for passwords, card numbers or codes, hidden fields, or fields the site marks autocomplete="off".
const MEMORY_TYPES=new Set(['','text','tel','number','email','url']);
const NOT_REMEMBERED=/otp|one.?time|verif|captcha|cvv|cvc|security.?code|\bpin\b|passcode|رمز.?التحقق|كود.?التحقق/i;
function memoryKey(input){
 if(!(input instanceof HTMLInputElement)||input.disabled||input.readOnly)return '';
 if(codeField(input))return '';
 if(paymentField(input)||!MEMORY_TYPES.has((input.getAttribute('type')||'').toLowerCase()))return '';
 const ac=(input.getAttribute('autocomplete')||'').toLowerCase().trim(),formAc=(input.form?.getAttribute('autocomplete')||'').toLowerCase().trim();
 // Phone fields are remembered even when the site says autocomplete="off" (sites often put it on every
 // phone box); every other field keeps the site's choice.
 const phone=(input.getAttribute('type')||'').toLowerCase()==='tel';
 if((!phone&&(ac==='off'||(!ac&&formAc==='off')))||/(?:^|\s)(?:cc-|one-time-code|new-password|current-password)/.test(ac))return '';
 const meta=fieldMeta(input);if(meta&&(meta.category==='password'||meta.category==='payment'))return '';
 const key=[input.name,input.id,input.getAttribute('aria-label'),input.placeholder].map(x=>String(x||'').trim()).find(Boolean)?.toLowerCase().slice(0,80)||'';
 return key&&!NOT_REMEMBERED.test(key+' '+(input.id||''))?key:'';
}
let memoryTimer=null;
function requestHistory(input){
 const key=memoryKey(input);if(!key)return closeSuggestions();
 const requestId=String(++requestSerial);
 clearTimeout(memoryTimer);
 closeSuggestions();activeOffer={input,history:true,key,requestId};
 ipcRenderer.send('kinan:page-field-history-request',{requestId,key,prefix:String(input.value||'')});
}
ipcRenderer.on('kinan:page-field-history-suggestions',(_event,data)=>{
 if(!activeOffer?.history||data?.requestId!==activeOffer.requestId||document.activeElement!==activeOffer.input)return;
 if(memoryKey(activeOffer.input)!==activeOffer.key)return closeSuggestions();
 const values=Array.isArray(data.values)?data.values.filter(v=>typeof v==='string').slice(0,6):[];
 if(!values.length)return closeSuggestions();
 activeOffer.rtl=data.rtl;activeOffer.style=data.style;activeOffer.high=data.high;activeOffer.motion=data.motion;activeOffer.reduced=data.reduced;
 renderOffer({history:true,suggestions:values.map(v=>({token:'memory',label:v}))});
});
const lastRemembered=new WeakMap();
// What the user typed, noted when they leave the field while it is still open: sites often lock a field
// once "Verify" is pressed, and the value is still remembered when the next button is pressed.
const typedValues=new WeakMap();
function noteTyped(input){
 if(!(input instanceof HTMLInputElement)||!touched.has(input))return;
 const key=memoryKey(input),value=String(input.value||'').trim();
 if(key&&value)typedValues.set(input,{key,value});
}
function rememberFields(scope){
 const fields=[];
 for(const input of (scope.elements?[...scope.elements]:[...scope.querySelectorAll('input')])){
  const value=String(input.value||'').trim(),noted=typedValues.get(input);
  if(codeField(input)||paymentField(input))continue;
  const key=memoryKey(input)||((input.readOnly||input.disabled)&&noted&&noted.value===value?noted.key:'');
  if(!key||!value||!touched.has(input))continue;
  const last=lastRemembered.get(input);if(last&&last.value===value&&Date.now()-last.at<5000)continue; // submit + button click: once
  lastRemembered.set(input,{value,at:Date.now()});fields.push({key,value:value.slice(0,200)});
 }
 if(fields.length)ipcRenderer.send('kinan:page-field-history-save',{origin:origin(),fields:fields.slice(0,60)});
}
function setFieldValue(input,value){
 const prototype=input instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
 Object.getOwnPropertyDescriptor(prototype,'value').set.call(input,value);
 input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
}
function useStrongPassword(){
 const offer=activeOffer;if(!offer?.generate||!offerStillCurrent(offer))return closeSuggestions();
 const value=strongPassword();
 // The new-password field and its confirmation get the same value; the current-password field is left alone.
 for(const {input,meta} of fields(offer.scope))if(meta.category==='password'&&meta.field==='password'&&(meta.newPassword||meta.confirmation)&&input.type==='password'&&sameOfferField(offer,input)){setFieldValue(input,value);touched.add(input)}
 if(!offer.input.value&&offerStillCurrent(offer)){setFieldValue(offer.input,value);touched.add(offer.input)}
 generated={value,origin:origin()};
 closeSuggestions();
}
function pickSuggestion(index){
 const offer=activeOffer;
 if(!offer?.history||!offer.input.isConnected||document.activeElement!==offer.input||memoryKey(offer.input)!==offer.key)return closeSuggestions();
 const value=offer.suggestions?.[index]?.label;
 if(typeof value==='string'){setFieldValue(offer.input,value);touched.add(offer.input)}
 closeSuggestions();
}
ipcRenderer.on('kinan:page-autofill-choice',(_event,data)=>{
 const offer=activeOffer;
 if(!offer||offer.history||data?.requestId!==offer.requestId)return;
 if(!offerStillCurrent(offer))return closeSuggestions();
 ipcRenderer.send('kinan:page-autofill-select',{requestId:offer.requestId,token:data.token});
});
ipcRenderer.on('kinan:page-autofill-generate',(_event,data)=>{
 if(activeOffer?.generate&&activeOffer.requestId===data?.requestId)useStrongPassword();
});
ipcRenderer.on('kinan:page-autofill-suggestions',(_event,data)=>{
 if(!activeOffer||data?.requestId!==activeOffer.requestId||activeOffer.history||activeOffer.generate)return;
 if(!offerStillCurrent(activeOffer))return closeSuggestions();
 if(activeOffer.otherwise)return activeOffer.otherwise();
 requestHistory(activeOffer.input);
});
// Generated from ui/kinan-motion.js by scripts/sync-motion-highlight.js.
// Sandboxed preload cannot require arbitrary modules; the QA checks byte parity.
  // BEGIN SHARED HIGHLIGHT GEOMETRY
  function makeHighlightPill(host){
    const p=document.createElement('span');p.className='km-hl';p.setAttribute('aria-hidden','true');host.prepend(p);return p;
  }
  function positionHighlightPill(p,host,item,jump,reduce){
    const hb=host.getBoundingClientRect(),ib=item.getBoundingClientRect();
    // a host inside a card that is still growing in (a popup's or a floating card's open scale): the rects are scaled, the
    // pill is laid out unscaled inside it, so measure in the host's own pixels (k = 1 at rest: the same numbers as before)
    // (back on the layout's 1/64 px grid, so a pill placed mid-open lands on exactly the numbers it has at rest)
    const k=host.offsetWidth?hb.width/host.offsetWidth:1,f=Math.abs(k-1)<1e-3||!(k>0)?1:1/k,u=v=>f===1?v:Math.round(v*f*64)/64;
    const x=u(ib.left-hb.left)-host.clientLeft+host.scrollLeft,y=u(ib.top-hb.top)-host.clientTop+host.scrollTop;
    const moveNow=jump||!p.classList.contains('km-on')||reduce;
    p.classList.toggle('km-jump',moveNow);
    if(moveNow)void p.offsetWidth;
    p.style.transform='translate('+x+'px,'+y+'px)';p.style.width=u(ib.width)+'px';p.style.height=u(ib.height)+'px';
    p.style.borderRadius=getComputedStyle(item).borderRadius;
    if(moveNow){void p.offsetWidth;p.classList.remove('km-jump')}
    p.classList.add('km-on');
  }
  // END SHARED HIGHLIGHT GEOMETRY
function renderOffer(data){
 if(!data.history||!activeOffer?.history)return;
 const renderedOffer=activeOffer;
 activeOffer.suggestions=data.suggestions;selectedOffer=-1;
 offerHost=document.createElement('div');offerHost.id='kinan-autofill-suggestions';
 Object.assign(offerHost.style,{position:'fixed',zIndex:'2147483647',display:'block'});
 offerRoot=offerHost.attachShadow({mode:'closed'});
 const style=document.createElement('style');
 style.textContent=activeOffer.motion+':host{'+activeOffer.style+';margin:0!important;border:0!important;overflow:visible!important;box-sizing:content-box!important;font:16px/1.55 var(--offer-font);color:var(--offer-ink)}'+
  '.tip{position:absolute;pointer-events:none;box-sizing:border-box;width:9px;height:9px;background:var(--offer-surface);border:solid var(--offer-line);border-width:1px 0 0 1px}'+
  '.list{direction:'+(activeOffer.rtl?'rtl':'ltr')+';padding:4px;box-sizing:border-box;border:1px solid var(--offer-line);border-radius:var(--offer-radius);background:var(--offer-surface);box-shadow:0 10px 24px #0002;overflow:auto;overscroll-behavior:contain}'+
  'button{box-sizing:border-box;display:block;width:100%;min-height:38px;padding:6px 10px;border-radius:var(--zen-r-in);text-align:'+(activeOffer.rtl?'right':'left')+';border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
  '.list.reduced>.km-hl{transition:none}@media(prefers-reduced-motion:reduce){.list>.km-hl{transition:none}}'+
  '@media(forced-colors:active){.km-hl{forced-color-adjust:none;background:Highlight}button.pointed,button.keyboard{forced-color-adjust:none;color:HighlightText}}'+
  (activeOffer.high?':host{--offer-surface:Canvas;--offer-ink:CanvasText;--offer-line:CanvasText;--hover-bg:Highlight;--km-press:Highlight}button.pointed,button.keyboard{color:HighlightText}':'');
 const arrow=document.createElement('div');arrow.className='tip';

 const list=document.createElement('div');list.className='list km-hl-host';list.setAttribute('role','listbox');
 if(activeOffer.reduced||activeOffer.high)list.classList.add('reduced');
 // One pill: appear in place, glide between pointer rows, jump for keys.
 const pill=makeHighlightPill(list);
 let pointed=null;
 const place=(row,jump=false)=>{
  if(!row){pill.classList.remove('km-on');return}
  positionHighlightPill(pill,list,row,jump,list.classList.contains('reduced')||matchMedia('(prefers-reduced-motion: reduce)').matches);
 };
 const selected=()=>list.querySelector('button[aria-selected=true]');
 const mark=()=>{for(const row of list.querySelectorAll('button')){row.classList.toggle('pointed',row===pointed);row.classList.toggle('keyboard',!pointed&&row===selected())}};
 const move=row=>{pointed=row;mark();place(row)};
 list.addEventListener('pointerleave',()=>{pointed=null;mark();place(selected(),true)});
 renderedOffer.historyHighlight=()=>{pointed=null;mark();place(selected(),true)};
 data.suggestions.forEach((entry,index)=>{
  const b=document.createElement('button');b.type='button';b.setAttribute('role','option');b.setAttribute('aria-selected','false');
  b.textContent=entry.label;
  b.dir='auto';b.classList.add('memory','km-hl-item');
  b.addEventListener('pointermove',()=>{if(pointed!==b)move(b)});
  b.addEventListener('pointerdown',event=>event.preventDefault());
  b.addEventListener('click',event=>{if(event.isTrusted&&activeOffer===renderedOffer&&b.isConnected)pickSuggestion(index)});list.append(b);
 });
 offerRoot.append(style,list,arrow);document.documentElement.append(offerHost);placeSuggestions();
}
ipcRenderer.on('kinan:page-autofill-data',(_event,data)=>{
 const offer=activeOffer;if(!offer||data?.requestId!==offer.requestId)return;
 if(offer.history||offer.generate||!offerStillCurrent(offer))return closeSuggestions();
 let filled=false;
 for(const {input,meta} of fields(offer.scope)){
  // Contact and address fields are one profile: a pick fills every field of either kind the entry has a value for.
  const family=c=>c==='contact'||c==='address'?'profile':c;
  if(family(meta.category)!==family(offer.category)||meta.newPassword||meta.confirmation||data.values?.[meta.field]==null)continue;
  if(!sameOfferField(offer,input))continue;
  rememberLoginField(input,meta,data.values);
  setFieldValue(input,String(data.values[meta.field]));filled=true;
 }
 // A sign-in first step: only the user name box is on the page.
 if(!filled&&offer.signInStep&&data.values?.username!=null){setFieldValue(offer.input,String(data.values.username));touched.add(offer.input)}
 closeSuggestions();
});
// Classify before reading the values. Never treat the confirmation or current field as the replacement.
function passwordChange(items){
 const boxes=items.filter(x=>x.meta.field==='password'&&x.input.type==='password');
 if(boxes.length<2)return null;
 const fresh=boxes.filter(x=>x.meta.newPassword),old=boxes.filter(x=>!x.meta.newPassword);
 if(!old.length)return null; // Registration with a repeated new password.
 if(old.length!==1||!fresh.length)return {invalid:true};
 const current=old[0].input.value,password=fresh[0].input.value;
 if(!current||!password||password===current||fresh.some(x=>x.input.value!==password)||
    !fresh.some(x=>touched.has(x.input))||boxes.some(x=>x.input.value.length>512||x.input.validity?.valid===false))return {invalid:true};
 return {current,password};
}
function captureForm(form,only=null){
 let items=fields(form);if(!items.some(x=>touched.has(x.input)))return;
 // Some sign-in forms also contain hidden registration inputs. A manually edited
 // current password must not be mistaken for a change with empty confirmations.
 const live=items.filter(x=>x.meta.field==='password'&&visibleField(x.input));
 const box=live.length===1&&!live[0].meta.newPassword?live[0].input:null;
 const edited=box&&touched.has(box)&&box.type==='password'&&box.value&&box.validity?.valid!==false;
 if(edited&&box.autocomplete==='current-password'&&items.every(x=>x.meta.field!=='password'||x.input===box||!x.input.value)){
  items=items.filter(x=>x.meta.field!=='password'||x.input===box);
 }
 // Save each recognized information type without collecting unrelated fields.
 let categories=[...new Set(items.filter(x=>x.input.value).map(x=>x.meta.category))].filter(c=>!only||c===only);
 // A form with both contact details (name, email, phone) and an address is one profile, saved once as an
 // address entry that also holds the contact details (as Chrome's address profiles do), and filled in one pick.
 const profile=categories.includes('contact')&&categories.includes('address');
 if(profile)categories=categories.filter(c=>c!=='contact');
 const inCategory=(meta,category)=>meta.category===category||(profile&&category==='address'&&meta.category==='contact');
 for(const category of categories){
  const values={};let current='';
  // On a change-password form the new password is saved; the current one is sent apart, only so the
  // browser can tell which saved login is being changed.
  const change=category==='password'&&passwordChange(items);
  if(change?.invalid)continue;
  if(change){current=change.current;values.password=change.password}
  for(const {input,meta} of items)if(inCategory(meta,category)&&input.value&&!meta.confirmation){
   if(change&&meta.field==='password')continue;
   if(meta.field==='password'&&values.password&&!meta.newPassword)continue;
   values[meta.field]=String(input.value).slice(0,512);
  }
  if(category==='password'&&!values.password){
   // First page of a two-step sign-in: only a user name, no password field at all.
   if(values.username&&!items.some(x=>x.input.type==='password'))ipcRenderer.send('kinan:page-login-username',{origin:origin(),username:values.username});
   continue;
  }
  if(current&&current!==values.password)values.currentPassword=current;
  // A password-only step can omit or lock the account name after a picker selection.
  // A typed name always wins. Do not reuse a selection after the field changes roles.
  const picked=category==='password'&&!change&&edited&&!values.username&&filledLogins.get(box);
  if(picked&&picked.scope===scopeFor(box)&&picked.key===fieldIdentity(box)&&Date.now()-picked.at<300000)
   values.username=picked.username;
  const isGenerated=category==='password'&&!!generated&&generated.origin===origin()&&values.password===generated.value;
  ipcRenderer.send('kinan:page-form-candidate',{category,values,title:document.title,origin:origin(),generated:isGenerated&&!change});
  if(category==='password'&&(!isGenerated||change))watchLoginOutcome(!!change);
 }
}
// Saving a login is offered only after the sign-in looks successful (as Chrome does): the browser keeps the
// offer until the page goes away (it then asks the next page, kinan:page-login-check) or, on a page that signs in
// without loading a new one, until every password box is gone for a whole second. A page that shows the
// password box again (wrong password) never gets the offer.
function loginFormVisible(){
 return [...document.querySelectorAll('input[type="password"]')].some(x=>{
  if(!x.isConnected||!x.getClientRects().length)return false;
  try{const style=getComputedStyle(x);return style.visibility!=='hidden'&&style.display!=='none'}catch{return true}
 });
}
// Change forms often remain visible, or disappear while the server is still checking.
// Only a newly displayed, explicit success message counts in place.
function changeResult(){
 const messages=document.querySelectorAll('[role="status"],[role="alert"],[aria-live],.success,.alert-success,.error,.toast,p,h1,h2,[class*="success" i],[id*="success" i],[id*="message" i]');
 let success='';
 for(const el of messages){
  if(!shown(el)||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
  const text=el.innerText?.trim().replace(/\s+/g,' ')||'';
  if(!text||text.length>300)continue;
  if((/password|كلمة (?:المرور|السر)/i.test(text)||el.matches('[role="alert"],.error'))&&
     /failed|invalid|incorrect|error|not |wrong|فشل|خطأ|غير صحيحة|لم يتم|تعذر/i.test(text))return false;
  if(/\bpassword (?:has been |was |is )?(?:successfully )?(?:changed|updated|reset)\b|(?:changed|updated|reset) (?:your )?password successfully|تم(?:ت)? (?:تغيير|تحديث|إعادة تعيين) كلمة (?:المرور|السر)/i.test(text))success=text;
 }
 return success;
}
let loginWatch=null;
function watchLoginOutcome(change=false){
 clearInterval(loginWatch);let checks=0,gone=0;
 const before=change&&changeResult();
 loginWatch=setInterval(()=>{
  checks++;
  if(change){
   const result=changeResult();
   if(result===false||checks>=40||(result&&result!==before)){
    clearInterval(loginWatch);loginWatch=null;
    ipcRenderer.send('kinan:page-login-outcome',{inPlace:true,changed:!!result&&result!==before});
   }
   return;
  }
  gone=loginFormVisible()?0:gone+1;
  if(gone>=2&&changeResult()===false){
   clearInterval(loginWatch);loginWatch=null;
   ipcRenderer.send('kinan:page-login-outcome',{inPlace:true,failed:true,formPresent:true});return;
  }
  if(gone>=2){clearInterval(loginWatch);loginWatch=null;ipcRenderer.send('kinan:page-login-outcome',{formPresent:false,inPlace:true})}
  else if(checks>=40){clearInterval(loginWatch);loginWatch=null}
 },500);
}
ipcRenderer.on('kinan:page-login-check',(_event,check)=>{
 const answer=()=>setTimeout(()=>{
  const result=changeResult();
  ipcRenderer.send('kinan:page-login-outcome',{formPresent:loginFormVisible(),inPlace:false,check:check?.token||check,changed:!!result,failed:result===false});
 },800);
 if(document.readyState==='complete')answer();else window.addEventListener('load',answer,{once:true});
});
document.addEventListener('pointerdown',event=>{
 if(!event.isTrusted||event.target===offerHost)return;lastGesture=Date.now();
 if(event.target===document.activeElement)requestSuggestions(event.target);
 else closeSuggestions();
},true);
// A password field on a plain-http page: a small "not secure" note under it while it has focus, as Chrome
// shows. The text comes from the main process in the browser's language; it is shown above the field
// when an autofill list sits below it.
let insecureHost=null,insecureInput=null,insecureSerial=0;
function closeInsecureNote(){insecureHost?.remove();insecureHost=null;insecureInput=null}
function insecureLocalHost(){return /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(location.hostname)}
function placeInsecureNote(){
 if(!insecureHost||!insecureInput?.isConnected||document.activeElement!==insecureInput)return closeInsecureNote();
 const r=insecureInput.getBoundingClientRect(),width=Math.min(Math.max(r.width,240),360,innerWidth-16),h=insecureHost.getBoundingClientRect().height||40;
 const below=!offerHost&&r.bottom+4+h<=innerHeight-8;
 Object.assign(insecureHost.style,{left:Math.max(8,Math.min(r.left,innerWidth-width-8))+'px',top:Math.max(8,below?r.bottom+4:r.top-h-4)+'px',width:width+'px'});
}
function askInsecureNote(input){
 if(location.protocol!=='http:'||insecureLocalHost()||!(input instanceof HTMLInputElement)||(input.type||'').toLowerCase()!=='password')return;
 if(insecureInput===input&&insecureHost)return placeInsecureNote();
 closeInsecureNote();insecureInput=input;
 ipcRenderer.send('kinan:page-insecure-password',{requestId:String(++insecureSerial)});
}
ipcRenderer.on('kinan:page-insecure-password-notice',(_event,data)=>{
 if(!insecureInput||data?.requestId!==String(insecureSerial)||document.activeElement!==insecureInput||typeof data.text!=='string')return;
 insecureHost?.remove();
 insecureHost=document.createElement('div');insecureHost.id='kinan-insecure-password';
 Object.assign(insecureHost.style,{position:'fixed',zIndex:'2147483647',display:'block',pointerEvents:'none'});
 const root=insecureHost.attachShadow({mode:'closed'}),style=document.createElement('style'),note=document.createElement('div');
 style.textContent=':host{color-scheme:light dark;font:13px system-ui}.note{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border:1px solid light-dark(#d93025,#f28b82);border-radius:8px;background:light-dark(#fce8e6,#3c2422);color:light-dark(#a50e0e,#f6aea9);box-shadow:0 4px 14px #0003;line-height:1.4}.icon{flex:none;font-weight:700}';
 note.className='note';note.setAttribute('role','alert');note.dir='auto';
 const icon=document.createElement('span');icon.className='icon';icon.textContent='⚠';icon.setAttribute('aria-hidden','true');
 const text=document.createElement('span');text.textContent=data.text.slice(0,240);
 note.append(icon,text);root.append(style,note);document.documentElement.append(insecureHost);placeInsecureNote();
});
document.addEventListener('focusin',event=>{if(event.isTrusted)askInsecureNote(event.target)},true);
document.addEventListener('focusout',event=>{if(event.target===insecureInput)setTimeout(()=>{if(document.activeElement!==insecureInput)closeInsecureNote()},0)},true);
addEventListener('scroll',()=>{if(insecureHost)placeInsecureNote()},true);
addEventListener('resize',()=>{if(insecureHost)placeInsecureNote()});
document.addEventListener('focusin',event=>{
 if(activeOffer&&event.target!==activeOffer.input)closeSuggestions();
 if(event.isTrusted&&Date.now()-lastGesture<1500)requestSuggestions(event.target);
},true);
document.addEventListener('input',event=>{if(event.isTrusted){touched.add(event.target);closeSuggestions()}},true);
// While typing, the field's memory follows what has been typed so far.
document.addEventListener('input',event=>{
 if(!event.isTrusted||!(event.target instanceof HTMLInputElement)||event.isComposing)return;
 const input=event.target;if(!memoryKey(input))return;
 clearTimeout(memoryTimer);memoryTimer=setTimeout(()=>{if(document.activeElement===input)requestHistory(input)},90);
},true);
// Cancel / close never remember, even when the button is a real submit ("إلغاء طلب الإنشاء").
const CANCEL_WORDS=/cancel|close|dismiss|إلغاء|الغاء|إغلاق|اغلاق/i;
document.addEventListener('change',event=>{if(event.isTrusted)noteTyped(event.target)},true);
document.addEventListener('focusout',event=>{if(event.isTrusted)noteTyped(event.target)},true);
document.addEventListener('submit',event=>{
 // A cancel button that happens to be a real submit ("إلغاء طلب الإنشاء") saves nothing.
 const by=event.submitter,words=by?[by.textContent,by.value,by.getAttribute('aria-label')].filter(Boolean).join(' ').slice(0,200):'';
 if(event.isTrusted&&!CANCEL_WORDS.test(words)){captureForm(event.target);rememberFields(event.target)}closeSuggestions()},true);
// Forms sent from script (a Save / Send / Print button with no real submit) are remembered too.
const SEND_WORDS=/save|submit|send|print|issue|create|add|confirm|next|continue|verify|check|search|previous|\bback\b|حفظ|إرسال|ارسال|اعتماد|إصدار|اصدار|طباعة|إضافة|اضافة|تأكيد|إنشاء|انشاء|التالي|متابعة|تحقق|استعلام|بحث|السابق/i;

document.addEventListener('click',event=>{
 if(!event.isTrusted||!(event.target instanceof Element))return;
 const button=event.target.closest('button,input[type="submit"],input[type="button"],[role="button"]');if(!button||button.disabled)return;
 const words=[button.textContent,button.value,button.getAttribute('aria-label'),button.id,button.name].filter(Boolean).join(' ').slice(0,200);
 if(CANCEL_WORDS.test(words)||(button.type!=='submit'&&!SEND_WORDS.test(words)))return;
 const scope=button.form||button.closest('form,[role="form"]');
 if(scope&&button.type!=='submit'&&/\bsave\b|حفظ/i.test(words)&&!scope.querySelector('input[type="password"]'))captureForm(scope);
 rememberFields(scope||document);
},true);
// Shift+Delete removes the highlighted remembered value, as in Chrome.
document.addEventListener('keydown',event=>{
 if(!event.isTrusted||event.key!=='Delete'||!event.shiftKey||!activeOffer?.history||selectedOffer<0||!offerHost?.isConnected)return;
 const value=activeOffer.suggestions?.[selectedOffer]?.label;if(typeof value!=='string')return;
 event.preventDefault();event.stopPropagation();
 ipcRenderer.send('kinan:page-field-history-remove',{key:activeOffer.key,value});
 const rest=activeOffer.suggestions.filter((_x,i)=>i!==selectedOffer);
 offerHost.remove();offerHost=null;offerRoot=null;
 if(rest.length)renderOffer({history:true,suggestions:rest});else closeSuggestions();
},true);
// Many sites sign in from script without a real form submit. Enter in a sign-in field, or a click on a
// sign-in / Next button, counts as the submit (only the sign-in details are read; a real submit that
// follows sends the same data, which the browser recognises and does not offer twice).
const SIGN_IN_WORDS=/sign\s?in|log\s?in|login|continue|next|submit|verify|تسجيل|دخول|متابعة|التالي|استمرار|إرسال|تأكيد/i;
function signInScope(el){return el.form||el.closest('form,[role="form"]')||document}
function captureSignIn(scope){
 const items=fields(scope);
 if(items.some(x=>x.input.type==='password'&&x.input.value)){captureForm(scope,'password');return}
 if(items.some(x=>x.input.type==='password'))return;
 // No password field: a user-name step. A lone email field on a sign-in step counts as the user name.
 const named=items.find(x=>x.meta.field==='username'&&x.input.value)||
  (items.filter(x=>x.input.value&&x.input.type!=='password').length===1?items.find(x=>x.input.value&&x.meta.field==='email'):null);

 // Typed or filled: either way it is the account the next (password) step belongs to. Only a real click or Enter gets here.
 if(named)ipcRenderer.send('kinan:page-login-username',{origin:origin(),username:String(named.input.value).slice(0,512)});
}
document.addEventListener('click',event=>{
 if(!event.isTrusted||!(event.target instanceof Element))return;
 const button=event.target.closest('button,input[type="submit"],input[type="button"],[role="button"]');if(!button||button.disabled)return;
 const words=[button.textContent,button.value,button.getAttribute('aria-label'),button.id,button.name].filter(Boolean).join(' ').slice(0,200);
 if(CANCEL_WORDS.test(words)){
  if(loginWatch){clearInterval(loginWatch);loginWatch=null;ipcRenderer.send('kinan:page-login-outcome',{inPlace:true,changed:false,formPresent:true})}
  return;
 }
 const scope=signInScope(button);
 if(button.type!=='submit'&&!SIGN_IN_WORDS.test(words)){
  if(!/change|update|reset|\bsave\b|تغيير|تحديث|تعديل|حفظ|إعادة تعيين/i.test(words))return;
  if(!/password|كلمة (?:المرور|السر)/i.test(words)&&
     !/^(?:change|update|save(?: changes)?|تغيير|تحديث|تعديل|حفظ(?: التغييرات)?)$/i.test((button.textContent||button.value||button.getAttribute('aria-label')||'').trim()))return;
  if(scope===document&&document.forms.length)return;
  const change=passwordChange(fields(scope));
  if(!change||change.invalid)return;
 }
 captureSignIn(scope);
},true);
document.addEventListener('keydown',event=>{
 if(!event.isTrusted||event.key!=='Enter'||event.isComposing||!(event.target instanceof HTMLInputElement)||!fieldMeta(event.target))return;
 // A picked suggestion takes Enter; any other Enter in a sign-in field counts as signing in.
 if(activeOffer?.suggestions?.length&&offerHost?.isConnected&&selectedOffer>=0)return;
 captureSignIn(signInScope(event.target));
},true);
document.addEventListener('keydown',event=>{
 if(!event.isTrusted||event.defaultPrevented||event.isComposing||event.keyCode===229)return;lastGesture=Date.now();
 if(event.key==='Escape')return closeSuggestions();
 const visible=activeOffer?.suggestions?.length&&offerHost?.isConnected&&activeOffer.input.isConnected&&
   event.target===activeOffer.input&&document.activeElement===activeOffer.input;
 if(!visible){
  if(activeOffer)closeSuggestions();
  if(event.key==='ArrowDown')requestSuggestions(event.target);
  return;
 }
 if(['ArrowDown','ArrowUp'].includes(event.key)){
  event.preventDefault();selectedOffer=selectedOffer<0?(event.key==='ArrowDown'?0:activeOffer.suggestions.length-1):
   (selectedOffer+(event.key==='ArrowDown'?1:-1)+activeOffer.suggestions.length)%activeOffer.suggestions.length;
  offerRoot?.querySelectorAll('button').forEach((b,index)=>{
   b.setAttribute('aria-selected',String(index===selectedOffer));
   if(index===selectedOffer)b.scrollIntoView({block:'nearest',container:'nearest'});
  });
  activeOffer.historyHighlight?.();
 }else if(event.key==='Enter'){
  if(selectedOffer<0){closeSuggestions();return}
  event.preventDefault();pickSuggestion(selectedOffer);
 }
 else if(event.key==='Tab')closeSuggestions();
},true);
document.addEventListener('focusout',event=>{
 if(event.target===activeOffer?.input)closeSuggestions();
},true);
document.addEventListener('compositionstart',closeSuggestions,true);
window.addEventListener('blur',closeSuggestions);
window.addEventListener('pagehide',closeSuggestions);
window.addEventListener('scroll',closeSuggestions,{capture:true,passive:true});
window.addEventListener('resize',closeSuggestions);
// Fill on page load: asked once for the first sign-in form that appears in the first 10 seconds.
// The browser answers only when the option is on, the page is https and exactly one login is saved.
let onloadRequest=null;
function askOnloadFill(){
 if(onloadRequest||window!==window.top)return false;
 const password=[...document.querySelectorAll('input[type="password"]')].find(x=>{const m=fieldMeta(x);return m?.category==='password'&&!m.newPassword&&x.getClientRects().length&&!x.value});
 if(!password)return false;
 onloadRequest={id:'onload-'+(++requestSerial),scope:scopeFor(password)};
 ipcRenderer.send('kinan:page-autofill-onload',{requestId:onloadRequest.id});
 return true;
}
window.addEventListener('DOMContentLoaded',()=>{
 if(askOnloadFill())return;
 // Checked at most every 250 ms, so a busy page is not scanned on every change.
 let queued=false;
 const watcher=new MutationObserver(()=>{if(queued)return;queued=true;setTimeout(()=>{queued=false;if(askOnloadFill())watcher.disconnect()},250)});
 watcher.observe(document.documentElement,{subtree:true,childList:true});
 setTimeout(()=>watcher.disconnect(),10000);
});
ipcRenderer.on('kinan:page-autofill-onload-data',(_event,data)=>{
 const request=onloadRequest;if(!request||data?.requestId!==request.id)return;
 for(const {input,meta} of fields(request.scope)){
  // Never over what the user already typed, never into new-password fields.
  if(meta.category!=='password'||meta.newPassword||meta.confirmation||input.value||data.values?.[meta.field]==null)continue;
  rememberLoginField(input,meta,data.values);
  setFieldValue(input,String(data.values[meta.field]));
 }
});
// Blocking turned back on: ask again even for an unchanged page (the last answer came while it was off).
ipcRenderer.on('kinan:page-adblock-state',(_event,data)=>{if(typeof data?.css==='string')filterCSS=data.css;void setAdBlockVisuals(data?.enabled!==false);if(data?.enabled!==false&&typeof data?.css!=='string'){lastCosmeticTokens='';requestCosmetics()}});
// Pages that keep adding content (infinite scroll, live feeds) would rescan up to 6000 elements every 400 ms; the
// wait doubles up to 4 s while changes keep coming and drops back after 10 s of quiet. Hidden tabs wait until shown.
let filterRequestTimer,lastCosmeticTokens='',cosmeticDelay=400,lastCosmeticScan=0;
function requestCosmetics(){
 if(!adEnabled||filterRequestTimer)return;
 if(document.hidden){document.addEventListener('visibilitychange',requestCosmetics,{once:true});return}
 cosmeticDelay=Date.now()-lastCosmeticScan>10000?400:Math.min(4000,cosmeticDelay*2);
 filterRequestTimer=setTimeout(()=>{
  filterRequestTimer=null;if(!adEnabled)return;lastCosmeticScan=Date.now();const classes=new Set(),ids=new Set();let seen=0;
  for(const el of document.querySelectorAll('[id],[class]')){if(++seen>6000)break;if(el.id)ids.add(el.id);for(const c of el.classList)classes.add(c)}
  const tokens={classes:[...classes].sort().slice(0,4000),ids:[...ids].sort().slice(0,4000)},fingerprint=JSON.stringify(tokens);
  if(fingerprint===lastCosmeticTokens)return;lastCosmeticTokens=fingerprint;
  ipcRenderer.send('kinan:page-adblock-request',tokens);
 },cosmeticDelay);
}
// The watcher for new page content sleeps once the page has been quiet for a while, so a settled page pays
// nothing for its own DOM changes (benchmarks and busy apps make thousands a second). While it sleeps a light
// check every 2 s compares the number of elements; a clear change, an in-page navigation (history API,
// popstate, hashchange, Navigation API) or the tab being shown again wakes it and asks for filters at once.
const COSMETIC_QUIET_MS=8000,COSMETIC_SLEEP_CHECK_MS=2000;
let cosmeticWatcher=null,cosmeticAwake=false,cosmeticQuietTimer=null,cosmeticSleepTimer=null,cosmeticSleepCount=0;
const pageElements=document.getElementsByTagName('*');
function cosmeticQuietSoon(){clearTimeout(cosmeticQuietTimer);cosmeticQuietTimer=setTimeout(sleepCosmeticWatcher,COSMETIC_QUIET_MS)}
function wakeCosmeticWatcher(){
 clearTimeout(cosmeticSleepTimer);cosmeticSleepTimer=null;
 if(!cosmeticAwake&&cosmeticWatcher&&document.documentElement){cosmeticWatcher.observe(document.documentElement,{childList:true,subtree:true});cosmeticAwake=true}
 cosmeticQuietSoon();
}
function sleepCosmeticWatcher(){
 if(!cosmeticAwake)return;
 cosmeticWatcher.disconnect();cosmeticAwake=false;cosmeticSleepCount=pageElements.length;
 const check=()=>{
  cosmeticSleepTimer=null;
  if(cosmeticAwake)return;
  const count=pageElements.length;
  if(count!==cosmeticSleepCount){wakeCosmeticWatcher();requestCosmetics();return}
  cosmeticSleepTimer=setTimeout(check,COSMETIC_SLEEP_CHECK_MS);
 };
 cosmeticSleepTimer=setTimeout(check,COSMETIC_SLEEP_CHECK_MS);
}
function cosmeticPageChanged(){wakeCosmeticWatcher();requestCosmetics()}
window.addEventListener('DOMContentLoaded',()=>{
 requestCosmetics();
 cosmeticWatcher=new MutationObserver(records=>{
  if(records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&n.id!=='kinan-adblock-style'))){requestCosmetics();cosmeticQuietSoon()}
 });
 wakeCosmeticWatcher();
 for(const type of ['popstate','hashchange'])window.addEventListener(type,cosmeticPageChanged);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)cosmeticPageChanged()});
 try{for(const type of ['navigatesuccess','currententrychange'])window.navigation?.addEventListener(type,cosmeticPageChanged)}catch{}
},{once:true});
window.addEventListener('DOMContentLoaded',()=>{
  // Electron has no built-in Ctrl+wheel zoom for embedded pages.
  window.addEventListener('wheel',event=>{
    if(!event.isTrusted||!event.ctrlKey||!event.deltaY)return;
    event.preventDefault();
    ipcRenderer.send('kinan:page-zoom-wheel',{direction:event.deltaY<0?1:-1});
  },{capture:true,passive:false});
  const reportFullscreen=()=>ipcRenderer.send('kinan:page-fullscreen',{active:!!document.fullscreenElement});
  document.addEventListener('fullscreenchange',reportFullscreen);
  window.addEventListener('pageshow',reportFullscreen);
  // Use the website's player first; only supply double-click fullscreen when
  // that player did not already handle it. No simulated gesture or auto-play.
  document.addEventListener('dblclick',event=>{
    const video=event.target instanceof Element?event.target.closest('video'):null;
    if(!video||!video.controls||video.closest('#movie_player,.video-js,.plyr,.jwplayer')||event.defaultPrevented||!event.isTrusted)return;
    if(document.fullscreenElement){void document.exitFullscreen().catch(()=>{});return}
    if(video.requestFullscreen)void video.requestFullscreen().catch(()=>{});
  });
  ipcRenderer.send('kinan:page-adblock-request');
});



// KINAN internal video add-on. No untrusted website script has access to IPC.
// Scope is the top-level YouTube watch page, not arbitrary embedded players.
if(window.top===window&&/^(?:www\.|m\.)?youtube\.com$/i.test(location.hostname)){
  (()=>{
    const ID=/^[A-Za-z0-9_-]{11}$/;
    const CATEGORY_COLORS={
      sponsor:'#e3a044',intro:'#a27dcb',outro:'#7c8dcf',selfpromo:'#d98b5e',
      interaction:'#4d9dce',preview:'#8c78bb',hook:'#ac76aa',filler:'#a2a2a2',
      music_offtopic:'#b5a16c',poi_highlight:'#36a08a'
    };
    let videoId='',video=null,segments=[],settings=null,manualReturn=false,language='ar';
    let noticeTimer=0,notice=null,markerRoot=null,knownChannel='',categoryLabels={};
    let requestPending=false,requestStarted=0,retryAt=0,failures=0,lastScan=0,requestToken=0,navigationTimer=null,scanning=false;
    const handled=new Set(),offered=new Set();
    const currentId=()=>{try{
      const u=new URL(location.href);
      const id=u.pathname==='/watch'?u.searchParams.get('v')||'':'';
      return ID.test(id)?id:'';
    }catch{return ''}};
    const identifyChannel=()=>{
      const meta=document.querySelector('meta[itemprop="channelId"]');
      const direct=meta?.content||document.querySelector('#owner a[href*="/channel/UC"],ytd-video-owner-renderer a[href*="/channel/UC"]')?.getAttribute('href')||'';
      const found=String(direct).match(/UC[A-Za-z0-9_-]{22}/);
      return found?found[0]:'';
    };
    function currentVideo(){
      const list=[...document.querySelectorAll('video.html5-main-video')];
      return list.find(v=>v.readyState>=1)||list[0]||null;
    }
    function removeNotice(){
      clearTimeout(noticeTimer);
      if(notice){notice.remove();notice=null}
    }
    function clearMarkers(){if(markerRoot){markerRoot.remove();markerRoot=null}}
    function markerPositions(){
      clearMarkers();
      if(!settings?.enabled||!settings?.markers||!segments.length)return;
      const bar=document.querySelector('.ytp-progress-bar-container');
      const v=currentVideo();
      const duration=v?.duration;
      if(!bar||!Number.isFinite(duration)||duration<=0)return;
      const layer=document.createElement('div');
      layer.id='kinan-video-markers';
      layer.style.cssText='position:absolute;inset:0;z-index:1;pointer-events:none;overflow:hidden;';
      for(const segment of segments){
        const [start,end]=segment.segment;
        if(start>=duration)continue;
        const mark=document.createElement('span');
        mark.style.cssText='position:absolute;top:0;bottom:0;opacity:.9;pointer-events:none;';
        mark.style.left=Math.max(0,start/duration*100)+'%';
        mark.style.width=Math.max(.25,Math.min(end,duration)/duration*100-start/duration*100)+'%';
        mark.style.background=CATEGORY_COLORS[segment.category]||'#e3a044';
        layer.append(mark);
      }
      bar.append(layer);markerRoot=layer;
    }
    function showNotice(segment,skipped=false){
      if(!settings?.enabled||(!settings.notify&&skipped))return;
      const target=document.querySelector('#movie_player .html5-video-player')||document.querySelector('#movie_player');
      if(!target)return;
      removeNotice();
      const id=segment.UUID||segment.category+':'+segment.segment.join(':');
      const box=document.createElement('div');
      box.id='kinan-video-skip-notice';
      box.style.cssText='position:absolute;right:14px;bottom:68px;z-index:1000;display:flex;gap:8px;align-items:center;max-width:75%;background:rgba(22,24,28,.92);color:white;border:1px solid rgba(255,255,255,.18);padding:9px 12px;border-radius:10px;font:12px system-ui,sans-serif;direction:rtl;box-shadow:0 3px 16px rgba(0,0,0,.25);';
      const message=document.createElement('span');
      const label=categoryLabels[segment.category]||segment.category;
      message.textContent=language==='en'?(skipped?'Skipped segment · '+label:'Skip segment · '+label):(skipped?'تم تخطي مقطع · '+label:'مقطع قابل للتخطي · '+label);
      const action=document.createElement('button');
      action.type='button';
      action.textContent=skipped?(language==='en'?'Undo':'تراجع'):(language==='en'?'Skip':'تخطي');
      action.style.cssText='border:1px solid #aaa;background:transparent;color:#fff;border-radius:6px;padding:5px 8px;cursor:pointer;';
      action.addEventListener('click',()=>{
        const v=currentVideo();if(v){
          if(skipped){manualReturn=true;v.currentTime=Math.max(0,segment.segment[0]);}
          else{
            handled.add(id);v.currentTime=Math.min(v.duration||Infinity,segment.segment[1]+.05);
            ipcRenderer.send('kinan:page-video-skipped',{videoId,key:id,seconds:segment.segment[1]-segment.segment[0]});
          }
        }
        removeNotice();
      });
      box.append(message,action);target.append(box);notice=box;
      noticeTimer=setTimeout(removeNotice,(settings.notificationSeconds||4)*1000);
    }
    function seekIfNeeded(){
      const v=currentVideo();
      if(!v||!videoId||!settings?.enabled||v.paused||v.seeking||v.playbackRate===0||v.closest('.ad-showing')||document.querySelector('.ad-showing'))return;
      const t=v.currentTime;if(!Number.isFinite(t)||!Number.isFinite(v.duration)||v.duration<=0||!Number.isFinite(t))return;
      if(manualReturn){
        if(!segments.some(s=>t>=s.segment[0]-.2&&t<s.segment[1]+.2))manualReturn=false;
        else return;
      }
      // An automatic segment wins over a manual one that overlaps it; the offer waits for a moment with nothing to skip.
      let offer=null;
      for(const segment of segments){
        const [start,end]=segment.segment,id=segment.UUID||segment.category+':'+segment.segment.join(':');
        if(t<start||t>=end||handled.has(id))continue;
        const mode=settings.modes?.[segment.category]||'off';
        if(mode==='off'||mode==='marker'||segment.actionType==='poi')continue;
        if(mode==='auto'&&segment.actionType!=='poi'){
          handled.add(id);v.currentTime=Math.min(v.duration,end+.05);
          ipcRenderer.send('kinan:page-video-skipped',{videoId,key:id,seconds:end-start});
          showNotice(segment,true);
          return;
        }else if(mode==='manual'&&!offer&&!offered.has(id))offer={segment,id};
      }
      if(offer){offered.add(offer.id);showNotice(offer.segment,false)}
    }
    function syncVideo(){
      const v=currentVideo();
      if(v===video)return;
      if(video){video.removeEventListener('timeupdate',seekIfNeeded);video.removeEventListener('loadedmetadata',markerPositions);}
      video=v;
      if(video){
        video.addEventListener('timeupdate',seekIfNeeded,{passive:true});
        video.addEventListener('loadedmetadata',markerPositions);
        markerPositions();
      }
    }
    function request(force=false){
      const id=currentId(),channel=identifyChannel(),changed=id!==videoId||channel!==knownChannel,now=Date.now();
      if(changed){
        videoId=id;knownChannel=channel;segments=[];handled.clear();offered.clear();
        manualReturn=false;removeNotice();clearMarkers();requestPending=false;retryAt=0;failures=0;
      }else if(!force){
        if(requestPending&&now-requestStarted<10000)return;
        if(!requestPending&&(!retryAt||now<retryAt))return;
      }
      if(!id||settings?.enabled===false)return;
      requestPending=true;requestStarted=now;retryAt=0;
      ipcRenderer.send('kinan:page-video-request',{videoId:id,channelId:channel,requestToken:++requestToken});
    }
    function rescan(){syncVideo();request();if(settings?.markers&&(!markerRoot||!markerRoot.isConnected))markerPositions();}
    ipcRenderer.on('kinan:video-skip-data',(_event,payload)=>{
      if(!payload||payload.videoId!==currentId()||(Number.isSafeInteger(payload.requestToken)&&payload.requestToken!==requestToken)||settings?.enabled===false)return;
      settings=payload.settings||settings;language=payload.language==='en'?'en':'ar';categoryLabels=payload.labels||categoryLabels;
      if(settings?.enabled===false){stopScanning();return}
      if(payload.status==='loading')return;
      requestPending=false;
      if(payload.error){failures++;retryAt=Date.now()+Math.min(60000,2000*2**Math.min(5,failures-1))}
      else{failures=0;retryAt=0}
      segments=Array.isArray(payload.segments)?payload.segments.filter(s=>Array.isArray(s.segment)&&s.segment.length===2):[];
      handled.clear();offered.clear();removeNotice();markerPositions();seekIfNeeded();
    });
    ipcRenderer.on('kinan:video-skip-config',(_event,payload)=>{
      settings=payload?.settings||null;language=payload?.language==='en'?'en':'ar';stopScanning();
      if(settings?.enabled)startScanning();
    });
    ipcRenderer.on('kinan:video-skip-jump',(_event,payload)=>{
      if(!settings?.enabled||payload?.videoId!==currentId()||!Number.isFinite(payload.time))return;
      const v=currentVideo();if(!v||!Number.isFinite(v.duration)||v.duration<=0)return;
      manualReturn=true;v.currentTime=Math.max(0,Math.min(v.duration,payload.time));
      const selected=segments.find(item=>(item.UUID||item.category+':'+item.segment.join(':'))===payload.key);
      if(selected&&selected.actionType!=='poi'){
        handled.add(payload.key);
        ipcRenderer.send('kinan:page-video-skipped',{videoId,key:payload.key,seconds:selected.segment[1]-selected.segment[0]});
      }
    });
    function onNavigate(){clearTimeout(navigationTimer);navigationTimer=setTimeout(()=>{navigationTimer=null;if(scanning)rescan()},200)}
    function onMetadata(event){if(event.target?.matches?.('video.html5-main-video'))rescan()}
    // Scans run on play and, while the video plays, at most every 1.5 s (timeupdate): no timer, so nothing runs for a
    // paused, hidden or video-less page.
    function onPlay(event){if(event.target?.matches?.('video.html5-main-video')){lastScan=Date.now();rescan()}}
    function onTime(event){const now=Date.now();if(now-lastScan>=1500&&event.target?.matches?.('video.html5-main-video')){lastScan=now;rescan()}}
    function onOnline(){request(true)}
    function stopScanning(){
      scanning=false;requestToken++;requestPending=false;retryAt=0;videoId='';segments=[];
      clearTimeout(navigationTimer);navigationTimer=null;
      window.removeEventListener('yt-navigate-finish',onNavigate);window.removeEventListener('popstate',rescan);window.removeEventListener('online',onOnline);
      document.removeEventListener('loadedmetadata',onMetadata,true);document.removeEventListener('play',onPlay,true);document.removeEventListener('timeupdate',onTime,true);
      if(video){video.removeEventListener('timeupdate',seekIfNeeded);video.removeEventListener('loadedmetadata',markerPositions)}
      video=null;handled.clear();offered.clear();removeNotice();clearMarkers();
    }
    function startScanning(){
      if(scanning||settings?.enabled===false)return;scanning=true;
      window.addEventListener('yt-navigate-finish',onNavigate);window.addEventListener('popstate',rescan);window.addEventListener('online',onOnline);
      document.addEventListener('loadedmetadata',onMetadata,true);document.addEventListener('play',onPlay,true);document.addEventListener('timeupdate',onTime,true);
      rescan();
    }
    // Control IPC remains installed to support re-enable and the back/forward cache.
    window.addEventListener('pagehide',stopScanning);
    window.addEventListener('pageshow',event=>{if(event.persisted)startScanning()});
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startScanning,{once:true});
    else startScanning();
  })();
}
// A player or other iframe that failed to load (no such site, refused connection, a site that forbids being shown
// in a frame) shows a readable note over its area instead of a black box. The browser names the frame's address
// (or the address of the page's own iframe that holds it) and the reason, in the browser's language.
const failedFrames=new WeakMap();
function placeFrameNote(frame,host){
 if(!frame.isConnected||!host.isConnected){host.remove();return false}
 const r=frame.getBoundingClientRect();
 if(r.width<40||r.height<30){host.style.display='none';return true}
 Object.assign(host.style,{display:'block',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
 return true;
}
ipcRenderer.on('kinan:page-frame-failed',(_event,data)=>{
 if(!data||typeof data.title!=='string')return;
 const wanted=[data.frameUrl,data.url].filter(x=>typeof x==='string'&&/^https?:/.test(x));if(!wanted.length)return;
 const same=(a,b)=>{try{const x=new URL(a,location.href),y=new URL(b);return x.href===y.href||(x.origin===y.origin&&x.pathname===y.pathname)}catch{return false}};
 const sameOrigin=(a,b)=>{try{return new URL(a,location.href).origin===new URL(b).origin}catch{return false}};
 // Players and other large embeds only: a failed ad slot or tracking frame is left as it is.
 const sized=f=>{const r=f.getBoundingClientRect();return r.width>=400&&r.height>=225};
 const player=f=>f.hasAttribute('allowfullscreen')||f.hasAttribute('webkitallowfullscreen')||/fullscreen/i.test(f.getAttribute('allow')||'')||sized(f);
 const frames=[...document.querySelectorAll('iframe,frame')].filter(f=>!failedFrames.has(f)&&player(f));
 const frame=frames.find(f=>wanted.some(u=>same(f.src,u)))||frames.find(f=>wanted.some(u=>sameOrigin(f.src,u)));
 if(!frame)return;
 const host=document.createElement('div');host.setAttribute('data-kinan-frame-note','');
 Object.assign(host.style,{position:'fixed',zIndex:'2147483646',pointerEvents:'none',display:'none'});
 const root=host.attachShadow({mode:'closed'}),style=document.createElement('style'),box=document.createElement('div');
 style.textContent=':host{color-scheme:light dark;font:14px system-ui}.wrap{box-sizing:border-box;width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:12px;background:#1b1d22;color:#f3f4f6}.card{max-width:min(440px,100%);display:flex;flex-direction:column;gap:6px;text-align:center;line-height:1.45;pointer-events:auto}.title{font-weight:700;font-size:15px}.detail{opacity:.82;font-size:13px;overflow-wrap:anywhere}.close{align-self:center;margin-top:6px;font:inherit;font-size:12px;padding:4px 12px;border-radius:999px;border:1px solid #ffffff55;background:transparent;color:inherit;cursor:pointer}';
 box.className='wrap';box.setAttribute('role','status');box.dir='auto';
 const card=document.createElement('div');card.className='card';
 const title=document.createElement('div');title.className='title';title.textContent=data.title.slice(0,160);
 const detail=document.createElement('div');detail.className='detail';detail.textContent=String(data.detail||'').slice(0,300);
 const close=document.createElement('button');close.type='button';close.className='close';close.textContent=String(data.close||'×').slice(0,40);
 close.addEventListener('click',event=>{if(event.isTrusted){host.remove()}});
 card.append(title,detail,close);box.append(card);root.append(style,box);document.documentElement.append(host);
 failedFrames.set(frame,host);
 let timer=0;
 const follow=()=>{if(!placeFrameNote(frame,host)){clearInterval(timer);removeEventListener('scroll',follow,true);removeEventListener('resize',follow)}};
 addEventListener('scroll',follow,{capture:true,passive:true});addEventListener('resize',follow);timer=setInterval(follow,700);follow();
});
/* site-style-selector:start */
// A selector that still points at the same element after a reload: an id or a fixed data- attribute first, then one
// to three stable class names, then the shortest ancestor path. Generated names (css-1x2y3z, jsx-9f8e7d, long
// hashes) and state classes (active, open, selected) are skipped: they change between visits. Kept DOM-free so
// scripts/site-styles-qa.js tests this same function against a fixed document.
function buildSiteStyleSelector(node,api){
 const out={selector:'',count:0};
 if(!node||!api||typeof api.count!=='function')return out;
 const count=selector=>{try{const value=api.count(selector);return Number.isFinite(value)?Math.max(0,value):0}catch{return 0}};
 const escapeToken=value=>String(value).replace(/[^\w-]/g,ch=>'\\'+ch);
 const GENERATED=/^(?:css|sc|jsx|svelte|emotion|styled|jss|makeStyles|Mui|Radix|tw)-/i;
 const HASH=/[a-f0-9]{10,}/i;
 const STATE=/^(?:active|selected|open|opened|show|shown|visible|hidden|hide|hover|focus|focused|disabled|is-[\w-]+|has-[\w-]+)$/i;
 const looksGenerated=value=>GENERATED.test(value)||HASH.test(value)||/\d{4,}/.test(value);
 const stableClass=value=>typeof value==='string'&&/^[A-Za-z_][\w-]{0,59}$/.test(value)&&!STATE.test(value)&&!looksGenerated(value)&&!/__[A-Za-z0-9]{5,}$/.test(value);
 const stableId=value=>typeof value==='string'&&/^[A-Za-z][\w-]{0,59}$/.test(value)&&!looksGenerated(value);
 const safeAttrValue=value=>typeof value==='string'&&value.length>0&&value.length<=64&&!(/[\n\r"'\\]/.test(value))&&!looksGenerated(value);
 const DATA_ORDER=['data-testid','data-test-id','data-test','data-qa','data-cy','data-id','data-name','data-component','data-role','data-type'];
 const infoOf=item=>{
  if(!item)return null;
  const raw=api.info(item)||{};
  return{tag:String(raw.tag||'').toLowerCase(),id:String(raw.id||''),classes:Array.isArray(raw.classes)?raw.classes:[],
   attrs:Array.isArray(raw.attrs)?raw.attrs:[]};
 };
 const dataAttr=info=>{
  const list=info.attrs.filter(pair=>Array.isArray(pair)&&typeof pair[0]==='string');
  const preferred=DATA_ORDER.map(name=>list.find(pair=>pair[0]===name)).find(Boolean);
  const other=list.find(pair=>/^data-[a-z][\w-]*$/.test(pair[0])&&safeAttrValue(pair[1]));
  const chosen=preferred&&safeAttrValue(preferred[1])?preferred:(other||null);
  return chosen?{name:chosen[0],value:chosen[1]}:null;
 };
 const classesOf=info=>info.classes.filter(stableClass).slice(0,3);
 const segment=info=>{
  if(!info||!info.tag||info.tag==='html'||info.tag==='body')return '';
  if(info.id&&stableId(info.id))return '#'+escapeToken(info.id);
  const data=dataAttr(info);
  if(data)return info.tag+'['+data.name+'="'+data.value+'"]';
  const classes=classesOf(info);
  return info.tag+(classes.length?'.'+classes.map(escapeToken).join('.'):'');
 };
 const unique=selector=>{
  if(!selector||selector.length>300)return 0;
  const found=count(selector);
  return found===1?1:0;
 };
 const start=infoOf(node);if(!start||!start.tag)return out;
 if(start.id&&stableId(start.id)){const selector='#'+escapeToken(start.id);if(unique(selector)){out.selector=selector;out.count=1;return out}}
 const data=dataAttr(start);
 if(data){const selector=start.tag+'['+data.name+'="'+data.value+'"]';if(unique(selector)){out.selector=selector;out.count=1;return out}}
 const classes=classesOf(start);
 for(const size of [3,2,1]){
  if(classes.length<size)continue;
  const selector=start.tag+'.'+classes.slice(0,size).map(escapeToken).join('.');
  if(unique(selector)){out.selector=selector;out.count=1;return out}
 }
 // The ancestor path (highest first), at most four levels. :nth-of-type is the last resort and appears twice at
 // most: a long list of them is a selector that breaks on the next change of the page.
 const chain=[];
 for(let depth=0;depth<4;depth++){
  const current=depth===0?node:chain.length?api.parent(chain[chain.length-1].node):null;
  const info=infoOf(current);if(!info||!info.tag||info.tag==='html'||info.tag==='body')break;
  const part=segment(info);if(!part)break;
  chain.push({node:current,part});
 }
 // :nth-of-type counts siblings of the same tag, never every sibling: a button between two divs must not move
 // the div's position, or the saved selector would point at a different element on the next visit.
 const tagOf=item=>String((infoOf(item)||{}).tag||'');
 const childIndex=item=>{
  const parent=api.parent(item);if(!parent||!parent.children)return 0;
  const tag=tagOf(item);
  const siblings=Array.prototype.filter.call(parent.children,node=>tagOf(node)===tag);
  const index=siblings.indexOf(item);
  return index>=0&&index<12?index+1:0;
 };
 const pathOf=levels=>levels.slice().reverse().map(entry=>{
  const index=entry.nth?childIndex(entry.node):0;
  return entry.part+(index?':nth-of-type('+index+')':'');
 }).join(' > ');
 const use=selector=>{out.selector=selector;out.count=1;return out};
 for(let length=1;length<=chain.length;length++){
  const plain=pathOf(chain.slice(0,length));
  if(unique(plain))return use(plain);
 }
 if(childIndex(chain[0]?.node)){
  for(let length=1;length<=chain.length;length++){
   const levels=chain.slice(0,length).map((entry,index)=>({...entry,nth:index===0}));
   const selector=pathOf(levels);
   if(unique(selector))return use(selector);
  }
 }
 if(childIndex(chain[0]?.node)){
  for(let ancestor=1;ancestor<chain.length;ancestor++){
   if(!childIndex(chain[ancestor].node))continue;
   for(let length=ancestor+1;length<=chain.length;length++){
    const levels=chain.slice(0,length).map((entry,index)=>({...entry,nth:index===0||index===ancestor}));
    const selector=pathOf(levels);
    if(unique(selector))return use(selector);
   }
  }
 }
 const fallback=pathOf(chain.slice());
 if(fallback&&fallback.length<=300&&count(fallback)>0){out.selector=fallback;out.count=count(fallback)}
 return out;
}
/* site-style-selector:end */
// The picker «اختيار عنصر»: hovering draws a box and the element's short name; a click reports the selector and the
// page is left exactly as it was. Nothing here edits the page: the box, the label and the crosshair cursor are KINAN's
// own nodes and are removed when picking ends (Esc, a click, or a new page).
let stylePicking=false,stylePickNode=null,stylePickHost=null,stylePickBox=null,stylePickLabel=null,stylePickCursor=null;
function styleNodeInfo(node){
 if(!node||node.nodeType!==1)return null;
 const attrs=[];for(const attr of node.attributes||[])attrs.push([attr.name,attr.value]);
 return{tag:String(node.tagName||'').toLowerCase(),id:node.id||'',classes:Array.from(node.classList||[]),attrs};
}
const styleSelectorApi={info:styleNodeInfo,parent:node=>node.parentElement||null,count:selector=>document.querySelectorAll(selector).length};
function stylePickMount(){
 if(stylePickHost&&stylePickHost.isConnected)return true;
 try{
  const host=document.createElement('div');host.setAttribute('data-kinan-style-picker','');
  host.style.cssText='position:fixed;inset:0;z-index:2147483647;pointer-events:none;contain:layout style';
  const root=host.attachShadow({mode:'closed'});
  const box=document.createElement('div');
  box.style.cssText='position:fixed;left:0;top:0;width:0;height:0;box-sizing:border-box;border:2px solid #3b82f6;background:rgba(59,130,246,.14);border-radius:4px;pointer-events:none;display:none';
  const label=document.createElement('div');
  label.style.cssText='position:fixed;left:0;top:0;max-width:70vw;padding:3px 8px;border-radius:6px;background:#16181d;color:#f2f3f5;font:500 12px/1.5 system-ui,sans-serif;direction:ltr;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;display:none';
  root.append(box,label);document.documentElement.append(host);
  stylePickHost=host;stylePickBox=box;stylePickLabel=label;
  const cursor=document.createElement('style');cursor.setAttribute('data-kinan-style-cursor','');
  cursor.textContent='*,*::before,*::after{cursor:crosshair !important}';
  (document.head||document.documentElement).append(cursor);stylePickCursor=cursor;
  return true;
 }catch{return false}
}
function stylePickPlace(node){
 if(!node||!stylePickBox)return;
 const rect=node.getBoundingClientRect();
 stylePickBox.style.display='block';
 stylePickBox.style.left=Math.max(0,rect.left)+'px';
 stylePickBox.style.top=Math.max(0,rect.top)+'px';
 stylePickBox.style.width=Math.max(0,rect.width)+'px';
 stylePickBox.style.height=Math.max(0,rect.height)+'px';
 const info=styleNodeInfo(node);
 if(!info||!stylePickLabel)return;
 let name=info.tag;
 if(info.id)name+='#'+info.id;
 else if(info.classes.length)name+='.'+info.classes.slice(0,2).join('.');
 if(name.length>70)name=name.slice(0,67)+'…';
 stylePickLabel.textContent=name;stylePickLabel.style.display='block';
 const above=rect.top>34;
 stylePickLabel.style.top=(above?rect.top-30:rect.bottom+6)+'px';
 stylePickLabel.style.left=Math.max(4,Math.min(innerWidth-260,rect.left))+'px';
}
function stylePickOff(){
 if(!stylePicking)return;
 stylePicking=false;stylePickNode=null;
 window.removeEventListener('pointermove',stylePickMove,true);
 window.removeEventListener('click',stylePickClick,true);
 window.removeEventListener('keydown',stylePickKey,true);
 window.removeEventListener('scroll',stylePickPlaceCurrent,true);
 if(stylePickCursor){stylePickCursor.remove();stylePickCursor=null}
 if(stylePickHost){stylePickHost.remove();stylePickHost=null;stylePickBox=null;stylePickLabel=null}
}
function stylePickMove(event){
 if(!stylePicking||!event.isTrusted)return;
 const node=event.target;
 if(!node||node.nodeType!==1||node.closest?.('[data-kinan-style-picker]'))return;
 stylePickNode=node;stylePickPlace(node);
}
function stylePickPlaceCurrent(){if(stylePicking&&stylePickNode)stylePickPlace(stylePickNode)}
function stylePickKey(event){
 if(!stylePicking||event.key!=='Escape')return;
 event.preventDefault();event.stopImmediatePropagation();
 stylePickOff();
 try{ipcRenderer.send('kinan:page-site-style-picked',{cancelled:true})}catch{}
}
function stylePickClick(event){
 if(!stylePicking)return;
 event.preventDefault();event.stopImmediatePropagation();event.stopPropagation();
 const node=stylePickNode||event.target;
 const result=node&&node.nodeType===1?buildSiteStyleSelector(node,styleSelectorApi):{selector:'',count:0};
 const info=node&&node.nodeType===1?styleNodeInfo(node):null;
 stylePickOff();
 try{ipcRenderer.send('kinan:page-site-style-picked',{cancelled:false,selector:result.selector,count:result.count,
  tag:info?info.tag:'',label:info?(info.tag+(info.id?'#'+info.id:'')):''})}catch{}
}
ipcRenderer.on('kinan:site-style-pick',()=>{
 if(stylePicking)return;
 if(!stylePickMount())return;
 stylePicking=true;
 window.addEventListener('pointermove',stylePickMove,true);
 window.addEventListener('click',stylePickClick,true);
 window.addEventListener('keydown',stylePickKey,true);
 window.addEventListener('scroll',stylePickPlaceCurrent,true);
});
ipcRenderer.on('kinan:site-style-pick-cancel',()=>stylePickOff());
// How many elements a saved selector still matches: the settings list marks a rule that no longer matches.
ipcRenderer.on('kinan:site-style-measure',(_event,data)=>{
 if(!data||typeof data.selector!=='string'||data.selector.length>300)return;
 let matched=0;try{matched=document.querySelectorAll(data.selector).length}catch{}
 try{ipcRenderer.send('kinan:page-site-style-count',{selector:data.selector,count:matched})}catch{}
});
}
