'use strict';
// The picture editor after the folded tools panel (owner 2026-12-13, «review the editor again and fix what's in it»):
// - in a short window (1280x720, a 1080p screen at 150%, and 1280x660 with the taskbar) the zoom footer is whole inside
//   the panel and the rail's last control can be reached; before, the stage's floor (100vh - 220px) was taller than
//   the window allowed and the panel's edge cut the footer and the rail's colour off;
// - no rail tool spills out of the rail over the stage and the footer (it scrolls; the shapes menu is placed beside it);
// - the picture is focused on opening without the keyboard focus ring (before: a 2px accent frame round the picture);
// - the export size line has no Latin in Arabic (before: «الحجم: 5.1 KB ← 23 KB», read out of order);
// - every row of the named tiles is one height (before: the row with «تغيير المقاس» on two lines was 3px taller).
// Real Electron, Arabic and English. Run: npm run check:picture-panel-fit (xvfb-run -a … on Linux).
const {app,BrowserWindow,dialog,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-picture-panel-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});dialog.showSaveDialog=async()=>({canceled:true});dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,400)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const deadline=setTimeout(()=>{console.error('FAIL picture panel fit: deadline');app.exit(1)},240000);
async function openPicture(){
 await js('KinanEditor.state().open?KinanEditor.close():0');await pause(200);
 const W=1600,H=1000,b=Buffer.alloc(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;const c=((x>>6)+(y>>6))&1;b[i]=c?230:60;b[i+1]=c?200:120;b[i+2]=c?150:200;b[i+3]=255}
 win.webContents.send('kinan:open-image-editor',{dataUrl:nativeImage.createFromBitmap(b,{width:W,height:H}).toDataURL(),name:'fit.png'});
 await until('picture editor',()=>js('KinanEditor.state().open&&KinanEditor.state().width>0'),15000);await pause(500);
}
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  for(const [w,h] of [[1280,720],[1280,660]]){
   win.setContentSize(w,h);await pause(400);await openPicture();
   await row(lang+' '+w+'x'+h+': the zoom footer is whole inside the panel and the rail ends inside the work area',async()=>{
    const r=await js(`(()=>{const L=document.querySelector('#captureEditor'),box=e=>{const r=e.getBoundingClientRect();return {t:Math.round(r.top),b:Math.round(r.bottom),h:Math.round(r.height)}};
     const p=box(L.querySelector('.capture-editor-panel')),f=box(L.querySelector('.capture-editor-foot')),y=box(L.querySelector('.capture-editor-body')),rail=box(document.querySelector('#captureEditorRail')),l=box(L);
     const fit=document.querySelector('#captureEditorZoomFit').getBoundingClientRect(),hit=document.elementFromPoint(fit.left+fit.width/2,fit.top+fit.height/2);
     return {p,f,y,rail,l,hit:!!hit&&!!hit.closest('#captureEditorZoomFit')}})()`);
    must(r.p.b<=r.l.b,'the panel runs past the window: panel bottom '+r.p.b+', room '+r.l.b);
    must(r.f.b<=r.p.b&&r.f.h>=34,'the footer is cut: footer '+r.f.t+'–'+r.f.b+' in a panel ending at '+r.p.b);
    must(r.hit,'«fit» in the footer cannot be pressed (something else is under it)');
    must(r.rail.b<=r.y.b,'the rail ends under the panel edge: rail bottom '+r.rail.b+', work area bottom '+r.y.b);
    return 'panel '+r.p.t+'–'+r.p.b+', footer '+r.f.h+'px, rail to '+r.rail.b+' of '+r.y.b;
   });
   await row(lang+' '+w+'x'+h+': no rail tool spills out of the rail, the last one is reached by scrolling it, and the shapes menu opens whole beside it',async()=>{
    const r=await js(`(()=>{const rail=document.querySelector('#captureEditorRail'),rb=rail.getBoundingClientRect();
     const spill=[...rail.querySelectorAll('button')].filter(b=>b.getClientRects().length&&!b.closest('[hidden]')).map(b=>[b.id||b.className,b.getBoundingClientRect()]).filter(([,x])=>x.bottom>rb.bottom+1&&getComputedStyle(rail).overflowY==='visible').map(([n])=>n);
     const dot=document.querySelector('#captureEditorRailColour');dot.scrollIntoView({block:'nearest'});const d=dot.getBoundingClientRect(),hit=document.elementFromPoint(d.left+d.width/2,d.top+d.height/2);
     rail.scrollTop=0;return {spill,dot:!!hit&&!!hit.closest('#captureEditorRailColour'),over:rail.scrollHeight>rail.clientHeight}})()`);
    must(!r.spill.length,'rail tools drawn outside the rail: '+r.spill.join(', '));
    must(r.dot,'the rail\'s colour cannot be reached');
    await js(`document.querySelector('#captureEditorShapes').click()`);await pause(200);
    const m=await js(`(()=>{const menu=document.querySelector('#captureEditorShapeMenu');if(!menu||menu.hidden)return null;const a=menu.getBoundingClientRect(),rail=document.querySelector('#captureEditorRail').getBoundingClientRect();
     const first=menu.querySelector('button'),f=first.getBoundingClientRect(),hit=document.elementFromPoint(f.left+f.width/2,f.top+f.height/2);
     return {l:Math.round(a.left),r:Math.round(a.right),t:Math.round(a.top),b:Math.round(a.bottom),rl:Math.round(rail.left),rr:Math.round(rail.right),hit:!!hit&&hit.closest('button')===first,iw:innerWidth,ih:innerHeight}})()`);
    await js(`document.querySelector('#captureEditorShapes').click()`);await pause(100);
    must(m,'the shapes menu did not open');
    must(m.l>=0&&m.r<=m.iw&&m.t>=0&&m.b<=m.ih,'the shapes menu is off the screen: '+JSON.stringify(m));
    must(m.r<=m.rl||m.l>=m.rr,'the shapes menu covers the rail: '+JSON.stringify(m));
    must(m.hit,'the first shape cannot be pressed');
    return (r.over?'rail scrolls':'rail fits')+', menu '+m.l+'–'+m.r;
   });
  }
  win.setContentSize(1440,900);await pause(400);await openPicture();
  await row(lang+': the picture takes the keys on opening without a focus ring round it',async()=>{
   const r=await js(`(()=>{const c=document.querySelector('#captureEditorCanvas');return {active:document.activeElement===c,ring:c.matches(':focus-visible'),outline:getComputedStyle(c).outlineStyle}})()`);
   must(r.active,'the picture is not focused on opening');must(!r.ring&&r.outline==='none','a focus ring is drawn round the picture on opening ('+r.outline+')');return 'focused, no ring';
  });
  await row(lang+': the export size line is in the interface language',async()=>{
   const text=await until('size line',()=>js(`document.querySelector('#captureEditorSize')?.textContent.trim()||''`),8000);
   if(lang==='ar')must(!/[A-Za-z]/.test(text),'Latin in the Arabic size line: «'+text+'»');else must(/\b(B|KB|MB)\b/.test(text),'no unit in «'+text+'»');
   return text;
  });
  await row(lang+': every row of the named tiles is one height',async()=>{
   const hs=await js(`(()=>{const out=[];for(const g of document.querySelectorAll('#captureEditor .kx-tiles')){if(!g.getClientRects().length)continue;for(const t of g.children)if(t.getClientRects().length)out.push(Math.round(t.getBoundingClientRect().height))}return out})()`);
   must(hs.length>=6,'only '+hs.length+' tiles shown');must(Math.max(...hs)-Math.min(...hs)<=1,'tile heights differ: '+hs.join(', '));return hs.join(', ');
  });
 }
 await js('KinanEditor.close()');
 const bad=rows.filter(r=>!r.ok);
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name+(r.note?' — '+r.note:''));
 console.log((bad.length?'FAIL':'PASS')+' picture panel fit: '+(rows.length-bad.length)+'/'+rows.length);
 clearTimeout(deadline);app.exit(bad.length?1:0);
}catch(error){console.error('FAIL picture panel fit: '+(error&&error.stack||error));app.exit(1)}})();
