'use strict';
// PDF editor rail additions (owner 2026-12-13, PDF24 references image-c68b84aa9455 and image-7d3cf2296a5a): the
// rail's fourth group is picture, stamp, signature and QR code (each with its tip and name in the interface's
// language); the stamp tool's dialog places a ready stamp or one's own words in a chosen colour; the QR code tool
// draws the typed text (Arabic included) as a code that decodes back to it (jsQR, vendor/qr); the rail's grip pressed
// without a move opens a 3x3 grid that docks the rail at each of the 8 edge and corner places (in a row at the top and
// the bottom), kept after the editor is opened again, and a drag of the grip undocks it.
// Real Electron, real mouse, Arabic then English. Run: npm run check:pdf-rail-tools (Linux without a screen: xvfb-run -a …).
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-railtools-'));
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
const deadline=setTimeout(()=>{console.error('FAIL pdf rail tools: deadline');app.exit(1)},300000);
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
// page points of page p → window pixels; scroll=true brings the point to the middle of the view first
async function pt(x,y,p=0,scroll=true){return ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${p}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
 let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;if(${scroll}&&(py<m.top+80||py>m.bottom-80))main.scrollTop+=py-(m.top+main.clientHeight/2);
 r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true)}
async function drag(a,b,mods=[],steps=10,mid){mouse('mouseMove',a.x,a.y,{modifiers:mods});mouse('mouseDown',a.x,a.y,{modifiers:mods});await pause(40);
 for(let i=1;i<=steps;i++){mouse('mouseMove',a.x+(b.x-a.x)*i/steps,a.y+(b.y-a.y)*i/steps,{modifiers:['leftbuttondown',...mods]});await pause(30)}
 if(mid)await mid();
 mouse('mouseUp',b.x,b.y,{modifiers:mods});await pause(220)}
const jsQR=require('../vendor/qr/jsQR.js');
const LATIN=/[A-Za-z]/;
async function openEditor(fx){for(const e of editors())try{e.close()}catch{}await pause(400);
 await js('kinan.pdfEditorOpen({})');ed=await until('editor',()=>editors().find(e=>!e.isLoading()));await pause(400);
 nextOpen=fx.plain;await ed.executeJavaScript('document.querySelector("[data-act=open-file]").click(),true',true);
 await until('plain.pdf',async()=>{const s=await state();return s&&s.pages.length===3&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);await pause(400)}
const railBox=()=>ed.executeJavaScript(`(()=>{const r=document.querySelector('.kpdf-rail').getBoundingClientRect(),b=document.querySelector('.kpdf-body').getBoundingClientRect();return {x:r.left-b.left,y:r.top-b.top,w:r.width,h:r.height,bw:b.width,bh:b.height,row:document.querySelector('.kpdf-rail').classList.contains('is-row')}})()`,true);
async function pressGrip(){const r=await rectOf('.kpdf-rail [data-act="rail-grip"]');await clickAt(r.x+r.w/2,r.y+r.h/2);await pause(150)}
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 if(win.isMinimized()||win.isMaximized())win.restore();win.show();win.focus();win.setSize(1300,950);await pause(300);
 for(const lang of (process.env.KPDF_LANGS||'ar en').split(' ')){
  const L=lang+': ',T=k=>ed.executeJavaScript('window.KINAN_I18N.t('+JSON.stringify(lang)+','+JSON.stringify(k)+')',true);
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await openEditor(fx);
  await ed.executeJavaScript('localStorage.removeItem("kpdf.railDock");localStorage.removeItem("kpdf.railPos");1',true);
  await row(L+'the rail\'s fourth group is picture, stamp, signature, QR code; date has its own button',async()=>{
   const g=await ed.executeJavaScript(`[...document.querySelectorAll('.kpdf-rail [data-rail-group="4"] [data-tool]')].map(b=>b.dataset.tool).join(',')`,true);
   must(g==='image,stamp,signature,qr','group 4: '+g);const date=await ed.executeJavaScript(`!!document.querySelector('.kpdf-rail [data-tool="date"]')`,true);must(date,'date is not directly visible');return g});
  await row(L+'one Shapes button holds every shape, leaving frequent tools directly visible',async()=>{
   const wanted=['rect','ellipse','line','arrow','arrow2','carrow','polygon','polyline','triangle','diamond','hexagon','starshape','callout'];
   const basics=['hand','marker','highlight','eraser','underline','strike','date'];
   const toolbar=await ed.executeJavaScript('[...document.querySelectorAll(".kpdf-rail [data-tool]")].map(b=>b.dataset.tool)',true);
   must(basics.every(x=>toolbar.includes(x))&&!wanted.some(x=>toolbar.includes(x)),'direct tools '+toolbar.join(','));
   await click('[data-group-more="shapes"]');
   const menu=await ed.executeJavaScript('(()=>{const m=document.querySelector(\'.kpdf-menu[data-menu="shapes"]\'),r=m.getBoundingClientRect();return {names:[...m.querySelectorAll("[data-tool]")].map(b=>b.dataset.tool),label:m.getAttribute("aria-label"),fits:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}})()',true);
   must(menu.names.join(',')===wanted.join(',')&&menu.label===await T('pdfGroupShapes')&&menu.fits,'Shapes menu '+JSON.stringify(menu));
   await click('.kpdf-menu[data-menu="shapes"] [data-tool="triangle"]');
   must((await state()).tool==='triangle','triangle was not armed');
   must(await ed.executeJavaScript('!!document.querySelector(\'.kpdf-rail [data-group-more="shapes"][aria-pressed="true"]\')',true),'active shape group');
   await click('[data-group-more="more"]');
   const more=await ed.executeJavaScript('[...document.querySelectorAll(\'.kpdf-menu[data-menu="more"] [data-tool]\')].map(b=>b.dataset.tool)',true);
   must(more.includes('check')&&more.includes('whiteout')&&!wanted.concat(basics).some(x=>more.includes(x)),'unwanted overlap with More');
   await ed.executeJavaScript('document.querySelector(".kpdf-rail [data-tool=select]").click(),1',true);
   return wanted.length+' shapes; '+basics.length+' direct tools';
  });
  await row(L+'stamp, signature and QR code each have a tip and a name in the interface\'s language',async()=>{
   const v=await ed.executeJavaScript(`['stamp','signature','qr'].map(n=>{const b=document.querySelector('.kpdf-rail [data-tool="'+n+'"]');return b?{n,k:b.classList.contains('k-ib'),tip:b.dataset.kTip||'',aria:b.getAttribute('aria-label')||''}:{n}})`,true);
   for(const x of v){must(x.k&&x.tip&&x.aria,'missing on '+JSON.stringify(x));if(lang==='ar')must(!LATIN.test(x.aria.replace(/\(.*?\)/g,'').replace(/[A-Z]$/,'')),'Latin in the Arabic name '+x.aria)}
   return v.map(x=>x.aria).join(' | ')});
  await row(L+'stamp: the dialog\'s ready stamp «'+(lang==='ar'?'معتمد':'Approved')+'» is placed where the page is pressed, in green, then the tool is Select',async()=>{
   await click('.kpdf-rail [data-tool="stamp"]');await until('stamp dialog',()=>ed.executeJavaScript(`!!document.querySelector('.kpdf-dialog[data-dialog="stamp"]')`,true),4000);
   const n=await ed.executeJavaScript(`document.querySelectorAll('.kpdf-dialog[data-dialog="stamp"] [data-stamp]').length`,true);must(n>=8,'ready stamps '+n);
   const title=await ed.executeJavaScript(`document.querySelector('.kpdf-dialog[data-dialog="stamp"] h2').textContent`,true);must(title===await T('pdfStampTitle'),'title '+title);
   await click('.kpdf-dialog [data-stamp="pdfStampApproved"]');const p=await pt(200,300);await clickAt(p.x,p.y);await pause(250);
   const it=(await items()).at(-1);must(it&&it.type==='stamp','no stamp: '+JSON.stringify(it));must(it.text===await T('pdfStampApproved'),'text '+it.text);must(it.color[1]>it.color[0]&&it.color[1]>it.color[2],'not green '+it.color);
   const mid={x:it.x+40,y:it.y};must(Math.abs(mid.y-300)<30,'not where pressed: '+it.x+','+it.y);must((await state()).tool==='select','tool '+(await state()).tool);return it.text});
  await row(L+'stamp: own words in a chosen colour (red)',async()=>{
   await click('.kpdf-rail [data-tool="stamp"]');await until('stamp dialog',()=>ed.executeJavaScript(`!!document.querySelector('.kpdf-dialog[data-dialog="stamp"]')`,true),4000);
   await click('.kpdf-dialog [data-field="stamp-text"]');ed.insertText(lang==='ar'?'نسخة العميل':'Client copy');await pause(100);
   const sw=await ed.executeJavaScript(`[...document.querySelectorAll('.kpdf-dialog [data-swatch]')].map(b=>b.dataset.swatch).join(',')`,true);must(/red/.test(sw),'swatches '+sw);
   const noInput=await ed.executeJavaScript(`!document.querySelector('.kpdf-dialog input[type="color"]')`,true);must(noInput,'a colour input is used');
   await click('.kpdf-dialog [data-swatch="red"]');await click('.kpdf-dialog [data-answer="use"]');const p=await pt(200,420);await clickAt(p.x,p.y);await pause(250);
   const it=(await items()).at(-1);must(it.type==='stamp'&&it.text===(lang==='ar'?'نسخة العميل':'Client copy'),'stamp '+JSON.stringify(it));must(it.color[0]>.5&&it.color[1]<.4,'not red '+it.color);return it.text});
  await row(L+'QR code: the typed text (with Arabic) becomes a square code on the page that decodes back to it',async()=>{
   const want='https://kinan.example/?q=كنان';
   await click('.kpdf-rail [data-tool="qr"]');await until('qr dialog',()=>ed.executeJavaScript(`!!document.querySelector('.kpdf-dialog[data-dialog="qr"]')`,true),4000);
   must(await ed.executeJavaScript(`document.querySelector('.kpdf-dialog [data-answer="insert"]').disabled`,true),'insert enabled with no text');
   await click('.kpdf-dialog [data-field="qr-text"]');ed.insertText(want);
   await until('preview',()=>ed.executeJavaScript(`!!document.querySelector('.kpdf-dialog [data-field="qr-preview"] img')&&!document.querySelector('.kpdf-dialog [data-answer="insert"]').disabled`,true),8000);
   await click('.kpdf-dialog [data-answer="insert"]');const p=await pt(300,600);await clickAt(p.x,p.y);await pause(400);
   const list=await items();const it=list.at(-1);must(it&&it.type==='image'&&it.kind==='qr','no QR item: '+JSON.stringify(it&&{type:it.type,kind:it.kind}));must(Math.abs(it.w-it.h)<.5,'not square');
   const px=await ed.executeJavaScript(`(async()=>{const img=document.querySelector('.kpdf-item[data-item="${list.length-1}"] img');await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const g=c.getContext('2d');g.drawImage(img,0,0);return {w:c.width,h:c.height,d:Array.from(g.getImageData(0,0,c.width,c.height).data)}})()`,true);
   const code=jsQR(Uint8ClampedArray.from(px.d),px.w,px.h);must(code&&code.data===want,'decoded '+JSON.stringify(code&&code.data));return 'decodes to '+code.data});
  await row(L+'the grip pressed without a move opens the 3x3 dock grid: 8 places, each named, the middle empty',async()=>{
   await pressGrip();const v=await ed.executeJavaScript(`(()=>{const m=document.querySelector('.kpdf-dock');if(!m)return null;return {n:m.querySelectorAll('[data-dock]').length,here:!!m.querySelector('.kpdf-dock-here'),cols:getComputedStyle(m).gridTemplateColumns.split(' ').length,named:[...m.querySelectorAll('[data-dock]')].every(b=>b.dataset.kTip&&b.getAttribute('aria-label')&&b.classList.contains('k-ib')),latin:[...m.querySelectorAll('[data-dock]')].some(b=>/[A-Za-z]/.test(b.getAttribute('aria-label')))}})()`,true);
   must(v,'no dock grid');must(v.n===8&&v.here&&v.cols===3,'grid '+JSON.stringify(v));
   const lay=await ed.executeJavaScript(`(()=>{const c=d=>{const r=document.querySelector('.kpdf-dock [data-dock="'+d+'"]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}};const tl=c('tl'),tr=c('tr'),bl=c('bl'),l=c('l'),r=c('r');return {ok:tl.x<tr.x&&l.x<r.x&&bl.x<tr.x&&tl.y<bl.y}})()`,true);must(lay.ok,'the places are not where they dock (top left at the screen\'s top left): '+JSON.stringify(lay));must(v.named,'unnamed place');if(lang==='ar')must(!v.latin,'Latin in a place name');kb('Escape');await pause(150);return '8 places + middle'});
  await row(L+'each of the 8 places docks the rail there (a row at the top and the bottom)',async()=>{const seen=[];
   for(const d of ['tl','t','tr','l','r','bl','b','br']){await pressGrip();await click('.kpdf-dock [data-dock="'+d+'"]');await pause(200);const b=await railBox();
    const xs={l:b.x,r:b.bw-b.x-b.w,c:Math.abs(b.x+b.w/2-b.bw/2)},ys={t:b.y,b:b.bh-b.y-b.h,c:Math.abs(b.y+b.h/2-b.bh/2)};
    const ok=(/l/.test(d)?xs.l<20:/r/.test(d)?xs.r<20:xs.c<3)&&(/t/.test(d)?ys.t<20:/b/.test(d)?ys.b<20:ys.c<3)&&(b.row===(d==='t'||d==='b'))&&(b.row?b.w>b.h:b.h>b.w);
    must(ok,d+': '+JSON.stringify(b));seen.push(d+(b.row?'(row)':''))}
   return seen.join(' ')});
  await row(L+'the dock place is kept when the editor opens again; a drag of the grip undocks it',async()=>{
   await pressGrip();await click('.kpdf-dock [data-dock="b"]');await pause(200);
   await openEditor(fx);const b=await railBox();must(b.row&&b.bh-b.y-b.h<20,'not docked at the bottom after reopening: '+JSON.stringify(b));
   const g=await rectOf('.kpdf-rail [data-act="rail-grip"]');await drag({x:g.x+g.w/2,y:g.y+g.h/2},{x:g.x+g.w/2-200,y:g.y+g.h/2-300},[],10);await pause(200);
   const b2=await railBox(),dock=await ed.executeJavaScript('localStorage.getItem("kpdf.railDock")',true);must(!dock&&!b2.row,'still docked: '+dock+' '+JSON.stringify(b2));
   must(!(await ed.executeJavaScript('!!document.querySelector(".kpdf-dock")',true)),'the grid opened after a drag');
   await ed.executeJavaScript('localStorage.removeItem("kpdf.railPos");1',true);return 'kept at the bottom; undocked by a drag'});
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf rail tools: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
