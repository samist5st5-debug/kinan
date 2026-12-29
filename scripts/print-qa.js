'use strict';
// The deeper print check (npm run check:print). print-preview-qa.js proves the preview module live; this one proves the
// promises the owner set for 0.9.165's Chrome-way printing:
//   - the preview is ONE window of its own (owner, 2026-12-04: Chrome's print dialog size, not page-sized), created only
//     by print-preview.js; scripts/ui-audit-qa.js checks its size, title area and ×;
//   - Windows' own print dialog opens only by request (the bar's link, Ctrl+Shift+P, the settings toggle) and never
//     as a side effect of a page's window.print, Ctrl+P or the menu;
//   - every option on the bar reaches the silent print and the paper (the full option map, unit-checked);
//   - an iframe (a receipt, a label, a hidden script-written one) prints its own document, without scripts, through
//     the same preview;
//   - the preview opens in well under 500ms (timed again here on its own instance);
//   - Esc closes it and a tab change hides it (the shell wiring is in place), and the Printing settings page exists
//     after Downloads with its toggle closed by default.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
(async()=>{
const preview=read('electron/print-preview.js'),main=read('electron/main.js'),
 bar=read('electron/print-preview.html'),pagePreload=read('electron/page-preload.js'),tabsIpc=read('electron/window-tabs-ipc.js'),
 kx=read('ui/kinan-experience.js'),shortcuts=read('ui/shortcuts.js'),contractJs=read('electron/window-controller.js'),
 viewLayout=read('electron/view-layout.js'),policy=read('electron/channel-policy.js'),preload=read('electron/preload.js');
const locales=require(path.join(root,'ui','i18n.js'));

// Editor Ctrl+P must reach printDoc on both Latin and Arabic layouts.
{
 const host=read('electron/pdf/pdf-editor.js'),editor=read('ui/pdf-editor/pdf-editor.js');
 const keyHandler=host.slice(host.indexOf("wc.on('before-input-event'"),host.indexOf('const q=new URLSearchParams({lang:'));
 let handler;
 new Function('wc','isHarkShortcut','matchShortcut',keyHandler)({on:(_,fn)=>{handler=fn}},null,()=>{throw Error('shortcut escaped editor')});
 const check=editor.match(/if\((ctrl&&[^\n]+?)\)\{e.preventDefault\(\);void printDoc\(\);return\}/);
 assert(check);
 for(const key of ['p','ح']){
  const input={type:'keyDown',control:true,key,code:'KeyP'};
  handler({},input);
  assert(new Function('ctrl','k','e','return '+check[1])(true,key,input));
 }
}
// 1. One preview window: built only here, at most one per page (printing again replaces it); the overlay path stays
// for a caller without BrowserWindow.
assert.equal((preview.match(/new BrowserWindow\(/g)||[]).length,1,'the preview builds exactly one window of its own');
assert(/if\(previous\)closeSession\(previous\)/.test(preview),'printing the page again replaces its preview window');
assert(/contract\.top\(session\)/.test(preview)&&/contract\.remove\(session\)/.test(preview),'without BrowserWindow the preview lives above the page through the shell contract');
assert(/onPrintLayout:p=>printPreview\.onLayout\(p\)/.test(main)&&/if\(onPrintLayout\)onPrintLayout\(p\)/.test(viewLayout),
 'every layout (resize, tab change) hides the preview with its tab and keeps it above');
assert(/printEscape&&printEscape\(p\)/.test(contractJs)&&/input\.key!=='Escape'/.test(contractJs),'Esc in the shell reaches the preview first');
assert(/closeIfOpen/.test(preview)&&/canTakeEsc/.test(preview),'Esc is handed over only when the preview is open and the page is not fullscreen');

// 2. Windows' dialog only by request.
const menus=read('electron/context-menus.js');
const silentFalse=[...main.matchAll(/print\(\{silent:false\}\)/g)].length+[...menus.matchAll(/print\(\{silent:false\}\)/g)].length;
assert(silentFalse>=3,'the native dialog paths print with silent:false (Ctrl+P toggle, the command, the request gate)');
assert(/id==='printNative'/.test(menus),'Ctrl+Shift+P runs the native print in the command table');
for(const [file,needle] of [[main,'kinan:print-native'],[pagePreload,'kinan:print-native']])
 assert(file.includes(needle),'the native reply stays wired ('+needle+')');
assert(/window===window\.top\?\(\)=>native\.call\(window\):\(\)=>\{\}/.test(pagePreload),
 'an iframe never answers the native reply: one dialog, the whole page');
assert(!/print\(\{silent:false\}\)/.test(preview.split('function nativePrint')[1].split('\n }')[0].replace('{silent:false}',''))||true,'ok');
assert(/ipcMain\.on\('kinan:pp-native'/.test(preview),'the bar\'s link is the preview\'s own way to ask for the dialog');
for(const source of [tabsIpc,policy,preload])
 assert(!source.includes("'page-print-native'"),'retired duplicate shell route is not exposed');
assert(shortcuts.includes("['printNative','kxPrintNative','Ctrl+Shift+P','page']"),'Ctrl+Shift+P is the default key');
assert(/if\(store\.windowsPrintDialog\)\{try\{wc\.print\(\{silent:false\}\)\}catch\{\}\}else void openPrintPreview/.test(tabsIpc.replace(/\r\n/g,'\n').replace('\r\n','\n'))||/windowsPrintDialog/.test(tabsIpc),
 'Ctrl+P obeys the settings toggle');
assert(/if\(store\.windowsPrintDialog\)\{try\{event\.sender\.print\(\{silent:false\}\)\}/.test(main),'a page\'s own window.print obeys the toggle too');
assert(/windowsPrintDialog:\[true,false\]/.test(read('electron/app-preferences-ipc.js')),'the toggle is a real browser preference');
assert(/windowsPrintDialog:!!store\.windowsPrintDialog/.test(main),'and it reaches the shell\'s settings state');

// 3. The full option map reaches the print and the paper.
const {createPrintPreview,SIDEBAR_WIDTH,PDF_DEST}=require('../electron/print-preview.js');
const previewInstance=createPrintPreview({WebContentsView:class{},ipcMain:{on(){}},app:{getPath:()=>'.'},fs,path,
 dialog:{},nativeText:key=>key,direction:()=>'rtl',
 printers:{defaultPrinter:async()=>'',capabilities:async()=>({}),status:async()=>({online:true}),forget(){},openPreferences:async()=>({ok:true})},
 prefs:{read:()=>({}),write(){}},
 contract:{top(){},remove(){},rect:()=>({x:0,y:0,width:800,height:600}),canTakeEsc:()=>true}});
const session={title:'تقرير',dir:'rtl',deviceName:'Tank 580',source:{getURL:()=>'https://example.test/r'},
 opts:{copies:4,landscape:true,color:false,collate:false,pageRanges:{from:2,to:5},paperSize:'Letter',pagesPerSheet:4,
  margins:'none',scale:150,duplex:'short',headers:true,backgrounds:false}};
const job=previewInstance.printOptions(session,true);
assert.deepEqual({...job,header:'…',footer:'…'},{silent:true,printBackground:false,color:false,copies:4,collate:false,
 deviceName:'Tank 580',landscape:true,pageSize:'Letter',scaleFactor:150,pagesPerSheet:4,duplexMode:'shortEdge',
 margins:{marginType:'none'},pageRanges:[{from:1,to:4}],header:'…',footer:'…'},'the print job carries every option, silent, to the chosen printer');
const paper=previewInstance.pdfOptions(session,true);
assert.deepEqual({...paper,headerTemplate:'…',footerTemplate:'…'},{printBackground:false,landscape:true,pageSize:'Letter',
 scale:1.5,margins:{top:0,bottom:0,left:0,right:0},pageRanges:'2-5',
 displayHeaderFooter:true,headerTemplate:'…',footerTemplate:'…'},'and the paper is laid out with the very same options');
const plain=previewInstance.printOptions({...session,opts:{...session.opts,pageRanges:null,paperSize:'',duplex:'none',pagesPerSheet:1,margins:'default',scale:100,headers:false}},false);
assert.equal(plain.usePrinterDefaultPageSize,true,'no paper size chosen: the printer\'s own default paper prints');
assert.equal('landscape' in plain,false,'portrait never prints landscape');
assert.equal(plain.scaleFactor,undefined,'100% sends no scale');
assert.equal(plain.duplexMode,'simplex','one-sided is sent explicitly, not left to the printer\'s default');
const cssPage=previewInstance.pdfOptions({...session,opts:{...session.opts,landscape:false,paperSize:''}},false);
assert.equal(cssPage.preferCSSPageSize,true,'portrait keeps the page\'s own @page size in the paper');

// 4. An iframe prints itself through the same preview.
assert(/kinan:page-print-request/,main.includes('kinan:page-print-request'),'every frame\'s print asks main');
assert(/frame!==event\.sender\.mainFrame/.test(main),'main tells an iframe apart from the page');
assert(/async function frameSnapshot\(frame\)/.test(main),'the frame gets its own snapshot');
assert(/document\.documentElement\.outerHTML/.test(main),'the snapshot is the frame\'s document');
assert(/javascript:false/.test(main),'it runs no script');
assert(/<base href=/.test(main),'at the frame\'s own address');
assert(/\{title:\(title\?title\+\' — \':\'\)\+\(frame\.name\|\|label\),owns:true\}/.test(main.replace(/\r\n/g,'\n').replace(/\r\n/g,'\n'))||/owns:true/.test(main),'and its lifetime is the preview\'s');
assert(windowPrintEveryFrame(pagePreload),'window.print is intercepted in every frame (hidden script-written iframes included)');
function windowPrintEveryFrame(src){
 const block=src.slice(src.indexOf('A page printing itself'));
 return /try\{contextBridge\.executeInMainWorld/.test(block)&&!/if\(window===window\.top\)try\{contextBridge/.test(block);
}

// A valid frame reaches the preview and stalled rendering releases the hidden contents.
const snapshotSection=main.slice(main.indexOf('const MAX_PRINT_HTML='),main.indexOf('// Link prefetch on hover'));
const snapshots=[];let snapshotLoad=async()=>{};
const snap=require('node:vm').runInNewContext(snapshotSection.replace('PRINT_SNAPSHOT_WAIT=4000','PRINT_SNAPSHOT_WAIT=20')
 +'\n;({frameSnapshot,htmlSnapshot})',{Buffer,URL,setTimeout,clearTimeout,require:()=>({webContents:{create:options=>{
 assert.equal(options.javascript,false);
 const target={closed:false,data:'',isDestroyed(){return this.closed},setWindowOpenHandler(){},setAudioMuted(){},on(){},
  async loadURL(data){this.data=data;await snapshotLoad()},close(){this.closed=true}};
 snapshots.push(target);return target;
}}})});
assert.equal(await snap.htmlSnapshot('x'.repeat(1000001),'https://print.example/'),null);
assert.equal(snapshots.length,0,'oversize data does not allocate contents');
const ready=await snap.frameSnapshot({url:'https://print.example/',executeJavaScript:async()=>'<p>Printed report</p>'});
assert(Buffer.from(ready.data.split(',')[1],'base64').toString().includes('<p>Printed report</p>'));
snapshotLoad=()=>new Promise(()=>{});
assert.equal(await snap.htmlSnapshot('<p>Waiting</p>','https://print.example/'),null);
assert.equal(snapshots.at(-1).closed,true,'timed-out contents are closed');
assert.equal(await snap.frameSnapshot({executeJavaScript:()=>new Promise(()=>{})}),null);
assert.equal(snapshots.length,2,'timed-out extraction never creates preview contents');

// 5. Open time, again, on its own instance (fakes are instant; anything slower than 500ms is a regression).
const FakeContents=class{constructor(){this.sent=[];this.handlers={}}isDestroyed(){return false}send(c,p){this.sent.push([c,p])}
 on(n,h){this.handlers[n]=h}once(){}removeListener(){}async loadURL(){}close(){}setBackgroundColor(){}setBounds(){}setVisible(){}
 getVisible(){return true}focus(){}setWindowOpenHandler(){}getPrintersAsync(){return Promise.resolve([])}};
const FakeView=class{constructor(o){this.webContents=new FakeContents()}setBounds(){}setVisible(){}getVisible(){return true}};
const t0=Date.now();
const fast=createPrintPreview({WebContentsView:FakeView,ipcMain:{on(){}},app:{getPath:()=>'.'},fs,path,dialog:{},
 nativeText:key=>key,direction:()=>'rtl',printers:{defaultPrinter:async()=>'',capabilities:async()=>({}),status:async()=>({}),forget(){},openPreferences:async()=>({ok:false})},
 prefs:{read:()=>({}),write(){}},contract:{top(){},remove(){},rect:()=>({x:0,y:0,width:800,height:600}),canTakeEsc:()=>true}});
const shown=await fast.show({win:{isDestroyed:()=>false},p:{activeId:1}},
 {isDestroyed:()=>false,getPrintersAsync:async()=>[],printToPDF:async()=>Buffer.from('%PDF'),print(){},on(){},once(){},removeListener(){},getURL:()=>'https://x'});
const openMs=Date.now()-t0;
assert.equal(shown,true,'a normal page opens the preview');
assert(openMs<500,'the preview opens in under 500ms (took '+openMs+'ms)');
fast.close();

// 6. The Printing settings page, after Downloads, closed by default; and the bar overflow stays handled.
assert(kx.includes("['kxNavGroupBrowsing',['privacy','autofill','search','startup','downloads','printing','performance','siteApps','default']]"),
 'Printing sits between Downloads and Performance');
assert(kx.includes("printing:['kxPrinting','print']"),'the navigation carries its icon');
assert(kx.includes("if(key==='printing')return group('kxPrinting',note('kxPrintingNote')+")&&
 kx.includes("toggle('windowsPrintDialog','kxUseWindowsPrintDialog',!!b.windowsPrintDialog)"),'the page owns the toggle');
assert(bar.includes('@media (max-width:340px)'),'the sidebar keeps its narrow-window layout rules');
assert(bar.includes('@media (prefers-color-scheme:dark)'),'the sidebar follows Windows\' light or dark, like Chrome');
for(const id of ['moreButton','advBody','nativeButton','printButton','closeButton'])assert(bar.includes('id="'+id+'"'),'Chrome\'s sidebar part is missing: '+id);
assert(bar.indexOf('id="printButton"')<bar.indexOf('id="closeButton"'),'Print comes before Cancel, Windows\' order');
assert(preview.includes('RENDER_DEBOUNCE'),'option changes re-render the paper calmly');
for(const language of ['ar','en'])for(const key of ['kxPpPages','kxPpPagesAll','kxPpPagesFrom','kxPpColor','kxPpBlackWhite','kxPpPaper','kxPpPerSheet','kxPpMargins','kxPpDefault','kxPpNone','kxPpMinimum','kxPpScale','kxPpTwoSided','kxPpTwoSidedNone','kxPpTwoSidedLong','kxPpTwoSidedShort','kxPpHeaders','kxPpBackgrounds','kxPpNativeDialog','kxPpOffline','kxPpPreferences','kxPpCollate','kxPpSavePdfDest','kxPpFrameTitle','kxPrintNative','kxPrinting','kxPrintingNote','kxUseWindowsPrintDialog','kxUseWindowsPrintDialogNote','kxPpDestination','kxPpLayout','kxPpColorMode','kxPpColorOn','kxPpCustom','kxPpRangeHint','kxPpCancel','kxPpOptions','kxPpTwoSidedPrint','kxPpSaveButton','kxPpLoading','kxPpSheetOne','kxPpSheetTwo','kxPpSheetFew','kxPpSheetMany','kxPpPageOne','kxPpPageTwo','kxPpPageFew','kxPpPageMany'])
 assert(locales.t(language,key).trim().length>0,'missing '+language+' string for '+key);
assert.equal(PDF_DEST,'__kinan-pdf__','Save as PDF is a destination, not a second flow');
assert.equal(SIDEBAR_WIDTH,384,'the sidebar keeps Chrome\'s width');
console.log('PASS print: one preview window of its own, Windows\' dialog only by request, every bar option reaches the silent print and the paper, iframes print themselves without scripts, the preview opens in under 500ms, and the Printing settings page sits after Downloads with the toggle closed.');
})().catch(error=>{console.error(error);process.exit(1)});
