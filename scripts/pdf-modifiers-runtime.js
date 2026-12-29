'use strict';
// PDF editor: the modifier keys as the owner set them for both editors (2026-12-12, shared rules in
// ui/editor-tools.js; the picture editor's own check is scripts/editor-modifiers-runtime.js). Drawing: Shift makes a
// square and turns a line to 45° steps, Alt draws from the centre, a key pressed mid-drag applies at once. Moving:
// Shift keeps one axis, Ctrl pressed during the move snaps the item's middle to the page's centre, Ctrl held at the
// press moves a copy and leaves the item (one undo step). Corner handle: Shift keeps a shape's ratio, a picture keeps
// its ratio unless Shift is held, Alt grows it about its middle. Arrow keys nudge 1, Shift+arrow 10, one undo each.
// The rail's tips name the keys. Real Electron (electron/main.js, throwaway profile, stubbed open dialog, the plain
// fixture of pdf-editor-fixtures.js), real mouse and keys with the modifiers as Windows sends them. Arabic interface.
// Run: npm run check:pdf-modifiers   (Linux without a screen: xvfb-run -a …). Not a Windows test.
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-mods-'));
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
const deadline=setTimeout(()=>{console.error('FAIL pdf modifiers: deadline');app.exit(1)},240000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const near=(a,b,tol=1.5)=>Math.abs(a-b)<=tol;
let ed;
const items=()=>ed.executeJavaScript('window.__kpdfItems()[0]',true);
const last=async()=>(await items()).at(-1);
async function tool(name){
 const where=await ed.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click(ed,'.kpdf-rail [data-tool="'+name+'"]');else{await click(ed,'[data-group-more="'+where+'"]');await click(ed,'.kpdf-menu [data-tool="'+name+'"]')}
 await until('tool '+name,async()=>(await state(ed)).tool===name,3000);
}
// page points → window pixels (the page scrolled so the point is in view)
async function pt(x,y){return ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="0"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
 let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;if(py<m.top+80||py>m.bottom-80)main.scrollTop+=py-(m.top+main.clientHeight/2);
 r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true)}
async function drag(a,b,mods=[],steps=8){mouse(ed,'mouseMove',a.x,a.y,{modifiers:mods});mouse(ed,'mouseDown',a.x,a.y,{modifiers:mods});await pause(40);
 for(let i=1;i<=steps;i++){mouse(ed,'mouseMove',a.x+(b.x-a.x)*i/steps,a.y+(b.y-a.y)*i/steps,{modifiers:['leftbuttondown',...mods]});await pause(25)}
 mouse(ed,'mouseUp',b.x,b.y,{modifiers:mods});await pause(180)}
const kb=(keyCode,mods=[],type)=>{for(const t of type?[type]:['keyDown','keyUp'])ed.sendInputEvent({type:t,keyCode,modifiers:mods})};
async function draw(name,x,y,w,h,mods=[]){await tool(name);const a=await pt(x,y);await drag(a,{x:a.x+w*a.z,y:a.y+h*a.z},mods);kb('Escape');await pause(120)}
async function clean(){for(let i=0;i<30&&(await items()).length;i++){ed.focus();kb('Z',['control']);await pause(60)}must(!(await items()).length,'could not clear the page')}
const sel=k=>'.kpdf-item[data-page="0"][data-item="'+k+'"]';
async function select(k){await tool('select');const r=await rectOf(ed,sel(k));await clickAt(ed,r.x+r.w/2,r.y+Math.min(4,r.h/2));await until('selected',async()=>(await state(ed)).sel?.index===k,3000)}
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,900);await pause(300);
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 nextOpen=fx.plain;await click(ed,'[data-act="open-file"]');
 await until('plain.pdf',async()=>{const s=await state(ed);return s&&s.pages.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
 const page=(await state(ed)).pages[0];
 await row('draw: Shift makes a square rectangle',async()=>{await clean();await draw('rect',80,120,90,50,['shift']);const it=await last();must(it&&it.type==='rect','no rectangle');must(near(it.w,it.h,.6),'not square: '+it.w+'×'+it.h);return Math.round(it.w)+'×'+Math.round(it.h)+' pt'});
 await row('draw: Alt draws an ellipse from its centre',async()=>{await clean();await draw('ellipse',200,300,60,40,['alt']);const it=await last();must(near(it.x+it.w/2,200,1.5)&&near(it.y+it.h/2,300,1.5),'centre '+(it.x+it.w/2)+','+(it.y+it.h/2));must(near(it.w,120,3)&&near(it.h,80,3),'size '+it.w+'×'+it.h);return 'centre 200,300, '+Math.round(it.w)+'×'+Math.round(it.h)});
 await row('draw: Shift turns a line to 45° steps',async()=>{await clean();await draw('line',90,450,100,-70,['shift']);const it=await last();const a=Math.atan2(it.y2-it.y,it.x2-it.x)*180/Math.PI;must(near(a,-45,.5),'angle '+a.toFixed(2)+' (drawn at -35°)');return 'angle '+a.toFixed(1)+'°'});
 await row('draw: Shift pressed mid-drag applies at once (no pointer move after it)',async()=>{await clean();await tool('rect');const a=await pt(80,120),b={x:a.x+100*a.z,y:a.y+40*a.z};
  mouse(ed,'mouseMove',a.x,a.y);mouse(ed,'mouseDown',a.x,a.y);await pause(40);for(let i=1;i<=8;i++){mouse(ed,'mouseMove',a.x+(b.x-a.x)*i/8,a.y+(b.y-a.y)*i/8,{modifiers:['leftbuttondown']});await pause(25)}
  kb('Shift',['shift'],'keyDown');await pause(150);mouse(ed,'mouseUp',b.x,b.y,{modifiers:['shift']});kb('Shift',[],'keyUp');await pause(180);kb('Escape');
  const it=await last();must(near(it.w,it.h,.6),'the key did not apply live: '+it.w+'×'+it.h);return Math.round(it.w)+'×'+Math.round(it.h)});
 await row('move: Shift keeps the move on one axis; one undo step',async()=>{await clean();await draw('rect',80,120,80,50);await select(0);const b0=await last();
  const r=await rectOf(ed,sel(0)),a={x:r.x+r.w/2,y:r.y+3};await drag(a,{x:a.x+90,y:a.y+30},['shift']);const b1=await last();
  must(near(b1.y,b0.y,.01),'moved up/down: '+b0.y+' → '+b1.y);must(b1.x>b0.x+30,'did not move across: '+b0.x+' → '+b1.x);
  ed.focus();kb('Z',['control']);await pause(150);const b2=await last();must(b2&&near(b2.x,b0.x,.01)&&near(b2.y,b0.y,.01),'one undo did not put it back: '+JSON.stringify(b2));
  return 'dx '+(b1.x-b0.x).toFixed(1)+' pt, dy 0'});
 await row('move: Ctrl pressed during the move snaps the item\'s middle to the page\'s centre',async()=>{await clean();await draw('rect',80,120,80,50);await select(0);const b0=await last();
  const r=await rectOf(ed,sel(0)),a={x:r.x+r.w/2,y:r.y+3},z=(await pt(0,0)).z,tx=page.w/2-(b0.x+b0.w/2)+1.5,ty=page.h/2-(b0.y+b0.h/2)-1.5,b={x:a.x+tx*z,y:a.y+ty*z};
  mouse(ed,'mouseMove',a.x,a.y);mouse(ed,'mouseDown',a.x,a.y);await pause(40);mouse(ed,'mouseMove',a.x+12,a.y+6,{modifiers:['leftbuttondown']});await pause(30);kb('Control',['control'],'keyDown');
  for(let i=1;i<=8;i++){mouse(ed,'mouseMove',a.x+12+(b.x-a.x-12)*i/8,a.y+6+(b.y-a.y-6)*i/8,{modifiers:['leftbuttondown','control']});await pause(25)}
  mouse(ed,'mouseUp',b.x,b.y,{modifiers:['control']});kb('Control',[],'keyUp');await pause(180);
  const list=await items();must(list.length===1,'a copy was made: '+list.length);const it=list[0];
  // (the state rounds the page to whole points, A4 is 595.28×841.89: the pointer let go 1.5 pt off the centre)
  must(near(it.x+it.w/2,page.w/2,.4)&&near(it.y+it.h/2,page.h/2,.4),'middle at '+(it.x+it.w/2).toFixed(2)+','+(it.y+it.h/2).toFixed(2)+' (page centre '+page.w/2+','+page.h/2+')');
  return 'middle on the page centre '+page.w/2+','+page.h/2});
 await row('move: Ctrl+drag leaves the item and moves a copy; one undo takes the copy back',async()=>{await clean();await draw('rect',80,120,80,50);await select(0);const b0=await last();
  const r=await rectOf(ed,sel(0)),a={x:r.x+r.w/2,y:r.y+3};await drag(a,{x:a.x+120,y:a.y+90},['control']);const list=await items();
  must(list.length===2,'no copy: '+list.length);must(list.some(i=>near(i.x,b0.x,.01)&&near(i.y,b0.y,.01)),'the item moved: '+JSON.stringify(list.map(i=>[i.x,i.y])));
  ed.focus();kb('Z',['control']);await pause(150);const back=await items();must(back.length===1&&near(back[0].x,b0.x,.01),'one undo did not take the copy: '+back.length);
  return 'copy, original kept; one undo'});
 await row('corner handle: Shift keeps a shape\'s ratio, no key stretches it, Alt grows it about its middle',async()=>{await clean();await draw('rect',80,120,80,40);await select(0);const b0=await last();
  let hd=await rectOf(ed,sel(0)+' [data-handle="resize"]');await drag({x:hd.x+hd.w/2,y:hd.y+hd.h/2},{x:hd.x+hd.w/2+60,y:hd.y+hd.h/2},['shift']);const b1=await last();
  must(near(b1.w/b1.h,b0.w/b0.h,.03),'Shift did not keep the ratio: '+b1.w+'×'+b1.h);must(b1.w>b0.w+10,'did not grow');
  hd=await rectOf(ed,sel(0)+' [data-handle="resize"]');await drag({x:hd.x+hd.w/2,y:hd.y+hd.h/2},{x:hd.x+hd.w/2+40,y:hd.y+hd.h/2},[]);const b2=await last();
  must(Math.abs(b2.w/b2.h-b1.w/b1.h)>.2,'no key kept the ratio: '+b2.w+'×'+b2.h);
  const c2={x:b2.x+b2.w/2,y:b2.y+b2.h/2};hd=await rectOf(ed,sel(0)+' [data-handle="resize"]');await drag({x:hd.x+hd.w/2,y:hd.y+hd.h/2},{x:hd.x+hd.w/2+30,y:hd.y+hd.h/2+20},['alt']);const b3=await last();
  must(near(b3.x+b3.w/2,c2.x,1)&&near(b3.y+b3.h/2,c2.y,1),'Alt moved the middle: '+JSON.stringify([c2,{x:b3.x+b3.w/2,y:b3.y+b3.h/2}]));must(b3.w>b2.w+10,'Alt did not grow it');
  return Math.round(b0.w)+'×'+Math.round(b0.h)+' → '+Math.round(b1.w)+'×'+Math.round(b1.h)+' (Shift) → '+Math.round(b2.w)+'×'+Math.round(b2.h)+' → '+Math.round(b3.w)+'×'+Math.round(b3.h)+' (Alt, same middle)'});
 await row('corner handle: a picture keeps its ratio, Shift frees it',async()=>{await clean();
  await ed.executeJavaScript(`(async()=>{const c=document.createElement('canvas');c.width=80;c.height=40;const g=c.getContext('2d');g.fillStyle='#d01020';g.fillRect(0,0,80,40);const blob=await new Promise(r=>c.toBlob(r,'image/png'));
   const dt=new DataTransfer();dt.items.add(new File([blob],'p.png',{type:'image/png'}));const s=document.querySelector('.kpdf-sheet[data-index="0"]'),r=s.getBoundingClientRect(),z=window.__kpdfState().zoom*96/72,cx=r.left+150*z,cy=Math.min(innerHeight-120,r.top+200*z),el=document.elementFromPoint(cx,cy);
   for(const type of ['dragenter','dragover','drop'])el.dispatchEvent(new DragEvent(type,{dataTransfer:dt,bubbles:true,cancelable:true,clientX:cx,clientY:cy}));return 1})()`,true);
  await until('picture',async()=>(await items()).some(i=>i.type==='image'),5000);const k=(await items()).findIndex(i=>i.type==='image');await select(k);const b0=(await items())[k];
  let hd=await rectOf(ed,sel(k)+' [data-handle="resize"]');await drag({x:hd.x+hd.w/2,y:hd.y+hd.h/2},{x:hd.x+hd.w/2+50,y:hd.y+hd.h/2},[]);const b1=(await items())[k];
  must(near(b1.w/b1.h,b0.w/b0.h,.03),'no key changed the ratio: '+b1.w+'×'+b1.h);
  hd=await rectOf(ed,sel(k)+' [data-handle="resize"]');await drag({x:hd.x+hd.w/2,y:hd.y+hd.h/2},{x:hd.x+hd.w/2+40,y:hd.y+hd.h/2},['shift']);const b2=(await items())[k];
  must(Math.abs(b2.w/b2.h-b1.w/b1.h)>.1,'Shift did not free the ratio: '+b2.w+'×'+b2.h);
  return 'ratio '+(b0.w/b0.h).toFixed(2)+' kept, then '+(b2.w/b2.h).toFixed(2)+' with Shift'});
 await row('arrow keys: 1, Shift+arrow 10, each one undo step',async()=>{await clean();await draw('rect',80,120,80,50);await select(0);const b0=await last();
  ed.focus();kb('Right');await pause(80);kb('Down',['shift']);await pause(120);const b1=await last();must(near(b1.x-b0.x,1,.01)&&near(b1.y-b0.y,10,.01),'nudged by '+(b1.x-b0.x)+','+(b1.y-b0.y));
  kb('Z',['control']);await pause(120);const b2=await last();must(near(b2.y,b0.y,.01)&&near(b2.x-b0.x,1,.01),'one undo should take back the 10 only: '+JSON.stringify([b0,b2].map(b=>[b.x,b.y])));
  return '+1,+10; undo → +1,0'});
 await row('the rail and shapes menu describe the modifier keys',async()=>{
  await click(ed,'.kpdf-rail [data-group-more="shapes"]');
  await until('shapes menu',()=>ed.executeJavaScript('!!document.querySelector(`.kpdf-menu[data-menu="shapes"]`)',true),3000);
  const tips=await ed.executeJavaScript(`(()=>{
   const want=window.KINAN_I18N.t("ar","editorModTip"),select=document.querySelector('.kpdf-rail [data-tool="select"]');
   const shapes=['rect','ellipse','line','arrow','arrow2','carrow','triangle','diamond','hexagon','starshape','callout'];
   return {select:!!want&&!!select?.title.includes(want),missing:shapes.filter(n=>{
    const b=document.querySelector('.kpdf-menu[data-menu="shapes"] [role="menuitem"][data-tool="'+n+'"]');
    return !b||!b.title.includes(want)||b.dataset.kTip!==b.title||b.getAttribute('aria-description')!==want;
   })};
  })()`,true);
  must(tips.select&&!tips.missing.length,'tips: '+JSON.stringify(tips));return 'select and 11 shapes'});
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf modifiers: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
