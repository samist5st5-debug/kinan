'use strict';
// Real Electron check of the print button inside Chromium's PDF viewer (hark/pdf-print-fix), local pages only.
// The viewer runs in a chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html frame and its print button goes
// straight to Chromium's native print (CustomEvent print -> onPrint_ -> controller.print), around window.print, so the
// native dialog showed instead of KINAN's preview. Checked here:
//  1. a PDF opened in a tab: its print button opens KINAN's preview with the document's own pages;
//  2. Ctrl+P with the viewer focused opens the same preview;
//  3. a PDF embedded in a page (<embed>): its print button previews that PDF alone (not the page around it), and the
//     hidden copy and its temporary file go away with the preview;
//  4. the preview's own paper (also a PDF viewer) is never touched;
//  5. «استخدم مربع طباعة ويندوز» on: the button keeps Chromium's native print, no KINAN preview.
// npm run check:pdf-print. Not a Windows acceptance test (the native dialog itself only shows on Windows).
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-print-'));
const scratch=path.join(profile,'tmp');fs.mkdirSync(scratch);
app.setPath('userData',profile);app.setPath('temp',scratch);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP *.fixture.test ~NOTFOUND, MAP app.hark.com ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'en'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const {countPdfPages}=require('../electron/print-preview.js');
const VIEWER='chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';
const PAGES=3;
// A tiny hand-written PDF with PAGES pages (no dependency, no network).
function fixturePdf(){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 const kids=[];
 for(let page=0;page<PAGES;page++){
  const text='BT /F1 28 Tf 72 700 Td (KINAN PDF print fixture page '+(page+1)+') Tj ET';
  const pageId=objects.length+1,contentId=objects.length+2;kids.push(pageId+' 0 R');
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents '+contentId+' 0 R /Resources << /Font << /F1 3 0 R >> >> >>');
  objects.push('<< /Length '+text.length+' >>\nstream\n'+text+'\nendstream');
 }
 objects[1]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+PAGES+' >>';
 let out='%PDF-1.4\n';const offsets=[];
 objects.forEach((object,index)=>{offsets.push(out.length);out+=(index+1)+' 0 obj\n'+object+'\nendobj\n'});
 const xref=out.length;
 out+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
 out+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(out,'latin1');
}
const PDF=fixturePdf();
const serve=request=>{
 const url=new URL(request.url);
 if(url.pathname.endsWith('.pdf'))return new Response(PDF,{headers:{'content-type':'application/pdf'}});
 return new Response('<!doctype html><meta charset=utf-8><title>Embedded PDF</title><h1>Report</h1><p>The page around the PDF.</p>'+
  '<embed src="/embedded.pdf" type="application/pdf" width="700" height="520">',{headers:{'content-type':'text/html; charset=utf-8'}});
};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));let win;
const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{if(await fn())return}catch(error){last=error}await pause(60)}throw Error('Timeout '+label+(last?' ('+last.message+')':''))}
const deadline=setTimeout(()=>{console.error('FAIL pdf viewer print runtime: deadline');app.exit(1)},150000);
const tabOf=url=>webContents.getAllWebContents().filter(w=>w.getURL()===url&&w!==win?.webContents).pop();
const previewBars=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().split('?')[0].endsWith('/electron/print-preview.html'));
const printFiles=()=>fs.readdirSync(scratch).filter(name=>/^kinan-print-.*\.pdf$/.test(name)).map(name=>path.join(scratch,name));
const viewerFrame=wc=>wc.mainFrame.framesInSubtree.find(frame=>String(frame.url).startsWith(VIEWER));
// The real print button in the viewer's toolbar (inside its shadow roots), once the document has loaded.
const PRESS=`(async()=>{
 const end=Date.now()+10000;
 while(Date.now()<end){
  const viewer=document.querySelector('pdf-viewer');
  const toolbar=viewer&&viewer.shadowRoot&&viewer.shadowRoot.querySelector('viewer-toolbar');
  const button=toolbar&&toolbar.shadowRoot&&toolbar.shadowRoot.querySelector('#print');
  if(button&&viewer.currentController&&viewer.loaded_!==undefined&&viewer.documentDimensions){button.click();return true}
  await new Promise(r=>setTimeout(r,80));
 }
 return false;
})()`;
async function openTab(url){
 const id=await js('kinan.newTab('+JSON.stringify(url)+')');await js('kinan.activate('+id+')');
 let wc;await until('tab '+url,()=>{wc=tabOf(url);return wc&&!wc.isLoading()&&viewerFrame(wc)});
 return wc;
}
async function closePreviews(){
 // Esc in the bar closes the whole preview (bar, paper and an owned source), as a person does.
 for(const bar of previewBars()){try{bar.focus();bar.sendInputEvent({type:'keyDown',keyCode:'Escape'})}catch{}}
 await until('previews closed',()=>previewBars().length===0,8000).catch(()=>{});
}
async function newestPaper(before){
 let file;await until('preview paper',()=>{file=printFiles().filter(f=>!before.includes(f)).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)[0];return file&&fs.statSync(file).size>0},15000);
 await pause(200);return file;
}
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',serve);
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});

 // 1. A PDF in a tab: the viewer's own print button.
 const pdfUrl='https://docs.fixture.test/report.pdf';
 const tab=await openTab(pdfUrl);
 let before=printFiles();
 assert.equal(await viewerFrame(tab).executeJavaScript(PRESS,true),true,'the viewer print button exists and was pressed');
 await until('KINAN preview from the PDF viewer print button',()=>previewBars().length===1,8000);
 let paper=await newestPaper(before);
 assert.equal(countPdfPages(fs.readFileSync(paper)),PAGES,'the preview shows the PDF document pages');
 await closePreviews();

 // 2. Ctrl+P with the viewer focused (the key goes to KINAN, not Chromium's viewer).
 before=printFiles();
 tab.focus();await viewerFrame(tab).executeJavaScript('document.body.focus(),true',true).catch(()=>{});
 tab.sendInputEvent({type:'keyDown',keyCode:'P',modifiers:['control']});tab.sendInputEvent({type:'keyUp',keyCode:'P',modifiers:['control']});
 await until('KINAN preview from Ctrl+P in the viewer',()=>previewBars().length===1,8000);
 paper=await newestPaper(before);
 assert.equal(countPdfPages(fs.readFileSync(paper)),PAGES,'Ctrl+P previews the PDF document pages');

 // 4. The preview's own paper is a PDF viewer too, and stays untouched (it is not a tab).
 const paperContents=webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.getURL().startsWith('file:')&&/kinan-print-.*\.pdf/.test(w.getURL()));
 assert(paperContents,'the preview paper is open');
 await until('paper viewer',()=>viewerFrame(paperContents));
 await pause(600);
 assert.equal(await viewerFrame(paperContents).executeJavaScript('window.__kinanPdfPrint===true',true),false,'the preview paper viewer is not hooked');
 assert.equal(await viewerFrame(tab).executeJavaScript('window.__kinanPdfPrint===true',true),true,'the tab viewer is hooked');
 await closePreviews();

 // 3. A PDF embedded in a page: only the PDF is previewed, from a hidden copy that leaves with the preview.
 const pageUrl='https://site.fixture.test/embed';
 const page=await openTab(pageUrl);
 const contentsBefore=webContents.getAllWebContents().length;
 before=printFiles();
 assert.equal(await viewerFrame(page).executeJavaScript(PRESS,true),true,'the embedded viewer print button exists and was pressed');
 await until('KINAN preview from the embedded PDF print button',()=>previewBars().length===1,10000);
 paper=await newestPaper(before);
 assert.equal(countPdfPages(fs.readFileSync(paper)),PAGES,'the embedded preview shows the PDF pages, not the page around it');
 const sources=fs.readdirSync(scratch).filter(name=>/^kinan-pdf-source-/.test(name));
 assert(sources.length>=1,'the embedded PDF is copied to a temporary file');
 await closePreviews();
 await until('hidden copy closed',()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()).length<=contentsBefore,8000);
 await until('temporary PDF removed',()=>fs.readdirSync(scratch).filter(name=>/^kinan-pdf-source-/.test(name)).length===0,8000);

 // 5. «Use Windows' print dialog» on: the viewer keeps Chromium's own print (no KINAN preview).
 assert.equal(await js("kinan.browserPreference('windowsPrintDialog',true)"),true,'setting saved');
 await js('kinan.activate('+await js('browser.tabs.find(t=>t.url==='+JSON.stringify(pdfUrl)+').id')+')');
 await pause(300);
 const stubbed=await viewerFrame(tab).executeJavaScript(`(()=>{
  if(typeof window.__kinanPdfPrintNativeRun!=='function')return false;
  window.__qaNativePrintCalls=0;
  window.__kinanPdfPrintNativeRun=()=>{window.__qaNativePrintCalls++};
  return true;
 })()`,true);
 assert.equal(stubbed,true,'only the last native handoff is replaced; no OS dialog or printer is touched');
 assert.equal(await viewerFrame(tab).executeJavaScript(PRESS,true),true,'pressed with the native setting');
 await pause(2500);
 assert.equal(previewBars().length,0,'the native setting keeps Chromium print, no KINAN preview');
 assert.equal(await viewerFrame(tab).executeJavaScript('window.__qaNativePrintCalls|0',true),1,'the native handoff ran once');

 console.log('PASS pdf viewer print runtime: the PDF viewer print button (tab and embedded) and Ctrl+P open KINAN\'s preview with the PDF pages, the preview paper stays untouched, the embedded copy is cleaned up, and the Windows dialog setting calls the stubbed native handoff once.');
 clearTimeout(deadline);await pause(100);app.exit(0);
}catch(error){console.error('FAIL pdf viewer print runtime:',error?.stack||error);app.exit(1)}})();
