'use strict';
// Page media panel (لوحة وسائط الصفحة): the pure helpers behind the panel — what the page itself lists
// (images, videos, links), which reverse-image-search engines accept an image address as a parameter,
// and how a clip range cuts a segmented stream. No Electron here, so scripts/media-panel-qa.js can
// check every rule in plain Node. The panel itself lives in ui/media-panel.js; its channels in
// electron/media-panel-ipc.js, on top of the existing media saving (page-actions.js, media-download.js).

// Reverse image search by address only: the image link is the one thing sent, and only to the engine
// the person picks. These three accept the address as a URL parameter (verified 2026-12-11); Bing's
// old q=imgurl: link now redirects to the Bing Images home page, so it is not offered.
const REVERSE_ENGINES=[
 {id:'google',name:'Google Lens',build:url=>'https://lens.google.com/uploadbyurl?url='+encodeURIComponent(url)},
 {id:'yandex',name:'Yandex',build:url=>'https://yandex.com/images/search?rpt=imageview&url='+encodeURIComponent(url)},
 {id:'tineye',name:'TinEye',build:url=>'https://tineye.com/search?url='+encodeURIComponent(url)}
];
const webURL=value=>{try{const u=new URL(String(value||''));return['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:''}catch{return ''}};
function reverseSearchUrl(engineId,imageUrl){
 const engine=REVERSE_ENGINES.find(x=>x.id===engineId),url=webURL(imageUrl);
 return engine&&url?engine.build(url):'';
}

// A clip range in seconds, as the panel's start/end fields send it. Anything else is refused whole.
function cleanClip(raw){
 const start=Number(raw?.start),end=Number(raw?.end);
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>24*3600||end-start<0.2)return null;
 return{start,end};
}
// The segments of a stream plan that overlap the clip range. Cutting happens on segment boundaries
// (no re-encoding is bundled), so the saved clip can start up to one segment early and end up to one
// segment late. A plan whose segment durations are unknown cannot be cut honestly: refused, not guessed.
function clipSegments(segments,clip){
 if(!clip)return segments;
 let at=0;const kept=[];
 for(const segment of segments||[]){
  const duration=Number(segment?.duration);
  if(!(duration>0))throw Error('media-clip-unsupported');
  if(at<clip.end&&at+duration>clip.start)kept.push(segment);
  at+=duration;
 }
 if(!kept.length)throw Error('media-clip-empty');
 return kept;
}
const clipPlan=(plan,clip)=>clip?{...plan,segments:clipSegments(plan.segments,clip)}:plan;

// What the panel asks the page for, in the page's own document (main frame). Read-only: it lists what
// is already there and changes nothing. Addresses come back absolute; caps keep a huge page bounded.
const EXTRACT_SCRIPT=`(()=>{
 const cap=(list,n)=>list.slice(0,n);
 const images=[],seenImage=new Set();
 const addImage=(url,alt,width,height)=>{url=String(url||'');if(!url||seenImage.has(url)||images.length>=200)return;seenImage.add(url);
  images.push({url,alt:String(alt||'').slice(0,200),width:Math.round(width)||0,height:Math.round(height)||0})};
 // A picture not drawn yet (lazy, below the fold) whose only address is in srcset is listed by its first candidate.
 const firstCandidate=set=>{const c=String(set||'').trim().split(/\\s*,\\s*/)[0]?.split(/\\s+/)[0];try{return c?new URL(c,document.baseURI).href:''}catch{return ''}};
 for(const img of document.images)addImage(img.currentSrc||img.src||firstCandidate(img.srcset),img.alt||img.title,img.naturalWidth,img.naturalHeight);
 const og=document.querySelector('meta[property="og:image"],meta[name="twitter:image"]');
 if(og)addImage(og.content,'',0,0);
 const videos=[],seenVideo=new Set();
 for(const el of document.querySelectorAll('video,audio')){
  const url=String(el.currentSrc||el.src||'');
  if(!url||seenVideo.has(url)||videos.length>=50)continue;seenVideo.add(url);
  videos.push({url,kind:el.tagName==='AUDIO'?'audio':'video',poster:String(el.poster||''),
   duration:Number.isFinite(el.duration)&&el.duration>0?el.duration:0});
 }
 const links=[],seenLink=new Set();
 for(const a of document.querySelectorAll('a[href]')){
  const url=String(a.href||'');
  if(!url||seenLink.has(url)||links.length>=500)continue;seenLink.add(url);
  links.push({url,text:String(a.innerText||a.textContent||'').replace(/\\s+/g,' ').trim().slice(0,200)});
 }
 return{images,videos,links};
})()`;

// The page's answer, checked in the main process before the shell ever sees it: only addresses the
// existing save path accepts, deduplicated, capped, text trimmed. A blob: address is kept only for
// the page's own origin, exactly as saveMedia allows.
function normalizeExtracted(raw,pageUrl){
 const out={images:[],videos:[],links:[]};
 if(!raw||typeof raw!=='object')return out;
 let origin='';try{origin=new URL(pageUrl).origin}catch{}
 const blobOk=url=>!!origin&&url.startsWith('blob:'+origin+'/');
 const seen=new Set();
 for(const item of Array.isArray(raw.images)?raw.images:[]){
  const url=String(item?.url||'');
  const ok=webURL(url)||/^data:image\/(?:png|jpeg|webp|gif|avif|bmp|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i.test(url)||blobOk(url);
  if(!ok||seen.has('i'+url)||out.images.length>=200)continue;seen.add('i'+url);
  out.images.push({url,alt:String(item.alt||'').slice(0,200),
   width:Math.max(0,Math.round(Number(item.width)||0)),height:Math.max(0,Math.round(Number(item.height)||0))});
 }
 for(const item of Array.isArray(raw.videos)?raw.videos:[]){
  const url=String(item?.url||'');
  if(!(webURL(url)||blobOk(url))||seen.has('v'+url)||out.videos.length>=50)continue;seen.add('v'+url);
  const poster=String(item.poster||'');
  out.videos.push({url,kind:item.kind==='audio'?'audio':'video',poster:webURL(poster)?poster:'',
   duration:Number(item.duration)>0?Number(item.duration):0});
 }
 for(const item of Array.isArray(raw.links)?raw.links:[]){
  const url=webURL(item?.url);
  if(!url||seen.has('l'+url)||out.links.length>=500)continue;seen.add('l'+url);
  out.links.push({url,text:String(item.text||'').replace(/\s+/g,' ').trim().slice(0,200)});
 }
 return out;
}

// Videos that have no file to save (owner 2026-12-12, batch B item 3: saving a YouTube video failed from the panel and
// from the right-click menu, silently or with «maybe encrypted»). A player fed through Media Source Extensions plays a
// blob: address that only names the page's MediaSource object: it is not a file, so a download of it can only fail
// (Chromium cannot fetch a MediaSource address). STREAM_BLOB asks the page itself: fetch() of such an address rejects,
// fetch() of a real Blob (a file the page built) answers. YouTube's web player is such a player, and it fetches its
// picture and sound as pieces (POST …/videoplayback, «application/vnd.yt-ump») that are no file either; its older
// googlevideo.com track addresses refuse a whole download, and YouTube's terms do not allow downloading. KINAN therefore
// never tries a whole-file save of a YouTube video and offers «حفظ جزء من الفيديو» (recorded from the player) instead.
const YOUTUBE_PAGE=/(?:^|\.)(?:youtube\.com|youtube-nocookie\.com|youtu\.be)$/i,YOUTUBE_MEDIA=/(?:^|\.)googlevideo\.com$/i;
const hostOf=value=>{try{const u=new URL(String(value||''));return u.protocol==='blob:'?new URL(u.pathname).hostname:u.hostname}catch{return ''}};
const youTubePage=url=>YOUTUBE_PAGE.test(hostOf(url));
const youTubeMedia=url=>YOUTUBE_MEDIA.test(hostOf(url));
const STREAM_BLOB='(url=>fetch(url).then(r=>{try{r.body&&r.body.cancel()}catch{}return false},()=>true))';

module.exports={REVERSE_ENGINES,reverseSearchUrl,cleanClip,clipSegments,clipPlan,EXTRACT_SCRIPT,normalizeExtracted,webURL,youTubePage,youTubeMedia,STREAM_BLOB};
