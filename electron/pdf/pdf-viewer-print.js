'use strict';
const {fileErrorCode}=require('../error-log.js');
// The print button inside Chromium's PDF viewer (hark/pdf-print-fix). The viewer is Chromium's own extension page,
// chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html, in a frame of the tab. Its print button (and a page
// asking an embedded PDF to print) goes CustomEvent('print') -> onPrint_() -> controller.print(), straight to Chromium's
// native print: window.print is never called, so page-preload.js never saw it and Windows' own dialog opened instead
// of KINAN's preview. Here, when that frame finishes loading in a KINAN tab, the controller's print is swapped for a
// wake-up of main (the promise of frame.executeJavaScript: no IPC channel, nothing a website can reach), and main
// opens the same preview as Ctrl+P:
//   - a PDF opened in a tab is previewed as itself (printToPDF of a PDF tab is the document's own pages);
//   - a PDF embedded in a page (<embed>, <object>, <iframe>) is previewed alone: its bytes are copied to a temporary
//     file and opened in a hidden sandboxed webContents the preview owns and closes (with the file) when it closes;
//   - «استخدم مربع طباعة ويندوز» (windowsPrintDialog) runs the viewer's original print, as before.
// Not hooked: the preview's own paper (a PDF viewer that is not a tab), a Quick Peek, a card. Ctrl+P inside the viewer
// already reaches the tab's before-input-event (KINAN's shortcut, the same preview); Ctrl+Shift+P and the preview's
// native-window button keep Windows' dialog. If anything fails the viewer's original print runs, never nothing.
const VIEWER_ORIGIN='chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai';
const MAX_PDF_BYTES=200*1024*1024;
const VIEWER_READY_MS=10000;

// Runs in the viewer frame. Swaps print on the controllers' prototypes once (the plugin controller and, in
// annotation mode, the ink controller), keeps the original as __kinanPrint, and resolves when print is asked for.
// A print asked for between two waits is kept, not lost.
const HOOK=`(()=>new Promise(resolve=>{
 const state=window.__kinanPdfPrintState||(window.__kinanPdfPrintState={wake:null,queued:0,installing:false});
 state.wake=resolve;
 if(state.queued>0){state.queued--;state.wake=null;resolve('print');return}
 if(window.__kinanPdfPrint===true||state.installing)return;
 state.installing=true;
 const controllers=()=>{const viewer=document.querySelector('pdf-viewer');return viewer?[viewer.pluginController_,viewer.currentController].filter(Boolean):[]};
 window.__kinanPdfPrintNative=0;
 window.__kinanPdfPrintNativeRun=()=>{
  window.__kinanPdfPrintNative++;
  const viewer=document.querySelector('pdf-viewer'),controller=viewer&&(viewer.currentController||viewer.pluginController_);
  const original=controller&&Object.getPrototypeOf(controller).__kinanPrint;
  if(typeof original==='function')return original.call(controller);
 };
 const wake=()=>{const s=window.__kinanPdfPrintState;if(s.wake){const w=s.wake;s.wake=null;w('print')}else s.queued++};
 const install=()=>{
  const found=controllers();
  if(!found.length)return false;
  for(const controller of found){
   const proto=Object.getPrototypeOf(controller);
   if(!proto||Object.prototype.hasOwnProperty.call(proto,'__kinanPrint')||typeof proto.print!=='function')continue;
   Object.defineProperty(proto,'__kinanPrint',{value:proto.print});
   proto.print=function print(){wake()};
  }
  window.__kinanPdfPrint=true;state.installing=false;
  return true;
 };
 if(install())return;
 let tries=0;
 const timer=setInterval(()=>{if(install()||++tries>200){clearInterval(timer);state.installing=false}},50);
}))()`;
// Runs in the viewer frame: the document's own address (originalUrl) and whether the viewer has laid it out.
const VIEWER_STATE=`(()=>{const viewer=document.querySelector('pdf-viewer');
 return {url:String(viewer&&viewer.originalUrl||''),ready:!!(viewer&&viewer.documentDimensions)}})()`;

function frameKey(frame){try{return frame.processId+':'+frame.routingId}catch{return ''}}
function isViewerFrame(frame){try{return String(frame?.url||'').startsWith(VIEWER_ORIGIN+'/')}catch{return false}}
function sameFrame(a,b){return !!a&&!!b&&frameKey(a)===frameKey(b)}
async function viewerState(frame){
 try{return await frame.executeJavaScript(VIEWER_STATE,false)}catch{return {url:'',ready:false}}
}
// Ctrl+P may start in the shell rather than the viewer hook. Recognize a top-level PDF by its
// trusted viewer's original URL, not a filename extension or an embedded PDF inside an HTML page.
async function isTopLevelPdfViewer(source){
 try{
  const main=source?.mainFrame;if(!main?.url)return false;
  for(const child of main.frames||[]){
   if(!isViewerFrame(child))continue;
   const {url}=await viewerState(child);
   if(url&&url===main.url)return true;
  }
 }catch{}
 return false;
}
function looksLikePdf(bytes){
 if(!bytes||!bytes.length)return false;
 return Buffer.from(bytes.subarray(0,1024)).toString('latin1').includes('%PDF-');
}
function fileStem(text){return String(text||'').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80)}

function createPdfViewerPrint({webFrameMain,webContentsApi,app,fs,path,pathToFileURL,findPageOwner,getStore,
 openPrintPreview,sessionFetch,removeFile,nativeText=key=>key,onViewer=()=>{}}){
 const armed=new Set();
 let sequence=0;
 function runNative(frame){
  try{if(frame&&!frame.detached)void frame.executeJavaScript('window.__kinanPdfPrintNativeRun&&window.__kinanPdfPrintNativeRun()',true).catch(()=>{})}catch{}
 }
  // The PDF's bytes: through the tab's own session (its cookies and sign-ins) for http(s), decoded for data:, and
 // read by the page itself for blob: (only the page that made a blob can read it).
 async function pdfBytes(wc,frame,url){
  const scheme=String(url).split(':')[0].toLowerCase();
  if(scheme==='http'||scheme==='https'){
   const response=await sessionFetch(wc.session,url,{credentials:'include'});
   if(!response.ok)return null;
   const length=Number(response.headers.get('content-length')||0);
   if(length>MAX_PDF_BYTES)return null;
   const bytes=Buffer.from(await response.arrayBuffer());
   return bytes.length<=MAX_PDF_BYTES?bytes:null;
  }
  if(scheme==='data'){
   const response=await fetch(url);
   return Buffer.from(await response.arrayBuffer());
  }
  if(scheme==='blob'&&frame?.parent){
   const encoded=await frame.parent.executeJavaScript(`fetch(${JSON.stringify(url)}).then(r=>r.blob()).then(b=>b.size>${MAX_PDF_BYTES}?'':new Promise(done=>{const reader=new FileReader();reader.onload=()=>done(String(reader.result).split(',')[1]||'');reader.onerror=()=>done('');reader.readAsDataURL(b)})).catch(()=>'')`,false);
   return encoded?Buffer.from(encoded,'base64'):null;
  }
  return null;
 }
 // An embedded PDF on its own: a temporary copy in a hidden sandboxed webContents, ready once the viewer laid it out.
 async function pdfCopy(wc,frame,url){
  let bytes=null;
  try{bytes=await pdfBytes(wc,frame,url)}catch(error){console.warn('PDF print could not read the document:',fileErrorCode(error))}
  if(!looksLikePdf(bytes))return null;
  const file=path.join(app.getPath('temp'),'kinan-pdf-source-'+Date.now().toString(36)+'-'+(++sequence)+'.pdf');
  try{fs.writeFileSync(file,bytes)}catch(error){console.warn('PDF print could not write its copy:',fileErrorCode(error));return null}
  let copy;
  try{copy=webContentsApi.create({sandbox:true,contextIsolation:true,nodeIntegration:false,plugins:true})}
  catch(error){try{removeFile(file,fs)}catch{};throw error}
  try{copy.setWindowOpenHandler(()=>({action:'deny'}))}catch{}
  try{copy.setAudioMuted(true)}catch{}
  try{copy.on('will-navigate',event=>event.preventDefault())}catch{}
  copy.once('destroyed',()=>removeFile(file,fs));
  try{await copy.loadURL(pathToFileURL(file).href)}catch{}
  const end=Date.now()+VIEWER_READY_MS;
  while(Date.now()<end&&!copy.isDestroyed()){
   const viewer=copy.mainFrame.framesInSubtree.find(isViewerFrame);
   if(viewer&&(await viewerState(viewer)).ready)return copy;
   await new Promise(resolve=>setTimeout(resolve,80));
  }
  try{copy.close({waitForBeforeUnload:false})}catch{}
  return null;
 }
 async function onPrint(wc,frame){
  if(wc.isDestroyed()||frame.detached)return;
  const owner=findPageOwner(wc);
  if(!owner||getStore()?.windowsPrintDialog){runNative(frame);return}
  const {url}=await viewerState(frame);
  let main=null;try{main=wc.mainFrame}catch{}
  // The tab is the PDF itself: the viewer sits right under the top frame, which shows the same address.
  const fullPage=!!main&&sameFrame(frame.parent,main)&&(!url||String(main.url)===url);
  let copy=null;
  try{
   if(fullPage){
    if(await openPrintPreview(owner.p,wc,{pdfSource:true})!==true)runNative(frame);
    return;
   }
   copy=url?await pdfCopy(wc,frame,url):null;
   if(!copy){runNative(frame);return}
   let title='';try{title=wc.getTitle()||''}catch{}
   let name='';try{name=fileStem(decodeURIComponent(new URL(url).pathname.split('/').pop()||''))}catch{}
   const label=name||nativeText('kxPpFrameTitle');
   const opened=await openPrintPreview(owner.p,copy,{title:(title?title+' — ':'')+label,owns:true,pdfSource:true});
   if(opened===true)copy=null; // preview owns the temporary source after a successful handoff
   else runNative(frame);
  }catch(error){console.warn('PDF print preview failed:',fileErrorCode(error));runNative(frame)}
  finally{try{if(copy&&!copy.isDestroyed())copy.close({waitForBeforeUnload:false})}catch{}}
 }
 // One wait per viewer frame: each print resolves it, main answers, then waits again until the frame goes away.
 function arm(wc,frame){
  const key=wc.id+'/'+frameKey(frame);
  if(armed.has(key))return;
  armed.add(key);
  const loop=()=>{
   if(wc.isDestroyed()||frame.detached||!isViewerFrame(frame)){armed.delete(key);return}
   frame.executeJavaScript(HOOK,false).then(async()=>{
    try{await onPrint(wc,frame)}catch(error){console.warn('PDF print failed:',fileErrorCode(error))}
    loop();
   },()=>armed.delete(key));
  };
  loop();
 }
 function attach(wc){
  if(!wc||typeof wc.on!=='function')return;
  wc.on('did-frame-finish-load',(_event,isMainFrame,frameProcessId,frameRoutingId)=>{
   if(isMainFrame||wc.isDestroyed())return;
   let frame=null;try{frame=webFrameMain.fromId(frameProcessId,frameRoutingId)}catch{}
   if(!frame||!isViewerFrame(frame))return;
   if(!findPageOwner(wc))return; // only KINAN's tabs: the preview's paper, a peek and a card keep Chromium's print
   arm(wc,frame);
   // The tab is the PDF itself (the viewer right under the top frame): the shell may offer «Open in editor» for it.
   let main=null;try{main=wc.mainFrame}catch{}
   if(main&&sameFrame(frame.parent,main))try{onViewer(wc,String(main.url||''))}catch{}
  });
 }
 return {attach};
}
module.exports={createPdfViewerPrint,VIEWER_ORIGIN,looksLikePdf,isTopLevelPdfViewer};
