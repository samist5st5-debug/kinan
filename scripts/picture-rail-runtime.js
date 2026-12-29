'use strict';
// The picture editor uses the PDF editor's tool system (Sami 2026-12-13, item 5 step 3 of
// docs/HANDOFF-editor-redesign.md): the same floating rail (one narrow card at the reading start, every tool an exact
// 32x32 button with a 20px icon of the same weight and ink, four groups split by thin lines, a grip) and the same
// floating options pill (one row about 40px high, moved only by its own grip, never following the selection, its
// place kept), both built by KinanEditorTools (ui/editor-tools.js); the top bar keeps actions only. The rail is
// compared with the PDF editor's in the same run. Real Electron, real mouse, Arabic and English.
// Run: npm run check:picture-rail   (Linux without a screen: xvfb-run -a …). Not a Windows test.
const {app,BrowserWindow,dialog,webContents,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-picture-rail-'));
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
const mouse=(wc,type,x,y,extra={})=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
async function rectIn(wc,sel){return until('element '+sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el||el.closest('[hidden]'))return null;const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function clickAt(wc,x,y){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y);await pause(30);mouse(wc,'mouseUp',x,y);await pause(150)}
async function click(wc,sel){const r=await rectIn(wc,sel);if(process.env.DBG)console.log('CLICK',sel,await wc.executeJavaScript(`(()=>{const e=document.elementFromPoint(${r.x+r.w/2},${r.y+r.h/2});return e?(e.id||e.className?.baseVal||e.className||e.tagName):'none'})()`,true));await clickAt(wc,r.x+r.w/2,r.y+r.h/2)}
async function drag(wc,a,b,steps=8){mouse(wc,'mouseMove',a.x,a.y);mouse(wc,'mouseDown',a.x,a.y);await pause(40);
 for(let i=1;i<=steps;i++){mouse(wc,'mouseMove',a.x+(b.x-a.x)*i/steps,a.y+(b.y-a.y)*i/steps,{modifiers:['leftbuttondown']});await pause(25)}
 mouse(wc,'mouseUp',b.x,b.y);await pause(200)}
const deadline=setTimeout(()=>{console.error('FAIL picture rail: deadline');app.exit(1)},300000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const overlap=(a,b)=>a&&b&&a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
// What makes two rails «the same»: its card, its buttons, its icons and its separators, as drawn.
const RAIL_SIG=root=>`(()=>{const rail=document.querySelector(${JSON.stringify(root)});if(!rail)return null;const cs=getComputedStyle(rail),rr=rail.getBoundingClientRect();
 const btns=[...rail.querySelectorAll('.kx-rail-group .k-ib')].filter(b=>b.getClientRects().length);
 const icons=btns.filter(b=>b.getAttribute('aria-pressed')!=='true').map(b=>b.querySelector('svg.ki')).filter(Boolean);
 const px=icons.map(s=>{const w=s.getBoundingClientRect().width,vb=(s.viewBox&&s.viewBox.baseVal&&s.viewBox.baseVal.width)||24;return +(parseFloat(getComputedStyle(s).strokeWidth)*w/vb).toFixed(2)});
 const seps=[...rail.querySelectorAll('.kx-rail-sep')].map(s=>{const q=s.getBoundingClientRect();return Math.round(q.width)+'x'+Math.round(q.height)});
 const groups=[...rail.querySelectorAll('.kx-rail-group')];
 return {w:Math.round(rr.width),radius:cs.borderTopLeftRadius,pad:cs.paddingTop,float:rail.classList.contains('kx-float'),grip:!!rail.querySelector('.kx-grip'),
  sizes:[...new Set(btns.map(b=>{const q=b.getBoundingClientRect();return Math.round(q.width)+'x'+Math.round(q.height)}))],
  svg:[...new Set(icons.map(s=>Math.round(s.getBoundingClientRect().width)))],px:[...new Set(px)],ink:[...new Set(icons.map(s=>getComputedStyle(s).color))],
  seps:[...new Set(seps)],groups:groups.length,empty:groups.filter(g=>!g.querySelector('.k-ib')).length,
  sepd:groups.slice(1).every(g=>g.previousElementSibling&&g.previousElementSibling.classList.contains('kx-rail-sep')),n:btns.length}})()`;
function picture(w=520,h=340){const b=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,q=(x<w/2?0:1)+(y<h/2?0:2),c=[[40,110,220],[230,190,60],[60,170,90],[200,70,120]][q];b[i]=c[2];b[i+1]=c[1];b[i+2]=c[0];b[i+3]=255}
 return nativeImage.createFromBitmap(b,{width:w,height:h}).toDataURL()}
async function openPicture(){
 await js('KinanEditor.state().open?KinanEditor.close():0');await pause(300);
 win.webContents.send('kinan:open-image-editor',{dataUrl:picture(),name:'rail.png'});
 await until('picture editor',()=>js('KinanEditor.state().open&&KinanEditor.state().width>0'),15000);await pause(500);
}
const W=win=>win.webContents;
const box=sel=>js(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el||el.closest('[hidden]'))return null;const r=el.getBoundingClientRect();return r.width?{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}:null})()`);
const at=async(fx,fy)=>{const r=await box('#captureEditorCanvas');return {x:r.x+r.w*fx,y:r.y+r.h*fy}};
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof KinanEditor!=="undefined"')},30000);
 win.setSize(1440,900);await pause(300);
 if(process.env.DBG)win.webContents.on('console-message',(e,level,msg,line,src)=>{const L=e.level??level,M=e.message??msg;if(L==='error'||L==='warning'||L>=2)console.log('CONSOLE',L,String(M).slice(0,300),String(e.sourceId??src).split('/').pop()+':'+(e.lineNumber??line))});
 for(const lang of ['ar','en']){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  // the PDF editor's rail, the reference (the picture editor closed first: its layer sits over the page area)
  await js('KinanEditor.state().open?KinanEditor.close():0');await pause(400);
  for(const e of editors())try{e.close()}catch{}
  await pause(300);await js('kinan.pdfEditorOpen({})');
  const ed=await until('pdf editor',()=>editors().find(e=>!e.isLoading()));
  await until('pdf editor language',()=>ed.executeJavaScript('document.documentElement.lang==='+JSON.stringify(lang)),8000).catch(()=>{});
  await pause(600);
  for(let k=0;k<2&&!(await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true));k++){nextOpen=fx.plain;await click(ed,'[data-act="open-file"]');await pause(2500)}
  const opened=await until('pdf open',async()=>{for(const e of editors())if(await e.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true).catch(()=>false))return e;return null},20000);await pause(300);
  const ref=await opened.executeJavaScript(RAIL_SIG('.kpdf-rail'),true);
  for(const e of editors())try{e.close()}catch{}
  await pause(400);
  await js('localStorage.removeItem("kedit.propsPos");localStorage.removeItem("kedit.railPos");true');
  await openPicture();
  let pic=null;
  await row(L+'the picture editor has the PDF editor\'s rail: same card, 32x32 buttons, 20px icons of the same weight and ink, four groups split by lines, a grip',async()=>{
   must(ref&&ref.n>=14,'the PDF editor rail was not read as a .kx-rail: '+JSON.stringify(ref));
   pic=await js(RAIL_SIG('#captureEditor .kx-rail'));
   must(pic,'the picture editor has no .kx-rail');
   must(pic.float&&pic.grip,'the rail is not a floating card with a grip');
   must(pic.groups===4&&!pic.empty&&pic.sepd,'groups '+pic.groups+' (empty '+pic.empty+', separated '+pic.sepd+')');
   must(pic.sizes.length===1&&pic.sizes[0]==='32x32','buttons '+pic.sizes.join(', ')+' (32x32 wanted)');
   for(const k of ['w','radius','pad'])must(String(pic[k])===String(ref[k]),k+': picture '+pic[k]+', PDF '+ref[k]);
   for(const k of ['sizes','svg','px','ink','seps'])must(JSON.stringify(pic[k])===JSON.stringify(ref[k]),k+': picture '+JSON.stringify(pic[k])+', PDF '+JSON.stringify(ref[k]));
   return pic.w+'px, '+pic.n+' tools, icons '+pic.svg[0]+'px/'+pic.px[0]+'px '+pic.ink[0];
  });
  await row(L+'the rail sits at the reading start of the picture, the top bar keeps actions only, and every rail button is named (data-k-tip = aria-label)',async()=>{
   const r=await box('#captureEditor .kx-rail'),stage=await box('.capture-editor-stage');must(r&&stage,'no rail or stage');
   must(lang==='ar'?r.x+r.w/2>stage.x+stage.w/2:r.x+r.w/2<stage.x+stage.w/2,'the rail is not at the reading start ('+JSON.stringify(r)+' in '+JSON.stringify(stage)+')');
   const inBar=await js(`document.querySelectorAll('.capture-editor-bar [data-editor-tool],.capture-editor-bar [data-editor-color],.capture-editor-bar [data-editor-width],.capture-editor-bar #captureEditorShapes').length`);
   must(inBar===0,inBar+' drawing tools or options still in the top bar');
   const bad=await js(`[...document.querySelectorAll('#captureEditor .kx-rail .k-ib,#captureEditor .kx-pill .k-ib,#captureEditor .kx-grip')].filter(b=>!b.dataset.kTip||b.dataset.kTip.split('\\n')[0]!==b.getAttribute('aria-label')||(${lang==='ar'}&&/[A-Za-z]/.test(b.getAttribute('aria-label')||''))).map(b=>b.id||b.dataset.editorTool||b.className).join(' ')`);
   must(!bad,'unnamed or Latin-named buttons: '+bad);
  });
  await row(L+'a tool picked on the rail draws on the picture',async()=>{
   await click(win.webContents,'#captureEditor .kx-rail [data-editor-tool="pen"]');
   must((await js('KinanEditor.state().tool'))==='pen','the pen did not arm from the rail');
   const n0=(await js('KinanEditor.state().ops'));await drag(W(win),await at(.3,.3),await at(.6,.5));
   const n1=(await js('KinanEditor.state().ops'));must(n1>n0,'nothing drawn ('+n0+' -> '+n1+' operations)');
   await click(W(win),'#captureEditorUndo');
  });
  let pill=null;
  await row(L+'the options are a floating pill (one row about 40px, a grip, the colours and widths), off the rail and out of the top bar',async()=>{
   pill=await box('#captureEditor .kx-pill.kx-float');must(pill,'no floating pill');
   must(pill.h>=36&&pill.h<=44,'the pill is '+pill.h+'px high');
   const inside=await js(`(()=>{const p=document.querySelector('#captureEditor .kx-pill');return {grip:!!p.querySelector('.kx-grip'),colours:p.querySelectorAll('[data-editor-color]').length,widths:p.querySelectorAll('[data-editor-width]').length,rows:new Set([...p.querySelectorAll('.k-ib')].filter(b=>b.getClientRects().length&&getComputedStyle(b).visibility!=='hidden').map(b=>{const r=b.getBoundingClientRect();return Math.round(r.top+r.height/2)})).size}})()`);
   must(inside.grip&&inside.colours>=6&&inside.widths===3&&inside.rows===1,'pill content '+JSON.stringify(inside));
   must(!overlap(pill,await box('#captureEditor .kx-rail')),'the pill covers the rail');
   return pill.w+'x'+pill.h;
  });
  await row(L+'the pill stays put while a shape is drawn, selected and dragged 120px',async()=>{
   await click(W(win),'#captureEditorShapes');await pause(80);await click(W(win),'[data-editor-shape="rect"]');
   await drag(W(win),await at(.3,.3),await at(.45,.45));
   await click(W(win),'#captureEditor .kx-rail [data-editor-tool="select"]');
   // the rectangle's left edge, from the operation itself (picture pixels to screen)
   const edge=await js(`(()=>{const op=KinanEditor._qa.ops().at(-1),c=document.querySelector('#captureEditorCanvas').getBoundingClientRect(),s=KinanEditor.state(),k=c.width/s.width;
    const x=Math.min(op.x,op.x2??op.x+(op.w||0)),y1=Math.min(op.y,op.y2??op.y+(op.h||0)),y2=Math.max(op.y,op.y2??op.y+(op.h||0));return {x:c.left+x*k,y:c.top+(y1+y2)/2*k}})()`);
   await clickAt(W(win),edge.x,edge.y);
   must(await js('KinanEditor.state().selected'),'the rectangle is not selected: '+JSON.stringify(await js('(()=>{const s=KinanEditor.state();return {tool:s.tool,shape:s.shape,ops:s.ops,menu:!document.querySelector("#captureEditorShapeMenu").hidden,m:JSON.stringify(document.querySelector("#captureEditorShapeMenu").getBoundingClientRect())}})()')));
   const a=edge;await drag(W(win),a,{x:a.x+120,y:a.y+40});
   // the same place: its top and its nearer edge (a pill that grows with the selection's options keeps that edge)
   const now=await box('#captureEditor .kx-pill');must(now&&Math.abs(now.y-pill.y)<=1&&(Math.abs(now.x-pill.x)<=1||Math.abs(now.x+now.w-pill.x-pill.w)<=1),'the pill moved: '+JSON.stringify(pill)+' -> '+JSON.stringify(now));
  });
  let moved=null;
  await row(L+'only its own grip moves the pill, and its place is kept when the editor opens again',async()=>{
   const p0=await box('#captureEditor .kx-pill'),g=await rectIn(W(win),'#captureEditor .kx-pill .kx-grip');if(process.env.DBG)console.log('GRIP',JSON.stringify(g),await js(`(()=>{const g=document.querySelector('#captureEditorOptionsGrip');const r=g.getBoundingClientRect();const e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return [g.dataset.kxWired,e&&(e.id||e.tagName),typeof KinanEditorTools.floatKit]})()`));const d=lang==='ar'?140:-140;
   await drag(W(win),{x:g.x+g.w/2,y:g.y+g.h/2},{x:g.x+g.w/2+d,y:g.y+g.h/2+90});
   moved=await box('#captureEditor .kx-pill');must(moved&&Math.abs(moved.x-p0.x-d)<=2&&Math.abs(moved.y-p0.y-90)<=2,'the grip did not move the pill: '+JSON.stringify(p0)+' -> '+JSON.stringify(moved));
   await openPicture();const again=await box('#captureEditor .kx-pill');
   must(again&&Math.abs(again.y-moved.y)<=1&&(Math.abs(again.x-moved.x)<=1||Math.abs(again.x+again.w-moved.x-moved.w)<=1),'the pill did not keep its place: '+JSON.stringify(moved)+' -> '+JSON.stringify(again));
  });
 }
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'ok   ':'FAIL ')+r.name+(r.note?' — '+r.note:''));
 const bad=rows.filter(r=>!r.ok);
 if(bad.length){console.error('FAIL picture rail: '+bad.length+' of '+rows.length);app.exit(1)}
 else{console.log('PASS picture rail '+rows.length+'/'+rows.length+' (ar, en)');app.exit(0)}
}catch(error){console.error('FAIL picture rail:',error.stack||error);app.exit(1)}})();
