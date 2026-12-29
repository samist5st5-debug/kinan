'use strict';
// PDF editor in a real Electron (npm run check:pdf-editor; owner 2026-12-08, docs/design/pdf-editor/PROPOSAL.ar.md).
// KINAN itself is started (electron/main.js) with a throwaway profile; the open and save dialogs and the close prompt
// are stubbed, the network is cut (one local http server on 127.0.0.1 only). Checked, with the editor's own buttons
// and real pointer and key events:
//   1. open: from the device (the open dialog), from a Downloads entry, from a local http link; the tab shows the
//      file name and the address bar the file's path or address, never the token;
//   2. form.pdf: AcroForm text fields, a check box, a radio button and a list filled with mixed Arabic, English and
//      digits; a ✓ mark;
//   3. plain.pdf (no fields): free text boxes «الاسم», «سامي محفوظ سالم 047585758», «اسم الشركة Kinan Tech للتقنية»,
//      one dragged to a new place; ✓, ✗ and a rectangle; a page deleted, a page turned, pages reordered;
//   4. a selection translated through the browser's own translator (on this device);
//   5. a region captured with the capture add-on while the PDF tab is in front;
//   6. «Download a copy» (a new file) and «Save» over the same file; both reopened in the editor and read back
//      with pdftotext / pdffonts / pdfinfo: values, text order, marks, page count, order and rotation, fonts;
//   7. a locked file opens read-only after its password; the unsaved-changes prompt fires before a tab closes;
//   8. the shell: the Settings › Add-ons card and its switch, the toolbar icon, Ctrl+Shift+F and its conflict check,
//      Downloads «تحرير» on a PDF row, «افتح في المحرّر» over Chromium's viewer (which stays the default).
// Not a Windows test: nothing here was run on Windows.
const {app,BrowserWindow,dialog,webContents,nativeImage}=require('electron');
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-editor-'));
const profile=path.join(temp,'profile'),downloads=path.join(temp,'downloads'),work=path.join(temp,'files');
for(const d of [profile,downloads,work])fs.mkdirSync(d,{recursive:true});
app.setPath('userData',profile);app.setPath('downloads',downloads);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar';
const DOWNLOADED=path.join(downloads,'تقرير-التنزيل.pdf');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan',captureAfter:'save',
 downloads:[{id:'pdf-download-1',filename:path.basename(DOWNLOADED),status:'completed',total:1,received:1,path:DOWNLOADED,at:Date.now(),url:'http://127.0.0.1/report.pdf',mime:'application/pdf'}]}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
// ---- stubbed dialogs: what the person would pick, and a record of every prompt
const dialogs={open:[],save:[],prompts:[]};
let nextOpen=null,nextSave=null,promptAnswer=2;
dialog.showOpenDialog=async(_w,options)=>{dialogs.open.push(options);const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showSaveDialog=async(_w,options)=>{dialogs.save.push(options);const f=nextSave;nextSave=null;return f?{canceled:false,filePath:f}:{canceled:true}};
dialog.showMessageBoxSync=(_w,options)=>{dialogs.prompts.push(options);return promptAnswer};
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');

const NAME='سامي محفوظ سالم 047585758',COMPANY='اسم الشركة Kinan Tech للتقنية',LABEL='الاسم';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win,passed=0;
const ok=label=>{passed++;console.log('  ok   '+label)};
const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=20000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(error){last=error}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const deadline=setTimeout(()=>{console.error('FAIL pdf editor runtime: deadline');app.exit(1)},420000);
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const have=tool=>{try{execFileSync(tool,['-v'],{stdio:'pipe'});return true}catch(e){return e.code!=='ENOENT'}};
// pdftotext wraps right-to-left runs in direction marks (U+202A-U+202E); they are not text.
const marks=v=>String(v).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'');
const squash=v=>marks(v).normalize('NFKC').replace(/\s+/g,'');
// ---- real input into the editor view
async function rectOf(wc,selector,ms){
 return until('element '+selector,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),ms||8000);
}
function mouse(wc,type,x,y,extra={}){wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra})}
async function clickAt(wc,x,y){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y);await pause(30);mouse(wc,'mouseUp',x,y);await pause(120)}
async function click(wc,selector,dx=.5,dy=.5){const r=await rectOf(wc,selector);await clickAt(wc,r.x+r.w*dx,r.y+r.h*dy);return r}
// The side panel is closed when a file opens (PDF24 layout, Sami 2026-12-12): its switch in the top bar opens it, then the tab.
async function sideTab(wc,id){if(await wc.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true))await click(wc,'.kpdf-toolbar [data-act="side-toggle"]');await click(wc,'.kpdf-seg [data-panel="'+id+'"]')}
async function drag(wc,from,to,steps=8){
 mouse(wc,'mouseMove',from.x,from.y);mouse(wc,'mouseDown',from.x,from.y);await pause(40);
 for(let i=1;i<=steps;i++){mouse(wc,'mouseMove',from.x+(to.x-from.x)*i/steps,from.y+(to.y-from.y)*i/steps,{modifiers:['leftbuttondown']});await pause(25)}
 mouse(wc,'mouseUp',to.x,to.y);await pause(150);
}
function key(wc,keyCode,modifiers=[]){wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})}
async function type(wc,text){wc.focus();await wc.insertText(text);await pause(80)}
// A point on page `index` given in PDF points from its top-left at the current zoom.
async function pagePoint(wc,index,x,y){
 return wc.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${index}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
  let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();
  main.scrollTop+=r.top+${y}*z-(m.top+main.clientHeight/2);main.scrollLeft+=r.left+${x}*z-(m.left+main.clientWidth/2);
  r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z}})()`,true);
}
async function addText(wc,page,x,y,text){
 await click(wc,'.kpdf-rail [data-tool="text"]');
 const p=await pagePoint(wc,page,x,y);await clickAt(wc,p.x,p.y);
 await until('text box open',()=>wc.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),5000);
 await type(wc,text);key(wc,'Escape');await pause(150);
}
// A tool: its own button when the bar shows it (a group's button is its last tool), else from its group's list.
async function pickTool(wc,name){
 const where=await wc.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click(wc,'.kpdf-rail [data-tool="'+name+'"]');
 // the group's list; opened again if a press elsewhere closed it before the tool was picked
 else for(let k=0;;k++){await click(wc,'[data-group-more="'+where+'"]');try{const r=await rectOf(wc,'.kpdf-menu [data-tool="'+name+'"]',3000);await clickAt(wc,r.x+r.w/2,r.y+r.h/2);break}catch(error){if(k>=2)throw error}}
}
// KINAN's own save dialog (the same helper as pdf-editor-features-runtime.js).
async function fillSaveDialog(ed,{file=null,kind=null,original=false,answer='replace'}={}){
 await until('save dialog',()=>ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-answer="save"]\')',true),8000);
 if(original)await ed.executeJavaScript('(()=>{const c=document.querySelector(\'.kpdf-dialog [data-field="same"]\');if(!c.checked){c.checked=true;c.dispatchEvent(new Event("change"))}return 1})()',true);
 else{
  await ed.executeJavaScript(`(()=>{const i=document.querySelector('.kpdf-dialog [data-field="name"]');i.value=${JSON.stringify(path.basename(file))};i.dispatchEvent(new Event('input'));return 1})()`,true);
  const shown=await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true);
  if(shown!==path.dirname(file)){nextOpen=path.dirname(file);await click(ed,'.kpdf-dialog [data-act="save-folder"]');
   await until('folder '+path.dirname(file),async()=>(await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true))===path.dirname(file),4000)}
 }
 if(kind)await ed.executeJavaScript(`document.querySelector('.kpdf-dialog input[data-kind="${kind}"]').click(),1`,true);
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="save"]\').click(),1',true);
 await pause(250);
 if(await ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="replace"],.kpdf-dialog[data-dialog="exists"]\')',true))
  await ed.executeJavaScript(`document.querySelector('.kpdf-dialog [data-answer="${answer}"].kpdf-btn').click(),1`,true);
}
async function addMark(wc,tool,page,x,y){await pickTool(wc,tool);const p=await pagePoint(wc,page,x,y);await clickAt(wc,p.x,p.y)}
async function openEditorTab(){
 const before=new Set(editors().map(w=>w.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the shell opens an empty editor tab');
 return until('editor view',()=>editors().find(w=>!before.has(w.id)&&!w.isLoading()));
}
async function loaded(wc,name){return until('document '+name,async()=>{const s=await state(wc);return s&&s.name===name&&s.pages.length&&!(await wc.executeJavaScript('!document.querySelector(".kpdf-sheet canvas")',true))?s:null},20000)}
const activeTab=()=>js('(()=>{const t=browser.tabs.find(x=>x.id===browser.activeId);return t&&{id:t.id,title:t.title,url:t.url,pdfEditor:t.pdfEditor,pdfSource:t.pdfSource,pdfDirty:t.pdfDirty}})()');
// The start page (Sami's design 2026-12-12): a tool that is neither a tile nor a drop-zone button is in «All tools».
async function startTool(wc,act){
 if(await wc.executeJavaScript('!!document.querySelector(\'.kpdf-home [data-act="'+act+'"]\')',true)){await click(wc,'.kpdf-home [data-act="'+act+'"]');return}
 await click(wc,'[data-act="tile-all"]');await until('all tools',()=>wc.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="all-tools"]\')',true),5000);
 await click(wc,'.kpdf-dialog[data-dialog="all-tools"] [data-act="'+act+'"]');
}
async function openByDialog(wc,file){nextOpen=file;await click(wc,'[data-act="open-file"]');return loaded(wc,path.basename(file))}
function pageTexts(file){return execFileSync('pdftotext',[file,'-'],{encoding:'utf8'}).split('\f')}
function pdfinfo(file,extra=[]){return execFileSync('pdfinfo',[...extra,file],{encoding:'utf8'})}
function rotations(file,n){const out=pdfinfo(file,['-f','1','-l',String(n)]);return [...out.matchAll(/Page\s+\d+ rot:\s+(\d+)/g)].map(m=>Number(m[1]))}

(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 const FORM=path.join(work,'نموذج.pdf'),PLAIN=path.join(work,'plain.pdf'),LOCKED=path.join(work,'locked.pdf');
 fs.copyFileSync(fx.form,FORM);fs.copyFileSync(fx.plain,PLAIN);fs.copyFileSync(fx.locked,LOCKED);fs.copyFileSync(fx.plain,DOWNLOADED);
 const server=http.createServer((req,res)=>{if(req.url==='/files/report.pdf'){res.writeHead(200,{'content-type':'application/pdf'});res.end(fs.readFileSync(fx.plain))}else{res.writeHead(404);res.end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const LINK='http://127.0.0.1:'+server.address().port+'/files/report.pdf';
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1440,900);await pause(300);

 // 1. Opening -------------------------------------------------------------------------------------------------
 let ed=await openEditorTab();
 let tab=await until('editor tab',async()=>{const t=await activeTab();return t?.pdfEditor?t:null});
 assert.match(tab.url,/^kinan:\/\/pdf/,'the tab is the editor');
 let s=await openByDialog(ed,FORM);
 assert.equal(dialogs.open.length,1,'the open dialog was asked');
 assert.deepEqual(s.fields.sort(),['agree','city','company','current','full_name','kind','notes','phone','savings'].sort(),'the AcroForm fields were read');
 tab=await until('tab named after the file',async()=>{const t=await activeTab();return t.title===path.basename(FORM)?t:null});
 assert.equal(tab.pdfSource,FORM,'the tab knows the file it shows');
 ok('opened from the device: «'+tab.title+'», '+s.pages.length+' pages, '+s.fields.length+' fields');
 {const shown=await until('address shows the file',async()=>{const v=await js('document.querySelector("#address").value');return v===FORM?v:null},5000);
  assert(!/doc=/.test(shown),'the address bar never shows the token');
  assert(await js('document.querySelector("#tabs").innerHTML.includes("M13 3v6h6")'),'the tab carries the editor icon');
  ok('address bar shows «'+shown+'» (not the token); the tab has the editor icon')}
 // Layout: the page view runs the page radius past the window's bottom edge, so the editor keeps its status bar
 // above that strip (--kpdf-overhang), also after a resize; a Latin field name sits at the start of an Arabic row.
 {const overhangOf=()=>{const v=win.contentView.children.find(c=>c.webContents===ed),b=v.getBounds(),h=win.getContentSize()[1];return Math.max(0,(b.y+b.height-h)/ed.getZoomFactor())};
  const statusFits=async()=>{const want=overhangOf();const r=await ed.executeJavaScript('(()=>{const r=document.querySelector(".kpdf-status").getBoundingClientRect();return {bottom:r.bottom,height:innerHeight}})()',true);
   return r.bottom<=r.height-want+0.5?{...r,want}:null};
  const first=await until('the status bar above the strip under the window edge',statusFits,5000);
  win.setSize(1200,780);
  const resized=await until('the status bar above the strip after a resize',async()=>{const v=await statusFits();return v&&v.height!==first.height?v:null},5000);
  win.setSize(1440,900);await until('back to the first size',async()=>{const v=await statusFits();return v&&v.height===first.height?v:null},5000);
  const row=await ed.executeJavaScript(`(()=>{const name=document.querySelector('.kpdf-frow[data-field="full_name"] .kpdf-frow-name'),b=name&&name.querySelector('bdi');if(!b)return null;
   const n=name.getBoundingClientRect(),r=b.getBoundingClientRect(),dir=getComputedStyle(name).direction;return {text:b.textContent,dir,start:dir==='rtl'?n.right-r.right:r.left-n.left}})()`,true);
  assert(row&&row.dir===(LANG==='en'?'ltr':'rtl')&&Math.abs(row.start)<2,'the field name «full_name» is isolated (bdi) and starts at the row\'s start: '+JSON.stringify(row));
  ok('status bar inside the window (overhang '+first.want+' px, '+resized.want+' px after a resize); «'+row.text+'» starts at the row\'s start')}

 // 2. Fill the form ---------------------------------------------------------------------------------------------
 const fill=async(name,text)=>{await click(ed,'.kpdf-field[data-field="'+name+'"]');await type(ed,text);key(ed,'Tab');await pause(120)};
 await fill('full_name',NAME);await fill('company',COMPANY);await fill('phone','047585758');
 await click(ed,'.kpdf-field[data-field="savings"]');
 await click(ed,'.kpdf-field[data-field="kind"][data-export="business"]');
 await ed.executeJavaScript(`(()=>{const el=document.querySelector('.kpdf-field[data-field="city"]');el.value='جدة';el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`,true);
 s=await state(ed);
 assert.equal(s.values.full_name,NAME);assert.equal(s.values.company,COMPANY);assert.equal(s.values.phone,'047585758');
 assert.equal(s.values.savings,true);assert.equal(s.values.current,false);assert.equal(s.values.kind,'business');assert.equal(s.values.city,'جدة');
 assert.equal(s.dirty,true,'the editor counts the changes');
 await until('the shell shows unsaved',async()=>(await activeTab()).pdfDirty===true,5000);
 await addMark(ed,'check',0,70,520);
 s=await state(ed);assert.equal(s.pages[0].list.filter(i=>i.type==='check').length,1,'a ✓ on page 1');
 ok('AcroForm filled with mixed text (name, company, phone), check box, radio and list; a ✓ added; unsaved shown in the tab');

 // 6a. Save over the same file and a new copy of the form
 const FORM_COPY=path.join(work,'نموذج-نسخة.pdf');
 // KINAN's save dialog: a new name is offered; the original is replaced only with «same name» and the editor's own
 // «Replace» («Cancel» there leaves it); a copy elsewhere never touches it; Ctrl+S then writes that copy again.
 const formBefore=fs.statSync(FORM).mtimeMs,savesBefore=dialogs.save.length;
 await click(ed,'#kpdfSave');
 const offered=await until('save dialog',()=>ed.executeJavaScript('document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-field="name"]\')?.value',true),5000);
 // PDF24's name_edited.pdf since 8d0ac3de (name_معدّل.pdf in Arabic)
 assert(/_(معدّل|edited)\.pdf$/.test(offered)&&offered.startsWith(path.basename(FORM,'.pdf')),'a new name is offered: '+offered);
 await fillSaveDialog(ed,{original:true,kind:'draft',answer:'cancel'});await pause(300);
 assert.equal(fs.statSync(FORM).mtimeMs,formBefore,'«Cancel» at «Replace?» leaves the original');
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="cancel"].kpdf-btn\')?.click(),1',true);await pause(200);
 await click(ed,'#kpdfSave');await fillSaveDialog(ed,{original:true,kind:'draft'});
 await until('saved over the file',async()=>fs.statSync(FORM).mtimeMs!==formBefore&&!(await state(ed)).dirty,15000);
 const formAfter=fs.statSync(FORM).mtimeMs;
 await addMark(ed,'cross',0,300,640);
 await click(ed,'#kpdfSave');await fillSaveDialog(ed,{file:FORM_COPY,kind:'draft'});
 await until('copy written',()=>fs.existsSync(FORM_COPY),15000);
 const copyAt=fs.statSync(FORM_COPY).mtimeMs;await addMark(ed,'dot',0,340,640);
 key(ed,'S',['control']);await until('Ctrl+S writes the same copy',async()=>fs.statSync(FORM_COPY).mtimeMs!==copyAt&&!(await state(ed)).dirty,15000);
 assert.equal(fs.statSync(FORM).mtimeMs,formAfter,'the copies never touched the original');
 assert.equal(dialogs.save.length,savesBefore,'no Windows save dialog');
 assert.equal(fs.readdirSync(work).filter(f=>f.endsWith('.kinan-tmp')).length,0,'no temporary file left beside it');
 ok('save dialog offered «'+offered+'»; «same name» replaced the original only after «Replace»; a copy and Ctrl+S never touched it');

 // 1b. From Downloads: the editor's own list of PDFs in Downloads ------------------------------------------------
 ed=await openEditorTab();
 // the files this editor opened this session come first (r-…), then the downloads
 const recent=await until('recent downloads listed',()=>ed.executeJavaScript('document.querySelectorAll(\'#kpdfRecent [data-download]:not([data-download^="r-"])\').length',true),8000);
 assert.equal(recent,1,'the one PDF download is listed');
 await click(ed,'#kpdfRecent [data-download="pdf-download-1"]');
 s=await loaded(ed,path.basename(DOWNLOADED));
 assert.equal(s.fields.length,0,'plain.pdf has no fields');
 ok('opened from a Downloads entry: «'+s.name+'»');

 // 3. Free text, drag, marks, shape, pages on the downloaded plain file
 await addText(ed,0,300,300,LABEL);
 await addText(ed,0,200,340,NAME);
 await addText(ed,0,150,380,COMPANY);
 s=await state(ed);
 assert.deepEqual(s.pages[0].list.filter(i=>i.type==='text').map(i=>i.text),[LABEL,NAME,COMPANY],'three text boxes with the typed text');
 await click(ed,'.kpdf-rail [data-tool="select"]');
 const before=s.pages[0].list[0];
 const box=await rectOf(ed,'.kpdf-item[data-page="0"][data-item="0"]');
 const z=s.zoom*96/72;
 await drag(ed,{x:box.x+box.w/2,y:box.y+box.h/2},{x:box.x+box.w/2-60*z,y:box.y+box.h/2+150*z});
 s=await state(ed);
 const moved=s.pages[0].list[0];
 assert(Math.abs(moved.x-(before.x-60))<=3&&Math.abs(moved.y-(before.y+150))<=3,'the text box moved by the drag: '+JSON.stringify({before,moved}));
 // The format bar's font list shows the whole family name, a Latin one written left to right.
 {const fit=await until('format bar font list',()=>ed.executeJavaScript(`(()=>{const sel=document.querySelector('#kpdfProps select[data-act="font"]');if(!sel||!sel.selectedOptions[0])return null;
   const cs=getComputedStyle(sel),c=document.createElement('canvas').getContext('2d');c.font=cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;const name=sel.selectedOptions[0].text;
   return {name,need:Math.ceil(c.measureText(name).width+parseFloat(cs.paddingLeft)+parseFloat(cs.paddingRight)+14),have:sel.clientWidth,dir:cs.direction,latin:!/[\\u0600-\\u06ff]/.test(name)}})()`,true),5000);
  assert(fit.have>=fit.need&&(!fit.latin||fit.dir==='ltr'),'the font list shows the whole name: '+JSON.stringify(fit))}
 key(ed,'Escape');
 await addMark(ed,'check',0,80,600);await addMark(ed,'cross',0,130,600);
 await pickTool(ed,'rect');
 {const a=await pagePoint(ed,0,200,620),zz=(await state(ed)).zoom*96/72;await drag(ed,a,{x:a.x+120*zz,y:a.y+60*zz})}
 s=await state(ed);
 assert.deepEqual(s.pages[0].list.map(i=>i.type),['text','text','text','check','cross','rect'],'text, ✓, ✗ and a rectangle on page 1');
 {const r=s.pages[0].list[5];assert(Math.abs(r.x-200)<=3&&Math.abs(r.y-620)<=3,'the rectangle starts where the drag began: '+JSON.stringify(r))}
 ok('free text boxes typed (Arabic, digits, English), one dragged by '+Math.round(moved.x-before.x)+','+Math.round(moved.y-before.y)+' pt; ✓ ✗ and a rectangle added');
 // Pages: delete page 2, turn the last, move it first.
 await sideTab(ed,'pages');
 await click(ed,'.kpdf-thumb[data-index="1"]');
 await click(ed,'[data-act="delete-pages"]');
 s=await until('page deleted',async()=>{const v=await state(ed);return v.pages.length===2?v:null},5000);
 await click(ed,'.kpdf-thumb[data-index="1"]');
 await click(ed,'.kpdf-pages-tools [data-act="rotate"]');
 // a real mouse drag of the card (pointer events since the PDF24 thumbnails, scripts/pdf-thumbs-runtime.js)
 {const r=await ed.executeJavaScript(`(()=>{document.querySelector('#kpdfThumbs').scrollTop=0;const q=k=>{const r=document.querySelector('.kpdf-thumb[data-index="'+k+'"]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top,h:r.height}};return [q(1),q(0)]})()`,true);
  const x=Math.round(r[0].x),y0=Math.round(r[0].y+r[0].h/2),y1=Math.round(r[1].y+r[1].h*0.2);
  ed.sendInputEvent({type:'mouseMove',x,y:y0});ed.sendInputEvent({type:'mouseDown',x,y:y0,button:'left',clickCount:1});await pause(60);
  for(let i=1;i<=10;i++){ed.sendInputEvent({type:'mouseMove',x,y:Math.round(y0+(y1-y0)*i/10),modifiers:['leftbuttondown']});await pause(30)}
  ed.sendInputEvent({type:'mouseUp',x,y:y1,button:'left',clickCount:1});await pause(300)}
 s=await state(ed);
 assert.deepEqual(s.pages.map(p=>[p.src,p.rot]),[[2,90],[0,0]],'page 3 turned and moved first, page 2 gone');
 ok('pages: one deleted, one turned 90°, reordered by dragging its thumbnail');

 // 4. Translate a selection -------------------------------------------------------------------------------------
 await sideTab(ed,'text');
 await ed.executeJavaScript(`(()=>{const span=[...document.querySelectorAll('.kpdf-sheet[data-index="1"] .textLayer span')].find(s=>s.textContent.includes('نموذج'));if(!span)return false;
  const r=document.createRange();r.selectNodeContents(span);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);return sel.toString()})()`,true).then(v=>assert(v,'a line of the page selected'));
 await sideTab(ed,'translate');await click(ed,'[data-act="translate-selection"]');
 const tr=await until('translation',async()=>{const v=(await state(ed)).translation;return v&&(v.text||v.message)?v:null},90000);
 assert(tr.text&&/[A-Za-z]{3,}/.test(tr.text)&&!/[\u0600-\u06ff]/.test(tr.text),'translated to English on this device: '+JSON.stringify(tr));
 ok('selection translated by the browser\'s translator: «'+tr.text.slice(0,60)+'»');

 // 5. Capture a region with the capture add-on from the PDF tab ---------------------------------------------------
 const shotsBefore=fs.existsSync(path.join(downloads,'KINAN Screenshots'))?fs.readdirSync(path.join(downloads,'KINAN Screenshots')).length:0;
 const cap=await js('kinan.captureScreenshot({mode:"region",rect:{x:300,y:120,width:420,height:300}})');
 assert.equal(cap.ok,true,'capture from the PDF tab: '+JSON.stringify(cap));
 const shot=path.join(downloads,'KINAN Screenshots',cap.files[0]);
 const img=nativeImage.createFromPath(shot),bmp=img.toBitmap(),size=img.getSize();
 const colours=new Set();for(let i=0;i<bmp.length;i+=4*97)colours.add(bmp[i]+','+bmp[i+1]+','+bmp[i+2]);
 assert(size.width>=400&&colours.size>4,'the picture shows the editor (not blank): '+size.width+'x'+size.height+', '+colours.size+' colours');
 assert.equal(fs.readdirSync(path.join(downloads,'KINAN Screenshots')).length,shotsBefore+1);
 ok('capture add-on took a '+size.width+'×'+size.height+' region of the PDF tab ('+cap.files[0]+')');

 // 6b. Save as a new copy (download), then over the same file
 const PLAIN_COPY=path.join(work,'plain-copy.pdf');
 const dlBefore=fs.statSync(DOWNLOADED).mtimeMs;
 await click(ed,'#kpdfSave');await fillSaveDialog(ed,{original:true,kind:'draft'});
 await until('downloaded file saved',async()=>fs.statSync(DOWNLOADED).mtimeMs!==dlBefore&&!(await state(ed)).dirty,15000);
 const dlAfter=fs.statSync(DOWNLOADED).mtimeMs;
 await click(ed,'#kpdfSave');await fillSaveDialog(ed,{file:PLAIN_COPY,kind:'final'});
 await until('plain copy written',()=>fs.existsSync(PLAIN_COPY),15000);
 assert.equal(fs.statSync(DOWNLOADED).mtimeMs,dlAfter,'the downloaded file is untouched by the copy');
 ok('plain: copy written and saved over the downloaded file');

 // 7a. The unsaved-changes prompt
 await addMark(ed,'dot',0,400,700);
 assert.equal((await state(ed)).dirty,true);
 await until('shell knows',async()=>(await activeTab()).pdfDirty===true,5000);
 const tabId=(await activeTab()).id;
 // KINAN's own dialog inside the editor (owner 2026-12-08), never a Windows message box.
 const prompts=dialogs.prompts.length;
 const closeAsk=()=>until('in-app unsaved dialog',()=>ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="close"] [data-answer="discard"]\')',true),5000);
 await js('kinan.closeTab('+tabId+')');await closeAsk();
 assert.equal(dialogs.prompts.length,prompts,'no native message box');
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="cancel"].kpdf-btn\').click(),1',true);await pause(300);
 assert(await js('browser.tabs.some(t=>t.id==='+tabId+')'),'«Cancel» keeps the tab');
 assert.equal((await state(ed)).dirty,true,'and its changes');
 await js('kinan.closeTab('+tabId+')');await closeAsk();
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="discard"]\').click(),1',true);
 await until('tab closed after «Discard»',async()=>!(await js('browser.tabs.some(t=>t.id==='+tabId+')')),5000);
 assert.equal(dialogs.prompts.length,prompts,'still no native message box');
 ok('unsaved-changes asked in KINAN\'s own dialog (no Windows box); «Cancel» kept the tab, «Close without saving» closed it');

 // 1c. From a local http link
 ed=await openEditorTab();
 await startTool(ed,'quick-link');await click(ed,'#kpdfUrl');await type(ed,LINK);key(ed,'Return');
 s=await loaded(ed,'report.pdf');
 tab=await activeTab();
 assert.equal(tab.pdfSource,LINK,'the tab remembers the address');
 ok('opened from a link (local http): «'+s.name+'», '+s.pages.length+' pages');

 // 7b. Locked file: password, then read-only
 ed=await openEditorTab();
 nextOpen=LOCKED;await click(ed,'[data-act="open-file"]');
 await rectOf(ed,'.kpdf-dialog input[type="password"]');
 await click(ed,'.kpdf-dialog input[type="password"]');await type(ed,'1234');key(ed,'Return');
 s=await loaded(ed,'locked.pdf');
 assert.equal(s.locked,true,'opened locked');
 assert(await ed.executeJavaScript('document.querySelector("#kpdfSave").disabled&&document.querySelector(".kpdf-rail [data-tool=text]").disabled',true),'saving and writing are off');
 ok('locked file opened after its password, read-only');


 // 8. The shell: Settings › Add-ons card, toolbar icon, shortcut, Downloads «تحرير», «افتح في المحرّر» over the viewer
 const editorCount=()=>editors().length;
 const newEditor=async(label,fn)=>{const before=new Set(editors().map(w=>w.id));await fn();return until(label,()=>editors().find(w=>!before.has(w.id)&&!w.isLoading()),10000)};
 const shellClick=async selector=>{const r=await until('shell '+selector,()=>js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el||el.hidden)return null;const r=el.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`),8000);
  win.webContents.focus();await clickAt(win.webContents,r.x,r.y)};
 const shellKey=(code,mods)=>{win.webContents.focus();key(win.webContents,code,mods)};
 // A fresh profile shows the editor icon the way it shows the other add-on icons (the price watcher, the video
 // skipper): in the add-ons pack, from the first start.
 {const fresh=await js('({items:pref.toolbarItems,pack:addonTools()})');
  assert(fresh.pack.includes('priceWatch')&&fresh.pack.includes('videoSkip'),'the other add-on icons show on a fresh profile: '+JSON.stringify(fresh));
  assert(fresh.items.includes('pdfEditor')&&fresh.pack.includes('pdfEditor'),'so does the editor icon: '+JSON.stringify(fresh))}
 ok('fresh profile: the editor icon is in the add-ons pack with the price watcher and the video skipper');
 await js('kex.openSettings("extensions")');
 await until('the editor card in Add-ons',()=>js('!!document.querySelector(\'[data-kx-addon="pdfEditor"] [data-kx-pref="pdfEditorEnabled"]\')'),8000);
 assert.equal(await js('document.querySelector(\'[data-kx-addon="pdfEditor"] [data-kx-pdf-key]\')?.textContent'),'Ctrl+Shift+F','the card names the shortcut');
 // The toolbar icon (here in the add-ons pack): on from the card, then it opens an empty editor tab.
 await js(`(()=>{const x=document.querySelector('[data-kx-pdf-icon]');if(!x.checked)x.click();return true})()`);
 assert(await js('pref.toolbarItems.includes("pdfEditor")'),'the icon is on the toolbar list');
 assert(await js('addonTools().includes("pdfEditor")||!document.querySelector("#pdfEditorToolbar").hidden'),'the icon is shown (toolbar or add-ons pack)');
 await js('kex.openCustomize("sidebar")');
 assert(await until('Customize › toolbar has the editor tile',()=>js('!!document.querySelector(\'[data-kx-icon="pdfEditor"]\')'),8000),'the editor icon is a tile in Customize');
 await js('typeof closeDialog==="function"&&closeDialog(),true');await pause(200);
 ed=await newEditor('editor from the toolbar icon',()=>js('openPdfEditor().then(()=>true)'));
 ok('Settings › Add-ons has the editor card (switch, icon, viewer button, Downloads, shortcut «Ctrl+Shift+F»); Customize › toolbar has its tile; the toolbar icon opens the editor');
 // The shortcut, from a website tab, and its conflict detection.
 await js('kinan.newTab("about:blank").then(id=>kinan.activate(id))');await pause(400);
 ed=await newEditor('editor from Ctrl+Shift+F',async()=>shellKey('F',['control','shift']));
 const conflict=await js('KINAN_SHORTCUTS.change(browser.shortcuts,"tabSearch","Ctrl+Shift+F")');
 assert.deepEqual([conflict.ok,conflict.error,conflict.command],[false,'shortcutConflict','pdfEditorTitle'],'another command cannot take the editor\'s key');
 assert.equal(await js('KINAN_SHORTCUTS.bindings({find:"Ctrl+Shift+F"}).pdfEditor'),'','a person who already gave Ctrl+Shift+F to a command keeps it; the editor starts without one');
 // Inside a focused editor too: Ctrl+Shift+F is the shell's (a new editor tab), Ctrl+F alone is the editor's find.
 {const inside=ed;const next=await newEditor('editor from Ctrl+Shift+F inside an editor',async()=>{inside.focus();key(inside,'F',['control','shift'])});
  assert(await inside.executeJavaScript('!document.querySelector("#kpdfFind:not([hidden])")',true),'Ctrl+Shift+F did not open the editor\'s find');ed=next}
 ok('Ctrl+Shift+F opens the editor (from a page and from inside an editor); another command is refused that key (shortcutConflict «pdfEditorTitle»); a key the person already uses wins');
 // Downloads: «تحرير» on the PDF row of the recent-downloads popover.
 // (openDownloadsPopover() toggles: it is called only while the popover is closed, then waited for)
 await js('$("downloadsPopover").hidden&&openDownloadsPopover(),true');await until('downloads popover',()=>js('!$("downloadsPopover").hidden'),5000);await pause(250);
 ed=await newEditor('editor from Downloads «تحرير»',()=>shellClick('#downloadsPopover [data-recent-download="pdf-edit"]'));
 s=await loaded(ed,path.basename(DOWNLOADED));
 ok('Downloads «تحرير» on the PDF row opened «'+s.name+'» in the editor');
 // Chromium's viewer: a tab that is a PDF gets «افتح في المحرّر»; the PDF is not taken from the viewer by default.
 const viewerId=await js('kinan.newTab('+JSON.stringify(LINK)+')');await js('kinan.activate('+viewerId+')');
 await until('viewer tab with the open-in-editor button',()=>js('!document.querySelector("#pdfOpenEditor").hidden'),20000);
 assert.equal(await js('browser.tabs.find(t=>t.id==='+viewerId+').pdfEditor'),false,'the PDF opened in Chromium\'s viewer, not the editor');
 ed=await newEditor('editor from the viewer button',()=>shellClick('#pdfOpenEditor'));
 s=await loaded(ed,'report.pdf');
 ok('Chromium\'s viewer showed the PDF with «افتح في المحرّر»; pressing it opened «'+s.name+'» in the editor');
 // The editor switched off: no icon, no «تحرير», no viewer button, and the shortcut does nothing.
 await js('kex.openSettings("extensions")');
 await until('card',()=>js('!!document.querySelector(\'[data-kx-pref="pdfEditorEnabled"]\')'),8000);
 await js(`(()=>{const x=document.querySelector('[data-kx-pref="pdfEditorEnabled"]');if(x.checked)x.click();return pref.pdfEditorEnabled})()`).then(v=>assert.equal(v,false));
 assert(await js('!addonTools().includes("pdfEditor")&&document.querySelector("#pdfEditorToolbar").hidden'),'no editor icon while off');
 await js('openDownloadsPopover()');await pause(200);
 assert.equal(await js('document.querySelectorAll(\'#downloadsPopover [data-recent-download="pdf-edit"]\').length'),0,'no «تحرير» while off');
 await js('closeDownloadsPopover()');
 await js('kinan.activate('+viewerId+')');await pause(400);
 assert(await js('document.querySelector("#pdfOpenEditor").hidden'),'no viewer button while off');
 const count=editorCount();shellKey('F',['control','shift']);await pause(1200);
 assert.equal(editorCount(),count,'the shortcut does nothing while off');
 await js('kex.openSettings("extensions")');
 await until('card',()=>js('!!document.querySelector(\'[data-kx-pref="pdfEditorEnabled"]\')'),8000);
 await js(`(()=>{const x=document.querySelector('[data-kx-pref="pdfEditorEnabled"]');if(!x.checked)x.click();return pref.pdfEditorEnabled})()`).then(v=>assert.equal(v,true));
 ok('switched off in Settings: no toolbar icon, no «تحرير», no viewer button, the shortcut does nothing; switched back on');

 // 6c. Reopen every saved file in the editor and read them back
 for(const [file,kind] of [[FORM,'form'],[FORM_COPY,'form'],[DOWNLOADED,'plain'],[PLAIN_COPY,'plain']]){
  ed=await openEditorTab();s=await openByDialog(ed,file);
  if(kind==='form'){
   assert.equal(s.values.full_name,NAME,path.basename(file)+' name');assert.equal(s.values.company,COMPANY);assert.equal(s.values.phone,'047585758');
   assert.equal(s.values.savings,true);assert.equal(s.values.current,false);assert.equal(s.values.kind,'business');assert.equal(s.values.city,'جدة');
   assert.equal(s.pages.length,3);
  }else{
   assert.equal(s.pages.length,2,path.basename(file)+' has 2 pages');
   const texts=pageTexts(file);
   assert(squash(texts[0]).includes(squash('الصفحة الثالثة'))&&squash(texts[1]).includes(squash('الصفحة الأولى')),'page order: third then first');
   assert(!squash(texts.join('')).includes(squash('الصفحة الثانية')),'page 2 is gone');
   assert.deepEqual(rotations(file,2),[90,0],'rotation kept');
  }
 }
 const fontRows=file=>execFileSync('pdffonts',[file],{encoding:'utf8'}).split('\n').slice(2).filter(Boolean).map(r=>{const c=r.trim().split(/\s+/);return {name:c[0].replace(/^[A-Z]{6}\+/,''),embedded:c[c.length-5]==='yes',subset:c[c.length-4]==='yes'}});
 const kindSource={[FORM]:fx.form,[FORM_COPY]:fx.form,[DOWNLOADED]:fx.plain,[PLAIN_COPY]:fx.plain};
 const fixtureText=squash(execFileSync('pdftotext',[fx.form,'-'],{encoding:'utf8'}));
 for(const [file,want] of [[FORM,[NAME,COMPANY,'047585758']],[FORM_COPY,[NAME,COMPANY]],[DOWNLOADED,[LABEL,NAME,COMPANY]],[PLAIN_COPY,[LABEL,NAME,COMPANY]]]){
  const text=execFileSync('pdftotext',[file,'-'],{encoding:'utf8'});
  for(const w of want)assert(squash(text).includes(squash(w)),'pdftotext of '+path.basename(file)+' misses «'+w+'»:\n'+text.slice(0,600));
  assert(marks(text).split('\n').some(l=>l.trim()===NAME),'the name line reads exactly as typed in '+path.basename(file));
  // Every font the editor wrote is embedded; a font the original file already carried unembedded (pdf-lib's
  // Helvetica in the fixture's form defaults) is left as the file had it.
  const original=new Set(fontRows(kindSource[file]).filter(r=>!r.embedded).map(r=>r.name));
  const fonts=fontRows(file).filter(r=>!original.has(r.name));
  assert(fonts.length&&fonts.every(r=>r.embedded),'every font the editor wrote is embedded in '+path.basename(file)+': '+JSON.stringify(fonts));
  // ...as a subset (only the glyphs used), named with the six-letter subset tag readers look for.
  assert(fonts.every(r=>r.subset),'every font the editor wrote is a tagged subset in '+path.basename(file)+': '+JSON.stringify(fonts));
 }
 assert(!fixtureText.includes(squash(NAME)),'the fixture itself never had the name');
 ok('reopened all four saved files: values, page order/rotation/count, pdftotext order and embedded subset fonts ('+[...new Set(fontRows(FORM).filter(r=>r.embedded).map(r=>r.name))].join(', ')+')');
 // Marks are drawn into the page: a render of the saved files (pdftoppm, 72 dpi = 1 px per point) has ink where
 // each ✓, ✗ and the rectangle were put, and none where the paper was left blank.
 if(have('pdftoppm')){
  const inkAt=(file,page,x0,y0,x1,y1)=>{const out=path.join(temp,'render-'+path.basename(file,'.pdf').replace(/\W/g,'')+'-'+page);
   execFileSync('pdftoppm',['-r','72','-f',String(page),'-l',String(page),'-png','-singlefile',file,out]);
   const png=nativeImage.createFromPath(out+'.png'),b=png.toBitmap(),w=png.getSize().width;let dark=0;
   for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*w+x)*4;if(b[i]+b[i+1]+b[i+2]<450)dark++}return dark};
  const form=inkAt(FORM,1,60,510,80,530);
  // plain: its first page is now the second (page 3 was moved first); the rectangle's edge, not its inside.
  const tick=inkAt(DOWNLOADED,2,70,590,90,610),cross=inkAt(DOWNLOADED,2,120,590,140,610),edge=inkAt(DOWNLOADED,2,195,615,325,625),inside=inkAt(DOWNLOADED,2,230,640,290,660);
  assert(form>8&&tick>8&&cross>8&&edge>40&&inside===0,'marks at their places: '+JSON.stringify({form,tick,cross,edge,inside}));
  ok('saved marks render at their places (pdftoppm ink px: form ✓ '+form+', ✓ '+tick+', ✗ '+cross+', rectangle edge '+edge+', inside '+inside+')');
 }
 if(process.env.KPDF_KEEP)fs.writeFileSync(process.env.KPDF_KEEP,JSON.stringify({FORM,FORM_COPY,DOWNLOADED,PLAIN_COPY,temp}));
 server.close();
 console.log('PASS pdf editor runtime ('+passed+' steps): open from device/Downloads/link, AcroForm and free text in mixed Arabic/English/digits, drag, ✓ ✗ shape, page delete/rotate/reorder, translation, capture, copy and save-over reopened and read with pdftotext/pdffonts/pdfinfo, locked read-only, unsaved prompt; Settings card and switch, toolbar icon and Customize tile, Ctrl+Shift+F and its conflict check, Downloads «تحرير», «افتح في المحرّر» over the viewer, file path in the address bar and the tab icon.');
 clearTimeout(deadline);await pause(100);app.exit(0);
}catch(error){console.error('FAIL pdf editor runtime:',error?.stack||error);app.exit(1)}})();
