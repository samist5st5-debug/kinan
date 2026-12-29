'use strict';
// «اكتشاف الحقول» on boxes and lines DRAWN on the page (owner 2026-12-11 item 1, Windows: «لم يُعثر على مربعات أو خطوط
// للتعبئة» on a printed checklist that clearly has ☐ squares). A page like the owner's is made here the way his was:
// Chromium printToPDF of an Arabic sheet whose squares are CSS-bordered spans (stroked squares in the PDF) and whose
// headings have a bottom border (thin filled bars with the heading's words right on them), plus two blank underlines
// to write on beside a label. In the real editor: the ten squares and the two lines are found, the four heading rules
// are not; a press on a square ticks it and a press on a line types on it. KPDF_DETECT_FILE=<pdf> runs the owner's
// own file as well (at least its squares must be found). Arabic and English (KPDF_LANG=en). Not a Windows test.
// Run: npm run check:pdf-detect-fields   (screenshots: KINAN_QA_CAPTURE_DIR=<dir>)
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-detect-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBox=async()=>({response:1});dialog.showMessageBoxSync=()=>1;
require('../electron/main.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
async function rectOf(wc,sel){return until('element '+sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
function mouse(wc,type,x,y){wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1})}
async function click(wc,sel){const r=await rectOf(wc,sel);await pause(120);const r2=await rectOf(wc,sel);mouse(wc,'mouseMove',r2.x+r2.w/2,r2.y+r2.h/2);mouse(wc,'mouseDown',r2.x+r2.w/2,r2.y+r2.h/2);await pause(30);mouse(wc,'mouseUp',r2.x+r2.w/2,r2.y+r2.h/2);await pause(150);return r||r2}
// The side panel is closed when a file opens (PDF24 layout, Sami 2026-12-12): its switch in the top bar opens it, then the tab.
async function sideTab(wc,id){if(await wc.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true))await click(wc,'.kpdf-toolbar [data-act="side-toggle"]');await click(wc,'.kpdf-seg [data-panel="'+id+'"]')}
const SHEET=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
@page{size:A4;margin:11mm 12mm}body{font:11.2pt/1.5 sans-serif;color:#111;margin:0}
h1{font-size:18pt;margin:0 0 1mm}h2{font-size:12.4pt;margin:4mm 0 1mm;padding-bottom:.6mm;border-bottom:1px solid #999}
ul{margin:0;padding-inline-start:4.5mm}.cols{columns:2;column-gap:7mm}.box{break-inside:avoid}
.ck{display:inline-block;width:2.6mm;height:2.6mm;border:1px solid #333;margin-inline-end:1.4mm;vertical-align:-.3mm}
.fill{display:inline-block;width:55mm;border-bottom:1px solid #333;height:5mm;vertical-align:baseline}
</style></head><body><h1>مراجعة</h1><div class="cols">
<div class="box"><h2>الميزات</h2><ul><li>مدير الحافظة</li><li>استثناء مواقع</li><li>محرر اللقطات</li></ul></div>
<div class="box"><h2>إصلاحات اليوم</h2><ul><li>الحافظة تعمل</li><li>حقل العنوان أعرض</li></ul></div>
<div class="box"><h2>البيانات</h2><p>الاسم: <span class="fill"></span></p><p>التاريخ: <span class="fill"></span></p></div>
<div class="box"><h2>قائمة المراجعة</h2><ul style="list-style:none;padding:0">${Array.from({length:10},(_,i)=>'<li><span class="ck"></span>بند رقم '+(i+1)+'</li>').join('')}</ul></div>
</div></body></html>`;
const deadline=setTimeout(()=>{console.error('FAIL pdf detect fields: deadline');app.exit(1)},170000);
async function detect(file){
 const before=new Set(editors().map(e=>e.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!before.has(e.id)&&!e.isLoading()));
 nextOpen=file;await click(ed,'[data-act="open-file"]');
 await until('document',async()=>{const s=await state(ed);return s&&s.name===path.basename(file)&&s.pages.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
 await sideTab(ed,'fields');
 await click(ed,'[data-act="detect-fields"]');
 const spots=await until('spots',()=>ed.executeJavaScript(`(()=>{const s=[...document.querySelectorAll('.kpdf-spot')];return s.length?s.map(x=>{const r=x.getBoundingClientRect();return {kind:x.dataset.kind,page:Number(x.closest('.kpdf-sheet').dataset.index),x:r.left,y:r.top,w:r.width,h:r.height}}):null})()`,true),8000).catch(async e=>{
  const toast=await ed.executeJavaScript('[...document.querySelectorAll(".kpdf-toast,[role=status]")].map(x=>x.textContent).join(" | ")',true);throw Error(e.message+' toast: '+toast)});
 return {ed,spots};
}
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,900);await pause(300);
 const maker=new BrowserWindow({show:false});await maker.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(SHEET));await pause(300);
 const FILE=path.join(temp,'checklist.pdf');fs.writeFileSync(FILE,await maker.webContents.printToPDF({pageSize:'A4',printBackground:true,preferCSSPageSize:true}));maker.destroy();
 const {ed,spots}=await detect(FILE);
 const checks=spots.filter(s=>s.kind==='check'),lines=spots.filter(s=>s.kind==='line');
 assert.equal(checks.length,10,'the ten drawn squares are found: '+JSON.stringify(spots.map(s=>s.kind)));
 assert.equal(lines.length,2,'the two blank lines are found and the four heading rules are not: '+JSON.stringify(lines));
 for(const c of checks)assert(c.w>4&&c.w<40&&Math.abs(c.w-c.h)<3,'a square spot is square and box-sized: '+JSON.stringify(c));
 for(const l of lines)assert(l.w>120,'a line spot spans its line: '+JSON.stringify(l));
 console.log('OK '+LANG+': 10 squares and 2 lines found, heading rules left alone');
 if(out){await pause(300);fs.writeFileSync(path.join(out,'o13-1-'+LANG+'.png'),(await ed.capturePage()).toPNG())}
 // A press on a square ticks it there; a press on a line writes on it.
 const n0=(await state(ed)).pages[0].items;
 await click(ed,'.kpdf-sheet[data-index="0"] .kpdf-spot[data-kind="check"]');
 await until('ticked',async()=>(await state(ed)).pages[0].items===n0+1,4000);
 let st=await state(ed);assert.equal(st.pages[0].list.at(-1).type,'check','the square takes a tick');
 await click(ed,'.kpdf-sheet[data-index="0"] .kpdf-spot[data-kind="line"]');
 await until('typing on the line',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),4000);
 console.log('OK '+LANG+': a square takes a tick, a line takes text');
 if(process.env.KPDF_DETECT_FILE&&fs.existsSync(process.env.KPDF_DETECT_FILE)){
  const copy=path.join(temp,path.basename(process.env.KPDF_DETECT_FILE));fs.copyFileSync(process.env.KPDF_DETECT_FILE,copy);
  const own=await detect(copy);
  const c=own.spots.filter(s=>s.kind==='check').length,l=own.spots.filter(s=>s.kind==='line').length;
  assert(c>=10,'the owner\'s file: its ten squares are found ('+c+')');
  console.log('OK owner file '+path.basename(copy)+': '+c+' squares, '+l+' lines');
  if(out){await pause(300);fs.writeFileSync(path.join(out,'o13-1-owner-'+LANG+'.png'),(await own.ed.capturePage()).toPNG())}
 }
 console.log('PASS pdf detect fields ('+LANG+')');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL pdf detect fields:',e.message||e);clearTimeout(deadline);app.exit(1)}})();
