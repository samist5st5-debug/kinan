'use strict';
// Owner O5 (2026-12-06): «the Home page sidebar shows sharp corners, not rounded like the rest». The sidebar set to
// «عند المرور» (show on hover) slides over Home's rounded card, which then runs to the window edge: the joint was square
// (over a website the bar already carries that corner, check:sidebar-corner). Pinned or revealed, the pixel just inside
// Home's top corner beside the bar must be the bar's colour and the curve must be round, with the Home card's own radius
// (--zen-r-page, which follows Customize › corner shape), in Arabic (bar on the left) and English (bar on the right).
// Run: npm run check:home-sidebar-corner
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-home-sidebar-corner-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL home sidebar corner deadline');app.exit(1)},150000);
async function pixel(x,y){const img=await win.webContents.capturePage(),size=img.getSize(),z=size.width/win.getContentSize()[0],b=img.toBitmap(),i=(Math.round(y*z)*size.width+Math.round(x*z))*4;return{r:b[i+2],g:b[i+1],b:b[i]}} // BGRA
// Home's card is painted pure magenta here, so «Home shows» is easy to tell from the bar.
const magenta=c=>c.r>230&&c.g<30&&c.b>230;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 await until('home',()=>js('!document.getElementById("homeView").hidden'));
 await js(`(()=>{const st=document.createElement('style');st.textContent='#homeView .background,#homeView .home-shade{background:#f0f!important;background-image:none!important;filter:none!important;opacity:1!important}#homeView .background::before,#homeView .background::after,#homeView .home-shade::before,#homeView .home-shade::after{display:none!important}#homeView .hb-main,#homeView .hb-top,#homeView .home-search,#homeView .hb-card{visibility:hidden!important}*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(st);return 1})()`);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  const right=lang==='en';
  for(const mode of ['pinned','hover']){
   await js('pref.sidebarVisible=true;pref.sidebarAutoHide='+(mode==='hover')+';kex.sync();render();1');
   await until(mode+' laid out',()=>js('document.body.classList.contains("kx-sidebar-auto")==='+(mode==='hover')));
   if(mode==='hover'){await js('setSidebarPeek(true);1');await until('peek',()=>js('document.body.classList.contains("kx-sidebar-peek")'))}
   await pause(700);
   const geo=await js(`(()=>{const r=document.getElementById('quickSidebar').getBoundingClientRect(),h=document.querySelector('#homeView .background').getBoundingClientRect();return{top:Math.max(r.top,h.top),left:r.left,right:r.right,r:parseFloat(getComputedStyle(document.querySelector('#homeView .background')).borderTopLeftRadius)||0}})()`);
   const x=Math.round(right?geo.left-2:geo.right+1),y=Math.round(geo.top+1);
   const corner=await pixel(x,y),inside=await pixel(right?x-60:x+60,y+60),hole=await pixel(right?x-(geo.r-2):x+(geo.r-2),y+(geo.r-2));
   assert(magenta(inside),lang+' '+mode+': Home shows beside the bar '+JSON.stringify(inside));
   assert(!magenta(corner),lang+' '+mode+': Home\'s top corner beside the bar is rounded (bar colour there, got Home\'s '+JSON.stringify(corner)+' at '+x+','+y+')');
   assert(magenta(hole),lang+' '+mode+': the corner is a curve of Home\'s radius '+geo.r+'px (Home shows inside it) '+JSON.stringify(hole));
   console.log('ok  ',lang,mode);
   if(mode==='hover'){await js('setSidebarPeek(false);1');await pause(300)}
  }
  await js('pref.sidebarVisible=true;pref.sidebarAutoHide=true;kex.sync();render();1');await pause(400);
  assert.equal(await js('getComputedStyle(document.getElementById("quickSidebar"),"::before").content'),'none',lang+' hidden: no corner is drawn while the bar is hidden');
  await js('pref.sidebarVisible=false;pref.sidebarAutoHide=false;kex.sync();render();1');await pause(300);
 }
 console.log('PASS home sidebar corner runtime');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
