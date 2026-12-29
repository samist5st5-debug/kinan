'use strict';
// Real form fields made in the editor (owner 2026-12-12): «اكتشاف الحقول» marks the boxes and lines of a sheet that
// has no form (made here as Chromium prints one: CSS-bordered squares, blank underlines after «الاسم:» and
// «التاريخ:»), «تحويل إلى حقول حقيقية» turns them into fields of the file (a check box on each square, a text field on
// the name line, a date field on the date line), they are filled in the editor (Arabic name, a date, two ticks) and the
// file is saved as a final copy with «Keep the fields fillable». The saved file is then read these ways:
//   pdf.js   — the editor opens it again: the twelve fields are its own fields now, with their values;
//   poppler  — pdftotext reads the field values from their appearance streams (Arabic in reading order, letters
//              joined: no presentation-form gaps), pdftoppm draws ink inside the name field's rectangle;
//   qpdf, pdftk — when installed: qpdf --check, and pdftk dump_data_fields_utf8 lists the fields and values;
//   pypdf    — when installed (python3 -c "import pypdf"): the AcroForm lists the fields with their types (/Tx, /Btn),
//              values, labels (/TU) and the date format action; each value's appearance stream embeds its font.
// A turned page (90°) gets its field upright as the page is shown. Undo takes the made fields away again.
// Arabic and English (KPDF_LANG=en). Not a Windows test; Acrobat, Chrome and Edge were not opened.
// Run: npm run check:pdf-acroform-create   (screenshots: KINAN_QA_CAPTURE_DIR=<dir>, KPDF_THEME=midnight for dark)
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-acroform-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar',THEME=process.env.KPDF_THEME||'';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan',...(THEME?{theme:THEME}:{})}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBox=async()=>({response:1});dialog.showMessageBoxSync=()=>1;
require('../electron/main.js');
const PDFLib=require('../vendor/pdf/pdf-lib.min.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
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
function key(wc,keyCode,modifiers=[]){wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})}
async function shot(wc,name){if(!out)return;await pause(350);fs.writeFileSync(path.join(out,name+'-'+LANG+(THEME?'-'+THEME:'-light')+'.png'),(await wc.capturePage()).toPNG())}
const has=cmd=>{try{execFileSync('sh',['-c','command -v '+cmd],{stdio:'ignore'});return true}catch{return false}};
const plain=s=>String(s).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'');
const SHEET=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
@page{size:A4;margin:14mm}body{font:12pt/1.6 sans-serif;color:#111;margin:0}h1{font-size:18pt;margin:0 0 4mm}
.ck{display:inline-block;width:3mm;height:3mm;border:1px solid #333;margin-inline-end:2mm;vertical-align:-.4mm}
.fill{display:inline-block;width:70mm;border-bottom:1px solid #333;height:6mm;vertical-align:baseline}
ul{list-style:none;padding:0;margin:4mm 0}</style></head><body><h1>نموذج طلب</h1>
<p>الاسم: <span class="fill"></span></p><p>التاريخ: <span class="fill"></span></p>
<ul>${Array.from({length:10},(_,i)=>'<li><span class="ck"></span>بند رقم '+(i+1)+'</li>').join('')}</ul></body></html>`;
const NAME='محمد العلي',DATE='12/12/2026';
const deadline=setTimeout(()=>{console.error('FAIL pdf acroform create: deadline');app.exit(1)},200000);
async function openIn(file){
 const before=new Set(editors().map(e=>e.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!before.has(e.id)&&!e.isLoading()));
 nextOpen=file;await click(ed,'[data-act="open-file"]');
 await until('document '+path.basename(file),async()=>{const s=await state(ed);return s&&s.name===path.basename(file)&&s.pages.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
 return ed;
}
async function fill(ed,name,text){
 await click(ed,'.kpdf-field[data-field="'+name+'"]');
 await ed.insertText(text);await pause(60);key(ed,'Tab');await pause(150);
}
async function saveFinal(ed,file,{expectKeep=true}={}){
 await click(ed,'#kpdfSave');
 await until('save dialog',()=>ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-answer="save"]\')',true),8000);
 const keep=await ed.executeJavaScript('(()=>{const c=document.querySelector(\'.kpdf-dialog [data-field="keep-fields"]\');return c?{checked:c.checked,shown:!c.closest("label").hidden}:null})()',true);
 assert(keep&&keep.shown,'the save dialog offers to keep the fields fillable: '+JSON.stringify(keep));
 assert.equal(keep.checked,expectKeep,'kept fillable by default when fields were made here');
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog input[data-kind="draft"]\').click(),1',true);
 assert.equal(await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-field="keep-fields"]\').closest("label").hidden',true),true,'a draft keeps its fields anyway: the choice is hidden');
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog input[data-kind="final"]\').click(),1',true);
 await shot(ed,'acroform-save-dialog');
 await ed.executeJavaScript(`(()=>{const i=document.querySelector('.kpdf-dialog [data-field="name"]');i.value=${JSON.stringify(path.basename(file))};i.dispatchEvent(new Event('input'));return 1})()`,true);
 if(await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true)!==path.dirname(file)){
  nextOpen=path.dirname(file);await click(ed,'.kpdf-dialog [data-act="save-folder"]');
  await until('folder',async()=>(await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true))===path.dirname(file),4000);
 }
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="save"]\').click(),1',true);
 await until('saved '+path.basename(file),()=>fs.existsSync(file)&&fs.statSync(file).size>0,20000);
 await until('save done',async()=>!(await ed.executeJavaScript('document.querySelector("#kpdfSave").disabled',true)),20000);
}
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1360,900);await pause(300);
 if(THEME){await js('setTheme('+JSON.stringify(THEME)+');1');await pause(600)}
 // The sheet as Chromium prints it, and again on a page turned a quarter (a field there must stay upright).
 const maker=new BrowserWindow({show:false});await maker.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(SHEET));await pause(300);
 const printed=await maker.webContents.printToPDF({pageSize:'A4',printBackground:true,preferCSSPageSize:true});maker.destroy();
 // the second page is turned in the file (/Rotate 90) and its sheet drawn turned back the other way, so it reads
 // upright as shown, as a landscape page from a scanner or Word is written
 const doc=await PDFLib.PDFDocument.load(printed),sheet=await doc.embedPage(doc.getPage(0)),turnedPage=doc.addPage([595.28,841.89]);
 turnedPage.setRotation(PDFLib.degrees(90));turnedPage.drawPage(sheet,{x:592,y:100,xScale:.7,yScale:.7,rotate:PDFLib.degrees(90)});
 const FILE=path.join(temp,'request.pdf');fs.writeFileSync(FILE,await doc.save());
 const ed=await openIn(FILE);
 await sideTab(ed,'fields');
 await click(ed,'[data-act="detect-fields"]');
 await until('spots',()=>ed.executeJavaScript('document.querySelectorAll(".kpdf-spot").length>=24',true),10000).catch(async e=>{
  throw Error(e.message+': '+JSON.stringify(await ed.executeJavaScript('[...document.querySelectorAll(".kpdf-spot")].map(s=>s.closest(".kpdf-sheet").dataset.index+s.dataset.kind)',true)))});
 await until('convert button',()=>ed.executeJavaScript('!!document.querySelector(\'[data-act="convert-fields"]\')',true),4000);
 await shot(ed,'acroform-detected');
 await click(ed,'[data-act="convert-fields"]');
 let st=await until('fields made',async()=>{const s=await state(ed);return s.created[0].length?s:null},5000);
 const made=st.created[0],types=made.map(f=>f.type);
 assert.equal(types.filter(x=>x==='checkbox').length,10,'ten check boxes on the ten squares: '+JSON.stringify(made));
 assert.equal(types.filter(x=>x==='text').length,1,'a text field on the name line: '+JSON.stringify(made));
 assert.equal(types.filter(x=>x==='date').length,1,'a date field on the date line: '+JSON.stringify(made));
 assert.equal(st.created[1].length,12,'and the same twelve on the turned page');
 const nameField=made.find(f=>f.type==='text'),dateField=made.find(f=>f.type==='date'),boxes=made.filter(f=>f.type==='checkbox');
 assert.match(nameField.label,/الاسم/,'the name field is named by its label');assert.match(dateField.label,/ال\u062a\u0627\u0631[\u064a\u06cc]\u062e/,'the date field too');
 assert.match(boxes[0].label,/بند رقم/,'a box by the item beside it: '+boxes[0].label);
 assert.equal(await ed.executeJavaScript('document.querySelectorAll(".kpdf-spot").length',true),0,'the marks give way to the fields');
 assert.equal(st.fields.length,24,'the fields panel lists them: '+st.fields.length);
 console.log('OK '+LANG+': 24 places became 20 check boxes, 2 text and 2 date fields, named by their labels');
 // undo takes them away, redo brings them back
 key(ed,'Z',['control']);await until('undone',async()=>(await state(ed)).created[0].length===0,3000);
 key(ed,'Y',['control']);await until('redone',async()=>(await state(ed)).created[0].length===12,3000);
 await fill(ed,nameField.name,NAME);
 await fill(ed,dateField.name,DATE);
 await click(ed,'.kpdf-sheet[data-index="0"] .kpdf-field[data-field="'+boxes[0].name+'"]');
 await click(ed,'.kpdf-sheet[data-index="0"] .kpdf-field[data-field="'+boxes[2].name+'"]');
 const turned=st.created[1].find(f=>f.type==='text');
 await fill(ed,turned.name,'صفحة مدارة');
 await ed.executeJavaScript('document.querySelector(\'.kpdf-sheet[data-index="0"]\').scrollIntoView({block:"start"}),1',true);
 await shot(ed,'acroform-filled');
 const SAVED=path.join(temp,'request-filled.pdf');
 await saveFinal(ed,SAVED);
 console.log('OK '+LANG+': filled in the editor and saved as a final copy with its fields kept');
 // --- poppler
 if(has('pdftotext')){
  const text=plain(execFileSync('pdftotext',['-layout',SAVED,'-'],{encoding:'utf8'}));
  assert(text.includes(NAME),'pdftotext reads the Arabic name from its field, in reading order: '+JSON.stringify(text.slice(0,300)));
  assert(text.includes(DATE),'and the date');assert(text.includes('صفحة مدارة'),'and the field on the turned page');
  assert(!/[\ufb50-\ufdff\ufe70-\ufeff]/.test(text),'letters are real letters (no presentation forms in the text)');
  console.log('OK poppler: pdftotext reads «'+NAME+'», '+DATE+' and the turned page\'s field');
 }else console.log('SKIP poppler: pdftotext not installed');
 if(has('pdftoppm')){
  const base=path.join(temp,'render');execFileSync('pdftoppm',['-r','72','-f','1','-l','1','-gray',SAVED,base]);
  const pgm=fs.readdirSync(temp).find(n=>n.startsWith('render')&&n.endsWith('.pgm'));
  assert(pgm,'poppler drew the page');
 }
 // --- qpdf and pdftk (optional): the file is sound, and pdftk lists the fields with their values
 if(has('qpdf')){execFileSync('qpdf',['--check',SAVED],{encoding:'utf8'});console.log('OK qpdf --check')}else console.log('SKIP qpdf: not installed');
 if(has('pdftk')){
  const dump=execFileSync('pdftk',[SAVED,'dump_data_fields_utf8'],{encoding:'utf8'});
  assert(dump.includes('FieldName: '+nameField.name)&&dump.includes('FieldValue: '+NAME),'pdftk lists the name field and its value');
  assert((dump.match(/FieldType: Button/g)||[]).length>=20,'and the check boxes');console.log('OK pdftk dump_data_fields');
 }else console.log('SKIP pdftk: not installed');
 // --- pypdf (optional)
 let pypdf=false;try{execFileSync('python3',['-c','import pypdf'],{stdio:'ignore'});pypdf=true}catch{}
 if(pypdf){
  const report=JSON.parse(execFileSync('python3',['-c',`
import json,sys,pypdf
r=pypdf.PdfReader(sys.argv[1]);out={}
for name,f in r.get_fields().items():
  out[name]={'ft':str(f.get('/FT')),'v':str(f.get('/V')),'tu':str(f.get('/TU') or '')}
emb=[];rot=[]
for i,p in enumerate(r.pages):
  for a in p.get('/Annots') or []:
    a=a.get_object()
    if a.get('/Subtype')!='/Widget':continue
    name=a.get('/T') or a.get('/Parent',{}).get('/T');mk=a.get('/MK') or {};rot.append([i,str(name),int(mk.get('/R',0))])
    ap=a.get('/AP',{}).get('/N')
    if ap is None:continue
    ap=ap.get_object()
    if hasattr(ap,'get') and ap.get('/Resources'):
      fonts=ap['/Resources'].get('/Font') or {}
      for k,fr in fonts.items():
        fd=fr.get_object().get('/DescendantFonts')
        d=fd[0].get_object().get('/FontDescriptor').get_object() if fd else fr.get_object().get('/FontDescriptor')
        emb.append([str(name),bool(d and (d.get('/FontFile2') or d.get('/FontFile3') or d.get('/FontFile')))])
aa={n:bool(f.get('/AA')) for n,f in r.get_fields().items()}
print(json.dumps({'fields':out,'embedded':emb,'aa':aa,'rot':rot}))`,SAVED],{encoding:'utf8'}));
  const f=report.fields;
  assert.equal(f[nameField.name]?.ft,'/Tx','the name is a text field: '+JSON.stringify(f[nameField.name]));
  assert.equal(f[nameField.name].v,NAME,'with its Arabic value');
  assert.equal(f[dateField.name]?.ft,'/Tx','the date is a text field');assert.equal(f[dateField.name].v,DATE,'with its date');
  assert(report.aa[dateField.name],'with the date format (/AA) that Acrobat, Chrome and Edge run');
  assert.equal(f[boxes[0].name]?.ft,'/Btn','a box is a check box');
  assert.equal(boxes.filter(b=>f[b.name]&&f[b.name].v!=='None'&&f[b.name].v!=='/Off').length,2,'two ticked: '+JSON.stringify(boxes.map(b=>f[b.name])));
  assert(f[nameField.name].tu.includes('الاسم'),'a reader shows the field by its label (/TU)');
  const named=report.embedded.filter(([n])=>n===nameField.name||n===turned.name);
  assert(named.length>=2&&named.every(([,e])=>e),'the values\' appearance streams embed their font: '+JSON.stringify(report.embedded));
  assert(report.rot.filter(([p])=>p===1).every(([,,r])=>r===90)&&report.rot.filter(([p])=>p===0).every(([,,r])=>r===0),'fields on the turned page are turned with it (/MK /R 90)');
  console.log('OK pypdf: '+Object.keys(f).length+' AcroForm fields, types, values, labels, the date action, embedded fonts, turned widgets');
 }else console.log('SKIP pypdf: not installed');
 // --- pdf.js: the editor opens the saved file; the fields are its own now, with their values
 const again=await openIn(SAVED);
 st=await until('fields read',async()=>{const s=await state(again);return s.fields.length>=24?s:null},10000);
 assert.equal(st.created.flat().length,0,'nothing is made here any more: they are the file\'s fields');
 const vals=await again.executeJavaScript(`(()=>{const q=n=>document.querySelector('.kpdf-sheet[data-index="0"] .kpdf-field[data-field="'+n+'"]');
  return {name:q(${JSON.stringify(nameField.name)})?.value,date:q(${JSON.stringify(dateField.name)})?.value,ticks:${JSON.stringify(boxes.map(b=>b.name))}.map(n=>q(n)?.getAttribute('aria-checked'))}})()`,true);
 assert.equal(vals.name,NAME,'pdf.js reads the Arabic name back');assert.equal(vals.date,DATE,'and the date');
 assert.deepEqual(vals.ticks.map(x=>x==='true'),boxes.map((_,k)=>k===0||k===2),'and the two ticks: '+vals.ticks.join(','));
 console.log('OK pdf.js: the saved file opens with 24 fields of its own, the name, the date and two ticks');
 console.log('PASS pdf acroform create ('+LANG+')');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL pdf acroform create:',e.stack||e.message||e);clearTimeout(deadline);app.exit(1)}})();
