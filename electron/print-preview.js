'use strict';
const {escapeHtml}=require('./html-text.js');
const {fileErrorCode}=require('./error-log.js');
const {safeErrorCode}=require('./network-error-page.js');
const pathToFileURL=require('node:url').pathToFileURL;
const {openRangePrintSource}=require('./print-range-source.js');
const {isTopLevelPdfViewer}=require('./pdf/pdf-viewer-print.js');
// KINAN's print preview, Chrome's way: ONE window — the preview lives inside the browser window as an overlay above
// the page area, laid out exactly like Chrome's: the laid-out paper fills the page area and the settings sit in a
// sidebar on the reading end (left in Arabic, right in English, as Chrome mirrors it), so no second window exists to
// close or lose, it hides when the tab changes and comes back with it, Esc or navigation closes it. The bar carries
// Chrome's settings: printer (and Save as PDF), pages, copies, layout, colour and — under «advanced» — paper size,
// pages per sheet, margins, scale, two-sided, headers/footers and background graphics. The paper is drawn with the
// same options the Print button sends (printToPDF mirrors print). Printing is silent to the chosen printer with every
// option on the bar; Windows' own dialog opens only when asked (a link on the bar, Ctrl+Shift+P, or the settings
// toggle). Settings are remembered per printer, except the copies and the page range, as Chrome does.
// Chrome's sidebar is 384px wide; in a narrow window it gives up room to the paper but never drops under 300px.
const SIDEBAR_WIDTH=384,SIDEBAR_MIN=300;
// Its own window (owner, 2026-12-04): given BrowserWindow, the preview opens in a window the size of Chrome's print
// dialog, centred on the browser window and kept on its screen, resizable down to PREVIEW_MIN, frameless with KINAN's
// own title area (the page title and a × with a tip; Esc closes too). The bar page draws that title area across the
// top and the sidebar under it; the paper view sits above the rest. Without BrowserWindow it stays the overlay below.
const PREVIEW_SIZE=Object.freeze({width:1000,height:700}),PREVIEW_MIN=Object.freeze({width:720,height:500}),TITLE_HEIGHT=44;
function previewWindowBounds(parent,workArea=null){
 const width=PREVIEW_SIZE.width,height=PREVIEW_SIZE.height;
 let x=Math.round((parent?.x||0)+((parent?.width||width)-width)/2),y=Math.round((parent?.y||0)+((parent?.height||height)-height)/2);
 if(workArea&&workArea.width>0&&workArea.height>0){
  x=Math.max(workArea.x,Math.min(x,workArea.x+workArea.width-width));
  y=Math.max(workArea.y,Math.min(y,workArea.y+workArea.height-height));
 }
 return {x,y,width,height};
}
const BAR_HEIGHT=SIDEBAR_WIDTH; // older name kept for callers that only need a size
const MAX_COPIES=99,PRINT_TIMEOUT=60000,RENDER_DEBOUNCE=180;
const PDF_DEST='__kinan-pdf__';
const PRINT_KEYS=Object.freeze(['kxPrint','kxPpPrinter','kxPpNoPrinters','kxPpCopies','kxPpPortrait','kxPpLandscape','kxPpSave',
 'kxPpSaveTitle','kxPpAdvanced','kxPpClose','kxPpSending','kxPpSent','kxPpPrintFailed','kxPpSaved','kxPpSaveFailed',
 'kxPpLayoutFailed','kxPpNoPrinter','kxPpSavePdfDest','kxPpPages','kxPpPagesAll','kxPpPagesFrom','kxPpColor','kxPpBlackWhite',
 'kxPpMoreSettings','kxPpPaper','kxPpPerSheet','kxPpMargins','kxPpDefault','kxPpNone','kxPpMinimum','kxPpScale','kxPpTwoSided',
 'kxPpTwoSidedNone','kxPpTwoSidedLong','kxPpTwoSidedShort','kxPpHeaders','kxPpBackgrounds','kxPpNativeDialog','kxPpOffline',
 'kxPpPreferences','kxPpCollate','kxPpDestination','kxPpLayout','kxPpColorMode','kxPpColorOn','kxPpCustom','kxPpRangeHint',
 'kxPpCancel','kxPpOptions','kxPpTwoSidedPrint','kxPpSaveButton','kxPpLoading','kxPpSheetOne','kxPpSheetTwo','kxPpSheetFew',
 'kxPpSheetMany','kxPpPageOne','kxPpPageTwo','kxPpPageFew','kxPpPageMany','kxPpPrinterOnlyHint','kxPpRangeInvalid']);
const OPTION_DEFAULTS=Object.freeze({copies:1,landscape:false,color:true,collate:true,pageRanges:null,paperSize:'',
 pagesPerSheet:1,margins:'default',scale:100,duplex:'none',headers:false,backgrounds:true});
const MARGIN_IN=Object.freeze({default:.394,minimum:0,none:0});
const SHEETS=[1,2,4,6,9,16];
// Paper names Electron 45 accepts for BOTH webContents.print (A0–A6, Legal, Letter, Tabloid) and printToPDF (the same
// plus Ledger): the common ones only. A driver's own form names («A4 (210 x 297 mm)», localised names) are never passed,
// so the paper and the job always agree. Custom sizes are not offered.
const PAPER_SIZES=Object.freeze(['A3','A4','A5','Letter','Legal','Tabloid']);
const MAX_PAGE=100000;
function paperName(value){
 const wanted=String(value||'').trim().toLowerCase();
 return PAPER_SIZES.find(size=>size.toLowerCase()===wanted)||'';
}
// «1-3,5» → [{from:1,to:3},{from:5,to:5}] (1-based, as people count); null for anything empty, malformed, zero,
// reversed or absurdly large — an invalid range is never read as «all pages». Arabic-Indic digits and the Arabic
// comma are read too. The sidebar (print-preview-preload.js) keeps the same rules for its live check.
function parseRanges(text){
 if(typeof text!=='string')return null;
 const clean=text.replace(/[\u0660-\u0669]/g,d=>String(d.charCodeAt(0)-0x660)).replace(/[\u06F0-\u06F9]/g,d=>String(d.charCodeAt(0)-0x6F0))
  .replace(/[\u060C]/g,',').replace(/[\u2013\u2014]/g,'-').trim();
 if(!clean)return null;
 const ranges=[];
 for(const part of clean.split(',')){
  const m=/^\s*(\d{1,6})\s*(?:-\s*(\d{1,6})\s*)?$/.exec(part);
  if(!m)return null;
  const from=Number(m[1]),to=m[2]===undefined?from:Number(m[2]);
  if(from<1||to<from||to>MAX_PAGE)return null;
  ranges.push({from,to});
 }
 return ranges.length?ranges:null;
}
function rangesText(ranges){return ranges.map(r=>r.from===r.to?String(r.from):r.from+'-'+r.to).join(',')}
// The stored range is canonical text; a legacy {from,to} (older saved options or callers) is read and converted.
function rangesOf(value){
 if(value===null||value===undefined||value==='all'||value==='')return null;
 if(typeof value==='string')return parseRanges(value);
 const list=Array.isArray(value)?value:[value];
 const ranges=[];
 for(const item of list){
  if(!item||typeof item!=='object')return null;
  const from=Math.max(1,Math.round(Number(item.from))),to=Math.max(from,Math.round(Number(item.to)));
  if(!Number.isFinite(from)||!Number.isFinite(to)||to>MAX_PAGE)return null;
  ranges.push({from,to});
 }
 return ranges.length?ranges:null;
}
// Keeps the bar honest: only known keys, numbers in range, enums in their list. Unknown patches are dropped.
function normalizeOptions(patch,current={}){
 const o={...OPTION_DEFAULTS,...current};
 if(patch&&typeof patch==='object')for(const [key,value] of Object.entries(patch)){
  if(key==='copies'){o.copies=clampCopies(value===undefined?o.copies:value);continue}
  if(key==='pageRanges'){
   if(value===null||value==='all'||value===undefined){o.pageRanges=null;continue}
   const ranges=rangesOf(value);
   if(ranges)o.pageRanges=rangesText(ranges); // an invalid patch keeps the range as it was
   continue;
  }
  if(key==='landscape'||key==='color'||key==='collate'||key==='headers'||key==='backgrounds'){o[key]=value===true;continue}
  if(key==='paperSize'){o.paperSize=paperName(value);continue}
  if(key==='pagesPerSheet'){o.pagesPerSheet=SHEETS.includes(Math.round(Number(value)))?Math.round(Number(value)):1;continue}
  if(key==='margins'){o.margins=Object.hasOwn(MARGIN_IN,value)?value:'default';continue}
  if(key==='scale'){const n=Math.round(Number(value));o.scale=Number.isFinite(n)?Math.min(200,Math.max(10,n)):100;continue}
  if(key==='duplex'){o.duplex=['none','long','short'].includes(value)?value:'none';continue}
 }
 return o;
}
function clampCopies(value){
 const number=Math.round(Number(value));
 return Number.isFinite(number)?Math.min(MAX_COPIES,Math.max(1,number)):1;
}
// A page title is used as the file name, so a name Windows cannot hold becomes a space instead of a failed save.
function fileStem(title){
 const stem=String(title||'').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80);
 return stem||'page';
}
// Windows keeps a PDF the viewer has open until the viewer lets go of it, which can be a moment after the view is
// gone: the file is tried again instead of being left in the temporary folder.
function removeFile(file,fs,tries=15){
 if(!file)return;
 let last=null;
 const attempt=left=>{
  try{fs.rmSync(file,{force:true});last=null}catch(error){last=error}
  let exists=false;
  try{exists=fs.existsSync(file)}catch{}
  if(!exists)return;
  if(left>0)setTimeout(()=>attempt(left-1),400);
  else console.warn('Print preview file could not be removed:',fileErrorCode(last));
 };
 attempt(tries);
}
// The print job: silent, straight to the printer, with every option on the bar (the same shape the preview drew).
// Electron's webContents.print takes scaleFactor as the percent (its default is 100), pageRanges as zero-based
// {from,to} pairs, and keeps the printer's own duplex default unless told — so one-sided is sent as 'simplex'.
function printOptions(session,landscape){
 const o=session.opts,options={silent:true,printBackground:o.backgrounds,color:o.color,copies:o.copies,collate:o.collate};
 if(session.deviceName&&session.deviceName!==PDF_DEST)options.deviceName=session.deviceName;
 if(landscape)options.landscape=true;
 const paper=paperName(o.paperSize);
 if(paper)options.pageSize=paper;else options.usePrinterDefaultPageSize=true;
 if(o.scale!==100)options.scaleFactor=o.scale;
 if(o.pagesPerSheet>1)options.pagesPerSheet=o.pagesPerSheet;
 options.duplexMode=o.duplex==='long'?'longEdge':o.duplex==='short'?'shortEdge':'simplex';
 if(o.margins!=='default')options.margins={marginType:o.margins==='none'?'none':'printableArea'};
 // webContents.print counts pages from 0 (Electron's PageRanges); the sidebar counts them from 1, as people do.
 const ranges=rangesOf(o.pageRanges);
 if(ranges)options.pageRanges=ranges.map(r=>({from:r.from-1,to:r.to-1}));
 if(o.headers){options.header=session.title;options.footer=headerFooter(session)}
 return options;
}

// The paper: printToPDF mirrors the job, so what is on screen is what prints (n-up and two-sided are printer-side
// turns Chromium cannot lay out in a PDF; the job still carries them). printToPDF's own option names since Electron 21:
// scale (not scaleFactor), margins {top,bottom,left,right} in inches (not marginTop…), pageRanges as a «1-3,5» string —
// the old names are ignored silently, which left the paper unchanged when the scale, margins or pages changed.
// printToPDF has no colour option: grayscale is print-media CSS put on the source around the layout (withLayout).
function pdfOptions(session,landscape){
 const o=session.opts,options={printBackground:o.backgrounds};
 if(landscape)options.landscape=true;
 const paper=paperName(o.paperSize);
 if(paper){options.pageSize=paper}
 else if(!landscape)options.preferCSSPageSize=true;else options.pageSize='A4';
 if(o.scale!==100)options.scale=o.scale/100;
 const margin=MARGIN_IN[o.margins];
 if(o.margins!=='default')options.margins={top:margin,bottom:margin,left:margin,right:margin};
 const ranges=rangesOf(o.pageRanges);
 if(ranges)options.pageRanges=rangesText(ranges);
 if(o.headers){options.displayHeaderFooter=true;
  const dir=session.dir==='rtl'?'rtl':'ltr';
  options.headerTemplate='<div style="font-size:9px;width:100%;padding:0 12px;color:#444;direction:'+dir+
   ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escapeHtml(session.title)+'</div>';
  options.footerTemplate='<div style="font-size:9px;width:100%;padding:0 12px;color:#444;direction:'+dir+
   '"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'}
 return options;
}
// Black and white on the paper and in the saved PDF: a print-media filter, so the page on screen never changes.
// Print CSS cannot reach Chromium's PDF plugin. Desaturate the laid-out pages only,
// keeping text and vectors. A white source has zero saturation and leaves margins white.
async function grayPdfPaper(bytes){
 const pdf=require('../vendor/pdf/pdf-lib.min.js');
 const doc=await pdf.PDFDocument.load(bytes,{updateMetadata:false});
 for(const page of doc.getPages()){
  const state=page.node.newExtGState('Gray',doc.context.obj({Type:'ExtGState',BM:'Saturation'}));
  const {x,y,width,height}=page.getMediaBox();
  page.pushOperators(pdf.pushGraphicsState(),pdf.setGraphicsState(state),pdf.setFillingRgbColor(1,1,1),
   pdf.rectangle(x,y,width,height),pdf.fill(),pdf.popGraphicsState());
 }
 return Buffer.from(await doc.save({useObjectStreams:false}));
}
const GRAYSCALE_CSS='@media print{html{-webkit-filter:grayscale(100%)!important;filter:grayscale(100%)!important}}';
// How many pages the laid-out paper has (Chrome's «N sheets of paper» is worked out from it in the sidebar).
// Chromium writes one «/Type /Page» object per page; the page tree's /Count is the fallback.
function countPdfPages(pdf){
 try{
  const text=Buffer.from(pdf).toString('latin1');
  const pages=(text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)||[]).length;
  if(pages>0)return pages;
  let most=0;for(const m of text.matchAll(/\/Count\s+(\d+)/g))most=Math.max(most,Number(m[1]));
  return most||1;
 }catch{return 1}
}
function headerFooter(session){
 let host='';try{host=new URL(session.source.getURL?.()||'').host}catch{}
 return [host||fileStem(session.title),new Date().toLocaleDateString(session.dir==='rtl'?'ar':'en')].join(' — ');
}
// Chrome's layout: the sidebar takes 384px (less in a narrow window, never under 300px and never more than half the
// page area unless the area itself is that small) on the inline-end side — left in RTL, right in LTR — and the paper
// takes the rest, both the full height of the page area.
function sidebarLayout(rect,dir){
 const width=Math.max(0,Math.round(rect.width)),height=Math.max(0,Math.round(rect.height));
 const side=Math.min(width,Math.max(Math.min(SIDEBAR_MIN,width),Math.min(SIDEBAR_WIDTH,Math.floor(width/2))));
 const paperWidth=Math.max(0,width-side);
 if(dir==='ltr')return {paper:{x:rect.x,y:rect.y,width:paperWidth,height},bar:{x:rect.x+paperWidth,y:rect.y,width:side,height}};
 return {bar:{x:rect.x,y:rect.y,width:side,height},paper:{x:rect.x+side,y:rect.y,width:paperWidth,height}};
}
function createPrintPreview({WebContentsView,webContentsApi=null,BrowserWindow=null,screen=null,ipcMain,app,fs,path,dialog,nativeText=key=>key,icon=null,
 direction=()=>'rtl',cornerScale=()=>1,printers=null,prefs=null,contract=null,nativeTheme=null,themeLook=null}){
 if(!ipcMain)throw new TypeError('createPrintPreview needs ipcMain');
 if(!contract)throw new TypeError('createPrintPreview needs the shell contract (top, remove, rect, canTakeEsc)');
 const printersWin=printers||require('./printers-win.js').createPrintersWin();
 const sessions=new Set();
 const papers=new WeakMap(); // one preview per page: printing it again replaces the paper in place
 const layouts=new WeakMap(); // per source: the PDF layout or print in flight, so no job ever shares the grayscale CSS
 let wired=false,sequence=0;
 const text=key=>nativeText(key);
 function send(session,channel,payload){
  const contents=session?.bar?.webContents;
  try{if(contents&&!contents.isDestroyed())contents.send(channel,payload)}catch{}
 }
 function status(session,tone,message){send(session,'kinan:pp-status',{tone,message})}
 function strings(){const table={};for(const key of PRINT_KEYS)table[key]=text(key);return table}
 function viewFor(preferences){
  const view=new WebContentsView({webPreferences:{...preferences,sandbox:true,contextIsolation:true,nodeIntegration:false}});
  try{view.webContents.setWindowOpenHandler(()=>({action:'deny'}))}catch{}
  return view;
 }
 // Chrome keeps the preview open behind the system dialog; nothing here prints without being asked to.
 function nativePrint(session){
  if(session.closed||!session.source||session.source.isDestroyed())return {ok:false,reason:'closed'};
  try{session.source.print({silent:false});return {ok:true}}catch(error){return {ok:false,reason:String(error?.message||error)}}
 }
 // The bar's state: the printers with Windows' own default first pick, what the chosen printer can do, whether it is
 // reachable, and the options as they stand (the per-printer memory already applied).
 async function state(session){
  let list=[];
  try{list=await session.source.getPrintersAsync()}catch(error){console.warn('Print preview could not read the printers:',error?.message||error)}
  const printers=(Array.isArray(list)?list:[]).map(printer=>({name:String(printer?.name||''),
   label:String(printer?.displayName||printer?.name||'')})).filter(printer=>printer.name);
  if(!session.deviceName||(!printers.some(printer=>printer.name===session.deviceName)&&session.deviceName!==PDF_DEST)){
   let fallback='';
   try{fallback=await printersWin.defaultPrinter()}catch{}
   // No printer at all (owner 2026-12-07): Save as PDF, so the button reads «حفظ» and works instead of staying disabled.
   session.deviceName=printers.some(printer=>printer.name===fallback)?fallback:(printers[0]?.name||PDF_DEST);
  }
  // The printer's own memory comes with the printer, once per session (never over the changes made since).
  if(session.deviceName&&session.deviceName!==PDF_DEST&&session.appliedDevice!==session.deviceName){
   session.appliedDevice=session.deviceName;
   const remembered=prefs?prefs.read()?.[session.deviceName]:null;
   if(remembered){
    const before=JSON.stringify(pdfOptions(session,session.opts.landscape))+session.opts.color;
    session.opts=normalizeOptions(remembered,session.opts);
    // The paper was laid out before the printer's memory arrived: lay it out again with it.
    if(JSON.stringify(pdfOptions(session,session.opts.landscape))+session.opts.color!==before)scheduleRender(session);
   }
  }
  const caps=session.deviceName&&session.deviceName!==PDF_DEST?await printersWin.capabilities(session.deviceName):{};
  const saved=session.deviceName&&session.deviceName!==PDF_DEST&&prefs?prefs.read()?.[session.deviceName]||{}:{};
  return {title:session.title,windowed:!!session.win,dir:session.dir==='ltr'?'ltr':'rtl',deviceName:session.deviceName,opts:session.opts,
   printers,caps,saved,strings:strings(),pdfDest:PDF_DEST,pages:session.pages||0,paperSizes:paperSizesFor(session,caps),paperReady:!!session.paperShown,
   saveLabel:text('kxPpSavePdfDest'),offline:caps.online===false,
   // The corner setting's scale (sharp .5, soft 1, round 1.35), so the sidebar's controls have KINAN's corners (UI audit G9).
   rk:Math.min(1.35,Math.max(.5,Number(cornerScale())||1)),look:session.look||null};
 }
 // What the bar can show before the printers are known: everything but the printer row (loading:true keeps it and
 // Print disabled). No printer question is asked for it.
 function quickState(session){
  return {title:session.title,windowed:!!session.win,dir:session.dir==='ltr'?'ltr':'rtl',deviceName:'',opts:session.opts,
   printers:[],caps:{},saved:{},strings:strings(),pdfDest:PDF_DEST,pages:session.pages||0,paperSizes:paperSizesFor(session,{}),
   saveLabel:text('kxPpSavePdfDest'),offline:false,loading:true,paperReady:!!session.paperShown,
   rk:Math.min(1.35,Math.max(.5,Number(cornerScale())||1)),look:session.look||null};
 }
 // The printer's name travels with the request, and a request that changes it wins over the window's last state.
 function remember(session,request){
  const name=String(request?.deviceName||'').trim();
  if(name)session.deviceName=name;
  session.opts=normalizeOptions(request||{},session.opts);
 }
 function rememberPerPrinter(session){
  if(!prefs||!session.deviceName||session.deviceName===PDF_DEST)return;
  const {copies:_copies,pageRanges:_pageRanges,...kept}=session.opts; // copies and pages are of this print only, as Chrome does
  prefs.write(session.deviceName,kept);
 }
 function applyCaps(session,caps){
  // A printer that says nothing keeps every control neutral; one that says no colour dims the colour toggle.
  if(caps&&caps.color===false&&session.opts.color){session.opts.color=false;return true}
  return false;
 }
 // The sizes on the sidebar: Electron's common names, narrowed to those the printer's driver also lists when it lists
 // any of them (matched by name, never passed as the driver's own form name); Save as PDF gets them all.
 function paperSizesFor(session,caps){
  if(session.deviceName===PDF_DEST)return [...PAPER_SIZES];
  const listed=new Set((Array.isArray(caps?.sizes)?caps.sizes:[]).map(paperName).filter(Boolean));
  const sizes=listed.size?PAPER_SIZES.filter(size=>listed.has(size)):[...PAPER_SIZES];
  const chosen=paperName(session.opts?.paperSize);
  if(chosen&&!sizes.includes(chosen))sizes.push(chosen);
  return sizes;
 }
 // One PDF job at a time per source, with black and white as print-media CSS put on the source for the job only and
 // removed in finally — after a failed layout too — so the page on screen is never left grey.
 function layoutPdf(session,stale){
  const source=session.source;
  const options=pdfOptions(session,session.opts.landscape),gray=session.opts.color===false;
  const run=async()=>{
   if(stale?.())return null; // superseded preview waiting behind another PDF job
   let key=null;
   if(gray&&(session.editorPdf||session.pdfSource||await isTopLevelPdfViewer(source))){
    if(stale?.())return null;
    const bytes=await source.printToPDF(options);
    return stale?.()||!bytes?.length?null:grayPdfPaper(bytes);
   }
   if(gray&&typeof source.insertCSS==='function'){
    try{key=await source.insertCSS(GRAYSCALE_CSS,{cssOrigin:'user'})}catch(error){console.warn('Print preview could not apply grayscale:',error?.message||error)}
   }
   try{return await source.printToPDF(options)}
   finally{if(key&&typeof source.removeInsertedCSS==='function'){try{await source.removeInsertedCSS(key)}catch(error){console.warn('Print preview could not remove grayscale:',error?.message||error)}}}
  };
  return onSource(source,run);
 }
 // Runs one job on the source after the ones before it: layouts and the real print share the queue, so a print never
 // starts while a grayscale layout still has its CSS on the page (a colour job would come out grey).
 function onSource(source,run){
  const previous=layouts.get(source)||Promise.resolve();
  const job=previous.catch(()=>{}).then(run);
  const tail=job.catch(()=>{});
  layouts.set(source,tail);
  tail.then(()=>{if(layouts.get(source)===tail)layouts.delete(source)});
  return job;
 }
 // Resolves true (laid out), false (failed) or null (overtaken by a newer layout, whose result wins).
 async function renderPaper(session){
  if(session.closed)return false;
  if(session.renderTimer){clearTimeout(session.renderTimer);session.renderTimer=0}
  const generation=session.generation=(session.generation||0)+1;
  const stale=()=>session.closed||session.generation!==generation;
  let pdf=null;
  try{pdf=await layoutPdf(session,stale)}
  catch(error){if(stale())return session.closed?false:null;console.warn('Print preview could not lay out the page:',safeErrorCode(error?.code));return false}
  if(stale())return session.closed?false:null;
  if(!pdf||!pdf.length)return false;
  session.version+=1;
  const file=path.join(app.getPath('temp'),'kinan-print-'+session.sid+'-v'+session.version+'.pdf');
  try{fs.writeFileSync(file,pdf)}
  catch(error){console.warn('Print preview file could not be written:',fileErrorCode(error));return false}
  const previous=session.file;
  session.file=file;
  try{await session.paper.webContents.loadURL(pathToFileURL(file).href+'#toolbar=0&navpanes=0')}
  catch(error){console.warn('Print preview paper failed:',safeErrorCode(error?.code));if(session.file===file&&previous){session.file=previous}removeFile(file,fs);return stale()?null:false}
  if(previous&&previous!==file)removeFile(previous,fs);
  if(stale())return session.closed?false:null;
  session.pages=countPdfPages(pdf);
  // The paper view stays hidden over the bar's loading sheet until its first PDF is in, so no empty viewer shows.
  if(!session.paperShown){
   // In its own window the paper is drawn under the bar (whose loading sheet covers it) and raised over it once
   // Chromium's PDF viewer has painted a page: loadURL resolves before that, and the viewer's first frames are its
   // bare backdrop. Given up after 1.5 s: the paper is raised as it is.
   if(session.win&&!session.win.isDestroyed()){
    const wc=session.paper.webContents,until=Date.now()+1500;
    while(Date.now()<until&&!stale()&&!(await paperPainted(wc)))await new Promise(done=>setTimeout(done,30));
    if(stale())return session.closed?false:null;
    try{session.win.contentView.addChildView(session.paper)}catch{} // to the top
   }
   session.paperShown=true;
  }
  send(session,'kinan:pp-pages',{pages:session.pages});
  return true;
 }
 // A page on the viewer: more than its one backdrop colour.
 async function paperPainted(wc){
  try{
   const img=await wc.capturePage(),bmp=img.toBitmap(),colours=new Set();
   for(let i=0;i<bmp.length&&colours.size<3;i+=4*211)colours.add(bmp[i]>>4<<8|bmp[i+1]>>4<<4|bmp[i+2]>>4);
   return colours.size>=3;
  }catch{return false}
 }
 function scheduleRender(session){
  if(session.closed)return;
  if(session.renderTimer)clearTimeout(session.renderTimer);
  session.renderTimer=setTimeout(()=>{session.renderTimer=0;renderPaper(session).then(ok=>{if(!ok&&session.opts)/* keep the last sheet */0})},RENDER_DEBOUNCE);
 }
 function place(session){
  if(session.closed)return;
  if(session.win){
   if(session.win.isDestroyed())return;
   let width=PREVIEW_SIZE.width,height=PREVIEW_SIZE.height;
   try{[width,height]=session.win.getContentSize()}catch{}
   // The bar page covers the window (title area + sidebar); the paper fills the rest under the title area.
   const {paper}=sidebarLayout({x:0,y:TITLE_HEIGHT,width,height:Math.max(0,height-TITLE_HEIGHT)},session.dir);
   try{session.bar.setBounds({x:0,y:0,width,height})}catch{}
   try{session.paper.setBounds(paper)}catch{}
   return;
  }
  const rect=contract.rect(session.owner);
  if(!rect)return;
  const {bar,paper}=sidebarLayout(rect,session.dir);
  try{session.bar.setBounds(bar)}catch{}
  try{session.paper.setBounds(paper)}catch{}
 }
 function setVisible(session,visible){
  if(session.closed||session.visible===visible)return;
  session.visible=visible;
  if(session.win){if(!session.win.isDestroyed()){try{visible?session.win.show():session.win.hide()}catch{}}if(visible)try{session.bar.webContents.focus()}catch{}return}
  try{session.bar.setVisible(visible)}catch{}
  try{session.paper.setVisible(visible)}catch{}
  if(visible){contract.top(session);place(session);try{session.bar.webContents.focus()}catch{}}
 }
 // The tab changed (or the window laid itself out): the preview hides with its tab and comes back with it.
 function onLayout(owner){
  for(const session of sessions){
   if(session.owner!==owner)continue;
   if(session.closed)continue;
   const wanted=owner?.p?.activeId===session.tabId;
   setVisible(session,wanted);
   if(session.visible)place(session);
  }
 }
 function closeSession(session){
  if(!session||session.closed)return;
  session.closed=true;
  if(session.renderTimer){clearTimeout(session.renderTimer);session.renderTimer=0}
  // The page outlives its preview: take back the navigation listeners added in show().
  if(session.onNavigate&&session.source){
   try{session.source.removeListener?.('did-navigate',session.onNavigate)}catch{}
   try{session.source.removeListener?.('destroyed',session.onNavigate)}catch{}
   session.onNavigate=null;
  }
  sessions.delete(session);
  if(session.source&&!session.source.isDestroyed()&&papers.get(session.source)===session)papers.delete(session.source);
  if(!session.win)contract.remove(session);
  const file=session.file;
  for(const view of [session.bar,session.paper]){
   const contents=view?.webContents;
   if(contents&&!contents.isDestroyed()){try{contents.close({waitForBeforeUnload:false})}catch{}}
  }
  const own=session.win;session.win=null;
  if(own&&!own.isDestroyed()){try{own.destroy()}catch{}}
  session.bar=null;session.paper=null;
  // A frame snapshot (an iframe printed by itself) is KINAN's own page: it closes with the preview. A real tab does not.
  if(session.ownsSource&&session.source&&!session.source.isDestroyed()){try{session.source.close({waitForBeforeUnload:false})}catch{}}
  removeFile(file,fs);
 }
 // A range the sidebar sent that does not parse is refused here too: never a silent «all pages».
 function badRange(session,request){
  if(!request||typeof request!=='object'||!Object.hasOwn(request,'pageRanges'))return false;
  const value=request.pageRanges;
  if(value===null||value==='all'||value===undefined||rangesOf(value))return false;
  status(session,'error',text('kxPpRangeInvalid'));
  return true;
 }
 async function printTo(session,request){
  if(session.closed)return {ok:false,reason:'closed'};
  if(badRange(session,request))return {ok:false,reason:'range'};
  remember(session,request||{});
  rememberPerPrinter(session);
  if(!session.source||session.source.isDestroyed()){status(session,'error',text('kxPpPrintFailed'));return {ok:false,reason:'closed'}}
  status(session,'busy',text('kxPpSending'));
  if(session.deviceName===PDF_DEST)return savePdf(session,{});
  if(!session.deviceName){status(session,'error',text('kxPpNoPrinter'));return {ok:false,reason:'no-printer'}}

  if(session.printing)return {ok:false,reason:'busy'};
  const snapshot={source:session.source,opts:{...session.opts},deviceName:session.deviceName,title:session.title,dir:session.dir,editorPdf:session.editorPdf,pdfSource:session.pdfSource};
  const options=printOptions(snapshot,snapshot.opts.landscape),source=snapshot.source;
  const selected=webContentsApi&&process.platform==='win32'?rangesOf(snapshot.opts.pageRanges):null;
  session.printing=true;
  // The timeout covers preview layout, the PDF viewer and the native job. A timed-out preparation never submits later.
  const controller=new AbortController(),signal=controller.signal;
  let job=null,release=null;
  const result=await new Promise(resolve=>{
   let settled=false;
   const done=value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value)};
   const timer=setTimeout(()=>{done({ok:false,reason:'timeout'});controller.abort();release?.()},PRINT_TIMEOUT);
   const stale=()=>signal.aborted||session.closed||source.isDestroyed();
   const submit=(wc,opts)=>new Promise(finish=>{
    release=finish;
    const end=value=>{done(value);finish()};
    if(stale()||wc.isDestroyed())return end({ok:false,reason:'closed'});
    try{wc.print(opts,(ok,reason)=>end({ok:ok===true,reason:reason||''}))}
    catch(error){end({ok:false,reason:error?.message||String(error)})}
   });
   const begin=async()=>{
    if(!selected)return onSource(source,()=>submit(source,options));
    const bytes=await layoutPdf(snapshot,stale);
    if(stale())return done({ok:false,reason:'closed'});
    // Refuse partial/out-of-bounds ranges instead of silently sending all or a truncated selection.
    const {PDFDocument}=require('../vendor/pdf/pdf-lib.min.js');
    const intervals=[...selected].sort((a,b)=>a.from-b.from);
    let end=0,count=0;
    for(const range of intervals){count+=Math.max(0,range.to-Math.max(end,range.from-1));end=Math.max(end,range.to)}
    if(!bytes?.length||(await PDFDocument.load(bytes)).getPageCount()!==count)return done({ok:false,reason:'range'});
    if(stale())return done({ok:false,reason:'closed'});
    job=await openRangePrintSource({webContentsApi,app,fs,path,removeFile,bytes,signal});
    if(!job||stale())return done({ok:false,reason:'range-source'});
    // Layout is baked into the PDF. Only device settings and media size belong in this second call.
    const {pageRanges:_range,header:_head,footer:_foot,scaleFactor:_scale,margins:_margins,...device}=options;
    return submit(job.wc,device);
   };
   begin().catch(()=>done({ok:false,reason:'range-source'})).finally(()=>job?.close());
  });
  session.printing=false;
  // As in Chrome (owner 2026-12-11 item 6): once the printer has taken the job the preview closes by itself; a job that
  // failed, was cancelled or timed out leaves it open with the error on the bar, so it can be tried again.
  if(result.ok){status(session,'ok',text('kxPpSent'));closeSession(session)}
  else status(session,'error',text(result.reason==='range'?'kxPpRangeInvalid':'kxPpPrintFailed'));
  return result;
 }
 // Save as file: Windows asks for the folder and the name, and the paper is written as it is drawn on the screen.
 async function savePdf(session,request){
  if(session.closed)return {ok:false,reason:'closed'};
  if(badRange(session,request))return {ok:false,reason:'range'};
  remember(session,request||{});
  const asked=await Promise.resolve(dialog.showSaveDialog({title:text('kxPpSaveTitle'),
   defaultPath:path.join(app.getPath('downloads'),fileStem(session.title)+'.pdf'),
   filters:[{name:'PDF',extensions:['pdf']}]})).catch(()=>({canceled:true}));
  if(!asked||asked.canceled||!asked.filePath){status(session,'','');return {ok:false,canceled:true}} // the sidebar is not left busy
  const target=/\.pdf$/i.test(asked.filePath)?asked.filePath:asked.filePath+'.pdf';
  let pdf=null;
  try{pdf=await layoutPdf(session)}
  catch(error){console.warn('Print preview could not lay out the page:',safeErrorCode(error?.code))}
  try{
   if(!pdf||!pdf.length)throw new Error('empty layout');
   fs.writeFileSync(target,pdf);
  }catch(error){console.warn('Print preview could not be saved:',pdf&&pdf.length?fileErrorCode(error):'empty layout');status(session,'error',text('kxPpSaveFailed'));return {ok:false,reason:'write'}}
  status(session,'ok',text('kxPpSaved'));
  return {ok:true,path:target};
 }
 // The printer's own settings (its driver's Printing Preferences); when the window closes, colour, duplex and paper
 // are read again for the bar, and the printer's reachability with them.
 async function printerSettings(session,request){
  const name=String(request?.deviceName||session.deviceName||'').trim();
  if(!name){status(session,'error',text('kxPpNoPrinter'));return {ok:false,reason:'no-printer'}}
  const result=await printersWin.openPreferences(name);
  printersWin.forget(name);
  if(!result.ok)console.warn('Print preview could not open the printer settings:',result.reason);
  else{await printersWin.capabilities(name);if(applyCaps(session,await printersWin.capabilities(name)))scheduleRender(session)}
  send(session,'kinan:pp-state',await state(session));
  if(!result.ok)status(session,'error',text('kxPpPrintFailed'));
  return result;
 }
 function listen(event,run){
  const session=event?.sender?[...sessions].find(session=>session.bar?.webContents===event.sender)||null:null;
  if(!session)return;
  Promise.resolve().then(run).catch(error=>console.warn('Print preview channel failed:',error?.message||error));
 }
 function wire(){
  if(wired)return;
  wired=true;
  // The bar fills in at once (labels, options, title, direction, the sheet count when the paper is ready) and the
  // printer row follows when Windows has answered (the default printer and its capabilities ask reg.exe and
  // PowerShell, often 1–3 s): before, the whole bar waited for them (owner 2026-12-06: slow and blank at first).
  ipcMain.on('kinan:pp-ready',event=>listen(event,async()=>{const session=sessionOf(event);if(!session)return;
   send(session,'kinan:pp-state',quickState(session));send(session,'kinan:pp-state',await state(session))}));
  ipcMain.on('kinan:pp-print',(event,payload)=>listen(event,()=>printTo(sessionOf(event),payload)));
  ipcMain.on('kinan:pp-save',(event,payload)=>listen(event,()=>savePdf(sessionOf(event),payload)));
  ipcMain.on('kinan:pp-set',(event,payload)=>listen(event,async()=>{
   const session=sessionOf(event);if(!session)return;
   // The bar already painted this discrete choice. No range typing delay or printer probe.
   if(typeof payload?.color==='boolean'&&Object.keys(payload).length===1){
    remember(session,payload);
    rememberPerPrinter(session);
    await renderPaper(session);
    return;
   }
   const deviceWas=session.deviceName;
   remember(session,payload||{});
   if(session.deviceName!==deviceWas&&prefs&&session.deviceName&&session.deviceName!==PDF_DEST){
    session.appliedDevice=session.deviceName; // applied here, so state() does not apply it a second time
    const saved=prefs.read()?.[session.deviceName];
    if(saved)session.opts=normalizeOptions(saved,session.opts); // the printer's own memory comes with it
   }
   rememberPerPrinter(session);
   if(session.deviceName&&session.deviceName!==PDF_DEST&&session.deviceName!==deviceWas)applyCaps(session,await printersWin.capabilities(session.deviceName));
   scheduleRender(session);
   send(session,'kinan:pp-state',await state(session));
  }));
  ipcMain.on('kinan:pp-advanced',(event,payload)=>listen(event,()=>printerSettings(sessionOf(event),payload)));
  ipcMain.on('kinan:pp-native',event=>listen(event,()=>{const session=sessionOf(event);status(session,'','');nativePrint(session)}));
  ipcMain.on('kinan:pp-close',event=>listen(event,()=>closeSession(sessionOf(event))));
 }
 const sessionOf=event=>event?.sender?[...sessions].find(session=>session.bar?.webContents===event.sender)||null:null;
 async function show(owner,source,options=null){
  if(!source||source.isDestroyed())return false;
  if(!owner?.win||owner.win.isDestroyed())return false;
  const previous=papers.get(source);
  if(previous)closeSession(previous);
  wire();
  const t0=Date.now();
  const title=typeof options?.title==='string'&&options.title.trim()?options.title.trim():text('kxPrint');
  const session={sid:Date.now().toString(36)+'-'+(++sequence),owner,source,title,
   tabId:owner.p?.activeId,dir:direction()==='ltr'?'ltr':'rtl',deviceName:'',closed:false,
   opts:normalizeOptions(options?.saved,OPTION_DEFAULTS),bar:null,paper:null,file:null,version:0,visible:true,
   ownsSource:options?.owns===true,editorPdf:options?.editorPdf===true,pdfSource:options?.pdfSource===true,renderTimer:0,pages:0,look:null};
  const bar=viewFor({preload:path.join(__dirname,'print-preview-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false});
  const paper=viewFor({plugins:true,sandbox:true,contextIsolation:true,nodeIntegration:false});
  session.bar=bar;session.paper=paper;
  try{paper.webContents.setBackgroundColor('#525659')}catch{}
  // The page's paper and the bar's keys: nothing in either opens a window, and Esc closes the preview from both,
  // while Ctrl+P inside the paper never reaches Chromium's viewer bar.
  for(const contents of [bar.webContents,paper.webContents]){
   try{contents.on('before-input-event',(event,input)=>{
    if(input.type!=='keyDown')return;
    if(input.key==='Escape'){event.preventDefault();closeSession(session);return}
    if(input.control&&!input.shift&&!input.alt&&String(input.key).toLowerCase()==='p'&&contents===paper.webContents){event.preventDefault();status(session,'','')}
   })}catch{}
  }
  session.onNavigate=()=>closeSession(session);
  try{source.on?.('did-navigate',session.onNavigate);source.once?.('destroyed',session.onNavigate)}catch{}
  sessions.add(session);
  papers.set(source,session);
  if(BrowserWindow){
   let parentBounds=null,workArea=null;
   try{parentBounds=owner.win.getBounds()}catch{}
   try{workArea=parentBounds&&screen?.getDisplayMatching?.(parentBounds)?.workArea||null}catch{}
   const box=previewWindowBounds(parentBounds,workArea);
   const win=new BrowserWindow({...box,parent:owner.win,modal:false,show:false,frame:false,resizable:true,maximizable:true,minimizable:false,
    fullscreenable:false,minWidth:PREVIEW_MIN.width,minHeight:PREVIEW_MIN.height,title:title,
    // The bar's own background (print-preview.html --bg, light or dark with the system like the bar), never a grey or
    // white frame before the bar has painted.
    backgroundColor:nativeTheme?.shouldUseDarkColors?'#35363a':'#ffffff',
    ...(icon?{icon}:{}),webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
   session.win=win;
   try{win.removeMenu?.()}catch{}
   // The paper first, under the bar: the bar's loading sheet covers it until a page is painted (renderPaper raises it).
   try{win.contentView.addChildView(paper);win.contentView.addChildView(bar)}catch(error){console.warn('Print preview window could not hold its views:',error?.message||error)}
   try{win.on('resize',()=>place(session));win.on('closed',()=>{if(session.win===win)session.win=null;closeSession(session)})}catch{}
  }else{
   try{contract.top(session)}catch(error){console.warn('Print preview could not raise its views:',error?.message||error)}
  }
  place(session);
  // KINAN's theme as it is now (accent, surfaces, light or dark), so the sidebar's Print button, fields and links take the
  // theme colour instead of a fixed blue (owner 2026-12-23). Never waits more than a moment for the shell.
  if(typeof themeLook==='function')session.look=await Promise.race([Promise.resolve().then(()=>themeLook(owner)).catch(()=>null),new Promise(r=>setTimeout(r,250,null))]);
  if(session.closed)return false;
  if(source.isDestroyed()||owner.win.isDestroyed()){closeSession(session);return false}
  // The paper is laid out while the bar loads (it used to start only once the bar was up and shown).
  const laying=renderPaper(session);
  // The bar is the fast half (a plain local page); it shows at once so the preview opens in well under 500ms. Its
  // layout (own window or overlay) and reading direction come with the address, so its first frame is already right.
  const barURL=pathToFileURL(path.join(__dirname,'print-preview.html'));
  barURL.search='?layout='+(session.win?'window':'overlay')+'&dir='+session.dir;
  try{await bar.webContents.loadURL(barURL.href)}
  catch(error){console.warn('Print preview bar failed:',safeErrorCode(error?.code));closeSession(session);return false}
  if(session.closed)return false;
  if(session.win&&!session.win.isDestroyed()){try{session.win.show();session.win.focus?.()}catch{}}
  try{bar.webContents.focus()}catch{}
  // No paper, no preview: a page Chrome cannot lay out closes it again instead of hiding the page behind a bar.
  const laid=await laying;
  // Closed while the paper was still coming (Esc, the window's ×, the page navigating): the preview did open, so it
  // answers true and the caller does not fall back to Chromium's / Windows' own print (the PDF viewer's button would
  // otherwise open the native dialog after the person had closed KINAN's preview).
  if(session.closed)return true;
  if(laid===false){closeSession(session);return false} // null: a newer layout (the printer's memory) took over
  if(session.owner?.p?.activeId!==session.tabId)setVisible(session,false);
  session.openMs=Date.now()-t0;
  return true;
 }
 function closeIfOpen(owner){
  let closed=false;
  for(const session of [...sessions]){
   if(session.owner!==owner||session.closed)continue;
   if(session.visible&&contract.canTakeEsc(owner)){closeSession(session);closed=true}
  }
  return closed;
 }
 function close(){for(const session of [...sessions])closeSession(session)}
 return {show,close,onLayout,closeIfOpen,printOptions,pdfOptions,nativePrint};
}
module.exports={createPrintPreview,printOptions,pdfOptions,parseRanges,PAPER_SIZES,removeFile,previewWindowBounds,PREVIEW_SIZE,PREVIEW_MIN,TITLE_HEIGHT,SIDEBAR_WIDTH,SIDEBAR_MIN,sidebarLayout,countPdfPages,BAR_HEIGHT,OPTION_DEFAULTS,normalizeOptions,clampCopies,fileStem,PDF_DEST};
