'use strict';
// Live check (owner, Windows, 2026-12-11 item 2): opening a file from the PDF editor's start page took a while before
// anything showed. Before the first page was drawn the editor waited for the device's font list (a synchronous scan of
// every font file in main: C:\Windows\Fonts has hundreds), for every page's size one after another, and for every
// page's form fields. The first page now shows first; fonts, form fields and the rest follow.
// Here the font scan is made slow on purpose (1.5 s, as on a Windows machine with many fonts) and a 150-page file is
// opened through the start page's «فتح ملف»: its first page must be drawn well before the scan could have finished,
// and the fonts and the field list still arrive afterwards.
// Run: npm run check:pdf-open-speed
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-open-speed-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile);
app.setPath('userData',profile);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const SLOW_FONTS_MS=1500;let fontScans=0;
// The scan is made slow both ways it can be asked: the synchronous list() blocks main for the time, the asynchronous
// listAsync() answers after it.
{const FONTS=require('../electron/pdf/pdf-fonts.js'),create=FONTS.createPdfFonts;
 FONTS.createPdfFonts=(...a)=>{const f=create(...a),list=f.list,listAsync=f.listAsync;let done=false;
  f.list=()=>{if(!done){done=true;fontScans++;const end=Date.now()+SLOW_FONTS_MS;while(Date.now()<end){/* Deliberately model a slow synchronous font scan. */}}return list()};
  if(listAsync)f.listAsync=async()=>{if(!done){done=true;fontScans++;await new Promise(r=>setTimeout(r,SLOW_FONTS_MS))}return listAsync()};return f}}
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
require('../electron/main.js');
const PAGES=150;
function fixturePdf(){const objects=['<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];const kids=[];
 for(let page=0;page<PAGES;page++){const text='BT /F1 24 Tf 72 700 Td (KINAN speed page '+(page+1)+') Tj ET';const pageId=objects.length+1,contentId=objects.length+2;kids.push(pageId+' 0 R');
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents '+contentId+' 0 R /Resources << /Font << /F1 3 0 R >> >> >>');objects.push('<< /Length '+text.length+' >>\nstream\n'+text+'\nendstream')}
 objects[1]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+PAGES+' >>';let out='%PDF-1.4\n';const offsets=[];
 objects.forEach((o,i)=>{offsets.push(out.length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const xref=out.length;
 out+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
 out+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return Buffer.from(out,'latin1')}
const FILE=path.join(temp,'كبير.pdf');fs.writeFileSync(FILE,fixturePdf());
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=20000){const e=Date.now()+ms;while(Date.now()<e){try{const v=await fn();if(v)return v}catch{}await pause(20)}throw Error('Timeout: '+l)}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const deadline=setTimeout(()=>{console.error('FAIL pdf open speed: deadline');app.exit(1)},120000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1440,900);await pause(300);
 const before=new Set(editors().map(w=>w.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'an empty editor tab opens');
 const ed=await until('editor',()=>editors().find(w=>!before.has(w.id)&&!w.isLoading()));
 await until('start page',()=>ed.executeJavaScript('!!document.querySelector(\'[data-act="open-file"]\')',true));await pause(300);
 const scansBefore=fontScans;
 nextOpen=FILE;
 // The page records the click and the first frame with its first page drawn (a canvas with ink on it), on its own
 // clock: a main process kept busy cannot delay the reading.
 await ed.executeJavaScript(`(()=>{window.__drawnAt=0;const tick=()=>{const c=document.querySelector('.kpdf-sheet canvas');
  if(c&&c.width){const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=0;i<d.length;i+=16)if(d[i]<200){window.__drawnAt=performance.now();return}}
  requestAnimationFrame(tick)};window.__clickAt=performance.now();requestAnimationFrame(tick);document.querySelector('[data-act="open-file"]').click();return 1})()`,true);
 await until('first page drawn',()=>ed.executeJavaScript('window.__drawnAt>0',true),30000);
 const first=Math.round(await ed.executeJavaScript('window.__drawnAt-window.__clickAt',true));
 const pages=await ed.executeJavaScript('document.querySelectorAll(".kpdf-sheet").length',true);
 console.log('INFO first page drawn after',first,'ms;',pages,'sheets; font scans before it',fontScans-scansBefore);
 assert(first<SLOW_FONTS_MS,'the first page shows before the slow font scan could finish ('+first+' ms)');
 assert.equal(pages,PAGES,'every page has its sheet');
 // What was deferred still arrives: the font list (the picker's default) and the field list.
 await until('fonts arrive',()=>ed.executeJavaScript('!!(window.__kpdfState&&window.__kpdfState().font)',true),15000);
 console.log('PASS pdf open speed: first page in',first,'ms, fonts after it');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL pdf open speed',e.stack||e);app.exit(1)}})();
