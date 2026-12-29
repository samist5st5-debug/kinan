'use strict';
// «محرر كنان» PDF additions in a real KINAN (npm run check:pdf-pro-tools; owner 2026-12-12: «add every useful tool,
// check every tool yourself»): the watermark (on every page, replaced not stacked, one undo, removed), page numbers
// («1 / 3», «صفحة 1 من 3», skip the cover, start number) and the redacted copy (the words under a whiteout box are gone
// from the copy: pdftotext no longer finds them on that page, the other pages keep their text). Real pointer and keys
// in the editor; the saved files are read back with pdftotext and pdfinfo. KPDF_SHOTS=<folder> writes screenshots.
// Not a Windows test.
//      Downloads «تحرير» on a PDF row, «افتح في المحرّر» over Chromium's viewer (which stays the default).
// Not a Windows test: nothing here was run on Windows.
const {app,BrowserWindow,dialog,webContents}=require('electron');
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-pro-'));
const profile=path.join(temp,'profile'),downloads=path.join(temp,'downloads'),work=path.join(temp,'files');
for(const d of [profile,downloads,work])fs.mkdirSync(d,{recursive:true});
app.setPath('userData',profile);app.setPath('downloads',downloads);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
// ---- stubbed dialogs: what the person would pick, and a record of every prompt
const dialogs={open:[],save:[],prompts:[]};
let nextOpen=null,nextSave=null,promptAnswer=2;
dialog.showOpenDialog=async(_w,options)=>{dialogs.open.push(options);const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showSaveDialog=async(_w,options)=>{dialogs.save.push(options);const f=nextSave;nextSave=null;return f?{canceled:false,filePath:f}:{canceled:true}};
dialog.showMessageBoxSync=(_w,options)=>{dialogs.prompts.push(options);return promptAnswer};
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');

const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;
const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=20000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(error){last=error}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const deadline=setTimeout(()=>{console.error('FAIL pdf editor pro tools: deadline');app.exit(1)},420000);
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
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
async function openEditorTab(){
 const before=new Set(editors().map(w=>w.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the shell opens an empty editor tab');
 return until('editor view',()=>editors().find(w=>!before.has(w.id)&&!w.isLoading()));
}
async function loaded(wc,name){return until('document '+name,async()=>{const s=await state(wc);return s&&s.name===name&&s.pages.length&&!(await wc.executeJavaScript('!document.querySelector(".kpdf-sheet canvas")',true))?s:null},20000)}
async function openByDialog(wc,file){nextOpen=file;await click(wc,'[data-act="open-file"]');return loaded(wc,path.basename(file))}
const SHOTS=process.env.KPDF_SHOTS||'';
async function shot(wc,name){if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});await pause(300);const i=await wc.capturePage();fs.writeFileSync(path.join(SHOTS,name+'.png'),i.toPNG())}
async function fileTool(wc,act){await click(wc,'.kpdf-toolbar [data-act="file-tools"]');await click(wc,'.kpdf-menu [data-act="'+act+'"]')}
async function dialogOpen(wc,name){await until('dialog '+name,()=>wc.executeJavaScript(`!!document.querySelector('.kpdf-dialog[data-dialog="${name}"]')`,true),6000)}
const answer=(wc,id)=>wc.executeJavaScript(`document.querySelector('.kpdf-dialog [data-answer="${id}"].kpdf-btn').click(),1`,true);
async function seg(wc,name,value){await click(wc,`.kpdf-dialog [data-seg="${name}"] [data-value="${value}"]`)}
async function field(wc,name,value){
 await click(wc,`.kpdf-dialog [data-field="${name}"]`);key(wc,'a',['control']);await pause(40);key(wc,'Backspace');await pause(40);await type(wc,String(value));
}
async function copyTo(wc,file){
 await dialogOpen(wc,'file-tool');
 await wc.executeJavaScript(`(()=>{const i=document.querySelector('.kpdf-dialog [data-field="name"]');i.value=${JSON.stringify(path.basename(file))};i.dispatchEvent(new Event('input'));return 1})()`,true);
 nextOpen=path.dirname(file);await click(wc,'.kpdf-dialog [data-act="save-folder"]');
 await until('folder',async()=>(await wc.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true))===path.dirname(file),4000);
 await answer(wc,'save');
}
const pagesText=file=>execFileSync('pdftotext',[file,'-'],{encoding:'utf8'}).split('\f').map(squash);
const rows=[];
async function step(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''});console.log('  ok   '+name+(note?'  — '+note:''))}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error)});console.log('  FAIL '+name+'  — '+String(error&&error.stack||error).slice(0,400))}}
(async()=>{let code=0;try{
 await app.whenReady();
 for(let n=0;n<300&&!win;n++){win=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(!win)await pause(50)}
 win.setBounds({x:0,y:0,width:1400,height:900});
 await until('shell',()=>js('typeof kinan==="object"'),20000);await pause(500);
 const fx=await makeFixtures(work);
 const ed=await openEditorTab();await openByDialog(ed,fx.plain);await pause(400);
 const count=async kind=>(await ed.executeJavaScript(`window.__kpdfState().pages.map(p=>(p.list||[]).filter(i=>i.kind===${JSON.stringify(kind)}).length)`,true));
 await step('watermark: on every page, in the person\'s text',async()=>{
  await fileTool(ed,'pdf-watermark');await dialogOpen(ed,'watermark');
  await field(ed,'watermark-text','مسودة KINAN');await seg(ed,'layout','diagonal');await shot(ed,'pdf-watermark-dialog');await answer(ed,'apply');await pause(300);
  const c=await count('watermark');assert.deepEqual(c,[1,1,1],'watermark items per page: '+c);await shot(ed,'pdf-watermark-on-page');return 'pages '+c.join(',');
 });
 await step('watermark again replaces it (no second copy); one undo brings the first back, another removes it',async()=>{
  await fileTool(ed,'pdf-watermark');await dialogOpen(ed,'watermark');await seg(ed,'layout','flat');await answer(ed,'apply');await pause(200);
  assert.deepEqual(await count('watermark'),[1,1,1],'stacked');
  ed.focus();key(ed,'z',['control']);await pause(250);assert.deepEqual(await count('watermark'),[1,1,1],'undo');
  key(ed,'z',['control']);await pause(250);assert.deepEqual(await count('watermark'),[0,0,0],'second undo');
  key(ed,'y',['control']);await pause(250);assert.deepEqual(await count('watermark'),[1,1,1],'redo');
  return 'replace, undo, redo';
 });
 await step('watermark: «remove» takes it off every page',async()=>{
  await fileTool(ed,'pdf-watermark');await dialogOpen(ed,'watermark');await answer(ed,'remove');await pause(200);
  assert.deepEqual(await count('watermark'),[0,0,0]);ed.focus();key(ed,'z',['control']);await pause(250);assert.deepEqual(await count('watermark'),[1,1,1],'undo the removal');
  return 'removed, undo puts it back';
 });
 await step('page numbers: «صفحة 1 من 3» bottom centre, then «1 / 3»; the cover skipped',async()=>{
  await fileTool(ed,'pdf-page-numbers');await dialogOpen(ed,'page-numbers');await seg(ed,'where','bottom');await seg(ed,'form','page');await seg(ed,'digits','latn');
  await shot(ed,'pdf-page-numbers-dialog');await answer(ed,'apply');await pause(300);
  assert.deepEqual(await count('page-number'),[1,1,1]);
  await pagePoint(ed,1,300,760);await shot(ed,'pdf-page-numbers-on-page');
  await fileTool(ed,'pdf-page-numbers');await dialogOpen(ed,'page-numbers');await seg(ed,'form','of');
  await ed.executeJavaScript('(()=>{const c=document.querySelector(\'.kpdf-dialog [data-field="page-number-skip-first"]\');if(!c.checked)c.click();return 1})()',true);
  await answer(ed,'apply');await pause(300);
  assert.deepEqual(await count('page-number'),[0,1,1],'cover skipped');
  const texts=await ed.executeJavaScript('window.__kpdfState().pages.map(p=>(p.list||[]).filter(i=>i.kind==="page-number").map(i=>i.text).join())',true);
  assert.deepEqual(texts,['','1 / 2','2 / 2'],'labels '+JSON.stringify(texts));
  return JSON.stringify(texts);
 });
 const out=path.join(work,'out-final.pdf');
 await step('saved copy: the watermark and the numbers are real text on the pages',async()=>{
  // A level watermark reads back as one line of text (pdftotext splits a slanted line into letters).
  await fileTool(ed,'pdf-watermark');await dialogOpen(ed,'watermark');await seg(ed,'layout','flat');await answer(ed,'apply');await pause(300);
  await shot(ed,'pdf-watermark-flat');
  await click(ed,'#kpdfSave');await fillSaveDialog(ed,{file:out,kind:'final'});
  await until('saved file',()=>fs.existsSync(out)&&fs.statSync(out).size>0,10000);await pause(300);
  const pages=pagesText(out);
  for(let i=0;i<3;i++)assert.ok(pages[i].includes('KINAN')&&pages[i].includes(squash('مسودة')),'no watermark text on page '+(i+1)+': '+pages[i].slice(0,200));
  assert.ok(pages[1].includes('1/2')&&pages[2].includes('2/2'),'numbers missing: '+pages.slice(1,3).map(p=>p.slice(-40)).join(' | '));
  assert.ok(!/\d\/2/.test(pages[0]),'the cover has a number');
  return 'pdftotext finds KINAN ×3, 1/2 and 2/2';
 });
 await step('redacted copy: nothing to redact is said plainly',async()=>{
  await ed.executeJavaScript('window.__kpdfState().pages.length',true);
  await ed.executeJavaScript('document.querySelectorAll(".kpdf-dialog").length',true);
  await fileTool(ed,'pdf-redact-copy');await pause(400);
  const dlg=await ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="file-tool"]\')',true);
  assert.equal(dlg,false,'a save dialog opened with nothing to redact');return 'no dialog, a notice';
 });
 const red=path.join(work,'out-redacted.pdf');
 await step('redacted copy: the covered words are gone from that page only',async()=>{
  const original=pagesText(fx.plain);const word=squash('نموذج مطبوع');
  assert.ok(original[0].includes(word),'fixture: the paragraph is on page 1');
  await pickTool(ed,'whiteout');
  const a=await pagePoint(ed,0,50,112),b=await pagePoint(ed,0,545,146);await drag(ed,a,b,10);await pause(200);
  await shot(ed,'pdf-whiteout');
  await fileTool(ed,'pdf-redact-copy');await copyTo(ed,red);
  await until('redacted file',()=>fs.existsSync(red)&&fs.statSync(red).size>0,20000);await pause(300);
  const pages=pagesText(red);
  assert.ok(!pages[0].includes(word),'the covered words are still in page 1 of the copy');
  assert.ok(pages[1].includes(word)&&pages[2].includes(word),'other pages lost their text');
  const info=execFileSync('pdfinfo',[red],{encoding:'utf8'});assert.ok(/Pages:\s+3/.test(info),'page count');
  // The open file is untouched by the copy: its whiteout is still an item to edit.
  const s=await state(ed);assert.ok(s.pages[0].items>=1,'the open file lost its whiteout');
  return 'page 1 has no covered words; pages 2 and 3 keep their text';
 });

 // ── «The tool keeps its shape» and smooth drawing/zoom (owner 2026-12-12) ──
 // While dragging, the page shows the item as it will be placed (drawn by the same code), not a dashed box.
 const liveDuring=async(tool,from,to,page=2)=>{
  await pickTool(ed,tool);const a=await pagePoint(ed,page,...from),b=await pagePoint(ed,page,...to);
  mouse(ed,'mouseMove',a.x,a.y);mouse(ed,'mouseDown',a.x,a.y);await pause(40);
  for(let k=1;k<=10;k++){mouse(ed,'mouseMove',a.x+(b.x-a.x)*k/10,a.y+(b.y-a.y)*k/10,{modifiers:['leftbuttondown']});await pause(16)}
  await pause(120);if(tool==='ellipse')await shot(ed,'pdf-ellipse-while-dragging');
  const during=await ed.executeJavaScript(`(()=>{const d=document.querySelector('.kpdf-draft');if(!d)return null;const it=d.querySelector('.kpdf-item');return {type:it?it.dataset.type:'',svg:it&&it.querySelector('svg')?it.querySelector('svg').outerHTML.replace(/\\s+/g,' '):'',box:it?(()=>{const r=it.getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(Math.round)})():null}})()`,true);
  mouse(ed,'mouseUp',b.x,b.y);await pause(250);
  const after=await ed.executeJavaScript(`(()=>{const el=document.querySelector('.kpdf-item.is-selected');if(!el)return null;const r=el.getBoundingClientRect();return {type:el.dataset.type,svg:el.querySelector('svg')?el.querySelector('svg').outerHTML.replace(/\\s+/g,' '):'',box:[r.left,r.top,r.width,r.height].map(Math.round)}})()`,true);
  return{during,after};
 };
 for(const [tool,from,to] of [['ellipse',[80,600],[260,700]],['arrow',[80,180],[300,240]],['rect',[320,600],[520,700]],['line',[320,180],[520,260]]])
  await step('same shape: '+tool+' while dragging is the '+tool+' that is placed',async()=>{
   const {during,after}=await liveDuring(tool,from,to);
   assert.ok(during,'nothing shown while dragging');assert.equal(during.type,tool,'while dragging it shows «'+during.type+'», not the '+tool);
   assert.ok(after,'nothing placed');assert.equal(after.type,tool);
   assert.equal(during.svg,after.svg,'the drawing differs after letting go:\n'+during.svg.slice(0,600)+'\n'+after.svg.slice(0,600));
   for(let k=0;k<4;k++)assert.ok(Math.abs(during.box[k]-after.box[k])<=1,'moved/resized on letting go: '+during.box+' → '+after.box);
   return 'same drawing, same place';
  });
 await step('smooth pen: a long ink stroke keeps every point and grows without being rebuilt',async()=>{
  await pickTool(ed,'ink');const a=await pagePoint(ed,2,60,300);
  mouse(ed,'mouseMove',a.x,a.y);mouse(ed,'mouseDown',a.x,a.y);await pause(30);
  const N=160;for(let k=1;k<=N;k++){mouse(ed,'mouseMove',a.x+k*2.5,a.y+Math.sin(k/8)*40,{modifiers:['leftbuttondown']});if(k%4===0)await pause(8)}
  await pause(150);
  const live=await ed.executeJavaScript(`(()=>{const p=document.querySelector('.kpdf-draft path');return p?(p.getAttribute('d').match(/[ML]/g)||[]).length:0})()`,true);
  mouse(ed,'mouseUp',a.x+N*2.5,a.y);await pause(250);
  assert.ok(live>=N*.9,'only '+live+' of '+N+' points drawn while moving');
  return live+' points drawn live';
 });
 await step('smooth zoom: Ctrl+wheel keeps the point under the pointer; a pinch of small steps moves one level, not twenty',async()=>{
  const p=await pagePoint(ed,1,200,300);
  const under=()=>ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="1"]').getBoundingClientRect();return {x:(${p.x}-s.left)/s.width,y:(${p.y}-s.top)/s.height}})()`,true);
  const z0=(await state(ed)).zoom,u0=await under();
  ed.sendInputEvent({type:'mouseWheel',x:p.x,y:p.y,deltaX:0,deltaY:100,wheelTicksY:1,canScroll:true,modifiers:['control']});await pause(400);
  const z1=(await state(ed)).zoom,u1=await under();
  assert.ok(z1>z0,'one notch did not zoom in ('+z0+' → '+z1+')');
  assert.ok(Math.abs(u1.x-u0.x)<.01&&Math.abs(u1.y-u0.y)<.01,'the point under the pointer moved: '+JSON.stringify(u0)+' → '+JSON.stringify(u1));
  await ed.executeJavaScript('window.__wd=[];addEventListener("wheel",e=>window.__wd.push(e.deltaY),{capture:true});1',true);
  for(let k=0;k<20;k++){ed.sendInputEvent({type:'mouseWheel',x:p.x,y:p.y,deltaX:0,deltaY:4,canScroll:true,modifiers:['control']});await pause(5)}
  await pause(400);const z2=(await state(ed)).zoom;
  assert.ok(z2>z1,'a pinch did not zoom ('+z1+' → '+z2+')');
  assert.ok(z2/z1<1.6,'twenty small pinch steps jumped '+z1+' → '+z2+' deltas '+JSON.stringify(await ed.executeJavaScript('window.__wd',true)));
  return Math.round(z0*100)+'% → '+Math.round(z1*100)+'% (point held) → '+Math.round(z2*100)+'% after a pinch';
 });
}catch(error){console.error('stopped:',error&&error.stack||error);code=1}
 clearTimeout(deadline);
 const failed=rows.filter(r=>!r.ok).length;
 console.log(`\n${rows.length-failed} passed, ${failed} failed`);
 app.exit(failed||code||rows.length<13?1:0);
})();
