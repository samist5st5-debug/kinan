'use strict';
// PDF editor (owner 2026-12-08, docs/design/pdf-editor/PROPOSAL.ar.md): a tab whose page is KINAN's own editor,
// ui/pdf-editor/index.html, in a view of its own:
//   - its own in-memory session «kinan-pdf-editor» that answers only the kinan-pdf:// scheme (the editor's files and
//     the vendored libraries); every other request from it is cancelled, so nothing in a file can reach the network;
//   - sandbox, context isolation, no Node, a small preload (pdf-editor-preload.js) and a strict CSP; pdf.js runs
//     with scripting off, so a PDF's own JavaScript never runs;
//   - the file's bytes stay in main and are handed to the editor by a one-off token (kinan://pdf?doc=<token>), never
//     by path. The tab shows the file's name; the editor reads nothing until a PDF tab is opened (lazy).
// Opening: from the device (dialog, drag and drop), from Downloads (a row's «Edit», the editor's recent list), from
// a link, and from Chromium's PDF viewer («Open in editor»). Saving writes atomically next to the file (a temporary
// copy, then rename) or asks where with the save dialog; a private window always asks.
const fs=require('node:fs');
const path=require('node:path');
const EDITOR_FILES=require('../editor-files.js');
const {downloadScanBlocked}=require('../download-safety.js');
const {imageDimensions}=require('../capture/image-dimensions.js');
const {pictureFits,pictureHeaderFits,MAX_PICTURE_EDGE,MAX_PICTURE_PIXELS}=require('./pdf-image-policy.js');
const crypto=require('node:crypto');
const IMAGES=require('./pdf-image-convert.js');
const SCANNER=require('./pdf-scanner.js');
const OCR=require('./pdf-ocr.js');
const SCHEME='kinan-pdf';
const ORIGIN=SCHEME+'://app';
const TAB_URL='kinan://pdf';
const PARTITION='kinan-pdf-editor';
const MAX_BYTES=200*1024*1024;
const REMOTE_IMAGE_MAX=25*1024*1024; // clipboard or a picture dragged in from a web page
const LOCAL_IMAGE_MAX=40*1024*1024; // files picked on this device
async function readBoundedFile(file,limit,open=fs.promises.open){
 let handle;
 try{
  const flags=process.platform==='win32'?'r':fs.constants.O_RDONLY|(fs.constants.O_NONBLOCK||0);
  handle=await open(file,flags);
  const stat=await handle.stat();
  if(!stat.isFile())return {error:'missing'};
  if(!Number.isSafeInteger(stat.size)||stat.size<0||stat.size>limit)return {error:'too-big'};
  const bytes=Buffer.allocUnsafe(stat.size);
  let offset=0;
  while(offset<bytes.length){
   const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
   if(!bytesRead)return {error:'changed'};
   offset+=bytesRead;
  }
  const extra=Buffer.alloc(1);
  if((await handle.read(extra,0,1,offset)).bytesRead)return {error:offset===limit?'too-big':'changed'};
  if((await handle.stat()).mtimeMs!==stat.mtimeMs)return {error:'changed'};
  return {bytes,stamp:stat.size+'|'+stat.mtimeMs};
 }catch{return {error:'missing'}}
 finally{if(handle)await handle.close().catch(()=>{})}
}
// Write beside the target, sync, then rename over it. The temporary name is unique and created
// exclusively ('wx'): a pre-existing file at a colliding name is never truncated or removed,
// another name is tried instead. Any failure after creation — write, sync, close or rename —
// removes only the temporary file this call created, so no .kinan-tmp of ours is left behind.
async function atomicWrite(file,bytes,fsPromises=fs.promises){
 let tmp=null,handle=null,created=false;
 try{
  for(let attempt=0;;attempt++){
   tmp=path.join(path.dirname(file),'.'+path.basename(file)+'.'+process.pid+'.'+crypto.randomBytes(8).toString('hex')+'.kinan-tmp');
   try{handle=await fsPromises.open(tmp,'wx');created=true;break}
   catch(error){if(error?.code!=='EEXIST'||attempt>=7)throw error}
  }
  await handle.writeFile(bytes);await handle.sync();await handle.close();handle=null;
  await fsPromises.rename(tmp,file);
 }catch(error){
  if(handle)await handle.close().catch(()=>{});
  if(created)await fsPromises.rm(tmp,{force:true}).catch(()=>{});
  throw error;
 }
}
const BODY_TOO_BIG=Symbol('pdf-body-too-big');
function cancelBody(body){
 try{void Promise.resolve(body?.cancel()).catch(()=>{})}catch{}
}
async function readBoundedBody(response,limit){
 const body=response.body;
 if(Number(response.headers.get('content-length')||0)>limit){cancelBody(body);throw BODY_TOO_BIG}
 if(!body)return Buffer.alloc(0);
 const reader=body.getReader(),chunks=[];
 let size=0,complete=false;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done){complete=true;return Buffer.concat(chunks,size)}
   if(!(value instanceof Uint8Array))throw Error('pdf-body-chunk');
   if(value.byteLength>limit-size)throw BODY_TOO_BIG;
   size+=value.byteLength;
   chunks.push(Buffer.from(value.buffer,value.byteOffset,value.byteLength));
  }
 }finally{
  if(!complete)cancelBody(reader);
  reader.releaseLock();
 }
}
const ROOT=path.join(__dirname,'..','..');
// What the editor's origin may load: its own folder, the shared files of the shell below, and the vendored libraries.
const ROUTES=[['/editor/',path.join(ROOT,'ui','pdf-editor')],['/vendor/',path.join(ROOT,'vendor','pdf')]];
const SHARED=new Map([['/ui/kinan-icons.js',path.join(ROOT,'ui','kinan-icons.js')],['/ui/kinan-icons.css',path.join(ROOT,'ui','kinan-icons.css')],['/ui/kinan-motion.css',path.join(ROOT,'ui','kinan-motion.css')],['/ui/i18n.js',path.join(ROOT,'ui','i18n.js')],
 // The unified editor's picture tools (formatBytes, export sizes): the page loads it, and it 404ed (scripts/toolbar-build-qa.js).
 ['/ui/editor-tools.js',path.join(ROOT,'ui','editor-tools.js')],
 // Header-only picture bounds shared with the page (PNG, JPEG, WebP, GIF, BMP, ICO, SVG).
 ['/ui/image-dimensions.js',path.join(ROOT,'ui','image-dimensions.js')],
 // The properties bar both editors share (review 2026-12-12).
 ['/ui/editor-props.css',path.join(ROOT,'ui','editor-props.css')],
 // The motion system's behaviours (highlight, progress) on the editor's menus and lists, with the curve solver they need.
 ['/ui/motion-curve.js',path.join(ROOT,'ui','motion-curve.js')],['/ui/kinan-motion.js',path.join(ROOT,'ui','kinan-motion.js')],
 // The shared select list (the scanner's options, owner 2026-12-23: no system-blue list).
 ['/ui/kinan-select.js',path.join(ROOT,'ui','kinan-select.js')]]);
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
 '.bcmap':'application/octet-stream','.pfb':'application/octet-stream','.ttf':'font/ttf','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const CSP="default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const isEditorURL=url=>{try{const u=new URL(String(url||''));return u.protocol==='kinan:'&&u.hostname==='pdf'}catch{return false}};
const tokenOf=url=>{try{const t=new URL(String(url)).searchParams.get('doc')||'';return /^[a-f0-9]{24}$/.test(t)?t:''}catch{return ''}};
const looksLikePdf=bytes=>!!bytes&&bytes.length>4&&Buffer.from(bytes.subarray(0,1024)).toString('latin1').includes('%PDF-');
const fileStem=text=>String(text||'').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120);
// Registered before the app is ready (main.js): a standard, secure scheme, so module workers and fetch work in it.
function registerPdfScheme(protocol){
 protocol.registerSchemesAsPrivileged([{scheme:SCHEME,privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
}
function resolveAsset(pathname){
 let p;try{p=decodeURIComponent(pathname)}catch{return null}
 if(SHARED.has(p))return SHARED.get(p);
 for(const [prefix,dir] of ROUTES){
  if(!p.startsWith(prefix))continue;
  const file=path.normalize(path.join(dir,p.slice(prefix.length)));
  if(file===dir||!file.startsWith(dir+path.sep))return null;
  return file;
 }
 return null;
}
function createPdfEditor({session,protocol,WebContentsView,dialog,shell,clipboard,app,ipcMain,getStore,newTab,closeTab,showTab,notify,nativeText,
 profiles,sessionFetch,runCommand,toggleHark,isHarkShortcut,matchShortcut,openPrintPreview,webContentsApi,pathToFileURL,removeFile,pdfFonts,translate,
 googleTextUrl=()=>'',unclaimedMs=60000,preloadPath=path.join(__dirname,'pdf-editor-preload.js'),imageLimits=null}){
 const cap=(v,max)=>Number.isSafeInteger(v)&&v>0?Math.min(v,max):max;
 const limits={edge:cap(imageLimits?.edge,MAX_PICTURE_EDGE),maxPixels:cap(imageLimits?.maxPixels,MAX_PICTURE_PIXELS),localMaxBytes:cap(imageLimits?.localMaxBytes,LOCAL_IMAGE_MAX),remoteMaxBytes:cap(imageLimits?.remoteMaxBytes,REMOTE_IMAGE_MAX)};
 const fitImage=size=>pictureFits(size)&&size.width<=limits.edge&&size.height<=limits.edge&&size.width*size.height<=limits.maxPixels;
 const unclaimed=new Map();   // token -> pending expiry timer
 const docs=new Map();      // token -> {bytes, name, filePath, url, source, private}
 const editors=new Map();   // webContents id -> {p, t, wc, token, dirty}
 let editorSession=null;
 function ensureSession(){
  if(editorSession)return editorSession;
  const ses=session.fromPartition(PARTITION);
  ses.protocol.handle(SCHEME,async request=>{
   let url;try{url=new URL(request.url)}catch{return new Response('',{status:400})}
   if(url.host!=='app')return new Response('',{status:404});
   const file=resolveAsset(url.pathname);
   if(!file)return new Response('',{status:404});
   try{
    const body=await fs.promises.readFile(file);
    const headers={'content-type':TYPES[path.extname(file).toLowerCase()]||'application/octet-stream','x-content-type-options':'nosniff','cache-control':'no-store'};
    if(file.endsWith('.html'))headers['content-security-policy']=CSP;
    return new Response(body,{status:200,headers});
   }catch{return new Response('',{status:404})}
  });
  // Nothing but the editor's own files: a link, image or font a PDF names is never fetched.
  ses.webRequest.onBeforeRequest((details,callback)=>{callback({cancel:!/^(kinan-pdf|blob|data|devtools):/i.test(details.url)})});
  // Only the camera, only for the editor's own page and only video: the signature dialog's «كاميرا» tab (owner
  // 2026-12-13). Everything else is refused.
  const editorOrigin=value=>{try{const u=new URL(value);return u.protocol===SCHEME+':'&&u.host==='app'&&!u.username&&!u.password}catch{return false}};
  ses.setPermissionRequestHandler((wc,permission,callback,details)=>callback(
   permission==='media'&&details?.isMainFrame===true&&editorOrigin(details.requestingUrl||wc?.getURL?.())
   &&Array.isArray(details.mediaTypes)&&details.mediaTypes.length>0&&details.mediaTypes.every(m=>m==='video')));
  ses.setPermissionCheckHandler((_wc,permission,origin,details)=>
   permission==='media'&&details?.isMainFrame===true&&details.mediaType==='video'&&editorOrigin(origin));
  try{ses.on('will-download',event=>event.preventDefault())}catch{}
  editorSession=ses;
  return ses;
 }
 function register(info){
  const token=crypto.randomBytes(12).toString('hex');
  docs.set(token,{...info,at:Date.now()});
  const timer=setTimeout(()=>releaseUnusedToken(token),unclaimedMs);
  timer.unref?.();unclaimed.set(token,timer);
  return token;
 }
 function claimToken(token){
  if(unclaimed.has(token)){clearTimeout(unclaimed.get(token));unclaimed.delete(token)}
 }
 function releaseUnusedToken(token){
  if(!token)return;
  claimToken(token);
  if(![...editors.values()].some(editor=>editor.token===token))docs.delete(token);
 }
 function editorOf(sender){
  const e=sender&&editors.get(sender.id);
  return e&&!e.wc.isDestroyed()&&e.p.tabs.includes(e.t)?e:null;
 }
 // ---- the tab ------------------------------------------------------------------------------------------------
 function attach(p,t,url){
  const requested=tokenOf(url),doc=requested?docs.get(requested):null;
  const token=doc&&doc.private===!!p.private?requested:'';
  const previousView=t.view;
  const view=new WebContentsView({webPreferences:{session:ensureSession(),sandbox:true,contextIsolation:true,nodeIntegration:false,nodeIntegrationInSubFrames:false,
   webviewTag:false,plugins:false,spellcheck:false,preload:preloadPath,devTools:true,safeDialogs:true}});
  view.setBackgroundColor('#00000000');
  const front=p.tabs.find(x=>x.id===p.activeId&&x!==t&&x.view);if(front){try{view.setBounds(front.view.getBounds())}catch{}}
  const wc=view.webContents;
  t.view=view;t.url=token?TAB_URL+'?doc='+token:TAB_URL;t.pdfEditor=true;t.loading=false;t.showingError=false;t.favicon='';
  t.title=(token&&doc.name)||nativeText('pdfEditorTitle');t.pdfSource=token?(doc.filePath||doc.url||''):'';
  const record={p,t,wc,token,dirty:false};
  editors.set(wc.id,record);claimToken(token);
  if(previousView){try{p.win.contentView.removeChildView(previousView)}catch{};try{if(!previousView.webContents.isDestroyed())previousView.webContents.close()}catch{}}
  wc.once('destroyed',()=>{editors.delete(wc.id);releaseUnusedToken(record.token);
   if(t.view===view&&p.tabs.includes(t)&&!p.win.isDestroyed())closeTab(p,t.id,false)});
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',event=>event.preventDefault());
  wc.on('will-redirect',event=>event.preventDefault());
  // KINAN's shortcuts work while the editor has the keys, except the ones the editor answers itself.
  wc.on('before-input-event',(event,input)=>{
   if(input.type!=='keyDown'||input.isAutoRepeat)return;
   if(isHarkShortcut?.(input)){event.preventDefault();toggleHark?.(p);return}
   const key=String(input.key||'').toLowerCase(),ctrl=input.control||input.meta;
   // Ctrl+F is the editor's find; Ctrl+Shift+F stays KINAN's (a new editor tab), so it is not kept here.
   if(ctrl&&!input.alt&&!(input.shift&&key==='f')&&(['s','p','f','o','z','y','a','c','v','x','0','=','+','-'].includes(key)))return;
   // Arabic layouts report ح for the physical P key. Print the document, never the editor UI.
   if(ctrl&&!input.alt&&!input.shift&&input.code==='KeyP')return;
   const command=matchShortcut?.(input);
   if(command){event.preventDefault();runCommand?.(p,command,t.id)}
  });
  const q=new URLSearchParams({lang:getStore()?.language==='en'?'en':'ar'});if(token)q.set('doc',token);
  void wc.loadURL(ORIGIN+'/editor/index.html?'+q).catch(()=>{});
  notify(p);
  return view;
 }
 function openToken(p,token,record=null){
  if(record&&!record.wc.isDestroyed()){
   // The empty editor tab takes the file itself.
   const doc=docs.get(token),previous=record.token;
   claimToken(token);record.token=token;record.t.url=TAB_URL+'?doc='+token;record.t.title=doc?.name||record.t.title;record.t.pdfSource=doc?.filePath||doc?.url||'';
   releaseUnusedToken(previous);
   record.wc.send('kinan:pdf-load',{token});notify(record.p);return true;
  }
  newTab(p,TAB_URL+'?doc='+token);return true;
 }
 async function readPdfFile(filePath){
  const result=await readBoundedFile(filePath,MAX_BYTES);
  if(result.error)return result;
  const {bytes}=result;
  if(!looksLikePdf(bytes))return {error:'not-pdf'};
  return {bytes};
 }
 async function openFile(p,filePath,{source='file',record=null}={}){
  const full=path.resolve(String(filePath||''));
  if(!/\.pdf$/i.test(full))return {ok:false,error:'not-pdf'};
  const read=await readPdfFile(full);if(read.error)return {ok:false,error:read.error};
  const token=register({bytes:read.bytes,name:path.basename(full),filePath:full,url:'',source,private:!!p.private});
  noteOpened(p,full,'pdf');
  openToken(p,token,record);return {ok:true};
 }
 // «فتح ملف» takes pictures too (owner 2026-12-13 15:04 on Windows: it took PDFs only): PDFs and every picture format
 // the picker reads (PNG, JPG, WEBP, GIF, BMP, and TIFF/HEIC converted by Windows); a picture comes back as bytes and
 // the editor makes it a one-page PDF (imagesToPdf), fitted to the page.
 async function openDialog(p,record=null){
  const result=await dialog.showOpenDialog(p.win,{title:nativeText('pdfOpenTitle'),properties:['openFile'],filters:[{name:nativeText('pdfOpenAnyType'),extensions:['pdf',...IMAGES.EXTENSIONS]},{name:nativeText('pdfFileType'),extensions:['pdf']},{name:nativeText('pdfImageFiles'),extensions:IMAGES.EXTENSIONS}]});
  if(result.canceled||!result.filePaths?.[0])return {ok:false,error:'cancelled'};
  const file=result.filePaths[0];
  if(!/\.pdf$/i.test(file)){const r=await readPicked(file,'images');if(!r.files.length)return {ok:false,error:r.failed?.messageKey==='pdfImageTooBig'?'too-big':'not-pdf'};
   noteOpened(p,file,'image');return {ok:true,pictures:r.files.map(f=>({name:f.name,mime:f.mime,bytes:f.bytes})),name:path.basename(file)}}
  return openFile(p,file,{record});
 }
 // ---- The start page's recent files (Sami's design 2026-12-12): the PDFs and pictures this window's editor opened
 // in this session, then the PDFs and pictures in Downloads, newest first. What the editor opened is kept here in
 // memory only (never on disk, so clearing the browsing data has nothing of it to forget); a private window neither
 // adds to it nor sees it. Pictures are the ones the picture editor opens (editor-files.js PICTURE).
 const RECENT_MAX=12,opened=new Map(); // path -> {at, kind}
 const fileKind=file=>/\.pdf$/i.test(file)?'pdf':EDITOR_FILES.PICTURE.test(file)?'image':'';
 function noteOpened(p,file,kind){
  if(p.private||!file)return;
  opened.delete(file);opened.set(file,{at:Date.now(),kind});
  while(opened.size>RECENT_MAX*2)opened.delete(opened.keys().next().value);
 }
 function downloadedFiles(){
  const list=getStore()?.downloads;
  return Array.isArray(list)?list.filter(d=>d&&d.status==='completed'&&!downloadScanBlocked(d)&&typeof d.path==='string'&&(fileKind(d.path)||d.mime==='application/pdf')):[];
 }
 const recentId=file=>'r-'+crypto.createHash('sha1').update(file).digest('hex').slice(0,16);
 async function recentEntries(p){
  if(p.private)return [];
  // Both sources show: what the editor opened takes at most half the list, Downloads fill the rest.
  const out=new Map();
  for(const [file,o] of [...opened].reverse()){
   if(out.size>=RECENT_MAX/2)break;
   const st=await fs.promises.stat(file).catch(()=>null);if(!st||!st.isFile())continue;
   out.set(file,{id:recentId(file),path:file,name:path.basename(file),kind:o.kind,at:o.at,size:st.size});
  }
  const when=d=>Number(d.endTime||d.startTime||d.at||0)||0;
  for(const d of downloadedFiles().sort((a,b)=>when(b)-when(a))){
   if(out.size>=RECENT_MAX)break;
   if(out.has(d.path))continue;
   // Only check candidates that could enter this bounded list, without blocking the main process.
   const st=await fs.promises.stat(d.path).catch(()=>null);if(!st?.isFile())continue;
   out.set(d.path,{id:String(d.id),path:d.path,name:path.basename(d.path),kind:fileKind(d.path)||'pdf',at:when(d),size:Number(d.totalBytes||d.receivedBytes||0)||0});
  }
  return [...out.values()].sort((a,b)=>b.at-a.at).slice(0,RECENT_MAX);
 }
 async function recentDownloads(p){
  return (await recentEntries(p)).map(({path:_path,...entry})=>entry);
 }
 async function recentFile(p,id){return (await recentEntries(p)).find(x=>x.id===String(id))||null}
 // The first page of a recent PDF as a small picture on the start page (owner 2026-12-09, batch 2 item 7 follow-up).
 // The page draws it (pdf.js lives there) from the file's bytes and hands the PNG back with the stamp of the bytes it
 // drew (a file replaced meanwhile is not given the old picture); a file it could not draw (locked, broken) is
 // remembered too. Kept here in memory for the session only (never on disk), keyed by the file's path, size and
 // time, so another start page shows it at once without reading the file again. A private window gets nothing (its
 // start page lists no downloads).
 // A card's line under its name (pages, a picture's size, empty form fields, a draft of this editor) is read from
 // the same bytes and kept with the picture.
 const THUMB_FILE_MAX=40*1024*1024,THUMB_PNG_MAX=512*1024,THUMB_KEEP=48,thumbs=new Map();
 const isPng=b=>{
  if(!(b instanceof Uint8Array)||b.length>THUMB_PNG_MAX)return false;
  const size=imageDimensions(b);
  return size?.kind==='png'&&fitImage(size);
 };
 const count=(v,max)=>{const n=Math.round(Number(v));return Number.isFinite(n)&&n>0?Math.min(max,n):0};
 const cleanMeta=m=>m&&typeof m==='object'?{pages:count(m.pages,100000),w:count(m.w,100000),h:count(m.h,100000),empty:m.empty===true,draft:m.draft===true}:null;
 async function downloadThumb(p,id,drawn=null){
  if(p.private)return {ok:false,error:'private'};
  const d=await recentFile(p,id);
  if(!d)return {ok:false,error:'missing'};
  const st=await fs.promises.stat(d.path).catch(()=>null);
  if(!st||!st.isFile())return {ok:false,error:'missing'};
  const stamp=st.size+'|'+st.mtimeMs,key=d.path+'|'+stamp;
  if(drawn){
   if(drawn.stamp!==stamp)return {ok:false,error:'changed'};
   if(drawn.png!=null&&!isPng(drawn.png))return {ok:false,error:'bad-bytes'};
   thumbs.delete(key);thumbs.set(key,{png:drawn.png?Buffer.from(drawn.png):null,meta:cleanMeta(drawn.meta)});
   while(thumbs.size>THUMB_KEEP)thumbs.delete(thumbs.keys().next().value);
   return {ok:true};
  }
  const hit=thumbs.get(key);
  if(hit?.png)return {ok:true,png:new Uint8Array(hit.png),meta:hit.meta,kind:d.kind};
  if(hit)return {ok:false,error:'no-picture',meta:hit.meta,kind:d.kind};
  const read=await readBoundedFile(d.path,THUMB_FILE_MAX);
  if(read.error)return {ok:false,error:read.error};
  if(read.stamp!==stamp)return {ok:false,error:'changed'};
  const bytes=new Uint8Array(read.bytes.buffer,read.bytes.byteOffset,read.bytes.byteLength);
  if(d.kind==='image'){
   const mime=imageMime(bytes);
   if(!mime||mime==='image/svg+xml')return {ok:false,error:'not-image'};
   if(!pictureHeaderFits(mime.slice(6),bytes,fitImage))
    return {ok:false,error:'too-big'};
   return {ok:true,bytes,stamp,kind:'image',mime};
  }
  if(!looksLikePdf(read.bytes))return {ok:false,error:'not-pdf'};
  return {ok:true,bytes,stamp,kind:'pdf'};
 }
 async function openDownload(p,id,record=null){
  const d=await recentFile(p,id);
  if(!d)return {ok:false,error:'missing'};
  if(d.kind==='image')return openPicture(p,d.path);
  return openFile(p,d.path,{source:'download',record});
 }
 // A picture from the start page (a recent card, the latest screenshot) in the shell's picture editor, the same surface
 // the screenshot editor uses; focus names the part of it to show first (bg: background removal). Private windows are
 // refused, exactly as capture editing is.
 async function openPicture(p,file,{focus=''}={}){
  if(p.private)return {ok:false,error:'private'};
  const r=await EDITOR_FILES.readPicture(file);if(!r.ok)return r;
  const win=p.win?.webContents;if(!win||win.isDestroyed())return {ok:false,error:'no-shell'};
  win.send('kinan:open-image-editor',{dataUrl:r.dataUrl,name:r.name,token:r.token,...(focus?{focus}:{})});
  noteOpened(p,path.resolve(file),'image');
  return {ok:true};
 }
 // The newest picture in the screenshots folder (capture-ipc.js folder(): Downloads › KINAN Screenshots): its name and
 // time for the start page's tile, or opened in the picture editor.
 const screenshotFolder=()=>path.join(defaultFolder(),'KINAN Screenshots');
 async function latestScreenshot(p,{open=false}={}){
  if(p.private)return {ok:false,error:'private'};
  const folder=screenshotFolder();
  const names=await fs.promises.readdir(folder).catch(()=>[]);
  let best=null;
  for(const name of names){
   if(name.startsWith('.')||!EDITOR_FILES.PICTURE.test(name))continue;
   const st=await fs.promises.stat(path.join(folder,name)).catch(()=>null);
   if(st&&st.isFile()&&(!best||st.mtimeMs>best.at))best={name,at:st.mtimeMs};
  }
  if(!best)return {ok:false,error:'none'};
  if(open)return openPicture(p,path.join(folder,best.name));
  return {ok:true,name:best.name,at:Math.round(best.at)};
 }
 // The gear on the start page: KINAN's Settings, at the editor's card (ui/app-boot.js, kex.openSettings('pdfEditor')).
 function openSettings(p){
  const win=p.win?.webContents;if(!win||win.isDestroyed())return false;
  win.send('kinan:floating-action','pdfEditorSettings');return true;
 }
 // «Paste a picture» on the start page: the picture on the clipboard as PNG (read here: the editor's own session is
 // given no clipboard permission). Nothing is kept.
 async function clipboardImage(){
  // W3C clipboard.read() gives the PNG bytes without native pixel decoding; check size and header first.
  if(typeof clipboard?.read==='function'){
   let items=null;try{items=await clipboard.read()}catch{}
   for(const item of Array.isArray(items)?items:[]){
    let blob=null;try{blob=await item.getType('image/png')}catch{continue}
    if(!blob||!blob.size)continue;
    if(blob.size>limits.remoteMaxBytes)return {ok:false,error:'too-big'};
    let bytes;try{bytes=Buffer.from(await blob.arrayBuffer())}catch{continue}
    if(!bytes.length)continue;
    const size=imageDimensions(bytes);
    if(size?.kind!=='png')return {ok:false,error:'empty'};
    if(!fitImage(size))return {ok:false,error:'too-big'};
    if(bytes.length>limits.remoteMaxBytes)return {ok:false,error:'too-big'};
    return {ok:true,png:new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength)};
   }
  }
  let img;try{img=clipboard.readImage()}catch{return {ok:false,error:'empty'}}
  if(!img||img.isEmpty())return {ok:false,error:'empty'};
  // Native clipboard pixels already exist; refuse large images before PNG encoding.
  if(!fitImage(img.getSize()))return {ok:false,error:'too-big'};
  const png=img.toPNG();if(!png?.length)return {ok:false,error:'empty'};
  if(png.length>limits.remoteMaxBytes)return {ok:false,error:'too-big'};
  return {ok:true,png:new Uint8Array(png.buffer,png.byteOffset,png.byteLength)};
 }
 async function openUrl(p,raw,{record=null,ses=null}={}){
  let url;try{url=new URL(String(raw||'').trim())}catch{return {ok:false,error:'bad-url'}}
  if(url.protocol==='file:')return openFile(p,decodeURIComponent(url.pathname.replace(/^\/([a-z]:)/i,'$1')),{record});
  if(!['http:','https:'].includes(url.protocol))return {ok:false,error:'bad-url'};
  let bytes;
  try{
   const response=await sessionFetch(ses||p.networkSession,url.href,{credentials:'include'});
   if(!response.ok){cancelBody(response.body);return {ok:false,error:'http'}}
   bytes=await readBoundedBody(response,MAX_BYTES);
  }catch(error){return {ok:false,error:error===BODY_TOO_BIG?'too-big':'network'}}
  if(!looksLikePdf(bytes))return {ok:false,error:'not-pdf'};
  let name='';try{name=fileStem(decodeURIComponent(url.pathname.split('/').pop()||''))}catch{}
  if(!/\.pdf$/i.test(name))name=(name||'document')+'.pdf';
  // Fetched into memory only: never written to disk until the person saves.
  const token=register({bytes,name,filePath:'',url:url.href,source:'url',private:!!p.private});
  openToken(p,token,record);return {ok:true};
 }
 async function fetchImage(p,raw){
  let url;try{url=new URL(String(raw||'').trim())}catch{return {ok:false,error:'bad-url'}}
  if(!['http:','https:'].includes(url.protocol))return {ok:false,error:'bad-url'};
  try{
   const response=await sessionFetch(p.networkSession,url.href,{credentials:'include'});
   if(!response.ok){cancelBody(response.body);return {ok:false,error:'http'}}
   const mime=String(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
   if(!/^image\/(png|jpeg|gif|webp|bmp|x-ms-bmp|svg\+xml|avif|x-icon|vnd\.microsoft\.icon|tiff|heic|heif)$/.test(mime)){cancelBody(response.body);return {ok:false,error:'not-image'}}
   const bytes=await readBoundedBody(response,limits.remoteMaxBytes);
   return {ok:true,bytes:new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength),mime};
  }catch(error){return {ok:false,error:error===BODY_TOO_BIG?'too-big':'network'}}
 }
 // «Open in editor» on Chromium's viewer: the same bytes, through the tab's own session (its cookies and sign-ins).
 async function openFromTab(p,tabId){
  const t=p.tabs.find(x=>x.id===Number(tabId))||p.tabs.find(x=>x.id===p.activeId);
  const wc=t?.view?.webContents;if(!wc||wc.isDestroyed())return {ok:false,error:'no-page'};
  const url=t.pdfViewerUrl||wc.getURL();
  return openUrl(p,url,{ses:wc.session});
 }
 // ---- saving -------------------------------------------------------------------------------------------------
 function defaultFolder(){try{return app.getPath('downloads')}catch{return ''}}
 async function save(record,bytes,{mode='save',name=''}={}){
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>MAX_BYTES*2)return {ok:false,error:'bad-bytes'};
  if(!looksLikePdf(Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)))return {ok:false,error:'bad-bytes'};
  const doc=docs.get(record.token);
  const p=record.p;
  let target=null;
  if(mode==='save'&&doc?.filePath&&!p.private)target=doc.filePath;
  else{
   const base=fileStem(name||doc?.name||'document.pdf').replace(/\.pdf$/i,'')||'document';
   const suggested=mode==='save'||mode==='saveAs'?base+'.pdf':base+'-'+nativeText(mode==='extract'?'pdfExtractSuffix':'pdfCopySuffix')+'.pdf';
   const folder=doc?.filePath?path.dirname(doc.filePath):defaultFolder();
   const result=await dialog.showSaveDialog(p.win,{title:nativeText(mode==='extract'?'pdfPageExtract':'pdfSaveAs'),defaultPath:path.join(folder,suggested),filters:[{name:nativeText('pdfFileType'),extensions:['pdf']}]});
   if(result.canceled||!result.filePath)return {ok:false,error:'cancelled'};
   target=/\.pdf$/i.test(result.filePath)?result.filePath:result.filePath+'.pdf';
  }
  try{await atomicWrite(target,Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength))}
  catch(error){return {ok:false,error:'write',detail:String(error?.code||error?.message||'').slice(0,80)}}
  // «Save» and «Save as» make the written file the open one; a copy or extracted pages leave the open file as it is.
  if((mode==='save'||mode==='saveAs')&&doc){
   doc.filePath=target;doc.name=path.basename(target);doc.bytes=Buffer.from(bytes);doc.url='';
   record.t.title=doc.name;record.t.pdfSource=target;notify(p);
  }
  return {ok:true,path:target,name:path.basename(target)};
 }
 // ---- KINAN's own save dialog (owner 2026-12-08 19:48): the editor asks for a name and a folder in its page; main
 // only answers where the file is, picks a folder (the OS folder picker), says whether a name is taken and writes.
 // The open file is written over only when the editor says so (original:true, after its own confirmation).
 const cleanName=name=>{let n=path.basename(String(name||'')).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'').replace(/[. ]+$/,'').trim().slice(0,200);if(!n)return '';if(!/\.pdf$/i.test(n))n+='.pdf';return n};
 async function folderOk(folder){if(typeof folder!=='string'||!path.isAbsolute(folder))return false;const st=await fs.promises.stat(folder).catch(()=>null);return !!st&&st.isDirectory()}
 function saveTarget(record){
  const doc=docs.get(record.token);
  return {name:doc?.name||'document.pdf',folder:doc?.filePath?path.dirname(doc.filePath):defaultFolder(),hasFile:!!doc?.filePath&&fs.existsSync(doc.filePath),sep:path.sep};
 }
 async function pickFolder(record,current){
  const start=await folderOk(current)?current:defaultFolder();
  const result=await dialog.showOpenDialog(record.p.win,{title:nativeText('pdfSaveFolder'),defaultPath:start,properties:['openDirectory','createDirectory']});
  if(result.canceled||!result.filePaths?.[0])return {ok:false,error:'cancelled'};
  return {ok:true,folder:result.filePaths[0]};
 }
 async function fileExists(folder,name){const n=cleanName(name);if(!n||!await folderOk(folder))return false;return fs.existsSync(path.join(folder,n))}
 async function saveTo(record,bytes,{folder,name,original=false,overwrite=false,becomes=false}={}){
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>MAX_BYTES*2)return {ok:false,error:'bad-bytes'};
  if(!looksLikePdf(Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)))return {ok:false,error:'bad-bytes'};
  const doc=docs.get(record.token);let target;
  if(original){if(!doc?.filePath)return {ok:false,error:'no-file'};target=doc.filePath}
  else{const n=cleanName(name);if(!n)return {ok:false,error:'bad-name'};if(!await folderOk(folder))return {ok:false,error:'bad-folder'};target=path.join(folder,n);
   if(!overwrite&&fs.existsSync(target))return {ok:false,error:'exists'}}
  try{await atomicWrite(target,Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength))}
  catch(error){return {ok:false,error:'write',detail:String(error?.code||error?.message||'').slice(0,80)}}
  // A draft (editable) becomes the open file; a final copy leaves the open file as it is.
  if(becomes&&doc){doc.filePath=target;doc.name=path.basename(target);doc.bytes=Buffer.from(bytes);doc.url='';record.t.title=doc.name;record.t.pdfSource=target;notify(record.p)}
  return {ok:true,path:target,name:path.basename(target),folder:path.dirname(target)};
 }
 // ---- Files the editor asks for (owner 2026-12-08 items 8-9): pictures and PDFs through the OS file picker (the only
 // OS window the editor opens), read here and handed over as bytes; nothing else on the disk is reachable from it.
 // Every picture format goes in (owner 20:24): what Chromium draws is converted in the editor page; TIFF (each frame)
 // and HEIC/HEIF are converted here by Windows (pdf-image-convert.js) and arrive as PNG.
 const imageMime=b=>{const k=IMAGES.kindOf(b);return k?(k==='svg'?'image/svg+xml':k==='ico'?'image/x-icon':'image/'+k):''};
 async function readPicked(file,kind){
  const pdf=/\.pdf$/i.test(file),name=path.basename(file);
  if(kind==='pdf'&&!pdf)return {files:[]};
  const result=await readBoundedFile(file,pdf?MAX_BYTES:limits.localMaxBytes);
  if(result.error==='too-big')return {files:[],failed:{name,messageKey:'pdfImageTooBig',format:''}};
  if(result.error)return {files:[]};
  const {bytes}=result;
  if(pdf)return looksLikePdf(bytes)&&kind!=='signature'?{files:[{name,mime:'application/pdf',bytes:new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength)}]}:{files:[]};
  const k=IMAGES.kindOf(bytes,name);
  if(!k)return {files:[],failed:{name,messageKey:'pdfImageUnknown',format:path.extname(name).slice(1).toUpperCase()}};
  // Shared by the picture editor, PDF page import and signature pickers, before bytes enter Chromium.
  if(!pictureHeaderFits(k,bytes,fitImage))
   return {files:[],failed:{name,messageKey:'pdfImageTooBig',format:k.toUpperCase()}};
  if(IMAGES.needsMain(k)){
   const r=await IMAGES.convert(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength),name);
   return r.ok?{files:r.images}:{files:[],failed:{name,messageKey:r.messageKey,format:r.format}};
  }
  // The file's own path rides along out of sight (not enumerable, so it never crosses to a page): the picture
  // editor saves an edit beside it (imageEditor below).
  const picked={name,mime:imageMime(bytes),bytes:new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength)};
  Object.defineProperty(picked,'sourcePath',{value:file,enumerable:false});
  return {files:[picked]};
 }
 async function pickFiles(record,{kind='images',multi=false}={}){
  const k=['images','signature','pdf','pages'].includes(kind)?kind:'images';
  const exts=k==='pdf'?['pdf']:k==='pages'?['pdf',...IMAGES.EXTENSIONS]:IMAGES.EXTENSIONS;
  const result=await dialog.showOpenDialog(record.p.win,{title:nativeText(k==='pdf'?'pdfPickPdf':k==='signature'?'pdfSignAttach':'pdfPickImages'),
   properties:['openFile',...(multi&&k!=='signature'?['multiSelections']:[])],filters:[{name:nativeText(k==='pdf'?'pdfFileType':'pdfImageFiles'),extensions:exts}]});
  if(result.canceled||!result.filePaths?.length)return {ok:false,error:'cancelled'};
  const files=[],failed=[];for(const f of result.filePaths.slice(0,60)){const r=await readPicked(f,k);files.push(...r.files);if(r.failed)failed.push(r.failed)}
  return files.length?{ok:true,files,failed}:{ok:false,error:'unreadable',failed};
 }
 // ---- Pages from elsewhere (item 9): the other PDFs and pictures in the open file's folder (names only; each read by
 // its name in that folder, never a path from the page), a new document from bytes the editor made (scans, pictures,
 // a blank document), and a single scanned picture saved as PNG/JPEG.
 async function folderFiles(record){
  const doc=docs.get(record.token);if(!doc?.filePath)return {ok:false,error:'no-file'};
  const folder=path.dirname(doc.filePath),own=path.basename(doc.filePath).toLowerCase();
  const names=await fs.promises.readdir(folder).catch(()=>null);if(!names)return {ok:false,error:'no-folder'};
  const exts=new Set(['pdf',...IMAGES.EXTENSIONS]),files=[];
  for(const name of names){
   const ext=name.toLowerCase().split('.').pop();if(!exts.has(ext)||name.toLowerCase()===own||name.startsWith('.'))continue;
   const st=await fs.promises.stat(path.join(folder,name)).catch(()=>null);if(!st||!st.isFile())continue;
   files.push({name,size:st.size,at:st.mtimeMs,kind:ext==='pdf'?'pdf':'image'});if(files.length>=300)break;
  }
  files.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));
  return {ok:true,folder,files};
 }
 async function folderRead(record,name){
  const doc=docs.get(record.token);if(!doc?.filePath)return {ok:false,error:'no-file'};
  const base=path.basename(String(name||''));if(!base||base!==name)return {ok:false,error:'bad-name'};
  const r=await readPicked(path.join(path.dirname(doc.filePath),base),'pages');
  return r.files.length?{ok:true,files:r.files,failed:r.failed?[r.failed]:[]}:{ok:false,error:'unreadable',failed:r.failed?[r.failed]:[]};
 }
 function openBytes(record,bytes,{name='',newTab=false,fit=''}={}){
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>MAX_BYTES)return {ok:false,error:'bad-bytes'};
  const buf=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(!looksLikePdf(buf))return {ok:false,error:'not-pdf'};
  const n=cleanName(name)||'document.pdf';
  const token=register({bytes:Buffer.from(buf),name:n,filePath:'',url:'',source:'new',private:!!record.p.private,fit:fit==='page'?'page':''});
  openToken(record.p,token,newTab?null:record);return {ok:true};
 }
 async function saveImage(record,bytes,{folder,name,overwrite=false}={}){
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>limits.localMaxBytes)return {ok:false,error:'bad-bytes'};
  const buf=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength),kind=IMAGES.kindOf(buf);
  if(kind!=='png'&&kind!=='jpeg')return {ok:false,error:'bad-bytes'};
  if(!fitImage(imageDimensions(buf)))return {ok:false,error:'bad-bytes'};
  let n=path.basename(String(name||'')).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'').replace(/[. ]+$/,'').trim().slice(0,200);
  if(!n)return {ok:false,error:'bad-name'};
  n=n.replace(/\.(png|jpe?g)$/i,'')+(kind==='png'?'.png':'.jpg');
  if(!await folderOk(folder))return {ok:false,error:'bad-folder'};
  const target=path.join(folder,n);if(!overwrite&&fs.existsSync(target))return {ok:false,error:'exists',name:n};
  try{await atomicWrite(target,buf)}catch{return {ok:false,error:'write'}}
  return {ok:true,path:target,name:n,folder};
 }
 // ---- The person's saved signatures (item 8): pictures kept in this profile's folder only (never synced or uploaded).
 const SIG_MAX=12,SIG_BYTES=600*1024;
 const sigFile=()=>path.join(app.getPath('userData'),'pdf-signatures.json');
 async function readSignatures(){try{const v=JSON.parse(await fs.promises.readFile(sigFile(),'utf8'));return (Array.isArray(v?.list)?v.list:[]).filter(x=>x&&typeof x.id==='string'&&typeof x.data==='string').slice(0,SIG_MAX)}catch{return []}}
 async function signatureList(){return {ok:true,list:(await readSignatures()).map(x=>({id:x.id,at:Number(x.at)||0,mime:'image/png',data:x.data}))}}
 async function signatureSave(data){
  const b64=typeof data==='string'?data:'';if(!b64||b64.length>SIG_BYTES*4/3+8||!/^[A-Za-z0-9+/]+=*$/.test(b64))return {ok:false,error:'bad-image'};
  const bytes=Buffer.from(b64,'base64');if(imageMime(bytes)!=='image/png'||!fitImage(imageDimensions(bytes)))return {ok:false,error:'bad-image'};
  const list=(await readSignatures()).filter(x=>x.data!==b64);
  const id=Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  list.unshift({id,at:Date.now(),data:b64});
  try{await atomicWrite(sigFile(),Buffer.from(JSON.stringify({v:1,list:list.slice(0,SIG_MAX)})))}catch{return {ok:false,error:'write'}}
  return {ok:true,id};
 }
 async function signatureDelete(id){
  const list=await readSignatures(),left=list.filter(x=>x.id!==id);if(left.length===list.length)return {ok:false,error:'missing'};
  try{await atomicWrite(sigFile(),Buffer.from(JSON.stringify({v:1,list:left})))}catch{return {ok:false,error:'write'}}
  return {ok:true};
 }
 async function saveText(record,text,name){
  const p=record.p,doc=docs.get(record.token);
  const base=fileStem(name||doc?.name||'document').replace(/\.pdf$/i,'')||'document';
  const folder=doc?.filePath?path.dirname(doc.filePath):defaultFolder();
  const result=await dialog.showSaveDialog(p.win,{title:nativeText('pdfTextExport'),defaultPath:path.join(folder,base+'.txt'),filters:[{name:nativeText('pdfTextFileType'),extensions:['txt']}]});
  if(result.canceled||!result.filePath)return {ok:false,error:'cancelled'};
  try{await atomicWrite(result.filePath,Buffer.from('\ufeff'+String(text||'').replace(/\r?\n/g,'\r\n'),'utf8'))}catch{return {ok:false,error:'write'}}
  return {ok:true,name:path.basename(result.filePath)};
 }
 // Print: the edited bytes go to KINAN's print preview, through a hidden copy in Chromium's viewer (as for any PDF).
 async function print(record,bytes){
  if(!(bytes instanceof Uint8Array)||!bytes.length)return {ok:false,error:'bad-bytes'};
  const file=path.join(app.getPath('temp'),'kinan-pdf-print-'+Date.now().toString(36)+'.pdf');
  try{await fs.promises.writeFile(file,Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength))}catch{return {ok:false,error:'write'}}
  const copy=webContentsApi.create({sandbox:true,contextIsolation:true,nodeIntegration:false,plugins:true});
  try{copy.setWindowOpenHandler(()=>({action:'deny'}));copy.on('will-navigate',event=>event.preventDefault())}catch{}
  copy.once('destroyed',()=>removeFile(file,fs));
  try{await copy.loadURL(pathToFileURL(file).href)}catch{}
  await new Promise(resolve=>setTimeout(resolve,600));
  const opened=await openPrintPreview(record.p,copy,{title:record.t.title,owns:true,editorPdf:true});
  if(opened!==true){try{copy.close()}catch{};return {ok:false,error:'print'}}
  return {ok:true};
 }
 // ---- closing with changes -----------------------------------------------------------------------------------
 // Asked by tabs-controller before a PDF tab closes: false keeps it open («Cancel», or «Save» which saves first).
 function confirmClose(p,t){
  const record=[...editors.values()].find(e=>e.t===t);
  if(!record||!record.dirty||record.wc.isDestroyed()||p.win.isDestroyed())return true;
  // The question is the editor's own in-page dialog (owner 2026-12-08: no Windows message box): its tab comes to the
  // front and asks; its answer closes the tab through kinan:pdf-close (pdf-editor-ipc.js).
  if(p.activeId!==t.id){p.activeId=t.id;try{showTab(p)}catch{};notify(p)}
  try{record.wc.focus()}catch{}
  record.wc.send('kinan:pdf-command',{command:'confirm-close'});
  return false;
 }
 function hasUnsaved(p){return [...editors.values()].some(e=>e.p===p&&e.dirty)}
 // The look of the shell (its colour variables, font, direction), handed to the editor so it matches every theme.
 const THEME_READ=`(()=>{const out={},cs=getComputedStyle(document.body);for(let i=0;i<cs.length;i++){const n=cs[i];if(n.startsWith('--'))out[n]=cs.getPropertyValue(n).trim()}
  return {vars:out,font:cs.fontFamily,scheme:cs.colorScheme,bodyClass:document.body.className,lang:document.documentElement.lang,dir:document.documentElement.dir,
  dark:matchMedia('(prefers-color-scheme: dark)').matches,themeAttr:document.documentElement.getAttribute('data-theme')||''}})()`;
 async function theme(record){
  const shell=record.p.win?.webContents;
  let look=null;
  try{if(shell&&!shell.isDestroyed())look=await shell.executeJavaScript(THEME_READ,true)}catch{}
  const lang=getStore()?.language==='en'?'en':'ar';
  return {...(look||{vars:{},font:'',bodyClass:''}),lang,dir:lang==='en'?'ltr':'rtl',private:!!record.p.private,overhang:overhang(record),frame:frame(record)};
 }
 // Where the tab's view sits in the window, in the editor's CSS px (owner 2026-12-09: the start page and the paper
 // area wear the theme's colour as Settings does). The shell's wash is one gradient in window coordinates
 // (zen-sheet.css «One fabric»); the editor lays the same layers over the whole window and shows its own part of
 // them, so no edge shows between the bars and the editor.
 function frame(record){
  try{
   const view=record.t.view,win=record.p.win;if(!view||!win||win.isDestroyed())return null;
   const b=view.getBounds(),c=win.getContentBounds(),z=record.wc.getZoomFactor()||1;
   return {x:Math.round(b.x/z),y:Math.round(b.y/z),w:Math.round(c.width/z),h:Math.round(c.height/z)};
  }catch{return null}
 }
 // CSS px of the tab's view below what is on screen: view-layout runs the page radius past the window's bottom
 // edge (p.pageArea is the part on screen), and the editor keeps its status bar above that strip.
 function overhang(record){
  try{
   const view=record.t.view,area=record.p.pageArea;if(!view||!area)return 0;
   const b=view.getBounds(),z=record.wc.getZoomFactor()||1;
   return Math.max(0,Math.round((b.y+b.height-(area.y+area.height))/z));
  }catch{return 0}
 }
 // Unified editor, picture mode: pick one picture and hand it to the shell's picture editor (the same surface the
 // screenshot editor uses). Private windows are refused, exactly as capture editing is.
 async function imageEditor(record,{focus='',picture=null}={}){
  if(record.p.private)return {ok:false,error:'private'};
  // PDF ↔ picture (Sami 2026-12-13, item 5 step 4): with a file open, «صورة» hands the current page, drawn with its
  // items, to the picture editor; nothing is written anywhere until the person saves it there.
  if(picture){
   const shellWc=record.p.win?.webContents;if(!shellWc||shellWc.isDestroyed())return {ok:false,error:'no-shell'};
   const m=/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(picture.dataUrl||''));
   if(!m||m[1].length>4*Math.ceil(LOCAL_IMAGE_MAX/3))return {ok:false,error:'bad-bytes'};
   const bytes=Buffer.from(m[1],'base64'),size=imageDimensions(bytes);
   if(bytes.length>limits.localMaxBytes||size?.kind!=='png'||!fitImage(size))return {ok:false,error:'bad-bytes'};
   const name=path.basename(String(picture.name||'')).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'').trim().slice(0,200)||'page.png';
   shellWc.send('kinan:open-image-editor',{dataUrl:picture.dataUrl,name:/\.png$/i.test(name)?name:name+'.png'});
   return {ok:true};
  }
  const picked=await pickFiles(record,{kind:'images',multi:false});
  if(!picked?.ok||!picked.files?.length)return picked?.error==='cancelled'?{ok:false,error:'cancelled'}:{ok:false,error:'unreadable',failed:picked?.failed};
  const file=picked.files[0];
  const shell=record.p.win?.webContents;
  if(!shell||shell.isDestroyed())return {ok:false,error:'no-shell'};
  const bytes=Buffer.from(file.bytes.buffer,file.bytes.byteOffset,file.bytes.byteLength);
  if(!pictureHeaderFits(String(file.mime||'').toLowerCase().slice(6),bytes,fitImage))return {ok:false,error:'bad-bytes'};
  const dataUrl='data:'+(file.mime||'image/png')+';base64,'+bytes.toString('base64');
  // A token for the file itself (editor-files.js), so «حفظ» writes beside it and pin / read text work on it.
  const token=file.sourcePath?EDITOR_FILES.register(file.sourcePath):undefined;
  shell.send('kinan:open-image-editor',{dataUrl,name:file.name,token,...(focus==='bg'?{focus}:{})});
  if(file.sourcePath)noteOpened(record.p,file.sourcePath,'image');
  return {ok:true};
 }
 // PDF ↔ picture (Sami 2026-12-13): the picture editor's «فتح محرر كنان» opens its picture, with its edits, as a
 // one-page PDF in a new editor tab (the page drawn there from the picture, unsaved until saved).
 function openPictureAsPdf(p,picture){
  const m=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(picture?.dataUrl||''));
  if(!m||m[2].length>4*Math.ceil(limits.localMaxBytes/3))return {ok:false,error:'bad-bytes'};
  const bytes=Buffer.from(m[2],'base64'),size=imageDimensions(bytes);
  if(bytes.length>limits.localMaxBytes||size?.kind!==m[1]||!fitImage(size))return {ok:false,error:'bad-bytes'};
  const stem=path.basename(String(picture.name||'')).replace(/\.(png|jpe?g|webp|gif|bmp)$/i,'').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'').trim().slice(0,180)||'picture';
  const token=register({bytes:Buffer.alloc(0),picture:{mime:'image/'+m[1],bytes},name:stem+'.pdf',filePath:'',url:'',source:'new',private:!!p.private,fit:'page'});
  newTab(p,TAB_URL+'?doc='+token);return {ok:true};
 }
 function pushTheme(){for(const record of editors.values())if(!record.wc.isDestroyed())void theme(record).then(look=>{try{record.wc.send('kinan:pdf-theme',look)}catch{}})}
 return {SCHEME,ORIGIN,TAB_URL,isEditorURL,tokenOf,attach,editorOf,docs,editors,openFile,openDialog,openUrl,openDownload,openFromTab,openPictureAsPdf,recentDownloads,downloadThumb,
  latestScreenshot,openSettings,clipboardImage,fetchImage,folderFiles,folderRead,openBytes,saveImage,scanners:()=>SCANNER.list(),scan:options=>SCANNER.scan(options),ocr:OCR,saveTarget,pickFolder,fileExists,saveTo,pickFiles,convertImage:(bytes,name)=>IMAGES.convert(bytes,name,limits),signatureList,signatureSave,signatureDelete,imageMime,imageEditor,save,saveText,print,confirmClose,hasUnsaved,theme,pushTheme,register,openToken,fonts:pdfFonts,translate,googleTextUrl,clipboard,shell,looksLikePdf,MAX_BYTES};
}
// main's wrapper for these channels: the top frame only (channel-policy.js fromTopFrame), the editor of a PDF tab
// as {editor,p,private}, any other sender must be a KINAN window (findProfile throws otherwise).
function pdfChannelHandle({ipcMain,guardChannels,editorOf,findProfile}){
 const {fromTopFrame}=require('../channel-policy.js');
 return guardChannels((name,fn)=>ipcMain.handle('kinan:'+name,(event,...args)=>{
  if(!fromTopFrame(event))throw Error('untrusted-frame');
  const editor=editorOf(event.sender);
  if(editor)return fn({editor,p:editor.p,private:!!editor.p.private},...args);
  return fn(findProfile(event.sender),...args);
 }),{mode:'enforce'});
}
module.exports={atomicWrite,readBoundedFile,pdfChannelHandle,createPdfEditor,registerPdfScheme,isEditorURL,tokenOf,resolveAsset,SCHEME,TAB_URL,PARTITION,CSP};
