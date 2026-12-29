'use strict';
// An item dragged from one page and let go over a page turned another way (owner 2026-12-12, item 3): it moves to that
// page under the pointer and looks the same on the screen as before the move, and is saved where it was shown.
// Between a page turned by r1 and one turned by r2 a vector of page points turns by Δ=r1−r2: the grab offset turns by
// Δ about the drop point, a box's angle grows by Δ, and a line's ends, ink and a polyline's points turn with it.
// Three moves, each with a text box, a triangle and a two-colour picture (red on its left, blue on its right as it
// was shown): 0°→90°, 90°→270° and 180°→0°. For each item:
//   screen — after the drop it is on the other page, its box the same size, at the drop point less the same grab
//            offset, and its red, blue and ink pixels where they were inside its box (the same look);
//   state  — a box's angle plus its page's turn is the same before and after;
//   undo   — Ctrl+Z three times puts the three items back on their page as they were, Ctrl+Y brings them again.
// Then saved (final): pdftoppm draws each page turned as shown, and the red, blue and ink of every page sits where the
// editor showed it (shares of the page); the pages the items left are empty; pdftotext finds the text on its page.
// Arabic and English (KPDF_LANG=en). KPDF_SHOTS=<dir> (with KPDF_THEME=midnight, KPDF_SHOTS_WINDOW=1): real screenshots
// before and after the 0°→90° move. Not a Windows test.
// Run: npm run check:pdf-rotated-drag
const {app,BrowserWindow,dialog,webContents,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-rotated-drag-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar',EN=LANG==='en';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan',...(process.env.KPDF_THEME?{theme:process.env.KPDF_THEME}:{})}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBox=async()=>({response:1});dialog.showMessageBoxSync=()=>1;
require('../electron/main.js');
const PDFLib=require('../vendor/pdf/pdf-lib.min.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
async function rectOf(wc,sel){return until('element '+sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
function mouse(wc,type,x,y,extra={}){wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra})}
async function clickAt(wc,x,y){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y);await pause(30);mouse(wc,'mouseUp',x,y);await pause(130)}
async function click(wc,sel){const r=await rectOf(wc,sel);await pause(80);await clickAt(wc,r.x+r.w/2,r.y+r.h/2);return r}
// The side panel is closed when a file opens (PDF24 layout, Sami 2026-12-12): its switch in the top bar opens it, then the tab.
async function sideTab(wc,id){if(await wc.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true))await click(wc,'.kpdf-toolbar [data-act="side-toggle"]');await click(wc,'.kpdf-seg [data-panel="'+id+'"]')}
async function drag(wc,from,to,steps=14){
 mouse(wc,'mouseMove',from.x,from.y);mouse(wc,'mouseDown',from.x,from.y);await pause(40);
 for(let i=1;i<=steps;i++){mouse(wc,'mouseMove',from.x+(to.x-from.x)*i/steps,from.y+(to.y-from.y)*i/steps,{modifiers:['leftbuttondown']});await pause(25)}
 mouse(wc,'mouseUp',to.x,to.y);await pause(200);
}
function key(wc,keyCode,modifiers=[]){wc.focus();wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})}
const has=cmd=>{try{execFileSync('sh',['-c','command -v '+cmd],{stdio:'ignore'});return true}catch{return false}};
const deadline=setTimeout(()=>{console.error('FAIL pdf rotated drag: deadline');app.exit(1)},170000);
async function tool(wc,name){
 const where=await wc.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click(wc,'.kpdf-rail [data-tool="'+name+'"]');
 else{await click(wc,'[data-group-more="'+where+'"]');await click(wc,'.kpdf-menu [data-tool="'+name+'"]')}
 await until('tool '+name,async()=>(await state(wc)).tool===name,3000);
}
// A point of a page as it is shown (x, y in shown points), scrolled into view.
async function pagePoint(wc,index,x,y){
 return wc.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${index}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
  let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;
  if(py<m.top+60||py>m.bottom-60)main.scrollTop+=py-(m.top+main.clientHeight/2);
  r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z,w:r.width/z,h:r.height/z}})()`,true);
}
const sheetSize=(wc,i)=>wc.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${i}"]'),z=window.__kpdfState().zoom*96/72,r=s.getBoundingClientRect();return {w:r.width/z,h:r.height/z}})()`,true);
const itemSel=(page,index)=>'.kpdf-item[data-page="'+page+'"][data-item="'+index+'"]';
// A picture dropped on a page as a file: red on its left half, blue on its right.
async function dropPicture(wc,page,x,y){
 return wc.executeJavaScript(`(async()=>{
  const c=document.createElement('canvas');c.width=100;c.height=50;const g=c.getContext('2d');g.fillStyle='#dc1e1e';g.fillRect(0,0,50,50);g.fillStyle='#1e3cdc';g.fillRect(50,0,50,50);
  const blob=await new Promise(r=>c.toBlob(r,'image/png')),dt=new DataTransfer();dt.items.add(new File([blob],'two.png',{type:'image/png'}));
  const s=document.querySelector('.kpdf-sheet[data-index="${page}"]'),z=window.__kpdfState().zoom*96/72,r=s.getBoundingClientRect(),cx=r.left+${x}*z,cy=r.top+${y}*z,el=document.elementFromPoint(cx,cy);
  for(const type of ['dragenter','dragover','drop'])el.dispatchEvent(new DragEvent(type,{dataTransfer:dt,bubbles:true,cancelable:true,clientX:cx,clientY:cy}));return true})()`,true);
}
const rotateCurrent=async(e,page)=>{await click(e,'.kpdf-thumb[data-index="'+page+'"]');const r0=(await state(e)).pages[page].rot;
 await click(e,'.kpdf-pages-tools [data-act="rotate"]');await until('page turned',async()=>(await state(e)).pages[page].rot===(r0+90)%360,3000);await pause(200)};
// Red, blue and ink (neither, and far from white) in a BGRA bitmap: count, centre and reach, in pixels.
function colours(bmp,W,H,box={x0:0,y0:0,x1:W,y1:H}){
 const acc={red:[],blue:[],ink:[]};for(const k in acc)acc[k]={n:0,sx:0,sy:0,x0:1e9,y0:1e9,x1:-1,y1:-1};
 for(let y=Math.max(0,box.y0|0);y<Math.min(H,box.y1|0);y++)for(let x=Math.max(0,box.x0|0);x<Math.min(W,box.x1|0);x++){
  const o=(y*W+x)*4,b=bmp[o],g=bmp[o+1],r=bmp[o+2];
  const k=r>150&&g<100&&b<100?'red':b>150&&r<100&&g<130?'blue':Math.max(255-r,255-g,255-b)>110&&Math.abs(r-g)<40&&Math.abs(g-b)<40?'ink':null;
  if(!k)continue;const a=acc[k];a.n++;a.sx+=x;a.sy+=y;if(x<a.x0)a.x0=x;if(y<a.y0)a.y0=y;if(x>a.x1)a.x1=x;if(y>a.y1)a.y1=y;
 }
 for(const k in acc){const a=acc[k];a.cx=a.n?a.sx/a.n:NaN;a.cy=a.n?a.sy/a.n:NaN}
 return acc;
}
async function grab(wc,rect){const img=await wc.capturePage({x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.w),height:Math.round(rect.h)});const {width,height}=img.getSize();return {bmp:img.toBitmap(),W:width,H:height,sx:width/Math.round(rect.w)}}
const deselect=async wc=>{key(wc,'Escape');await pause(150);await until('nothing selected',async()=>!(await state(wc)).sel,2000)};
async function shot(wc,name){const dir=process.env.KPDF_SHOTS;if(!dir)return;fs.mkdirSync(dir,{recursive:true});
 // the pointer off the tools (no tip in the picture)
 const m=await wc.executeJavaScript('(()=>{const r=document.querySelector("#kpdfMain").getBoundingClientRect();return {x:r.left+12,y:r.bottom-30}})()',true);mouse(wc,'mouseMove',m.x,m.y);await pause(700);
 const file=path.join(dir,name+'-'+LANG+(process.env.KPDF_THEME?'-'+process.env.KPDF_THEME:'-light')+'.png');
 if(process.env.KPDF_SHOTS_WINDOW&&has('import')){if(win.getBounds().x!==0||win.getBounds().y!==0){win.setPosition(0,0);await pause(400)}const b=win.getBounds();execFileSync('import',['-window','root','-crop',b.width+'x'+b.height+'+'+b.x+'+'+b.y,'+repage',file]);return}
 fs.writeFileSync(file,(await wc.capturePage()).toPNG())}
async function save(ed,file,kind){
 await click(ed,'#kpdfSave');
 await until('save dialog',()=>ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-answer="save"]\')',true),8000);
 await ed.executeJavaScript(`(()=>{const i=document.querySelector('.kpdf-dialog [data-field="name"]');i.value=${JSON.stringify(path.basename(file))};i.dispatchEvent(new Event('input'));document.querySelector('.kpdf-dialog input[data-kind="${kind}"]').click();return 1})()`,true);
 if(await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true)!==path.dirname(file)){
  nextOpen=path.dirname(file);await click(ed,'.kpdf-dialog [data-act="save-folder"]');
  await until('folder',async()=>(await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true))===path.dirname(file),4000);
 }
 await ed.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="save"]\').click(),1',true);
 await until('saved '+path.basename(file),()=>fs.existsSync(file)&&fs.statSync(file).size>0,20000);
 await until('save done',async()=>!(await ed.executeJavaScript('document.querySelector("#kpdfSave").disabled',true)),20000);
}
const TEXT=EN?'Move me':'انقلني';
const ROTS=[0,90,90,270,180,0],MOVES=[[0,1],[2,3],[4,5]];
const lists=st=>JSON.stringify(st.pages.map(p=>p.list));
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1400,1000);await pause(300);
 if(process.env.KPDF_THEME){await js('setTheme('+JSON.stringify(process.env.KPDF_THEME)+');1');await pause(800)}
 const doc=await PDFLib.PDFDocument.create();for(let i=0;i<ROTS.length;i++)doc.addPage([612,792]);
 const FILE=path.join(temp,'blank.pdf');fs.writeFileSync(FILE,await doc.save());
 const before=new Set(editors().map(e=>e.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!before.has(e.id)&&!e.isLoading()));
 nextOpen=FILE;await click(ed,'[data-act="open-file"]');
 await until('document',async()=>{const s=await state(ed);return s&&s.name==='blank.pdf'&&s.pages.length===ROTS.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
 // the pages turned by the person: 0, 90, 90, 270, 180, 0
 await sideTab(ed,'pages');
 for(const [i,r] of ROTS.entries())for(let n=0;n<r/90;n++)await rotateCurrent(ed,i);
 assert.deepEqual((await state(ed)).pages.map(p=>p.rot),ROTS,'pages turned');
 await sideTab(ed,'pages');await pause(200);
 // smaller, so a whole page fits in the view (pages are captured from the screen, and a move is seen whole)
 const fits=()=>ed.executeJavaScript(`(()=>{const m=document.querySelector('#kpdfMain').getBoundingClientRect();return [...document.querySelectorAll('.kpdf-sheet')].every(s=>{const r=s.getBoundingClientRect();return r.height<m.height-40&&r.width<m.width-40})})()`,true);
 for(let n=0;n<8&&!(await fits());n++){const z=(await state(ed)).zoom;key(ed,'-',['control']);await until('zoomed out',async()=>(await state(ed)).zoom<z,3000)}
 assert(await fits(),'a whole page fits in the view');await pause(500);
 const notes=[];
 for(const [from,to] of MOVES){
  const label=ROTS[from]+'°→'+ROTS[to]+'°';
  // a text box, a triangle and the two-colour picture near the bottom of the page as shown
  const d=await sheetSize(ed,from),y=d.h-95;
  await tool(ed,'text');let p=await pagePoint(ed,from,d.w*.12,y-12);await clickAt(ed,p.x,p.y);
  await until('text box open',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),5000);
  ed.focus();await ed.insertText(TEXT);await pause(80);key(ed,'Escape');await pause(200);
  await tool(ed,'triangle');p=await pagePoint(ed,from,d.w*.45,y-30);await drag(ed,p,{x:p.x+70*p.z,y:p.y+60*p.z},8);
  await dropPicture(ed,from,d.w*.78,y);await until('picture',async()=>(await state(ed)).pages[from].list.some(x=>x.type==='image'),5000);
  await tool(ed,'select');await deselect(ed);
  let st=await state(ed);assert.deepEqual(st.pages[from].list.map(x=>x.type).sort(),['image','text','triangle'],label+': three items on the page');
  const s0=lists(st),angles0=Object.fromEntries(st.pages[from].list.map(x=>[x.type,x.angle]));
  // the page the items leave, at the middle of the view with the next page under it
  await ed.executeJavaScript(`(()=>{const m=document.querySelector("#kpdfMain"),a=document.querySelector('.kpdf-sheet[data-index="${from}"]').getBoundingClientRect(),b=m.getBoundingClientRect();m.scrollTop+=a.bottom-(b.top+b.height/2);return 1})()`,true);await pause(300);
  if(from===0)await shot(ed,'rotated-drag-before');
  const dt=await sheetSize(ed,to),steps=[];
  for(const [n,type] of ['text','triangle','image'].entries()){
   st=await state(ed);const k=st.pages[from].list.findIndex(x=>x.type===type);
   const [it,sh]=await ed.executeJavaScript(`[${JSON.stringify(itemSel(from,k))},'.kpdf-sheet[data-index="${to}"]'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})`,true);
   const pad=4,look0=await grab(ed,{x:it.x-pad,y:it.y-pad,w:it.w+2*pad,h:it.h+2*pad}),c0=colours(look0.bmp,look0.W,look0.H);
   const grabAt={x:it.x+it.w/2,y:it.y+it.h/2},z=sh.w/dt.w,drop={x:sh.x+sh.w*[.2,.5,.75][n],y:sh.y+(dt.h<dt.w?150:170)*z};
   await drag(ed,grabAt,drop);
   st=await state(ed);
   assert.equal(st.pages[to].items,n+1,label+' '+type+': on the other page ('+JSON.stringify(st.pages.map(q=>q.items))+')');
   assert.equal(st.pages[from].items,2-n,label+' '+type+': off its page');
   const moved=st.pages[to].list[n];assert.equal(moved.type,type,label+': the moved item');
   assert.equal(((moved.angle+ROTS[to])%360+360)%360,((angles0[type]+ROTS[from])%360+360)%360,label+' '+type+': it stands as it stood on the screen (angle '+angles0[type]+' → '+moved.angle+')');
   await deselect(ed);
   const r1=await ed.executeJavaScript(`(()=>{const r=document.querySelector(${JSON.stringify(itemSel(to,n))}).getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`,true);
   const want={x:drop.x-(grabAt.x-it.x),y:drop.y-(grabAt.y-it.y)};
   assert(Math.abs(r1.w-it.w)<2&&Math.abs(r1.h-it.h)<2,label+' '+type+': the same size on the screen ('+[it.w,it.h,r1.w,r1.h].map(Math.round)+')');
   assert(Math.hypot(r1.x-want.x,r1.y-want.y)<2.5,label+' '+type+': under the pointer with the same grab offset ('+JSON.stringify({want,got:r1})+')');
   const look1=await grab(ed,{x:r1.x-pad,y:r1.y-pad,w:r1.w+2*pad,h:r1.h+2*pad}),c1=colours(look1.bmp,look1.W,look1.H);
   for(const k of type==='image'?['red','blue']:['ink']){
    const a=c0[k],b=c1[k];assert(a.n>20,label+' '+type+': '+k+' seen before ('+a.n+')');
    assert(Math.abs(b.n-a.n)<=Math.max(12,a.n*.2)&&Math.hypot(b.cx-a.cx,b.cy-a.cy)<2*look0.sx,label+' '+type+': its '+k+' where it was in its box (before '+[a.n,a.cx,a.cy].map(Math.round)+', after '+[b.n,b.cx,b.cy].map(Math.round)+')');
   }
   if(type==='image')assert(c1.red.cx<c1.blue.cx===c0.red.cx<c0.blue.cx&&c1.red.cy<c1.blue.cy===c0.red.cy<c0.blue.cy,label+': the picture is not turned');
   steps.push(lists(st));
  }
  if(from===0)await shot(ed,'rotated-drag-after');
  // undo three times: the items back on their page as they were; redo brings them again
  for(let n=0;n<3;n++){key(ed,'Z',['control']);await pause(200)}
  st=await until('undone',async()=>{const s=await state(ed);return lists(s)===s0?s:null},4000).catch(async()=>{throw Error(label+': undo puts them back: '+lists(await state(ed)))});
  for(let n=0;n<3;n++){key(ed,'Y',['control']);await pause(200)}
  await until('redone',async()=>lists(await state(ed))===steps[2],4000).catch(async()=>{throw Error(label+': redo moves them again: '+lists(await state(ed)))});
  notes.push(label+' '+Object.entries(angles0).map(([t,a])=>t+' '+a+'°→'+((a+ROTS[from]-ROTS[to]+540)%360-180)+'°').join(', '));
  console.log('OK '+LANG+' '+label+': text, triangle and picture moved, the same on the screen; undo and redo');
 }
 // what the editor shows of each page, as shares of the page
 await deselect(ed).catch(()=>{});
 const shown=[];
 for(let i=0;i<ROTS.length;i++){
  await ed.executeJavaScript(`document.querySelector('.kpdf-sheet[data-index="${i}"]').scrollIntoView({block:'center',inline:'center'}),1`,true);await pause(450);
  const r=await ed.executeJavaScript(`(()=>{const r=document.querySelector('.kpdf-sheet[data-index="${i}"]').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`,true);
  const g=await grab(ed,r),inset=4*g.sx;shown.push({c:colours(g.bmp,g.W,g.H,{x0:inset,y0:inset,x1:g.W-inset,y1:g.H-inset}),W:g.W,H:g.H,css:r});
 }
 const FINAL=path.join(temp,'moved-final.pdf');await save(ed,FINAL,'final');
 if(has('pdftoppm')){
  for(let i=0;i<ROTS.length;i++){
   const base=path.join(temp,'page-'+i);execFileSync('pdftoppm',['-png','-f',String(i+1),'-l',String(i+1),'-scale-to-x',String(shown[i].W),'-scale-to-y','-1','-singlefile',FINAL,base]);
   const img=nativeImage.createFromPath(base+'.png'),{width:W,height:H}=img.getSize();
   if(process.env.KPDF_SHOTS&&i===1)fs.copyFileSync(base+'.png',path.join(process.env.KPDF_SHOTS,'rotated-drag-saved-page2-'+LANG+'.png'));
   assert(Math.abs(W/H-shown[i].W/shown[i].H)<.02,'page '+(i+1)+' is turned as shown ('+W+'x'+H+' vs '+shown[i].W+'x'+shown[i].H+')');
   const inset=4*W/shown[i].css.w,c=colours(img.toBitmap(),W,H,{x0:inset,y0:inset,x1:W-inset,y1:H-inset}),e=shown[i].c;
   if(MOVES.some(m=>m[0]===i)){for(const k of ['red','blue','ink'])assert(c[k].n<10&&e[k].n<10,'page '+(i+1)+' was left empty ('+k+' '+c[k].n+'/'+e[k].n+')');continue}
   for(const k of ['red','blue','ink']){
    assert(c[k].n>30&&e[k].n>30,'page '+(i+1)+': '+k+' drawn ('+c[k].n+' saved, '+e[k].n+' shown)');
    const d={cx:c[k].cx/W-e[k].cx/shown[i].W,cy:c[k].cy/H-e[k].cy/shown[i].H};
    assert(Math.abs(d.cx)<.012&&Math.abs(d.cy)<.012,'page '+(i+1)+': '+k+' saved where it was shown (off by '+[d.cx,d.cy].map(v=>(v*100).toFixed(2)+'%')+')');
    if(k!=='ink')assert(Math.abs(c[k].n/(W*H)-e[k].n/(shown[i].W*shown[i].H))<.002,'page '+(i+1)+': as much '+k);
   }
   assert(c.red.cx<c.blue.cx===e.red.cx<e.blue.cx&&c.red.cy<c.blue.cy===e.red.cy<e.blue.cy,'page '+(i+1)+': the picture faces the same way');
   const reach=k=>[c[k].x0/W-e[k].x0/shown[i].W,c[k].x1/W-e[k].x1/shown[i].W,c[k].y0/H-e[k].y0/shown[i].H,c[k].y1/H-e[k].y1/shown[i].H];
   assert(reach('ink').every(v=>Math.abs(v)<.03),'page '+(i+1)+': the text and the triangle reach as shown '+reach('ink').map(v=>(v*100).toFixed(1)+'%'));
  }
  console.log('OK poppler: every page drawn turned as shown, the moved items where the editor showed them, the pages they left empty');
 }else console.log('SKIP poppler: pdftoppm not installed');
 if(has('pdftotext'))for(const [from,to] of MOVES){
  const words=p=>execFileSync('pdftotext',['-f',String(p+1),'-l',String(p+1),FINAL,'-'],{encoding:'utf8'}).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\s]/g,'');
  assert(words(to).includes(TEXT.replace(/\s/g,'')),'page '+(to+1)+' has the text: '+words(to));assert.equal(words(from),'','page '+(from+1)+' has no text');
 }
 console.log('PASS pdf rotated drag ('+LANG+'): '+notes.join('; '));clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL pdf rotated drag:',e.stack||e.message||e);clearTimeout(deadline);app.exit(1)}})();
