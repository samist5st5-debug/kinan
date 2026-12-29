'use strict';
// PDF editor: full control of an inserted element (owner 2026-12-13, «تحكم كامل بالعنصر، سحب وإفلات بين الأوراق،
// وتحكم كامل داخل الورقة», PDF24 reference image-af835c9502b4). A selected box has 8 resize handles (4 corners, 4 edge
// middles) and a rotate handle; an edge handle moves only its edge, the opposite edge stays; the rotate handle turns
// the item about its middle (Shift: 15° steps), one undo step; a line has a handle on each end; a text box has its 4
// corners and the rotate handle. Dragged towards another page the item follows the pointer over it (before: it stuck
// at its own page's edge, the page clipped it) and, let go there, lands on that page under the pointer at its size.
// Real Electron (electron/main.js, throwaway profile, stubbed open dialog, plain.pdf of pdf-editor-fixtures.js), real
// mouse, Arabic then English. Run: npm run check:pdf-element-control (Linux without a screen: xvfb-run -a …).
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-elctl-'));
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
const deadline=setTimeout(()=>{console.error('FAIL pdf element control: deadline');app.exit(1)},300000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const near=(a,b,tol=1.5)=>Math.abs(a-b)<=tol;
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
async function drag(a,b,mods=[],steps=10,mid){mouse('mouseMove',a.x,a.y,{modifiers:mods});mouse('mouseDown',a.x,a.y,{modifiers:mods});await pause(40);
 for(let i=1;i<=steps;i++){mouse('mouseMove',a.x+(b.x-a.x)*i/steps,a.y+(b.y-a.y)*i/steps,{modifiers:['leftbuttondown',...mods]});await pause(30)}
 if(mid)await mid();
 mouse('mouseUp',b.x,b.y,{modifiers:mods});await pause(220)}
async function clean(){for(let i=0;i<40;i++){const all=await ed.executeJavaScript('window.__kpdfItems().flat().length',true);if(!all)return;ed.focus();kb('Z',['control']);await pause(60)}throw Error('could not clear the pages')}
async function draw(name,x,y,w,h){await tool(name);const a=await pt(x,y);await drag(a,{x:a.x+w*a.z,y:a.y+h*a.z});kb('Escape');await pause(120)}
const sel=(k,p=0)=>'.kpdf-item[data-page="'+p+'"][data-item="'+k+'"]';
async function select(k,p=0){await tool('select');const r=await rectOf(sel(k,p));await clickAt(r.x+r.w/2,r.y+Math.min(4,r.h/2));await until('selected',async()=>(await state()).sel?.index===k,3000)}
const centre=r=>({x:r.x+r.w/2,y:r.y+r.h/2});
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 if(win.isMinimized()||win.isMaximized())win.restore();win.show();win.focus();win.setSize(1300,950);await pause(300);
 for(const lang of (process.env.KPDF_LANGS||'ar en').split(' ')){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  for(const e of editors())try{e.close()}catch{}await pause(400);
  await js('kinan.pdfEditorOpen({})');
  ed=await until('editor',()=>editors().find(e=>!e.isLoading()));await pause(400);
  nextOpen=fx.plain;await ed.executeJavaScript('document.querySelector("[data-act=open-file]").click(),true',true);
  await until('plain.pdf',async()=>{const s=await state();return s&&s.pages.length===3&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
  for(let i=0;i<3;i++){await click('[data-act="zoom-out"]');await pause(150)}await pause(500);

  await row(L+'a selected rectangle has 8 resize handles and a rotate handle',async()=>{await clean();await draw('rect',150,200,120,80);await select(0);
   const n=await ed.executeJavaScript(`[document.querySelectorAll('${sel(0)} [data-handle="resize"]').length,document.querySelectorAll('${sel(0)} [data-handle="rotate"]').length,[...document.querySelectorAll('${sel(0)} [data-handle="resize"]')].map(h=>h.dataset.dir).sort().join(',')]`,true);
   must(n[0]===8&&n[1]===1,'resize handles '+n[0]+', rotate handles '+n[1]);must(n[2]==='e,n,ne,nw,s,se,sw,w','directions '+n[2]);return n[2]});
  await row(L+'the start-edge (w) handle widens to the left only: the other edge and the height stay',async()=>{const b0=(await items())[0];const hd=await rectOf(sel(0)+' [data-handle="resize"][data-dir="w"]');const z=(await pt(0,0,0,false)).z;
   await drag(centre(hd),{x:centre(hd).x-40*z,y:centre(hd).y+25*z});const b1=(await items())[0];
   must(near(b1.w,b0.w+40,2),'width '+b0.w+' → '+b1.w);must(near(b1.x+b1.w,b0.x+b0.w,1),'right edge moved '+(b0.x+b0.w)+' → '+(b1.x+b1.w));must(near(b1.h,b0.h,.5),'height changed '+b0.h+' → '+b1.h);
   return Math.round(b0.w)+' → '+Math.round(b1.w)+' pt'});
  await row(L+'the top (n) handle heightens upwards only: the bottom and the width stay',async()=>{const b0=(await items())[0];const hd=await rectOf(sel(0)+' [data-handle="resize"][data-dir="n"]');const z=(await pt(0,0,0,false)).z;
   await drag(centre(hd),{x:centre(hd).x+30*z,y:centre(hd).y-30*z});const b1=(await items())[0];
   must(near(b1.h,b0.h+30,2),'height '+b0.h+' → '+b1.h);must(near(b1.y+b1.h,b0.y+b0.h,1),'bottom moved');must(near(b1.w,b0.w,.5),'width changed '+b0.w+' → '+b1.w);
   return Math.round(b0.h)+' → '+Math.round(b1.h)+' pt'});
  await row(L+'the rotate handle turns it about its middle, Shift in 15° steps, one undo step',async()=>{const b0=(await items())[0];const c0={x:b0.x+b0.w/2,y:b0.y+b0.h/2};
   const hd=await rectOf(sel(0)+' [data-handle="rotate"]');const c=await pt(c0.x,c0.y,0,false),r=Math.hypot(centre(hd).x-c.x,centre(hd).y-c.y);
   // a quarter turn clockwise from wherever the handle is (PDF24 puts it under the item), slightly short: Shift rounds
   const a0=Math.atan2(centre(hd).y-c.y,centre(hd).x-c.x)+Math.PI/2-0.05;must(r>10,'handle at the middle');
   await drag(centre(hd),{x:c.x+r*Math.cos(a0),y:c.y+r*Math.sin(a0)},['shift'],12);const b1=(await items())[0];
   must(near(b1.angle||0,90,.01),'angle '+b1.angle+' (wanted 90 with Shift)');
   const a=(b1.angle||0)*Math.PI/180,mx=b1.x+b1.w/2*Math.cos(a)-b1.h/2*Math.sin(a),my=b1.y+b1.w/2*Math.sin(a)+b1.h/2*Math.cos(a);must(near(mx,c0.x,1)&&near(my,c0.y,1),'middle moved to '+mx.toFixed(1)+','+my.toFixed(1));
   ed.focus();kb('Z',['control']);await pause(150);const b2=(await items())[0];must(near(b2.angle||0,0,.01)&&near(b2.x,b0.x,.01),'undo did not take the turn back in one step: '+b2.angle);
   kb('Y',['control']);await pause(150);return 'angle 90°, middle kept, undo → 0°'});
  await row(L+'a turned box resizes in its own frame (e handle on a 90° box grows it downwards on the page)',async()=>{await select(0);const b0=(await items())[0];must(near(b0.angle,90,.01),'not turned');
   const hd=await rectOf(sel(0)+' [data-handle="resize"][data-dir="e"]');const z=(await pt(0,0,0,false)).z;await drag(centre(hd),{x:centre(hd).x,y:centre(hd).y+30*z});const b1=(await items())[0];
   must(near(b1.w,b0.w+30,2)&&near(b1.h,b0.h,.5),'size '+b0.w+'×'+b0.h+' → '+b1.w+'×'+b1.h);must(near(b1.x,b0.x,.5)&&near(b1.y,b0.y,.5),'its fixed corner moved');return 'width '+Math.round(b0.w)+' → '+Math.round(b1.w)});
  await row(L+'the rotate handle sits under the item\'s bottom middle (PDF24)',async()=>{await clean();await draw('rect',150,200,120,80);await select(0);
   const it=await rectOf(sel(0)),hd=await rectOf(sel(0)+' [data-handle="rotate"]');must(centre(hd).y>it.y+it.h+10&&Math.abs(centre(hd).x-centre(it).x)<3,'handle at '+JSON.stringify(centre(hd))+' item '+JSON.stringify(it));
   return 'under the middle'});
  await row(L+'over the page\'s own text an item is still picked and moved (not the text)',async()=>{await clean();await draw('rect',380,60,170,34);await tool('select');kb('Escape');await pause(100);
   const r=await rectOf(sel(0));const from={x:r.x+r.w/2,y:r.y+r.h/2};const hit=await ed.executeJavaScript(`(()=>{const e=document.elementFromPoint(${from.x},${from.y});return e?e.closest('.kpdf-item')?'item':e.className:''})()`,true);
   must(hit==='item','the press lands on '+hit);const b0=(await items())[0];await drag(from,{x:from.x+30,y:from.y+20});const b1=(await items())[0];must(b1.x>b0.x+5&&b1.y>b0.y+5,'not moved');
   const sel2=await ed.executeJavaScript('getSelection().toString()',true);must(!sel2,'page text got selected: '+sel2);return 'moved, no text selected'});
  await row(L+'a line has a handle on each end; dragging one end moves that end only',async()=>{await clean();await draw('line',150,300,150,0);await select(0);const n=await ed.executeJavaScript(`document.querySelectorAll('${sel(0)} [data-handle="end"]').length`,true);must(n===2,'end handles '+n);
   const b0=(await items())[0];const hd=await rectOf(sel(0)+' [data-handle="end"][data-end="2"]');const z=(await pt(0,0,0,false)).z;await drag(centre(hd),{x:centre(hd).x,y:centre(hd).y+60*z});const b1=(await items())[0];
   must(near(b1.x,b0.x,.5)&&near(b1.y,b0.y,.5),'the first end moved');must(near(b1.y2,b0.y2+60,2)&&near(b1.x2,b0.x2,1.5),'the second end '+[b0.x2,b0.y2]+' → '+[b1.x2,b1.y2]);return 'end 2 down 60 pt'});
  await row(L+'a text box has its 4 corners and the rotate handle',async()=>{await clean();await tool('text');const a=await pt(150,250);await clickAt(a.x,a.y);await pause(200);ed.insertText('Kinan');await pause(150);kb('Escape');await pause(200);
   await select(0);const n=await ed.executeJavaScript(`[[...document.querySelectorAll('${sel(0)} [data-handle="resize"]')].map(h=>h.dataset.dir).sort().join(','),document.querySelectorAll('${sel(0)} [data-handle="rotate"]').length]`,true);
   must(n[0]==='ne,nw,se,sw'&&n[1]===1,'handles '+JSON.stringify(n));return n[0]});
  await row(L+'dragged towards the next page, the item follows the pointer over it (not stuck at its own page\'s edge)',async()=>{await clean();await draw('rect',250,700,100,60);await select(0);
   const r=await rectOf(sel(0));const from=centre(r);const p1=await pt(0,0,1,false);const to={x:from.x,y:Math.min(p1.y+90*p1.z,(await ed.executeJavaScript('document.querySelector("#kpdfMain").getBoundingClientRect().bottom',true))-60)};
   must(to.y>p1.y+10,'page 2 not in view (top '+p1.y+')');let seen=null;
   await drag(from,to,[],14,async()=>{seen=await ed.executeJavaScript(`(()=>{const el=document.querySelector('.kpdf-item.is-selected');if(!el)return null;const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`,true)});
   must(seen,'no item while dragging');must(Math.abs(seen.y-to.y)<8&&Math.abs(seen.x-to.x)<8,'while dragging the item is at '+Math.round(seen.x)+','+Math.round(seen.y)+', the pointer at '+Math.round(to.x)+','+Math.round(to.y));
   globalThis.__drop={to,w:100,h:60};return 'item under the pointer over page 2'});
  await row(L+'let go over the next page, it lands there under the pointer at its size',async()=>{const d=globalThis.__drop;must(d,'no drag');const p0=await items(0),p1=await items(1);must(!p0.length&&p1.length===1,'items per page '+p0.length+'/'+p1.length);
   const it=p1[0];must(near(it.w,d.w,.5)&&near(it.h,d.h,.5),'size '+it.w+'×'+it.h);const c=await pt(it.x+it.w/2,it.y+it.h/2,1,false);must(Math.abs(c.x-d.to.x)<8&&Math.abs(c.y-d.to.y)<8,'middle at '+Math.round(c.x)+','+Math.round(c.y)+' vs pointer '+Math.round(d.to.x)+','+Math.round(d.to.y));
   const st=await state();must(st.sel&&st.sel.page===1,'not selected on page 2');return 'page 2, '+it.w+'×'+it.h});
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf element control: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
