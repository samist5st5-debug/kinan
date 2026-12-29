'use strict';
// Live check (owner, Windows 0.9.166, bug 11): Customize › Sidebar «عند المرور» (show on hover). Over a website the revealed
// sidebar must meet the page with the same rounded inner corner as the pinned («دائماً») sidebar. Pinned, the page is laid
// out beside the bar and its own top corner is rounded; on hover the bar slides over a page that runs to the window edge,
// so the joint was square. The pixel just inside the page's top corner, beside the bar, must be the bar's colour in both
// modes (the page here is pure magenta), in Arabic (bar on the left) and English (bar on the right).
// Run: npm run check:sidebar-corner
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-sidebar-corner-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL sidebar corner deadline');app.exit(1)},150000);
// The shell is a transparent view over (hover) or under (pinned) the website's own view; a capture of the shell gives its
// alpha: where it is clear the page shows, where it is opaque the shell's paint (the bar's wash) shows.
async function pixel(x,y){const img=await win.webContents.capturePage(),size=img.getSize(),z=size.width/win.getContentSize()[0],b=img.toBitmap(),i=(Math.round(y*z)*size.width+Math.round(x*z))*4;return{r:b[i+2],g:b[i+1],b:b[i],a:b[i+3]}} // BGRA
const magenta=c=>c.a<40;
(async()=>{try{
 server=http.createServer((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>corner</title><style>html,body{margin:0;height:100%;background:#f0f}</style>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 const url='http://127.0.0.1:'+server.address().port+'/';
 await js('kinan.newTab('+JSON.stringify(url)+');1');
 await until('website',()=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===url);return wc&&!wc.isLoading()&&win.contentView.children.some(v=>v.webContents===wc)});
 await pause(400);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  const right=lang==='en';
  const results={};
  for(const mode of ['pinned','hover']){
   await js('pref.sidebarVisible=true;pref.sidebarAutoHide='+(mode==='hover')+';kex.sync();render();1');
   await until(mode+' laid out',()=>js('document.body.classList.contains("kx-sidebar-auto")==='+(mode==='hover')));
   await pause(700);
   // Revealed over a website, the bar is shown by the side-peek view from the shell's own picture of it (electron/
   // side-peek-view.js; the shell is never raised for it): the shell's pixels below are that picture.
   if(mode==='hover'){await js('setSidebarPeek(true);1');await until('peek',()=>js('document.body.classList.contains("kx-sidebar-ghost")'));
    await until('side-peek view on screen',()=>win.contentView.children.some(v=>/\/ui\/side-peek\.html$/.test(v.webContents.getURL())&&v.getVisible?.()!==false&&v.getBounds().width>8&&v.getBounds().x<win.getContentSize()[0]-2));await pause(600)}
   const geo=await js(`(()=>{const r=document.getElementById('quickSidebar').getBoundingClientRect();return{top:r.top,left:r.left,right:r.right,z:devicePixelRatio}})()`);
   // Just inside the page, 1 px beside the bar's inner edge and 1 px under the bar's top (the page's top edge).
   const x=Math.round(right?geo.left-2:geo.right+1),y=Math.round(geo.top+1);
   const corner=await pixel(x,y),inside=await pixel(right?x-40:x+40,y+40);
   // Pinned, the shell lies under the page and since 2026-12-13 paints under it too (zen-sheet.css html.kx-shell-under):
   // the website shows there because its view covers the point and lies above the shell.
   if(mode==='pinned'){const kids=win.contentView.children,pv=kids.find(v=>v.webContents&&v.webContents.getURL()===url),b=pv&&pv.getBounds(),zz=win.webContents.getZoomFactor()||1,X=(right?x-40:x+40)*zz,Y=(y+40)*zz;
    assert(b&&X>=b.x&&X<b.x+b.width&&Y>=b.y&&Y<b.y+b.height&&kids.indexOf(pv)>kids.findIndex(v=>v.webContents===win.webContents),lang+' pinned: the website shows beside the bar (its view covers the point, above the shell)')}
   else assert(magenta(inside),lang+' '+mode+': the website shows beside the bar (shell pixel '+JSON.stringify(inside)+')');
   results[mode]=corner;
   // The corner is a curve, not a square over the page: near the curve's centre the page still shows.
   const r=await js('parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--page-frame-r"))||0');
   if(mode==='hover'){assert(r>=4,lang+' the page radius reaches the shell ('+r+')');
    const hole=await pixel(right?x-(r-3):x+(r-3),y+(r-3));assert(magenta(hole),lang+' hover: the corner is round (the page shows inside the curve) '+JSON.stringify(hole))}
   console.log('INFO',lang,mode,'corner pixel',JSON.stringify(corner),'at',x,y);
   if(mode==='hover'){await js('setSidebarPeek(false);1');await pause(500)}
  }
  assert(!magenta(results.pinned),lang+' pinned: the page corner beside the bar is rounded (bar colour, not the page)');
  assert(!magenta(results.hover),lang+' hover: the revealed bar meets the page with the same rounded corner as pinned (got the page colour '+JSON.stringify(results.hover)+')');
  // While the bar is hidden, nothing is drawn over the page at the window edge.
  await js('pref.sidebarAutoHide=true;kex.sync();render();1');await pause(500);
  assert.equal(await js('getComputedStyle(document.getElementById("quickSidebar"),"::before").content'),'none',lang+' hidden: no corner is drawn while the bar is hidden');
  await js('pref.sidebarVisible=false;pref.sidebarAutoHide=false;kex.sync();render();1');await pause(300);
  console.log('OK sidebar corner '+lang);
 }
 console.log('PASS sidebar corner runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
