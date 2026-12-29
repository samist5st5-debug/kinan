'use strict';
// Static check of the PDF viewer print route (hark/pdf-print-fix); the live proof is pdf-viewer-print-runtime.js
// (npm run check:pdf-print). Chromium's PDF viewer (chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai) prints
// through its controller, around window.print, so page-preload.js never sees it and Windows' own dialog opened
// instead of KINAN's preview. The promises:
//   - only a tab's viewer frame is hooked (the preview's own paper, a peek and a card keep Chromium's print);
//   - the hook swaps the controller's print, keeps the original, and routes to openPrintPreview;
//   - «استخدم مربع طباعة ويندوز» keeps the original print; Ctrl+Shift+P and the preview's native button are untouched;
//   - an embedded PDF is previewed alone, from a temporary copy in a hidden sandboxed webContents the preview owns;
//   - no new IPC channel (the frame answers main through executeJavaScript's promise).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const file='electron/pdf/pdf-viewer-print.js';
assert(fs.existsSync(path.join(root,file)),'the PDF viewer print route exists ('+file+')');
const hook=read(file),main=read('electron/main.js'),menus=read('electron/context-menus.js'),preview=read('electron/print-preview.js');
const pkg=JSON.parse(read('package.json')),qa=read('scripts/qa.js'),project=read('PROJECT.md');

assert(hook.includes('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai'),'the hook targets Chromium\'s PDF viewer frame only');
assert(/did-frame-finish-load/.test(hook),'the hook arms when the viewer frame finishes loading');
assert(/findPageOwner\(wc\)/.test(hook),'only a KINAN tab is hooked (not the preview paper, a peek or a card)');
assert(/__kinanPrint/.test(hook)&&/\.print=function/.test(hook),'the controller print is swapped and the original kept');
assert(/windowsPrintDialog/.test(hook)&&/__kinanPdfPrintNativeRun/.test(hook),'the Windows dialog setting runs the original viewer print');
assert(/openPrintPreview\(owner\.p,wc,\{pdfSource:true\}\)/.test(hook),'a PDF tab is previewed as itself');
assert(/owns:true/.test(hook)&&/kinan-pdf-source-/.test(hook),'an embedded PDF is previewed from a temporary copy the preview owns');
assert(/sandbox:true/.test(hook)&&/nodeIntegration:false/.test(hook)&&/setWindowOpenHandler/.test(hook),'the hidden copy is sandboxed and opens nothing');
assert(/%PDF/.test(hook),'only a real PDF is copied');
assert(/removeFile/.test(hook),'the temporary copy is removed with the hidden view');
assert(!/ipcMain|ipcRenderer|kinan:pdf/.test(hook),'no new IPC channel');

assert(/require\('\.\/pdf\/pdf-viewer-print\.js'\)/.test(main)&&/app\.on\('web-contents-created',\(_event,wc\)=>pdfViewerPrint\.attach\(wc\)\)/.test(main),'main attaches the hook to every webContents');
assert(/if\(id==='printNative'\)\{if\(!wc\|\|wc\.isDestroyed\(\)\)return false;try\{wc\.print\(\{silent:false\}\)\}catch\{\}return true\}/.test(menus),'Ctrl+Shift+P keeps the native dialog');
assert(/function nativePrint\(session\)\{[\s\S]{0,200}session\.source\.print\(\{silent:false\}\)/.test(preview),'the preview\'s native-window button is unchanged');

assert.equal(pkg.scripts['check:pdf-print'],'electron scripts/pdf-viewer-print-runtime.js','npm run check:pdf-print runs the live proof');
assert(qa.includes("'pdf-viewer-print-qa.js'"),'qa.js runs this check');
assert(/pdf-viewer-print\.js/.test(project),'PROJECT.md names the PDF viewer print route');
console.log('PASS pdf viewer print QA: tab viewers only, controller print routed to KINAN\'s preview, native setting and Ctrl+Shift+P kept, embedded PDF from an owned sandboxed copy, no new IPC.');

// Exercise synthetic fetch and write failures without recording a document name or path.
async function checkPrivateFailure(mode,expected){
 const {createPdfViewerPrint,VIEWER_ORIGIN}=require('../'+file);
 const {EventEmitter}=require('node:events');
 const wc=new EventEmitter();
 wc.id=42;wc.isDestroyed=()=>false;wc.mainFrame={processId:1,routingId:1,url:'https://example.test/page'};
 let calls=0,finish,removed=0,closed=0;
 const copy=new EventEmitter();
 const reachedNative=new Promise(resolve=>{finish=resolve});
 const frame={
  url:VIEWER_ORIGIN+'/index.html',processId:1,routingId:2,parent:wc.mainFrame,
  executeJavaScript(code){
   if(code.startsWith('window.__kinanPdfPrintNativeRun')){finish();return Promise.resolve()}
   if(code.includes('originalUrl'))return Promise.resolve({url:'https://example.test/embedded.pdf',ready:true});
   if(calls++===0)return Promise.resolve('print');
   if(mode==='dispatch')finish();
   return new Promise(()=>{});
  }
 };
 copy.isDestroyed=()=>closed>0;copy.loadURL=async()=>{};
 copy.mainFrame={framesInSubtree:[frame]};
 copy.close=()=>{closed++;copy.emit('destroyed')};
 const fakeDir=path.resolve('fixture','private-profile');
 const withCopy=mode==='preview'||mode==='create-copy';
 const raw=Object.assign(Error('Cannot print https://example.test/internal/document.pdf?token=fixture-secret'),{code:'EACCES'});
 const warnings=[],warn=console.warn;
 let timer;
 try{
  console.warn=(...args)=>warnings.push(args.join(' '));
  const service=createPdfViewerPrint({
   webFrameMain:{fromId:()=>frame},webContentsApi:{create:()=>{assert(withCopy);if(mode==='create-copy')throw raw;return copy}},
   app:{getPath:()=>fakeDir},path,
   fs:{writeFileSync(filePath){if(mode==='write')throw Object.assign(Error('EACCES while writing '+filePath),{code:'EACCES'})}},
   findPageOwner:()=>({p:{}}),getStore:()=>{if(mode==='dispatch')throw raw;return {}},
   pathToFileURL:require('node:url').pathToFileURL,removeFile(filePath){assert.equal(path.dirname(filePath),fakeDir);removed++},
   sessionFetch:async()=>{
    if(mode.startsWith('read-'))throw Object.assign(Error('Failed reading https://example.test/internal/document.pdf?token=fixture-secret'),mode==='read-errno'?{code:'EACCES'}:{});
    return new Response('%PDF-1.4');
   },
   openPrintPreview:(_owner,source,options)=>{assert.equal(mode,'preview');assert.equal(source,copy);assert.equal(options.owns,true);assert.equal(options.pdfSource,true);throw raw}
  });
  service.attach(wc);
  wc.emit('did-frame-finish-load',{},false,1,2);
  await Promise.race([reachedNative,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('native fallback not reached')),2000)})]);
  assert.deepEqual(warnings,[expected]);
  assert.equal(removed,withCopy?1:0,'failed preview removes only its temporary copy');
  assert.equal(closed,mode==='preview'?1:0,'the hidden view closes once when preview adoption fails');
 }finally{clearTimeout(timer);console.warn=warn}
}
(async()=>{
 const {isTopLevelPdfViewer,VIEWER_ORIGIN}=require('../'+file);
 const documentURL='https://fixture.invalid/document-without-pdf-extension';
 const source=(top,frameURL,original)=>({mainFrame:{url:top,frames:[{url:frameURL,executeJavaScript:async()=>({url:original})}]}});
 assert.equal(await isTopLevelPdfViewer(source(documentURL,VIEWER_ORIGIN+'/index.html',documentURL)),true,'the built-in PDF viewer identifies its top document without an extension');
 assert.equal(await isTopLevelPdfViewer(source('https://fixture.invalid/html',VIEWER_ORIGIN+'/index.html',documentURL)),false,'an embedded viewer does not relabel a whole web document');
 assert.equal(await isTopLevelPdfViewer(source(documentURL,'https://fixture.invalid/not-the-plugin',documentURL)),false,'lookup never trusts a website frame');
 await checkPrivateFailure('write','PDF print could not write its copy: EACCES');
 await checkPrivateFailure('read-errno','PDF print could not read the document: EACCES');
 await checkPrivateFailure('read-unknown','PDF print could not read the document: UNKNOWN');
 await checkPrivateFailure('preview','PDF print preview failed: EACCES');
 await checkPrivateFailure('create-copy','PDF print preview failed: EACCES');
 await checkPrivateFailure('dispatch','PDF print failed: EACCES');
 console.log('PASS PDF viewer failures: warnings omit document URLs, hidden copies are cleaned up, and the normal fallback survives.');
})().catch(error=>{console.error(error);process.exitCode=1});
