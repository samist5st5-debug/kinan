'use strict';
// Zooming while typing in the PDF editor (owner 2026-12-11): Ctrl+= / Ctrl+- / Ctrl+0 and Ctrl + wheel change the zoom
// while a text box stays open and focused, its caret or selection where it was, the box placed and sized with the page
// at the new zoom, and typing goes on in the same box. The same for a form's text field (it is drawn again on a zoom
// too): its typed value, focus and caret stay. Real Electron (electron/main.js, throwaway profile, stubbed open dialog,
// the form fixture of pdf-editor-fixtures.js), real key, wheel and text input. Arabic interface.
// Run: npm run check:pdf-zoom-typing   (screenshot: KINAN_QA_CAPTURE_DIR=<dir>, pdf-zoom-typing.png). Not a Windows test.
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-zoom-typing-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const mouse=(wc,type,x,y,extra={})=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
async function rectOf(wc,sel){return until('element '+sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function clickAt(wc,x,y){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y);await pause(30);mouse(wc,'mouseUp',x,y);await pause(150)}
async function click(wc,sel){const r=await rectOf(wc,sel);await clickAt(wc,r.x+r.w/2,r.y+r.h/2)}
function key(wc,keyCode,modifiers=[]){wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})}
async function type(wc,text){wc.focus();await wc.insertText(text);await pause(100)}
const deadline=setTimeout(()=>{console.error('FAIL pdf zoom typing: deadline');app.exit(1)},180000);
// What the open text box looks like now: open, focused, its caret/selection (character offsets), its place on the page.
const BOX=`(()=>{const st=window.__kpdfState(),el=document.querySelector('.kpdf-item[contenteditable]');if(!el)return {open:false,editing:st.editing,zoom:st.zoom};
 const sheet=el.closest('.kpdf-sheet'),sr=sheet.getBoundingClientRect(),r=el.getBoundingClientRect(),m=document.querySelector('#kpdfMain').getBoundingClientRect();
 const sel=getSelection(),off=(n,o)=>{const x=document.createRange();x.selectNodeContents(el);x.setEnd(n,o);return x.toString().length};
 const inBox=sel.rangeCount&&el.contains(sel.anchorNode)&&el.contains(sel.focusNode);
 const item=st.pages[Number(sheet.dataset.index)].list.find(i=>i.type==='text'&&i.text===el.innerText.replace(/\\n$/,''));
 const s=st.zoom*96/72;
 return {open:true,editing:st.editing,zoom:st.zoom,focused:document.activeElement===el,text:el.innerText.replace(/\\n$/,''),
  anchor:inBox?off(sel.anchorNode,sel.anchorOffset):-1,focus:inBox?off(sel.focusNode,sel.focusOffset):-1,
  dx:(r.left-sr.left)/s,dy:(r.top-sr.top)/s,font:parseFloat(getComputedStyle(el).fontSize)/s,item:item?{x:item.x,y:item.y,size:item.size}:null,
  visible:r.bottom>m.top&&r.top<m.bottom&&r.right>m.left&&r.left<m.right,count:document.querySelectorAll('.kpdf-item[contenteditable]').length}})()`;
const FIELD=`(()=>{const el=document.activeElement;return {name:el?.dataset?.field||'',value:el?.value??null,start:el?.selectionStart??-1,end:el?.selectionEnd??-1,zoom:window.__kpdfState().zoom,saved:window.__kpdfState().values.full_name||''}})()`;
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,900);await pause(300);
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 nextOpen=fx.form;await click(ed,'[data-act="open-file"]');
 await until('form.pdf',async()=>{const s=await state(ed);return s&&s.pages.length&&s.fields.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
 const steps=[];const note=(what,b)=>steps.push(what+' '+Math.round(b.zoom*100)+'%');

 // 1. A text box on the first page, in an empty strip under the form's fields --------------------------------------
 await click(ed,'.kpdf-rail [data-tool="text"]');
 const p=await ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="0"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
  let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();main.scrollTop+=r.top+560*z-(m.top+main.clientHeight/2);r=s.getBoundingClientRect();return {x:r.left+120*z,y:r.top+560*z}})()`,true);
 await clickAt(ed,p.x,p.y);
 await until('text box open',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),5000);
 await type(ed,'abcd');
 key(ed,'Left');key(ed,'Left');await pause(80);
 const first=await ed.executeJavaScript(BOX,true);
 assert.ok(first.open&&first.focused&&first.text==='abcd'&&first.focus===2,'the box is open with the caret after «ab»: '+JSON.stringify(first));
 const place={x:first.dx,y:first.dy,font:first.font};
 // Every zoom: still the same one box, open and focused, caret/selection kept, placed and sized with the page.
 const check=async(what,want)=>{
  const b=await until(what+' applied',async()=>{const v=await ed.executeJavaScript(BOX,true);return v.zoom!==want.from?v:null},3000).catch(async()=>ed.executeJavaScript(BOX,true));
  assert.notEqual(b.zoom,want.from,what+': the zoom changed');
  assert.ok(b.open&&b.editing,what+': the text box is still open (zoom '+b.zoom+'): '+JSON.stringify(b));
  assert.equal(b.count,1,what+': one text box');
  assert.ok(b.focused,what+': the text box keeps the focus');
  assert.equal(b.text,want.text,what+': the text is kept');
  assert.deepEqual([b.anchor,b.focus],want.sel,what+': caret/selection kept');
  assert.ok(Math.abs(b.dx-place.x)<1&&Math.abs(b.dy-place.y)<1,what+': the box stays at the same spot on the page ('+b.dx.toFixed(1)+','+b.dy.toFixed(1)+' pt, was '+place.x.toFixed(1)+','+place.y.toFixed(1)+')');
  assert.ok(Math.abs(b.font-place.font)<.3,what+': the letters scale with the page ('+b.font.toFixed(2)+' pt, was '+place.font.toFixed(2)+')');
  assert.ok(b.visible,what+': the box is in view');
  note(what,b);return b;
 };
 key(ed,'=',['control']);
 let b=await check('Ctrl+=',{from:first.zoom,text:'abcd',sel:[2,2]});
 await type(ed,'X');
 // the caret moves on after the typed letter, a selection (one letter to the right) is kept through Ctrl+-
 key(ed,'Right',['shift']);await pause(80);
 const z1=(await state(ed)).zoom;key(ed,'-',['control']);
 b=await check('Ctrl+-',{from:z1,text:'abXcd',sel:[3,4]});
 const z2=b.zoom;key(ed,'-',['control']);
 b=await check('Ctrl+- again',{from:z2,text:'abXcd',sel:[3,4]});
 await type(ed,'Y');// replaces the selected «c»
 const z3=b.zoom;key(ed,'=',['control']);key(ed,'=',['control']);
 b=await check('Ctrl+= twice',{from:z3,text:'abXYd',sel:[4,4]});
 const z4=b.zoom;key(ed,'0',['control']);
 if(z4!==1)b=await check('Ctrl+0',{from:z4,text:'abXYd',sel:[4,4]});
 // Ctrl + wheel over the page, the pointer over the open box's page
 const z5=(await state(ed)).zoom,wr=await rectOf(ed,'.kpdf-item[contenteditable]');
 ed.sendInputEvent({type:'mouseWheel',x:Math.round(wr.x+wr.w+40),y:Math.round(wr.y+wr.h/2),deltaX:0,deltaY:120,wheelTicks:1,canScroll:true,modifiers:['control']});
 b=await check('Ctrl+wheel',{from:z5,text:'abXYd',sel:[4,4]});
 await type(ed,'Z');
 const last=await ed.executeJavaScript(BOX,true);
 assert.equal(last.text,'abXYZd','typing goes on in the same box');
 if(out){await pause(250);const img=await ed.capturePage();fs.writeFileSync(path.join(out,'pdf-zoom-typing.png'),img.toPNG())}
 key(ed,'Escape');await pause(200);
 const st=await state(ed),item=st.pages[0].list.find(i=>i.type==='text');
 assert.equal(item&&item.text,'abXYZd','the page keeps the typed text after the box closes: '+JSON.stringify(item));
 assert.ok(Math.abs(item.x-place.x)<1.5&&Math.abs(item.y-place.y)<1.5,'the text stays where it was written');
 console.log('  ok   text box: '+steps.join(', ')+' → «'+item.text+'» at '+Math.round(item.x)+','+Math.round(item.y)+' pt');

 // 2. A form's text field: typed (not yet committed), zoomed, the value, focus and caret stay -----------------------------
 steps.length=0;
 await click(ed,'.kpdf-rail [data-tool="select"]').catch(()=>{});
 await click(ed,'.kpdf-field[data-field="full_name"]');
 await type(ed,'Sami');key(ed,'Left');await pause(80);
 let f=await ed.executeJavaScript(FIELD,true);
 assert.ok(f.name==='full_name'&&f.value==='Sami'&&f.start===3,'the field has the caret before «i»: '+JSON.stringify(f));
 for(const [what,k] of [['Ctrl+=','='],['Ctrl+-','-']]){
  const z=f.zoom;key(ed,k,['control']);
  f=await until(what+' on the field',async()=>{const v=await ed.executeJavaScript(FIELD,true);return v.zoom!==z?v:null},3000);
  assert.ok(f.name==='full_name','field '+what+': the field keeps the focus: '+JSON.stringify(f));
  assert.equal(f.value,'Sami','field '+what+': the typed value is kept');
  assert.deepEqual([f.start,f.end],[3,3],'field '+what+': the caret is kept');
  steps.push(what+' '+Math.round(f.zoom*100)+'%');
 }
 await type(ed,'r');key(ed,'Tab');await pause(150);
 f=await ed.executeJavaScript(FIELD,true);
 assert.equal(f.saved,'Samri','the field value is the typed text with the letter added at the caret');
 console.log('  ok   form field: '+steps.join(', ')+' → «'+f.saved+'»');
 console.log('PASS pdf zoom typing: the text box and the form field stay open and focused through Ctrl+=, Ctrl+-, Ctrl+0 and Ctrl+wheel');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL pdf zoom typing:',e.message||e);clearTimeout(deadline);app.exit(1)}})();
