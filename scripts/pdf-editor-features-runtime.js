'use strict';
// PDF editor, every feature in a real Electron (npm run check:pdf-editor-features; owner 2026-12-08: «exercise every
// feature yourself across all scenarios»). The companion of pdf-editor-runtime.js (open/fill/save/shell wiring); this
// one goes through the rest, each scenario a named step that is reported PASS or FAIL (the run goes on after a FAIL
// and exits 1 at the end):
//   fonts (four installed families, a copy saved with each), text boxes (resize, edit, multi-line, delete), mixed
//   Arabic/English lines (Arabic-first and English-first), every mark (✓ ✗ ● ○ ☐ ☑ ellipse arrow line rectangle date)
//   with resize/move/colour, highlight/freehand/whiteout, undo/redo across all of them, find, zoom steps, insert a
//   blank page and extract pages, text of a page / all pages + copy + .txt, translate the whole file, capture of the
//   visible page, print preview, save over twice, save as then go on editing, reopen and edit again, a 50-page file
//   (pages drawn as they come into view), password wrong/right/cancel, a corrupt file and a non-PDF, a scanned page,
//   two editor tabs, a private window, the add-on switched off with an editor open, the shortcut changed in Settings
//   and a conflicting key refused, light and dark. KPDF_LANG=en runs it with the English interface.
// Saved files are read back with pdftotext / pdffonts / pdfinfo / pdftoppm. Not a Windows test.
const {app,BrowserWindow,dialog,webContents,nativeImage,clipboard}=require('electron');
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-features-'));
const profile=path.join(temp,'profile'),downloads=path.join(temp,'downloads'),work=path.join(temp,'files');
for(const d of [profile,downloads,work])fs.mkdirSync(d,{recursive:true});
app.setPath('userData',profile);app.setPath('downloads',downloads);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar',EN=LANG==='en';
// PDFs in Downloads for the start page's cards (scenario «pro 11»): Latin and Arabic names, sizes and dates.
const MINI_PDF='%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
const DOWNLOADED=[['invoice-1796404576455.pdf',248000],['واتساب (3).pdf',1840000],['Extended_Visit_Visa_Schedule.pdf',96000],['قوالب استنسل الأرقام 01 إلى 20.pdf',5300000],['التقارير - Petroapp.pdf',412000],['kinan-0.9.167-changes.pdf',61000]]
 .map(([name,size],i)=>{const file=path.join(downloads,name);fs.writeFileSync(file,MINI_PDF);return {id:'dl-'+(i+1),filename:name,status:'completed',totalBytes:size,receivedBytes:size,path:file,mime:'application/pdf',endTime:Date.now()-i*86400000*9,url:'http://127.0.0.1/'+i+'.pdf'}});
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan',captureAfter:'save',...(process.env.KPDF_THEME?{theme:process.env.KPDF_THEME}:{}),downloads:DOWNLOADED}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const dialogs={open:[],save:[],prompts:[]};
let nextOpen=null,nextSave=null,promptAnswer=1;
dialog.showOpenDialog=async(_w,options)=>{dialogs.open.push(options);const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:Array.isArray(f)?f:[f]}:{canceled:true,filePaths:[]}};
dialog.showSaveDialog=async(_w,options)=>{dialogs.save.push(options);const f=nextSave;nextSave=null;return f?{canceled:false,filePath:f}:{canceled:true}};
dialog.showMessageBoxSync=(_w,options)=>{dialogs.prompts.push(options);return promptAnswer};
dialog.showMessageBox=async(_w,options)=>{dialogs.prompts.push(options||_w);return {response:promptAnswer}};
// Windows converts TIFF/HEIC (pdf-image-convert.js, WIC); here a fake one: a TIFF gives two frames, HEIC fails as
// it does without Microsoft's HEIF extension.
const pngOf=(r,g,b)=>{const px=Buffer.alloc(40*30*4);for(let i=0;i<px.length;i+=4){px[i]=b;px[i+1]=g;px[i+2]=r;px[i+3]=255}return new Uint8Array(nativeImage.createFromBitmap(px,{width:40,height:30}).toPNG())};
require('../electron/pdf/pdf-image-convert.js').setBackend({convert:async(_b,kind)=>kind==='tiff'?{ok:true,images:[{bytes:pngOf(200,20,30)},{bytes:pngOf(20,160,40)}]}:{ok:false,error:'decode'}});
const IMGFX=require('./pdf-image-fixtures.js');
// A fake scanner (Windows WIA is driven by electron/pdf/pdf-scanner.js): one page from the surface, two from the feeder;
// scanner.mode='none' answers as a computer without scanning.
const scanner={mode:'ok',calls:[],fixture:null};
require('../electron/pdf/pdf-scanner.js').setBackend({list:async()=>scanner.mode==='none'?{ok:false,error:'unsupported'}:{ok:true,devices:[{id:'fake-1',name:'KINAN Test Scanner'}]},
 scan:async o=>{scanner.calls.push(o);if(scanner.fixture)return scanner.fixture;const n=o.source==='feeder'?2:1;return {ok:true,images:Array.from({length:n},(_,i)=>({name:'scan-'+(i+1)+'.png',mime:'image/png',bytes:pngOf(i?20:200,i?160:20,i?40:30)}))}}});
// A fake OCR (Windows reads the page's picture with Windows.Media.Ocr, electron/pdf/pdf-ocr.js): two lines placed by the
// size of the picture it was given; ocr.mode='none' answers as a computer without OCR.
const ocr={mode:'ok',calls:[]};
require('../electron/pdf/pdf-ocr.js').setBackend({available:async()=>ocr.mode!=='none',
 readLines:async file=>{const b=fs.readFileSync(file),{width:W,height:H}=nativeImage.createFromBuffer(b).getSize();ocr.calls.push({png:b[1]===0x50&&b[2]===0x4e,W,H});
  return {ok:true,width:W,height:H,lines:[{text:'مرحبا بالعالم',x:W*.2,y:H*.1,w:W*.4,h:H*.03},{text:'KINAN 2026',x:W*.2,y:H*.2,w:W*.3,h:H*.03}]}}});
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');
const PDFLib=require('../vendor/pdf/pdf-lib.min.js');

const STR=EN?{wrong:'Wrong password; try again.',errOpen:'The file could not be opened',notPdf:'This is not a PDF file',scanned:'scanned image',save:'Save',found:/^1 of 3$/,found2:/^2 of 3$/}
 :{wrong:'كلمة المرور غير صحيحة، جرّب مرة أخرى.',errOpen:'تعذّر فتح الملف',notPdf:'هذا ليس ملف بي دي إف',scanned:'صورة ممسوحة',save:'حفظ',found:/^1 من 3$/,found2:/^2 من 3$/};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const results=[];
const js=(code,w=win)=>w.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(error){last=error}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const deadline=setTimeout(()=>{console.error('FAIL pdf editor features: deadline');report();app.exit(1)},900000);
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const marks=v=>String(v).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'');
const squash=v=>marks(v).normalize('NFKC').replace(/\s+/g,'');
// KPDF_ONLY=<regex> runs only the scenarios whose name matches (the editor-pro scenarios open their own files).
const ONLY=process.env.KPDF_ONLY?new RegExp(process.env.KPDF_ONLY,'i'):null;
async function step(name,fn){
 if(ONLY&&!ONLY.test(name))return;
 const t0=Date.now();
 try{const evidence=await fn();results.push({name,ok:true,evidence:evidence||''});console.log('  PASS '+name+(evidence?' — '+evidence:'')+' ('+(Date.now()-t0)+' ms)')}
 catch(error){results.push({name,ok:false,evidence:String(error&&error.message||error).slice(0,600)});console.log('  FAIL '+name+' — '+String(error&&error.stack||error).slice(0,900))}
}
function report(){
 const failed=results.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf editor features ('+LANG+'): '+(results.length-failed.length)+' of '+results.length+' scenarios pass'+(failed.length?'; failing: '+failed.map(r=>r.name).join(' | '):''));
 if(process.env.KPDF_REPORT)fs.writeFileSync(process.env.KPDF_REPORT,JSON.stringify({lang:LANG,results},null,1));
}
// ---- input
async function rectOf(wc,selector,ms=8000){
 return until('element '+selector,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return null;if(el.closest('.kpdf-props-pop[hidden]')){document.querySelector('#kpdfProps [data-act="props-more"]')?.click();return null}el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),ms);
}
function mouse(wc,type,x,y,extra={}){wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra})}
async function clickAt(wc,x,y,count=1){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y,{clickCount:count});await pause(30);mouse(wc,'mouseUp',x,y,{clickCount:count});await pause(130)}
async function click(wc,selector,dx=.5,dy=.5){const r=await rectOf(wc,selector);await clickAt(wc,r.x+r.w*dx,r.y+r.h*dy);return r}
// The side panel is closed when a file opens (PDF24 layout, Sami 2026-12-12): its switch in the top bar opens it, then the tab.
async function sideTab(wc,id){if(await wc.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true))await click(wc,'.kpdf-toolbar [data-act="side-toggle"]');await click(wc,'.kpdf-seg [data-panel="'+id+'"]')}
// The options pill (Sami 2026-12-13) keeps the less-used choices behind «⋯»: rectOf opens it for an element inside it.
// The selection's bar and the tool's flyout (PDF24 layout, Sami 2026-12-12) show their choices directly: chips for
// widths and sizes, icon choices for the fill and the line style, a slider for the opacity (one commit per change).
async function propPick(wc,act){await click(wc,'#kpdfProps [data-act="'+act+'"]')}
async function propRange(wc,act,value){await rectOf(wc,'#kpdfProps [data-act="'+act+'"]');
 await wc.executeJavaScript(`(()=>{const r=document.querySelector('#kpdfProps [data-act="${act}"]');r.value=String(${value});r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`,true);await pause(150)}
async function drag(wc,from,to,steps=8){
 mouse(wc,'mouseMove',from.x,from.y);mouse(wc,'mouseDown',from.x,from.y);await pause(40);
 for(let i=1;i<=steps;i++){mouse(wc,'mouseMove',from.x+(to.x-from.x)*i/steps,from.y+(to.y-from.y)*i/steps,{modifiers:['leftbuttondown']});await pause(25)}
 mouse(wc,'mouseUp',to.x,to.y);await pause(160);
}
function key(wc,keyCode,modifiers=[]){wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})}
async function type(wc,text){wc.focus();await wc.insertText(text);await pause(80)}
async function pagePoint(wc,index,x,y){
 return wc.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${index}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
  let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;
  if(py<m.top+60||py>m.bottom-60)main.scrollTop+=py-(m.top+main.clientHeight/2);
  r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true);
}
// A tool by name: its own button when the bar shows it (a group shows its last tool), else from its group's list.
async function tool(wc,name){
 const where=await wc.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click(wc,'.kpdf-rail [data-tool="'+name+'"]');
 else{await click(wc,'[data-group-more="'+where+'"]');await click(wc,'.kpdf-menu [data-tool="'+name+'"]')}
 await until('tool '+name,async()=>(await state(wc)).tool===name,3000);
}
async function addText(wc,page,x,y,text){
 await tool(wc,'text');
 const p=await pagePoint(wc,page,x,y);await clickAt(wc,p.x,p.y);
 await until('text box open',()=>wc.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),5000);
 await type(wc,text);key(wc,'Escape');await pause(150);
}
async function addAt(wc,name,page,x,y){await tool(wc,name);const p=await pagePoint(wc,page,x,y);await clickAt(wc,p.x,p.y)}
async function dragOn(wc,name,page,x,y,w,h){await tool(wc,name);const a=await pagePoint(wc,page,x,y);await drag(wc,a,{x:a.x+w*a.z,y:a.y+h*a.z})}
const itemSel=(page,index)=>'.kpdf-item[data-page="'+page+'"][data-item="'+index+'"]';
async function selectItem(wc,page,index){await tool(wc,'select');const r=await rectOf(wc,itemSel(page,index));await clickAt(wc,r.x+Math.min(r.w/2,r.w-3),r.y+Math.min(r.h/2,r.h-3));return r}
// Closing a tab with changes: the editor asks in its own dialog (owner 2026-12-08); «Close without saving».
async function closeDiscard(id,answer='discard'){
 await js('kinan.closeTab('+id+')');await pause(250);
 if(!(await js('browser.tabs.some(t=>t.id==='+id+')')))return;
 const sel='.kpdf-dialog[data-dialog="close"] [data-answer="'+answer+'"].kpdf-btn';
 const e=await until('in-app close dialog',async()=>{for(const w of editors())if(await w.executeJavaScript('!!document.querySelector('+JSON.stringify(sel)+')',true))return w;return null},5000);
 // clicked a moment later: the answer closes the tab, and with it the frame this call runs in
 await e.executeJavaScript('setTimeout(()=>document.querySelector('+JSON.stringify(sel)+').click(),0),1',true).catch(()=>{});
 if(answer!=='cancel')await until('tab closed',async()=>!(await js('browser.tabs.some(t=>t.id==='+id+')')),15000);
}
// Drops as the page receives them (a real drag from Explorer or another tab cannot be made under Xvfb): a DragEvent
// with a DataTransfer holding files made in the page or strings, at a point of a page or on the page list.
async function dropOn(wc,{selector,page,x,y,files=[],strings={}}){
 return wc.executeJavaScript(`(async()=>{
  const dt=new DataTransfer();
  for(const f of ${JSON.stringify(files)}){let blob;
   if(f.kind==='png'){const c=document.createElement('canvas');c.width=f.w||60;c.height=f.h||40;const g=c.getContext('2d');g.fillStyle=f.color||'#d01020';g.fillRect(0,0,c.width,c.height);blob=await new Promise(r=>c.toBlob(r,'image/png'))}
   else blob=new Blob([Uint8Array.from(atob(f.b64),ch=>ch.charCodeAt(0))],{type:f.type});
   dt.items.add(new File([blob],f.name,{type:blob.type}))}
  for(const [k,v] of Object.entries(${JSON.stringify(strings)}))dt.setData(k,v);
  let el,cx,cy;
  if(${JSON.stringify(selector||'')}){el=document.querySelector(${JSON.stringify(selector||'')});el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();cx=r.left+r.width/2;cy=r.top+r.height/2}
  else{const s=document.querySelector('.kpdf-sheet[data-index="${page}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();
   if(r.top+${y}*z<m.top+40||r.top+${y}*z>m.bottom-40)main.scrollTop+=r.top+${y}*z-(m.top+main.clientHeight/2);r=s.getBoundingClientRect();cx=r.left+${x}*z;cy=r.top+${y}*z;el=document.elementFromPoint(cx,cy)}
  for(const type of ['dragenter','dragover','drop'])el.dispatchEvent(new DragEvent(type,{dataTransfer:dt,bubbles:true,cancelable:true,clientX:cx,clientY:cy}));
  return true})()`,true);
}
// KPDF_SHOTS=<dir>: real screenshots of the editor (and the window) at chosen moments, for a person to look at.
// KPDF_SHOTS_WINDOW=1: the whole KINAN window as the screen shows it (X display, ImageMagick «import»), shell included.
async function shot(wc,name){const dir=process.env.KPDF_SHOTS;if(!dir)return;fs.mkdirSync(dir,{recursive:true});await pause(350);
 const file=path.join(dir,name+'-'+LANG+(process.env.KPDF_THEME?'-'+process.env.KPDF_THEME:'')+'.png');
 if(process.env.KPDF_SHOTS_WINDOW){try{const [w,hh]=[(await wc.executeJavaScript('innerWidth',true)),(await wc.executeJavaScript('innerHeight',true))];wc.sendInputEvent({type:'mouseMove',x:Math.round(w/2),y:hh-3});await pause(400)}catch{}
  if(win.getBounds().x!==0||win.getBounds().y!==0){win.setPosition(0,0);await pause(400)}const b=win.getBounds();execFileSync('import',['-window','root','-crop',b.width+'x'+b.height+'+'+b.x+'+'+b.y,'+repage',file]);return}
 const img=await wc.capturePage();fs.writeFileSync(file,img.toPNG())}
async function openEditorTab(w=win){
 const before=new Set(editors().map(e=>e.id));
 assert.equal((await js('kinan.pdfEditorOpen({})',w)).ok,true,'the shell opens an empty editor tab');
 return until('editor view',()=>editors().find(e=>!before.has(e.id)&&!e.isLoading()));
}
async function loaded(wc,name,ms=20000){return until('document '+name,async()=>{const s=await state(wc);return s&&s.name===name&&s.pages.length&&await wc.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)?s:null},ms)}
// The start page (Sami's design 2026-12-12): a tool that is neither a tile nor a drop-zone button is in «All tools».
async function startTool(wc,act){
 if(await wc.executeJavaScript('!!document.querySelector(\'.kpdf-home [data-act="'+act+'"]\')',true)){await click(wc,'.kpdf-home [data-act="'+act+'"]');return}
 await click(wc,'[data-act="tile-all"]');await until('all tools',()=>wc.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="all-tools"]\')',true),5000);
 await click(wc,'.kpdf-dialog[data-dialog="all-tools"] [data-act="'+act+'"]');
}
async function openFile(file,w=win){const ed=await openEditorTab(w);nextOpen=file;await click(ed,'[data-act="open-file"]');await loaded(ed,path.basename(file));return ed}
// KINAN's own save dialog (owner 2026-12-08 19:48): a name, a folder (the OS folder picker answers nextOpen), «same
// name» and the kind (final = flattened, draft = editable). An existing name, or the original, is replaced after
// the editor's own question («Replace»).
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
async function saveVia(ed,{file=null,kind='draft',original=false}={}){
 const before=file&&fs.existsSync(file)?fs.statSync(file).mtimeMs:0;
 await click(ed,'#kpdfSave');await fillSaveDialog(ed,{file,kind,original});
 if(file)await until('saved '+path.basename(file),()=>fs.existsSync(file)&&fs.statSync(file).size>0&&fs.statSync(file).mtimeMs!==before,20000);
 await until('save done',async()=>!(await ed.executeJavaScript('document.querySelector("#kpdfSave").disabled',true)),20000);
 return file;
}
// A copy beside the open file: «Save» (final, flattened) leaves the open file as it is.
async function saveCopy(ed,file,kind='final'){return saveVia(ed,{file,kind})}
// Into a file: Ctrl+S again when this session last saved there, else the dialog (the open file: «same name»).
async function saveOver(ed,file){
 const before=fs.statSync(file).mtimeMs;const s=await state(ed);
 if(s.lastSave&&path.join(s.lastSave.folder,s.lastSave.name)===file){ed.focus();key(ed,'S',['control'])}
 else{await click(ed,'#kpdfSave');await fillSaveDialog(ed,s.name===path.basename(file)&&s.lastSave==null?{original:true,kind:'draft'}:{file,kind:'draft'})}
 await until('saved over '+path.basename(file),async()=>fs.statSync(file).mtimeMs!==before&&!(await state(ed)).dirty,20000);
}
const pdftotext=file=>execFileSync('pdftotext',[file,'-'],{encoding:'utf8'});
const pdfinfoPages=file=>Number((execFileSync('pdfinfo',[file],{encoding:'utf8'}).match(/Pages:\s+(\d+)/)||[])[1]);
const fontRows=file=>execFileSync('pdffonts',[file],{encoding:'utf8'}).split('\n').slice(2).filter(Boolean).map(r=>{const c=r.trim().split(/\s+/);return {name:c[0],embedded:c[c.length-5]==='yes',subset:c[c.length-4]==='yes'}});
function render(file,page,dpi=72){const out=path.join(temp,'r-'+path.basename(file,'.pdf').replace(/\W/g,'')+'-'+page+'-'+Date.now());
 execFileSync('pdftoppm',['-r',String(dpi),'-f',String(page),'-l',String(page),'-png','-singlefile',file,out]);const img=nativeImage.createFromPath(out+'.png');return {b:img.toBitmap(),w:img.getSize().width,h:img.getSize().height}}
// Pixels in a box (PDF points at 72 dpi) matching a test: BGRA from toBitmap.
function count(img,x0,y0,x1,y1,test){let n=0;for(let y=Math.max(0,y0);y<Math.min(img.h,y1);y++)for(let x=Math.max(0,x0);x<Math.min(img.w,x1);x++){const i=(y*img.w+x)*4;if(test(img.b[i+2],img.b[i+1],img.b[i]))n++}return n}
const dark=(r,g,b)=>r+g+b<450,reddish=(r,g,b)=>r>150&&g<110&&b<110,yellowish=(r,g,b)=>r>200&&g>170&&b<r-35&&b<g-35;
function sample(img,x,y){const i=(Math.round(y)*img.w+Math.round(x))*4;return [img.b[i+2],img.b[i+1],img.b[i]]}

async function extraFixtures(dir){
 // 50 pages, each naming its number; a scanned page (an image, no text); a corrupt PDF; a text file named .pdf.
 const big=await PDFLib.PDFDocument.create(),font=await big.embedFont(PDFLib.StandardFonts.Helvetica);
 for(let i=1;i<=50;i++){const p=big.addPage([595.28,841.89]);p.drawText('Page number '+i,{x:60,y:760,size:24,font});for(let k=0;k<30;k++)p.drawText('Line '+k+' of page '+i+' lorem ipsum dolor sit amet',{x:60,y:720-k*20,size:11,font})}
 fs.writeFileSync(path.join(dir,'big-50.pdf'),await big.save());
 const scan=await PDFLib.PDFDocument.create();const W=200,H=120,px=Buffer.alloc(W*H*4);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4,ink=(x>20&&x<180&&(y%14<3))?40:235;px[i]=ink;px[i+1]=ink;px[i+2]=ink;px[i+3]=255}
 const png=await scan.embedPng(nativeImage.createFromBitmap(px,{width:W,height:H}).toPNG());
 scan.addPage([595.28,841.89]).drawImage(png,{x:40,y:300,width:515,height:310});
 fs.writeFileSync(path.join(dir,'scanned.pdf'),await scan.save());
 fs.writeFileSync(path.join(dir,'corrupt.pdf'),Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 9 0 R >>\nendobj\n'),Buffer.alloc(3000,0x41),Buffer.from('\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n')]));
 fs.writeFileSync(path.join(dir,'notes.pdf'),'This is a plain text file, not a PDF.\n');
}

(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));await extraFixtures(work);
 const PLAIN=path.join(work,'plain.pdf'),FORM=path.join(work,'form.pdf'),LOCKED=path.join(work,'locked.pdf');
 fs.copyFileSync(fx.plain,PLAIN);fs.copyFileSync(fx.form,FORM);fs.copyFileSync(fx.locked,LOCKED);
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 if(process.env.KPDF_THEME){await js('setTheme('+JSON.stringify(process.env.KPDF_THEME)+');1');await pause(800)}
 if(process.env.KPDF_SHOTS_WINDOW){win.show();win.focus();for(let k=0;k<20&&(win.getBounds().x!==0||win.getBounds().y!==0);k++){win.setPosition(0,0);await pause(300)}}
 win.setSize(1440,900);await pause(300);
 console.log('  files in '+work);
 const WORK=path.join(work,'work.pdf');fs.copyFileSync(fx.plain,WORK);
 let ed=await openFile(WORK);
 const z=async()=>(await state(ed)).zoom*96/72;

 await step('fonts: four installed families switched in the format bar, a copy saved with each, each embedded',async()=>{
  // the device's font list comes in after the file opens: wait for it (the first scenario ran before it in some runs)
  const s0=await until('font list',async()=>{const s=await state(ed);return s.families.length?s:null},15000);const want=['Noto Naskh Arabic','Noto Kufi Arabic','Noto Sans Arabic','DejaVu Sans'].filter(f=>s0.families.some(x=>x.family===f));
  assert(want.length>=3,'at least three of the families are installed: '+want.join(', '));
  const seen=[];
  for(const [i,family] of want.entries()){
   await addText(ed,1,80,300+i*40,'خط '+(i+1)+' Font '+(i+1));
   const s=await state(ed),k=s.pages[1].list.length-1;
   await selectItem(ed,1,k);
   await until('format bar',()=>ed.executeJavaScript('!!document.querySelector("#kpdfProps select[data-act=font]")',true),4000);
   await ed.executeJavaScript(`(()=>{const sel=document.querySelector('#kpdfProps select[data-act="font"]');sel.value=${JSON.stringify(family)};sel.dispatchEvent(new Event('change',{bubbles:true}));return sel.value})()`,true);
   const fam=s.families.find(x=>x.family===family);
   await until('font set on the box',async()=>(await state(ed)).pages[1].list[k].font===fam.regular,3000);
   const shown=await ed.executeJavaScript('document.querySelector("#kpdfProps select[data-act=font]").selectedOptions[0].text',true);
   assert.equal(shown,family,'the list shows the chosen family');
   key(ed,'Escape');
   const out=await saveCopy(ed,path.join(work,'font-'+(i+1)+'.pdf'));
   const ps=family.replace(/\s+/g,'');
   const rows=fontRows(out).filter(r=>r.name.replace(/^[A-Z]{6}\+/,'').startsWith(ps));
   assert(rows.length&&rows.every(r=>r.embedded&&r.subset),family+' embedded as a subset in '+path.basename(out)+': '+JSON.stringify(fontRows(out)));
   assert(squash(pdftotext(out)).includes(squash('Font '+(i+1))),'the text of box '+(i+1)+' reads back');
   seen.push(family);
  }
  return seen.join(', ')+' each embedded (pdffonts sub yes)';
 });

 await step('text box: resize by its corner, edit, multi-line, delete (Delete key and the trash button)',async()=>{
  await addText(ed,0,60,300,'مربع للتجربة');
  let s=await state(ed);const k=s.pages[0].list.length-1,size0=s.pages[0].list[k].size;
  await selectItem(ed,0,k);
  const h=await rectOf(ed,itemSel(0,k)+' [data-handle="resize"]');
  await drag(ed,{x:h.x+h.w/2,y:h.y+h.h/2},{x:h.x+h.w/2+60,y:h.y+h.h/2+20});
  s=await state(ed);const size1=s.pages[0].list[k].size;assert(size1>size0+2,'resized: '+size0+' -> '+size1);
  // edit: a press on the box that is already selected opens it; the caret is at the end
  await selectItem(ed,0,k);{const r=await rectOf(ed,itemSel(0,k));await clickAt(ed,r.x+r.w/2,r.y+r.h/2)}
  await until('editing',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),4000);
  await type(ed,' مُعدّل');key(ed,'Escape');await pause(150);
  s=await state(ed);assert.equal(s.pages[0].list[k].text,'مربع للتجربة مُعدّل','edited text');
  // multi-line: Enter makes a new line in the box, and the saved file has two lines
  await tool(ed,'text');{const p=await pagePoint(ed,0,60,420);await clickAt(ed,p.x,p.y)}
  await until('text box open',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),4000);
  await type(ed,'السطر الأول');ed.sendInputEvent({type:'keyDown',keyCode:'Return'});ed.sendInputEvent({type:'char',keyCode:'\r'});ed.sendInputEvent({type:'keyUp',keyCode:'Return'});await pause(80);await type(ed,'Second line 2');key(ed,'Escape');await pause(150);
  s=await state(ed);const multi=s.pages[0].list[s.pages[0].list.length-1];
  assert.equal(multi.text,'السطر الأول\nSecond line 2','two lines in one box: '+JSON.stringify(multi.text));
  // delete with the Delete key and with the format bar's trash button
  await addText(ed,0,300,470,'احذفني 1');await addText(ed,0,300,500,'احذفني 2');
  s=await state(ed);let n=s.pages[0].list.length;
  await selectItem(ed,0,n-1);key(ed,'Delete');await pause(150);
  await selectItem(ed,0,n-2);await click(ed,'#kpdfProps [data-act="delete"]');await pause(150);
  s=await state(ed);assert.equal(s.pages[0].list.length,n-2,'both removed');
  assert(!s.pages[0].list.some(i=>/احذفني/.test(i.text||'')),'the deleted boxes are gone');
  const out=await saveCopy(ed,path.join(work,'textbox.pdf'));
  const lines=marks(pdftotext(out)).split('\n').map(l=>l.trim());
  assert(lines.includes('السطر الأول')&&lines.includes('Second line 2'),'the two lines are two lines in the file (and «الأول» keeps its lam-alef in order):\n'+lines.join('\n').slice(0,500));
  // pdf.js (the editor itself, and Chromium's viewer) reads the saved file the same way
  // (a copy without KINAN's data, so the editor shows what pdf.js reads from the page, not its own items)
  const READ=path.join(work,'textbox-read.pdf');{const d=await PDFLib.PDFDocument.load(fs.readFileSync(out));d.catalog.delete(PDFLib.PDFName.of('KinanEditor'));fs.writeFileSync(READ,await d.save())}
  {const back=await openFile(READ);await sideTab(back,'text');
   const txt=await until('text read back',async()=>{const v=await back.executeJavaScript('document.querySelector("#kpdfText").textContent',true);return v&&v.includes('Second')?v:null},5000);
   assert(txt.split('\n').map(l=>l.trim()).includes('السطر الأول'),'pdf.js reads «السطر الأول»:\n'+txt.slice(0,400));
   await js('kinan.closeTab(browser.activeId)');await pause(300)}
  return 'size '+size0+'→'+Math.round(size1)+', edited, two lines read back by pdftotext, two boxes deleted';
 });

 await step('mixed text: English inside an Arabic line and Arabic inside an English-first line',async()=>{
  const A='رقم الطلب ABC-123 مؤكد اليوم',B='Order رقم ١٥ confirmed for Kinan';
  await addText(ed,0,60,560,A);await addText(ed,0,60,600,B);
  const out=await saveCopy(ed,path.join(work,'mixed.pdf'));
  // pdftotext guesses each line's direction and moves the spaces at run edges, so the check is the words as they sit
  // on the page from left to right (pdftotext -bbox), against Chromium's own PDF of the same two lines (dir=auto):
  // the editor must lay them out in the same visual order as the browser does.
  const ref=new BrowserWindow({show:false,width:800,height:600,webPreferences:{sandbox:true}});
  await ref.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<meta charset="utf-8"><body style="font:16px \'Noto Naskh Arabic\'"><p dir="auto">'+A+'</p><p dir="auto">'+B+'</p>'));
  const REF=path.join(work,'mixed-chromium.pdf');fs.writeFileSync(REF,await ref.webContents.printToPDF({}));ref.destroy();
  const visual=file=>{const lines=new Map();for(const m of execFileSync('pdftotext',['-f','1','-l','1','-bbox',file,'-'],{encoding:'utf8'}).matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>([^<]*)<\/word>/g)){
   const y=Math.round(Number(m[2]));if(!lines.has(y))lines.set(y,[]);lines.get(y).push([Number(m[1]),m[3].normalize('NFKC')])}
   return [...lines.values()].map(l=>l.sort((a,b)=>a[0]-b[0]).map(w=>w[1]))};
  const ours=visual(out),theirs=visual(REF);
  for(const probe of ['ABC-123','Order']){const o=ours.find(l=>l.includes(probe)),c=theirs.find(l=>l.includes(probe));
   assert(o&&c,'the line with '+probe+' is in both files');
   assert.deepEqual(o,c,'the line with '+probe+' sits on the page in the same order as in Chromium\'s PDF')}
  // and read back in logical order, the Arabic-first line is what was typed (pdftotext keeps it; spaces aside)
  assert(marks(pdftotext(out)).split('\n').some(l=>squash(l)===squash(A)),'the Arabic-first line reads as typed');
  const view=await ed.executeJavaScript(`[...document.querySelectorAll('.kpdf-item-text')].map(e=>e.textContent).filter(t=>/ABC-123|Order/.test(t))`,true);
  assert.equal(view.length,2,'both boxes are on the page');
  return 'left to right on the page, same as Chromium: '+ours.find(l=>l.includes('ABC-123')).join(' ')+' / '+ours.find(l=>l.includes('Order')).join(' ');
 });

 const MARKS=['check','cross','dot','ring','box','boxcheck','date'],SHAPES=['ellipse','rect','arrow','line'];
 await step('every mark: ✓ ✗ ● ○ ☐ ☑ date, ellipse, rectangle, arrow, line; resize, move and colour',async()=>{
  const PG=2;let s=await state(ed);const base=s.pages[PG].list.length;
  for(const [i,m] of MARKS.entries())await addAt(ed,m,PG,80+i*60,640);
  for(const [i,m] of SHAPES.entries())await dragOn(ed,m,PG,60+i*120,690,90,50);
  s=await state(ed);const types=s.pages[PG].list.slice(base).map(i=>i.type);
  assert.deepEqual(types,['check','cross','dot','ring','box','boxcheck','text','ellipse','rect','arrow','line'],'all eleven placed');
  const stamp=s.pages[PG].list[base+6];assert.match(stamp.text,/^\d{2}\/\d{2}\/\d{4}$/,'the date tool writes today\'s date as text (dd/mm/yyyy)');
  // resize the ✓ by its corner
  const k=base,w0=s.pages[PG].list[k].w;
  await selectItem(ed,PG,k);const h=await rectOf(ed,itemSel(PG,k)+' [data-handle="resize"]');
  await drag(ed,{x:h.x+h.w/2,y:h.y+h.h/2},{x:h.x+h.w/2+30,y:h.y+h.h/2+30});
  s=await state(ed);const w1=s.pages[PG].list[k].w;assert(w1>=w0+15,'✓ resized '+w0+' -> '+w1);
  // move the ○
  const ring=s.pages[PG].list[base+3],zz=await z();
  {const r=await rectOf(ed,itemSel(PG,base+3));await drag(ed,{x:r.x+r.w/2,y:r.y+r.h/2},{x:r.x+r.w/2+40*zz,y:r.y+r.h/2-30*zz})}
  s=await state(ed);const moved=s.pages[PG].list[base+3];assert(Math.abs(moved.x-ring.x-40)<=3&&Math.abs(moved.y-ring.y+30)<=3,'○ moved: '+JSON.stringify({ring,moved}));
  // colour the ● red
  await selectItem(ed,PG,base+2);await click(ed,'#kpdfProps [data-swatch="red"]');
  s=await state(ed);const red=s.pages[PG].list[base+2].color;assert(red&&red[0]>.5&&red[1]<.4&&red[2]<.4,'● is red: '+JSON.stringify(red));
  key(ed,'Escape');
  const out=await saveCopy(ed,path.join(work,'marks.pdf'));
  const img=render(out,PG+1);const dot=s.pages[PG].list[base+2];
  const redPx=count(img,dot.x,dot.y,dot.x+dot.w,dot.y+dot.h,reddish);assert(redPx>20,'the red ● is red in the file: '+redPx+' px');
  const inks=s.pages[PG].list.slice(base).map(it=>it.type==='line'||it.type==='arrow'?1:count(img,Math.round(it.x)-2,Math.round(it.y)-2,Math.round(it.x+(it.w||40))+2,Math.round(it.y+(it.h||14))+2,dark)+count(img,Math.round(it.x),Math.round(it.y),Math.round(it.x+(it.w||40)),Math.round(it.y+(it.h||14)),reddish));
  assert(inks.every(n=>n>0),'every mark is drawn in the saved file: '+JSON.stringify(inks));
  return types.join(' ')+'; ✓ '+w0+'→'+w1+' pt, ○ moved 40,-30 pt, ● red ('+redPx+' red px in the file)';
 });

 await step('highlight, freehand drawing and whiteout (whiteout hides the text under it in the file)',async()=>{
  const PG=0;let s=await state(ed);const base=s.pages[PG].list.length;
  await dragOn(ed,'highlight',PG,60,112,475,22);
  await tool(ed,'ink');{const a=await pagePoint(ed,PG,100,250);const pts=[[0,0],[30,-20],[60,10],[90,-15],[120,5]];mouse(ed,'mouseMove',a.x,a.y);mouse(ed,'mouseDown',a.x,a.y);
   for(const [dx,dy] of pts){mouse(ed,'mouseMove',a.x+dx*a.z,a.y+dy*a.z,{modifiers:['leftbuttondown']});await pause(30)}mouse(ed,'mouseUp',a.x+120*a.z,a.y+5*a.z);await pause(160)}
  await dragOn(ed,'whiteout',PG,60,170,475,26);
  s=await state(ed);assert.deepEqual(s.pages[PG].list.slice(base).map(i=>i.type),['highlight','ink','whiteout']);
  const out=await saveCopy(ed,path.join(work,'hl-ink-white.pdf'));
  const img=render(out,PG+1);
  const yellow=count(img,60,112,535,134,yellowish),ink=count(img,95,225,225,260,dark),under=count(img,60,172,535,194,dark);
  assert(yellow>3000,'highlight is yellow in the file: '+yellow+' px, sample '+JSON.stringify(sample(img,300,116)));assert(ink>30,'the drawing is in the file: '+ink);assert.equal(under,0,'nothing shows through the whiteout: '+under);
  return 'yellow '+yellow+' px, ink '+ink+' px, 0 dark px under the whiteout';
 });

 await step('undo/redo across text, marks, shapes, highlight, drawing, whiteout, a font change and a delete',async()=>{
  await tool(ed,'select');key(ed,'Escape');
  let s=await state(ed);const total=s.pages.reduce((n,p)=>n+p.list.length,0),steps=s.undo;
  assert(steps>=total,'every change is undoable ('+steps+' steps for '+total+' items)');
  ed.focus();await ed.executeJavaScript('document.activeElement?.blur?.();document.querySelector("#kpdfMain").focus();1',true);
  for(let i=0;i<steps;i++){key(ed,'Z',['control']);await pause(25)}
  s=await state(ed);assert.equal(s.pages.reduce((n,p)=>n+p.list.length,0),0,'all undone');
  for(let i=0;i<steps;i++){key(ed,'Y',['control']);await pause(25)}
  s=await state(ed);assert.equal(s.pages.reduce((n,p)=>n+p.list.length,0),total,'all redone');
  // the toolbar buttons too
  await click(ed,'[data-act="undo"]');s=await state(ed);assert.equal(s.redo,1);await click(ed,'[data-act="redo"]');s=await state(ed);assert.equal(s.redo,0);
  return steps+' steps undone with Ctrl+Z and redone with Ctrl+Y ('+total+' items), toolbar undo/redo';
 });

 await step('find: Ctrl+F, count, next, Escape',async()=>{
  ed.focus();key(ed,'F',['control']);
  await until('find bar',()=>ed.executeJavaScript('!document.querySelector("#kpdfFind").hidden',true),3000);
  await type(ed,'الصفحة');
  const c1=await until('count',async()=>{const v=await ed.executeJavaScript('document.querySelector("#kpdfFindCount").textContent',true);return v?v:null},5000);
  assert.match(marks(c1),STR.found,'three pages name themselves: '+c1);
  key(ed,'Return');await pause(300);
  assert.match(marks(await ed.executeJavaScript('document.querySelector("#kpdfFindCount").textContent',true)),STR.found2);
  assert(await ed.executeJavaScript('document.querySelectorAll(".kpdf-hit").length>0',true),'hits are marked on the page');
  key(ed,'Escape');await pause(150);
  assert(await ed.executeJavaScript('document.querySelector("#kpdfFind").hidden',true),'Escape closes it');
  return c1+' → next';
 });

 await step('zoom steps: + and − buttons, Ctrl+= / Ctrl+− / Ctrl+0',async()=>{
  const read=()=>ed.executeJavaScript('document.querySelector("#kpdfZoom").textContent',true);
  const z0=await read();const seq=[z0];
  await click(ed,'.kpdf-zoom [data-act="zoom-in"]');seq.push(await read());
  await click(ed,'.kpdf-zoom [data-act="zoom-out"]');await click(ed,'.kpdf-zoom [data-act="zoom-out"]');seq.push(await read());
  ed.focus();key(ed,'=',['control']);await pause(200);seq.push(await read());
  key(ed,'-',['control']);await pause(200);seq.push(await read());
  key(ed,'0',['control']);await pause(200);seq.push(await read());
  const n=seq.map(v=>parseInt(v,10));
  assert(n[1]>n[0]&&n[2]<n[0]&&n[3]>n[2]&&n[4]<n[3]&&n[5]===100,'zoom went '+seq.join(' → '));
  assert(await ed.executeJavaScript('document.querySelector(".kpdf-sheet canvas")?.width>0',true),'pages redrawn');
  return seq.join(' → ');
 });

 await step('pages: insert a blank page, extract pages to a new file',async()=>{
  await sideTab(ed,'pages');
  let s=await state(ed);const n0=s.pages.length;
  await click(ed,'.kpdf-thumb[data-index="0"]');await click(ed,'.kpdf-pages-tools [data-act="insert-menu"]');await click(ed,'.kpdf-menu [data-act="insert"]');
  s=await state(ed);assert.equal(s.pages.length,n0+1);assert.equal(s.pages[1].src,null,'a blank page after page 1');
  await click(ed,'.kpdf-thumb[data-index="2"]');
  const r=await rectOf(ed,'.kpdf-thumb[data-index="3"]');ed.sendInputEvent({type:'mouseDown',x:Math.round(r.x+r.w/2),y:Math.round(r.y+r.h/2),button:'left',clickCount:1,modifiers:['control']});ed.sendInputEvent({type:'mouseUp',x:Math.round(r.x+r.w/2),y:Math.round(r.y+r.h/2),button:'left',clickCount:1,modifiers:['control']});await pause(200);
  const EXTRACT=path.join(work,'extract.pdf');await click(ed,'.kpdf-pages-tools [data-act="extract"]');await fillSaveDialog(ed,{file:EXTRACT});
  await until('extract written',()=>fs.existsSync(EXTRACT)&&fs.statSync(EXTRACT).size>0,15000);await pause(400);
  assert.equal(pdfinfoPages(EXTRACT),2,'two pages extracted');
  const texts=pdftotext(EXTRACT).split('\f');
  assert(squash(texts[0]).includes(squash('الصفحة الثانية'))&&squash(texts[1]).includes(squash('الصفحة الثالثة')),'pages 2 and 3 of the original, in order');
  return 'blank page inserted ('+(n0+1)+' pages), pages 3–4 of the view extracted to extract.pdf (2 pages, pdftotext order right)';
 });

 await step('text: this page / all pages, copy, save as .txt',async()=>{
  await sideTab(ed,'text');
  await click(ed,'[data-scope="page"]');
  const one=await until('page text',async()=>{const v=await ed.executeJavaScript('document.querySelector("#kpdfText").textContent',true);return v?v:null},5000);
  await click(ed,'[data-scope="all"]');
  const all=await until('all text',async()=>{const v=await ed.executeJavaScript('document.querySelector("#kpdfText").textContent',true);return v&&v.length>one.length?v:null},5000);
  for(const w of ['الصفحة الأولى','الصفحة الثانية','الصفحة الثالثة'])assert(squash(all).includes(squash(w)),'all pages: '+w);
  await clipboard.writeText('');await click(ed,'[data-act="copy-text"]');
  await until('clipboard',async()=>(await clipboard.readText())===all,3000).catch(async()=>{throw Error('clipboard holds '+JSON.stringify(String(await clipboard.readText()).slice(0,120))+' / panel '+JSON.stringify(all.slice(0,120)))});
  const TXT=path.join(work,'text.txt');nextSave=TXT;await click(ed,'[data-act="save-text"]');
  await until('txt',()=>fs.existsSync(TXT),5000);
  const txt=fs.readFileSync(TXT,'utf8');assert(txt.startsWith('\ufeff')&&txt.slice(1).replace(/\r\n/g,'\n')===all,'the .txt holds the same text (UTF-8 with BOM, CRLF)');
  return 'page '+one.split('\n').length+' lines, all '+all.split('\n').length+' lines, clipboard and text.txt identical';
 });

 await step('translate the whole file (on this device)',async()=>{
  await sideTab(ed,'translate');await click(ed,'[data-act="translate-all"]');
  const tr=await until('translation',async()=>{const s=await state(ed);return s.translation&&(s.translation.text||s.translation.message)?s.translation:null},90000);
  assert(tr.text,'translated: '+JSON.stringify(tr));
  assert(/[A-Za-z]{3}/.test(tr.text)&&tr.text.length>40,'English text: '+tr.text.slice(0,80));
  return '«'+tr.text.replace(/\s+/g,' ').slice(0,70)+'…»';
 });

 await step('capture the visible page with the capture add-on while the editor is in front',async()=>{
  const dir=path.join(downloads,'KINAN Screenshots');const before=fs.existsSync(dir)?fs.readdirSync(dir).length:0;
  const cap=await js('kinan.captureScreenshot({mode:"visible"})');
  assert.equal(cap.ok,true,JSON.stringify(cap));
  const img=nativeImage.createFromPath(path.join(dir,cap.files[0])),size=img.getSize(),b=img.toBitmap();const colours=new Set();for(let i=0;i<b.length;i+=4*101)colours.add(b[i]+','+b[i+1]+','+b[i+2]);
  assert(size.width>=1000&&colours.size>6,'the visible page, not blank: '+size.width+'x'+size.height+', '+colours.size+' colours');
  assert.equal(fs.readdirSync(dir).length,before+1);
  return size.width+'×'+size.height+' '+cap.files[0];
 });

 await step('print opens KINAN\'s print preview with the edited file',async()=>{
  const before=new Set(webContents.getAllWebContents().map(w=>w.id));
  await click(ed,'.kpdf-toolbar [data-act="print"]');
  const preview=await until('print preview',()=>webContents.getAllWebContents().find(w=>!before.has(w.id)&&!w.isDestroyed()&&/print-preview\.html/.test(w.getURL())),20000);
  await until('preview pages',()=>preview.executeJavaScript('document.readyState==="complete"',true),10000);
  const url=preview.getURL();
  await pause(800);
  try{const owner=BrowserWindow.fromWebContents(preview);if(owner&&owner!==win)owner.close();else await preview.executeJavaScript('window.close()',true)}catch{}
  return 'preview opened ('+url.split('/').pop().slice(0,40)+')';
 });

 await step('save over twice in a row, then save as and go on editing (Ctrl+S writes the new file)',async()=>{
  // what was done above is undone so this starts from the file; then two edits, each saved over the same file
  await addText(ed,0,60,700,'حفظ أول 1');await saveOver(ed,WORK);
  await addText(ed,0,60,730,'حفظ ثان 2');await saveOver(ed,WORK);
  let t=squash(pdftotext(WORK));assert(t.includes(squash('حفظ أول 1'))&&t.includes(squash('حفظ ثان 2')),'both saves are in the file');
  const AS=path.join(work,'saved-as.pdf');await saveVia(ed,{file:AS,kind:'draft'});
  await until('saved as',async()=>(await state(ed)).name==='saved-as.pdf'&&!(await state(ed)).dirty,20000);
  await until('saved as',async()=>fs.existsSync(AS)&&(await state(ed)).name==='saved-as.pdf'&&!(await state(ed)).dirty,20000);
  // (the tool's options flyout sits beside the rail over the page's right side, PDF24's layout: placed left of it)
  await addAt(ed,'check',0,300,700);assert.equal((await state(ed)).dirty,true,'editing goes on after «Save as»');
  const saves=dialogs.save.length;await saveOver(ed,AS);assert.equal(dialogs.save.length,saves,'Ctrl+S writes the new file without asking');
  const tab=await js('(()=>{const t=browser.tabs.find(x=>x.id===browser.activeId);return {title:t.title,src:t.pdfSource}})()');
  assert.equal(tab.title,'saved-as.pdf');assert.equal(tab.src,AS,'the tab follows the new file');
  return 'work.pdf saved twice; saved-as.pdf then a ✓ and Ctrl+S into saved-as.pdf; tab «'+tab.title+'»';
 });

 await step('reopen an edited file in a new tab and edit it again',async()=>{
  const AS=path.join(work,'saved-as.pdf');const ed2=await openFile(AS);
  await addText(ed2,0,60,760,'تعديل بعد إعادة الفتح');await saveOver(ed2,AS);
  const t=squash(pdftotext(AS));assert(t.includes(squash('حفظ أول 1'))&&t.includes(squash('تعديل بعد إعادة الفتح')),'old and new text');
  const p=fontRows(AS);assert(p.every(r=>r.embedded||r.name==='Helvetica'),'fonts embedded: '+JSON.stringify(p));
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return 'saved-as.pdf reopened, a box added and saved; pdftotext has the first save and the new text';
 });

 // Owner 2026-12-08: «Save» on the same version keeps the file editable. The items are drawn in the page for other
 // readers and also kept as data; KINAN brings them back as items, so a second save writes each of them once.
 const NAME='سامي محفوظ سالم 047585758',COMPANY='اسم الشركة Kinan Tech للتقنية';
 const occurrences=(text,needle)=>{const a=squash(text),b=squash(needle);let n=0,i=0;while((i=a.indexOf(b,i))!==-1){n++;i+=b.length}return n};
 const textLines=file=>marks(pdftotext(file)).normalize('NFKC').split('\n').map(l=>l.trim());
 const hasData=file=>fs.readFileSync(file).includes('KinanEditorData');
 const EDIT=path.join(work,'editable.pdf');fs.copyFileSync(fx.plain,EDIT);
 let editIds=null,reopened=null,fontsAfterFirst=null;
 const composer=()=>require('../ui/pdf-editor/pdf-compose.js').createComposer({PDFLib,fontkit:require('../vendor/pdf/fontkit.umd.min.js'),bidi:require('../vendor/pdf/bidi.min.js')()});
 const faceCount=file=>{const by={};for(const r of fontRows(file).filter(r=>r.name.includes('+'))){const k=r.name.split('+')[1];by[k]=(by[k]||0)+1}return by};
 await step('save over keeps the file editable: the items stay items after Save and after a reopen',async()=>{
  const e3=await openFile(EDIT);
  await addText(e3,0,60,300,NAME);await addText(e3,0,60,340,COMPANY);await addText(e3,0,60,380,'احذفني');
  await addAt(e3,'check',0,300,440);await addAt(e3,'check',0,360,440);key(e3,'Escape');
  await saveOver(e3,EDIT);
  let s=await state(e3);
  assert.deepEqual(s.pages[0].list.map(i=>i.type),['text','text','text','check','check'],'still items after Save: '+JSON.stringify(s.pages[0].list.map(i=>i.type)));
  assert(hasData(EDIT),'the file keeps the editor data');
  const t=pdftotext(EDIT);
  for(const w of [NAME,COMPANY,'احذفني'])assert.equal(occurrences(t,w),1,'«'+w+'» once in the file:\n'+t.slice(0,600));
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  const e4=await openFile(EDIT);reopened=e4;s=await state(e4);
  assert.equal(s.flattenedElsewhere,false);assert.equal(s.dirty,false,'a reopened file is not «unsaved»');
  assert.deepEqual(s.pages[0].list.map(i=>i.text||i.type),[NAME,COMPANY,'احذفني','check','check'],'the items come back in order');
  editIds=s.ids[0];assert(editIds.every(Boolean)&&new Set(editIds).size===5,'each has its own id: '+editIds);
  // the file the editor shows under the items has no copy of them (the same restore the editor runs)
  const base=await composer().restore(fs.readFileSync(EDIT));assert(base&&base.bytes,'restorable');
  const BASE=path.join(work,'editable-base.pdf');fs.writeFileSync(BASE,base.bytes);
  assert.equal(occurrences(pdftotext(BASE),'047585758'),0,'no drawn copy under the items');
  assert(squash(pdftotext(BASE)).includes(squash('الصفحة الأولى')),'the page\'s own text stays');
  fontsAfterFirst=faceCount(EDIT);
  return 'after Save: 5 items; reopened in a new tab: 5 items with ids, not unsaved, no copy under them';
 });

 await step('reopened: move and edit a text box, move a ✓, delete a box and a ✓, save again: one copy of each, in order',async()=>{
  const e4=reopened;
  let s=await state(e4);const zz=s.zoom*96/72;
  const n0=s.pages[0].list[0],c0=s.pages[0].list[3];
  // move the name 40 pt right, 10 pt down (it stays above the company line)
  await selectItem(e4,0,0);{const r=await rectOf(e4,itemSel(0,0));await drag(e4,{x:r.x+r.w/2,y:r.y+r.h/2},{x:r.x+r.w/2+40*zz,y:r.y+r.h/2+10*zz})}
  // edit the company line (a press on the selected box opens it, the caret at the end)
  await selectItem(e4,0,1);{const r=await rectOf(e4,itemSel(0,1));await clickAt(e4,r.x+r.w/2,r.y+r.h/2)}
  await until('editing',()=>e4.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),4000);
  await type(e4,' 2026');key(e4,'Escape');await pause(150);
  // move the first ✓ 100 pt down
  {const r=await rectOf(e4,itemSel(0,3));await drag(e4,{x:r.x+r.w/2,y:r.y+r.h/2},{x:r.x+r.w/2,y:r.y+r.h/2+100*zz})}
  // delete the second ✓, then «احذفني»
  await selectItem(e4,0,4);key(e4,'Delete');await pause(150);
  await selectItem(e4,0,2);key(e4,'Delete');await pause(150);key(e4,'Escape');
  s=await state(e4);
  assert.deepEqual(s.pages[0].list.map(i=>i.text||i.type),[NAME,COMPANY+' 2026','check'],'after the edits: '+JSON.stringify(s.pages[0].list.map(i=>i.text||i.type)));
  const n1=s.pages[0].list[0],c1=s.pages[0].list[2];
  assert(Math.abs(n1.x-n0.x-40)<=3&&Math.abs(n1.y-n0.y-10)<=3,'name moved: '+JSON.stringify([n0,n1]));
  assert(Math.abs(c1.y-c0.y-100)<=3,'✓ moved: '+JSON.stringify([c0,c1]));
  await saveOver(e4,EDIT);
  const t=pdftotext(EDIT),lines=textLines(EDIT);
  assert.equal(occurrences(t,NAME),1,'the name once');assert.equal(occurrences(t,'Kinan Tech'),1,'the company line once');
  assert.equal(occurrences(t,'احذفني'),0,'the deleted box is gone');
  assert(lines.includes(NAME),'«'+NAME+'» reads as typed:\n'+lines.join('\n').slice(0,600));
  assert(squash(t).includes(squash(COMPANY+' 2026')),'the edited company line: '+t.slice(0,600));
  assert(lines.indexOf(NAME)>=0&&lines.indexOf(NAME)<lines.findIndex(l=>l.includes('Kinan Tech')),'the name line (y 310) comes before the company line (y 340):\n'+lines.join('\n').slice(0,600));
  // only one font object for the family, and nothing left of the first save's drawing
  const byName=faceCount(EDIT);
  assert.deepEqual(byName,fontsAfterFirst,'pdffonts: the same fonts as after the first save, none left over from it');
  const img=render(EDIT,1);
  assert.equal(count(img,Math.round(c0.x)+2,Math.round(c0.y)+2,Math.round(c0.x+c0.w)-2,Math.round(c0.y+c0.h)-2,dark),0,'no ✓ left where it was');
  assert(count(img,Math.round(c1.x),Math.round(c1.y),Math.round(c1.x+c1.w),Math.round(c1.y+c1.h),dark)>0,'the ✓ where it was moved');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  const e5=await openFile(EDIT);s=await state(e5);
  assert.deepEqual(s.pages[0].list.map(i=>i.text||i.type),[NAME,COMPANY+' 2026','check'],'reopened again');
  assert.deepEqual(s.ids[0],[editIds[0],editIds[1],editIds[3]],'ids kept across saves');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return 'moved 40,10 / edited / ✓ moved 100 / two deleted; pdftotext: each text once, «'+NAME+'» as typed; pdffonts: '+JSON.stringify(byName);
 });

 await step('changed elsewhere: opens with its items fixed in the page, nothing lost, and saves on',async()=>{
  const OUT=path.join(work,'changed-elsewhere.pdf');
  {const doc=await PDFLib.PDFDocument.load(fs.readFileSync(EDIT));const page=doc.getPage(0),arr=page.node.Contents();
   const parts=arr.asArray().map(r=>{const st=doc.context.lookup(r);return Buffer.from(st instanceof PDFLib.PDFRawStream?PDFLib.decodePDFRawStream(st).decode():st.getContents())});
   page.node.set(PDFLib.PDFName.of('Contents'),doc.context.register(doc.context.flateStream(Buffer.concat(parts.flatMap(b=>[b,Buffer.from('\n')])))));
   fs.writeFileSync(OUT,await doc.save())}
  const e6=await openFile(OUT);let s=await state(e6);
  assert.equal(s.flattenedElsewhere,true,'the data no longer matches');assert.equal(s.pages[0].list.length,0,'no items: they are in the page');
  await addText(e6,0,60,600,'إضافة جديدة');await saveOver(e6,OUT);
  const t=pdftotext(OUT);
  assert.equal(occurrences(t,NAME),1,'the old text once');assert.equal(occurrences(t,'إضافة جديدة'),1,'the new text once');
  s=await state(e6);assert.deepEqual(s.pages[0].list.map(i=>i.text),['إضافة جديدة'],'the new box stays an item');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return 'opened fixed (0 items), a box added and saved; pdftotext: old and new text once each';
 });

 await step('«flattened copy» keeps no editor data: its items are page content only',async()=>{
  const e7=await openFile(EDIT);const FLAT=path.join(work,'flat-copy.pdf');await saveVia(e7,{file:FLAT,kind:'final'});
  await until('flat copy',()=>fs.existsSync(FLAT)&&fs.statSync(FLAT).size>0,20000);await pause(400);
  assert(!hasData(FLAT),'no editor data in the flattened copy');
  assert.equal(occurrences(pdftotext(FLAT),NAME),1,'its text is drawn once');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  const e8=await openFile(FLAT);assert.equal((await state(e8)).pages[0].list.length,0,'a flattened copy opens with no items');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return 'flat-copy.pdf: no data, text once, opens with no items';
 });

 await step('a PDF with no fields: the fields panel says so and «write anywhere» works',async()=>{
  const ed3=await openFile(PLAIN);const s=await state(ed3);
  assert.equal(s.fields.length,0);assert.equal(s.panel,'pages','opens on the pages panel');
  await sideTab(ed3,'fields');
  assert(await ed3.executeJavaScript('!!document.querySelector("#kpdfPanelBody .kpdf-note")',true),'a note instead of a list');
  await addText(ed3,0,100,300,'كتابة حرة');assert.equal((await state(ed3)).pages[0].list.length,1);
  await closeDiscard(await js('browser.activeId'));await pause(400);
  return 'no fields; note shown; free text typed';
 });

 await step('a 50-page file: opens, pages are drawn as they come into view, the last page renders',async()=>{
  const t0=Date.now();const big=await openFile(path.join(work,'big-50.pdf'));const ms=Date.now()-t0;
  const s=await state(big);assert.equal(s.pages.length,50);
  const drawn=await big.executeJavaScript('document.querySelectorAll(".kpdf-sheet canvas.kpdf-canvas").length',true);
  assert(drawn<=12,'only the pages near the view are drawn at first: '+drawn);
  await big.executeJavaScript('document.querySelector(".kpdf-sheet[data-index=\\"49\\"]").scrollIntoView();1',true);
  await until('last page drawn',()=>big.executeJavaScript('!!document.querySelector(".kpdf-sheet[data-index=\\"49\\"] canvas.kpdf-canvas")',true),10000);
  await until('page 50 in the status bar',async()=>/50/.test(await big.executeJavaScript('document.querySelector("#kpdfPageOf").textContent',true)),3000);
  const after=await big.executeJavaScript('document.querySelectorAll(".kpdf-sheet canvas.kpdf-canvas").length',true);
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return 'opened in '+ms+' ms; '+drawn+' of 50 pages drawn at first, '+after+' after jumping to page 50';
 });

 await step('password: wrong, then right (read-only); cancel leaves the start page',async()=>{
  let e=await openEditorTab();nextOpen=LOCKED;await click(e,'[data-act="open-file"]');
  await rectOf(e,'.kpdf-dialog input[type="password"]');await click(e,'.kpdf-dialog input[type="password"]');await type(e,'0000');key(e,'Return');
  const wrong=await until('wrong-password note',()=>e.executeJavaScript('document.querySelector(".kpdf-dialog p")?.textContent||""',true).then(v=>v===STR.wrong?v:null),5000);
  await click(e,'.kpdf-dialog input[type="password"]');await type(e,'1234');key(e,'Return');
  const s=await loaded(e,'locked.pdf');assert.equal(s.readOnly,true,'read-only');
  assert(await e.executeJavaScript('!!document.querySelector(".kpdf-banner")',true),'the locked banner shows');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  e=await openEditorTab();nextOpen=LOCKED;await click(e,'[data-act="open-file"]');
  await rectOf(e,'.kpdf-dialog input[type="password"]');key(e,'Escape');await pause(400);
  assert(await e.executeJavaScript('!document.querySelector(".kpdf-dialog")&&!!document.querySelector("[data-act=open-file]")',true),'cancel: back on the start page');
  assert.equal(await e.executeJavaScript('window.__kpdfState().pages.length',true),0,'nothing opened');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return '«'+wrong+'» then opened read-only; Escape cancelled to the start page';
 });

 await step('a corrupt PDF and a non-PDF: a clear message, the editor keeps working',async()=>{
  const e=await openEditorTab();
  nextOpen=path.join(work,'corrupt.pdf');await click(e,'[data-act="open-file"]');
  const m1=await until('error',()=>e.executeJavaScript('document.querySelector(".kpdf-error")?.textContent||""',true),8000);
  assert.equal(m1,STR.errOpen);
  nextOpen=path.join(work,'notes.pdf');await click(e,'[data-act="open-file"]');
  const m2=await until('error 2',()=>e.executeJavaScript('document.querySelector(".kpdf-error")?.textContent||""',true).then(v=>v&&v!==m1?v:null),8000);
  assert.equal(m2,STR.notPdf);
  nextOpen=PLAIN;await click(e,'[data-act="open-file"]');await loaded(e,'plain.pdf');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return '«'+m1+'», «'+m2+'», then plain.pdf opened in the same tab';
 });

 await step('a scanned page: the text panel says the page is an image',async()=>{
  const e=await openFile(path.join(work,'scanned.pdf'));
  await sideTab(e,'text');
  const note=await until('scan note',()=>e.executeJavaScript('(()=>{const n=document.querySelector("#kpdfScanNote");return n&&!n.hidden?n.textContent:null})()',true),5000);
  assert(note.includes(STR.scanned),note);
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return '«'+note+'»';
 });

 await step('two editor tabs at once: each keeps its own file, edits and unsaved state',async()=>{
  const A=await openFile(PLAIN),aTab=await js('browser.activeId');
  const B=await openFile(FORM),bTab=await js('browser.activeId');
  await addAt(B,'check',0,500,560);
  await js('kinan.activate('+aTab+')');await pause(400);
  await addText(A,0,100,300,'في التبويب الأول');
  const [sa,sb]=[await state(A),await state(B)];
  assert.equal(sa.name,'plain.pdf');assert.equal(sb.name,'form.pdf');
  assert.deepEqual(sa.pages[0].list.map(i=>i.type),['text']);assert.deepEqual(sb.pages[0].list.map(i=>i.type),['check']);
  const tabs=await js('browser.tabs.filter(t=>t.pdfEditor).map(t=>({id:t.id,dirty:!!t.pdfDirty,title:t.title}))');
  assert(tabs.find(t=>t.id===aTab).dirty&&tabs.find(t=>t.id===bTab).dirty,'both tabs show unsaved: '+JSON.stringify(tabs));
  await closeDiscard(aTab);await closeDiscard(bTab);await pause(500);
  return 'plain.pdf with a text box, form.pdf with a ✓, both unsaved, independent';
 });

 await step('private window: the editor opens there, looks private, saves a copy',async()=>{
  const before=new Set(BrowserWindow.getAllWindows().map(w=>w.id));
  await js('kinan.private()');
  const pw=await until('private window',()=>BrowserWindow.getAllWindows().find(w=>!before.has(w.id)&&w.webContents.getURL().endsWith('/ui/index.html')),10000);
  await until('private shell ready',()=>js('typeof browser!=="undefined"&&!!browser.activeId',pw),20000);
  const e=await openFile(PLAIN,pw);
  assert(await e.executeJavaScript('document.body.classList.contains("private-mode")',true),'the editor wears the private look');
  await addText(e,0,100,300,'نافذة خاصة');
  const out=await saveCopy(e,path.join(work,'private-copy.pdf'));
  assert(squash(pdftotext(out)).includes(squash('نافذة خاصة')));
  promptAnswer=1;pw.close();await pause(800);
  return 'private-mode editor, private-copy.pdf written';
 });

 await step('the add-on switched off with an editor tab open: the tab keeps working and saving, nothing new opens',async()=>{
  const e=await openFile(PLAIN);const tabId=await js('browser.activeId');
  await js('kex.openSettings("extensions")');
  await until('card',()=>js('!!document.querySelector(\'[data-kx-pref="pdfEditorEnabled"]\')'),8000);
  await js(`(()=>{const x=document.querySelector('[data-kx-pref="pdfEditorEnabled"]');if(x.checked)x.click();return true})()`);
  assert.equal(await js('pref.pdfEditorEnabled'),false);
  await js('kinan.activate('+tabId+')');await pause(400);
  assert(await js('browser.tabs.some(t=>t.id==='+tabId+'&&t.pdfEditor)'),'the open editor tab stays');
  await addText(e,0,100,320,'بعد الإيقاف');const out=await saveCopy(e,path.join(work,'after-off.pdf'));
  assert(squash(pdftotext(out)).includes(squash('بعد الإيقاف')),'and still saves');
  const count=editors().length;assert.equal(await js('openPdfEditor().then(v=>v)'),false,'nothing new opens while off');await pause(400);assert.equal(editors().length,count);
  await js('kex.openSettings("extensions")');await until('card',()=>js('!!document.querySelector(\'[data-kx-pref="pdfEditorEnabled"]\')'),8000);
  await js(`(()=>{const x=document.querySelector('[data-kx-pref="pdfEditorEnabled"]');if(!x.checked)x.click();return true})()`);
  assert.equal(await js('pref.pdfEditorEnabled'),true);
  await closeDiscard(tabId);await pause(300);
  return 'open tab edited and saved after switching off; openPdfEditor() refused; switched back on';
 });

 await step('shortcut: changed in Settings › Shortcuts (the new key opens the editor), a used key refused',async()=>{
  await js('kex.openSettings("shortcuts")');
  const input='[data-shortcut-capture="pdfEditor"]';
  // a key no command uses yet (Ctrl+Alt+E is «saved sessions»)
  const free=await js(`(()=>{const b=KINAN_SHORTCUTS.bindings(browser.shortcuts||{}),used=new Set(Object.values(b));return ['Ctrl+Alt+K','Ctrl+Alt+J','Ctrl+Alt+U','Ctrl+Shift+E'].find(k=>!used.has(k)&&!KINAN_SHORTCUTS.reserved(k))})()`);
  assert(free,'a free key');const [m1,m2,letter]=[...free.split('+').slice(0,-1).map(x=>x.toLowerCase()==='ctrl'?'control':x.toLowerCase()),free.split('+').pop()];
  await until('shortcut row',()=>js('!!document.querySelector(\''+input+'\')'),8000);
  const r=await until('input rect',()=>js(`(()=>{const el=document.querySelector('${input}');el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`),5000);
  win.webContents.focus();await clickAt(win.webContents,r.x,r.y);await js(`document.querySelector('${input}').focus(),1`);await pause(150);
  key(win.webContents,letter,[m1,m2]);
  await until('saved',()=>js('browser.shortcuts&&browser.shortcuts.pdfEditor==='+JSON.stringify(free)),5000).catch(async()=>{throw Error('not saved: '+JSON.stringify(await js(`({focus:document.activeElement?.outerHTML?.slice(0,160),status:document.querySelector('#shortcutStatus')?.textContent,now:browser.shortcuts?.pdfEditor})`)))});
  // a key another command uses (Ctrl+T, a new tab) is refused and the binding stays
  await clickAt(win.webContents,r.x,r.y);await js(`document.querySelector('${input}').focus(),1`);await pause(150);key(win.webContents,'T',['control']);await pause(600);
  const status=await js('document.querySelector("#shortcutStatus")?.textContent||""');
  assert.equal(await js('browser.shortcuts.pdfEditor'),free,'the used key was refused');
  assert(status.length>0,'the refusal is said: '+status);
  await js('typeof closeDialog==="function"&&closeDialog(),true');await js('kinan.newTab("about:blank").then(id=>kinan.activate(id))');await pause(400);
  const before=new Set(editors().map(w=>w.id));win.webContents.focus();key(win.webContents,letter,[m1,m2]);
  await until('editor from '+free,()=>editors().find(w=>!before.has(w.id)),8000);
  await js('kinan.shortcutsSet("pdfEditor","Ctrl+Shift+F").then(r=>{if(r.ok)browser.shortcuts=r.bindings;return r.ok})');
  return free+' saved and opens the editor; Ctrl+T refused («'+status+'»)';
 });

 await step('light and dark: the editor follows the shell theme (colours and scheme)',async()=>{
  const e=await openFile(PLAIN);
  const read=()=>e.executeJavaScript('({bg:getComputedStyle(document.querySelector(".kpdf-bars")).backgroundColor,scheme:getComputedStyle(document.documentElement).colorScheme,dir:document.documentElement.dir,save:document.querySelector("#kpdfSave span").textContent})',true);
  await js("setTheme('soft');1");await pause(1500);const light=await read();
  await js("setTheme('midnight');1");await pause(1500);const darkLook=await read();
  // the bar's fill (batch2 11: half-clear on .kpdf-bars, the bars inside it have none of their own)
  // lightness 0..1: oklch() gives it first, color(srgb) its 0..1 channels and rgb() its 0..255 ones through the usual weights
  const lum=c=>{const m=c.match(/[\d.]+/g).map(Number);return /^oklch/.test(c)?m[0]:/^color\(srgb/.test(c)?(.2126*m[0]+.7152*m[1]+.0722*m[2]):(.2126*m[0]+.7152*m[1]+.0722*m[2])/255};
  assert(lum(darkLook.bg)<lum(light.bg)-.3,'darker toolbar in the dark theme: '+light.bg+' / '+darkLook.bg);
  assert.equal(darkLook.scheme,'dark');assert.equal(light.dir,EN?'ltr':'rtl');assert.equal(light.save,STR.save);
  await js("setTheme('soft');1");await pause(800);
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return LANG+' '+light.dir+' «'+light.save+'»; toolbar '+light.bg+' → '+darkLook.bg+', scheme '+light.scheme+' → '+darkLook.scheme;
 });

 // ---- editor pro (owner 2026-12-08 18:45) --------------------------------------------------------------------
 await step('pro 1: the editor stays on screen under every shell overlay (sidebar, add-ons, screenshot, downloads, menu)',async()=>{
  const e=await openFile(PLAIN);
  const view=()=>win.contentView.children.find(v=>v.webContents===e);
  const zoom=win.webContents.getZoomFactor()||1;
  // Nothing opaque of the shell over the editor's page area while the overlay is up: every element the shell has
  // under the middle of the page lets the editor show through (the popover itself excepted).
  const probe=async label=>{
   const v=view();assert(v,'the editor view is still in the window ('+label+')');
   const b=v.getBounds();const x=(b.x+b.width*.55)/zoom,y=(b.y+b.height*.6)/zoom;
   const cover=await js(`(()=>{const out=[];for(const el of document.elementsFromPoint(${x},${y})){if(el.closest('#addonsLauncher,#screenshotPopover,#downloadsPopover,#menu,#quickSidebar,.toolbar-more-menu,[role=menu],[role=dialog]'))continue;
    const cs=getComputedStyle(el),bg=cs.backgroundColor,img=cs.backgroundImage;const c=document.createElement('canvas').getContext('2d');c.clearRect(0,0,1,1);c.fillStyle=bg;c.fillRect(0,0,1,1);const alpha=c.getImageData(0,0,1,1).data[3]/255;
    if(cs.visibility!=='hidden'&&cs.display!=='none'&&Number(cs.opacity)>0&&(alpha>0.02||img!=='none'))out.push((el.id||el.tagName)+':'+bg+(img!=='none'?' '+img.slice(0,40):''))}return out})()`);
   assert.deepEqual(cover,[],'opaque shell layers over the editor with '+label+': '+cover.join(' | '));
   assert(await e.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")&&document.visibilityState==="visible"',true),'the editor still draws its page ('+label+')');
  };
  const open=[['sidebar','(()=>{const b=document.body,q=$("quickSidebar");b.dataset.kpdfAuto=b.classList.contains("kx-sidebar-auto")?"1":"";b.classList.add("kx-sidebar-auto");if(q)q.hidden=false;setSidebarPeek(true)})()','(()=>{setSidebarPeek(false);if(!document.body.dataset.kpdfAuto)document.body.classList.remove("kx-sidebar-auto")})()'],['add-ons','openAddonsLauncher()','closeAllPopups()'],['screenshot','openScreenshotPopover()','closeAllPopups()'],
   ['downloads','openDownloadsPopover?openDownloadsPopover():$("downloadsToolbar").click()','closeAllPopups()'],['menu','$("mainmenu").click()','closeAllPopups()']];
  const done=[];
  for(const [label,on,off] of open){
   // the sidebar peeks in its own view over the page now (kx-sidebar-ghost) rather than as a shell overlay
   await js(on+';1');await until('overlay '+label,()=>js('hasOpenOverlay()||document.body.classList.contains("kx-sidebar-ghost")'),4000);await pause(250);
   await probe(label);done.push(label);if(label==='sidebar')await shot(e,'editor-sidebar-open');
   await js(off+';1');await pause(250);
  }
  await closeDiscard(await js('browser.activeId'));await pause(300);
  return 'editor visible with '+done.join(', ');
 });

 await step('pro 2: unsaved changes on close are asked in KINAN\'s own dialog (Save / Close without saving / Cancel), never a Windows box',async()=>{
  const F=path.join(work,'close-ask.pdf');fs.copyFileSync(PLAIN,F);
  const e=await openFile(F);const id=await js('browser.activeId');const native=dialogs.prompts.length;
  await addText(e,0,90,300,EN?'close me':'أغلقني');
  await until('dirty',async()=>(await js('browser.tabs.find(t=>t.id==='+id+')')).pdfDirty===true,5000);
  await js('kinan.closeTab('+id+')');
  const look=await until('dialog',()=>e.executeJavaScript(`(()=>{const d=document.querySelector('.kpdf-dialog[data-dialog="close"]');if(!d)return null;return {title:d.querySelector('h2').textContent,buttons:[...d.querySelectorAll('.kpdf-dialog-row button')].map(b=>b.textContent),
   bg:getComputedStyle(d.querySelector('.kpdf-dialog-card')).backgroundColor,focus:document.activeElement?.dataset?.answer||''}})()`,true),5000);
  assert.deepEqual(look.buttons,EN?['Cancel','Close without saving','Save']:['إلغاء','إغلاق دون حفظ','حفظ'],'the three answers: '+JSON.stringify(look));
  assert.equal(look.focus,'save','«Save» has the focus');await shot(e,'unsaved-close');
  // Escape = Cancel: the tab and its changes stay
  e.focus();key(e,'Escape');await pause(300);
  assert(await js('browser.tabs.some(t=>t.id==='+id+')'),'Escape keeps the tab');assert.equal((await state(e)).dirty,true);
  // Save: the file is written and the tab closes
  const before=fs.statSync(F).mtimeMs;
  // «Save» opens KINAN's save dialog; «same name» asks again before replacing the original, then the tab closes
  await js('kinan.closeTab('+id+')');await until('ask again',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="close"]\')',true),5000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="save"].kpdf-btn\').click(),1',true);
  await fillSaveDialog(e,{original:true,kind:'final'}).catch(()=>{});
  await until('tab closed',async()=>!(await js('browser.tabs.some(t=>t.id==='+id+')')),15000);
  assert(fs.statSync(F).mtimeMs!==before&&squash(pdftotext(F)).includes(squash(EN?'close me':'أغلقني')),'«Save» wrote the file before closing');
  assert.equal(dialogs.prompts.length,native,'no Windows message box was shown');
  return '«'+look.title+'» ['+look.buttons.join(' | ')+'], Escape kept it, «Save» saved and closed; 0 native boxes';
 });

 await step('pro 3: drag and drop - a picture file lands as an image item where it falls, PDF pages on the page list and on a page (asked in KINAN\'s dialog), web text, a link and pictures (data: and http) from another page',async()=>{
  const e=await openFile(PLAIN);const n0=(await state(e)).pages.length;
  const pdfB64=fs.readFileSync(FORM).toString('base64'),pdfPages=pdfinfoPages(FORM);
  // a picture file onto page 1 at (200,300): an image item centred there
  await dropOn(e,{page:0,x:200,y:300,files:[{kind:'png',name:'red.png',w:120,h:80}]});
  let s=await until('image item',async()=>{const v=await state(e);return v.pages[0].list.find(i=>i.type==='image')?v:null},5000);
  const img=s.pages[0].list.find(i=>i.type==='image');
  assert(Math.abs(img.x+img.w/2-200)<2&&Math.abs(img.y+img.h/2-300)<2,'centred where it fell: '+JSON.stringify(img));
  assert(await e.executeJavaScript('!!document.querySelector(".kpdf-item-image img[src^=blob]")',true),'drawn on the page');
  // a PDF onto the page list: its pages go in before the page it fell on
  await sideTab(e,'pages');
  await dropOn(e,{selector:'.kpdf-thumb[data-index="1"]',files:[{name:'form.pdf',type:'application/pdf',b64:pdfB64}]});
  s=await until('pages inserted',async()=>{const v=await state(e);return v.pages.length===n0+pdfPages?v:null},8000);
  assert(s.pages[1].src>=n0&&s.pages[0].src===0,'inserted at index 1: '+JSON.stringify(s.pages.map(p=>p.src)));
  // a PDF onto a page: KINAN's dialog asks; «Insert its pages» puts them after that page
  await dropOn(e,{page:0,x:100,y:100,files:[{name:'form.pdf',type:'application/pdf',b64:pdfB64}]});
  await until('drop dialog',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="drop-pdf"] [data-answer="insert"]\')',true),5000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="insert"]\').click(),1',true);
  s=await until('pages inserted again',async()=>{const v=await state(e);return v.pages.length===n0+2*pdfPages?v:null},8000);
  // text and a link from a web page
  await dropOn(e,{page:0,x:80,y:500,strings:{'text/plain':EN?'Dropped words':'نص مسحوب من صفحة'}});
  await dropOn(e,{page:0,x:80,y:560,strings:{'text/uri-list':'https://example.com/a?b=1','text/plain':'https://example.com/a?b=1'}});
  // a picture inside dragged HTML (data:) and a picture by its web address (through main, from a local server)
  const dataPng=await e.executeJavaScript('(()=>{const c=document.createElement("canvas");c.width=30;c.height=30;const g=c.getContext("2d");g.fillStyle="#0a6";g.fillRect(0,0,30,30);return c.toDataURL("image/png")})()',true);
  await dropOn(e,{page:0,x:400,y:600,strings:{'text/html':'<img src="'+dataPng+'">','text/uri-list':'https://site.test/x.png'}});
  const http=require('node:http');const png=Buffer.from(dataPng.split(',')[1],'base64');
  const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'image/png','content-length':png.length});r.end(png)});await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port+'/pic.png';
  await dropOn(e,{page:0,x:450,y:700,strings:{'text/uri-list':url,'text/plain':url}});
  s=await until('all dropped',async()=>{const v=await state(e);const l=v.pages[0].list;return l.filter(i=>i.type==='image').length===3&&l.filter(i=>i.type==='text').length===2?v:null},8000);
  server.close();
  const texts=s.pages[0].list.filter(i=>i.type==='text').map(i=>i.text);
  assert.deepEqual(texts,[EN?'Dropped words':'نص مسحوب من صفحة','https://example.com/a?b=1']);
  // saved: the pictures are in the file
  const out=await saveCopy(e,path.join(work,'dropped.pdf'));
  assert.equal(pdfinfoPages(out),n0+2*pdfPages,'all pages saved');
  const r=render(out,1);const red=count(r,Math.round(img.x),Math.round(img.y),Math.round(img.x+img.w),Math.round(img.y+img.h),reddish);
  assert(red>img.w*img.h*.6,'the dropped picture is in the saved page ('+red+' red px)');
  await closeDiscard(await js('browser.activeId'));
  return 'image at the drop point; '+pdfPages+' pages ×2 (list + dialog); text, link, data: and http pictures; dropped.pdf '+(n0+2*pdfPages)+' pages, '+red+' red px';
 });

 await step('pro 4: a press beside the box being typed in ends the typing and returns to selecting; a press on an item selects it with handles (move, resize); a press on empty paper or the grey lets go',async()=>{
  const e=await openFile(PLAIN);
  await tool(e,'text');let p=await pagePoint(e,0,90,260);await clickAt(e,p.x,p.y);
  await until('typing',async()=>(await state(e)).editing,4000);await type(e,EN?'Click outside':'انقر خارجه');
  p=await pagePoint(e,0,400,620);await clickAt(e,p.x,p.y);
  let s=await state(e);
  assert.equal(s.editing,false,'typing ended');assert.equal(s.tool,'select','back to selecting');
  assert.equal(s.pages[0].list.filter(i=>i.type==='text').length,1,'no second box was opened by that press');
  const k=s.pages[0].list.findIndex(i=>i.type==='text');const before={x:s.pages[0].list[k].x,y:s.pages[0].list[k].y};
  // one press on the box: selected, with its handle, not typing
  const r=await rectOf(e,itemSel(0,k));await clickAt(e,r.x+r.w/2,r.y+r.h/2);
  s=await state(e);assert.deepEqual(s.sel,{page:0,index:k},'selected');assert.equal(s.editing,false,'not typing on the first press');
  assert(await e.executeJavaScript(`!!document.querySelector('${itemSel(0,k)}.is-selected [data-handle="resize"]')`,true),'with its resize handle');
  // drag it: moved
  const r2=await rectOf(e,itemSel(0,k));await drag(e,{x:r2.x+r2.w/2,y:r2.y+r2.h/2},{x:r2.x+r2.w/2+60,y:r2.y+r2.h/2+30});
  s=await state(e);const moved=s.pages[0].list[k];assert(moved.x>before.x+25&&moved.y>before.y+12,'moved: '+JSON.stringify([before,moved]));
  // empty paper lets go
  p=await pagePoint(e,0,450,750);await clickAt(e,p.x,p.y);s=await state(e);assert.equal(s.sel,null,'empty paper lets go');
  assert(!(await e.executeJavaScript('!!document.querySelector(".kpdf-item.is-selected")',true)),'no item drawn selected');
  // a mark: select by a press, Escape lets go too; the grey around the page lets go
  await addAt(e,'check',0,300,300);await tool(e,'select');
  const m=(await state(e)).pages[0].list.length-1;await selectItem(e,0,m);assert.deepEqual((await state(e)).sel,{page:0,index:m});
  const g=await e.executeJavaScript('(()=>{const s=document.querySelector(".kpdf-sheet").getBoundingClientRect(),m=document.querySelector("#kpdfMain").getBoundingClientRect();return {x:(m.left+s.left)/2,y:m.top+m.height/2}})()',true);
  await clickAt(e,g.x,g.y);assert.equal((await state(e)).sel,null,'a press on the grey lets go: '+JSON.stringify(g)+' '+await e.executeJavaScript(`(document.elementFromPoint(${g.x},${g.y})||{}).className`,true));
  await closeDiscard(await js('browser.activeId'));
  return 'typing ended by a press outside (tool → select), box selected with a handle on one press, moved '+Math.round(moved.x-before.x)+','+Math.round(moved.y-before.y)+', let go on paper and on the grey';
 });

 await step('pro 5: colours - the editor\'s own chooser (ready colours, recent, hue strip and field, hex) for marks, text, highlight and pen; no <input type=color>',async()=>{
  const e=await openFile(PLAIN);
  const near=(a,b)=>a&&b&&a.every((v,i)=>Math.abs(v-b[i])<.01);
  const hex2=x=>[1,3,5].map(i=>Math.round(parseInt(x.slice(i,i+2),16)/255*1000)/1000);
  // the tool colour: a ready colour, then a ✓ takes it (the pointer has no colour of its own, owner 2026-12-11)
  await tool(e,'check');await click(e,'[data-act="tool-colour"]');await until('chooser',()=>e.executeJavaScript('!!document.querySelector(".kpdf-color")',true),3000);
  const preset=await e.executeJavaScript('document.querySelectorAll(".kpdf-color .kpdf-cswatch[data-group=preset]")[37].dataset.colour',true);
  await click(e,'.kpdf-color .kpdf-cswatch[data-colour="'+preset+'"]');
  assert(!(await e.executeJavaScript('!!document.querySelector(".kpdf-color")',true)),'a ready colour picks and closes');
  await addAt(e,'check',0,120,200);let s=await state(e);const chk=s.pages[0].list.at(-1);
  assert(near(chk.color,hex2(preset)),'the ✓ has the chosen colour '+preset+': '+JSON.stringify(chk.color));
  // a text box: hex typed in the format bar's chooser
  await addText(e,0,200,260,EN?'Coloured':'ملوّن');s=await state(e);const k=s.pages[0].list.length-1;
  await selectItem(e,0,k);await click(e,'#kpdfProps [data-act="colour"]');
  await until('chooser',()=>e.executeJavaScript('!!document.querySelector(".kpdf-color .kpdf-chex")',true),3000);
  await e.executeJavaScript('(()=>{const i=document.querySelector(".kpdf-color .kpdf-chex");i.focus();i.select();return 1})()',true);
  await type(e,'#123abc');key(e,'Return');await pause(200);
  s=await state(e);assert(near(s.pages[0].list[k].color,hex2('#123abc')),'hex #123abc: '+JSON.stringify(s.pages[0].list[k].color));
  // the field and the hue strip: a pure-ish red from the strip's start and the field's top-right corner, then Apply
  await selectItem(e,0,k);await click(e,'#kpdfProps [data-act="colour"]');
  await shot(e,'colour-chooser');
  const hue=await rectOf(e,'.kpdf-color .kpdf-chue');await clickAt(e,hue.x+2,hue.y+hue.h/2);
  const f=await rectOf(e,'.kpdf-color .kpdf-cfield');await clickAt(e,f.x+f.w-4,f.y+3);
  const recent=await e.executeJavaScript('[...document.querySelectorAll(".kpdf-color .kpdf-cswatch[data-group=recent]")].map(b=>b.dataset.colour)',true);
  await click(e,'.kpdf-color [data-act="colour-apply"]');
  s=await state(e);const red=s.pages[0].list[k].color;assert(red[0]>.9&&red[1]<.1&&red[2]<.1,'the field gives red: '+JSON.stringify(red));
  assert(recent.includes('#123abc')&&recent.includes(preset),'recent colours keep the last ones: '+recent.join(' '));
  // highlight and pen in a chosen colour
  await tool(e,'highlight');await click(e,'[data-act="tool-colour"]');await click(e,'.kpdf-color .kpdf-cswatch[data-colour="#000000"]').catch(()=>{});
  await tool(e,'highlight');await click(e,'[data-act="tool-colour"]');
  const green=await e.executeJavaScript('document.querySelectorAll(".kpdf-color .kpdf-cswatch[data-group=preset]")[44].dataset.colour',true);
  await click(e,'.kpdf-color .kpdf-cswatch[data-colour="'+green+'"]');
  await dragOn(e,'highlight',0,100,640,200,20);s=await state(e);assert(near(s.pages[0].list.at(-1).color,hex2(green)),'highlight in '+green);
  await tool(e,'ink');await click(e,'[data-act="tool-colour"]');await click(e,'.kpdf-color .kpdf-cswatch[data-colour="'+preset+'"]');
  await dragOn(e,'ink',0,100,700,200,40);s=await state(e);assert(near(s.pages[0].list.at(-1).color,hex2(preset)),'pen in '+preset);
  assert.equal(await e.executeJavaScript('document.querySelectorAll("input[type=color]").length',true),0,'no native colour input anywhere');
  const out=await saveCopy(e,path.join(work,'colours.pdf'));const r=render(out,1);
  const reds=count(r,190,250,330,300,reddish);assert(reds>20,'the red text is red in the file ('+reds+' px)');
  await closeDiscard(await js('browser.activeId'));
  return 'preset '+preset+' on a ✓, #123abc by hex, red from the field, highlight '+green+', pen '+preset+'; recent: '+recent.slice(0,3).join(' ')+'; '+reds+' red px in colours.pdf';
 });

 await step('pro 6: tools by function - groups (marks, shapes, draw, insert) show their last tool with a list of the rest; new marks, polyline, highlighter pen, eraser; width, fill, opacity, size; one key per tool',async()=>{
  const e=await openFile(PLAIN);
  // PDF24's rail (Sami 2026-12-13): four groups on the rail, every other tool in «more»
  const groups=await e.executeJavaScript('[...document.querySelectorAll(".kpdf-rail-group")].map(g=>[...g.querySelectorAll("[data-tool],[data-group-more]")].map(b=>b.dataset.tool||b.dataset.groupMore).join(" "))',true);
  assert.deepEqual(groups,['select hand text','ink marker highlight eraser','shapes underline strike date','image stamp signature qr more'],'groups: '+groups.join(' | '));
  // the «more» list: every other tool with its name (the marks among them); picking one shows it on the «more» button
  await click(e,'[data-group-more="more"]');
  const rows=await e.executeJavaScript('[...document.querySelectorAll(".kpdf-menu [data-tool]")].map(b=>b.dataset.tool+"|"+b.querySelector(".kpdf-menu-label").textContent)',true);
  await shot(e,'toolbar-marks-open');
  assert(rows.length>=14&&rows.every(r=>r.split('|')[1].length>1),'every mark named: '+rows.join(', '));
  await click(e,'.kpdf-menu [data-tool="star"]');
  assert(await e.executeJavaScript('!!document.querySelector(\'.kpdf-group[data-group="more"] > [data-group-more][aria-pressed="true"] svg.ki-star-filled\')',true),'the star now shows on the «more» button');
  const NEW=['checkbold','boxcross','star','dash','aright','aleft','aup','adown'];
  // size option before placing: 24 pt
  await propPick(e,'size-24');
  for(const [k,m] of NEW.entries())await addAt(e,m,0,80+k*55,200);
  let s=await state(e);const placed=s.pages[0].list.filter(i=>NEW.includes(i.type));
  assert.equal(placed.length,NEW.length,'all new marks placed');assert(placed.every(i=>i.w===24),'at 24 pt');
  // strike and underline across a line of text
  await dragOn(e,'strike',0,60,300,200,14);await dragOn(e,'underline',0,60,330,200,14);
  // a filled, half-transparent, thick rectangle
  await tool(e,'rect');await propPick(e,'width-8');
  await propPick(e,'fill-same');
  await propRange(e,'opacity',60);
  await dragOn(e,'rect',0,320,380,120,60);s=await state(e);
  const rect=(await e.executeJavaScript('window.__kpdfState()',true)).pages[0].list.at(-1);
  // polyline: three presses and Enter
  await tool(e,'polyline');for(const [x,y] of [[80,480],[160,440],[240,500]]){const p=await pagePoint(e,0,x,y);await clickAt(e,p.x,p.y);await pause(120)}
  key(e,'Return');await pause(200);
  // highlighter pen
  await dragOn(e,'marker',0,80,560,200,0);
  s=await state(e);const types=s.pages[0].list.map(i=>i.type);
  assert(types.includes('polyline')&&types.includes('strike')&&types.includes('underline'),'polyline, strike, underline: '+types.join(','));
  // eraser removes the dash
  const before=s.pages[0].list.length;const dash=s.pages[0].list.findIndex(i=>i.type==='dash');
  await tool(e,'eraser');{const r=await rectOf(e,itemSel(0,dash));await clickAt(e,r.x+r.w/2,r.y+r.h/2)}
  s=await state(e);assert.equal(s.pages[0].list.length,before-1,'the eraser took one item');assert(!s.pages[0].list.some(i=>i.type==='dash'),'the dash is gone');
  // keys
  e.focus();for(const [k2,want] of [['V','select'],['T','text'],['P','ink'],['E','eraser'],['M','underline'],['U','polyline'],['H','hand']]){key(e,k2);await until('key '+k2,async()=>(await state(e)).tool===want,2000)}
  const tip=await e.executeJavaScript('document.querySelector(\'.kpdf-rail [data-tool="text"]\').title',true);assert(/\(T\)$/.test(tip),'the tooltip names the key: '+tip);
  await shot(e,'toolbar-and-items');
  const out=await saveCopy(e,path.join(work,'pro-tools.pdf'));const img=render(out,1);
  const inked=NEW.filter(m=>m!=='dash').map(m=>{const it=placed.find(i=>i.type===m);return count(img,Math.round(it.x),Math.round(it.y),Math.round(it.x+24),Math.round(it.y+24),dark)});
  assert(inked.every(n=>n>4),'each new mark is drawn in the file: '+inked.join(','));
  await PDFLib.PDFDocument.load(fs.readFileSync(out));
  await closeDiscard(await js('browser.activeId'));
  return groups.length+' groups, '+rows.length+' marks listed, '+NEW.length+' new marks drawn ('+inked.join('/')+' px), rect width '+rect?.w+', polyline/strike/underline/marker, eraser, 7 keys';
 });

 await step('pro save: one save button opens KINAN\'s save dialog - a new name, «Save» (final, flattened) and «Save as draft» (editable), the original replaced only after «Replace», a taken name asked about',async()=>{
  const F=path.join(work,'orig.pdf');fs.copyFileSync(PLAIN,F);const origAt=fs.statSync(F).mtimeMs,origBytes=fs.readFileSync(F);
  const e=await openFile(F);const native=dialogs.save.length;
  assert.equal(await e.executeJavaScript('document.querySelectorAll(".kpdf-save-more,[data-act=copy]").length',true),0,'one save button, no menu, no download icon');
  await addText(e,0,90,300,EN?'final words':'كلمات نهائية');
  await click(e,'#kpdfSave');
  const look=await until('dialog',()=>e.executeJavaScript(`(()=>{const d=document.querySelector('.kpdf-dialog[data-dialog="save"]');if(!d)return null;return {name:d.querySelector('[data-field=name]').value,folder:d.querySelector('.kpdf-save-path').textContent,
   kinds:[...d.querySelectorAll('.kpdf-save-kind')].map(k=>k.querySelector('b').textContent+' / '+k.querySelector('small').textContent),same:!!d.querySelector('[data-field=same]'),
   buttons:[...d.querySelectorAll('.kpdf-dialog-row [data-answer]')].map(b=>b.dataset.answer+(b.classList.contains('primary')||b.classList.contains('is-primary')||b.classList.contains('kpdf-btn-primary')?'*':'')).join(' ')}})()`,true),5000);
  await shot(e,'save-dialog');
  // PDF24's name (handoff Target layout 6): name_edited.pdf; Cancel and a primary Save
  assert.equal(look.name,EN?'orig_edited.pdf':'orig_معدّل.pdf','a new name by default');assert.equal(look.buttons,'cancel save*','Cancel and a primary Save: '+look.buttons);assert.equal(look.folder,work,'the original\'s folder');
  assert.equal(look.kinds.length,2);assert(look.same,'«same name» offered');
  // final: written beside, flattened (no editor data, opens with no items), the original untouched
  const FIN=path.join(work,look.name);await fillSaveDialog(e,{file:FIN,kind:'final'});await until('final written',()=>fs.existsSync(FIN),15000);await pause(300);
  assert(!fs.readFileSync(FIN).includes(Buffer.from('KinanEditorData')),'the final copy is flattened (no editor data)');
  assert(squash(pdftotext(FIN)).includes(squash(EN?'final words':'كلمات نهائية')),'with the text in the page');
  assert.equal(fs.statSync(F).mtimeMs,origAt,'the original is untouched');assert.equal((await state(e)).dirty,false,'saved');
  // a taken name: asked; «another name» brings the dialog back
  await addAt(e,'check',0,300,300);await click(e,'#kpdfSave');await fillSaveDialog(e,{file:FIN,kind:'draft',answer:'other'});
  await until('back in the dialog',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save"]\')',true),5000);
  // draft: editable, becomes the open file, reopens with items
  const DR=path.join(work,EN?'orig draft.pdf':'orig مسودة.pdf');await fillSaveDialog(e,{file:DR,kind:'draft'});await until('draft written',()=>fs.existsSync(DR),15000);
  await until('draft open',async()=>(await state(e)).name===path.basename(DR),10000);
  assert(fs.readFileSync(DR).includes(Buffer.from('KinanEditorData')),'the draft keeps the editor data');
  const e2=await openFile(DR);const items=(await state(e2)).pages[0].list.map(i=>i.type);assert.deepEqual(items,['text','check'],'reopened with its items: '+items);
  await closeDiscard(await js('browser.activeId'));
  assert.equal(fs.statSync(F).mtimeMs,origAt,'still untouched');assert(fs.readFileSync(F).equals(origBytes));
  // the original: «same name» → «Replace?» (Cancel keeps it) → Replace writes it
  const e3=await openFile(F);await addText(e3,0,90,400,EN?'over the original':'فوق الأصل');
  await click(e3,'#kpdfSave');await fillSaveDialog(e3,{original:true,kind:'final',answer:'cancel'});await pause(300);
  const q=await e3.executeJavaScript('document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-field="same"]\')?.checked',true);
  assert.equal(fs.statSync(F).mtimeMs,origAt,'«Cancel» at «Replace?» leaves the original');assert.equal(q,true,'and returns to the dialog');
  await e3.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="save"]\').click(),1',true);
  await until('replace asked',()=>e3.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="replace"]\')',true),5000);await shot(e3,'save-replace-confirm');
  await e3.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="replace"]\').click(),1',true);
  await until('original replaced',()=>fs.statSync(F).mtimeMs!==origAt,15000);
  assert(squash(pdftotext(F)).includes(squash(EN?'over the original':'فوق الأصل')));
  // Ctrl+S now writes the same target and kind without asking
  const at=fs.statSync(F).mtimeMs;await addAt(e3,'cross',0,200,500);e3.focus();key(e3,'S',['control']);
  await until('Ctrl+S again',()=>fs.statSync(F).mtimeMs!==at,15000);
  assert.equal(await e3.executeJavaScript('!!document.querySelector(".kpdf-dialog")',true),false,'without a dialog');
  assert.equal(dialogs.save.length,native,'never a Windows save dialog');
  await closeDiscard(await js('browser.activeId'));
  return '«'+look.name+'» offered; final flattened; taken name asked; draft reopens with '+items.length+' items; original replaced only after «Replace»; Ctrl+S repeats';
 });

 await step('pro 7: the date tool writes plain text with no frame, in a chosen form (dd/mm/yyyy, yyyy-mm-dd, long, Hijri Umm al-Qura; Arabic or Western digits), editable as text',async()=>{
  const F=path.join(work,'date.pdf');fs.copyFileSync(PLAIN,F);const e=await openFile(F);
  const now=new Date(),p2=n=>String(n).padStart(2,'0'),AD=v=>v.replace(/[0-9]/g,c=>'٠١٢٣٤٥٦٧٨٩'[c]);
  const want={dmy:p2(now.getDate())+'/'+p2(now.getMonth()+1)+'/'+now.getFullYear(),ymd:now.getFullYear()+'-'+p2(now.getMonth()+1)+'-'+p2(now.getDate())};
  const hijriAr=new Intl.DateTimeFormat((EN?'en':'ar-SA')+'-u-ca-islamic-umalqura',{day:'numeric',month:'long',year:'numeric',numberingSystem:'arab'}).format(now);
  const longLatn=new Intl.DateTimeFormat(EN?'en-GB':'ar',{day:'numeric',month:'long',year:'numeric',numberingSystem:'latn'}).format(now);
  const pickForm=async(act)=>{const want=act.replace(/^(date|digits)-/,'');
   for(let k=0;;k++){
    await click(e,'[data-act="opt-date"]');await until('date menu',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-menu[data-menu="date"]\')',true),3000);await click(e,'.kpdf-menu [data-act="'+act+'"]');
    try{await until('date form '+act,async()=>String(await e.executeJavaScript('localStorage.getItem("kinan-pdf-date-form")',true)).includes('"'+want+'"'),2000);return}catch(error){if(k>=2)throw error}
   }};
  await tool(e,'date');
  const menuRows=await (async()=>{await click(e,'[data-act="opt-date"]');const r=await e.executeJavaScript('[...document.querySelectorAll(\'.kpdf-menu[data-menu="date"] button\')].map(b=>b.dataset.act+"|"+b.textContent)',true);await shot(e,'date-menu');key(e,'Escape');await until('menu closed',()=>e.executeJavaScript('!document.querySelector(".kpdf-menu")',true),3000);return r})();
  assert.equal(menuRows.length,6,'four forms and two kinds of digits: '+menuRows.join(' / '));
  const placed=[];
  for(const [i,[form,digits]] of [['dmy','latn'],['ymd','arab'],['long','latn'],['hijri','arab']].entries()){
   await tool(e,'date');await pickForm('digits-'+digits);await pickForm('date-'+form);
   const p=await pagePoint(e,0,80,200+i*50);await clickAt(e,p.x,p.y);await until('date '+(i+1),async()=>(await state(e)).pages[0].list.length===i+1,3000);key(e,'Escape');await pause(120);
   const it=(await state(e)).pages[0].list.at(-1);placed.push(it);assert.equal(it.type,'text','a text item');assert.equal(it.date,form);assert.equal(it.digits,digits);
  }
  assert.equal(placed[0].text,want.dmy,'dd/mm/yyyy');assert.equal(placed[1].text,AD(want.ymd),'yyyy-mm-dd in Arabic digits');
  assert.equal(placed[2].text,longLatn,'the long form');assert.equal(placed[3].text,hijriAr,'the Hijri date (Umm al-Qura)');
  assert(/14\d\d|١٤[٠-٩][٠-٩]/.test(placed[3].text),'a Hijri year: '+placed[3].text);await shot(e,'date-on-page');
  // no frame: the box has no border, padding or background
  const look=await e.executeJavaScript(`(()=>{const el=document.querySelector('.kpdf-item[data-page="0"][data-item="0"]');const cs=getComputedStyle(el);return {b:cs.borderTopWidth,bs:cs.borderTopStyle,p:cs.paddingTop,bg:cs.backgroundColor,cls:el.className}})()`,true);
  assert((look.bs==='none'||look.b==='0px')&&look.p==='0px'&&/rgba\(0, 0, 0, 0\)|transparent/.test(look.bg),'no frame around the date: '+JSON.stringify(look));
  // editable as text: double-click, type more
  await selectItem(e,0,0);{const r=await rectOf(e,itemSel(0,0));await clickAt(e,r.x+r.w/2,r.y+r.h/2)}
  await until('editing',()=>e.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),4000);
  await type(e,EN?' signed':' م');key(e,'Escape');await pause(150);
  assert.equal((await state(e)).pages[0].list[0].text,want.dmy+(EN?' signed':' م'),'typed into the date like any text');
  // the selected date changes form from its format bar
  await selectItem(e,0,1);await until('format bar',()=>e.executeJavaScript('!!document.querySelector(\'#kpdfProps [data-act="fmt-date"]\')',true),3000);await shot(e,'date-format-bar');
  await click(e,'#kpdfProps [data-act="fmt-date"]');await click(e,'.kpdf-menu [data-act="digits-latn"]');
  assert.equal((await state(e)).pages[0].list[1].text,want.ymd,'the selected date rewritten in Western digits');
  const out=await saveCopy(e,path.join(work,'date-final.pdf'));const txt=squash(pdftotext(out));
  assert(txt.includes(squash(want.dmy))&&txt.includes(squash(want.ymd)),'the dates are text in the file');
  assert(!fs.readFileSync(out).includes(Buffer.from('KinanEditorData')),'final copy flattened');
  await closeDiscard(await js('browser.activeId'));
  return placed.map(x=>x.text).join(' | ')+'; no frame; typed into; re-formed from the format bar; in the file as text';
 });

 // A signature picture: dark strokes on white (or a JPEG of it).
 const sigPicture=(file,jpeg=false)=>{const W=360,H=120,px=Buffer.alloc(W*H*4,255);
  for(let x=20;x<340;x++){const y=Math.round(60+35*Math.sin(x/22));for(let d=-3;d<=3;d++){const yy=y+d;if(yy<0||yy>=H)continue;const i=(yy*W+x)*4;px[i]=140;px[i+1]=40;px[i+2]=30}}
  const img=nativeImage.createFromBitmap(px,{width:W,height:H});fs.writeFileSync(file,jpeg?img.toJPEG(92):img.toPNG());return file};
 // The signature dialog is PDF24's (owner 2026-12-13): the saved list first, then «+ new signature» › «upload image».
 const sigUpload=async e=>{await click(e,'.kpdf-dialog [data-act="sig-new"]');await click(e,'.kpdf-dialog [data-sig-tab="upload"]')};
 await step('pro 8: «attach a picture as a signature» - PNG/JPG from the file picker, white background cleared (threshold), placed where pressed, moved and resized; «My signatures» kept in the profile, used again and deleted',async()=>{
  const F=path.join(work,'sign.pdf');fs.copyFileSync(PLAIN,F);const e=await openFile(F);
  const SIG=sigPicture(path.join(work,'my-signature.png')),JPG=sigPicture(path.join(work,'my-signature.jpg'),true);
  const store=path.join(profile,'pdf-signatures.json');assert(!fs.existsSync(store),'no saved signatures yet');
  await tool(e,'signature');
  await until('signature dialog',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="signature"]\')',true),5000);
  await sigUpload(e);assert.equal(await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-act="sig-apply"]\').disabled',true),true,'«Apply» waits for a picture');
  nextOpen=SIG;await click(e,'.kpdf-dialog [data-act="sig-attach"]');
  await until('preview',()=>e.executeJavaScript('(()=>{const i=document.querySelector(".kpdf-sig-preview img");return !!i&&i.complete&&i.naturalWidth>0})()',true),6000);
  const alpha=()=>e.executeJavaScript(`(()=>{const i=document.querySelector('.kpdf-sig-preview img');const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const g=c.getContext('2d');g.drawImage(i,0,0);
   const d=g.getImageData(0,0,c.width,c.height).data;let clear=0,ink=0;for(let k=3;k<d.length;k+=4){if(d[k]===0)clear++;else if(d[k]>200&&d[k-3]<90)ink++}return {w:c.width,h:c.height,clear,ink}})()`,true);
  const a1=await alpha();assert(a1.clear>a1.w*a1.h*.4&&a1.ink>200,'white cleared, ink kept: '+JSON.stringify(a1));assert(a1.w<360,'trimmed to the ink: '+a1.w);
  await e.executeJavaScript('(()=>{const c=document.querySelector(\'.kpdf-dialog [data-field="sig-clear"]\');c.click();return 1})()',true);await pause(400);
  const a0=await alpha();assert.equal(a0.clear,0,'kept white when unticked');
  await e.executeJavaScript('(()=>{const c=document.querySelector(\'.kpdf-dialog [data-field="sig-clear"]\');c.click();const r=document.querySelector(\'.kpdf-dialog [data-field="sig-threshold"]\');r.value="90";r.dispatchEvent(new Event("input"));return 1})()',true);await pause(400);
  await shot(e,'signature-dialog');
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-act="sig-apply"]\').click(),1',true);
  await until('kept in the profile',()=>fs.existsSync(store)&&JSON.parse(fs.readFileSync(store,'utf8')).list.length===1,5000);
  const p=await pagePoint(e,0,300,620);await clickAt(e,p.x,p.y);
  let s=await until('signature placed',async()=>{const x=await state(e);return x.pages[0].list.length===1?x:null},5000);
  let it=s.pages[0].list[0];assert.equal(it.type,'image');assert.equal(it.sig,true);assert(Math.abs(it.w-160)<=2,'about 160 pt wide: '+it.w);
  // move, then resize by its handle
  {const r=await rectOf(e,itemSel(0,0));await drag(e,{x:r.x+r.w/2,y:r.y+r.h/2},{x:r.x+r.w/2-60,y:r.y+r.h/2+20})}
  s=await state(e);const moved=s.pages[0].list[0];assert(moved.x<it.x-25,'moved: '+it.x+' -> '+moved.x);
  {const hd=await rectOf(e,itemSel(0,0)+' [data-handle="resize"]');await drag(e,{x:hd.x+hd.w/2,y:hd.y+hd.h/2},{x:hd.x+hd.w/2+50,y:hd.y+hd.h/2+20})}
  s=await state(e);assert(s.pages[0].list[0].w>moved.w+20,'resized: '+moved.w+' -> '+s.pages[0].list[0].w);
  // «My signatures»: the saved one is offered and placed again
  await tool(e,'signature');await until('dialog again',()=>e.executeJavaScript('document.querySelectorAll(\'.kpdf-dialog[data-dialog="signature"] .kpdf-sig-use\').length',true),5000);
  await shot(e,'signature-mine');
  await click(e,'.kpdf-dialog .kpdf-sig-use');{const q=await pagePoint(e,0,300,720);await clickAt(e,q.x,q.y)}
  s=await until('second placed',async()=>{const x=await state(e);return x.pages[0].list.length===2?x:null},5000);
  // a JPEG with its white kept; then the saved one deleted
  await tool(e,'signature');await until('dialog 3',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="signature"]\')',true),5000);
  await click(e,'.kpdf-dialog [data-sig-del]');await until('deleted',()=>JSON.parse(fs.readFileSync(store,'utf8')).list.length===0,5000);
  await sigUpload(e);nextOpen=JPG;await click(e,'.kpdf-dialog [data-act="sig-attach"]');await until('jpeg preview',()=>e.executeJavaScript('!!document.querySelector(".kpdf-sig-preview img")',true),6000);
  await click(e,'.kpdf-dialog .kpdf-dialog-close');await pause(200);
  const out=await saveCopy(e,path.join(work,'signed.pdf'));const img=render(out,1);const sig=s.pages[0].list[1];
  const ink=count(img,sig.x,sig.y,sig.x+sig.w,sig.y+sig.h,(r,g,b)=>b>r+30&&r<120);assert(ink>40,'the signature is in the file: '+ink+' px');
  await closeDiscard(await js('browser.activeId'));
  return 'cleared '+a1.clear+' px, trimmed '+a1.w+'×'+a1.h+'; placed '+it.w+' pt wide, moved and resized; kept, reused and deleted in the profile; '+ink+' ink px in the file';
 });

 await step('pro images: every picture format goes in - WebP, GIF, BMP, ICO, AVIF and SVG (300 dpi) dropped on the page become PNG/JPEG items; a two-frame TIFF on the page list becomes two pages; HEIC that Windows cannot decode is named in the message',async()=>{
  const F=path.join(work,'formats.pdf');fs.copyFileSync(PLAIN,F);const e=await openFile(F);
  const KINDS=[['webp','image/webp'],['gif','image/gif'],['bmp','image/bmp'],['ico','image/x-icon'],['avif','image/avif'],['svg','image/svg+xml']];
  for(const [i,[k,type]] of KINDS.entries()){await dropOn(e,{page:0,x:80+(i%3)*150,y:250+Math.floor(i/3)*120,files:[{name:'pic.'+k,type,b64:IMGFX[k]}]});
   await until(k+' placed',async()=>(await state(e)).pages[0].list.length===i+1,6000)}
  let s=await state(e);const items=s.pages[0].list;
  assert(items.every(x=>x.type==='image'&&['image/png','image/jpeg'].includes(x.mime)),'all PNG or JPEG: '+items.map(x=>x.mime).join(','));
  const svg=items[5];assert(svg.aw>=300&&svg.aw<=320,'the SVG drawn at 300 dpi: '+svg.aw+' px for 100 px');
  assert.equal(items[4].mime,'image/jpeg','an opaque AVIF photo is kept as JPEG');
  // TIFF on the page list: one page per frame
  const n0=s.pages.length;await dropOn(e,{selector:'.kpdf-thumb[data-index="0"]',files:[{name:'scan.tiff',type:'image/tiff',b64:IMGFX.tiff}]});
  s=await until('tiff pages',async()=>{const x=await state(e);return x.pages.length===n0+2?x:null},8000);
  // HEIC: the message names the format
  await dropOn(e,{page:0,x:300,y:600,files:[{name:'photo.heic',type:'image/heic',b64:IMGFX.heic}]});
  const msg=await until('heic message',async()=>{const m=await e.executeJavaScript('document.querySelector(".kpdf-toast")?.textContent||""',true);return m.includes('HEIC')?m:null},6000);
  assert(msg.includes('HEIC'),'the message names HEIC: '+msg);await shot(e,'image-formats');
  const out=await saveCopy(e,path.join(work,'formats-out.pdf'));const img=render(out,1);const av=items[4];
  const red=count(img,av.x,av.y,av.x+av.w,av.y+av.h,reddish);assert(red>50,'the AVIF is in the file: '+red);
  await closeDiscard(await js('browser.activeId'));
  return items.map(x=>x.mime.slice(6)).join('/')+'; SVG '+svg.aw+' px; TIFF → 2 pages; «'+msg+'»';
 });

 await step('scanner 600 DPI: valid high-resolution preview, honest errors, existing pages survive and PDF handoff',async()=>{
  const e=await openEditorTab();await startTool(e,'quick-scan');
  const q=code=>e.executeJavaScript(code,true);
  const waitRun=()=>until('scanner ready',()=>q(`!document.querySelector('.kpdf-dialog [data-act="scan-run"]')?.disabled`),15000);
  await waitRun();
  await q(`document.querySelector('[data-field="scan-dpi"]').value='600';1`);
  const snap=()=>q(`(()=>{const d=document.querySelector('.kpdf-dialog[data-dialog="scan"]');return {status:d.querySelector('.kpdf-scan-status').textContent,images:[...d.querySelectorAll('.kpdf-scan-page img')].map(i=>[i.naturalWidth,i.naturalHeight]),pdf:!d.querySelector('[data-answer="pdf"]').disabled}})()`);
  const scan=async fixture=>{scanner.fixture=fixture;await click(e,'.kpdf-dialog [data-act="scan-run"]');await waitRun();return snap()};
  const bad={name:'bad.jpg',mime:'image/jpeg',bytes:Uint8Array.from([255,216,255,0,1,2,3])};
  try{
   let st=await scan({ok:true,images:[bad]});assert.equal(st.images.length,0);assert(!st.pdf);assert(st.status.length>5&&!/Pages added|أُضيفت/.test(st.status),st.status);
   const width=5100,height=6600,px=Buffer.alloc(width*height*4,255);
   // A 600 DPI US Letter-sized synthetic document, with one coloured stripe.
   for(let i=0;i<width*4*20;i+=4){px[i]=20;px[i+1]=20}
   const bytes=new Uint8Array(nativeImage.createFromBitmap(px,{width,height}).toJPEG(95));
   const good={name:'scan-600.jpg',mime:'image/jpeg',bytes};
   st=await scan({ok:true,images:[good,bad]});assert(st.pdf);await until('600 DPI thumbnail decoded',async()=>JSON.stringify((await snap()).images)===JSON.stringify([[width,height]]),15000);
   assert.equal(scanner.calls.at(-1).dpi,600);assert(/1/.test(st.status)&&st.status.includes(' — '),st.status);
   st=await scan({ok:false,error:'too-big'});assert(st.pdf);assert.equal(st.images.length,1);assert(!/Pages added|أُضيفت/.test(st.status),st.status);
   // Clicking outside must not discard the pending scan session.
   await q(`document.querySelector('.kpdf-dialog').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));1`);
   assert.equal((await snap()).images.length,1);
   await shot(e,'scan-600-passed');
   await q(`document.querySelector('.kpdf-dialog [data-answer="pdf"]').click();1`);
   await until('scan entered editor',async()=>{const x=await state(e);return x?.pages?.length===1&&await q('!!document.querySelector(".kpdf-sheet canvas")')},20000);
   const result=path.join(work,'scan-600.pdf');await click(e,'#kpdfSave');await fillSaveDialog(e,{file:result,kind:'final'});
   await until('600 DPI PDF saved',()=>fs.existsSync(result),15000);
   const doc=await PDFLib.PDFDocument.load(fs.readFileSync(result));assert.equal(doc.getPageCount(),1);
   await closeDiscard(await js('browser.activeId'));
   return '5100x6600 JPEG preview, corrupt rejected, partial success, prior page kept, PDF saved';
  }finally{scanner.fixture=null;scanner.calls.length=0}
 });

 await step('pro 9: pages panel insert list - blank page, pages chosen from another PDF, pictures as pages, other files of the same folder, duplicate; scanning with a scanner picked in the app, scan again and the feeder, pictures attached, reorder/remove, then one PDF through the save dialog, pages, one page, or one picture saved',async()=>{
  const dir=path.join(work,'folder9');fs.mkdirSync(dir,{recursive:true});
  const F=path.join(dir,'main.pdf');fs.copyFileSync(PLAIN,F);fs.copyFileSync(PLAIN,path.join(dir,'other.pdf'));fs.writeFileSync(path.join(dir,'notes.txt'),'x');
  fs.writeFileSync(path.join(dir,'pic.png'),pngOf(200,20,30));fs.writeFileSync(path.join(dir,'pic2.webp'),Buffer.from(IMGFX.webp,'base64'));
  const e=await openFile(F);await sideTab(e,'pages');const pages=async()=>(await state(e)).pages.length;let n=await pages();const n0=n;
  const menuPick=async act=>{await click(e,'.kpdf-pages-tools [data-act="insert-menu"]');await until('insert menu',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-menu[data-menu="insert"]\')',true),3000);await click(e,'.kpdf-menu [data-act="'+act+'"]')};
  await click(e,'.kpdf-pages-tools [data-act="insert-menu"]');const acts=await e.executeJavaScript('[...document.querySelectorAll(\'.kpdf-menu[data-menu="insert"] button\')].map(b=>b.dataset.act)',true);await shot(e,'pages-insert-menu');
  assert.deepEqual(acts,['insert','insert-pdf','insert-images','insert-folder','insert-scan','duplicate']);key(e,'Escape');await until('menu closed',()=>e.executeJavaScript('!document.querySelector(".kpdf-menu")',true),3000);
  // blank, at the current page's size
  await menuPick('insert');assert.equal(await pages(),++n,'blank page');
  // pages of another PDF: only page 2 chosen
  nextOpen=FORM;await menuPick('insert-pdf');await until('page chooser',()=>e.executeJavaScript('document.querySelectorAll(\'.kpdf-dialog[data-dialog="pick-pages"] .kpdf-pick-page\').length',true),6000);
  await click(e,'.kpdf-dialog [data-act="pick-none"]');await click(e,'.kpdf-dialog .kpdf-pick-page[data-page="1"]');await shot(e,'pages-pick');
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="insert"].kpdf-btn\').click(),1',true);await until('one page from the other PDF',async()=>await pages()===n+1,8000);n++;
  // pictures as pages (PNG and WebP)
  nextOpen=[path.join(dir,'pic.png'),path.join(dir,'pic2.webp')];await menuPick('insert-images');await until('pictures as pages',async()=>await pages()===n+2,8000);n+=2;
  // the same folder: other.pdf and pic.png ticked (not notes.txt, not main.pdf itself)
  await menuPick('insert-folder');await until('folder list',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="folder"] input\')',true),5000);
  const names=await e.executeJavaScript('[...document.querySelectorAll(\'.kpdf-dialog [data-field="folder-files"] input\')].map(i=>i.value)',true);
  assert.deepEqual(names,['other.pdf','pic.png','pic2.webp'],'PDFs and pictures of the folder, not itself or a text file');
  await e.executeJavaScript('(()=>{for(const i of document.querySelectorAll(\'.kpdf-dialog [data-field="folder-files"] input\'))if(i.value!=="pic2.webp")i.click();return 1})()',true);await shot(e,'pages-folder');
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="insert"].kpdf-btn\').click(),1',true);
  const other=pdfinfoPages(path.join(dir,'other.pdf'));await until('folder files inserted',async()=>await pages()===n+other+1,10000);n+=other+1;
  // duplicate the first page with a mark on it
  await addAt(e,'check',0,100,100);await click(e,'.kpdf-thumb[data-index="0"]');await menuPick('duplicate');
  let s=await until('duplicated',async()=>{const x=await state(e);return x.pages.length===n+1?x:null},5000);n++;assert.equal(s.pages[1].list[0]?.type,'check','the copy has its items');
  // scanning: the app lists the scanner; feeder (2 pages), surface again (1), a picture attached, reorder and remove
  await menuPick('insert-scan');await until('scanner listed',()=>e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-field="scan-device"] option\')?.textContent||""',true),5000);
  await e.executeJavaScript('(()=>{const s=document.querySelector(\'.kpdf-dialog select[data-field="scan-source"]\');s.value="feeder";return 1})()',true);
  await click(e,'.kpdf-dialog [data-act="scan-run"]');await until('two from the feeder',()=>e.executeJavaScript('document.querySelectorAll(".kpdf-scan-page").length===2',true),5000);
  await e.executeJavaScript('(()=>{const s=document.querySelector(\'.kpdf-dialog select[data-field="scan-source"]\');s.value="flatbed";return 1})()',true);
  assert(await e.executeJavaScript(`(()=>{const d=document.querySelector('.kpdf-dialog');d.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));return d.isConnected&&d.querySelectorAll('.kpdf-scan-page').length===2})()`,true),'outside press preserves scanner previews');
  await click(e,'.kpdf-dialog [data-act="scan-run"]');await until('one more',()=>e.executeJavaScript('document.querySelectorAll(".kpdf-scan-page").length===3',true),5000);
  assert.deepEqual(scanner.calls.map(c=>c.source),['feeder','flatbed']);assert.equal(scanner.calls[0].deviceId,'fake-1');
  nextOpen=[path.join(dir,'pic.png')];await click(e,'.kpdf-dialog [data-act="scan-attach"]');await until('attached',()=>e.executeJavaScript('document.querySelectorAll(".kpdf-scan-page").length===4',true),5000);
  const srcs=()=>e.executeJavaScript('[...document.querySelectorAll(".kpdf-scan-page img")].map(i=>i.src)',true);const before=await srcs();
  await click(e,'.kpdf-scan-page[data-index="0"] [data-act="scan-later"]');const after=await srcs();assert.deepEqual([after[0],after[1]],[before[1],before[0]],'moved later');
  await click(e,'.kpdf-scan-page[data-index="3"] [data-act="scan-remove"]');assert.equal((await srcs()).length,3,'removed');
  await click(e,'.kpdf-scan-page[data-index="0"] .kpdf-scan-thumb');
  assert.equal(await e.executeJavaScript('document.querySelector(\'.kpdf-scan-page[data-index="1"] .kpdf-scan-thumb\').getAttribute("aria-pressed")',true),'false','one page picked at a time');
  assert.equal(await e.executeJavaScript('document.querySelector(\'.kpdf-scan-page[data-index="0"] .kpdf-scan-thumb\').getAttribute("aria-pressed")',true),'true','a press picks a page');
  await shot(e,'scan-panel');
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="one"]\').click(),1',true);await until('one page inserted',async()=>await pages()===n+1,6000);n++;
  // scan → all as pages
  await menuPick('insert-scan');await until('listed',()=>e.executeJavaScript('!document.querySelector(\'.kpdf-dialog [data-act="scan-run"]\')?.disabled',true),5000);
  await click(e,'.kpdf-dialog [data-act="scan-run"]');await until('scanned',()=>e.executeJavaScript('document.querySelectorAll(".kpdf-scan-page").length===1',true),5000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="pages"]\').click(),1',true);await until('pages inserted',async()=>await pages()===n+1,6000);n++;
  // scan → one picture saved as PNG
  await menuPick('insert-scan');await until('listed 2',()=>e.executeJavaScript('!document.querySelector(\'.kpdf-dialog [data-act="scan-run"]\')?.disabled',true),5000);
  await click(e,'.kpdf-dialog [data-act="scan-run"]');await until('scanned 2',()=>e.executeJavaScript('document.querySelectorAll(".kpdf-scan-page").length===1',true),5000);
  await click(e,'.kpdf-scan-page[data-index="0"] .kpdf-scan-thumb');await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="image"]\').click(),1',true);
  await until('image dialog',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save-image"]\')',true),5000);
  await e.executeJavaScript(`(()=>{const i=document.querySelector('.kpdf-dialog [data-field="name"]');i.value='one-scan';return 1})()`,true);
  if((await e.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true))!==dir){nextOpen=dir;await click(e,'.kpdf-dialog [data-act="save-folder"]');await pause(300)}
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="save"].kpdf-btn\').click(),1',true);
  await until('picture saved',()=>fs.existsSync(path.join(dir,'one-scan.png')),6000);assert(fs.readFileSync(path.join(dir,'one-scan.png')).subarray(1,4).toString()==='PNG');
  // scan → one PDF: a new tab with the scans, unsaved; KINAN's save dialog on Save (batch 2 item 8)
  const tabs0=await js('browser.tabs.length');
  await menuPick('insert-scan');await until('listed 3',()=>e.executeJavaScript('!document.querySelector(\'.kpdf-dialog [data-act="scan-run"]\')?.disabled',true),5000);
  await e.executeJavaScript('(()=>{const s=document.querySelector(\'.kpdf-dialog select[data-field="scan-source"]\');s.value="feeder";return 1})()',true);
  await click(e,'.kpdf-dialog [data-act="scan-run"]');await until('scanned 3',()=>e.executeJavaScript('document.querySelectorAll(".kpdf-scan-page").length===2',true),5000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="pdf"]\').click(),1',true);
  await until('new tab',async()=>await js('browser.tabs.length')===tabs0+1,8000);
  const e2=await until('new editor',async()=>{for(const w of editors())if(w!==e&&await w.executeJavaScript('window.__kpdfState?.()?.pages?.length===2&&!!document.querySelector(".kpdf-sheet canvas")',true).catch(()=>false))return w;return null},10000);
  assert.equal(await e2.executeJavaScript('!!document.querySelector(".kpdf-dialog")',true),false,'no save dialog at once');await click(e2,'#kpdfSave');
  const SCANPDF=path.join(dir,'scans.pdf');await fillSaveDialog(e2,{file:SCANPDF,kind:'final'});await until('scans.pdf',()=>fs.existsSync(SCANPDF),8000);
  assert.equal(pdfinfoPages(SCANPDF),2,'two scanned pages in one PDF');
  await closeDiscard(await js('browser.activeId'));
  // no scanner on this computer: said in the panel
  scanner.mode='none';await menuPick('insert-scan');
  const said=await until('no scanner message',()=>e.executeJavaScript('document.querySelector(".kpdf-scan-status")?.textContent||""',true),5000);
  assert(said.length>10&&await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-act="scan-run"]\').disabled',true),'scan off, message: '+said);await shot(e,'scan-none');
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="cancel"].kpdf-btn\').click(),1',true);scanner.mode='ok';
  await closeDiscard(await js('browser.activeId'));
  return n0+' → '+n+' pages (blank, 1 chosen, 2 pictures, '+(other+1)+' from the folder, duplicate, scans); scans.pdf 2 pages; one-scan.png; «'+said+'»';
 });

 await step('pro 10: every new kind of item round-trips through «Save as draft» and reopening (image, signature, date, new marks, strike/underline, polyline, highlighter, shapes with width/fill/opacity) and «Save» writes them flattened',async()=>{
  const F=path.join(work,'roundtrip.pdf');fs.copyFileSync(PLAIN,F);const e=await openFile(F);
  const opt=async(act,choice)=>{const m=/^opacity-(\d+)$/.exec(choice);if(m)await propRange(e,'opacity',Number(m[1]));else await propPick(e,choice)};
  const MARKS=['checkbold','boxcross','star','dash','aright','aleft','aup','adown'];
  await tool(e,'star');await opt('opt-size','size-24');
  for(const [i,m] of MARKS.entries())await addAt(e,m,0,70+i*55,150);
  await selectItem(e,0,0);await click(e,'#kpdfProps [data-swatch="red"]');key(e,'Escape');
  await tool(e,'date');await click(e,'[data-act="opt-date"]');await click(e,'.kpdf-menu [data-act="date-ymd"]');
  await until('date form ymd',async()=>String(await e.executeJavaScript('localStorage.getItem("kinan-pdf-date-form")',true)).includes('"ymd"'),3000);
  await addAt(e,'date',0,70,180);key(e,'Escape');
  await tool(e,'strike');await opt('opt-width','width-4');await dragOn(e,'strike',0,60,220,150,14);
  await dragOn(e,'underline',0,260,220,150,14);
  await tool(e,'rect');await opt('opt-width','width-8');await opt('opt-fill','fill-same');await opt('opt-opacity','opacity-60');await dragOn(e,'rect',0,60,260,120,70);
  await tool(e,'ellipse');await opt('opt-fill','fill-none');await opt('opt-opacity','opacity-100');await dragOn(e,'ellipse',0,220,260,120,70);
  await dragOn(e,'arrow',0,380,260,120,60);await dragOn(e,'marker',0,60,370,200,0);
  await tool(e,'polyline');for(const [x,y] of [[300,360],[380,420],[300,440]]){const q=await pagePoint(e,0,x,y);await clickAt(e,q.x,q.y)}
  {const q=await pagePoint(e,0,300,360);await clickAt(e,q.x,q.y)}
  await dropOn(e,{page:0,x:120,y:520,files:[{kind:'png',name:'pic.png',w:80,h:50,color:'#d01020'}]});await until('image',async()=>(await state(e)).pages[0].list.some(x=>x.type==='image'),5000);
  const SIG=sigPicture(path.join(work,'rt-sig.png'));await tool(e,'signature');await until('signature dialog',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="signature"]\')',true),5000);
  await sigUpload(e);nextOpen=SIG;await click(e,'.kpdf-dialog [data-act="sig-attach"]');await until('preview',()=>e.executeJavaScript('!document.querySelector(\'.kpdf-dialog [data-act="sig-apply"]\').disabled',true),6000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-act="sig-apply"]\').click(),1',true);
  {const q=await pagePoint(e,0,360,560);await clickAt(e,q.x,q.y)}await until('signature',async()=>(await state(e)).pages[0].list.some(x=>x.sig),5000);
  key(e,'Escape');
  const norm=v=>JSON.parse(JSON.stringify(v,(k,x)=>k==='id'?undefined:typeof x==='number'?Math.round(x*100)/100:x));
  const before=norm(await e.executeJavaScript('window.__kpdfItems()',true));const types=before[0].map(x=>x.type+(x.sig?'(sig)':'')+(x.date?'(date)':''));
  for(const want of [...MARKS,'strike','underline','rect','ellipse','arrow','ink','polyline','image','image(sig)','text(date)'])assert(types.includes(want),'made '+want+': '+types.join(' '));
  const rect=before[0].find(x=>x.type==='rect');assert(rect.width===8&&Array.isArray(rect.fill)&&rect.opacity===0.6,'rect options: '+JSON.stringify(rect));
  const marks=before[0].filter(x=>MARKS.includes(x.type));assert(marks.every(x=>x.w===24&&x.h===24),'marks at 24 pt: '+marks.map(x=>x.w).join(','));
  assert(JSON.stringify(marks[0].color)!==JSON.stringify(marks[1].color),'the first mark took another colour');
  assert.equal(before[0].find(x=>x.date).date,'ymd','the date keeps its format');
  const poly=before[0].find(x=>x.type==='polyline');assert(poly.closed&&poly.points.length===3,'closed polyline');
  const DRAFT=path.join(work,'roundtrip-draft.pdf');await saveVia(e,{file:DRAFT,kind:'draft'});
  assert(fs.readFileSync(DRAFT).includes(Buffer.from('KinanEditorData')),'the draft keeps the items as data');
  const e2=await openFile(DRAFT);const after=norm(await e2.executeJavaScript('window.__kpdfItems()',true));
  // The draft adds the family name beside a text item's font (font ids belong to one machine): the only key a reopened item may gain.
  for(const x of after[0])if(x.font){assert(x.fontFamily,'the family name travels with the font');delete x.fontFamily}
  const strip=list=>list;
  if(process.env.KPDF_DIFF)fs.writeFileSync(process.env.KPDF_DIFF,JSON.stringify({before:before[0],after:after[0]},null,1));
  assert.deepEqual(strip(after[0]),strip(before[0]),'every item comes back as it was');
  assert.equal(after[0].find(x=>x.type==='text').text,before[0].find(x=>x.type==='text').text);
  if(process.env.KPDF_SHOTS){e2.focus();for(let k=0;k<8&&(await state(e2)).zoom>0.7;k++){key(e2,'-',['control']);await pause(250)}
   await until('no toast',()=>e2.executeJavaScript('!document.querySelector(".kpdf-toast")',true),8000).catch(()=>{});
   await e2.executeJavaScript('(()=>{const m=document.querySelector("#kpdfMain");if(m)m.scrollTop=0;return 1})()',true);await shot(e2,'editor-filled')}
  const FINAL=path.join(work,'roundtrip-final.pdf');await saveVia(e2,{file:FINAL,kind:'final'});
  assert(!fs.readFileSync(FINAL).includes(Buffer.from('KinanEditorData')),'the final copy has no editor data');
  const e3=await openFile(FINAL);assert.equal((await state(e3)).pages[0].list.length,0,'the final copy opens with no items (flattened)');
  const date=before[0].find(x=>x.date).text;assert(squash(pdftotext(FINAL)).includes(squash(date)),'the date is page text');
  const img=render(FINAL,1),im=before[0].find(x=>x.type==='image'&&!x.sig);assert(count(img,Math.round(im.x),Math.round(im.y),Math.round(im.x+im.w),Math.round(im.y+im.h),reddish)>100,'the picture is drawn');
  const sg=before[0].find(x=>x.sig);assert(count(img,Math.round(sg.x),Math.round(sg.y),Math.round(sg.x+sg.w),Math.round(sg.y+sg.h),(r,g,b)=>b>r+30&&r<120)>20,'the signature is drawn');
  for(let i=0;i<3;i++)await closeDiscard(await js('browser.activeId')).catch(()=>{});
  return before[0].length+' items ('+types.join(' ')+') identical after reopening the draft; final flattened with text and pictures in the page';
 });

 await step('pro 11 (Sami\'s design 2026-12-12): the start page - the strip with the name, the drop zone with the main action, scan and paste, the eight tiles, «All tools» (open, scan, paste, pictures to PDF, blank document, link…), the PDFs in downloads as cards (start-aligned names, a line with digits, the kind filter), privacy note',async()=>{
  for(const d of DOWNLOADED)fs.copyFileSync(PLAIN,d.path);
  const e=await openEditorTab();
  const DL='#kpdfRecent [data-download^="dl-"]';
  // Downloads fill what the files the editor opened leave (at most half of the twelve): earlier scenarios opened files
  // and saved a screenshot to Downloads, so the six fixtures may not all fit; the newest of them do, in date order.
  const cardIds=w=>w.executeJavaScript('[...document.querySelectorAll("#kpdfRecent [data-download]")].map(b=>b.dataset.download)',true);
  const ids=await until('cards',async()=>{const l=await cardIds(e);return l.filter(x=>x.startsWith('dl-')).length>=4?l:null},8000);
  const NDL=ids.filter(x=>x.startsWith('dl-')).length;
  assert.deepEqual(ids.filter(x=>x.startsWith('dl-')),DOWNLOADED.slice(0,NDL).map(d=>d.id),'the newest downloads, newest first: '+ids.join(','));
  assert(ids.filter(x=>x.startsWith('r-')).length<=6&&ids.length<=12,'what the editor opened takes at most six of the twelve: '+ids.join(','));
  const look=await e.executeJavaScript(`(()=>{const q=s=>document.querySelector(s);return {title:q('.kpdf-home-bar h1')?.textContent,hint:q('.kpdf-home-chip')?.textContent,drop:!!q('#kpdfDrop [data-act="open-file"].primary'),
   tiles:[...document.querySelectorAll('.kpdf-tiles>.kpdf-tile')].map(b=>b.dataset.act+'|'+b.querySelector('.kpdf-tile-title').textContent+'|'+(b.querySelector('.kpdf-tile-sub')?.textContent||'')),
   url:!!q('#kpdfUrl'),privacy:q('.kpdf-home-status .kpdf-private')?.textContent||'',dir:document.documentElement.dir,
   cards:[...document.querySelectorAll(${JSON.stringify(DL)})].map(b=>{const n=b.querySelector('.kpdf-card-name'),r=document.createRange();r.selectNodeContents(n);const t=r.getBoundingClientRect(),box=n.getBoundingClientRect(),c=b.getBoundingClientRect();
    // a name longer than its card fills it edge to edge (cut with an ellipsis): nothing to line up
    return {name:n.textContent,meta:b.querySelector('.kpdf-card-meta').textContent,gap:t.width>box.width+1?0:(st=>document.documentElement.dir==='rtl'?Math.round(box.right-parseFloat(st.paddingRight)-t.right):Math.round(t.left-box.left-parseFloat(st.paddingLeft)))(getComputedStyle(n)),edge:document.documentElement.dir==='rtl'?Math.round(c.right-box.right):Math.round(box.left-c.left),w:Math.round(c.width)}})}})()`,true);
  assert(look.title&&look.hint&&look.drop,'strip and drop zone: '+JSON.stringify(look));
  assert.deepEqual(look.tiles.map(x=>x.split('|')[0]),['tile-merge','tile-compress','tile-images','tile-ocr','tile-bg','tile-signatures','tile-screenshot','tile-all'],'tiles: '+look.tiles.join(', '));
  assert(look.tiles.every(x=>x.split('|').every(Boolean)),'every tile named and described');
  if(!EN)assert(look.tiles.every(x=>!/[A-Za-z]/.test(x.split('|').slice(1).join(''))),'no Latin in the Arabic tiles');
  assert(look.privacy.length>10&&look.url,'privacy note and link field');
  assert(look.cards.every(c=>c.gap<=1),'every name starts at the card text\'s start (Latin and Arabic alike): '+look.cards.map(c=>c.name+' '+c.gap).join(', '));
  assert.equal(new Set(look.cards.map(c=>c.edge)).size,1,'names line up across cards: '+look.cards.map(c=>c.edge).join(','));
  assert(look.cards.every(c=>/\d/.test(c.meta)&&c.meta.includes('·')),'when and pages (or size) on each card: '+look.cards.map(c=>c.meta).join(' / '));
  await shot(e,'start-page');
  // the kind filter (it replaced the name search): the downloaded PDFs, no pictures
  // (pictures opened by earlier scenarios are in this session's list: «none» is said only when no card shows)
  const kinds=async k=>{await click(e,'.kpdf-home-filter [data-filter="'+k+'"]');return e.executeJavaScript('({n:[...document.querySelectorAll(\''+DL+'\')].filter(b=>!b.closest("li").hidden).length,none:!document.querySelector(".kpdf-recent-none").hidden,shown:[...document.querySelectorAll(".kpdf-cards > li")].filter(li=>!li.hidden).length})',true)};
  const pdfs=await kinds('pdf');assert.deepEqual({n:pdfs.n,none:pdfs.none},{n:NDL,none:false},'PDF filter');
  const pics=await kinds('image');assert.deepEqual({n:pics.n,none:pics.none},{n:0,none:pics.shown===0},'no downloaded pictures; «none» said only when no card shows: '+JSON.stringify(pics));
  const every=await kinds('all');assert.deepEqual({n:every.n,none:every.none},{n:NDL,none:false},'all');
  const all=await e.executeJavaScript('(()=>{const n=Number(document.querySelector(\'[data-act="tile-all"] .kpdf-tile-sub\').textContent.match(/\\d+/)[0]);return n})()',true);
  await click(e,'[data-act="tile-all"]');const listed=await until('all tools',()=>e.executeJavaScript('[...document.querySelectorAll(\'.kpdf-dialog[data-dialog="all-tools"] .kpdf-tile\')].map(b=>b.dataset.act)',true).then(l=>l.length?l:null),5000);
  assert.equal(listed.length,all,'«All tools» lists as many as its tile says');
  for(const act of ['quick-open','quick-scan','quick-paste','tile-images','quick-blank','quick-link','tile-merge','tile-compress'])assert(listed.includes(act),'«All tools» has '+act+': '+listed.join(','));
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="cancel"]\').click(),1',true);
  await startTool(e,'quick-link');assert.equal(await e.executeJavaScript('document.activeElement?.id',true),'kpdfUrl','«from a link» puts the cursor in the link field');
  await click(e,'[data-act="quick-scan"]');await until('scan panel',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="scan"]\')',true),5000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="cancel"]\').click(),1',true);await until('scan closed',()=>e.executeJavaScript('!document.querySelector(".kpdf-dialog")',true),3000);
  // pictures to PDF: two pictures from the file picker become a two-page document, saved on Save
  const dir=path.join(work,'start-pics');fs.mkdirSync(dir,{recursive:true});const A=path.join(dir,'a.png'),B=path.join(dir,'b.png');fs.writeFileSync(A,pngOf(200,20,30));fs.writeFileSync(B,pngOf(20,160,40));
  nextOpen=[A,B];await click(e,'[data-act="tile-images"]');
  const picsName=(EN?'Pictures':'صور')+'.pdf';const s1=await loaded(e,picsName);assert.equal(s1.pages.length,2,'one page per picture');
  await click(e,'#kpdfSave');await until('save asked',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save"]\')',true),8000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-answer="cancel"]\').click(),1',true);
  await closeDiscard(await js('browser.activeId'));
  // a blank document
  const e2=await openEditorTab();await startTool(e2,'quick-blank');const s2=await loaded(e2,(EN?'New document':'مستند جديد')+'.pdf');
  assert.equal(s2.pages.length,1);assert(Math.abs(s2.pages[0].w-595)<2&&Math.abs(s2.pages[0].h-842)<2,'one A4 page: '+s2.pages[0].w+'×'+s2.pages[0].h);
  await addAt(e2,'check',0,100,100);assert.equal((await state(e2)).pages[0].items,1,'and it can be written on');
  await closeDiscard(await js('browser.activeId'));
  // a card opens its file
  const e3=await openEditorTab();await until('cards',async()=>(await cardIds(e3)).filter(x=>x.startsWith('dl-')).length===NDL,8000);
  await click(e3,'#kpdfRecent [data-download="dl-2"]');await loaded(e3,'واتساب (3).pdf');
  await closeDiscard(await js('browser.activeId'));
  return look.tiles.length+' tiles, '+listed.length+' tools; 6 cards aligned ('+look.dir+'), '+look.cards[0].meta+'; filter; pictures → 2-page PDF; blank A4; card opens';
 });

 // ---- polish (owner 2026-12-08, with screenshots): the colour control reads as a colour picker; the corner handle
 // grows outward and shrinks inward on every page turn; a picture always lands (and stays) wholly on its page.
 // Where an item and its handle are on screen, and the page it sits on.
 const geom=(e,page,k)=>e.executeJavaScript(`(()=>{const el=document.querySelector('.kpdf-item[data-page="${page}"][data-item="${k}"]'),s=document.querySelector('.kpdf-sheet[data-index="${page}"]');if(!el||!s)return null;
  const b=el.getBoundingClientRect(),r=s.getBoundingClientRect(),hd=el.querySelector('[data-handle]');const hr=hd?hd.getBoundingClientRect():null;
  return {box:{l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height},sheet:{l:r.left,t:r.top,r:r.right,b:r.bottom},handle:hr?{x:hr.left+hr.width/2,y:hr.top+hr.height/2}:null}})()`,true);
 const inside=(g,tol=1.5)=>g.box.l>=g.sheet.l-tol&&g.box.t>=g.sheet.t-tol&&g.box.r<=g.sheet.r+tol&&g.box.b<=g.sheet.b+tol;
 const rotateCurrent=async(e,page)=>{await sideTab(e,'pages');await click(e,'.kpdf-thumb[data-index="'+page+'"]');const r0=(await state(e)).pages[page].rot;
  await click(e,'.kpdf-pages-tools [data-act="rotate"]');await until('page turned',async()=>(await state(e)).pages[page].rot===(r0+90)%360,3000);
  // the side panel goes back to closed, as a file opens (PDF24 layout), so the page has the whole width again
  await click(e,'.kpdf-toolbar [data-act="side-toggle"]');await until('side closed',()=>e.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true),3000);await pause(250)};

 await step('polish 1: the colour control reads as a colour picker - the multicolour ring (PDF24, Sami 2026-12-13; the library\'s dropper icon kept in it for its name) with the current colour inside it, in the tool options and in the format bar; tip and name in the interface language',async()=>{
  const e=await openFile(PLAIN);
  const look=sel=>e.executeJavaScript(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(!b)return null;const bar=b.querySelector('.kpdf-colour-bar');
   return {icon:!!b.querySelector('svg.ki.ki-color-picker .ki-line')&&!!b.querySelector('svg.ki.ki-color-picker .ki-tone'),dot:!!b.querySelector('.kpdf-colour-dot'),kib:b.classList.contains('k-ib'),
    tip:b.dataset.kTip||'',label:b.getAttribute('aria-label')||'',bar:bar?getComputedStyle(bar).backgroundColor:'',barW:bar?bar.getBoundingClientRect().width:0,barH:bar?bar.getBoundingClientRect().height:0}})()`,true);
  const rgbCss=c=>'rgb('+c.map(v=>Math.round(v*255)).join(', ')+')';
  // the tool's colour now sits in the properties panel, shown for a tool that puts colour on the page (a ✓ here)
  await tool(e,'check');
  let t1=await until('tool colour',()=>look('#kpdfProps [data-act="tool-colour"]'),3000);await shot(e,'polish-1-colour-toolbar');
  assert(t1&&t1.kib,'the tool colour button is an icon button: '+JSON.stringify(t1));
  assert(t1.icon&&!t1.dot,'a colour-picker icon (line and tone), not a plain dot: '+JSON.stringify(t1));
  assert(t1.barW>=10&&t1.barH>=3,'a colour bar under the icon: '+JSON.stringify(t1));
  assert(t1.tip&&t1.tip===t1.label,'tip and accessible name: '+JSON.stringify(t1));
  if(!EN)assert(!/[A-Za-z]/.test(t1.tip),'no Latin in the Arabic tip: '+t1.tip);
  // a picked colour shows on the bar at once
  await click(e,'[data-act="tool-colour"]');await until('chooser',()=>e.executeJavaScript('!!document.querySelector(".kpdf-color")',true),3000);
  await click(e,'.kpdf-color .kpdf-cswatch[data-colour="#ff0000"]').catch(async()=>{const c=await e.executeJavaScript('document.querySelectorAll(".kpdf-color .kpdf-cswatch[data-group=preset]")[32].dataset.colour',true);await click(e,'.kpdf-color .kpdf-cswatch[data-colour="'+c+'"]')});
  t1=await look('#kpdfProps [data-act="tool-colour"]');
  await addAt(e,'check',0,150,200);let s=await state(e);const k=s.pages[0].list.length-1;const col=s.pages[0].list[k].color;
  assert.equal(t1.bar,rgbCss(col),'the bar shows the tool colour');
  await selectItem(e,0,k);await until('format bar',()=>e.executeJavaScript('!!document.querySelector("#kpdfProps [data-act=colour]")',true),3000);
  const f1=await look('#kpdfProps [data-act="colour"]');await shot(e,'polish-1-colour-format-bar');
  assert(f1.icon&&!f1.dot&&f1.kib&&f1.tip&&f1.tip===f1.label,'the format bar\'s colour button is the same picker: '+JSON.stringify(f1));
  assert.equal(f1.bar,rgbCss(col),'its bar shows the item\'s colour');
  if(!EN)assert(!/[A-Za-z]/.test(f1.tip),'no Latin in the Arabic tip: '+f1.tip);
  await closeDiscard(await js('browser.activeId'));
  return 'dropper icon + colour bar ('+Math.round(t1.barW)+'×'+Math.round(t1.barH)+' px) in the options and the format bar; tips «'+t1.tip+'» / «'+f1.tip+'»';
 });

 await step('polish 2: the resize handle - dragged outward the item grows, inward it shrinks, its far corner stays put; text, picture (ratio kept), rectangle and mark, on a page turned 0/90/180/270',async()=>{
  const e=await openFile(PLAIN);const notes=[],shots=new Set();
  // one of each kind on the page
  await dragOn(e,'rect',0,80,120,120,70);
  await addAt(e,'check',0,320,150);
  await dropOn(e,{page:0,x:150,y:330,files:[{kind:'png',name:'pic.png',w:120,h:80}]});await until('image',async()=>(await state(e)).pages[0].list.some(x=>x.type==='image'),5000);
  await addText(e,0,320,320,EN?'Resize me':'غيّر حجمي');
  let s=await state(e);const kinds=s.pages[0].list.map(x=>x.type);
  const check=async(k,label)=>{
   await tool(e,'select');
   // in the middle of the view, so the handle can be dragged both ways on screen
   await e.executeJavaScript(`document.querySelector('${itemSel(0,k)}').scrollIntoView({block:'center',inline:'center'}),1`,true);await pause(150);let g;
   const r=await rectOf(e,itemSel(0,k));await clickAt(e,r.x+r.w/2,r.y+r.h/2);if((await state(e)).editing){key(e,'Escape');await pause(150);await clickAt(e,r.x+r.w/2,r.y+r.h/2)}
   g=await until('handle',async()=>{const v=await geom(e,0,k);return v&&v.handle?v:null},3000);
   const type=(await state(e)).pages[0].list[k].type;
   if(type==='image'&&!shots.has(label)){shots.add(label);await shot(e,'polish-2-handle-'+label.replace(/\D/g,''))}
   const cx=(g.box.l+g.box.r)/2,cy=(g.box.t+g.box.b)/2;let ux=g.handle.x-cx,uy=g.handle.y-cy;const n=Math.hypot(ux,uy)||1;ux/=n;uy/=n;
   // the far corner: the box corner opposite the handle
   const far=b=>({x:ux>0?b.l:b.r,y:uy>0?b.t:b.b});
   const area0=g.box.w*g.box.h,far0=far(g.box),it0=(await state(e)).pages[0].list[k];
   const to={x:g.handle.x+ux*36,y:g.handle.y+uy*36};await drag(e,g.handle,to);
   const g1=await geom(e,0,k),area1=g1.box.w*g1.box.h,far1=far(g1.box),it1=(await state(e)).pages[0].list[k];
   assert(area1>area0*1.15,label+' '+type+': dragged outward it grows ('+Math.round(area0)+' → '+Math.round(area1)+')');
   assert(Math.hypot(far1.x-far0.x,far1.y-far0.y)<(type==='text'?6:2.5),label+' '+type+': the far corner stays ('+JSON.stringify([far0,far1])+')');
   if(type!=='text')assert(g1.handle&&Math.hypot(g1.handle.x-to.x,g1.handle.y-to.y)<4,label+' '+type+': the handle follows the pointer ('+JSON.stringify([to,g1.handle])+')');
   if(type==='image')assert(Math.abs(it1.w/it1.h-it0.w/it0.h)<.05,label+': the picture keeps its ratio');
   const back={x:g1.handle.x-ux*24,y:g1.handle.y-uy*24};await drag(e,g1.handle,back);
   const g2=await geom(e,0,k),area2=g2.box.w*g2.box.h;
   assert(area2<area1*.92,label+' '+type+': dragged inward it shrinks ('+Math.round(area1)+' → '+Math.round(area2)+')');
   notes.push(type+' '+Math.round(area0)+'→'+Math.round(area1)+'→'+Math.round(area2));
  };
  for(const [k] of kinds.entries())await check(k,'page at 0°');
  for(const turn of [90,180,270]){
   await rotateCurrent(e,0);
   // a mark and a picture added on the turned page (they stand upright on it) next to the earlier ones
   if(turn===90){await addAt(e,'check',0,420,500);await dropOn(e,{page:0,x:250,y:600,files:[{kind:'png',name:'pic2.png',w:90,h:50,color:'#1040d0'}]});
    await until('image 2',async()=>(await state(e)).pages[0].list.filter(x=>x.type==='image').length===2,5000)}
   s=await state(e);
   for(const [k] of s.pages[0].list.entries())await check(k,'page at '+turn+'°');
   if(turn===90)await shot(e,'polish-2-resized-90');
  }
  await closeDiscard(await js('browser.activeId'));
  return notes.length+' resizes: '+notes.slice(0,6).join('; ')+' …';
 });

 await step('polish 2b: a draft saved and opened again - every item comes back selectable, movable and resizable like a new one (picture, text, rectangle, mark, date; and a picture and text on a turned page)',async()=>{
  // the plain file and a scanned certificate stored turned (/Rotate 90) after it
  const SRC=path.join(work,'draft-src.pdf'),DRAFT=path.join(work,'draft-resize.pdf');
  {const doc=await PDFLib.PDFDocument.load(fs.readFileSync(PLAIN));const p3=doc.addPage([841.89,595.28]);p3.drawRectangle({x:20,y:20,width:800,height:555,borderWidth:6});p3.setRotation(PDFLib.degrees(90));fs.writeFileSync(SRC,await doc.save())}
  let e=await openFile(SRC);
  await dropOn(e,{page:0,x:150,y:330,files:[{kind:'png',name:'pic.png',w:120,h:80}]});await until('image',async()=>(await state(e)).pages[0].list.some(x=>x.type==='image'),5000);
  await addText(e,0,320,320,EN?'Draft text':'نص المسودة');
  await dragOn(e,'rect',0,80,480,120,70);
  await addAt(e,'check',0,330,520);
  await addAt(e,'date',0,120,640);
  // page 2: a picture and text written, then the page turned (they turn with it and come back carrying an angle)
  await dropOn(e,{page:1,x:200,y:200,files:[{kind:'png',name:'pic2.png',w:90,h:60,color:'#1040d0'}]});await until('image 2',async()=>(await state(e)).pages[1].list.some(x=>x.type==='image'),5000);
  await addText(e,1,300,300,EN?'Turned':'مقلوب');
  await rotateCurrent(e,1);
  // page 3, the certificate: a picture and text on it, and the page turned once more by the person
  const P3=(await state(e)).pages.length-1;
  await dropOn(e,{page:P3,x:150,y:150,files:[{kind:'png',name:'pic3.png',w:70,h:110,color:'#10a040'}]});await until('image 3',async()=>(await state(e)).pages[P3].list.some(x=>x.type==='image'),5000);
  await addText(e,P3,200,400,EN?'Certificate':'شهادة');
  await rotateCurrent(e,P3);
  key(e,'Escape');await tool(e,'select');
  await saveVia(e,{file:DRAFT,kind:'draft'});
  await closeDiscard(await js('browser.activeId'));
  e=await openFile(DRAFT);let s=await state(e);
  const counts=s.pages.map(p=>p.list.length);assert.deepEqual([counts[0],counts[1],counts.at(-1)],[5,2,2],'the items come back as items: '+JSON.stringify(s.pages.map(p=>p.list.map(i=>i.type)))+' fallback '+s.flattenedElsewhere);
  const notes=[];
  for(const pg of [0,1,s.pages.length-1])for(const [k] of (await state(e)).pages[pg].list.entries()){
   await tool(e,'select');
   await e.executeJavaScript(`document.querySelector('.kpdf-item[data-page="${pg}"][data-item="${k}"]').scrollIntoView({block:'center',inline:'center'}),1`,true);await pause(150);
   const type=(await state(e)).pages[pg].list[k].type,label='draft p'+(pg+1)+' '+type;
   let r=await rectOf(e,itemSel(pg,k));await clickAt(e,r.x+r.w/2,r.y+r.h/2);if((await state(e)).editing){key(e,'Escape');await pause(150);await clickAt(e,r.x+r.w/2,r.y+r.h/2)}
   assert.deepEqual((await state(e)).sel,{page:pg,index:k},label+': selected');
   let g=await until(label+' handle',async()=>{const v=await geom(e,pg,k);return v&&v.handle?v:null},3000);
   // moved
   const it0=(await state(e)).pages[pg].list[k];
   await drag(e,{x:(g.box.l+g.box.r)/2,y:(g.box.t+g.box.b)/2},{x:(g.box.l+g.box.r)/2+30,y:(g.box.t+g.box.b)/2+20});
   const it1=(await state(e)).pages[pg].list[k];assert(Math.hypot(it1.x-it0.x,it1.y-it0.y)>10,label+': moved '+JSON.stringify([it0,it1]));
   // resized both ways
   g=await until(label+' handle again',async()=>{const v=await geom(e,pg,k);return v&&v.handle?v:null},3000);
   const cx=(g.box.l+g.box.r)/2,cy=(g.box.t+g.box.b)/2;let ux=g.handle.x-cx,uy=g.handle.y-cy;const n=Math.hypot(ux,uy)||1;ux/=n;uy/=n;
   const a0=g.box.w*g.box.h;await drag(e,g.handle,{x:g.handle.x+ux*36,y:g.handle.y+uy*36});
   const g1=await geom(e,pg,k),a1=g1.box.w*g1.box.h;assert(a1>a0*1.15,label+': dragged outward it grows ('+Math.round(a0)+' → '+Math.round(a1)+') '+JSON.stringify((await state(e)).pages[pg].list[k]));
   await drag(e,g1.handle,{x:g1.handle.x-ux*24,y:g1.handle.y-uy*24});
   const g2=await geom(e,pg,k),a2=g2.box.w*g2.box.h;assert(a2<a1*.92,label+': dragged inward it shrinks ('+Math.round(a1)+' → '+Math.round(a2)+')');
   notes.push(label+' '+Math.round(a0)+'→'+Math.round(a1)+'→'+Math.round(a2));
  }
  await shot(e,'polish-2b-draft-resized');
  await closeDiscard(await js('browser.activeId'));
  return notes.join('; ');
 });

 await step('polish 3: a picture always lands wholly on the page it is dropped on - a blank page then a turned scanned certificate, dropped at its top edge and corners, at every turn; a move cannot take an item off its page; no colour controls for a picture',async()=>{
  // page 1 text, page 2 blank, page 3 a landscape scan stored turned (/Rotate 90)
  const doc=await PDFLib.PDFDocument.load(fs.readFileSync(PLAIN));doc.addPage([595.28,841.89]);
  const W=300,H=200,px=Buffer.alloc(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4,v=(x<8||y<8||x>W-9||y>H-9||(y%20<2&&x>30&&x<270))?60:230;px[i]=v;px[i+1]=v;px[i+2]=v;px[i+3]=255}
  const png=await doc.embedPng(nativeImage.createFromBitmap(px,{width:W,height:H}).toPNG());
  const p3=doc.addPage([841.89,595.28]);p3.drawImage(png,{x:0,y:0,width:841.89,height:595.28});p3.setRotation(PDFLib.degrees(90));
  const F=path.join(work,'certificate.pdf');fs.writeFileSync(F,await doc.save());
  const e=await openFile(F);let s=await state(e);const P=s.pages.length-1;
  // smaller, so a page turned to landscape fits across the view (the drops are made at visible points)
  // (0.6: with the tools rail and the properties panel open beside the page, a turned page at 80% ran past the view)
  e.focus();for(let k=0;k<10&&(await state(e)).zoom>0.6;k++){key(e,'-',['control']);await pause(250)}s=await state(e);assert.equal(s.pages[P].src,P,'three pages');
  const seen=[];
  const dropCheck=async(label,x,y,w,h)=>{
   const n0=(await state(e)).pages[P].list.length;
   await dropOn(e,{page:P,x,y,files:[{kind:'png',name:'p.png',w,h,color:'#d01020'}]});
   const v=await until('dropped '+label,async()=>{const q=await state(e);return q.pages[P].list.length===n0+1?q:null},6000);
   assert(v.pages.slice(0,P).every(p=>!p.list.some(i=>i.type==='image')),label+': not on another page');
   const g=await geom(e,P,n0);if(!inside(g))await shot(e,'polish-3-insert-outside');assert(inside(g),label+': wholly on the page '+JSON.stringify(g));seen.push(label);
  };
  for(const turn of [0,90,180,270]){
   const pg=s.pages[P];const d=turn%180?{w:pg.h,h:pg.w}:{w:pg.w,h:pg.h};
   // as seen: page coordinates of the drop point are the visual ones (dropOn takes them from the sheet's corner)
   await dropCheck(turn+'° top edge, tall',d.w/2,3,60,220);
   await dropCheck(turn+'° top-left, wide',4,4,240,60);
   await dropCheck(turn+'° bottom-right',d.w-4,d.h-4,160,120);
   if(turn===90)await shot(e,'polish-3-insert-turned');
   if(turn<270){await rotateCurrent(e,P);s=await state(e)}
  }
  // the signature lands wholly on the page too
  const SIG=sigPicture(path.join(work,'polish-sig.png'));await tool(e,'signature');await until('signature dialog',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="signature"]\')',true),5000);
  await sigUpload(e);nextOpen=SIG;await click(e,'.kpdf-dialog [data-act="sig-attach"]');await until('preview',()=>e.executeJavaScript('!document.querySelector(\'.kpdf-dialog [data-act="sig-apply"]\').disabled',true),6000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-act="sig-apply"]\').click(),1',true);
  // pressed at the page's top edge, clear of the pictures dropped there
  {const pg=(await state(e)).pages[P],dw=pg.rot%180?pg.h:pg.w;const q=await pagePoint(e,P,dw*.8,2);await clickAt(e,q.x,q.y+1)}
  s=await until('signature',async()=>{const q=await state(e);return q.pages[P].list.some(x=>x.sig)?q:null},5000);
  {const k=s.pages[P].list.findIndex(x=>x.sig);assert(inside(await geom(e,P,k)),'the signature is wholly on the page')}
  // a move cannot take a picture off its page, at any edge
  key(e,'Escape');await tool(e,'select');const k=0;
  for(const [dx,dy] of [[0,-900],[-900,0],[900,0],[0,900]]){
   const r=await rectOf(e,itemSel(P,k));await drag(e,{x:r.x+r.w/2,y:r.y+r.h/2},{x:r.x+r.w/2+dx,y:r.y+r.h/2+dy},12);
   const g=await geom(e,P,k);assert(inside(g),'moved by '+dx+','+dy+': still wholly on the page '+JSON.stringify(g));
  }
  // the format bar of a picture has no colour controls
  const r=await rectOf(e,itemSel(P,k));await clickAt(e,r.x+r.w/2,r.y+r.h/2);
  await until('format bar',()=>e.executeJavaScript('!!document.querySelector("#kpdfProps")',true),3000);
  const ctl=await e.executeJavaScript('({swatches:document.querySelectorAll("#kpdfProps .kpdf-swatch").length,colour:!!document.querySelector("#kpdfProps [data-act=colour]"),del:!!document.querySelector("#kpdfProps [data-act=delete]")})',true);
  await shot(e,'polish-3-image-format-bar');
  assert.deepEqual(ctl,{swatches:0,colour:false,del:true},'a picture\'s format bar has no colour controls: '+JSON.stringify(ctl));
  await closeDiscard(await js('browser.activeId'));
  return seen.length+' drops on a /Rotate 90 scan at 0/90/180/270 all inside; signature inside; moves held on the page; picture bar without colours';
 });


 // ---- batch 2 (owner 2026-12-09).
 await step('batch2 8: pictures opened from the start page (and scans made into one PDF) open into the editor without the save dialog; it is asked for only on Save, and closing with the unsaved document asks first',async()=>{
  const e=await openEditorTab();
  const dir=path.join(work,'b2-pics');fs.mkdirSync(dir,{recursive:true});const A=path.join(dir,'a.png');fs.writeFileSync(A,pngOf(200,20,30));
  nextOpen=[A];await click(e,'[data-act="tile-images"]');
  await loaded(e,(EN?'Pictures':'صور')+'.pdf');await pause(1500);
  assert.equal(await e.executeJavaScript('!!document.querySelector(".kpdf-dialog")',true),false,'no dialog when the pictures open');
  await click(e,'#kpdfSave');
  await until('save asked on Save',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save"]\')',true),5000);
  await e.executeJavaScript('document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-answer="cancel"]\').click(),1',true);
  await until('dialog closed',()=>e.executeJavaScript('!document.querySelector(".kpdf-dialog")',true),3000);
  const id=await js('browser.activeId');await js('kinan.closeTab('+id+')');
  await until('close asks',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="close"]\')',true),5000);
  await e.executeJavaScript('setTimeout(()=>document.querySelector(\'.kpdf-dialog[data-dialog="close"] [data-answer="discard"].kpdf-btn\').click(),0),1',true).catch(()=>{});
  await until('tab closed',async()=>!(await js('browser.tabs.some(t=>t.id==='+id+')')),15000);
  return 'opened with no dialog; Save asks; closing asks';
 });


 // A file as Word writes one (the case in the owner's form): each lam-alef ligature is ONE glyph whose ToUnicode is the
 // two letters «لا». Made from a file this editor wrote (where a ligature is two glyphs at one point): the alef of each
 // pair is dropped and the lam's glyph maps to lam+alef. The xref is left stale (pdf.js rebuilds it).
 function wordLike(buf){
  const zlib=require('zlib');let pdf=buf.toString('latin1');const streams=[];
  pdf.replace(/\/Length (\d+)\s*>>\s*stream\r?\n/g,(m,len,at)=>{const start=at+m.length;streams.push({head:at,start,end:start+Number(len)});return m});
  const raw=st=>{try{return zlib.inflateSync(Buffer.from(pdf.slice(st.start,st.end),'latin1')).toString('latin1')}catch{return null}};
  const uni=new Map();
  for(const st of streams){const t=raw(st);if(t&&t.includes('beginbfchar'))for(const m of t.matchAll(/<([0-9A-Fa-f]{4})> <([0-9A-Fa-f]+)>/g))uni.set(m[1].toLowerCase(),m[2].toUpperCase())}
  const lams=new Set();const edits=new Map();
  for(const st of streams){const t=raw(st);if(!t||!t.includes(' Tj'))continue;
   const out=t.replace(/(1 0 0 -1 (\S+) (\S+) Tm\n<([0-9a-f]{4})> Tj\n)(1 0 0 -1 \2 \3 Tm\n<([0-9a-f]{4})> Tj)/g,(m,a,x,y,g1,b,g2)=>uni.get(g1)==='0627'&&uni.get(g2)==='0644'?(lams.add(g2),b):m);
   if(out!==t)edits.set(st,out)}
  for(const st of streams){const t=raw(st);if(t&&t.includes('beginbfchar'))edits.set(st,t.replace(/<([0-9A-Fa-f]{4})> <0644>/g,(m,g)=>lams.has(g.toLowerCase())?'<'+g+'> <06440627>':m))}
  for(const st of [...edits.keys()].sort((p,q)=>q.start-p.start)){const z=zlib.deflateSync(Buffer.from(edits.get(st),'latin1')).toString('latin1');
   pdf=pdf.slice(0,st.head)+'/Length '+z.length+'\n>>\nstream\n'+z+pdf.slice(st.end)}
  assert(lams.size>0,'the ligatures were made single glyphs');
  return Buffer.from(pdf,'latin1');
 }
const FORM_LINES=['هل واجهت أي مشكلات أثناء تجربتك؟','لا','ما الاقتراحات التي تودّ مشاركتها؟','☐ 1 ☐ 2 ☐ 3 ☐ 10'],lines=FORM_LINES;
 // Arabic form lines written by this editor (b2-arabic.pdf) and the same file as Word writes it (b2-arabic-word.pdf).
 let formFiles=null;
 async function arabicForm(){
  if(formFiles)return formFiles;
  const e=await openEditorTab();await startTool(e,'quick-blank');await loaded(e,(EN?'New document':'مستند جديد')+'.pdf');
  for(let i=0;i<lines.length;i++)await addText(e,0,320,90+i*60,(i===3?'\u200f':'')+lines[i]);
  const OUT=path.join(work,'b2-arabic.pdf');await saveVia(e,{file:OUT,kind:'final'});
  await closeDiscard(await js('browser.activeId'));
  const WORD=path.join(work,'b2-arabic-word.pdf');fs.writeFileSync(WORD,wordLike(fs.readFileSync(OUT)));
  return formFiles={OUT,WORD};
 }
 await step('batch2 6: the text panel reads Arabic as written - a lam-alef ligature stays «لا» (not «ال»: «مشكلات», «الاقتراحات»), a mark stays on its letter («تودّ»), and a row of boxes and numbers on an Arabic page reads from the right (☐ 1 ☐ 2 … ☐ 10); in a file from this editor and in one written as Word writes it',async()=>{
  const {OUT,WORD}=await arabicForm();
  const seen=[];
  for(const file of [OUT,WORD]){
   const r=await openFile(file);await sideTab(r,'text');
   const text=await until('panel text',async()=>{const v=await r.executeJavaScript('document.querySelector("#kpdfText")?.textContent',true);return v&&v.length>20?v:null},8000);
   const got=text.split('\n').map(x=>x.replace(/[\u200e\u200f]/g,'').trim()).filter(Boolean);
   for(const w of lines)assert(got.includes(w),path.basename(file)+' reads «'+w+'»: '+JSON.stringify(got));
   seen.push(got.join(' | '));
   await closeDiscard(await js('browser.activeId'));
  }
  return seen.join(' ‖ ');
 });

 await step('batch2 7: the start page is one composed surface set in the page (a card on its own background, below the strip), its drop zone says what to drop and which files (two lines, no «or drag the file here» under the button), and the link row hidden until «From a link» is chosen',async()=>{
  const e=await openEditorTab();await until('start',()=>e.executeJavaScript('!!document.querySelector(".kpdf-start-card .kpdf-tiles")',true),5000);await pause(400);
  const look=()=>e.executeJavaScript(`(()=>{const q=s=>document.querySelector(s),st=q('.kpdf-start'),c=q('.kpdf-start-card'),row=q('#kpdfLinkRow');const a=st.getBoundingClientRect(),b=c.getBoundingClientRect(),cs=getComputedStyle(c);
   return {cardBg:cs.backgroundColor,pageBg:getComputedStyle(st).backgroundColor,border:parseFloat(cs.borderTopWidth),above:Math.round(b.top-a.top),below:Math.round(a.bottom-b.bottom),
    dropTexts:[...q('#kpdfDrop').querySelectorAll('p,span.kpdf-muted')].map(x=>x.textContent),rowShown:!!row&&!row.hidden&&row.getClientRects().length>0,focus:document.activeElement?.id||''}})()`,true);
  const a=await look();await shot(e,'batch2-7-start');
  assert(a.cardBg!==a.pageBg&&a.border>0,'the start page is a card on its own background: '+JSON.stringify(a));
  assert(a.above>=12,'the card sits clear of the strip: '+a.above+' px');
  assert.deepEqual(a.dropTexts,[EN?'Drop a file here to start':'أفلت ملفاً هنا لتبدأ',EN?'PDF, or a picture: PNG, JPG and WebP':'بي دي إف، أو صورة: PNG وJPG وWebP'],'what to drop, and which files: '+JSON.stringify(a.dropTexts));
  assert.equal(a.rowShown,false,'the link row is hidden at first');
  await startTool(e,'quick-link');const b=await look();await shot(e,'batch2-7-link');
  assert(b.rowShown&&b.focus==='kpdfUrl','«From a link» shows the link row and puts the cursor in it: '+JSON.stringify(b));
  await closeDiscard(await js('browser.activeId'));
  return 'card on '+a.pageBg+', '+a.above+'/'+a.below+' px above/below; «'+a.dropTexts.join(' / ')+'»; link row on choosing';
 });

 await step('batch2 10: text selected on the page copies in reading order (Ctrl+C and «Copy» from the menu) - Arabic with its ligatures, a row of boxes and numbers from the right; a part of a line copies only that part',async()=>{
  const {WORD}=await arabicForm();
  // (the first open right after the file is written can miss the picker's answer under Xvfb: opened again)
  const e=await openFile(WORD).catch(()=>openFile(WORD));await tool(e,'select');
  await until('text layer',()=>e.executeJavaScript('document.querySelectorAll(".kpdf-sheet[data-index=\'0\'] .textLayer span").length>3',true),8000);
  const selectAll=()=>e.executeJavaScript('(()=>{const l=document.querySelector(".kpdf-sheet[data-index=\'0\'] .textLayer");const r=document.createRange();r.selectNodeContents(l);const s=getSelection();s.removeAllRanges();s.addRange(r);return s.toString().length})()',true);
  const read=async()=>(await clipboard.readText()).split(/\r?\n/).map(x=>x.replace(/[\u200e\u200f]/g,'').trim()).filter(Boolean);
  await selectAll();await clipboard.writeText('');e.focus();e.copy();await until('menu copy',async()=>(await clipboard.readText()).length>0,3000);
  const menu=await read();assert.deepEqual(menu,lines,'«Copy» from the menu: '+JSON.stringify(menu));
  await selectAll();await clipboard.writeText('');e.focus();key(e,'C',['control']);await until('Ctrl+C',async()=>(await clipboard.readText()).length>0,3000);
  assert.deepEqual(await read(),lines,'Ctrl+C');
  await shot(e,'batch2-10-selected');
  // part of one line: the first word of the question
  const part=await e.executeJavaScript(`(()=>{const spans=[...document.querySelectorAll('.kpdf-sheet[data-index="0"] .textLayer span')].filter(s=>s.textContent.includes('واجهت'));const tn=spans[0].firstChild;const i=tn.data.indexOf('واجهت');
   const r=document.createRange();r.setStart(tn,i);r.setEnd(tn,i+5);const s=getSelection();s.removeAllRanges();s.addRange(r);return s.toString()})()`,true);
  await clipboard.writeText('');e.focus();e.copy();await until('part copied',async()=>(await clipboard.readText()).length>0,3000);
  assert.equal((await clipboard.readText()).trim(),'واجهت','a part of a line: '+part);
  await e.executeJavaScript('getSelection().removeAllRanges(),1',true);
  await closeDiscard(await js('browser.activeId'));
  return menu.join(' | ');
 });

 await step('batch2 1: each tool has its own cursor over the page - pen, marker and eraser drawn from the icon library, text an I-beam, hand a grab, shapes and marks a crosshair; the resize handle\'s cursor points along its corner',async()=>{
  const e=await openFile(PLAIN);
  const cur=async name=>{await tool(e,name);return e.executeJavaScript('getComputedStyle(document.querySelector(\'.kpdf-sheet[data-index="0"] .kpdf-layer\')).cursor',true)};
  const seen={};for(const n of ['ink','marker','highlight','eraser','text','hand','rect','ellipse','line','check'])seen[n]=await cur(n);
  for(const n of ['ink','marker','highlight','eraser'])assert(/^url\("data:image\/svg\+xml/.test(seen[n])&&/crosshair$/.test(seen[n]),n+': '+String(seen[n]).slice(0,60));
  assert(seen.ink!==seen.eraser&&seen.ink!==seen.marker,'pen, marker and eraser differ');
  // owner 2026-12-11 («غير علامة الزايد…»): shapes and marks show their own icon too, not a plus
  assert.equal(seen.text,'text');assert.equal(seen.hand,'grab');for(const n of ['rect','ellipse','line','check'])assert(/^url\("data:image\/svg\+xml/.test(seen[n])&&/crosshair$/.test(seen[n]),n+': '+String(seen[n]).slice(0,60));
  assert(new Set(['rect','ellipse','line','check'].map(n=>seen[n])).size===4,'each shape and mark its own icon');
  await tool(e,'ink');await shot(e,'batch2-1-pen');
  // the first handle is the bottom-right corner (the page is laid out left to right in both languages) and its cursor
  // points along that corner; an item shown turned takes the diagonal it then points along (dirCursor). Before
  // 2026-12-13 this expected nesw in Arabic: the old resizeCursor flipped it by the interface's direction although the
  // handle was on the bottom-right corner there too.
  await dragOn(e,'rect',0,120,120,90,60);await selectItem(e,0,0);
  const h0=await e.executeJavaScript('getComputedStyle(document.querySelector(".kpdf-item [data-handle]")).cursor',true);
  assert.equal(h0,'nwse-resize','upright handle: '+h0);
  await closeDiscard(await js('browser.activeId'));
  return Object.entries(seen).map(([k,v])=>k+'='+(v.startsWith('url')?'svg':v)).join(', ')+'; handle '+h0;
 });

 await step('batch2 2: «Apply» in the signature dialog keeps the signature at once and lists it in «Choose signature», where it is picked and placed; deleted from there (owner 2026-12-13: PDF24 dialog, was «Save to My signatures»)',async()=>{
  // the same picture is kept once (an earlier scenario may have kept it): start from an empty list
  try{fs.rmSync(path.join(profile,'pdf-signatures.json'))}catch{}
  const e=await openFile(PLAIN);const SIG=sigPicture(path.join(work,'b2-sig.png'));
  const open=async()=>{await tool(e,'signature');await until('signature dialog',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="signature"]\')',true),5000);await pause(150)};
  const cards=()=>e.executeJavaScript('document.querySelectorAll(".kpdf-dialog .kpdf-sig-use").length',true);
  await open();const n0=await cards();
  const nw=await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-act="sig-new"]\')?.textContent.trim()',true);
  assert.equal(nw,EN?'+ New signature':'+ توقيع جديد');
  await sigUpload(e);nextOpen=SIG;await click(e,'.kpdf-dialog [data-act="sig-attach"]');
  await until('apply ready',()=>e.executeJavaScript('!document.querySelector(\'.kpdf-dialog [data-act="sig-apply"]\').disabled',true),6000);
  await click(e,'.kpdf-dialog [data-act="sig-apply"]');
  await until('dialog closed',()=>e.executeJavaScript('!document.querySelector(".kpdf-dialog")',true),3000);
  {const q=await pagePoint(e,0,300,520);await clickAt(e,q.x,q.y)}
  await until('placed',async()=>(await state(e)).pages[0].list.some(x=>x.sig),5000);
  await until('kept in the profile',()=>{try{return JSON.parse(fs.readFileSync(path.join(profile,'pdf-signatures.json'),'utf8')).list.length===n0+1}catch{return false}},5000);
  await open();assert.equal(await cards(),n0+1,'listed when the dialog opens again');
  await shot(e,'batch2-2-signatures');
  await click(e,'.kpdf-dialog .kpdf-sig-card:first-child .kpdf-sig-use');
  await until('dialog closed',()=>e.executeJavaScript('!document.querySelector(".kpdf-dialog")',true),3000);
  {const q=await pagePoint(e,0,300,620);await clickAt(e,q.x,q.y)}
  await until('placed again',async()=>(await state(e)).pages[0].list.filter(x=>x.sig).length===2,5000);
  await open();await click(e,'.kpdf-dialog .kpdf-sig-card:first-child .kpdf-sig-del');await until('deleted',async()=>await cards()===n0,5000);
  await click(e,'.kpdf-dialog .kpdf-dialog-close');await pause(200);
  await closeDiscard(await js('browser.activeId'));
  return n0+' → '+(n0+1)+' kept by «Apply», picked and placed, deleted';
 });

 await step('batch2 4: an item dragged from one page and let go over the next one moves to that page, under the pointer (a rectangle and a text); undo puts it back',async()=>{
  const e=await openFile(PLAIN);assert((await state(e)).pages.length>=2,'two pages at least');
  const n1=(await state(e)).pages[1].items;
  await dragOn(e,'rect',0,250,700,80,50);await addText(e,0,120,760,'نقل');
  for(const [k,label] of [[0,'rectangle'],[0,'text']]){
   await tool(e,'select');
   await e.executeJavaScript('(()=>{const m=document.querySelector("#kpdfMain"),a=document.querySelector(\'.kpdf-sheet[data-index="0"]\').getBoundingClientRect(),b=m.getBoundingClientRect();m.scrollTop+=a.bottom-(b.top+b.height/2);return 1})()',true);await pause(250);
   // both read at once (rectOf scrolls what it measures into view)
   const [it,sh]=await e.executeJavaScript(`[${JSON.stringify(itemSel(0,k))},'.kpdf-sheet[data-index="1"]'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})`,true);
   const from={x:it.x+it.w/2,y:it.y+it.h/2},to={x:from.x,y:sh.y+60};
   await drag(e,from,to,14);await pause(200);
   const st=await state(e);
   assert.equal(st.pages[1].items,n1+(label==='text'?2:1),label+' now on page 2: '+JSON.stringify(st.pages.map(p=>p.items)));
   const placed=st.pages[1].list[st.pages[1].list.length-1];
   assert(placed.y<120,label+' under the pointer near the top of page 2: y='+placed.y);
  }
  assert.equal((await state(e)).pages[0].items,0,'page 1 left empty');
  await shot(e,'batch2-4-moved');
  key(e,'Escape');key(e,'Z',['control']);await until('undo',async()=>(await state(e)).pages[0].items===1,3000);
  await closeDiscard(await js('browser.activeId'));
  return 'rectangle and text moved to page 2; undo brings the text back';
 });

 await step('batch2 10b: a scanned page (no text layer) has «Extract text»: the page is read by OCR on this computer, its lines show in the text panel and become selectable and copyable over the page; hidden where there is no OCR',async()=>{
  const SCAN=path.join(work,'scanned.pdf'),open=async()=>{const e=await openFile(SCAN);await sideTab(e,'text');
   await until('scan note',()=>e.executeJavaScript('(()=>{const n=document.querySelector("#kpdfScanNote");return n&&!n.hidden})()',true),5000);await pause(300);return e};
  const button=e=>e.executeJavaScript('(()=>{const b=document.querySelector(\'#kpdfScanNote [data-act="ocr-page"]\');return b?!b.hidden&&b.offsetParent!==null:null})()',true);
  ocr.mode='none';let e=await open();
  assert.notEqual(await button(e),true,'no OCR here: no button');
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  ocr.mode='ok';ocr.calls.length=0;e=await open();
  await until('ocr button',()=>button(e),4000);
  await shot(e,'batch2-10b-scanned');
  await click(e,'#kpdfScanNote [data-act="ocr-page"]');
  await until('read',()=>e.executeJavaScript('(document.querySelector("#kpdfText")?.textContent||"").includes("KINAN 2026")',true),6000);
  const panel=await e.executeJavaScript('document.querySelector("#kpdfText").textContent',true);
  assert.deepEqual(panel.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),['مرحبا بالعالم','KINAN 2026'],'text panel: '+JSON.stringify(panel));
  assert.equal(ocr.calls.length,1,'read once');assert(ocr.calls[0].png&&ocr.calls[0].W>=1000,'the page as a picture large enough to read: '+JSON.stringify(ocr.calls[0]));
  assert.equal(await e.executeJavaScript('document.querySelector("#kpdfScanNote").hidden',true),true,'the page has text now');
  const where=await until('ocr layer',()=>e.executeJavaScript(`(()=>{const s=[...document.querySelectorAll('.kpdf-sheet[data-index="0"] .textLayer span')].find(x=>x.textContent==='مرحبا بالعالم');if(!s)return null;
   const a=s.getBoundingClientRect(),p=document.querySelector('.kpdf-sheet[data-index="0"]').getBoundingClientRect();return {top:(a.top-p.top)/p.height,left:(a.left-p.left)/p.width,w:a.width/p.width}})()`,true),5000);
  assert(Math.abs(where.top-.1)<.03&&Math.abs(where.left-.2)<.03&&Math.abs(where.w-.4)<.06,'the line sits where it was read: '+JSON.stringify(where));
  await e.executeJavaScript('(()=>{const l=document.querySelector(".kpdf-sheet[data-index=\'0\'] .kpdf-ocr-layer");const r=document.createRange();r.selectNodeContents(l);const s=getSelection();s.removeAllRanges();s.addRange(r);return 1})()',true);
  await clipboard.writeText('');e.focus();e.copy();await until('copied',async()=>(await clipboard.readText()).length>0,3000);
  assert.deepEqual((await clipboard.readText()).split(/\r?\n/).map(x=>x.replace(/[\u200e\u200f]/g,'').trim()).filter(Boolean),['مرحبا بالعالم','KINAN 2026'],'copied from the page');
  await shot(e,'batch2-10b-read');
  await e.executeJavaScript('getSelection().removeAllRanges(),1',true);
  await js('kinan.closeTab(browser.activeId)');await pause(300);
  return 'hidden without OCR; read '+JSON.stringify(ocr.calls[0])+'; line at '+JSON.stringify(where);
 });

 await step('batch2 5: a PDF with no form fields but printed ☐ boxes and ____ lines - «Detect fields» marks them on the page; a box takes a tick, a line takes text written on it',async()=>{
  let e=await openEditorTab();await startTool(e,'quick-blank');await loaded(e,(EN?'New document':'مستند جديد')+'.pdf');
  await addText(e,0,300,100,'الاسم: ____________');await addText(e,0,300,170,'☐ نعم ☐ لا');
  const OUT=path.join(work,'b2-flat-form.pdf');await saveVia(e,{file:OUT,kind:'final'});await closeDiscard(await js('browser.activeId'));
  e=await openFile(OUT);await sideTab(e,'fields');
  await until('detect button',()=>e.executeJavaScript('!!document.querySelector(\'[data-act="detect-fields"]\')',true),4000);
  await click(e,'[data-act="detect-fields"]');
  const spots=await until('spots',()=>e.executeJavaScript('(()=>{const s=[...document.querySelectorAll(\'.kpdf-sheet[data-index="0"] .kpdf-spot\')].map(x=>x.dataset.kind);return s.length?s:null})()',true),5000);
  assert.deepEqual([...spots].sort(),['check','check','line'],'two boxes and one line: '+JSON.stringify(spots));
  await shot(e,'batch2-5-spots');
  const n0=(await state(e)).pages[0].items;
  const box=await rectOf(e,'.kpdf-sheet[data-index="0"] .kpdf-spot[data-kind="check"]');
  await click(e,'.kpdf-sheet[data-index="0"] .kpdf-spot[data-kind="check"]');
  await until('ticked',async()=>(await state(e)).pages[0].items===n0+1,3000);
  let st=await state(e),it=st.pages[0].list[st.pages[0].list.length-1];
  assert.equal(it.type,'check','a tick: '+JSON.stringify(it));
  const tick=await rectOf(e,itemSel(0,n0));
  assert(Math.abs(tick.x+tick.w/2-(box.x+box.w/2))<6&&Math.abs(tick.y+tick.h/2-(box.y+box.h/2))<6,'the tick sits on the box: '+JSON.stringify({tick,box}));
  assert.equal(await e.executeJavaScript('document.querySelectorAll(\'.kpdf-sheet[data-index="0"] .kpdf-spot\').length',true),2,'that spot is used');
  const line=await rectOf(e,'.kpdf-sheet[data-index="0"] .kpdf-spot[data-kind="line"]');
  // the new tick is selected and its options bar sits above it (PDF24); Escape lets it go before the line is used
  e.focus();key(e,'Escape');await pause(150);
  await click(e,'.kpdf-sheet[data-index="0"] .kpdf-spot[data-kind="line"]');
  await until('typing on the line',()=>e.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),3000);
  await type(e,'كنان');key(e,'Escape');await pause(200);
  st=await state(e);it=st.pages[0].list[st.pages[0].list.length-1];
  assert.equal(it.type,'text');assert.equal(marks(it.text),'كنان');
  const typed=await rectOf(e,itemSel(0,st.pages[0].items-1));
  assert(typed.y+typed.h>line.y&&typed.y<line.y+line.h&&typed.x>=line.x-4&&typed.x+typed.w<=line.x+line.w+4,'the text is on the line: '+JSON.stringify({typed,line}));
  await shot(e,'batch2-5-filled');
  await closeDiscard(await js('browser.activeId'));
  return 'spots '+spots.join(', ')+'; ticked; «كنان» on the line';
 });

 // Batch 2 item 3 (owner 2026-12-09): more controls per tool and property in the format bar and the tool options.
 // Dark runs along one row of a rendered page (pixels): a solid line is one run, a dashed one many, a dotted one more.
 const runsOn=(img,y,x0,x1)=>{let n=0,on=false,ink=0;for(let x=x0;x<x1;x++){const d=dark(...sample(img,x,y));if(d){ink++;if(!on)n++}on=d}return {runs:n,ink}};
 await step('batch2 3a: line style - solid, dashed or dotted for lines, arrows, rectangles, ellipses and polylines, in the tool options and the format bar; the saved file draws it so',async()=>{
  const e=await openEditorTab();await startTool(e,'quick-blank');await loaded(e,(EN?'New document':'مستند جديد')+'.pdf');
  await tool(e,'line');
  const btn=await until('line style button',()=>e.executeJavaScript('(()=>{const b=document.querySelector(\'#kpdfProps [data-act="dash-dashed"]\');return b?{kib:b.classList.contains("k-ib"),label:b.getAttribute("aria-label")||"",tip:b.title||"",icon:!!b.querySelector("svg.ki")}:null})()',true),3000);
  assert(btn.kib&&btn.label&&btn.icon,'an icon button with a name: '+JSON.stringify(btn));
  if(!EN)assert(!/[A-Za-z]/.test(btn.label),'no Latin in the Arabic name: '+btn.label);
  const items=await until('choices',()=>e.executeJavaScript('(()=>{const m=[...document.querySelectorAll(\'#kpdfProps [data-act^="dash-"]\')];return m.length?m.map(b=>b.dataset.act+"|"+(b.getAttribute("aria-label")||"").trim()):null})()',true),3000);
  assert.deepEqual(items.map(x=>x.split('|')[0]),['dash-solid','dash-dashed','dash-dotted'],'three styles: '+items.join(', '));
  if(!EN)assert(items.every(x=>!/[A-Za-z]/.test(x.split('|')[1])),'Arabic labels: '+items.join(', '));
  await shot(e,'batch2-3a-menu');
  await propPick(e,'dash-dashed');
  // a dashed line drawn with the tool; then a rectangle (the tool keeps the style) changed to dotted in the format bar
  const a=await pagePoint(e,0,100,300);await drag(e,a,{x:a.x+300*a.z,y:a.y});
  let st=await state(e);let it=st.pages[0].list[st.pages[0].list.length-1];
  assert.equal(it.type,'line');assert.equal(it.dash,'dashed','the new line is dashed: '+JSON.stringify(it));
  const svg=await e.executeJavaScript(`document.querySelector('${itemSel(0,0)} svg path').getAttribute('stroke-dasharray')||''`,true);
  assert(/\d/.test(svg),'drawn dashed on the page: '+svg);
  await dragOn(e,'rect',0,100,400,200,100);
  st=await state(e);it=st.pages[0].list[1];assert.equal(it.dash,'dashed','the rectangle takes the style');
  await selectItem(e,0,1);await until('format bar',()=>e.executeJavaScript('!!document.querySelector(\'#kpdfProps [data-act="dash-dotted"]\')',true),3000);
  assert.equal(await e.executeJavaScript('document.querySelector(\'#kpdfProps [data-act="dash-dashed"]\').getAttribute("aria-pressed")',true),'true','the item\'s style is marked');
  await propPick(e,'dash-dotted');
  assert.equal((await state(e)).pages[0].list[1].dash,'dotted','the selected rectangle turns dotted');
  await shot(e,'batch2-3a-format-bar');
  // and a solid line to compare
  await tool(e,'line');await propPick(e,'dash-solid');
  const b=await pagePoint(e,0,100,600);await drag(e,b,{x:b.x+300*b.z,y:b.y});
  st=await state(e);assert(!st.pages[0].list[2].dash,'solid has no style: '+JSON.stringify(st.pages[0].list[2]));
  key(e,'Escape');
  const OUT=path.join(work,'b2-3a-dash.pdf');await saveVia(e,{file:OUT,kind:'final'});
  const img=render(OUT,1,144);
  const dashed=runsOn(img,600,210,790),dotted=runsOn(img,800,240,560),solid=runsOn(img,1200,210,790);
  assert(solid.runs<=2&&solid.ink>500,'the solid line is whole: '+JSON.stringify(solid));
  assert(dashed.runs>=15&&dashed.ink>150&&dashed.ink<solid.ink*.85,'the line is dashed in the file: '+JSON.stringify(dashed));
  assert(dotted.runs>=25&&dotted.ink<dashed.ink*1.2,'the rectangle\'s top edge is dotted in the file: '+JSON.stringify(dotted));
  await closeDiscard(await js('browser.activeId'));
  return 'file runs: solid '+JSON.stringify(solid)+', dashed '+JSON.stringify(dashed)+', dotted '+JSON.stringify(dotted);
 });

 await step('batch2 3b: a picture turns a quarter at a time from the format bar, about its middle, kept on the page; the saved file has it turned',async()=>{
  const e=await openEditorTab();await startTool(e,'quick-blank');await loaded(e,(EN?'New document':'مستند جديد')+'.pdf');
  await dropOn(e,{page:0,x:300,y:300,files:[{kind:'png',name:'wide.png',w:160,h:60,color:'#d01020'}]});
  await until('image',async()=>(await state(e)).pages[0].list.some(x=>x.type==='image'),5000);
  await selectItem(e,0,0);
  const b=await until('rotate button',()=>e.executeJavaScript('(()=>{const b=document.querySelector(\'#kpdfProps [data-act="rotate"]\');return b?{kib:b.classList.contains("k-ib"),label:b.getAttribute("aria-label")||"",icon:!!b.querySelector("svg.ki")}:null})()',true),3000);
  assert(b.kib&&b.label&&b.icon,'an icon button with a name: '+JSON.stringify(b));
  if(!EN)assert(!/[A-Za-z]/.test(b.label),'no Latin in the Arabic name: '+b.label);
  const box=()=>e.executeJavaScript(`(()=>{const r=document.querySelector('${itemSel(0,0)}').getBoundingClientRect();return {cx:r.left+r.width/2,cy:r.top+r.height/2,w:r.width,h:r.height}})()`,true);
  const b0=await box();
  await click(e,'#kpdfProps [data-act="rotate"]');await pause(150);
  let st=await state(e),b1=await box();
  assert.equal(((st.pages[0].list[0].angle%360)+360)%360,90,'a quarter turn: '+JSON.stringify(st.pages[0].list[0]));
  assert(Math.abs(b1.w-b0.h)<3&&Math.abs(b1.h-b0.w)<3,'the box stands the other way: '+JSON.stringify([b0,b1]));
  assert(Math.hypot(b1.cx-b0.cx,b1.cy-b0.cy)<3,'turned about its middle: '+JSON.stringify([b0,b1]));
  await shot(e,'batch2-3b-rotated');
  for(let k=0;k<3;k++){await click(e,'#kpdfProps [data-act="rotate"]');await pause(120)}
  st=await state(e);assert.equal(((st.pages[0].list[0].angle%360)+360)%360,0,'four turns: upright again');
  await click(e,'#kpdfProps [data-act="rotate"]');await pause(120);
  key(e,'Z',['control']);await until('undo',async()=>((((await state(e)).pages[0].list[0].angle%360)+360)%360)===0,3000);
  key(e,'Y',['control']);await until('redo',async()=>((((await state(e)).pages[0].list[0].angle%360)+360)%360)===90,3000);
  key(e,'Escape');
  const OUT=path.join(work,'b2-3b-rotate.pdf');await saveVia(e,{file:OUT,kind:'final'});
  const img=render(OUT,1);let x0=1e9,y0=1e9,x1=-1,y1=-1;
  for(let y=0;y<img.h;y++)for(let x=0;x<img.w;x++)if(reddish(...sample(img,x,y))){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
  const W=x1-x0+1,H=y1-y0+1;
  assert(x1>0&&H>W*1.8,'the picture stands upright in the file: '+JSON.stringify({x0,y0,W,H}));
  await closeDiscard(await js('browser.activeId'));
  return 'page box '+Math.round(b0.w)+'×'+Math.round(b0.h)+' → '+Math.round(b1.w)+'×'+Math.round(b1.h)+'; in the file '+W+'×'+H+' pt';
 });

 await step('batch2 3c: a picture is cropped from the format bar - «Crop» shows a handle on each edge, an edge dragged in hides that part (the rest keeps its size and place), dragged back shows it; the saved file and a reopened draft keep the crop',async()=>{
  const e=await openEditorTab();await startTool(e,'quick-blank');await loaded(e,(EN?'New document':'مستند جديد')+'.pdf');
  // a picture red on its left half and blue on its right half
  const W=200,H=100,px=Buffer.alloc(W*H*4);for(let i=0;i<W*H;i++){const left=(i%W)<W/2;px[i*4]=left?32:208;px[i*4+1]=16;px[i*4+2]=left?208:32;px[i*4+3]=255}
  const b64=nativeImage.createFromBitmap(px,{width:W,height:H}).toPNG().toString('base64');
  await dropOn(e,{page:0,x:300,y:300,files:[{name:'halves.png',type:'image/png',b64}]});
  await until('image',async()=>(await state(e)).pages[0].list.some(x=>x.type==='image'),5000);
  await selectItem(e,0,0);
  const b=await until('crop button',()=>e.executeJavaScript('(()=>{const b=document.querySelector(\'#kpdfProps [data-act="crop"]\');return b?{kib:b.classList.contains("k-ib"),label:b.getAttribute("aria-label")||"",tip:b.dataset.kTip||"",icon:!!b.querySelector("svg.ki")}:null})()',true),3000);
  assert(b.kib&&b.label&&b.tip===b.label&&b.icon,'an icon button with a name and tip: '+JSON.stringify(b));
  if(!EN)assert(!/[A-Za-z]/.test(b.label),'no Latin in the Arabic name: '+b.label);
  const it0=(await state(e)).pages[0].list[0];
  await click(e,'#kpdfProps [data-act="crop"]');
  const edges=await until('crop handles',()=>e.executeJavaScript(`(()=>{const h=[...document.querySelectorAll('${itemSel(0,0)} .kpdf-handle[data-edge]')];return h.length?h.map(x=>x.dataset.edge).sort().join(''):null})()`,true),3000);
  assert.equal(edges,'blrt','a handle on each edge');
  assert.equal(await e.executeJavaScript('document.querySelector(\'#kpdfProps [data-act="crop"]\').getAttribute("aria-pressed")',true),'true','the crop button shows it is on');
  await shot(e,'batch2-3c-crop-handles');
  const handle=edge=>rectOf(e,itemSel(0,0)+' .kpdf-handle[data-edge="'+edge+'"]').then(r=>({x:r.x+r.w/2,y:r.y+r.h/2}));
  const box0=await rectOf(e,itemSel(0,0));
  // the right half (blue) hidden: the right edge dragged in by half the width
  let p=await handle('r');await drag(e,p,{x:p.x-box0.w/2,y:p.y},10);
  let it=(await state(e)).pages[0].list[0];
  assert(Math.abs(it.w-it0.w/2)<3&&Math.abs(it.h-it0.h)<2&&Math.abs(it.x-it0.x)<2,'half as wide, same height and place: '+JSON.stringify([it0,it]));
  assert(it.crop&&Math.abs(it.crop.r-.5)<.03,'the crop: '+JSON.stringify(it.crop));
  // the top quarter hidden
  p=await handle('t');await drag(e,p,{x:p.x,y:p.y+box0.h/4},10);
  it=(await state(e)).pages[0].list[0];
  assert(Math.abs(it.h-it0.h*.75)<3&&Math.abs(it.y-(it0.y+it0.h/4))<3,'the top quarter hidden, the rest in place: '+JSON.stringify(it));
  // the picture inside is not squeezed: it is still drawn at its full size, moved and clipped
  const drawn=await e.executeJavaScript(`(()=>{const i=document.querySelector('${itemSel(0,0)} img').getBoundingClientRect(),b=document.querySelector('${itemSel(0,0)}').getBoundingClientRect();return {iw:i.width,ih:i.height,bw:b.width,bh:b.height}})()`,true);
  assert(Math.abs(drawn.iw-box0.w)<3&&Math.abs(drawn.ih-box0.h)<3,'the picture keeps its size under the crop: '+JSON.stringify([drawn,box0]));
  // the left edge dragged out past the picture's edge: it stops at the picture
  p=await handle('l');await drag(e,p,{x:p.x-40,y:p.y},6);
  it=(await state(e)).pages[0].list[0];assert(Math.abs(it.x-it0.x)<2&&!(it.crop.l>0),'the left edge stops at the picture\'s edge: '+JSON.stringify(it));
  await shot(e,'batch2-3c-cropped');
  await click(e,'#kpdfProps [data-act="crop"]');
  assert.equal(await e.executeJavaScript(`document.querySelectorAll('${itemSel(0,0)} .kpdf-handle[data-edge]').length`,true),0,'crop ends: the edge handles go');
  key(e,'Escape');
  const OUT=path.join(work,'b2-3c-crop.pdf');await saveVia(e,{file:OUT,kind:'final'});
  const img=render(OUT,1),blue=(r,g,b)=>b>150&&r<110&&g<110;let x0=1e9,y0=1e9,x1=-1,y1=-1,nb=0;
  for(let y=0;y<img.h;y++)for(let x=0;x<img.w;x++){const c=sample(img,x,y);if(reddish(...c)){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}else if(blue(...c))nb++}
  const RW=x1-x0+1,RH=y1-y0+1;
  assert(nb<20,'no blue in the file (the cropped half): '+nb);
  assert(Math.abs(RW-it.w)<3&&Math.abs(RH-it.h)<3&&Math.abs(x0-it.x)<3&&Math.abs(y0-it.y)<3,'the red half, cropped, where it was: '+JSON.stringify({x0,y0,RW,RH,it}));
  const DRAFT=path.join(work,'b2-3c-crop-draft.pdf');await saveVia(e,{file:DRAFT,kind:'draft'});
  await closeDiscard(await js('browser.activeId'));
  const e2=await openFile(DRAFT);const back=(await state(e2)).pages[0].list.find(x=>x.type==='image');
  assert(back&&back.crop&&Math.abs(back.crop.r-.5)<.03&&Math.abs(back.crop.t-.25)<.03,'the draft keeps the crop: '+JSON.stringify(back));
  await closeDiscard(await js('browser.activeId'));
  return 'crop '+JSON.stringify(it.crop)+'; file red '+RW+'×'+RH+' pt, blue '+nb+' px';
 });

 await step('rail 4: the double arrow, the curved arrow and the polygon are written to the saved file and render where the page showed them (both heads, the bow, the closing edge)',async()=>{
  const e=await openEditorTab();await startTool(e,'quick-blank');await loaded(e,(EN?'New document':'مستند جديد')+'.pdf');
  const red=(r,g,b)=>r>150&&g<110&&b<110;
  await tool(e,'arrow2');await click(e,'#kpdfProps [data-swatch="red"]');await click(e,'#kpdfProps [data-act="width-4"]');
  {const a=await pagePoint(e,0,100,480);await drag(e,a,{x:a.x+200*a.z,y:a.y})}
  await tool(e,'carrow');{const a=await pagePoint(e,0,100,600);await drag(e,a,{x:a.x+200*a.z,y:a.y})}
  await tool(e,'polygon');for(const [x,y] of [[100,680],[300,680],[200,770]]){const p=await pagePoint(e,0,x,y);await clickAt(e,p.x,p.y);await pause(350)}
  {const p=await pagePoint(e,0,100,680);await clickAt(e,p.x,p.y)}
  key(e,'Escape');await pause(200);
  const list=await e.executeJavaScript('window.__kpdfItems()[0]',true);
  assert.deepEqual(list.map(i=>i.type+(i.closed?'*':'')),['arrow2','carrow','polyline*'],'three items drawn: '+JSON.stringify(list.map(i=>i.type)));
  // the page's own drawing of each item, in page points (its paths' box)
  const shown=await e.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="0"]').getBoundingClientRect(),z=window.__kpdfState().zoom*96/72;
   return [0,1,2].map(k=>{const el=document.querySelector('.kpdf-item[data-page="0"][data-item="'+k+'"]');const rs=[...el.querySelectorAll('path,polyline,polygon,line')].map(q=>q.getBoundingClientRect()).filter(r=>r.width||r.height);
    const x0=Math.min(...rs.map(r=>r.left)),y0=Math.min(...rs.map(r=>r.top)),x1=Math.max(...rs.map(r=>r.right)),y1=Math.max(...rs.map(r=>r.bottom));
    return {x0:(x0-s.left)/z,y0:(y0-s.top)/z,x1:(x1-s.left)/z,y1:(y1-s.top)/z}})})()`,true);
  const OUT=path.join(work,'rail-shapes.pdf');await saveVia(e,{file:OUT,kind:'final'});
  const img=render(OUT,1,72);
  const box=(x0,y0,x1,y1)=>{let b=null;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*img.w+x)*4;if(red(img.b[i+2],img.b[i+1],img.b[i])){b=b||{x0:x,y0:y,x1:x,y1:y};b.x0=Math.min(b.x0,x);b.y0=Math.min(b.y0,y);b.x1=Math.max(b.x1,x+1);b.y1=Math.max(b.y1,y+1)}}return b};
  const filed=[box(60,440,340,530),box(60,540,340,640),box(60,650,340,800)];
  const off=filed.map((f,k)=>f?Math.max(...['x0','y0','x1','y1'].map(c=>Math.abs(f[c]-shown[k][c]))):99);
  const names=['double arrow','curved arrow','polygon'];
  off.forEach((d,k)=>assert(d<=4,names[k]+' in the file '+JSON.stringify(filed[k])+' vs on the page '+JSON.stringify(shown[k])+' (off by '+d.toFixed(1)+'pt)'));
  const col=(x,y0,y1)=>count(img,x,y0,x+1,y1,red);
  assert(col(112,466,495)>=9&&col(288,466,495)>=9,'the double arrow has a head at each end: start '+col(112,466,495)+'px, end '+col(288,466,495)+'px tall');
  assert(count(img,195,570,206,588,red)>4&&count(img,195,596,206,605,red)===0,'the curved arrow bows (red at its apex, none on the straight chord)');
  assert(count(img,145,715,156,728,red)>4,'the polygon is closed (its edge back to the first point is drawn)');
  await closeDiscard(await js('browser.activeId'));
  return names.map((n,k)=>n+' off '+off[k].toFixed(1)+'pt').join(', ');
 });

 await step('batch2 3d: text opacity - a text box takes an opacity from the format bar like the other items; the saved file writes it lighter',async()=>{
  const e=await openEditorTab();await startTool(e,'quick-blank');await loaded(e,(EN?'New document':'مستند جديد')+'.pdf');
  await addText(e,0,100,200,'KINAN كنان');await addText(e,0,100,400,'KINAN كنان');
  await selectItem(e,0,0);
  // a text box keeps its opacity behind «⋯» (the pill shows font, size, bold, italic and colour)
  await until('opacity number',()=>e.executeJavaScript('!!document.querySelector(\'#kpdfProps [data-act="opacity-num"]\')',true),3000);
  await propRange(e,'opacity-num',40);
  const st=await state(e);assert.equal(st.pages[0].list[0].opacity,.4,'the text takes 40%: '+JSON.stringify(st.pages[0].list[0]));
  assert(!st.pages[0].list[1].opacity,'the other text keeps its own');
  assert.equal(await e.executeJavaScript(`getComputedStyle(document.querySelector('${itemSel(0,0)}')).opacity`,true),'0.4','drawn at 40% on the page');
  await shot(e,'batch2-3d-text-opacity');
  key(e,'Escape');
  const OUT=path.join(work,'b2-3d-text.pdf');await saveVia(e,{file:OUT,kind:'final'});
  const img=render(OUT,1,144),black=(r,g,b)=>r+g+b<200,inked=(r,g,b)=>r+g+b<690;
  const light={black:count(img,180,340,700,460,black),ink:count(img,180,340,700,460,inked)},full={black:count(img,180,740,700,860,black),ink:count(img,180,740,700,860,inked)};
  assert(full.black>40,'the opaque text is dark: '+JSON.stringify(full));
  assert(light.ink>40&&light.black<5,'the 40% text is there but light: '+JSON.stringify(light));
  await closeDiscard(await js('browser.activeId'));
  return 'file pixels: 40% '+JSON.stringify(light)+', 100% '+JSON.stringify(full);
 });

 await step('batch2 7c: the recent files on the start page show their first page as a small picture, drawn lazily and kept for the session (opened again, no file is read twice, a locked one either); a locked or unreadable file keeps its icon; nothing moves when the pictures arrive',async()=>{
  // the first card a drawn page, the second a locked file, the third not a PDF at all (the others the blank mini page)
  const drawn=await PDFLib.PDFDocument.create(),pg=drawn.addPage([595.28,841.89]);
  pg.drawRectangle({x:60,y:420,width:475,height:360,color:PDFLib.rgb(.05,.05,.05)});pg.drawRectangle({x:60,y:80,width:475,height:260,color:PDFLib.rgb(.85,.1,.1)});
  fs.writeFileSync(DOWNLOADED[0].path,await drawn.save());fs.copyFileSync(fx.locked,DOWNLOADED[1].path);fs.writeFileSync(DOWNLOADED[2].path,'This is a plain text file, not a PDF.\n');
  const reads=new Map(),readFile=fs.promises.readFile;
  fs.promises.readFile=function(file,...rest){const k=String(file);reads.set(k,(reads.get(k)||0)+1);return readFile.call(this,file,...rest)};
  try{
   const look=e=>e.executeJavaScript(`(()=>{const r=el=>{const b=el.getBoundingClientRect();return [Math.round(b.left),Math.round(b.top),Math.round(b.width),Math.round(b.height)].join(',')};
    const main=document.querySelector('[data-act="open-file"]'),lis=[...document.querySelectorAll('#kpdfRecent li')].filter(l=>/^dl-/.test(l.querySelector('button').dataset.download));
    return {main:main?r(main):'',cards:lis.map(li=>{const btn=li.querySelector('button'),box=btn.querySelector('.kpdf-card-thumb'),img=box?.querySelector('img');
     return {id:btn.dataset.download,state:li.dataset.thumb||'',card:r(btn),box:box?r(box):'',icon:!!box?.querySelector('svg'),img:!!(img&&img.complete&&img.naturalWidth>0)}})}})()`,true);
   const pixels=e=>e.executeJavaScript(`(()=>{const img=document.querySelector('#kpdfRecent [data-download="dl-1"] .kpdf-card-thumb img');if(!img)return null;
    const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const g=c.getContext('2d');g.drawImage(img,0,0);const d=g.getImageData(0,0,c.width,c.height).data;
    let dark=0,red=0;for(let i=0;i<d.length;i+=4){if(d[i]+d[i+1]+d[i+2]<150)dark++;if(d[i]>150&&d[i+1]<90&&d[i+2]<90)red++}return {w:c.width,h:c.height,dark:dark/(c.width*c.height),red:red/(c.width*c.height)}})()`,true);
   const e=await openEditorTab();
   // the cards are drawn as they come into view: the list is scrolled into view first (a short screen hides the last row)
   await until('recent cards',()=>e.executeJavaScript('!!document.querySelector("#kpdfRecent li")',true),8000);
   await e.executeJavaScript('document.querySelector("#kpdfRecent").scrollIntoView({block:"end"}),1',true);await pause(60);
   const first=await look(e);
   // one row (Sami's design 2026-12-12): a card past the row's end is drawn when it is scrolled into view, so each is
   // brought into view in turn and the row put back before the cards are measured again
   const reveal=w=>w.executeJavaScript('(()=>{const l=[...document.querySelectorAll("#kpdfRecent li")].find(x=>!x.dataset.thumb);l?.scrollIntoView({block:"nearest",inline:"nearest"});return 1})()',true);
   const settle=async w=>{await until('thumbnails settled',async()=>{await reveal(w);const a=await look(w);return a.cards.length&&a.cards.every(c=>c.state)?a:null},15000);
    await w.executeJavaScript('document.querySelector(".kpdf-cards").scrollLeft=0,1',true);await pause(150);return look(w)};
   const done=await settle(e);
   const by=id=>done.cards.find(c=>c.id===id);
   assert(by('dl-1').state==='ok'&&by('dl-1').img&&!by('dl-1').icon,'the drawn file shows its first page: '+JSON.stringify(by('dl-1')));
   const px=await pixels(e);
   assert(px&&px.dark>.25&&px.red>.1,'the picture is the page (dark and red parts): '+JSON.stringify(px));
   for(const id of ['dl-2','dl-3'])assert(by(id).state==='none'&&by(id).icon&&!by(id).img,'a locked or unreadable file keeps its icon: '+id+' '+JSON.stringify(by(id)));
   assert.equal(done.main,first.main,'the main button did not move');
   const size=c=>c.split(',').slice(2).join('x');
   assert.equal(new Set(done.cards.map(c=>size(c.box))).size,1,'one box size for a picture and an icon: '+done.cards.map(c=>size(c.box)).join(' '));
   assert.deepEqual(done.cards.map(c=>c.card),first.cards.map(c=>c.card),'no card moved or changed size when the pictures arrived');
   await shot(e,'batch2-7c-start');
   const readsOnce=reads.get(DOWNLOADED[0].path)||0;assert.equal(readsOnce,1,'the drawn file is read once: '+readsOnce);
   await closeDiscard(await js('browser.activeId'));
   // opened again in the same session: the picture comes from memory, the file is not read again
   const e2=await openEditorTab();
   await until('recent cards again',()=>e2.executeJavaScript('!!document.querySelector("#kpdfRecent li")',true),8000);
   await e2.executeJavaScript('document.querySelector("#kpdfRecent").scrollIntoView({block:"end"}),1',true);
   const again=await settle(e2);
   assert(again.cards.find(c=>c.id==='dl-1').img,'the picture again');
   assert.equal(reads.get(DOWNLOADED[0].path)||0,1,'not read a second time');
   assert.equal(reads.get(DOWNLOADED[1].path)||0,1,'a locked file is remembered as having no picture, not read again');assert(again.cards.find(c=>c.id==='dl-2').icon,'and keeps its icon');
   await closeDiscard(await js('browser.activeId'));
   return 'picture '+px.w+'x'+px.h+' ('+Math.round(px.dark*100)+'% dark, '+Math.round(px.red*100)+'% red), box '+size(done.cards[0].box)+', '+done.cards.filter(c=>c.state==='ok').length+' pictures / '+done.cards.filter(c=>c.state==='none').length+' icons';
  }finally{fs.promises.readFile=readFile}
 });

 await step('batch2 11: the start page and the paper area wear the theme fabric as Settings does (the wash, its veil and the page colour, a gradient, not a flat colour); the bar(s) and the side panel are half-clear over it (Settings\' 78% and 72%), the start card and the paper solid; high contrast and a private window flat and solid',async()=>{
  const alpha=c=>{const m=String(c).match(/rgba?\(([^)]+)\)/);if(!m)return /^color\(/.test(c)?(Number((String(c).match(/\/\s*([\d.]+)\)/)||[])[1]??1)):1;const p=m[1].split(/[\s,\/]+/).filter(Boolean);return p.length>3?Number(p[3]):1};
  // a gradient layer that is not the transparent fallback: some colour in it is not fully clear
  const fabric=img=>/gradient/.test(img)&&/(rgb|oklch|oklab|color|hsl|lab|lch)\(/.test(String(img).replace(/rgba\(0, 0, 0, 0\)/g,''));
  const read=(e,sels)=>e.executeJavaScript(`(()=>{const out={};for(const [k,s] of Object.entries(${JSON.stringify(sels)})){const el=document.querySelector(s);if(!el){out[k]=null;continue}const cs=getComputedStyle(el);out[k]={bg:cs.backgroundColor,img:cs.backgroundImage}}
   out.frame=['x','y','w','h'].map(k=>document.body.style.getPropertyValue('--kpdf-f'+k)).join(' ');out.wash=(document.body.style.getPropertyValue('--wash')||'').length;return out})()`,true);
  const flat=(e,cls,sels)=>e.executeJavaScript(`(()=>{document.body.classList.add(${JSON.stringify(cls)});const out={};for(const [k,s] of Object.entries(${JSON.stringify(sels)})){const el=document.querySelector(s);if(!el){out[k]=null;continue}const cs=getComputedStyle(el);out[k]={bg:cs.backgroundColor,img:cs.backgroundImage}}
   document.body.classList.remove(${JSON.stringify(cls)});return out})()`,true);
  // the start page
  const e=await openEditorTab();await until('start',()=>e.executeJavaScript('!!document.querySelector(".kpdf-start-card")',true),5000);await pause(400);
  const START={start:'.kpdf-start',card:'.kpdf-start-card'};
  const s=await read(e,START);
  assert(s.wash>=400,'the theme\'s wash reaches the editor whole (it is longer than 400 characters): '+s.wash);
  assert(fabric(s.start.img),'the start page is a gradient, not a flat colour: '+JSON.stringify(s.start));
  assert.equal(alpha(s.card.bg),1,'the start card stays solid: '+s.card.bg);
  assert(/px/.test(s.frame),'the view\'s frame in the window came from main: '+s.frame);
  for(const cls of ['kx-high-contrast','private-mode']){const f=await flat(e,cls,START);assert(f.start.img==='none'&&alpha(f.start.bg)===1,cls+': the start page is flat: '+JSON.stringify(f.start))}
  await closeDiscard(await js('browser.activeId'));
  // a file open: the paper area, the bar, the pages panel
  const d=await openFile(PLAIN);await sideTab(d,'pages');await until('thumbs',()=>d.executeJavaScript('!!document.querySelector(".kpdf-thumbs canvas")',true),8000);await pause(300);
  const ED={main:'.kpdf-main',bars:'.kpdf-bars',onebar:'.kpdf-bars .kpdf-toolbar',panel:'.kpdf-panel',sheet:'.kpdf-sheet'};
  const m=await read(d,ED);
  assert(fabric(m.main.img),'the paper area is a gradient, not a flat colour: '+JSON.stringify(m.main));
  for(const k of ['bars','panel'])assert(alpha(m[k].bg)<1&&alpha(m[k].bg)>.5,'the '+k+' is half-clear over the fabric: '+m[k].bg);
  assert(alpha(m.onebar.bg)<1,'the one bar inside .kpdf-bars lets it through (no solid fill of its own; two bars until batch2 12): '+m.onebar.bg);
  assert.equal(alpha(m.sheet.bg),1,'the paper stays solid: '+m.sheet.bg);
  for(const cls of ['kx-high-contrast','private-mode']){const f=await flat(d,cls,ED);
   assert(f.main.img==='none'&&alpha(f.main.bg)===1,cls+': the paper area is flat: '+JSON.stringify(f.main));
   for(const k of ['bars','panel'])assert.equal(alpha(f[k].bg),1,cls+': the '+k+' is solid: '+f[k].bg)}
  await shot(d,'batch2-11-editor');
  await closeDiscard(await js('browser.activeId'));
  return 'start '+s.start.img.slice(0,60)+'…; bars '+m.bars.bg+', panel '+m.panel.bg+'; frame '+s.frame;
 });


 await step('batch2 12: one bar (owner 2026-12-09 «خليهم شريط واحد وزع الادوات حسب وظيفتها»): a single toolbar row inside .kpdf-bars, every control in it grouped by function in reading order (file name | undo/redo | select/hand | text | marks | shapes | draw | insert | colour and options | zoom | find, print | save) with a separator between groups; at 1280, 1000 and 760 it neither overflows nor wraps - what does not fit folds into «More», where every folded control is',async()=>{
  const d=await openFile(PLAIN);await pause(300);
  // The tools moved to the rail beside the page and their options to the properties panel (owner 2026-12-10/11):
  // the top bar keeps the file, history, zoom, output and save groups.
  // PDF24's top bar (Sami 2026-12-12): open/print, history, pages, zoom, the three essentials by name, output, panels, save.
  const ORDER=['file','open','history','pages','zoom','features','output','panels','save'];
  const look=()=>d.executeJavaScript(`(()=>{const bars=document.querySelector('.kpdf-bars');const rows=bars?[...bars.querySelectorAll('[role="toolbar"]')]:[];const bar=rows[0];if(!bar)return {rows:0};
   const br=bar.getBoundingClientRect(),vis=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden'};
   const groups=[...bar.querySelectorAll('[data-bar-group]')].map(g=>({id:g.dataset.barGroup,vis:vis(g),prevSep:!!(g.previousElementSibling&&g.previousElementSibling.classList.contains('kpdf-sep'))}));
   const ctrls=[...bar.querySelectorAll('button,output')].filter(vis);const tops=new Set(ctrls.map(c=>{const r=c.getBoundingClientRect();return Math.round((r.top+r.bottom)/2/6)}));
   const out=[...bar.querySelectorAll('button,output')].filter(vis).filter(c=>{const r=c.getBoundingClientRect();return r.left<br.left-1||r.right>br.right+1});
   const acts=[...bar.querySelectorAll('[data-act],[data-tool],[data-group-more],#kpdfZoom,#kpdfSave')].filter(vis).map(b=>b.dataset.act||b.dataset.tool||(b.dataset.groupMore?'more-'+b.dataset.groupMore:b.id));
   const more=bar.querySelector('[data-act="bar-more"]');
   const tipless=[...bar.querySelectorAll('button')].filter(vis).filter(b=>!b.getAttribute('aria-label')&&!b.textContent.trim()).length;
   return {rows:rows.length,inner:bars.querySelectorAll('.kpdf-toolbar').length,w:innerWidth,h:Math.round(br.height),scroll:bar.scrollWidth,client:bar.clientWidth,lines:tops.size,out:out.length,groups,acts,more:more&&vis(more),tipless}})()`,true);
  const ALL=['undo','redo','find','print','kpdfSave','kpdfZoom'];
  const seen=[];
  try{
  for(const W of [1280,1000,760]){
   win.setSize(W,900);await pause(700);
   const a=await look();
   assert.equal(a.rows,1,W+': one toolbar inside the bars: '+JSON.stringify(a));assert.equal(a.inner,1,W+': no second bar');
   assert.deepEqual(a.groups.map(g=>g.id),ORDER,W+': grouped in this order: '+a.groups.map(g=>g.id).join(' '));
   const shown=a.groups.filter(g=>g.vis);for(const g of shown.slice(1))assert(g.prevSep,W+': a separator before «'+g.id+'»');
   assert(a.scroll<=a.client+1,W+': nothing overflows the bar ('+a.scroll+' > '+a.client+')');assert.equal(a.out,0,W+': no control outside the bar');
   assert.equal(a.lines,1,W+': one row of controls, not two');assert(a.h<=56,W+': one row high: '+a.h);
   assert.equal(a.tipless,0,W+': every button has a name');
   const missing=ALL.filter(x=>!a.acts.includes(x));
   if(missing.length){
    assert(a.more,W+': folded controls '+missing.join(',')+' but no «More» button');
    await click(d,'[data-act="bar-more"]');await pause(200);
    const inMenu=await d.executeJavaScript('[...document.querySelectorAll(".kpdf-menu [data-act]")].map(b=>b.dataset.act)',true);
    for(const m of missing.filter(x=>x!=='kpdfZoom'))assert(inMenu.includes(m)||inMenu.includes('bar-'+m),W+': «'+m+'» is in «More»: '+inMenu.join(','));
    if(missing.includes('kpdfZoom'))assert(inMenu.includes('zoom-in')&&inMenu.includes('zoom-out'),W+': zoom is in «More»: '+inMenu.join(','));
    key(d,'Escape');await d.executeJavaScript('document.querySelectorAll(".kpdf-menu").forEach(m=>m.remove()),1',true);
   }else assert(!a.more,W+': nothing folded, no «More»');
   seen.push(W+': '+a.scroll+'/'+a.client+(missing.length?' more('+missing.join(',')+')':''));
  }
  if(seen[0].includes('more('))throw Error('at 1280 everything shows: '+seen[0]);
  {const r=await look();assert(r.scroll<=r.client+1&&r.lines===1&&r.out===0,'760: one row that fits')}
  await shot(d,'batch2-12-onebar-760');await tool(d,'select');
  }finally{win.setSize(1440,900);await pause(400)}
  await shot(d,'batch2-12-onebar');
  await closeDiscard(await js('browser.activeId'));
  return seen.join('; ');
 });


 await step('batch2 12b: a menu taken off the page without being closed (a list that went away under it) leaves nothing behind - the next menu still takes a press on its items (the width list from «More» failed so in full English runs: a menu removed while Escape was still on its way left its «press outside» listener, which then shut every later menu at the press, before the click landed)',async()=>{
  const d=await openFile(PLAIN);await pause(300);
  // the rail's «more» list (PDF24 rail, Sami 2026-12-13: the shapes past the rail's own are in it)
  await click(d,'[data-group-more="shapes"]');await until('shapes list',()=>d.executeJavaScript('!!document.querySelector(\'.kpdf-menu [data-tool="triangle"]\')',true),2000);await pause(100);
  await d.executeJavaScript('document.querySelectorAll(".kpdf-menu").forEach(m=>m.remove()),1',true);await pause(100);
  await click(d,'[data-group-more="shapes"]');await until('shapes list again',()=>d.executeJavaScript('!!document.querySelector(\'.kpdf-menu [data-tool="triangle"]\')',true),2000);await pause(100);
  await click(d,'.kpdf-menu [data-tool="triangle"]');
  const on=await until('triangle chosen',async()=>(await state(d)).tool==='triangle'&&await d.executeJavaScript('!!document.querySelector(\'.kpdf-rail [data-group-more="shapes"][aria-pressed="true"]\')',true),2000).catch(()=>false);
  const left=await d.executeJavaScript('document.querySelectorAll(".kpdf-menu").length',true);
  await tool(d,'select');await closeDiscard(await js('browser.activeId'));
  assert(on,'the item pressed in the next menu took the press (the triangle is the tool); menus left open: '+left);
  return 'next menu takes the press';
 });


 await step('batch2 13: the bottom status bar (page N of M, the «edited on your device» note) is half-clear like the top bar (78% --surface, the theme wash through it); high contrast and a private window keep it solid',async()=>{
  const alpha=c=>{const m=String(c).match(/rgba?\(([^)]+)\)/);if(!m)return /^color\(/.test(c)?(Number((String(c).match(/\/\s*([\d.]+)\)/)||[])[1]??1)):1;const p=m[1].split(/[\s,\/]+/).filter(Boolean);return p.length>3?Number(p[3]):1};
  const d=await openFile(PLAIN);await pause(300);
  const read=cls=>d.executeJavaScript(`(()=>{if(${JSON.stringify(cls)})document.body.classList.add(${JSON.stringify(cls)});const g=s=>getComputedStyle(document.querySelector(s)).backgroundColor;const out={status:g('.kpdf-status'),bars:g('.kpdf-bars'),view:getComputedStyle(document.querySelector('.kpdf-view')).backgroundImage};if(${JSON.stringify(cls)})document.body.classList.remove(${JSON.stringify(cls)});return out})()`,true);
  const m=await read('');
  assert(alpha(m.status)<1&&alpha(m.status)>.5,'the status bar is half-clear: '+m.status);
  assert.equal(m.status,m.bars,'the same fill as the top bar');
  assert(/gradient/.test(m.view),'the wash is under it: '+m.view.slice(0,80));
  for(const cls of ['kx-high-contrast','private-mode']){const f=await read(cls);assert.equal(alpha(f.status),1,cls+': the status bar is solid: '+f.status)}
  await shot(d,'batch2-13-status');
  await closeDiscard(await js('browser.activeId'));
  return 'status '+m.status;
 });


 await step('batch2 14: find floats (owner 2026-12-09 «يطلع بنافذة عائمة»): the bar holds only its find button; the button or Ctrl+F opens a small panel under the bar by the button - field, «N of M», previous, next, close - over the page (it moves neither the bar nor the page), solid; Enter/Shift+Enter and previous/next step, Escape or × close it and focus goes back to the button; at 760 (find folded into «More») Ctrl+F opens it inside the window',async()=>{
  const alpha=c=>{const m=String(c).match(/rgba?\(([^)]+)\)/);if(!m)return /^color\(/.test(c)?(Number((String(c).match(/\/\s*([\d.]+)\)/)||[])[1]??1)):1;const p=m[1].split(/[\s,\/]+/).filter(Boolean);return p.length>3?Number(p[3]):1};
  const d=await openFile(PLAIN);await pause(300);
  const geo=()=>d.executeJavaScript(`(()=>{const r=s=>{const e=document.querySelector(s);if(!e)return null;const b=e.getBoundingClientRect();return {x:b.left,y:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height}};
   const f=document.querySelector('#kpdfFind');const cs=f&&getComputedStyle(f);
   return {bar:r('.kpdf-bars'),main:r('#kpdfMain'),btn:r('.kpdf-toolbar [data-act="find"]'),pop:f&&!f.hidden?r('#kpdfFind'):null,inBar:!!(f&&f.closest('.kpdf-bars')),pos:cs&&cs.position,bg:cs&&cs.backgroundColor,shadow:cs&&cs.boxShadow,
    parts:f?{input:!!f.querySelector('input#kpdfFindInput'),count:!!f.querySelector('#kpdfFindCount'),prev:f.querySelector('[data-act="find-prev"]')?.getAttribute('aria-label'),next:f.querySelector('[data-act="find-next"]')?.getAttribute('aria-label'),close:f.querySelector('[data-act="find-close"]')?.getAttribute('aria-label')}:null,
    focus:document.activeElement&&(document.activeElement.id||document.activeElement.dataset.act),w:innerWidth,h:innerHeight}})()`,true);
  const g0=await geo();
  assert(!g0.inBar,'the find field is not in the bar');
  await click(d,'.kpdf-toolbar [data-act="find"]');await until('find open',()=>d.executeJavaScript('!document.querySelector("#kpdfFind").hidden',true),3000);
  const g1=await geo();
  assert(['fixed','absolute'].includes(g1.pos),'it floats: '+g1.pos);
  assert.deepEqual([g1.bar.h,g1.main.y,g1.main.h],[g0.bar.h,g0.main.y,g0.main.h],'the bar and the page did not move');
  assert(g1.pop.y>=g1.bar.b-1&&g1.pop.y<=g1.bar.b+16,'just under the bar: '+g1.pop.y+' / '+g1.bar.b);
  assert(Math.abs((g1.pop.x+g1.pop.r)/2-(g1.btn.x+g1.btn.r)/2)<g1.pop.w,'by the find button');
  assert(g1.pop.x>=0&&g1.pop.r<=g1.w,'inside the window');
  assert.equal(alpha(g1.bg),1,'solid: '+g1.bg);assert(g1.shadow&&g1.shadow!=='none','with a shadow');
  assert(g1.parts.input&&g1.parts.count&&g1.parts.prev&&g1.parts.next&&g1.parts.close,'field, count, previous, next, close: '+JSON.stringify(g1.parts));
  assert.equal(g1.focus,'kpdfFindInput','the field has the focus');
  await type(d,'الصفحة');
  const c1=await until('count',async()=>{const v=await d.executeJavaScript('document.querySelector("#kpdfFindCount").textContent',true);return v?v:null},5000);
  assert.match(marks(c1),STR.found);
  await click(d,'#kpdfFind [data-act="find-next"]');assert.match(marks(await d.executeJavaScript('document.querySelector("#kpdfFindCount").textContent',true)),STR.found2,'next');
  await click(d,'#kpdfFind [data-act="find-prev"]');assert.match(marks(await d.executeJavaScript('document.querySelector("#kpdfFindCount").textContent',true)),STR.found,'previous');
  await shot(d,'batch2-14-find');
  d.focus();await d.executeJavaScript('document.querySelector("#kpdfFindInput").focus(),1',true);key(d,'Escape');await pause(200);
  const g2=await geo();assert(!g2.pop,'Escape closes it');assert.equal(g2.focus,'find','focus is back on the find button: '+g2.focus);
  key(d,'F',['control']);await until('open again',()=>d.executeJavaScript('!document.querySelector("#kpdfFind").hidden',true),3000);
  await click(d,'#kpdfFind [data-act="find-close"]');assert(!(await geo()).pop,'× closes it');
  win.setSize(760,900);await pause(700);
  try{
  d.focus();key(d,'F',['control']);await until('open at 760',()=>d.executeJavaScript('!document.querySelector("#kpdfFind").hidden',true),3000);
  const g3=await geo();assert(g3.pop.x>=0&&g3.pop.r<=g3.w&&g3.pop.y>=g3.bar.b-1,'at 760 inside the window under the bar: '+JSON.stringify(g3.pop));
  key(d,'Escape');await pause(150);
  }finally{win.setSize(1440,900);await pause(400)}
  await closeDiscard(await js('browser.activeId'));
  return 'panel '+Math.round(g1.pop.w)+'×'+Math.round(g1.pop.h)+' at '+Math.round(g1.pop.x)+','+Math.round(g1.pop.y)+'; '+c1;
 });

 // Owner 2026-12-11 items 1-4 (screenshots: a saved signature spilling out of its tile, the pen's red swatch under every
 // tool, a plus for every tool, no clear way back to a closed properties panel).
 await step('owner 12-11 B: a saved signature fits its tile; no colour for tools that put none; every placing tool shows its own icon as the pointer; the properties panel has a top-bar switch that never folds and F4',async()=>{
  const e=await openFile(PLAIN);const notes=[];
  // 1. a wide, tall picture kept as a saved signature sits wholly inside its tile
  const W=1800,H=900,px=Buffer.alloc(W*H*4);for(let i=0;i<W*H;i++){const x=i%W,y=(i/W)|0,v=(x<20||y<20||x>W-21||y>H-21||Math.abs(y-H/2)<6)?20:250;px[i*4]=v;px[i*4+1]=v;px[i*4+2]=v;px[i*4+3]=255}
  const BIG=path.join(work,'big-sig.png');fs.writeFileSync(BIG,nativeImage.createFromBitmap(px,{width:W,height:H}).toPNG());
  await tool(e,'signature');await until('signature dialog',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="signature"]\')',true),5000);
  await sigUpload(e);nextOpen=BIG;await click(e,'.kpdf-dialog [data-act="sig-attach"]');await until('preview',()=>e.executeJavaScript('!document.querySelector(\'.kpdf-dialog [data-act="sig-apply"]\').disabled',true),6000);
  const kept=()=>{try{return JSON.parse(fs.readFileSync(path.join(profile,'pdf-signatures.json'),'utf8')).list.length}catch{return 0}},k0=kept();
  await click(e,'.kpdf-dialog [data-act="sig-apply"]');{const q=await pagePoint(e,0,300,520);await clickAt(e,q.x,q.y)}
  await until('kept',()=>kept()===k0+1,5000);await tool(e,'signature');await until('signature dialog again',()=>e.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="signature"] .kpdf-sig-use\')',true),5000);
  const fit=await until('saved tile',()=>e.executeJavaScript(`(()=>{const b=document.querySelector('.kpdf-sig-card:first-child .kpdf-sig-use');const img=b&&b.querySelector('img');if(!img||!img.complete||!img.naturalWidth)return null;
   const r=b.getBoundingClientRect(),i=img.getBoundingClientRect(),d=b.closest('.kpdf-dialog-card')?.getBoundingClientRect()||r;return {tile:[r.left,r.top,r.right,r.bottom].map(Math.round),img:[i.left,i.top,i.right,i.bottom].map(Math.round),card:[d.left,d.right].map(Math.round),fit:getComputedStyle(img).objectFit}})()`,true),6000);
  assert(fit.img[0]>=fit.tile[0]-1&&fit.img[1]>=fit.tile[1]-1&&fit.img[2]<=fit.tile[2]+1&&fit.img[3]<=fit.tile[3]+1&&fit.fit==='contain','the saved picture inside its tile: '+JSON.stringify(fit));
  await shot(e,'owner-1211-sig-tile');
  await e.executeJavaScript('(()=>{const c=document.querySelector(\'.kpdf-dialog [data-answer="cancel"]\');if(c)c.click();return 1})()',true);key(e,'Escape');await pause(200);
  notes.push('signature '+(fit.img[2]-fit.img[0])+'×'+(fit.img[3]-fit.img[1])+' in a '+(fit.tile[2]-fit.tile[0])+'×'+(fit.tile[3]-fit.tile[1])+' tile');
  // 2. colour only for tools that put one on the page, in the tool's own colour
  const colourOf=()=>e.executeJavaScript(`(()=>{const b=document.querySelector('#kpdfProps [data-act="tool-colour"]');const bar=b&&b.querySelector('.kpdf-colour-bar');return {btn:!!b,bar:bar?getComputedStyle(bar).backgroundColor:'',none:!!document.querySelector('#kpdfProps [data-field="tool-none"]')}})()`,true);
  for(const name of ['select','hand','eraser','whiteout']){await tool(e,name);await pause(120);const c=await colourOf();assert(!c.btn,name+': no colour control: '+JSON.stringify(c))}
  await tool(e,'highlight');const hl=await colourOf();await tool(e,'ink');const pen=await colourOf();
  assert(hl.btn&&pen.btn&&hl.bar&&pen.bar&&hl.bar!==pen.bar,'the highlighter and the pen each show their own colour: '+JSON.stringify({hl,pen}));
  await tool(e,'select');const sel=await colourOf();assert(sel.none,'«no colour» said for the pointer');
  notes.push('no colour for select/hand/eraser/whiteout; highlight '+hl.bar+' vs pen '+pen.bar);
  // 3. pointers: an icon for every placing tool, the plus nowhere
  const cur=async name=>{await tool(e,name);await pause(100);return e.executeJavaScript('getComputedStyle(document.querySelector(".kpdf-layer")).cursor',true)};
  for(const name of ['rect','ellipse','line','arrow','check','cross','star','strike','highlight','ink','marker','whiteout','date','signature']){
   if(name==='signature'){continue}
   const c=await cur(name);assert(/url\(/.test(c),name+': its icon as the pointer, not a plus: '+c.slice(0,60))}
  notes.push('icon pointers for shapes, marks, pen, marker, highlight, whiteout, date');
  // 4. the panel switch: in the top bar, pressed while open, hides and shows; F4 too; still there at 760 wide. The
  // options show only when there is something to set (PDF24 layout, Sami 2026-12-12): a placing tool is picked first.
  await tool(e,'rect');
  const sw=()=>e.executeJavaScript(`(()=>{const b=document.querySelector('.kpdf-toolbar [data-act="props-toggle"]');const r=b&&b.getBoundingClientRect();return b?{pressed:b.getAttribute('aria-pressed'),vis:r.width>0&&r.height>0&&r.right<=innerWidth+1&&r.left>=-1,tip:b.dataset.kTip||'',label:b.getAttribute('aria-label'),kib:b.classList.contains('k-ib'),hidden:document.querySelector('.kpdf-body').classList.contains('no-props')}:null})()`,true);
  let a=await sw();assert(a&&a.vis&&a.kib&&a.pressed==='true'&&!a.hidden&&a.tip===a.label&&/F4/.test(a.tip),'the switch shows, pressed: '+JSON.stringify(a));
  await click(e,'.kpdf-toolbar [data-act="props-toggle"]');a=await sw();assert(a.hidden&&a.pressed==='false','pressed: the panel hides: '+JSON.stringify(a));
  const hint=await e.executeJavaScript('document.querySelector(".kpdf-toast")?.textContent||""',true);assert(/F4/.test(hint),'a hint says where to bring it back: '+hint);
  e.focus();key(e,'F4');await until('F4 shows',async()=>!(await sw()).hidden,2000);
  key(e,'F4');await until('F4 hides',async()=>(await sw()).hidden,2000);
  try{win.setSize(760,900);await pause(700);a=await sw();assert(a.vis,'760 wide: the switch is still in the bar: '+JSON.stringify(a));
   await click(e,'.kpdf-toolbar [data-act="props-toggle"]');assert(!(await sw()).hidden,'and opens the panel')}finally{win.setSize(1440,900);await pause(400)}
  await shot(e,'owner-1211-props-switch');
  await closeDiscard(await js('browser.activeId'));
  return notes.join('; ')+'; switch + F4 + hint, kept at 760';
 });

 report();clearTimeout(deadline);
 app.exit(results.some(r=>!r.ok)?1:0);
}catch(error){console.error('FAIL pdf editor features:',error);report();app.exit(1)}})();
