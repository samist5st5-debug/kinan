'use strict';
// «استخراج النص» on a scanned page, then saved (owner 2026-12-12): the saved file carries the lines the OCR read as
// invisible text (render mode 3) over the picture, each line on its OCR box, so other readers find, select and copy
// it. Done by default on every save (final and draft): the text is invisible, so the page looks the same.
// The OCR engine is Windows' (Windows.Media.Ocr), so a fake reader answers here as the other checks do: an Arabic
// line, an English one and a mixed one, placed on the picture where a page made here draws them.
//   poppler  — pdftotext returns the three lines, the Arabic in reading order (logical, letters joined back into real
//              letters), and pdftotext -bbox puts each word inside its OCR box; pdftoppm draws the page the same as
//              the scan alone (the text is not seen);
//   pdf.js   — the editor opens the saved draft: the page is no longer a scan without text, its text panel reads the
//              three lines and its text layer can be selected.
// Arabic and English (KPDF_LANG=en). Not a Windows test; the real OCR and other readers were not tried.
// Run: npm run check:pdf-ocr-layer
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-ocr-layer-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBox=async()=>({response:1});dialog.showMessageBoxSync=()=>1;
// The lines a page made here shows, as shares of the picture (x, y, w, h), as Windows' OCR answers in pixels.
const LINES=[{text:'مرحبا بالعالم',x:.45,y:.1,w:.4,h:.035},{text:'KINAN Browser 2026',x:.12,y:.2,w:.42,h:.035},{text:'رقم الطلب 4521 للعميل',x:.35,y:.3,w:.5,h:.035}];
const ocrCalls=[];
require('../electron/pdf/pdf-ocr.js').setBackend({available:async()=>true,readLines:async file=>{
 const {nativeImage}=require('electron');const {width:W,height:H}=nativeImage.createFromPath(file).getSize();ocrCalls.push({W,H});
 return {ok:true,width:W,height:H,lines:LINES.map(l=>({text:l.text,x:l.x*W,y:l.y*H,w:l.w*W,h:l.h*H}))}}});
require('../electron/main.js');
const PDFLib=require('../vendor/pdf/pdf-lib.min.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
async function rectOf(wc,sel){return until('element '+sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
function mouse(wc,type,x,y){wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1})}
async function click(wc,sel){await rectOf(wc,sel);await pause(120);const r=await rectOf(wc,sel);mouse(wc,'mouseMove',r.x+r.w/2,r.y+r.h/2);mouse(wc,'mouseDown',r.x+r.w/2,r.y+r.h/2);await pause(30);mouse(wc,'mouseUp',r.x+r.w/2,r.y+r.h/2);await pause(150);return r}
// The side panel is closed when a file opens (PDF24 layout, Sami 2026-12-12): its switch in the top bar opens it, then the tab.
async function sideTab(wc,id){if(await wc.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true))await click(wc,'.kpdf-toolbar [data-act="side-toggle"]');await click(wc,'.kpdf-seg [data-panel="'+id+'"]')}
const has=cmd=>{try{execFileSync('sh',['-c','command -v '+cmd],{stdio:'ignore'});return true}catch{return false}};
const plain=s=>String(s).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'');
// poppler writes a number inside an Arabic line as an embedded left-to-right run and takes the space after it into
// the run, before the number («رقم الطلب ‪ 4521‬للعميل»; the same for a line typed with the editor's text tool), so the
// spaces beside a number are not compared; every word and its order are.
const wordsOf=s=>plain(s).replace(/\s*(\d+)\s*/g,' $1 ').replace(/[ \t]+/g,' ').trim();
const deadline=setTimeout(()=>{console.error('FAIL pdf ocr layer: deadline');app.exit(1)},170000);
async function openIn(file){
 const before=new Set(editors().map(e=>e.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!before.has(e.id)&&!e.isLoading()));
 nextOpen=file;await click(ed,'[data-act="open-file"]');
 await until('document '+path.basename(file),async()=>{const s=await state(ed);return s&&s.name===path.basename(file)&&s.pages.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
 return ed;
}
async function save(ed,file,kind){
 await click(ed,'#kpdfSave');
 await until('save dialog',()=>ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-answer="save"]\')',true),8000);
 await ed.executeJavaScript(`(()=>{const i=document.querySelector('.kpdf-dialog [data-field="name"]');i.value=${JSON.stringify(path.basename(file))};i.dispatchEvent(new Event('input'));document.querySelector('.kpdf-dialog input[data-kind="${kind}"]').click();return 1})()`,true);
 if(await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true)!==path.dirname(file)){
  nextOpen=path.dirname(file);await click(ed,'.kpdf-dialog [data-act="save-folder"]');
  await until('folder',async()=>(await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true))===path.dirname(file),4000);
 }
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="save"]\').click(),1',true);
 await until('saved '+path.basename(file),()=>fs.existsSync(file)&&fs.statSync(file).size>0,20000);
 await until('save done',async()=>!(await ed.executeJavaScript('document.querySelector("#kpdfSave").disabled',true)),20000);
}
// A «scan»: the page drawn as a picture (Chromium draws the words, as a scanner would see them) in a PDF with no text.
const SCAN=`<!doctype html><html><body style="margin:0;width:850px;height:1100px;background:#f4f1ea;font:28px sans-serif;color:#333;position:relative">
${LINES.map(l=>`<div dir="auto" style="position:absolute;left:${l.x*850}px;top:${l.y*1100}px;width:${l.w*850}px;height:${l.h*1100}px;line-height:${l.h*1100}px;text-align:center;white-space:nowrap">${l.text}</div>`).join('')}</body></html>`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,900);await pause(300);
 const maker=new BrowserWindow({show:false,width:850,height:1100,useContentSize:true});await maker.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(SCAN));await pause(400);
 const png=(await maker.webContents.capturePage({x:0,y:0,width:850,height:1100})).toPNG();maker.destroy();
 const doc=await PDFLib.PDFDocument.create(),img=await doc.embedPng(png),pg=doc.addPage([612,792]);pg.drawImage(img,{x:0,y:0,width:612,height:792});
 const FILE=path.join(temp,'scan.pdf');fs.writeFileSync(FILE,await doc.save());
 if(has('pdftotext'))assert.equal(plain(execFileSync('pdftotext',[FILE,'-'],{encoding:'utf8'})).trim(),'','the scan has no text of its own');
 const ed=await openIn(FILE);
 await sideTab(ed,'text');
 await until('scan note',()=>ed.executeJavaScript('(()=>{const n=document.querySelector("#kpdfScanNote");return n&&!n.hidden})()',true),6000);
 await click(ed,'#kpdfScanNote [data-act="ocr-page"]');
 await until('read',()=>ed.executeJavaScript('document.querySelectorAll(".kpdf-ocr-layer span").length===3',true),8000);
 assert.equal(ocrCalls.length,1,'the page was read once');
 console.log('OK '+LANG+': «Extract text» read the scan (fake OCR: 3 lines)');
 const FINAL=path.join(temp,'scan-final.pdf'),DRAFT=path.join(temp,'scan-draft.pdf');
 await save(ed,FINAL,'final');
 if(has('pdftotext')){
  const text=plain(execFileSync('pdftotext',[FINAL,'-'],{encoding:'utf8'}));
  assert(!/[\ufb50-\ufdff\ufe70-\ufeff]/.test(text),'real letters, not presentation forms: '+JSON.stringify(text));
  const lines=text.split("\n").map(wordsOf).filter(Boolean);
  assert.deepEqual(lines,LINES.map(l=>wordsOf(l.text)),'pdftotext reads the three lines top to bottom, each in reading order: '+JSON.stringify(text));
  assert(text.includes(LINES[0].text)&&text.includes(LINES[1].text),'the Arabic line and the English one exactly');
  // each word inside its OCR box (pdftotext -bbox, in points)
  const bbox=execFileSync('pdftotext',['-bbox',FINAL,'-'],{encoding:'utf8'});
  const words=[...bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m=>({x0:+m[1],y0:+m[2],x1:+m[3],y1:+m[4],w:m[5]}));
  assert(words.length>=9,'words placed: '+words.length);
  for(const w of words){
   // -bbox lists an Arabic word's letters as drawn (left to right), so a word is known by its letters
   const key=s=>[...s].sort().join(''),box=LINES.find(l=>l.text.split(' ').some(x=>key(x)===key(w.w)));assert(box,'a word of the OCR: '+w.w);
   const X0=box.x*612-2,X1=(box.x+box.w)*612+2,Y0=box.y*792-3,Y1=(box.y+box.h)*792+3;
   assert(w.x0>=X0&&w.x1<=X1&&w.y0>=Y0&&w.y1<=Y1,'«'+w.w+'» sits in its line\'s box: '+JSON.stringify(w)+' in '+[X0,Y0,X1,Y1].map(Math.round));
  }
  // the first and last words of a line reach its ends: the line is stretched across its box
  const first=LINES[2],fw=words.filter(w=>first.text.split(' ').some(x=>[...x].sort().join('')===[...w.w].sort().join('')));
  assert(Math.min(...fw.map(w=>w.x0))<first.x*612+4&&Math.max(...fw.map(w=>w.x1))>(first.x+first.w)*612-4,'a line spans its box: '+JSON.stringify(fw));
  console.log('OK poppler: pdftotext reads the three lines in order (Arabic logical), each word in its OCR box');
 }else console.log('SKIP poppler: pdftotext not installed');
 if(has('pdftoppm')){
  const draw=f=>{const base=path.join(temp,path.basename(f,'.pdf')+'-r');execFileSync('pdftoppm',['-r','40','-gray','-singlefile',f,base]);return fs.readFileSync(base+'.pgm')};
  const a=draw(FILE),b=draw(FINAL);let diff=0;for(let i=0;i<Math.min(a.length,b.length);i++)if(Math.abs(a[i]-b[i])>8)diff++;
  assert.equal(a.length,b.length,'same size');assert(diff<20,'the text is invisible: the page draws as the scan alone ('+diff+' pixels differ)');
  console.log('OK poppler: the saved page draws exactly as the scan ('+diff+' pixels differ)');
 }
 // A draft too, opened again: pdf.js reads the text; the page is no scan without text any more.
 await save(ed,DRAFT,'draft');
 const again=await openIn(DRAFT);
 await sideTab(again,'text');
 const panel=await until('text panel',async()=>{const t=await again.executeJavaScript('document.querySelector("#kpdfPanelBody")?.innerText||""',true);return LINES.every(l=>plain(t).includes(l.text))?t:null},8000);
 assert.equal(await again.executeJavaScript('(()=>{const n=document.querySelector("#kpdfScanNote");return !n||n.hidden})()',true),true,'no «scanned page» note any more');
 const layer=await until('text layer',()=>again.executeJavaScript('[...document.querySelectorAll(\'.kpdf-sheet[data-index="0"] .textLayer:not(.kpdf-ocr-layer) span\')].map(s=>s.textContent).join(" ")',true).then(t=>t.trim()?t:null),8000);
 assert(plain(layer).includes('KINAN'),'pdf.js puts the text in the page\'s own text layer: '+layer);
 console.log('OK pdf.js: the saved draft opens with its text: '+JSON.stringify(plain(panel).trim().split('\n').slice(-3)));
 console.log('PASS pdf ocr layer ('+LANG+')');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL pdf ocr layer:',e.stack||e.message||e);clearTimeout(deadline);app.exit(1)}})();
