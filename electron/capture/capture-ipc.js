'use strict';
const {types}=require('node:util');
const fs=require('node:fs');
const path=require('node:path');
const {liveContents}=require('../page-state.js');
const SNAPSHOTS=require('../tab-snapshots.js');
// Copy/save decisions and the PDF writer are pure modules: their own QA files run them without Electron.
const {normalizeAfter,AFTER,planCapture,planPdf}=require('./capture-plan.js');
const {MAX_SIDE_POINTS,buildImagePdf,tilesFor}=require('../pdf/pdf-writer.js');
const {registerCaptureExtras,addHistory}=require('./capture-extras.js');
const EDITOR_FILES=require('../editor-files.js');
const {imageDimensions}=require('./image-dimensions.js');
// Capture IPC: full-page/visible/region screenshots and page-only video recording, new module (not moved from main.js).
// Full-page screenshots scroll the real page and stitch ordinary capturePage() frames (the same call 'visible'
// mode already relies on): the CDP debugger's captureBeyondViewport was tried first but Chromium only paints what
// is near the viewport in a headed window, so anything captured beyond it came back blank. A page taller than
// MAX_DIMENSION is written as several numbered PNGs (Chromium's own raster-surface limit). Region selection and the
// silent scroll pass that triggers lazy-loaded images both run in an isolated world so a page's own script never sees them.
// Recording draws the window's own capture stream (BrowserWindow.getMediaSourceId, no desktopCapturer prompt),
// cropped in the shell renderer to the active tab's own bounds, so the saved video holds the page only.

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore()/storeWriter  current profile data and the save-then-notify writer; notifyAll()  tell every window
const CAPTURE_WORLD=1998;
const MAX_DIMENSION=16000;
// A 64 MP cap keeps one capture under ~256 MB of raw pixels (plus one encoded
// part). The old code had no pixel limit and only a 128000px height cap.
const MAX_PIXELS=64000000;
// An edited PNG crosses the IPC bridge as base64, so it gets its own ceiling (about 190 MB of pixels decoded).
const MAX_EDIT_BYTES=60*1024*1024;
// The shell submits the finished WebM in one IPC call. Reject oversized recordings before copying or writing them.
const MAX_RECORD_BYTES=128*1024*1024;
// A PDF page (not a picture) has no 64 MP limit. It gets its own guards: a whole-page print that has not answered
// in a minute, or a document past 100 MB, is refused with its own message instead of writing a broken file.
const PDF_TIMEOUT_MS=60000;
const MAX_PDF_BYTES=100*1024*1024;
// A screenshot's PDF keeps the picture itself, so it is embedded as a high-quality JPEG (DCTDecode) and never
// resampled: 92 is visually lossless for UI text at 1 px = 1 pt.
const PDF_JPEG_QUALITY=92;
// What an image capture is written as. The clipboard always receives a lossless PNG whatever is chosen here, so a
// copied picture never carries the file's compression; only the file on disk uses JPG or WebP.
const IMAGE_ENCODINGS=Object.freeze(['png','jpg','webp']);
const IMAGE_JPEG_QUALITY=92;
const IMAGE_WEBP_QUALITY=90;
const imageEncoding=value=>IMAGE_ENCODINGS.includes(value)?value:'png';
// encodePicture answers the bytes and the extension that actually match: a build that cannot write WebP falls back
// to PNG instead of saving PNG bytes under a .webp name (electron/capture/webp-encode.js does the WebP encoding).
async function encodePicture(image,encoding,webpEncoder){
 if(encoding==='jpg'){const buffer=image.toJPEG(IMAGE_JPEG_QUALITY);if(buffer&&buffer.length)return{buffer,extension:'jpg'}}
 if(encoding==='webp'&&webpEncoder&&typeof webpEncoder.encode==='function'){
  const buffer=await webpEncoder.encode(image,IMAGE_WEBP_QUALITY);
  if(buffer&&buffer.length)return{buffer,extension:'webp'};
 }
 return{buffer:image.toPNG(),extension:'png'};
}
// The countdown runs inside the page, not in the shell: the shell is drawn behind the page during normal
// browsing, so anything it shows over a live page is invisible (see view-layout.js's restack).
const COUNTDOWN=seconds=>`(function(){return new Promise(function(resolve){
var left=${Math.round(seconds)};
var box=document.createElement('div');box.id='__kinanCaptureCountdown';
box.style.cssText='position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;pointer-events:none;'+
'width:96px;height:96px;border-radius:50%;display:flex;align-items:center;justify-content:center;'+
'background:rgba(17,17,20,.82);color:#fff;font:600 40px/1 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35)';
box.textContent=String(left);
document.documentElement.appendChild(box);
var done=false,timer=setInterval(function(){left--;if(left<=0)finish(true);else box.textContent=String(left)},1000);
// The number must be off the screen before the picture is taken: two painted frames after it is removed.
function finish(ok){if(done)return;done=true;clearInterval(timer);box.remove();window.__kinanCaptureCancel=null;
 var sent=false,send=function(){if(!sent){sent=true;resolve(ok)}};
 requestAnimationFrame(function(){requestAnimationFrame(function(){setTimeout(send,30)})});setTimeout(send,300)}
window.__kinanCaptureCancel=function(){finish(false)};
})})()`;
const CANCEL_IN_PAGE='window.__kinanCaptureCancel&&window.__kinanCaptureCancel()';
// Sticky and fixed elements repaint at the top of every frame, so a page like Google's results stitched one
// search header per frame. Before the stitch, sticky elements are dropped to 'relative' (they already sit in
// the flow, so nothing moves) and fixed ones are listed. After the first frame, the fixed ones are hidden with
// visibility, which takes no space and so cannot shift the stitch: each appears exactly once, at the top of
// the page where the reader actually sees it. Every touched element's own style is restored afterwards.
// (They are not re-anchored as 'absolute': an ancestor with a transform or filter would then place them
// somewhere else entirely, which is worse than the repetition being fixed.)
const FLATTEN_STICKY=`(function(){var kept=[],fixed=[];
var all=document.querySelectorAll('body *');
for(var i=0;i<all.length;i++){
 var el=all[i],pos='';
 try{pos=getComputedStyle(el).position}catch(e){continue}
 if(pos!=='fixed'&&pos!=='sticky')continue;
 kept.push({el:el,cssText:el.style.cssText});
 if(pos==='sticky')el.style.setProperty('position','relative','important');
 else fixed.push(el);
}
window.__kinanCaptureKept=kept;window.__kinanCaptureFixed=fixed;return kept.length})()`;
const HIDE_FIXED=`(function(){var fixed=window.__kinanCaptureFixed||[];
for(var i=0;i<fixed.length;i++){try{fixed[i].style.setProperty('visibility','hidden','important')}catch(e){}}
return fixed.length})()`;
const RESTORE_STICKY=`(function(){var kept=window.__kinanCaptureKept||[];
for(var i=0;i<kept.length;i++){try{kept[i].el.style.cssText=kept[i].cssText}catch(e){}}
window.__kinanCaptureKept=null;window.__kinanCaptureFixed=null;return true})()`;
const {regionOverlayScript}=require('./capture-overlay.js');
const LAZY_LOAD_PASS=`(function(){return new Promise(function(resolve){var d=document.scrollingElement||document.documentElement,y=d.scrollTop;d.scrollTo(0,d.scrollHeight);
setTimeout(function(){d.scrollTo(0,0);setTimeout(function(){d.scrollTo(0,y);resolve(true)},80)},180)})})()`;
const PAGE_METRICS=`(function(){var d=document.scrollingElement||document.documentElement;return{width:Math.ceil(d.scrollWidth||innerWidth),height:Math.ceil(d.scrollHeight||innerHeight),viewportWidth:innerWidth,viewportHeight:innerHeight}})()`;

// Blob comes in as a parameter (main passes `globalThis.Blob`): a channel module may not rely on a bare global that
// scripts/module-names-qa.js cannot see.
function registerCaptureIpc({handle,dialog,getStore,clipboard,ClipboardItem,Blob:BlobCtor,webpEncoder,storeWriter,notifyAll,app,shell,nativeImage,resizeView,BrowserWindow,ocr,closeLabel}){
 const folder=()=>path.join(app.getPath('downloads'),'KINAN Screenshots');
 function ensureFolder(){try{fs.mkdirSync(folder(),{recursive:true})}catch{}}
 // A store written by an older KINAN has no captureAfter: it reads as 'both', which is today's behaviour.
 const captureAfter=()=>normalizeAfter(getStore?.()?.captureAfter);
 // The clipboard is written here, in the main process, from the same PNG the user is about to see saved.
 // Electron 45 (this build) replaced the old clipboard with the W3C-style one: `clipboard.writeImage` does not
 // exist any more, and a picture goes in as `new ClipboardItem({'image/png': Blob})` through an async write.
 // The old call stays as the fallback for an older Electron, so either runtime copies.
 async function copyPng(pngBuffer){
  try{
   const image=nativeImage.createFromBuffer(pngBuffer);
   if(!image||image.isEmpty?.()||!image.getSize?.()?.width)return false;
   if(typeof clipboard.writeImage==='function'){clipboard.writeImage(image);return true}
   if(typeof clipboard.write==='function'&&typeof ClipboardItem==='function'){
    const blob=new BlobCtor([pngBuffer],{type:'image/png'});
    await clipboard.write([new ClipboardItem({'image/png':blob})]);
    return true;
   }
   return false;
  }catch{return false}
 }
 // A small JPEG for the corner card. Never the full picture: a 64 MP PNG as a data URL would be tens of megabytes
 // copied through IPC for a thumbnail nobody can see at that size.
 function thumbnail(image){
  try{
   const size=image&&typeof image.getSize==='function'?image.getSize():null;
   if(!size||!size.width||!size.height)return '';
   const width=Math.min(360,size.width);
   const small=width<size.width?image.resize({width,quality:'good'}):image;
   const jpeg=small.toJPEG(72);
   return jpeg&&jpeg.length?'data:image/jpeg;base64,'+jpeg.toString('base64'):'';
  }catch{return ''}
 }
 // One picture as PDF pages: a page is exactly the picture's size in points (1 px = 1 pt), and a side longer than
 // 200 in is cut into consecutive pages of at most 14400 px, so nothing is cropped or shrunk.
 function pdfPagesFromImage(image,pages){
  const size=image&&typeof image.getSize==='function'?image.getSize():null;
  if(!size||!size.width||!size.height)throw Object.assign(Error('pdf-bad-size'),{code:'pdf-failed'});
  if(size.width<=MAX_SIDE_POINTS&&size.height<=MAX_SIDE_POINTS){
   pages.push({width:size.width,height:size.height,jpeg:image.toJPEG(PDF_JPEG_QUALITY)});return pages;
  }
  for(const tile of tilesFor(size.width,size.height)){
   const part=image.crop(tile),partSize=part.getSize();
   pages.push({width:partSize.width,height:partSize.height,jpeg:part.toJPEG(PDF_JPEG_QUALITY)});
  }
  return pages;
 }
 function timestamp(){const d=new Date();const pad=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'_'+pad(d.getHours())+'-'+pad(d.getMinutes())+'-'+pad(d.getSeconds())}
 function recordDownload(filePath,bytes){
  const stored={id:'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),filename:path.basename(filePath),status:'completed',received:bytes,total:bytes,at:Date.now(),path:filePath,url:'',private:false,canResume:false,capture:true};
  storeWriter.update({apply:s=>{s.downloads.unshift(stored);s.downloads=s.downloads.slice(0,200);s.captureHistory=addHistory(s.captureHistory,stored.filename,stored.at)},notify:notifyAll});
 }
 function activeWc(p){return liveContents(p.tabs.find(t=>t.id===p.activeId))}
 // Whatever KINAN draws into a page (the countdown, the region picker) must always have a way out, even when the page
 // never gets the key: Escape in the page or in the shell, another tab, a navigation, a panel raised over the page, a
 // second capture or a dead page all end it with «cancelled».
 const CANCELLED=Symbol('cancelled'),waiting=new WeakMap();
 function cancellable(p,wc,work,timeoutMs=0){
  waiting.get(p)?.();
  return new Promise((resolve,reject)=>{
   let done=false,sawClear=!(p.overlayOpen&&!p.overlayPassive),timer=0,limit=0;
   const tabId=p.activeId,undo=[];
   const listen=(target,name,fn)=>{if(!target?.on)return;target.on(name,fn);undo.push(()=>target.removeListener(name,fn))};
   const end=(settle,value)=>{
    if(done)return;done=true;clearInterval(timer);clearTimeout(limit);for(const off of undo)off();
    if(waiting.get(p)===cancel)waiting.delete(p);settle(value);
   };
   const cancel=()=>{
    if(done)return;
    try{void wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:CANCEL_IN_PAGE}]).catch(()=>{})}catch{}
    end(resolve,CANCELLED);
   };
   const escape=(event,input)=>{if(input?.type==='keyDown'&&input.key==='Escape'){event.preventDefault();cancel()}};
   listen(wc,'before-input-event',escape);
   const shell=p.win?.webContents;if(shell&&shell!==wc)listen(shell,'before-input-event',escape);
   listen(wc,'did-start-navigation',(...args)=>{const d=args[0]?.url!==undefined?args[0]:{isSameDocument:args[2],isMainFrame:args[3]};if(d.isMainFrame&&!d.isSameDocument)cancel()});
   listen(wc,'destroyed',cancel);listen(wc,'render-process-gone',cancel);
   timer=setInterval(()=>{
    const raised=!!(p.overlayOpen&&!p.overlayPassive);if(!raised)sawClear=true;
    if(p.activeId!==tabId||wc.isDestroyed?.()||(raised&&sawClear))cancel();
   },150);
   if(timeoutMs)limit=setTimeout(()=>end(resolve,undefined),timeoutMs);
   waiting.set(p,cancel);
   work().then(value=>end(resolve,value),error=>end(reject,error));
  });
 }
 // The first picture after a layout change can fail on Windows (UnknownVizError); it succeeds a moment later.
 async function grab(wc,area){
  for(let attempt=0;;attempt++){
   try{const image=await wc.capturePage(area);if(!image.isEmpty?.()||attempt>=3)return image}catch(error){if(attempt>=3)throw error}
   await new Promise(r=>setTimeout(r,120));
  }
 }
 // A private window's explicitly requested file is written, but it never enters the shared downloads list or history.
 async function writeCapture(filePath,bytes,{exclusive=false}={}){
  if(!bytes?.length)throw Error('capture-empty');
  const tmp=filePath+'.'+require('node:crypto').randomUUID()+'.tmp';
  const fd=await fs.promises.open(tmp,'wx');
  try{
   try{await fd.writeFile(bytes);await fd.sync()}finally{await fd.close()}
   if(exclusive)await fs.promises.link(tmp,filePath);
   else await fs.promises.rename(tmp,filePath);
  }finally{await fs.promises.unlink(tmp).catch(()=>{})}
 }
 function saveBuffer(buffer,suffix,extension='png',isPrivate=false){
  ensureFolder();
  const filePath=path.join(folder(),'KINAN-'+timestamp()+suffix+'.'+extension);
  // Async: a tall page can produce a large PNG, and a synchronous write here
  // blocks every window (the main process) while the file is flushed.
  return writeCapture(filePath,buffer).then(()=>{if(!isPrivate)recordDownload(filePath,buffer.length);return filePath});
 }
 const savePdf=(buffer,isPrivate)=>saveBuffer(buffer,'','pdf',isPrivate);
 // The picture path shared by «visible» and «region»: copy and/or save exactly as the preference says, and never
 // lose a capture because one of the two failed.
 async function finishImage({image,width,height,parts=1},after,isPrivate,saveRequested,encoding){
  const plan=planCapture({after,parts,width,height,privateWindow:isPrivate,saveRequested});
  const out={ok:true,files:[],copied:false,saved:false,copyReason:'',encoding:'png',width:width||0,height:height||0};
  // The clipboard gets a PNG of the same picture, never the JPG/WebP file: a copy is lossless.
  if(plan.copy)out.copied=await copyPng(image.toPNG());
  if(!out.copied)out.copyReason=plan.copy?'copy-failed':plan.copyReason;
  const wantsSave=plan.save||(!out.copied&&!isPrivate);
  if(wantsSave){
   const picture=await encodePicture(image,encoding,webpEncoder);
   out.encoding=picture.extension;
   out.files.push(path.basename(await saveBuffer(picture.buffer,'',picture.extension,isPrivate)));
   out.saved=true;
  }
  if(!out.copied&&!out.saved)return{ok:false,error:plan.lost?'private':'copy-failed'};
  out.thumb=thumbnail(image);
  return out;
 }
 async function imagePdf(pages,after,isPrivate,saveRequested,thumb){
  const plan=planPdf({after,privateWindow:isPrivate,saveRequested});
  if(!plan.save)return{ok:false,error:'private'};
  const pdf=buildImagePdf(pages);
  if(pdf.length>MAX_PDF_BYTES)return{ok:false,error:'pdf-too-large'};
  const file=await savePdf(pdf,isPrivate);
  return{ok:true,files:[path.basename(file)],format:'pdf',pdfKind:'image',copied:false,saved:true,copyReason:'pdf',thumb:thumb||''};
 }
 // «Page PDF» keeps the page itself: real selectable text and working links, drawn by Chromium's own print engine.
 // No print dialog and no print page is involved. The 64 MP picture limit does not apply here.
 async function pagePdf(wc,after,isPrivate,saveRequested){
  const plan=planPdf({after,privateWindow:isPrivate,saveRequested});
  if(!plan.save)return{ok:false,error:'private'};
  let thumb='';
  try{thumb=thumbnail(await wc.capturePage())}catch{}
  let timer=0;
  const pdf=await Promise.race([
   wc.printToPDF({printBackground:true}),
   new Promise((_resolve,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('pdf-timeout'),{code:'pdf-timeout'})),PDF_TIMEOUT_MS)}),
  ]).finally(()=>clearTimeout(timer));
  if(!Buffer.isBuffer(pdf)||pdf.length<8||pdf.subarray(0,5).toString('latin1')!=='%PDF-')return{ok:false,error:'pdf-failed'};
  if(pdf.length>MAX_PDF_BYTES)return{ok:false,error:'pdf-too-large'};
  const file=await savePdf(pdf,isPrivate);
  return{ok:true,files:[path.basename(file)],format:'pdf',pdfKind:'page',copied:false,saved:true,copyReason:'pdf',thumb};
 }
 async function scrollTo(wc,y){
  // Answers after two painted frames: the position is reported at once, but a picture taken then can still show the old one.
  try{await wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:'new Promise(function(done){(document.scrollingElement||document.documentElement).scrollTop='+Math.max(0,y)+';requestAnimationFrame(function(){requestAnimationFrame(done)});setTimeout(done,300)})'}])}catch{}
 }
 // Answers false when the person cancelled the wait.
 async function countdown(p,wc,seconds){
  const delay=Math.min(60,Number(seconds));
  if(!Number.isFinite(delay)||delay<1)return true;
  try{
   // The limit covers a page that never answers (a frozen script, a throttled timer).
   const answer=await cancellable(p,wc,()=>wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:COUNTDOWN(delay)}]),delay*1000+2000);
   return answer!==CANCELLED&&answer!==false;
  }catch{await new Promise(r=>setTimeout(r,delay*1000));return true}
 }
 // Scrolls the real page and stitches ordinary capturePage() frames row-by-row, so nothing is ever
 // captured outside what Chromium actually painted. The last frame is bottom-aligned (not top-aligned)
 // when it would otherwise run past the page end, and only its unseen rows are kept, so stitched frames
 // never duplicate a row.
 async function capturePageFull(wc,totalHeight,viewportWidth,onPart){
  const originalScroll=Number(await wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,
   [{code:'(document.scrollingElement||document.documentElement).scrollTop'}]).catch(()=>0))||0;
  await scrollTo(wc,0);
  try{await wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:FLATTEN_STICKY}])}catch{}
  await new Promise(r=>setTimeout(r,120));
  // totalHeight and scrollTop are CSS pixels; a picture is in screen pixels (Windows scaling, page zoom). Rows are
  // counted in picture pixels, and each frame is lined up from where the page really scrolled to.
  let width=0,y=0,guard=0,frames=0,rowBytes=0,ratio=1,total=0;
  const scrollTop=async()=>Number(await wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:'(document.scrollingElement||document.documentElement).scrollTop'}]).catch(()=>0))||0;
  // Rows are written out as soon as a 16000px part is complete. The old code held
  // the whole page, then Buffer.concat() copied it again, then each slice was
  // encoded: a long page could allocate several hundred MB at once.
  let pending=[],pendingRows=0,partIndex=0;
  const flush=async()=>{
   if(!pendingRows)return;
   const buffer=Buffer.concat(pending,pendingRows*rowBytes);
   const rows=pendingRows;pending=[];pendingRows=0;
   await onPart(buffer,rows,partIndex++,width);
  };
  const append=async(rowsBuffer,rows)=>{
   if(rowsBuffer.length!==rows*rowBytes)throw Error('capture-frame-size');
   for(let offset=0;offset<rows;){
    const take=Math.min(rows-offset,MAX_DIMENSION-pendingRows);
    pending.push(rowsBuffer.subarray(offset*rowBytes,(offset+take)*rowBytes));
    pendingRows+=take;offset+=take;
    if(pendingRows===MAX_DIMENSION)await flush();
   }
  };
  try{
   while((!total||y<total)&&guard++<4000){
    const top=await scrollTop();
    const image=await grab(wc);
    const size=image.getSize();
    if(!size.width||!size.height)break;
    if(!width){
     width=size.width;rowBytes=size.width*4;ratio=viewportWidth>0?size.width/viewportWidth:1;
     total=Math.max(1,Math.round(totalHeight*ratio));
     if(width*total>MAX_PIXELS)throw new Error('capture-too-large');
    }
    if(size.width!==width)throw Error('capture-frame-size');
    const skip=Math.max(0,Math.min(size.height,y-Math.round(top*ratio)));
    const take=Math.min(size.height-skip,total-y);
    if(take<=0)break;
    await append(image.toBitmap().slice(skip*rowBytes,(skip+take)*rowBytes),take);
    y+=take;frames++;
    if(y>=total)break;
    // The first frame keeps the fixed header, every later one drops it, so it is in the image once.
    if(frames===1)try{await wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:HIDE_FIXED}])}catch{}
    await scrollTo(wc,y/ratio);
    await new Promise(r=>setTimeout(r,90));
   }
   if(!total||y!==total)throw Error('capture-incomplete');
   await flush();
  }finally{
   try{await wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:RESTORE_STICKY}])}catch{}
   await scrollTo(wc,originalScroll);
  }
  return{width,height:y};
 }

 // Tab hover preview (Settings › Appearance; tab-snapshots.js keeps the pictures). id: a tab on screen (the one in
 // front, or the other pane of a split) is pictured now and its picture returned; any other tab answers the picture
 // taken when it was last on screen, or null. id null: previews are off, so the window drops its pictures and stops
 // taking them. Pictures go to the window only and are never saved.
 handle('tab-preview',async(p,id)=>{
  if(id===null){SNAPSHOTS.clear(p);return null}
  const tab=typeof id==='number'?p.tabs.find(t=>t.id===id):null;if(!tab)return null;
  p.tabSnapshotsOn=true;
  const wc=liveContents(tab),onScreen=!!wc&&p.win.contentView.children.includes(tab.view);
  return (onScreen?await SNAPSHOTS.take(p,tab):null)||SNAPSHOTS.get(p,tab);
 });
 handle('capture-prefs',()=>({folder:folder(),after:captureAfter()}));
 // The capture preference itself (copy / save / both). Refused for a private window by channel-policy.js, and the
 // handler refuses it again so a policy change can never make a private window write the shared profile.
 handle('capture-prefs-set',(p,patch)=>{
  if(p?.private)return{ok:false,error:'private'};
  const after=patch&&typeof patch==='object'?patch.after:undefined;
  if(after===undefined)return{ok:true,after:captureAfter()};
  if(!AFTER.includes(after))return{ok:false,error:'invalid'};
  const written=storeWriter.update({apply:s=>{s.captureAfter=after}});
  return written?.ok?{ok:true,after}:{ok:false,error:'failed'};
 });
 handle('capture-folder-open',()=>{ensureFolder();return shell.openPath(folder())});

 // The editor works on the file that was just written. Only a bare file name inside the screenshots folder is accepted,
 // so the shell can never ask this process to read anything else; a private window is refused by policy and again here.
 const EDIT_NAME=/^[^\\/:*?"<>|]+\.(png|jpe?g|webp)$/i;
 // A picture opened from elsewhere on the computer (Open with, Downloads, the media panel, the editor's picker) comes
 // as the token main gave it (editor-files.js), never as a path: its own file is used, wherever it is.
 function editFile(name){
  if(EDITOR_FILES.isToken(name))return EDITOR_FILES.pathOf(name);
  const base=path.basename(String(name||''));
  if(!EDIT_NAME.test(base))return null;
  const filePath=path.join(folder(),base);
  if(path.dirname(filePath)!==folder())return null;
  return filePath;
 }
 // A picture larger than this is not opened in the editor: replaying an operation list at that size freezes the window.
 const MAX_EDIT_PIXELS=24000000;
 const boundedPixels=({width,height}={},limit=MAX_EDIT_PIXELS)=>Number.isInteger(width)&&Number.isInteger(height)&&
  width>0&&height>0&&width<=16384&&height<=16384&&width*height<=limit;
 const imageKind=bytes=>imageDimensions(bytes)?.kind||'';
 const headerFits=(bytes,limit)=>boundedPixels(imageDimensions(bytes)||{},limit);
 async function sameFile(first,second){
  const normalized=value=>process.platform==='win32'?path.resolve(value).toLowerCase():path.resolve(value);
  if(normalized(first)===normalized(second))return true;
  const [a,b]=await Promise.all([fs.promises.stat(first).catch(()=>null),fs.promises.stat(second).catch(()=>null)]);
  return !!(a&&b&&a.ino&&a.ino===b.ino&&a.dev===b.dev);
 }
 async function readEditFile(filePath){
  const fd=await fs.promises.open(filePath,'r');
  try{
   const stat=await fd.stat();
   if(!stat.isFile())return null;
   if(stat.size>MAX_EDIT_BYTES)return null;
   const buffer=Buffer.alloc(stat.size);
   let size=0;
   while(size<buffer.length){
    const {bytesRead}=await fd.read(buffer,size,buffer.length-size,size);
    if(!bytesRead)break;
    size+=bytesRead;
   }
   return buffer.subarray(0,size);
  }finally{await fd.close()}
 }
 handle('capture-edit-load',async(p,name)=>{
  if(p?.private)return{ok:false,error:'private'};
  const filePath=editFile(name);if(!filePath)return{ok:false,error:'invalid'};
  try{
   const buffer=await readEditFile(filePath);
   if(!buffer||!headerFits(buffer,MAX_PIXELS))return{ok:false,error:'too-large'};
   const image=nativeImage.createFromBuffer(buffer);
   const size=image&&!image.isEmpty()?image.getSize():null;
   if(!size?.width||!size?.height)return{ok:false,error:'failed'};
   if(!boundedPixels(size,MAX_PIXELS))return{ok:false,error:'too-large'};
   // A lossless PNG of the file, whatever it is on disk, so the editor's pixels are the captured pixels.
   const png=image.toPNG();if(png.length>MAX_EDIT_BYTES)return{ok:false,error:'too-large'};
   return{ok:true,dataUrl:'data:image/png;base64,'+png.toString('base64'),name:path.basename(filePath),token:EDITOR_FILES.register(filePath),width:size.width,height:size.height};
  }catch{return{ok:false,error:'failed'}}
 });
 // The edited picture is written as a new file next to the original (never over it) and copied as a PNG. A capture
 // («KINAN Screenshots») gets a new KINAN-…-edit.png there; a picture opened from elsewhere is written beside its own
 // file as «<name>-edit.<ext>» (a JPEG stays a JPEG), owner 2026-12-12: it used to land in the screenshots folder.
 handle('capture-edit-save',async(p,payload)=>{
  if(p?.private)return{ok:false,error:'private'};
  const dataUrl=payload&&typeof payload.dataUrl==='string'?payload.dataUrl:'';
  if(dataUrl.length>4*Math.ceil(MAX_EDIT_BYTES/3)+32)return{ok:false,error:'too-large'};
  const match=/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if(!match)return{ok:false,error:'invalid'};
  try{
   const buffer=Buffer.from(match[1],'base64');
   if(!buffer.length||buffer.length>MAX_EDIT_BYTES)return{ok:false,error:'too-large'};
   if(imageKind(buffer)!=='png')return{ok:false,error:'invalid'};
   if(!headerFits(buffer,MAX_EDIT_PIXELS))return{ok:false,error:'too-large'};
   const image=nativeImage.createFromBuffer(buffer);
   const size=image&&!image.isEmpty()?image.getSize():null;
   if(!boundedPixels(size||{}))return{ok:false,error:'too-large'};
   const copied=await copyPng(buffer);
   const original=EDITOR_FILES.pathOf(payload?.token);
   if(original){
    const target=EDITOR_FILES.editTarget(original,{transparent:payload?.transparent===true});if(!target)return{ok:false,error:'failed'};
    await writeCapture(target.filePath,target.jpeg?image.toJPEG(92):buffer,{exclusive:true});
    return{ok:true,file:path.basename(target.filePath),token:EDITOR_FILES.register(target.filePath),beside:true,copied,width:size.width,height:size.height};
   }
   const filePath=await saveBuffer(buffer,'-edit','png');
   return{ok:true,file:path.basename(filePath),copied,width:size.width,height:size.height};
  }catch{return{ok:false,error:'failed'}}
 });

 // Unified editor export (67): a compressed/converted copy (PNG/JPG/WebP) written next to the captures, never
 // over the original. The bytes are checked as a real picture of the claimed kind before anything is written.
 handle('capture-edit-export',async(p,payload)=>{
  if(p?.private)return{ok:false,error:'private'};
  const kinds={png:'image/png',jpeg:'image/jpeg',webp:'image/webp',bmp:'image/png',tiff:'image/png',gif:'image/png'};
  const format=payload&&Object.prototype.hasOwnProperty.call(kinds,payload.format)?payload.format:'';
  const dataUrl=payload&&typeof payload.dataUrl==='string'?payload.dataUrl:'';
  if(dataUrl.length>4*Math.ceil(MAX_EDIT_BYTES/3)+32)return{ok:false,error:'too-large'};
  const match=format&&new RegExp('^data:'+kinds[format].replace('/','\\/')+';base64,([A-Za-z0-9+/=]+)$').exec(dataUrl);
  if(!match)return{ok:false,error:'invalid'};
  try{
   const buffer=Buffer.from(match[1],'base64');
   if(!buffer.length||buffer.length>MAX_EDIT_BYTES)return{ok:false,error:'too-large'};
   if(imageKind(buffer)!==kinds[format].slice(6))return{ok:false,error:'invalid'};
   if(!headerFits(buffer,MAX_EDIT_PIXELS))return{ok:false,error:'too-large'};
   const image=nativeImage.createFromBuffer(buffer);
   const size=image&&!image.isEmpty()?image.getSize():null;
   if(!boundedPixels(size||{}))return{ok:false,error:'failed'};
   const ext=format==='jpeg'?'jpg':format;
   const name=path.parse(path.basename(String(payload.name||'image'))).name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100)||'image';
   const choice=await dialog.showSaveDialog(p.win,{defaultPath:path.join(app.getPath('downloads'),name+'-export.'+ext),filters:[{name:ext.toUpperCase(),extensions:[ext]}]});
   if(choice.canceled||!choice.filePath)return {ok:false,error:'cancelled'};
   const filePath=choice.filePath;
   if(path.extname(filePath).toLowerCase()!=='.'+ext)return {ok:false,error:'extension'};
   const original=EDITOR_FILES.pathOf(payload?.token);
   if(original&&await sameFile(original,filePath))return{ok:false,error:'original'};
   const output=['bmp','gif','tiff'].includes(format)?await require('./raster-export.js').encodeRaster(format,image):buffer;
   await writeCapture(filePath,output);
   return{ok:true,file:path.basename(filePath),bytes:output.length,width:size.width,height:size.height};
  }catch{return{ok:false,error:'failed'}}
 });

 registerCaptureExtras({handle,getStore,editFile,clipboard,nativeImage,BrowserWindow,ocr,closeLabel});

 // The picker works on a frozen frame of the page: the area is adjusted with handles, ratios and a loupe that shows
 // the very pixels the crop will take, and only the confirmed rectangle comes back (same shape as before).
 // The confirmed area is cut out of that same frozen frame (kept here, per window), so what the person saw is what
 // they get, and nothing the picker draws (frame, handles, loupe) can ever be in the picture.
 const frozen=new WeakMap();
 handle('capture-select-region',async(p,options={})=>{
  if(options?.cancel){waiting.get(p)?.();return null}
  waiting.get(p)?.();frozen.delete(p);
  const wc=activeWc(p);if(!wc)return null;
  try{
   // The wait comes before the freeze: it is there to open a menu or a hover state that should be in the picture.
   if(!await countdown(p,wc,options?.delay))return null;
   let view=null;
   try{view=await wc.executeJavaScript('({width:innerWidth,height:innerHeight})',true)}catch{}
   const shot=await grab(wc);
   const jpeg=shot.isEmpty?.()?null:shot.toJPEG(90);
   // Without the frame the picker would be a black sheet over the page: better to say the capture failed.
   if(!jpeg||!jpeg.length)return{error:'failed'};
   const code=regionOverlayScript({image:'data:image/jpeg;base64,'+jpeg.toString('base64'),width:view?.width||0,height:view?.height||0,hint:String(options?.hint||'').slice(0,160)});
   wc.focus?.();
   const rect=await cancellable(p,wc,()=>wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code}]));
   if(rect===CANCELLED||!rect)return null;
   if(view?.width>0&&view?.height>0)frozen.set(p,{wc,image:shot,view});
   return rect;
  }catch{return{error:'failed'}}
 });
 // A screenshot answers with the old fields (ok, files) and adds what happened to it: copied, saved, copyReason
 // (why a copy did not happen), format and a small thumb for the corner card. Nothing old changed meaning.
 handle('capture-screenshot',async(p,options={})=>{
  const wc=activeWc(p);
  if(!wc)return{ok:false,error:'no-page'};
  const opts=options&&typeof options==='object'?options:{};
  const mode=['region','visible','full'].includes(opts.mode)?opts.mode:'visible';
  const format=opts.format==='pdf'?'pdf':'image';
  // «page PDF» is the default for a full page; «image PDF» is the alternative for anyone who wants it to look
  // exactly as it did on screen. Any other capture is an image PDF, since there is no page to print.
  const pdfKind=format==='pdf'&&mode==='full'&&opts.pdfKind!=='image'?'page':'image';
  const isPrivate=!!p.private,saveRequested=opts.saveToDisk===true,encoding=imageEncoding(opts.encoding);
  // In Private, the current action is a per-window renderer choice, not a shared preference. Never
  // fall into the file-writing stitch path without a distinct user-requested save.
  const after=isPrivate?(saveRequested?(opts.after==='both'?'both':'save'):'copy'):captureAfter();
  try{
   if(!await countdown(p,wc,opts.delay))return{ok:false,error:'cancelled'};
   if(format==='pdf'&&pdfKind==='page')return await pagePdf(wc,after,isPrivate,saveRequested);
   if(mode==='visible'||mode==='region'){
    let area;
    if(mode==='region'){
     const rect=opts.rect;
     if(!rect||!Number.isFinite(rect.width)||!Number.isFinite(rect.height)||rect.width<2||rect.height<2)return{ok:false,error:'no-selection'};
     area={x:Math.max(0,Math.round(rect.x)),y:Math.max(0,Math.round(rect.y)),width:Math.round(rect.width),height:Math.round(rect.height)};
    }
    const still=mode==='region'?frozen.get(p):null;frozen.delete(p);
    let image;
    if(still&&still.wc===wc){
     const full=still.image.getSize(),sx=full.width/still.view.width,sy=full.height/still.view.height;
     const x=Math.min(full.width-1,Math.round(area.x*sx)),y=Math.min(full.height-1,Math.round(area.y*sy));
     image=still.image.crop({x,y,width:Math.max(1,Math.min(full.width-x,Math.round(area.width*sx))),height:Math.max(1,Math.min(full.height-y,Math.round(area.height*sy)))});
    }else{
     // No frozen frame (a caller with its own rectangle): CSS pixels become view pixels through the page zoom.
     const zoom=wc.getZoomFactor?.()||1;
     image=await grab(wc,area&&Object.fromEntries(Object.entries(area).map(([k,v])=>[k,Math.round(v*zoom)])));
    }
    const size=image.getSize();
    if(!size?.width||!size?.height)return{ok:false,error:'failed'};
    if(format==='pdf'){
     const pages=pdfPagesFromImage(image,[]);
     return await imagePdf(pages,after,isPrivate,saveRequested,thumbnail(image));
    }
    return await finishImage({image,width:size.width,height:size.height},after,isPrivate,saveRequested,encoding);
   }
   if(isPrivate&&format==='pdf'&&!saveRequested)return{ok:false,error:'private'};
   // Copy-only must not write files, even when the picture cannot fit on the clipboard.
   const fullCopyOnly=format==='image'&&after==='copy'&&!saveRequested;
   // Full page: a silent isolated-world pass first (lazy images), then scroll+stitch (see capturePageFull).
   try{await wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:LAZY_LOAD_PASS}])}catch{}
   // A scrollbar would be stitched into every frame, and smooth scrolling would picture the page mid-way.
   let stitchCss='';try{stitchCss=await wc.insertCSS?.('html{scrollbar-width:none!important;scroll-behavior:auto!important}::-webkit-scrollbar{display:none!important}')}catch{}
   try{
   const metrics=await wc.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD,[{code:PAGE_METRICS}]);
   const totalHeight=Math.max(1,Math.min(metrics?.height||metrics?.viewportHeight||800,MAX_DIMENSION*8));
   const multi=totalHeight>MAX_DIMENSION,files=[],pdfPages=[];
   let firstImage=null,firstWidth=0,firstHeight=0,partCount=0;
   const full=await capturePageFull(wc,totalHeight,metrics?.viewportWidth,async(buffer,rows,index,width)=>{
    partCount++;
    if(fullCopyOnly&&partCount>1)return;
    const image=nativeImage.createFromBitmap(buffer,{width,height:rows});
    if(partCount===1){firstImage=image;firstWidth=width;firstHeight=rows}
    // A PDF converts every part to JPEG now and drops the raw bitmap, so a long page is never held in memory
    // twice; the parts become consecutive pages of the same document.
    if(format==='pdf')pdfPagesFromImage(image,pdfPages);
    else if(!fullCopyOnly){
     const picture=await encodePicture(image,encoding,webpEncoder);
     files.push(path.basename(await saveBuffer(picture.buffer,multi?'-'+String(index+1).padStart(2,'0'):'',picture.extension,isPrivate)));
    }
    await new Promise(resolve=>setImmediate(resolve));
   });
   if(!full.width||!full.height||!partCount)return{ok:false,error:'failed'};
   if(format==='pdf')return await imagePdf(pdfPages,after,isPrivate,saveRequested,thumbnail(firstImage));
   if(fullCopyOnly){
    const plan=planCapture({after,parts:partCount,width:firstWidth,height:firstHeight});
    if(!plan.copy)return{ok:false,error:'too-large',copyReason:plan.copyReason};
    if(!await copyPng(firstImage.toPNG()))return{ok:false,error:'copy-failed'};
    return{ok:true,files:[],copied:true,saved:false,copyReason:'',encoding:'png',width:full.width,height:full.height,thumb:thumbnail(firstImage)};
   }
   // A page split into several files is saved only: a stitched multi-file capture has no single clipboard picture.
   const plan=planCapture({after,parts:files.length,width:firstWidth,height:firstHeight,privateWindow:isPrivate,saveRequested});
   let copied=false;
   // One part: the picture the stitch already has is copied as lossless PNG (a JPG or WebP file cannot be decoded back
   // into a clipboard image by every Electron build). Several parts have no single clipboard picture.
   if(plan.copy&&files.length===1&&firstImage)copied=await copyPng(firstImage.toPNG());
   return{ok:true,files,copied,saved:files.length>0,copyReason:copied?'':(plan.copyReason||'copy-failed'),encoding,width:firstWidth||0,height:full.height||firstHeight||0,thumb:thumbnail(firstImage)};
   }finally{if(stitchCss)try{await wc.removeInsertedCSS(stitchCss)}catch{}}
  }catch(e){
   const code=e?.code;
   if(code==='pdf-timeout'||code==='pdf-failed'||code==='pdf-too-large')return{ok:false,error:code};
   return{ok:false,error:e?.message==='capture-too-large'?'too-large':'failed'};
  }
 });

 let recording=null;
 // Reserves a strip above the page for the shell's own active recording bar.
 function setCapturing(p,value){
  if(!!p.capturingVideo===value)return;
  p.capturingVideo=value;
  if(!p.win?.isDestroyed?.())resizeView(p);
 }
 function releaseRecording(session){
  if(recording!==session)return;
  recording=null;
  for(const off of session.cleanup)off();
  if(!session.active)waiting.get(session.p)?.();
  setCapturing(session.p,false);
 }
 // Hold ownership before the countdown awaits, and only let its own window cancel or save it.
 handle('capture-record-start',async(p,options={})=>{
  const wc=activeWc(p),tab=p.tabs.find(t=>t.id===p.activeId);
  // A redundant start should not make the shell cancel the already-running session.
  if(recording)return{ok:false,error:'cancelled'};
  if(!wc||!tab?.view)return{ok:false};
  const session={p,wc,active:false,saving:false,cleanup:[]};
  recording=session;
  const listen=(target,event)=>{
   if(!target?.once)return;
   const stop=()=>releaseRecording(session);
   target.once(event,stop);
   session.cleanup.push(()=>target.removeListener(event,stop));
  };
  listen(p.win,'closed');
  listen(p.win?.webContents,'render-process-gone');
  listen(wc,'destroyed');
  try{
   if(!await countdown(p,wc,options?.delay)||recording!==session||activeWc(p)!==wc)return{ok:false,error:'cancelled'};
   const sourceId=p.win.getMediaSourceId();
   setCapturing(p,true);
   const bounds=tab.view.getBounds();
   session.active=true;
   return{ok:true,sourceId,bounds};
  }catch{return{ok:false}}
  finally{if(!session.active)releaseRecording(session)}
 });
 handle('capture-record-cancel',async p=>{
  if(recording?.p===p&&!recording.saving)releaseRecording(recording);
  return true;
 });
 handle('capture-record-save',async(p,payload)=>{
  const session=recording;
  if(!session?.active||session.p!==p||session.saving)return{ok:false};
  session.saving=true;
  try{
   const input=payload?.buffer,view=types.isArrayBufferView(input);
   if(!view&&!types.isArrayBuffer(input))return{ok:false};
   if(!input.byteLength||input.byteLength>MAX_RECORD_BYTES)return{ok:false};
   const bytes=view?Buffer.from(input.buffer,input.byteOffset,input.byteLength):Buffer.from(input);
   setCapturing(p,false);
   ensureFolder();
   const filePath=path.join(folder(),'KINAN-'+timestamp()+'.webm');
   await writeCapture(filePath,bytes);
   recordDownload(filePath,bytes.length);
   return{ok:true,file:path.basename(filePath)};
  }catch{return{ok:false}}
  finally{releaseRecording(session)}
 });
}
module.exports={registerCaptureIpc};
