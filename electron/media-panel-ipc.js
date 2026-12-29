'use strict';
// Page media panel channels (لوحة وسائط الصفحة): list the current page's images, videos and links,
// save one or many through the existing media saving (page-actions.js, so the page's own session —
// and therefore the VPN — carries every download), record a part of a video (media-clip-recorder.js), and hand the shell one
// picture's bytes for QR decoding or the screenshot editor. Nothing here writes the profile: a
// private window's panel works on its own tab and session only, and saves nothing of its own
// (channel-policy.js: session / none for every channel below).
const {liveContents}=require('./page-state.js');
const {rankMedia}=require('./media-download.js');
const {EXTRACT_SCRIPT,normalizeExtracted,cleanClip,webURL,REVERSE_ENGINES,reverseSearchUrl}=require('./media-panel.js');
const {createZipWriter}=require('./zip-writer.js');
const {sniffImage,thumbScale}=require('./image-decoder.js');
const {imageDimensions,pictureFits,DEFAULT_LIMITS}=require('./capture/image-dimensions.js');
const path=require('node:path');

// The Accept a page's own <img> sends: a server that picks the format by it answers the panel as it answered the page.
const IMAGE_ACCEPT='image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8';
const MAX_IMAGE_BYTES=25*1024*1024,MAX_EDIT_PIXELS=24000000,MAX_SAVE_MANY=100;
// «تنزيل الكل» as one .zip (owner 2026-12-12): at most 1 GB a file and 3.5 GB in all (plain ZIP stays under 4 GB).
const MAX_ZIP_FILE=1024*1024*1024,MAX_ZIP_TOTAL=3.5*1024*1024*1024;
const EXT_BY_TYPE={'image/jpeg':'.jpg','image/png':'.png','image/gif':'.gif','image/webp':'.webp','image/avif':'.avif','image/svg+xml':'.svg','image/bmp':'.bmp','image/x-icon':'.ico','video/mp4':'.mp4','video/webm':'.webm','video/quicktime':'.mov','audio/mpeg':'.mp3','audio/mp4':'.m4a','audio/webm':'.weba','audio/ogg':'.ogg','application/pdf':'.pdf','application/zip':'.zip'};
// A stream's playlist (HLS/DASH) is not the video itself: it is left out of the archive, as a web page is.
const isManifest=(url,type)=>/\.(m3u8|mpd)(\?|#|$)/i.test(url)||/mpegurl|dash\+xml/i.test(type||'');
function entryName(url,type,index){
 let name='';try{name=decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop()||'')}catch{}
 if(/^data:/i.test(url))name='';
 const ext=EXT_BY_TYPE[String(type||'').split(';')[0].trim().toLowerCase()]||'';
 if(!name)name=String(index+1).padStart(3,'0');
 if(ext&&!/\.[a-z0-9]{2,5}$/i.test(name))name+=ext;
 return name;
}
// A data: address may carry parameters before its data (data:image/svg+xml;charset=utf-8,<svg…>): all are allowed.
const dataUrlBytes=url=>{const m=/^data:([^;,]*)((?:;[^;,]*)*),(.*)$/is.exec(url);if(!m)return null;
 const base64=/;base64$/i.test(m[2]);
 try{return{type:m[1]||'',bytes:base64?Buffer.from(m[3],'base64'):Buffer.from(decodeURIComponent(m[3]),'utf8')}}catch{return null}};
// A blob: picture lives only in the page: read it there, as the forced-save recovery does.
const readFromPage=limit=>'(async(url)=>{try{const r=await fetch(url,{credentials:"include"});if(!r.ok)return null;const b=await r.blob();if(!b.size||b.size>'+limit+')return null;return await new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(b)})}catch{return null}})';
async function readBoundedResponse(response,limit){
 const declared=Number(response.headers?.get?.('content-length')||0);
 if(declared>limit){try{await response.body?.cancel?.()}catch{};return null}
 const body=response.body;
 if(body&&typeof body.getReader==='function'){
  const reader=body.getReader(),chunks=[];let size=0,complete=false;
  try{
   for(;;){
    const {done,value}=await reader.read();
    if(done){complete=true;return Buffer.concat(chunks,size)}
    if(!(value instanceof Uint8Array)||value.byteLength>limit-size)return null;
    size+=value.byteLength;chunks.push(Buffer.from(value.buffer,value.byteOffset,value.byteLength));
   }
  }finally{if(!complete)try{await reader.cancel()}catch{};reader.releaseLock()}
 }
 let bytes;try{bytes=Buffer.from(await response.arrayBuffer())}catch{return null}
 return bytes.length<=limit?bytes:null;
}

// Runs in the page: finds the video the panel item names (its address or poster), else the one playing, else the largest
// one on screen, and seeks or plays it. A range plays from start and pauses at end, or starts again at its start when the
// clip editor previews it on a loop. 'where' also says where the player is on screen (CSS pixels of the page), so the
// clip editor can sit on the player.
const VIDEO_CONTROL=`(arg=>{
 const all=[...document.querySelectorAll('video')];
 const area=v=>{const r=v.getBoundingClientRect();return r.width*r.height};
 const v=all.find(x=>arg.url&&(x.currentSrc===arg.url||x.src===arg.url||[...x.querySelectorAll('source')].some(s=>s.src===arg.url)))
  ||all.find(x=>arg.poster&&x.poster===arg.poster)||all.find(x=>!x.paused)||all.sort((a,b)=>area(b)-area(a))[0];
 if(!v)return{ok:false};
 const box=v.getBoundingClientRect();
 const answer=()=>({ok:true,time:v.currentTime||0,duration:Number.isFinite(v.duration)?v.duration:0,paused:v.paused,
  rect:{x:box.left,y:box.top,width:box.width,height:box.height,vw:innerWidth,vh:innerHeight}});
 if(arg.action==='where')return answer();
 if(window.__kinanClipStop){v.removeEventListener('timeupdate',window.__kinanClipStop);window.__kinanClipStop=null}
 if(arg.action==='pause'){v.pause();return answer()}
 if(arg.action==='play'){const p=v.play();if(p&&p.catch)p.catch(()=>{});return answer()}
 if(arg.action==='show'){try{v.scrollIntoView({block:'center',inline:'nearest'})}catch{}return answer()}
 try{v.scrollIntoView({block:'nearest',inline:'nearest'})}catch{}
 if(arg.action==='seek'){v.currentTime=arg.at;return answer()}
 v.currentTime=arg.start;
 if(arg.end>arg.start){const stop=()=>{if(v.currentTime>=arg.end||v.currentTime<arg.start-0.5){
   if(arg.loop&&v.currentTime>=arg.end){v.currentTime=arg.start;return}
   v.pause();v.removeEventListener('timeupdate',stop);window.__kinanClipStop=null}};
  window.__kinanClipStop=stop;v.addEventListener('timeupdate',stop)}
 const played=v.play();if(played&&played.catch)played.catch(()=>{});
 return answer();
})`;

function registerMediaPanelIpc({handle,mediaCatalog,saveMedia,mediaSaveRefusal=async()=>'',clipRecorder,sessionFetch,nativeImage,imageDecoder,dialog,app,imageLimits=null}){
 const active=p=>{const tab=p.tabs.find(t=>t.id===p.activeId);return{tab,wc:liveContents(tab)}};
 const limits={...DEFAULT_LIMITS,editPixels:MAX_EDIT_PIXELS,maxBytes:MAX_IMAGE_BYTES,...(imageLimits||{})};
 const readFromPageScript=readFromPage(limits.maxBytes);

 handle('media-panel-list',async p=>{
  const{tab,wc}=active(p);
  if(!wc||wc.isDestroyed())return{ok:false,error:'no-page'};
  const url=wc.getURL();
  let found={images:[],videos:[],links:[]};
  try{found=normalizeExtracted(await wc.executeJavaScript(EXTRACT_SCRIPT,true),url)}catch{}
  // The streams the page fetched (HLS/DASH manifests and separate tracks) join the videos the
  // document itself names, ranked as the right-click menu ranks them; a document video the catalog
  // also saw keeps its poster and duration.
  const catalog=rankMedia(mediaCatalog.list(wc.id)).map(x=>({url:x.url,kind:x.kind,size:x.size||0,mime:x.mime||'',source:'catalog'}));
  const known=new Map(found.videos.map(x=>[x.url,x]));
  const videos=catalog.map(x=>({...known.get(x.url),...x,poster:known.get(x.url)?.poster||'',duration:known.get(x.url)?.duration||0}));
  for(const video of found.videos)if(!catalog.some(x=>x.url===video.url))videos.push({...video,source:'page'});
  return{ok:true,private:!!p.private,url,title:tab?.title||wc.getTitle()||'',
   // Each picture carries its reverse-search addresses, built here from the one engine list the page menu
   // also uses (media-panel.js), so the panel never keeps a second copy of the engines or their rules.
   images:found.images.map(x=>({...x,reverse:REVERSE_ENGINES.map(e=>({name:e.name,url:reverseSearchUrl(e.id,x.url)})).filter(e=>e.url)})),
   videos,links:found.links};
 });

 handle('media-panel-save',async(p,url)=>{
  const{tab,wc}=active(p);if(!wc)return{ok:false,error:'no-page'};
  // No file behind this video (a stream played through the page's player, YouTube): say why here, the panel offers to
  // record it from the player instead (owner 2026-12-12, batch B item 3).
  const refusal=await mediaSaveRefusal(wc,String(url||''));
  if(refusal)return{ok:false,error:refusal};
  return{ok:await saveMedia(p,tab,String(url||''))};
 });

 // Download all into ONE .zip (owner 2026-12-12): one save dialog for the archive instead of one per file. Each file is
 // fetched with the page's own session (so the VPN and the site's sign-in carry it), web pages and stream playlists
 // are left out, and the answer says how many went in. A private window may save it too: the user picks the place.
 handle('media-panel-save-zip',async(p,request)=>{
  const{tab,wc}=active(p);if(!wc||wc.isDestroyed())return{ok:false,error:'no-page'};
  const list=(Array.isArray(request?.urls)?request.urls:[]).map(x=>String(x||'')).filter(Boolean).slice(0,MAX_SAVE_MANY);
  if(!list.length)return{ok:false,error:'empty'};
  let base=String(request?.name||tab?.title||wc.getTitle()||'media').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').trim().slice(0,80)||'media';
  const chosen=await dialog.showSaveDialog(p.win,{title:String(request?.title||''),defaultPath:path.join(app.getPath('downloads'),base+'.zip'),
   filters:[{name:'ZIP',extensions:['zip']}]});
  if(chosen.canceled||!chosen.filePath)return{ok:false,error:'canceled'};
  let file=chosen.filePath;if(!/\.zip$/i.test(file))file+='.zip';
  let zip;try{zip=createZipWriter(file)}catch{return{ok:false,error:'write'}}
  let skipped=0;
  try{
   for(let i=0;i<list.length;i++){
    const url=list[i];if(wc.isDestroyed())break;
    try{
     let type='',bytes=null;
     if(/^data:/i.test(url)){const d=dataUrlBytes(url);if(d){type=d.type;bytes=d.bytes}}
     else if(url.startsWith('blob:')){const data=await wc.executeJavaScript(readFromPageScript+'('+JSON.stringify(url)+')',true);
      const d=typeof data==='string'&&data.length<=limits.maxBytes*3+4096?dataUrlBytes(data):null;if(d&&d.bytes.length<=limits.maxBytes){type=d.type;bytes=d.bytes}}
     else if(webURL(url)&&!isManifest(url,'')){
      const response=await sessionFetch(wc.session,url,{headers:{Referer:wc.getURL()}});
      type=response.headers?.get?.('content-type')||'';
      const length=Number(response.headers?.get?.('content-length')||0);
      if(response.ok&&!/text\/html|xhtml/i.test(type)&&!isManifest(url,type)&&!(length>MAX_ZIP_FILE))bytes=Buffer.from(await response.arrayBuffer());
     }
     if(!bytes||!bytes.length||bytes.length>MAX_ZIP_FILE||zip.size+bytes.length>MAX_ZIP_TOTAL){skipped++;continue}
     zip.add(entryName(url,type,i),bytes);
    }catch{skipped++}
   }
   if(!zip.count){zip.abort();return{ok:false,error:'none',count:0,total:list.length,skipped}}
   zip.close();
  }catch{zip.abort();return{ok:false,error:'write'}}
  return{ok:true,count:zip.count,total:list.length,skipped,file};
 });

 // Clip preview (owner 2026-12-12: «كيف أقص مقطع وأنا ما أعرف ايش هو»): the clip is previewed in the page's own player,
 // so a stream (HLS/DASH), a signed-in video and the VPN all play as they already do. The panel reads where the page's
 // video is, seeks it, and plays just the chosen range; nothing is fetched or saved here.
 // While a part is being recorded the player belongs to the recording: seeking or pausing it would cut the clip short.
 handle('media-panel-video-control',async(p,request)=>{
  const{wc}=active(p);if(!wc||wc.isDestroyed())return{ok:false,error:'no-page'};
  const action=['where','seek','play-range','pause','play','show'].includes(request?.action)?request.action:'where';
  if(action!=='where'&&clipRecorder?.busy(p))return{ok:false,error:'mediaClipBusy'};
  const num=v=>Number.isFinite(Number(v))?Math.max(0,Number(v)):0;
  const arg={action,url:String(request?.url||'').slice(0,4096),poster:String(request?.poster||'').slice(0,4096),at:num(request?.at),start:num(request?.start),end:num(request?.end),loop:!!request?.loop};
  try{const answer=await wc.executeJavaScript(VIDEO_CONTROL+'('+JSON.stringify(arg)+')',true);
   if(!answer||typeof answer!=='object'||!answer.ok)return{ok:false,error:'no-video'};
   // The player's place in the window (DIP): the page view's place plus the player's box at the page's zoom.
   let rect=null;
   try{const view=p.tabs.find(t=>t.id===p.activeId)?.view,b=view?.getBounds?.(),z=wc.getZoomFactor?.()||1,r=answer.rect;
    if(b&&r)rect={x:b.x+Math.max(0,r.x)*z,y:b.y+Math.max(0,r.y)*z,width:Math.min(r.width,r.vw-Math.max(0,r.x))*z,height:Math.min(r.height,r.vh-Math.max(0,r.y))*z,
     page:{x:b.x,y:b.y,width:b.width,height:b.height},contentWidth:p.win.getContentBounds().width}}catch{}
   return{ok:true,time:num(answer.time),duration:num(answer.duration),paused:!!answer.paused,rect};
  }catch{return{ok:false,error:'no-video'}}
 });

 // «حفظ المقطع»: the part is recorded from the page's own player (media-clip-recorder.js) and written to the file the
 // person picks; the answer comes when the file is written, progress comes as kinan:media-clip-progress.
 handle('media-panel-clip',async(p,request)=>{
  const{tab,wc}=active(p);if(!wc)return{ok:false,error:'mediaClipNoPlayer'};
  const clip=cleanClip(request);
  if(!clip)return{ok:false,error:'mediaClipRange'};
  return clipRecorder.record(p,wc,{url:String(request?.url||''),poster:String(request?.poster||''),title:tab?.title||'',...clip});
 });
 handle('media-panel-clip-cancel',async p=>({ok:clipRecorder.cancel(p)}));
 handle('media-panel-clip-reveal',async p=>({ok:clipRecorder.reveal(p)}));
 handle('media-panel-clip-recover',async p=>clipRecorder.recover(p));

 // One picture as a PNG data URL, fetched with the page's session (VPN, the site's sign-in and the page as Referer, as the
 // page itself fetched it): the shell shows it as the row's preview (thumb), decodes QR codes from it locally and opens it
 // in the screenshot editor. Nothing is written to disk here; the editor's own save is what writes, and it refuses in a
 // private window as before. nativeImage reads PNG and JPEG only (ICO too on Windows): every other picture a page can show
 // (WebP, AVIF, GIF, SVG, BMP, ICO) is read by Chromium in a hidden window of its own (image-decoder.js). Before this
 // (owner 2026-12-12) those rows had no preview: the «image.webp» rows and the 20×20 icon in the owner's screenshot.
 const pictureBytes=async(wc,address)=>{
  if(/^data:image\//i.test(address)){
   if(address.length>limits.maxBytes*3+4096)return null;
   const d=dataUrlBytes(address);return d&&d.bytes.length<=limits.maxBytes?{bytes:d.bytes,type:d.type}:null;
  }
  if(webURL(address)){
   const response=await sessionFetch(wc.session,address,{headers:{Referer:wc.getURL(),Accept:IMAGE_ACCEPT}});
   if(!response.ok){try{await response.body?.cancel?.()}catch{};return null}
   const bytes=await readBoundedResponse(response,limits.maxBytes);
   return bytes?{bytes,type:response.headers?.get?.('content-type')||''}:null;
  }
  if(address.startsWith('blob:')){
   const data=await wc.executeJavaScript(readFromPageScript+'('+JSON.stringify(address)+')',true);
   if(typeof data!=='string'||data.length>limits.maxBytes*3+4096)return null;
   const d=dataUrlBytes(data);return d&&d.bytes.length<=limits.maxBytes?{bytes:d.bytes,type:d.type}:null;
  }
  return null;
 };
 handle('media-panel-image-data',async(p,request)=>{
  const{wc}=active(p);if(!wc||wc.isDestroyed())return{ok:false,error:'no-page'};
  const address=String(typeof request==='string'?request:request?.url||'');
  const thumb=!!(request&&typeof request==='object'&&request.thumb);
  try{
   const got=await pictureBytes(wc,address);
   if(!got||!got.bytes.length||got.bytes.length>limits.maxBytes)return{ok:false,error:'mediaPanelImageFailed'};
   let name='';try{if(!/^(data|blob):/i.test(address))name=decodeURIComponent(new URL(address).pathname.split('/').filter(Boolean).pop()||'')}catch{}
   name=name.replace(/[\\/:*?"<>|]/g,'-').slice(0,120);
   const headerSize=imageDimensions(got.bytes);
   const bounds={edge:limits.edge,maxPixels:limits.editPixels};
   if(headerSize&&!pictureFits(headerSize,bounds))return{ok:false,error:'screenshotEditTooLarge'};
   const kind=sniffImage(got.bytes,got.type);
   const image=kind==='image/png'||kind==='image/jpeg'?nativeImage.createFromBuffer(got.bytes):null;
   if(image&&!image.isEmpty()){
    const size=image.getSize();
    if(size.width*size.height>limits.editPixels)return{ok:false,error:'screenshotEditTooLarge'};
    if(thumb){
     const scale=thumbScale(size.width,size.height);
     const small=scale<1?image.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale)),quality:'good'}):image;
     return{ok:true,dataUrl:'data:image/png;base64,'+small.toPNG().toString('base64'),width:size.width,height:size.height};
    }
    if(size.width*size.height>limits.editPixels)return{ok:false,error:'screenshotEditTooLarge'};
    return{ok:true,dataUrl:image.toDataURL(),name,width:size.width,height:size.height};
   }
   if(typeof imageDecoder!=='function')return{ok:false,error:'mediaPanelImageFailed'};
   const decoded=await imageDecoder(got.bytes,{mode:thumb?'thumb':'full',type:got.type,maxPixels:limits.editPixels});
   if(decoded?.tooLarge)return{ok:false,error:'screenshotEditTooLarge'};
   if(!decoded?.dataUrl)return{ok:false,error:'mediaPanelImageFailed'};
   return{ok:true,dataUrl:decoded.dataUrl,...(thumb?{}:{name}),width:decoded.width,height:decoded.height};
  }catch{return{ok:false,error:'mediaPanelImageFailed'}}
 });

 // The visible page as a picture, for QR codes on screen: captured in memory only, never saved.
 handle('media-panel-screenshot-data',async p=>{
  const{wc}=active(p);if(!wc||wc.isDestroyed())return{ok:false,error:'no-page'};
  try{
   const image=await wc.capturePage();
   if(!image||image.isEmpty())return{ok:false,error:'mediaPanelImageFailed'};
   const size=image.getSize();
   return{ok:true,dataUrl:image.toDataURL(),width:size.width,height:size.height};
  }catch{return{ok:false,error:'mediaPanelImageFailed'}}
 });
}

module.exports={registerMediaPanelIpc,readBoundedResponse};
