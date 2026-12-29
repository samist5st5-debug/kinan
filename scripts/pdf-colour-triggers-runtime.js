'use strict';
// Every control that opens a colour picker in the PDF editor shows the colour picker icon and says what it colours
// (owner 2026-12-13 15:04, his screenshot: the fill's picker «التعبئة» opened from the «customize» sliders icon). The
// fill (in the shape's «⋯»), the stroke, the text colour and a placing tool's colour: the icon is ui/kinan-icons.js'
// «color-picker», the control is a .k-ib with its tip and name, and a press opens the picker titled for what it sets;
// no control that shows the sliders opens a colour picker. The rail's colour dot (PDF24's dot) is the colour itself.
// Real Electron, real mouse, Arabic then English. Run: npm run check:pdf-colour-triggers (Linux: xvfb-run -a …).
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-colourbtn-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const deadline=setTimeout(()=>{console.error('FAIL pdf colour triggers: deadline');app.exit(1)},300000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
let ed;
const state=()=>ed.executeJavaScript('window.__kpdfState()',true);
const items=(p=0)=>ed.executeJavaScript('window.__kpdfItems()['+p+']',true);
const mouse=(type,x,y,extra={})=>ed.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
const kb=(keyCode,mods=[])=>{for(const t of ['keyDown','keyUp'])ed.sendInputEvent({type:t,keyCode,modifiers:mods})};
async function rectOf(sel,scroll=true){return until('element '+sel,()=>ed.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;${scroll?"el.scrollIntoView({block:'nearest',inline:'nearest'});":''}const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function clickAt(x,y){mouse('mouseMove',x,y);mouse('mouseDown',x,y);await pause(30);mouse('mouseUp',x,y);await pause(150)}
async function click(sel){const r=await rectOf(sel);await clickAt(r.x+r.w/2,r.y+r.h/2)}
async function tool(name){
 const where=await ed.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click('.kpdf-rail [data-tool="'+name+'"]');else{await click('[data-group-more="'+where+'"]');await click('.kpdf-menu [data-tool="'+name+'"]')}
 await until('tool '+name,async()=>(await state()).tool===name,3000);
}
// page points of page p → window pixels; scroll=true brings the point to the middle of the view first
async function pt(x,y,p=0,scroll=true){return ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${p}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
 let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;if(${scroll}&&(py<m.top+80||py>m.bottom-80))main.scrollTop+=py-(m.top+main.clientHeight/2);
 r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true)}
const sel=(k,p=0)=>'.kpdf-item[data-page="'+p+'"][data-item="'+k+'"]';
async function openEditor(fx){for(const e of editors())try{e.close()}catch{}await pause(400);
 await js('kinan.pdfEditorOpen({})');ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 await until('editor ready',()=>ed.executeJavaScript('typeof window.__kpdfState==="function"&&!!document.querySelector(\'[data-act="open-file"]\')',true),20000);
 nextOpen=fx.plain;await click('[data-act="open-file"]');
 await until('plain.pdf',async()=>{const s=await state();return s&&s.pages.length===3&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},45000);await pause(400)}
const q=c=>ed.executeJavaScript(c,true);
async function selectLast(){const n=(await items()).length-1;await tool('select');const r=await rectOf(sel(n));await clickAt(r.x+r.w/2,r.y+r.h/2);await until('selected',async()=>(await state()).sel?.index===n,3000);await pause(150);return n}
async function clear(){for(let i=0;i<40;i++){const all=await ed.executeJavaScript('window.__kpdfItems().flat().length',true);if(!all)return;kb('Escape');ed.focus();kb('Z',['control']);await pause(60)}}
async function draw(name,x,y,w,h){await tool(name);const a=await pt(x,y);mouse('mouseMove',a.x,a.y);mouse('mouseDown',a.x,a.y);await pause(40);
 for(let i=1;i<=8;i++){mouse('mouseMove',a.x+w*a.z*i/8,a.y+h*a.z*i/8,{modifiers:['leftbuttondown']});await pause(30)}mouse('mouseUp',a.x+w*a.z,a.y+h*a.z);await pause(250);kb('Escape');await pause(150)}
const NAMES=['color-picker','customize','fill','eyedropper','close','more'];
// the icon a control shows, by its drawing (the first path of ui/kinan-icons.js' svg)
const trigger=s=>q(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(!b)return null;const d=b.querySelector('svg path')?.getAttribute('d')||'';
 const name=${JSON.stringify(NAMES)}.find(n=>{const t=document.createElement('template');t.innerHTML=window.KinanIcons.svg(n,{size:18});return d&&t.content.querySelector('path')?.getAttribute('d')===d})||(d?'other':'none');
 return {icon:name,kib:b.classList.contains('k-ib'),tip:b.dataset.kTip||'',label:b.getAttribute('aria-label')||''}})()`);
const picker=()=>q(`(()=>{const c=document.querySelector('.kpdf-color');return c?(c.querySelector('.kpdf-ctitle')?.textContent||c.getAttribute('aria-label')||'?'):null})()`);
async function closePicker(){kb('Escape');await pause(200);if(await picker()){await clickAt(5,300);await pause(200)}}
async function check(s,{want='color-picker',title}={}){const b=await until('control '+s,()=>trigger(s),4000);
 must(b.icon===want,'icon «'+b.icon+'» (want «'+want+'»)');must(b.kib&&b.tip&&b.label===b.tip,'not a named .k-ib with its tip: '+JSON.stringify(b));
 await click(s);const tt=await until('colour picker',picker,3000);if(title)must(tt===title,'picker title «'+tt+'» (want «'+title+'»)');await closePicker();return b.tip+' → «'+tt+'»'}
const T=(lang,ar,en)=>lang==='ar'?ar:en;
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,950);await pause(300);
 for(const lang of (process.env.KPDF_LANGS||'ar en').split(' ')){
  const L=lang+': ',fillTitle=T(lang,'التعبئة','Fill');
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await openEditor(fx);
  await row(L+'a selected rectangle: the fill\'s colour control in «⋯» shows the colour picker icon and opens «'+fillTitle+'»',async()=>{
   await draw('rect',140,180,160,90);await selectLast();await click('#kpdfProps [data-act="props-more"]');await pause(250);
   return check('[data-act="fill-pick"]',{title:fillTitle})});
  await row(L+'the rectangle\'s stroke colour control: colour picker icon, tip, opens the picker',async()=>{await closePicker();await selectLast();return check('#kpdfProps [data-act="colour"]')});
  await row(L+'no control that shows the sliders opens a colour picker (pill and «⋯» of a shape)',async()=>{
   await selectLast();if(!(await q('!!document.querySelector("#kpdfProps [data-act=fill-pick]")')))await click('#kpdfProps [data-act="props-more"]');await pause(200);
   const bad=await q(`(()=>{const out=[];for(const b of document.querySelectorAll('#kpdfProps button')){const d=b.querySelector('svg path')?.getAttribute('d');const t=document.createElement('template');t.innerHTML=window.KinanIcons.svg('customize',{size:18});
    if(d&&d===t.content.querySelector('path').getAttribute('d'))out.push(b.dataset.act||b.getAttribute('aria-label'))}return out})()`);
   must(!bad.some(a=>/fill|colou?r|pick/i.test(a)),'sliders on a colour control: '+bad.join(','));return bad.length?'sliders only on: '+bad.join(','):'no sliders'});
  await row(L+'a selected text box: the text colour control shows the colour picker icon, tip, opens the picker',async()=>{
   await closePicker();await tool('text');const p=await pt(150,520);await clickAt(p.x,p.y);await until('typing',async()=>(await state()).editing,3000);ed.insertText('KINAN');kb('Escape');await pause(250);
   await selectLast();return check('#kpdfProps [data-act="colour"]')});
  await row(L+'a placing tool (rectangle, nothing selected): its colour control shows the colour picker icon, tip, opens the picker',async()=>{
   await closePicker();kb('Escape');await tool('rect');await pause(200);return check('#kpdfProps [data-act="tool-colour"]')});
  await row(L+'the rail\'s colour dot is named and opens the picker',async()=>{
   await closePicker();const b=await q(`(()=>{const b=document.querySelector('.kpdf-rail [data-act="rail-colour"]');return b&&{tip:b.dataset.kTip,label:b.getAttribute('aria-label')}})()`);
   must(b&&b.tip&&b.label===b.tip,'rail dot '+JSON.stringify(b));await click('.kpdf-rail [data-act="rail-colour"]');const tt=await until('colour picker',picker,3000);await closePicker();return b.tip+' → «'+tt+'»'});
  await clear();
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf colour triggers: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
