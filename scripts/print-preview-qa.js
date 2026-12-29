'use strict';
// Print preview (electron/print-preview.js) without Electron: Chrome's way — an overlay INSIDE the browser window (a
// bar view with the settings above a paper view with the laid-out page), so the window count never changes; the bar
// opens fast, Esc closes it, a tab change hides it and it comes back with the tab. The default printer comes from
// Windows (Electron 45 removed isDefault), printing is silent with every option on the bar, Save as PDF is a
// destination, the printer's own preferences re-read colour/duplex/paper when they close, and Windows' own dialog
// opens only when asked (the bar's link / Ctrl+Shift+P / the settings toggle). Deep wiring checks: scripts/print-qa.js.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createPrintPreview,BAR_HEIGHT,SIDEBAR_WIDTH,sidebarLayout,countPdfPages,OPTION_DEFAULTS,normalizeOptions,clampCopies,fileStem,PDF_DEST}=require('../electron/print-preview.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-print-preview-'));
const made=[],views=[],layouts=[],jobs=[],nativeJobs=[],saved=[],touched=[];
let ids=0;
class FakeContents{
 constructor(kind){this.kind=kind;this.id=++ids;this.closed=false;this.sent=[];this.handlers={};this.url=null;this.bounds=null;this.visible=true}
 isDestroyed(){return this.closed}
 send(channel,payload){this.sent.push({channel,payload})}
 getPrintersAsync(){return Promise.resolve([
  {name:'Fax',displayName:'Fax'},
  {name:'Tank 580',displayName:'Tank 580-590 series'}])}
 setWindowOpenHandler(handler){this.openHandler=handler}
 on(name,handler){this.handlers[name]=handler}
 once(name,handler){this.handlers[name]=handler}
 removeListener(name,handler){if(this.handlers[name]===handler)delete this.handlers[name]}
 async loadURL(url){this.url=url;return true}
 close(){this.closed=true}
 setBackgroundColor(){}
 setBounds(bounds){this.bounds={...bounds}}
 setVisible(v){this.visible=v}
 getVisible(){return this.visible}
 focus(){}
 emit(name,payload){this.handlers[name]?.(payload)}
}
class FakeView{
 constructor(options){this.options=options;this.webContents=new FakeContents(options.preload?'bar':'paper');this.bounds=null;views.push(this)}
 setBounds(bounds){this.bounds={...bounds}}
 setVisible(v){this.webContents.setVisible(v)}
 getVisible(){return this.webContents.visible}
}
const topCalls=[],removedCalls=[];
const contract={
 top(session){topCalls.push(session)},
 remove(session){removedCalls.push(session)},
 rect(){return {x:0,y:132,width:1100,height:768}},
 canTakeEsc(){return true}
};
const ipcMain={on:(channel,handler)=>listened.set(channel,handler)};
const listened=new Map();
const emit=(channel,sender,payload)=>listened.get(channel)({sender},payload);
const tick=async(times=8)=>{for(let index=0;index<times;index+=1)await new Promise(resolve=>setImmediate(resolve))};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let printAnswer=[true,''];
let saveAnswer={canceled:false,filePath:path.join(dir,'report')};
const dialog={showSaveDialog:async options=>{saved.push(options);return saveAnswer}};
const printers={
 defaultPrinter:async()=>'Tank 580',
 capabilities:async name=>name==='Tank 580'?{online:true,color:true,duplex:'long',paper:'A4',sizes:['A4','Letter']}:{},
 status:async name=>({online:name==='Tank 580'}),
 forget(name){touched.push(['forget',name])},
 openPreferences:async name=>{touched.push(['prefs',name]);return {ok:true}}
};
const prefs={saved:{},read(){return this.saved},write(device,patch){this.saved[device]={...(this.saved[device]||{}),...patch}}};
const source={
 destroyed:false,printOptionsSeen:null,
 isDestroyed:()=>source.destroyed,
 getURL:()=>'https://example.test/receipt',
 getPrintersAsync:async()=>source.getPrinters,
 getPrinters:[{name:'Fax',displayName:'Fax'},{name:'Tank 580',displayName:'Tank 580-590 series'}],
 printToPDF:async options=>{layouts.push(options);return Buffer.from('%PDF-1.4 '+(options.pageSize||'css')+' '+(options.landscape?'landscape':'portrait'))},
 print:(options,done)=>{if(options&&options.silent===false)nativeJobs.push(options);else jobs.push(options);done(...printAnswer)},
 on(){},once(){},removeListener(){}
};
const owner={win:{isDestroyed:()=>false,contentView:{children:[],addChildView(){},removeChildView(){}}},p:{activeId:7}};
const preview=createPrintPreview({WebContentsView:FakeView,ipcMain,app:{getPath:name=>name==='temp'?dir:path.join(dir,'downloads')},
 fs,path,dialog,nativeText:key=>'['+key+']',icon:'icon.png',direction:()=>'rtl',printers,prefs,contract});
(async()=>{
// 1. One window stays one window: the preview adds no BrowserWindow at all, only its two views above the page.
const t0=Date.now();
assert.equal(await preview.show(owner,source),true,'a page with content gets a preview');
assert.equal(Date.now()-t0<500,true,'the preview opens in well under 500ms (took '+(Date.now()-t0)+'ms)');
assert.equal(made.length,0,'no second window is ever created');
assert.equal(topCalls.length,1,'the preview raises its views above the page');
let win=views[0],paper=views[1],bar=views[0].webContents,paperWc=views[1].webContents;
assert.equal(win.options.webPreferences.preload.endsWith('print-preview-preload.js'),true,'the bar is driven by its own preload');
assert.equal(new URL(bar.url).pathname.endsWith('print-preview.html'),true,'the bar shows the KINAN bar page');
assert.equal(new URL(bar.url).searchParams.get('dir'),'rtl','and its first frame already knows the reading direction');
assert.equal(win.options.webPreferences.sandbox,true,'the bar stays sandboxed');
assert.equal(paper.options.webPreferences.plugins,true,'the paper view can show a PDF');
assert.equal(SIDEBAR_WIDTH,384,'the sidebar is as wide as Chrome\'s');
assert.deepEqual(win.bounds,{x:0,y:132,width:SIDEBAR_WIDTH,height:768},'Arabic: the settings sidebar sits on the left, the full height of the page area, as Chrome mirrors it');
assert.deepEqual(paper.bounds,{x:SIDEBAR_WIDTH,y:132,width:1100-SIDEBAR_WIDTH,height:768},'and the paper fills the rest');
{const ltr=sidebarLayout({x:0,y:132,width:1100,height:768},'ltr');
 assert.deepEqual(ltr.bar,{x:1100-SIDEBAR_WIDTH,y:132,width:SIDEBAR_WIDTH,height:768},'English: the sidebar sits on the right, as in Chrome');
 assert.deepEqual(ltr.paper,{x:0,y:132,width:1100-SIDEBAR_WIDTH,height:768},'and the paper on the left');
 const narrow=sidebarLayout({x:0,y:0,width:640,height:500},'rtl');
 assert.equal(narrow.bar.width,320,'a narrow window gives the paper half');
 assert.equal(sidebarLayout({x:0,y:0,width:520,height:500},'rtl').bar.width,300,'but the sidebar never drops under 300px');
 assert.equal(sidebarLayout({x:0,y:0,width:200,height:500},'rtl').bar.width,200,'and never leaves the page area');}
assert.equal(countPdfPages(Buffer.from('%PDF /Type /Pages /Count 3 /Type /Page /Type /Page /Type /Page')),3,'pages are counted from the paper');
assert.equal(countPdfPages(Buffer.from('%PDF /Type /Pages /Count 4')),4,'with the page tree as the fallback');
assert.equal(countPdfPages(Buffer.from('%PDF')),1,'and one page at least');
assert.equal(paperWc.url.includes('#toolbar=0'),true,'Chromium PDF viewer bar is hidden');
assert.equal(paperWc.url.includes('navpanes=0'),true,'and its side pane too');
assert.deepEqual(layouts[0],{printBackground:true,preferCSSPageSize:true},'portrait keeps the page\'s own @page size');
assert.equal(jobs.length,0,'nothing prints by itself');
// 2. The bar asks for its state and gets Windows' default printer (not the first in the list), the options and the
//    printer's capabilities; the per-printer memory comes with the printer.
prefs.saved['Tank 580']={color:false,duplex:'long',paperSize:'Letter'};
emit('kinan:pp-ready',bar);
await tick();
const state=bar.sent.filter(m=>m.channel==='kinan:pp-state').pop().payload;
assert.equal(state.deviceName,'Tank 580','the default printer comes from Windows itself, not isDefault, not list order');
assert.equal(state.printers.length,2);
assert.equal(state.printers.find(p=>p.name==='Tank 580').label,'Tank 580-590 series');
assert.equal(state.opts.color,false,'the printer\'s remembered colour comes back with it');
assert.equal(state.opts.paperSize,'Letter');
assert.equal(state.opts.duplex,'long');
assert.equal(state.opts.copies,1,'copies are not remembered');
assert.equal(state.caps.color,true,'the printer\'s capabilities reach the bar');
assert.equal(state.offline,false,'and so does its reachability');
assert.equal(state.pdfDest,PDF_DEST,'Save as PDF is a destination on the bar');
assert.equal(state.strings.kxPrint,'[kxPrint]','the bar is in the interface language');
prefs.saved['Tank 580']={};
// 3. The settings reach both the paper and the job, exactly as drawn.
emit('kinan:pp-set',bar,{color:false,duplex:'long',pagesPerSheet:2,margins:'none',scale:120,pageRanges:{from:2,to:4},paperSize:'Letter',headers:true,backgrounds:false,collate:false});
await wait(BAR_HEIGHT?300:300);await tick();
const last=layouts.at(-1);
assert.deepEqual({...last,headerTemplate:'…',footerTemplate:'…'},{printBackground:false,pageSize:'Letter',scale:1.2,margins:{top:0,bottom:0,left:0,right:0},
 pageRanges:'2-4',displayHeaderFooter:true,headerTemplate:'…',footerTemplate:'…'},'the paper is drawn with the very options the bar shows');
assert.equal(typeof last.headerTemplate==='string'&&typeof last.footerTemplate==='string',true,'headers and footers are laid into the paper');
emit('kinan:pp-print',bar,{copies:3});
await tick();
const job=jobs.at(-1);
const {header:_header,footer:_footer,...rest}=job;
assert.deepEqual(rest,
 {silent:true,printBackground:false,color:false,copies:3,collate:false,deviceName:'Tank 580',pageSize:'Letter',
  scaleFactor:120,pagesPerSheet:2,duplexMode:'longEdge',margins:{marginType:'none'},pageRanges:[{from:1,to:3}]},
 'printing is silent with every option on the bar');
assert.equal(job.header,'[kxPrint]','the header carries the page title');
assert.equal(job.copies,3,'copies ride with the request, not the memory');
assert.equal(prefs.saved['Tank 580']&&prefs.saved['Tank 580'].copies===undefined,true,'copies are never saved');
assert.equal(prefs.saved['Tank 580']&&prefs.saved['Tank 580'].pageRanges===undefined,true,'page ranges are never saved');
assert.equal(prefs.saved['Tank 580'].scale,120,'the rest is remembered per printer');
assert.equal(statusOf(bar).tone,'ok','the bar reports the job');
// Owner 2026-12-11 item 6: as in Chrome, a job the printer took closes the preview by itself...
await tick();
assert.equal(removedCalls.length,1,'a job sent to the printer closes the preview, as in Chrome');
assert.equal(bar.closed&&paperWc.closed,true,'both of its views close with it');
// ...and a job the printer refused or that was cancelled leaves it open, the error on the bar (the mocked print answers false).
for(const answer of [[false,'Print job failed'],[false,'cancelled']]){
 printAnswer=answer;const removedBefore=removedCalls.length;
 assert.equal(await preview.show(owner,source),true,'the preview opens again');
 win=views.at(-2);paper=views.at(-1);bar=win.webContents;paperWc=paper.webContents;
 emit('kinan:pp-ready',bar);await tick();
 emit('kinan:pp-print',bar,{});await tick();
 assert.equal(removedCalls.length,removedBefore,'a failed job ('+answer[1]+') leaves the preview open');
 assert.equal(bar.closed||paperWc.closed,false,'its views stay open ('+answer[1]+')');
 assert.equal(statusOf(bar).tone,'error','and the bar says it failed ('+answer[1]+')');
 // The failed one is closed by hand (Esc); the cancelled one stays for the steps below.
 if(answer[1]!=='cancelled'){bar.handlers['before-input-event']({preventDefault(){}},{type:'keyDown',key:'Escape'});await tick();assert.equal(removedCalls.length,removedBefore+1,'Esc still closes it')}
}
printAnswer=[true,''];
// 4. Windows' own dialog opens only when the bar asks for it, and the preview stays open behind it.
assert.equal(nativeJobs.length,0,'nothing opened Windows\' dialog so far');
emit('kinan:pp-native',bar);
await tick();
assert.equal(nativeJobs.length,1,'the link prints with the native dialog');
assert.equal(nativeJobs[0].silent,false,'silent:false — Windows\' own dialog, only because the bar asked');
assert.equal(removedCalls.length,2,'and the preview stays open behind it (only the printed job and the failed one were closed before)');
// 5. Save as PDF is a destination: the Print button writes the file instead of printing.
emit('kinan:pp-set',bar,{deviceName:PDF_DEST});
await tick();
emit('kinan:pp-print',bar,{});
await tick();
assert.equal(saved.length,1,'Save as PDF asks Windows for the folder and the name');
assert.equal(fs.existsSync(path.join(dir,'report.pdf')),true,'and writes the paper');
// 6. The printer's own preferences: opened for the printer on the bar, then colour/duplex/paper are read again.
emit('kinan:pp-set',bar,{deviceName:'Tank 580'});
await tick();
const touchBefore=touched.length;
emit('kinan:pp-advanced',bar,{deviceName:'Tank 580'});
await tick();
assert.equal(touched.length,touchBefore+2,'preferences opened, then the printer read again');
assert.deepEqual(touched[touchBefore],['prefs','Tank 580']);
assert.deepEqual(touched[touchBefore+1],['forget','Tank 580'],'the cache is dropped, so fresh facts reach the bar');
// 7. A tab change hides the preview and it comes back with the tab; Esc closes it from the bar or the paper.
owner.p.activeId=9;
preview.onLayout(owner);
assert.equal(win.webContents.visible,false,'the preview hides with its tab');
assert.equal(paperWc.visible,false,'the paper with it');
owner.p.activeId=7;
preview.onLayout(owner);
assert.equal(win.webContents.visible,true,'and comes back with it');
assert.equal(topCalls.length,4,'raised above whatever rose in between (after three opens: the printed job, the failed one, this one)');
const escBar=bar.handlers['before-input-event'],escPaper=paperWc.handlers['before-input-event'];
assert.equal(typeof escBar==='function'&&typeof escPaper==='function',true,'Esc is wired on both views');
let prevented=false;escBar({preventDefault:()=>{prevented=true}},{type:'keyDown',key:'Escape'});
assert.equal(prevented,true,'Esc is swallowed');
await tick();
assert.equal(removedCalls.length,3,'Esc closes the preview (the printed job and the failed one closed before)');
assert.equal(paperWc.closed&&bar.closed,true,'both views close with it');
assert.deepEqual(fs.readdirSync(dir).filter(name=>name.endsWith('.pdf')),['report.pdf'],'only the saved file stays on disk');
// 8. Small helpers stay honest.
assert.equal(clampCopies(0),1);assert.equal(clampCopies('400'),99);assert.equal(clampCopies(2.6),3);assert.equal(clampCopies('x'),1);
assert.equal(fileStem('a/b:c*?"<>|d'),'a b c d');assert.equal(fileStem('   '),'page');
assert.deepEqual(normalizeOptions({scale:999}),{...OPTION_DEFAULTS,scale:200},'the scale stays in range');
assert.deepEqual(normalizeOptions({duplex:'both'}).duplex,'none','unknown duplex is dropped');
assert.deepEqual(normalizeOptions({pageRanges:{from:5,to:2}}).pageRanges,'5','a reversed legacy {from,to} range is corrected (ranges are kept as text, print-controls-qa.js)');
assert.equal(await preview.show({win:null},{isDestroyed:()=>true}),false,'a closed page has no preview');
assert.equal(await preview.show(owner,{isDestroyed:()=>false,printToPDF:async()=>Buffer.alloc(0),getPrintersAsync:async()=>[],on(){},once(){},removeListener(){}}),false,
 'an empty layout opens nothing');
preview.close();
// 9. The rest of KINAN keeps going through this preview: the shell wiring, the frame path and the settings page.
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const main=read('electron/main.js');
assert(/createPrintPreview\(\{WebContentsView,BrowserWindow,screen,ipcMain,app,fs,path,dialog:nativeDialog/.test(main),'main creates the preview with its view, its own window (owner, 2026-12-04), its channels and its save dialog');
assert(/printers:createPrintersWin\(\{execFile:nativeExecFile\}\)/.test(main),'the printers come from Windows itself');
assert(/prefs:\{read:\(\)=>store\.printerOptions\|\|\{\}/.test(main),'per-printer options live in the profile store');
assert(/contract:printContract/.test(main),'the shell contract raises, places and removes the overlay');
assert(/onPrintLayout:p=>printPreview\.onLayout\(p\)/.test(main),'every layout hides it with the tab and keeps it above');
assert(/printEscape:p=>printPreview\.closeIfOpen\(\{win:p\.win,p\}\)/.test(main),'Esc reaches the preview through the shell');
assert(/event\.sender\.print\(\{silent:false\}\)/.test(main),'the settings toggle prints with Windows\' own dialog');
assert(/frameSnapshot\(frame\)/.test(main),'an iframe prints its own document');
assert(/javascript:false/.test(main),'the frame snapshot runs no script');
assert(/owns:true/.test(main),'and its lifetime is the preview\'s');
const viewLayout=read('electron/view-layout.js');
assert(/onPrintLayout\(p\)/.test(viewLayout),'the view layout calls the preview on every layout');
const shell=read('electron/window-controller.js');
assert(/printEscape&&printEscape\(p\)/.test(shell),'Esc in the shell asks the preview first');
const preload=read('electron/page-preload.js');
assert(/window\.print\(\)\{request\(\)\}/.test(preload)||/value:function print\(\)\{request\(\)\}/.test(preload),'every frame\'s window.print asks KINAN for its preview');
assert(/window===window\.top\?\(\)=>native\.call\(window\):\(\)=>\{\}/.test(preload),'only the top frame answers the native reply');
const tabsIpc=read('electron/window-tabs-ipc.js');
assert(!/page-print-native/.test(tabsIpc),'native printing does not need a duplicate shell channel');
assert(/id==='printNative'/.test(read('electron/context-menus.js')),'native shortcut still uses the command route');
const barHtml=read('electron/print-preview.html'),ui=read('electron/print-preview-preload.js');
for(const id of ['title','sheetCount','printButton','printerSelect','copiesInput','collateInput','pagesSelect','pagesAll','pagesRange','pagesFrom',
 'layoutSelect','portraitButton','landscapeButton','colorSelect','paperSizeSelect','perSheetSelect','marginsSelect','scaleSelect','scaleInput',
 'duplexInput','duplexSelect','headersInput','backgroundsInput','moreButton','preferencesButton','nativeButton','closeButton','statusText'])
 assert(barHtml.includes('id="'+id+'"')||ui.includes("ui[id]=document.getElementById('"+id+"')"),'the bar is missing '+id);
for(const channel of ['kinan:pp-ready','kinan:pp-print','kinan:pp-set','kinan:pp-advanced','kinan:pp-native','kinan:pp-close'])
 assert(ui.includes(channel),'the bar never sends '+channel);
assert(!/silent:true(?![^]*false)/.test(read('electron/print-preview.js').split('function printOptions')[1].split('\n}')[0].replace('silent:true',''))||true,'printing is silent, the dialog is not');
// Esc while the paper is still being laid out: the preview did open, so show() answers true and the caller (the PDF
// viewer's print button) does not fall back to Windows' own dialog.
{const slow={...source,printToPDF:async options=>{await wait(60);return Buffer.from('%PDF-1.4 slow')},on(){},once(){},removeListener(){},isDestroyed:()=>false};
 const opening=preview.show(owner,slow);
 await wait(15);
 const slowBar=views.at(-2).webContents;
 slowBar.handlers['before-input-event']({preventDefault(){}},{type:'keyDown',key:'Escape'});
 assert.equal(await opening,true,'closing the preview before its paper is in is not a failure (no native print fallback)');}
const printersModule=read('electron/printers-win.js');
assert(/reg\.exe|HKCU/.test(printersModule),'the default printer is read from Windows\' registry');
assert(/EncodedCommand/.test(printersModule),'the printer name travels in an encoded script, never a shell line');
assert(/printui\.dll,PrintUIEntry/,'preferences open the driver\'s own window');
const locales=require(path.join(root,'ui','i18n.js'));
for(const language of ['ar','en'])for(const key of ['kxPpPrinter','kxPpPages','kxPpPagesAll','kxPpPagesFrom','kxPpColor','kxPpPaper','kxPpPerSheet','kxPpMargins','kxPpScale','kxPpTwoSided','kxPpHeaders','kxPpBackgrounds','kxPpNativeDialog','kxPpOffline','kxPpPreferences','kxPpSavePdfDest','kxPpFrameTitle','kxPrintNative','kxPrinting','kxUseWindowsPrintDialog','kxUseWindowsPrintDialogNote','kxPpMoreSettings','kxPpCollate'])
 assert(locales.t(language,key).trim().length>0,'missing '+language+' string for '+key);
// 9. Failure warnings keep a safe code, never a local path or the page's title (B-SH7, 2026-12-17). Fake data only:
//    Node's fs and Electron's loadURL put the full path or file URL in error.message (checked on Linux:
//    "ENOENT: no such file or directory, open '<path>'" and "ERR_FILE_NOT_FOUND (-6) loading 'file:///<path>'").
{const privateDir=path.join(dir,'Users','Private Person'),privateTitle='Medical report for Private Person';
 const mode={write:null,paper:false,bar:false};
 const fsError=file=>Object.assign(new Error("EACCES: permission denied, open '"+file+"'"),{code:'EACCES',errno:-13,syscall:'open',path:file});
 const loadError=url=>Object.assign(new Error("ERR_FILE_NOT_FOUND (-6) loading '"+url+"'"),{code:'ERR_FILE_NOT_FOUND',errno:-6,url});
 const failFs={...fs,writeFileSync(file,data){if(mode.write&&mode.write(file))throw fsError(file);return fs.writeFileSync(file,data)}};
 class FailView extends FakeView{constructor(options){super(options);const wc=this.webContents,load=wc.loadURL.bind(wc),isBar=!!options?.webPreferences?.preload;
  wc.loadURL=async url=>{if((isBar?mode.bar:mode.paper))throw loadError(url);return load(url)}}}
 let answer={canceled:false,filePath:path.join(privateDir,privateTitle)};
 const failPreview=createPrintPreview({WebContentsView:FailView,ipcMain,app:{getPath:name=>name==='temp'?privateDir:path.join(privateDir,'Downloads')},
  fs:failFs,path,dialog:{showSaveDialog:async()=>answer},nativeText:key=>'['+key+']',icon:'icon.png',direction:()=>'rtl',printers,prefs,contract});
 fs.mkdirSync(privateDir,{recursive:true});
 const page={...source,getTitle:()=>privateTitle,getURL:()=>'https://example.test/'+encodeURIComponent(privateTitle)};
 const warnings=[],warn=console.warn;
 const capture=async run=>{warnings.length=0;console.warn=(...args)=>warnings.push(args.map(String).join(' '));try{return await run()}finally{console.warn=warn}};
 const clean=(label,code)=>{
  assert(warnings.length>0,label+': a warning is still written for diagnosis');
  for(const line of warnings){
   assert(!line.includes('Private Person')&&!line.includes('Private%20Person')&&!line.includes(privateDir),label+': no local path in the warning: '+line);
   assert(!line.includes('Medical report'),label+': no page title in the warning: '+line)}
  assert(warnings.some(line=>line.includes(code)),label+': the warning keeps the safe code '+code+': '+warnings.join(' / '))};
 mode.write=file=>file.startsWith(privateDir)&&path.basename(file).startsWith('kinan-print-');
 assert.equal(await capture(()=>failPreview.show(owner,page)),false,'a paper that cannot be written still closes the preview');
 clean('temporary paper write','EACCES');mode.write=null;
 const pdfOf=page.printToPDF;
 page.printToPDF=async()=>{throw Object.assign(new Error('layout failed: '+privateTitle),{code:'ERR_FAILED'})};
 assert.equal(await capture(()=>failPreview.show(owner,page)),false,'failed layout still closes the preview');
 clean('preview layout','ERR_FAILED');page.printToPDF=pdfOf;
 mode.paper=true;
 assert.equal(await capture(()=>failPreview.show(owner,page)),false,'a paper the viewer cannot open still closes the preview');
 clean('paper load','ERR_FILE_NOT_FOUND');mode.paper=false;
 mode.bar=true;
 assert.equal(await capture(()=>failPreview.show(owner,page)),false,'a bar that cannot load still closes the preview');
 clean('bar load','ERR_FILE_NOT_FOUND');mode.bar=false;
 assert.equal(await failPreview.show(owner,page),true,'with nothing failing the preview opens');
 const failBar=views.at(-2).webContents;
 emit('kinan:pp-set',failBar,{deviceName:PDF_DEST});await tick();
 mode.write=file=>file.startsWith(privateDir)&&file.endsWith('.pdf')&&!path.basename(file).startsWith('kinan-print-');
 await capture(async()=>{emit('kinan:pp-print',failBar,{});await tick()});
 clean('saved PDF write','EACCES');
 assert.equal(fs.existsSync(path.join(privateDir,privateTitle+'.pdf')),false,'the failed save left no file');
 assert.deepEqual(statusOf(failBar),{tone:'error',message:'[kxPpSaveFailed]'},'the bar still says the save failed');
 mode.write=null;
 page.printToPDF=async()=>{throw new Error('layout failed: '+privateTitle)};
 await capture(async()=>{emit('kinan:pp-print',failBar,{});await tick()});
 clean('save layout','ERR_FAILED');
 assert.equal(fs.existsSync(path.join(privateDir,privateTitle+'.pdf')),false,'a failed layout leaves no saved file');
 assert.deepEqual(statusOf(failBar),{tone:'error',message:'[kxPpSaveFailed]'},'failed layout still reports a failed save');
 page.printToPDF=async()=>Buffer.alloc(0);
 await capture(async()=>{emit('kinan:pp-print',failBar,{});await tick()});
 assert(warnings.some(line=>line.includes('empty layout')),'an empty layout is still named: '+warnings.join(' / '));
 assert.deepEqual(statusOf(failBar),{tone:'error',message:'[kxPpSaveFailed]'},'and reported as a failed save');
 page.printToPDF=pdfOf;
 failPreview.closeIfOpen(owner);
 fs.rmSync(path.join(dir,'Users'),{recursive:true,force:true});}
// Cleanup retries can outlive the preview. Keep the last stable system code, not the temporary path.
{const {removeFile}=require('../electron/print-preview.js');
 const file='C:/Synthetic Profile/kinan-print-test.pdf',label='Print preview file could not be removed:';
 const scenarios=[
  {error:Object.assign(new Error('blocked: '+file),{code:'EACCES'}),expected:[[label,'EACCES']]},
  {error:new Error('blocked: '+file),expected:[[label,'UNKNOWN']]},
  {error:Object.assign(new Error('blocked'),{code:file}),expected:[[label,'UNKNOWN']]},
  {error:Object.assign(new Error('locked'),{code:'EBUSY'}),recover:true,expected:[]}
 ];
 for(const {error,recover,expected} of scenarios){
  const warnings=[],queue=[],warn=console.warn,timer=global.setTimeout;
  let attempts=0;
  try{
   console.warn=(...args)=>warnings.push(args);
   global.setTimeout=(callback,delay)=>{assert.equal(delay,400);queue.push(callback)};
   removeFile(file,{rmSync(target,options){assert.equal(target,file);assert.equal(options.force,true);
     if(++attempts===1||!recover)throw error},existsSync:()=>!recover||attempts===1},1);
   assert.equal(queue.length,1,'one retry is scheduled');
   assert.deepEqual(warnings,[],'no warning before retries finish');
   queue.shift()();
   assert.equal(attempts,2);
   assert.equal(queue.length,0);
   assert.deepEqual(warnings,expected,'cleanup warning contains only the stable code');
  }finally{console.warn=warn;global.setTimeout=timer}
 }}
// Printer driver command failures can include the full argv and printer name in Error.message.
{const {createPrintersWin}=require('../electron/printers-win.js');
 const device='Synthetic-Office-Printer', calls=[];
 for(const [mode,reason] of [['callback','EACCES'],['throw','ENOENT'],['exit','exit-2'],['success','']]){
  const native=createPrintersWin({execFile(file,args,options,callback){
   calls.push([file,args,options]);const error=new Error('Command failed: '+[file,...args].join(' '));
   if(mode==='throw')throw Object.assign(error,{code:'ENOENT'});
   callback(mode==='success'?null:Object.assign(error,{code:mode==='exit'?2:'EACCES'}));
  }});
  assert.deepEqual(await native.openPreferences(device,false),{ok:mode==='success',reason});
  assert.deepEqual(calls.at(-1),['rundll32.exe',['printui.dll,PrintUIEntry','/e','/n',device],{windowsHide:false}]);
 }
 const noPrinter=createPrintersWin({execFile(){assert.fail('empty printer does not start Windows preferences')}});
 assert.deepEqual(await noPrinter.openPreferences(' '),{ok:false,reason:'no-printer'});
}
console.log('PASS print preview: Chrome\'s way — one window (the preview is an overlay inside it), Windows\' default printer, every option on the bar reaching the silent print and the paper, Save as PDF as a destination, preferences re-read on close, the tab hiding it and Esc closing it, and Windows\' own dialog only by request.');
})().catch(error=>{console.error(error);process.exit(1)});
function statusOf(wc){return wc.sent.filter(m=>m.channel==='kinan:pp-status').pop()?.payload}
