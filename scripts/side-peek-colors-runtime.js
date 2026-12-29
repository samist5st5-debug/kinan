'use strict';
// Live check (owner 2026-12-09: «no unwanted colours»). The side-peek view (electron/side-peek-view.js) shows a picture of
// the sidebar's buttons in their hover look, made by sidePeekHot (ui/app-events.js: a twin of every :hover rule) rather
// than by a real pointer. That look must be exactly the real :hover look: for every button, in light and dark, Arabic and English, the
// background, the icon's colour and its tone under kx-sidebar-hot equal those under a real :hover (forced through the
// DevTools protocol), and at rest nothing changes.
// Run: npm run check:side-peek-colors
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-side-peek-colors-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL side peek colors deadline');app.exit(1)},120000);
// Let CSS transitions finish, then compare rendered sRGB components, not CSS colour syntax.
async function readLook(key){
 const b=document.querySelector('#quickSidebar [data-kx-sidebar="'+key+'"]'),i=b.querySelector('.ki')||b.querySelector('svg')||b;
 const ctx=new OffscreenCanvas(1,1).getContext('2d',{colorSpace:'srgb',willReadFrequently:true});
 const rgba=color=>{
  if(!CSS.supports('color',color))throw Error('Invalid colour: '+color);
  ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
  return [...ctx.getImageData(0,0,1,1).data];
 };
 for(;;){
  await new Promise(requestAnimationFrame);
  const running=b.getAnimations({subtree:true}).filter(a=>a instanceof CSSTransition&&a.playState==='running');
  if(!running.length)break;
  await Promise.allSettled(running.map(a=>a.finished));
 }
 const cs=getComputedStyle(b),ci=getComputedStyle(i),colors=[];
 const shadow=cs.boxShadow.replace(/(?:rgba?|color|oklch|oklab|lch|lab)\([^()]*\)/gi,c=>{colors.push(...rgba(c));return '#'});
 return {colors:[...rgba(cs.backgroundColor),...rgba(cs.color),...rgba(ci.color),...colors],shadow,tone:ci.getPropertyValue('--ki-tone').trim(),opacity:ci.opacity};
}
const LOOK=key=>'('+readLook+')('+JSON.stringify(key)+')';
const sameLook=(a,b)=>a.shadow===b.shadow&&a.tone===b.tone&&a.opacity===b.opacity&&a.colors.length===b.colors.length&&a.colors.every((v,k)=>Math.abs(v-b.colors[k])<=1);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 const dbg=win.webContents.debugger;dbg.attach('1.3');await dbg.sendCommand('DOM.enable');await dbg.sendCommand('CSS.enable');
 await js('pref.sidebarVisible=true;pref.sidebarAutoHide=false;kex.sync();render();1');await pause(500);
 const keys=await js(`[...document.querySelectorAll('#quickSidebar [data-kx-sidebar]')].map(b=>b.dataset.kxSidebar)`);
 assert(keys.length>=5,'sidebar buttons');
 let checked=0;
 for(const lang of ['ar','en'])for(const theme of ['light','dark']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('pref.theme='+JSON.stringify(theme)+';applyTheme();render();1');await pause(500);
  const {root}=await dbg.sendCommand('DOM.getDocument',{depth:-1});
  for(const key of keys){
   const rest=await js(LOOK(key));
   const {nodeId}=await dbg.sendCommand('DOM.querySelector',{nodeId:root.nodeId,selector:'#quickSidebar [data-kx-sidebar="'+key+'"]'});
   await dbg.sendCommand('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:['hover']});
   const real=await js(LOOK(key));
   await dbg.sendCommand('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
   await js('sidePeekHot(true)');
   const hot=await js(LOOK(key));
   await js('sidePeekHot(false)');
   if(!sameLook(hot,real))console.log('DIFF',key,'\n real',real,'\n hot ',hot);assert(sameLook(hot,real),lang+' '+theme+' '+key+': the pictured hover look is the real hover look');
   assert(sameLook(await js(LOOK(key)),rest),lang+' '+theme+' '+key+': back at rest');
   checked++;
  }
  console.log('OK side peek colors '+lang+' '+theme);
 }
 console.log('PASS side peek colors runtime ('+checked+' buttons)');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
