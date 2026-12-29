'use strict';
const fs=require('node:fs'),{EventEmitter,once}=require('node:events');
const {safeDownloadFilename}=require('./download-state.js');
const {clipPlan}=require('./media-panel.js');
const web=v=>{try{const u=new URL(v);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password}catch{return false}};
// Files KINAN writes itself (forced saves, video downloads) carry Windows' "downloaded from the internet" mark,
// as Chromium's own downloads do, so SmartScreen and Office Protected View check them before they run or open.
function zoneIdentifier(url,referrer){
 const clean=v=>{try{const u=new URL(v);if(!['http:','https:'].includes(u.protocol))return '';u.username='';u.password='';return u.href.replace(/[\r\n]/g,'')}catch{return ''}};
 const host=clean(url),from=clean(referrer);
 return '[ZoneTransfer]\r\nZoneId=3\r\n'+(from?'ReferrerUrl='+from+'\r\n':'')+(host?'HostUrl='+host+'\r\n':'');
}
async function markFromInternet(file,url,referrer,platform=process.platform,writer=fs.promises.writeFile){
 if(platform!=='win32')return false;
 try{await writer(file+':Zone.Identifier',zoneIdentifier(url,referrer));return true}catch{return false} // not NTFS (FAT32/USB): nothing to mark
}
function attributes(line){const out={};for(const m of line.matchAll(/([A-Z0-9-]+)=(?:"([^"]*)"|([^,]*))/g))out[m[1]]=m[2]??m[3];return out}
function parsePlaylist(text,base){
 if(typeof text!=='string'||text.length>3*1024*1024||!text.trimStart().startsWith('#EXTM3U'))throw Error('media-playlist');
 const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),variants=[],segments=[],audio={};let pending=null,map='',range=null,nextOffset=0,mediaSequence=0,duration=0;
 for(const line of lines){
  if(line.startsWith('#EXT-X-KEY:')){const a=attributes(line);if(a.METHOD!=='NONE')throw Error('media-encrypted')}
  if(line.startsWith('#EXT-X-SESSION-KEY:'))throw Error('media-encrypted');
  if(line.startsWith('#EXT-X-MEDIA-SEQUENCE:'))mediaSequence=Number(line.split(':')[1]);
  if(line.startsWith('#EXTINF:')){duration=Number(line.slice(8).split(',')[0])||0;continue}
  if(line.startsWith('#EXT-X-STREAM-INF:')){pending=attributes(line);continue}
  if(line.startsWith('#EXT-X-MEDIA:')){const a=attributes(line);if(a.TYPE==='AUDIO'&&a.URI){const url=new URL(a.URI,base).href;if(!web(url))throw Error('media-url');const list=audio[a['GROUP-ID']]||(audio[a['GROUP-ID']]=[]);list[a.DEFAULT==='YES'?'unshift':'push'](url)}continue}
  if(line.startsWith('#EXT-X-MAP:')){const a=attributes(line);if(a.BYTERANGE)throw Error('media-map-range');const value=new URL(a.URI,base).href;if(map&&map!==value)throw Error('media-changing-map');map=value;continue}
  if(line.startsWith('#EXT-X-BYTERANGE:')){const [length,start]=line.slice(17).split('@').map(Number);range={start:Number.isFinite(start)?start:nextOffset,length};if(!Number.isSafeInteger(length)||length<=0||!Number.isSafeInteger(range.start)||range.start<0)throw Error('media-range');nextOffset=range.start+length;continue}
  if(line.startsWith('#'))continue;
  const url=new URL(line,base).href;if(!web(url))throw Error('media-url');
  if(pending){variants.push({url,bandwidth:Number(pending.BANDWIDTH)||0,audioGroup:pending.AUDIO||''});pending=null}else{segments.push({url,range,duration});range=null;duration=0;if(segments.length>15000)throw Error('media-too-long')}
 }
 if(map&&!web(map))throw Error('media-url');if(variants.length){for(const v of variants)v.audio=v.audioGroup&&audio[v.audioGroup]?.[0]||'';return{variants:variants.sort((a,b)=>b.bandwidth-a.bandwidth)}}
 if(!lines.includes('#EXT-X-ENDLIST')||!segments.length)throw Error('media-live-or-incomplete');
 return{segments,map,mediaSequence,extension:map?'mp4':'ts'};
}
// Media a page fetched, noted per tab from response headers: progressive files, HLS/DASH manifests and the
// separate tracks DASH-style players (YouTube, Instagram) fetch in byte windows. A byte window
// (range=, bytestart=/byteend= in the query) is stored once, without the window, which is the whole track.
const {isDirectMedia}=require('./fast-download/media');
const WINDOW_PARAMS=['range','bytestart','byteend','rn','rbuf'];
function mediaKind(mime,url){
 if(/\.(?:m4s|m4f|cmf[va]|ts)(?:$|[?#])/i.test(url)||/iso\.segment/i.test(mime))return ''; // one segment of a stream, not a file
 if(/mpegurl/i.test(mime)||/\.m3u8(?:$|[?#])/i.test(url))return 'hls';
 if(/dash\+xml/i.test(mime)||/\.mpd(?:$|[?#])/i.test(url))return 'dash';
 if(/^video\/(?:mp4|webm|ogg|quicktime|x-matroska)/i.test(mime))return 'video';
 if(/^audio\/(?:mp4|mpeg|ogg|webm|wav|aac|flac|x-m4a)/i.test(mime))return 'audio';
 return '';
}
// A stream's header (fMP4 init, HLS EXT-X-MAP) is a tiny mp4 with no picture: never listed as a file of its own (V12).
const HEADER_ONLY=16*1024;
function headerOnly(url,size){let name='';try{name=new URL(url).pathname.split('/').pop()}catch{}return size>0&&size<HEADER_ONLY||/^(?:init|.*[._-]init)(?:[._-][^/]*)?\.(?:mp4|m4[av])$/i.test(name)}
function wholeTrack(url){try{const u=new URL(url);let windowed=false;for(const k of WINDOW_PARAMS)if(u.searchParams.has(k)){u.searchParams.delete(k);windowed=true}return windowed?u.href:url}catch{return url}}
// The whole file's size: the total of a byte window's Content-Range, YouTube's clen, else Content-Length of a full response (0 = unknown).
function trackSize(details,header){const total=/\/(\d+)\s*$/.exec(header('content-range'))?.[1];if(total)return Number(total);let clen=0;try{clen=Number(new URL(details.url).searchParams.get('clen'))||0}catch{}return clen||(details.statusCode===206?0:Number(header('content-length'))||0)}
function createMediaCatalog(){const maps=new Map();function clear(id){maps.delete(id)}function observe(details){if(!Number.isInteger(details.webContentsId)||details.webContentsId<0||!web(details.url))return;const header=name=>Object.entries(details.responseHeaders||{}).find(([key])=>key.toLowerCase()===name)?.[1]?.[0]||'';const mime=header('content-type');const kind=mediaKind(mime,details.url);if(!kind)return;const url=kind==='video'||kind==='audio'?wholeTrack(details.url):details.url;if((kind==='video'||kind==='audio')&&headerOnly(url,trackSize(details,header)))return;const current=maps.get(details.webContentsId)||new Map();const size=kind==='video'||kind==='audio'?Math.max(trackSize(details,header),current.get(url)?.size||0):0;current.delete(url);current.set(url,{url,kind,direct:isDirectMedia({url:details.url,mime,kind,drm:details.drm,encrypted:details.encrypted}),mime:mime.split(';')[0].trim().toLowerCase(),size,at:Date.now()});while(current.size>30)current.delete(current.keys().next().value);maps.set(details.webContentsId,current)}function list(id){return [...(maps.get(id)?.values()||[])].filter(x=>Date.now()-x.at<2*3600000).reverse()}return{observe,list,clear,directList:id=>list(id).filter(x=>x.direct)}}
// The likely video first, for the menu: one HLS/DASH manifest per site (the oldest is the master the player opened before
// its variant, audio and subtitle playlists), then files by size, audio tracks last; known-tiny files (previews, loops) dropped.
const MEDIA_TINY=512*1024,MEDIA_ORDER={hls:0,dash:0,video:1,audio:2};
function rankMedia(list){
 const sites=new Set(),out=[];
 for(const x of [...list].sort((a,b)=>(a.at||0)-(b.at||0))){
  if(x.kind==='hls'||x.kind==='dash'){let site;try{site=x.kind+' '+new URL(x.url).origin}catch{continue}if(sites.has(site))continue;sites.add(site)}
  else if(x.size&&x.size<MEDIA_TINY)continue;
  out.push(x);
 }
 return out.sort((a,b)=>(MEDIA_ORDER[a.kind]??1)-(MEDIA_ORDER[b.kind]??1)||(b.size||0)-(a.size||0)||(b.at||0)-(a.at||0));
}
// DASH (.mpd), static and clear only: the best video and the best audio representation, as init + media segments
// (SegmentTemplate with $Number$/$Time$ and SegmentTimeline, SegmentList, or one BaseURL file per track).
// ContentProtection means EME/DRM: refused. Separate tracks are saved as two files (no muxer is bundled).
const isoSeconds=v=>{const m=/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(v||''));return m?((+m[1]||0)*86400+(+m[2]||0)*3600+(+m[3]||0)*60+(+m[4]||0)):0};
const xmlAttrs=text=>{const out={};for(const m of String(text||'').matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))out[m[1]]=(m[2]??m[3]).replace(/&amp;/g,'&');return out};
const firstTag=(text,tag)=>{const m=new RegExp('<'+tag+'\\b([^>]*?)(?:/>|>([\\s\\S]*?)</'+tag+'>)').exec(text||'');return m?{attrs:xmlAttrs(m[1]),body:m[2]||''}:null};
const baseURL=(text,base)=>{const m=/<BaseURL[^>]*>([^<]+)<\/BaseURL>/.exec(text||'');return m?new URL(m[1].trim().replace(/&amp;/g,'&'),base).href:base};
function fillTemplate(t,rep,number,time){return t.replace(/\$(RepresentationID|Number|Bandwidth|Time)(?:%0(\d+)d)?\$/g,(_m,k,w)=>{const v=String(k==='RepresentationID'?rep.id:k==='Bandwidth'?rep.bandwidth:k==='Number'?number:time);return w?v.padStart(Number(w),'0'):v}).replace(/\$\$/g,'$')}
// DASH byte intervals are inclusive. Index bytes describe segment placement, not media bytes.
const dashRange=value=>{
 if(value===undefined)return null;
 const m=/^(\d+)-(\d+)$/.exec(value);if(!m)throw Error('media-range');
 const start=Number(m[1]),end=Number(m[2]),length=end-start+1;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||!Number.isSafeInteger(length)||length<=0)throw Error('media-range');
 return {start,length};
};
const cancelResponse=response=>{try{void response?.body?.cancel().catch(()=>{})}catch{}};
function exactRange(response,range){
 const match=/^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(response.headers.get('content-range')||'');
 const end=range.start+range.length-1;
 if(!match||response.status!==206||!Number.isSafeInteger(end)||Number(match[1])!==range.start||Number(match[2])!==end)return false;
 return match[3]==='*'||Number.isSafeInteger(Number(match[3]))&&Number(match[3])>end;
}
function parseMPD(text,base){
 if(typeof text!=='string'||text.length>5*1024*1024||!/<MPD\b/.test(text))throw Error('media-manifest');
 if(/<ContentProtection\b/.test(text))throw Error('media-encrypted');
 const mpd=xmlAttrs(/<MPD\b([^>]*)>/.exec(text)[1]);if(mpd.type==='dynamic')throw Error('media-live-or-incomplete');
 if((text.match(/<Period\b/g)||[]).length>1)throw Error('media-multi-period');
 const total=isoSeconds(mpd.mediaPresentationDuration);const period=firstTag(text,'Period')||{attrs:{},body:text};
 const head=period.body.split(/<AdaptationSet\b/)[0];const periodBase=baseURL(head,baseURL(text.split(/<Period\b/)[0],base));
 const best={};
 for(const set of period.body.matchAll(/<AdaptationSet\b([^>]*)>([\s\S]*?)<\/AdaptationSet>/g)){
  const sa=xmlAttrs(set[1]),setHead=set[2].split(/<Representation\b/)[0],setBase=baseURL(setHead,periodBase),setTemplate=firstTag(setHead,'SegmentTemplate'),setList=firstTag(setHead,'SegmentList');
  for(const r of set[2].matchAll(/<Representation\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Representation>)/g)){
   const ra=xmlAttrs(r[1]),mime=ra.mimeType||sa.mimeType||'',kind=/^audio\//.test(mime)||sa.contentType==='audio'?'audio':/^video\//.test(mime)||sa.contentType==='video'?'video':'';if(!kind)continue;
   const rep={id:ra.id||'',bandwidth:Number(ra.bandwidth)||0,body:r[2]||'',base:baseURL(r[2]||'',setBase),setTemplate,setList,kind,mime};if(!best[kind]||rep.bandwidth>best[kind].bandwidth)best[kind]=rep;
  }
 }
 const plan=rep=>{
  const tpl=firstTag(rep.body,'SegmentTemplate'),ownList=firstTag(rep.body,'SegmentList'),list=ownList||rep.setList;
  const t={...(tpl||!ownList?rep.setTemplate?.attrs||{}:{}),...(tpl?.attrs||{})},timelineText=(tpl?.body||'')+(tpl?'':rep.setTemplate?.body||'');const segments=[];let map='',mapRange=null;
  if(t.media){
   const timescale=Number(t.timescale)||1;let number=Number(t.startNumber??1);if(t.initialization)map=new URL(fillTemplate(t.initialization,rep,number,0),rep.base).href;
   const timeline=[...timelineText.matchAll(/<S\b([^>]*?)\/?>/g)].map(m=>xmlAttrs(m[1]));
   if(timeline.length){let time=0;for(const s of timeline){if(s.t!==undefined)time=Number(s.t);const d=Number(s.d),repeat=Number(s.r||0);if(!(d>0)||repeat<0)throw Error('media-manifest');for(let i=0;i<=repeat;i++){segments.push({url:new URL(fillTemplate(t.media,rep,number++,time),rep.base).href,duration:d/timescale});time+=d;if(segments.length>20000)throw Error('media-too-long')}}}
   else{const d=Number(t.duration)/timescale;if(!(d>0)||!(total>0))throw Error('media-live-or-incomplete');const count=Math.ceil(total/d-1e-6);if(count>20000)throw Error('media-too-long');for(let i=0;i<count;i++)segments.push({url:new URL(fillTemplate(t.media,rep,number++,Math.round(i*d*timescale)),rep.base).href,duration:d})}
  }else if(list){
   const init=firstTag(ownList?.body,'Initialization')||firstTag(rep.setList?.body,'Initialization');
   if(init){mapRange=dashRange(init.attrs.range);if(!init.attrs.sourceURL&&!mapRange)throw Error('media-range');map=new URL(init.attrs.sourceURL||rep.base,rep.base).href}
   const attrs={...(rep.setList?.attrs||{}),...(ownList?.attrs||{})};
   const listDuration=Number(attrs.duration)/(Number(attrs.timescale)||1);
   const ownSegments=[...(ownList?.body||'').matchAll(/<SegmentURL\b([^>]*?)\/?>/g)];
   const urls=ownSegments.length?ownSegments:[...(rep.setList?.body||'').matchAll(/<SegmentURL\b([^>]*?)\/?>/g)];
   for(const m of urls){
    const a=xmlAttrs(m[1]),range=dashRange(a.mediaRange),index=dashRange(a.indexRange);
    // An index-only interval cannot substitute for a media interval. Refuse instead
    // of guessing and repeatedly writing a shared file or appending index bytes.
    if(index&&!range||!a.media&&!range)throw Error('media-range');
    segments.push({url:new URL(a.media||rep.base,rep.base).href,...(range?{range}:{}),...(listDuration>0?{duration:listDuration}:{})});
    if(segments.length>20000)throw Error('media-too-long');
   }
  }
  else segments.push({url:rep.base}); // SegmentBase / one file per track
  for(const x of [map,...segments.map(s=>s.url)].filter(Boolean))if(!web(x))throw Error('media-url');
  if(!segments.length)throw Error('media-manifest');
  return{segments,map,...(mapRange?{mapRange}:{}),extension:rep.kind==='audio'?'m4a':/webm/.test(rep.mime)?'webm':'mp4',mime:rep.mime};
 };
 const out={};for(const kind of ['video','audio'])if(best[kind])out[kind]=plan(best[kind]);if(!out.video&&!out.audio)throw Error('media-manifest');return out;
}
const SEGMENT_MAX=256*1024*1024;
class HLSDownload extends EventEmitter{
 constructor({url,fetchImpl,filename='KINAN-video',maxBytes=4*1024*1024*1024,clip=null}){super();if(!web(url))throw Error('media-url');this.url=url;this.fetch=fetchImpl;this.filename=filename;this.clip=clip;this.maxBytes=maxBytes;this.received=0;this.total=0;this.paused=false;this.cancelled=false;this.controller=new AbortController();this.state='progressing';this.savePath='';this.started=false}
 getFilename(){return this.filename}getURL(){return this.url}getURLChain(){return[this.url]}getTotalBytes(){return this.total}getReceivedBytes(){return this.received+(this.pending||0)}getSavePath(){return this.savePath}isPaused(){return this.paused}canResume(){return this.paused&&!this.cancelled&&this.state==='progressing'}getState(){return this.state}
 setSavePath(file){this.savePath=file}setSaveDialogOptions(){throw Error('media-explicit-save-required')}
 pause(){this.paused=true;const c=this.segmentController;if(c){c.pausedByUser=true;c.abort()}this.emit('updated',{},'progressing')}resume(){this.paused=false;this.emit('resume');this.emit('updated',{},'progressing')}cancel(){this.cancelled=true;this.controller.abort();this.emit('resume')}
 async response(url,range,signal){if(!web(url))throw Error('media-url');if(range&&(!Number.isSafeInteger(range.start)||range.start<0||!Number.isSafeInteger(range.length)||range.length<=0||!Number.isSafeInteger(range.start+range.length-1)))throw Error('media-range');const headers=range?{Range:'bytes='+range.start+'-'+(range.start+range.length-1)}:{};const r=await this.fetch(url,{signal:AbortSignal.any([this.controller.signal,AbortSignal.timeout(30000),...(signal?[signal]:[])]),credentials:'include',redirect:'follow',headers});if(!r.ok||!r.body||range&&!exactRange(r,range)){cancelResponse(r);throw Error('media-request')}if(!web(r.url||url)){cancelResponse(r);throw Error('media-url')}return r}
 async playlist(url,depth=0){if(depth>4)throw Error('media-playlist-depth');const r=await this.response(url);let size=0,parts=[];for await(const b of r.body){size+=b.length;if(size>3*1024*1024)throw Error('media-playlist-size');parts.push(Buffer.from(b))}const p=parsePlaylist(Buffer.concat(parts).toString('utf8'),r.url||url);if(p.variants){if(p.variants[0].audio&&p.variants[0].audio!==p.variants[0].url)this.audioURL=p.variants[0].audio;return this.playlist(p.variants[0].url,depth+1)}return p}
 async prepare(){this.plan=clipPlan(await this.playlist(this.url),this.clip);this.filename=safeDownloadFilename(this.filename.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').slice(0,100)+'.'+this.plan.extension);return this.filename}

 // Keep only the current chunk in memory. A paused segment is rolled back to its last committed
 // byte and fetched again on resume, so a partial segment can never be appended twice.
 async segment(segment,output){const controller=new AbortController();this.segmentController=controller;let size=0;
  const active=()=>{if(this.cancelled)throw Error('media-cancelled');if(controller.signal.aborted)throw Error('media-paused')};
  try{const r=await this.response(segment.url,segment.range,controller.signal);
   for await(const b of r.body){active();const next=size+b.length;
    if(next>SEGMENT_MAX)throw Error('media-segment-size');if(this.received+next>this.maxBytes)throw Error('media-too-large');
    for(let offset=0;offset<b.length;){active();const {bytesWritten}=await output.write(b,offset,b.length-offset,this.received+size+offset);
     if(!bytesWritten)throw Error('media-write');offset+=bytesWritten}
    size=next;this.pending=size;this.emit('updated',{},'progressing')}
   active();if(segment.range&&size!==segment.range.length)throw Error('media-range-size');
   return size;
  }catch(e){this.pending=0;if(controller.pausedByUser&&!this.cancelled){await output.truncate(this.received);return null}throw e}
  finally{if(this.segmentController===controller)this.segmentController=null}
 }
 async start(){if(this.started||!this.savePath||!this.plan)throw Error('media-not-prepared');this.started=true;const temp=this.savePath+'.kinan-'+process.pid+'-'+Date.now()+'.part';let output,owned=false;
 try{output=await fs.promises.open(temp,'wx',0o600);owned=true;const segments=this.plan.map?[{url:this.plan.map,...(this.plan.mapRange?{range:this.plan.mapRange}:{})},...this.plan.segments]:this.plan.segments;
 for(const segment of segments){for(;;){while(this.paused&&!this.cancelled)await once(this,'resume');if(this.cancelled)throw Error('media-cancelled');
  const size=await this.segment(segment,output);if(size===null)continue;
  this.received+=size;this.pending=0;this.emit('updated',{},'progressing');break}}
 await output.close();output=null;if(this.cancelled)throw Error('media-cancelled');
 await fs.promises.rename(temp,this.savePath);await markFromInternet(this.savePath,this.url,this.headers?.Referer);this.total=this.received;this.state='completed';this.emit('done',{},'completed');
 }catch(e){this.pending=0;await output?.close().catch(()=>{});if(owned)await fs.promises.rm(temp,{force:true}).catch(()=>{});this.state=this.cancelled?'cancelled':'interrupted';this.error=e.message;this.emit('done',{},this.state)}
 }
}
class DASHDownload extends HLSDownload{
 constructor(options){super(options);this.track=options.track||'video'}
 async manifest(){const r=await this.response(this.url);let size=0,parts=[];for await(const b of r.body){size+=b.length;if(size>5*1024*1024)throw Error('media-playlist-size');parts.push(Buffer.from(b))}return parseMPD(Buffer.concat(parts).toString('utf8'),r.url||this.url)}
 async prepare(){const tracks=this.tracks||(this.tracks=await this.manifest());const plan=tracks[this.track];if(!plan)throw Error('media-no-track');this.plan=clipPlan(plan,this.clip);this.filename=safeDownloadFilename(this.filename.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').slice(0,100)+(this.track==='audio'?'.audio':'')+'.'+plan.extension);return this.filename}
}
const MIME_EXTENSIONS={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif','image/bmp':'bmp','image/svg+xml':'svg','image/apng':'png','video/mp4':'mp4','video/webm':'webm','video/ogg':'ogv','audio/mpeg':'mp3','audio/mp4':'m4a','audio/ogg':'ogg','audio/webm':'weba','audio/wav':'wav'};
const extensionForMime=mime=>MIME_EXTENSIONS[String(mime||'').split(';')[0].trim().toLowerCase()]||'';
const withExtension=(name,mime)=>{const ext=extensionForMime(mime);return ext&&!/\.[a-z0-9]{2,5}$/i.test(name)?name+'.'+ext:name};
// A save made by the browser itself: the response is fetched with the page's Referer and cookies (or
// taken from the page, as bytes), so images and videos that refuse a plain download still save.
class DirectDownload extends EventEmitter{
 constructor({url,fetchImpl,headers={},filename='KINAN-file',buffer=null,mime='',maxBytes=2*1024*1024*1024}){super();this.url=url;this.fetch=fetchImpl;this.headers=headers;this.filename=safeDownloadFilename(withExtension(filename,mime));this.buffer=buffer;this.mime=mime;this.maxBytes=maxBytes;this.received=0;this.total=buffer?buffer.length:0;this.cancelled=false;this.controller=new AbortController();this.state='progressing';this.savePath='';this.started=false;this.response=null}
 getFilename(){return this.filename}getMimeType(){return this.mime}getURL(){return this.url}getURLChain(){return[this.url]}getTotalBytes(){return this.total}getReceivedBytes(){return this.received}getSavePath(){return this.savePath}isPaused(){return false}canResume(){return false}getState(){return this.state}
 setSavePath(file){this.savePath=file}setSaveDialogOptions(){throw Error('media-explicit-save-required')}pause(){}resume(){}cancel(){this.cancelled=true;this.controller.abort();cancelResponse(this.response)}
 // Bound only header preparation: a user's save dialog or the subsequent transfer
 // may take longer. Clearing this deadline must not detach explicit cancellation.
 async prepare(timeoutMs=30000){
  if(this.buffer)return this.filename;
  const signal=this.controller.signal;if(signal.aborted)throw signal.reason;
  let response,rejectAbort;
  const interrupted=new Promise((_,reject)=>{rejectAbort=()=>reject(signal.reason);signal.addEventListener('abort',rejectAbort,{once:true})});
  const timer=setTimeout(()=>this.controller.abort(Error('media-prepare-timeout')),timeoutMs);
  try{
   const pending=Promise.resolve().then(()=>this.fetch(this.url,{headers:this.headers,credentials:'include',redirect:'follow',signal})).then(r=>{
    if(signal.aborted){cancelResponse(r);throw signal.reason}return r;
   });
   response=await Promise.race([pending,interrupted]);if(signal.aborted)throw signal.reason;
   if(!response.ok||!response.body)throw Error('direct-http-'+response.status);
   const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
   if(!type||/^text\/|^application\/(?:xhtml|json|xml)/.test(type))throw Error('direct-not-media');
   this.mime=type;this.total=Number(response.headers.get('content-length'))||0;if(this.total>this.maxBytes)throw Error('media-too-large');
   this.filename=safeDownloadFilename(withExtension(this.filename,type));this.response=response;return this.filename;
  }catch(error){this.controller.abort(error);cancelResponse(response);throw error}
  finally{clearTimeout(timer);signal.removeEventListener('abort',rejectAbort)}
 }
 async start(){
  if(this.started||!this.savePath)throw Error('media-not-prepared');this.started=true;
  const temp=this.savePath+'.kinan-'+process.pid+'-'+Date.now()+'.part';let output;
  try{
   output=fs.createWriteStream(temp,{flags:'wx',mode:0o600});let outputError;output.on('error',e=>{outputError=e;this.controller.abort()});
   const write=async chunk=>{if(this.cancelled)throw Error('media-cancelled');this.received+=chunk.length;if(this.received>this.maxBytes)throw Error('media-too-large');if(!output.write(chunk))await once(output,'drain');if(outputError)throw outputError;this.emit('updated',{},'progressing')};
   if(this.buffer)await write(this.buffer);else for await(const chunk of this.response.body)await write(Buffer.from(chunk));
   output.end();await once(output,'finish');if(this.cancelled)throw Error('media-cancelled');await fs.promises.rename(temp,this.savePath);await markFromInternet(this.savePath,this.url,this.headers?.Referer);this.total=this.received;this.state='completed';this.emit('done',{},'completed');
  }catch(e){if(output&&!output.closed){output.destroy();await once(output,'close').catch(()=>{})}await fs.promises.rm(temp,{force:true}).catch(()=>{});this.state=this.cancelled?'cancelled':'interrupted';this.error=e.message;this.emit('done',{},this.state)}
 }
}
module.exports={parsePlaylist,parseMPD,wholeTrack,createMediaCatalog,rankMedia,HLSDownload,DASHDownload,DirectDownload,web,zoneIdentifier,markFromInternet};
