'use strict';
// PDF editor channels (electron/pdf/pdf-editor.js). Two kinds of caller, told apart by main's wrapper:
//   - the editor page of a PDF tab (pdf-editor-preload.js): the first argument is {editor, p, private}, the editor
//     registered for exactly that webContents; any other sender gets {ok:false,error:'no-editor'};
//   - the shell (toolbar button, Downloads «Edit», «Open in editor» over Chromium's viewer): the first argument is
//     the window, as for every shell channel.
// Every channel is listed in channel-policy.js. None writes the saved profile; a private window gets no recent
// downloads, and a save from a private window always goes through the save dialog.
const MAX_TEXT=2*1024*1024;
const str=(v,max=4096)=>typeof v==='string'?v.slice(0,max):'';
function registerPdfEditorIpc({handle,getPdfEditor,newTab,notify}){
 const ed=ctx=>ctx&&ctx.editor&&!ctx.editor.wc?.isDestroyed?.()?ctx.editor:null;
 const shellWindow=ctx=>ctx&&!ctx.editor&&ctx.win&&Array.isArray(ctx.tabs)?ctx:null;
 const NO={ok:false,error:'no-editor'};
 const editorOnly=fn=>async(ctx,...args)=>{const e=ed(ctx),api=getPdfEditor();if(!e||!api)return NO;return fn(e,api,...args)};
 // The document of this tab: its bytes (a copy), name and where it came from.
 handle('pdf-doc',editorOnly((e,api,token)=>{
  const t=str(token,64);if(!t||t!==e.token)return {ok:false,error:'no-doc'};
  const doc=api.docs.get(t);if(!doc)return {ok:false,error:'no-doc'};
  return {ok:true,name:doc.name,bytes:new Uint8Array(doc.bytes),picture:doc.picture?{mime:doc.picture.mime,bytes:new Uint8Array(doc.picture.bytes)}:null,source:doc.source,fit:doc.fit||'',hasFile:!!doc.filePath,url:doc.url||'',private:!!e.p.private};
 }));
 handle('pdf-theme',editorOnly((e,api)=>api.theme(e)));
 handle('pdf-open-dialog',editorOnly((e,api)=>api.openDialog(e.p,e)));
 handle('pdf-open-path',editorOnly((e,api,file,options={})=>{const f=str(file,4096);return f?api.openFile(e.p,f,{source:'drop',record:options?.newTab===true?null:e}):{ok:false,error:'missing'}}));
 // A picture dragged from a page in another tab (its web address): fetched here through this window's own session
 // (the editor's page fetches nothing), an image only, at most 25 MB; nothing is written anywhere.
 handle('pdf-fetch-image',editorOnly((e,api,url)=>api.fetchImage(e.p,str(url,8192))));
 handle('pdf-open-url',editorOnly((e,api,url)=>api.openUrl(e.p,str(url,8192),{record:e})));
 handle('pdf-recent-downloads',editorOnly((e,api)=>e.p.private?[]:api.recentDownloads(e.p)));
 // The first page of a recent PDF as a picture: the file's bytes to draw it from, or the picture this session
 // already drew; with {stamp,png}, the page hands back what it drew from those bytes, or png null when it could not
 // draw them (kept in memory only). Nothing for a private window.
 handle('pdf-download-thumb',editorOnly((e,api,id,drawn)=>e.p.private?{ok:false,error:'private'}:api.downloadThumb(e.p,str(id,200),
  drawn&&typeof drawn==='object'?{stamp:str(drawn.stamp,80),png:drawn.png instanceof Uint8Array?drawn.png:null,meta:drawn.meta&&typeof drawn.meta==='object'?drawn.meta:null}:null)));
 // The start page (Sami's design 2026-12-12): the newest screenshot (its name and time, or opened in the picture
 // editor; refused for a private window as capture editing is), KINAN's Settings at the editor's card, and the picture
 // on the clipboard for «Paste a picture».
 handle('pdf-latest-screenshot',editorOnly((e,api,open)=>api.latestScreenshot(e.p,{open:open===true})));
 handle('pdf-open-settings',editorOnly((e,api)=>api.openSettings(e.p)));
 handle('pdf-paste-image',editorOnly((_e,api)=>api.clipboardImage()));
 handle('pdf-open-download',editorOnly((e,api,id)=>api.openDownload(e.p,str(id,200),e)));
 // Read without blocking main (pdf-fonts.js listAsync): a synchronous scan of C:\Windows\Fonts froze the browser.
 handle('pdf-fonts',editorOnly(async(_e,api)=>{try{return await api.fonts.listAsync()}catch{return {families:[],defaultFamily:'',fallbacks:[]}}}));
 handle('pdf-font-bytes',editorOnly(async(_e,api,id)=>{try{const got=await api.fonts.fontBytes(str(id,40));return got?{ok:true,bytes:got.bytes,postscriptName:got.postscriptName}:{ok:false}}catch{return {ok:false}}}));
 handle('pdf-save',editorOnly(async(e,api,payload={})=>{
  const mode=['save','saveAs','copy','extract'].includes(payload?.mode)?payload.mode:'save';
  const result=await api.save(e,payload?.bytes,{mode,name:str(payload?.name,200)});
  if(result.ok&&(mode==='save'||mode==='saveAs')){e.dirty=false;if(e.closeAfterSave){e.closeAfterSave=false;setImmediate(()=>{try{if(e.p.tabs.includes(e.t))api.closeTabNow?.(e.p,e.t.id)}catch{}})}}
  else if(!result.ok)e.closeAfterSave=false;
  return result;
 }));
 // KINAN's own save dialog: where the open file is, a folder from the OS folder picker, whether a name is taken,
 // and the write itself (the original only with original:true, after the editor's own «Replace» question).
 handle('pdf-save-target',editorOnly((e,api)=>api.saveTarget(e)));
 handle('pdf-pick-folder',editorOnly((e,api,current)=>api.pickFolder(e,str(current,4096))));
 handle('pdf-file-exists',editorOnly((e,api,payload={})=>api.fileExists(str(payload?.folder,4096),str(payload?.name,260))));
 handle('pdf-save-to',editorOnly(async(e,api,payload={})=>{
  const result=await api.saveTo(e,payload?.bytes,{folder:str(payload?.folder,4096),name:str(payload?.name,260),original:payload?.original===true,overwrite:payload?.overwrite===true,becomes:payload?.becomes===true});
  if(result.ok&&payload?.clean===true){e.dirty=false;e.t.pdfDirty=false;notify(e.p)}
  return result;
 }));
 // Pictures and PDFs chosen in the OS file picker (items 8-9); the saved signatures of this profile (item 8: a private
 // window may use them, never adds or removes one).
 handle('pdf-pick-files',editorOnly((e,api,payload={})=>api.pickFiles(e,{kind:str(payload?.kind,16),multi:payload?.multi===true})));
 // TIFF / HEIC dropped or fetched into the editor: converted by Windows (pdf-image-convert.js).
 handle('pdf-convert-image',editorOnly((_e,api,payload={})=>payload?.bytes instanceof Uint8Array?api.convertImage(payload.bytes,str(payload?.name,260)):{ok:false,error:'bad-bytes'}));
 // Item 9: the pages panel's insert list and the scanner.
 handle('pdf-folder-files',editorOnly((e,api)=>api.folderFiles(e)));
 handle('pdf-folder-read',editorOnly((e,api,name)=>api.folderRead(e,str(name,260))));
 handle('pdf-open-bytes',editorOnly((e,api,payload={})=>api.openBytes(e,payload?.bytes,{name:str(payload?.name,200),newTab:payload?.newTab===true,fit:payload?.fit==='page'?'page':''})));
 handle('pdf-image-editor',editorOnly((e,api,options)=>api.imageEditor(e,{focus:options?.focus==='bg'?'bg':'',picture:options?.picture&&typeof options.picture==='object'?{dataUrl:str(String(options.picture.dataUrl||''),80000000),name:str(String(options.picture.name||''),200)}:null})));
 handle('pdf-save-image',editorOnly((e,api,payload={})=>api.saveImage(e,payload?.bytes,{folder:str(payload?.folder,4096),name:str(payload?.name,260),overwrite:payload?.overwrite===true})));
 handle('pdf-scanners',editorOnly((_e,api)=>api.scanners()));
 handle('pdf-scan',editorOnly((_e,api,o={})=>api.scan({deviceId:str(o?.deviceId,512),dpi:Number(o?.dpi)||200,color:str(o?.color,8),source:str(o?.source,8)})));
 // «Extract text» on a scanned page (batch 2 item 10): null asks whether this computer can read text in a picture (the
 // button is hidden where it cannot); a PNG of the page is read by Windows' OCR (pdf-ocr.js). Nothing is kept.
 handle('pdf-ocr',editorOnly(async(_e,api,bytes)=>bytes===null?{ok:true,available:await api.ocr.available()}:bytes instanceof Uint8Array?api.ocr.readPage(bytes):{ok:false,error:'bad-bytes'}));
 handle('pdf-signatures',editorOnly((_e,api)=>api.signatureList()));
 handle('pdf-signature-save',editorOnly((e,api,data)=>e.p.private?{ok:false,error:'private'}:api.signatureSave(str(data,1024*1024))));
 handle('pdf-signature-delete',editorOnly((e,api,id)=>e.p.private?{ok:false,error:'private'}:api.signatureDelete(str(id,64))));
 handle('pdf-save-text',editorOnly((e,api,payload={})=>payload?.text?.length>MAX_TEXT?{ok:false,error:'too-large'}:api.saveText(e,str(payload?.text,MAX_TEXT),str(payload?.name,200))));
 handle('pdf-print',editorOnly((e,api,bytes)=>api.print(e,bytes)));
 handle('pdf-state',editorOnly((e,_api,state={})=>{e.dirty=!!state?.dirty;e.t.pdfDirty=e.dirty;notify(e.p);return true}));
 // The editor's own «close» after its in-page unsaved-changes dialog: «Close without saving» drops the changes;
 // otherwise the tab closes only once nothing is unsaved (after «Save»).
 handle('pdf-close',editorOnly((e,api,options={})=>{
  if(options?.discard===true){e.dirty=false;e.t.pdfDirty=false}
  if(e.dirty)return false;
  setImmediate(()=>{try{if(e.p.tabs.includes(e.t))api.closeTabNow?.(e.p,e.t.id)}catch{}});
  return true;
 }));
 handle('pdf-copy-text',editorOnly((_e,api,text)=>{const v=str(text,MAX_TEXT);if(!v)return false;api.clipboard.writeText(v);return true}));
 // Translation: the browser's own translator (on this device, Arabic and English); any other language may open
 // Google Translate in a tab of this same window when the settings allow it, as the page's «Translate» does.
 handle('pdf-translate',editorOnly(async(_e,api,text)=>{
  const v=str(text,20000).trim();if(!v||text.length>20000)return {status:'failed'};
  let result;try{result=await api.translate(v)}catch{result={status:'failed'}}
  if(result?.status!=='translated')return {status:result?.status==='unsupported'?'unsupported':'failed',google:!!api.googleTextUrl(v)};
  return {status:'translated',from:result.from,to:result.to,text:String(result.text||'')};
 }));
 handle('pdf-translate-google',editorOnly((e,api,text)=>{const url=api.googleTextUrl(str(text,5000));if(!url)return false;newTab(e.p,url);return true}));
 // A link inside the PDF, after the person clicked it: opens in a normal tab of this window.
 handle('pdf-open-link',editorOnly((e,_api,url)=>{const v=str(url,4096);if(!/^https?:\/\//i.test(v))return false;newTab(e.p,v);return true}));
 // Shell: open the editor (an empty tab, a file from Downloads, or the PDF shown in a tab by Chromium's viewer).
 handle('pdf-editor-open',async(ctx,request={})=>{
  const p=shellWindow(ctx),api=getPdfEditor();if(!p||!api)return {ok:false,error:'no-window'};
  if(request?.download)return api.openDownload(p,str(String(request.download),200));
  if(request?.fromTab)return api.openFromTab(p,Number(request.fromTab)||0);
  if(request?.picture&&typeof request.picture==='object')return api.openPictureAsPdf(p,{dataUrl:str(String(request.picture.dataUrl||''),80000000),name:str(String(request.picture.name||''),200)});
  newTab(p,api.TAB_URL);return {ok:true};
 });
}
module.exports={registerPdfEditorIpc};
