'use strict';
// Live check (owner 2026-12-21, Windows screenshot of the board with the sidebar pinned): with the sidebar pinned
// («دائماً») on either side, nothing of the tab strip or the toolbar (their Home tab, the back arrow, the window buttons)
// shows in the reserved column above the sidebar: every point of that column belongs to the sidebar. Every control of the
// board bar and the minimap lie whole inside the window. The open board wears the legal-switch selected look (no ring, no
// gradient frame) and a selected card has no outer ring (its own edge takes the accent). Arabic and English, both sides,
// at the owner's window size (1900 x 975).
// Run: npm run check:canvas-chrome
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-canvas-chrome-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL canvas chrome deadline');app.exit(1)},150000);
const RING=/(?:^|,\s*)(?:rgba?\([^)]*\)|oklch\([^)]*\)|color\([^)]*\)|\S+)?\s*0px 0px 0px [1-9]/;
const LOOK=`(()=>{const vw=innerWidth,vh=innerHeight,side=document.getElementById('quickSidebar').getBoundingClientRect(),bar=document.querySelector('#kinanCanvas .cv-bar');
 const out=[];
 // the reserved column, from the top of the window to the sidebar's own first button
 for(let y=2;y<Math.min(vh,side.top+60);y+=6)for(const x of [side.left+4,side.left+side.width/2,side.right-4]){const e=document.elementFromPoint(x,y);
  if(!e||!e.closest('#quickSidebar'))out.push(Math.round(x)+','+y+' '+(e?(e.id||e.className||e.tagName):'none'))}
 const outside=[...bar.querySelectorAll('button,[role=tab],.cv-zoom-level'),document.querySelector('#kinanCanvas .cv-minimap')].filter(e=>e&&e.getClientRects().length).map(e=>[e,e.getBoundingClientRect()])
  .filter(([,r])=>r.left<-0.5||r.top<-0.5||r.right>vw+0.5||r.bottom>vh+0.5).map(([e,r])=>(e.dataset.cv||e.className)+' '+Math.round(r.left)+'..'+Math.round(r.right)+' '+Math.round(r.top)+'..'+Math.round(r.bottom));
 const chip=document.querySelector('#kinanCanvas .cv-board.current'),cs=getComputedStyle(chip);
 const probe=document.createElement('i');probe.style.background='var(--km-on-bg)';chip.parentElement.append(probe);const onBg=getComputedStyle(probe).backgroundColor;probe.remove();
 return{column:out.slice(0,6),columnBad:out.length,sideTop:Math.round(side.top),outside,chip:{outline:cs.outlineStyle,shadow:cs.boxShadow,bg:cs.backgroundColor,image:cs.backgroundImage,onBg,weight:cs.fontWeight}}})()`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1900,height:975});await pause(500);
 await js('document.getElementById("kinanSetup")?.remove();1');
 const failures=[];
 for(const lang of ['ar','en'])for(const side of ['right','left']){
  const tag=lang+' pinned '+side;
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js(`pref.sidebarVisible=true;pref.sidebarAutoHide=false;pref.sidebarSide=${JSON.stringify(side)};kex.sync();1`);await until(tag+' sidebar',()=>js(`document.body.dataset.kxSide===${JSON.stringify(side)}&&document.body.classList.contains('kx-sidebar-on')`));await pause(300);
  await js('KinanCanvas.enter();1');await until(tag+' canvas',()=>js('document.body.classList.contains("kinan-canvas-open")&&!!document.querySelector("#kinanCanvas .cv-board.current")'));await pause(900);
  const r=await js(LOOK);
  if(r.columnBad)failures.push(tag+': '+r.columnBad+' points of the reserved column above the sidebar show something else: '+r.column.join(' | '));
  if(r.sideTop!==0)failures.push(tag+': the pinned sidebar starts at '+r.sideTop+'px, not at the top of the window');
  if(r.outside.length)failures.push(tag+': outside the window: '+r.outside.join(' | '));
  const c=r.chip;
  if(c.outline!=='none'||RING.test(c.shadow)||/gradient/.test(c.image))failures.push(tag+': the open board has a ring or frame '+JSON.stringify(c));
  if(c.bg!==c.onBg||Number(c.weight)<600)failures.push(tag+': the open board does not wear the legal-switch selected look '+JSON.stringify(c));
  // a selected card: its own edge takes the accent, no outer ring
  const card=await js(`(()=>{const c=document.querySelector('#kinanCanvas .cv-card');if(!c)return null;const r=c.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  if(card){
   for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:Math.round(card.x),y:Math.round(card.y),button:'left',clickCount:1});
   await pause(500);
   const s=await js(`(()=>{const c=document.querySelector('#kinanCanvas .cv-card.selected');if(!c)return null;const cs=getComputedStyle(c);return{shadow:cs.boxShadow,outline:cs.outlineStyle,edge:cs.borderTopColor}})()`);
   if(!s)failures.push(tag+': a click does not select the card');
   else if(RING.test(s.shadow)||s.outline!=='none')failures.push(tag+': the selected card has an outer ring '+JSON.stringify(s));
  }
  await js('KinanCanvas.leave();1');await until(tag+' closed',()=>js('!document.body.classList.contains("kinan-canvas-open")'));await pause(300);
  console.log('measured '+tag+': '+r.columnBad+' stray points in the column, sidebar top '+r.sideTop+', '+r.outside.length+' outside');
 }
 for(const f of failures)console.log('FAIL '+f);
 assert.deepEqual(failures,[]);
 console.log('PASS canvas chrome runtime: pinned sidebar covers its column from the top (both sides, ar/en), bar and minimap inside the window, the open board in the legal-switch look, selection without rings.');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL canvas chrome',e);clearTimeout(deadline);app.exit(1)}})();
