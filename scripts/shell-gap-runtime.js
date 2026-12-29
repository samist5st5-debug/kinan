'use strict';
// Live check (owner, Windows 0.9.167, item 2): a light / yellow flash when going Home and when the tab list expands.
// Recorded frame by frame on Linux (Xvfb + ffmpeg x11grab, golden hour, AR/EN): going Home took the website's view out of
// the window at once, ~8 frames before the shell had drawn Home, so the window's flat background showed over the whole
// page area (and, with the Home button, 5 more frames of white); widening the pinned tab list moved the page edge before
// the shell had drawn the wider rail, so a band of the window's flat background showed beside the rail for those frames.
// What must hold:
//  1. Home (Home tab, Home button) and back: the website's view stays in the window until the shell has drawn Home for at
//     least two frames, then leaves (nothing of the window shows in between); it does not stay longer than ~600 ms.
//  2. While the pinned list glides (kx-vtabs-morph), the shell paints the bars' own wash under the page area too (the page
//     frame's hole is filled), so wherever the page edge runs ahead of the rail the wash shows, not the window. Since
//     2026-12-13 (owner's phone video: a BLACK strip on Windows as the rail opened and the window was resized) the hole is
//     filled whenever the shell lies under the page, at rest too; it is clear only while the shell is raised above the
//     page (a menu or popup over a page must still show the page: checked with the tab menu open).
// Run: npm run check:shell-gap
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-shell-gap-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',uiPreferences:{theme:'light',dashboardLayout:{look:{accent:'goldenHour'}}}}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(30)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL shell gap deadline');app.exit(1)},170000);
async function pixel(x,y){const img=await win.webContents.capturePage(),size=img.getSize(),z=size.width/win.getContentSize()[0],b=img.toBitmap(),i=(Math.round(y*z)*size.width+Math.round(x*z))*4;return{r:b[i+2],g:b[i+1],b:b[i],a:b[i+3]}} // BGRA
(async()=>{try{
 server=http.createServer((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>gap</title><style>html,body{margin:0;height:100%;background:#1f6fd1}</style>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());pref.showHints=false;pref.tabHoverPreview=false;save();1");
 const url='http://127.0.0.1:'+server.address().port+'/';
 // Every removal of a view from the window, main-process wall clock.
 const removed=[];const remove=win.contentView.removeChildView.bind(win.contentView);
 win.contentView.removeChildView=view=>{removed.push({view,at:Date.now()});return remove(view)};
 const siteView=()=>win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&v.webContents.getURL()===url);
 const openSite=async()=>{
  await js('kinan.newTab('+JSON.stringify(url)+');1');
  await until('website',()=>{const wc=webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.getURL()===url&&!w.isLoading());return wc&&siteView()});await pause(500);
 };
 const homeId=async()=>js("browser.tabs.find(t=>t.url==='kinan://home')?.id");
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  for(const how of ['Home tab','Home button']){
   await openSite();
   const view=siteView();assert(view,lang+' '+how+': the website is in the window');
   // Shell frames that already show Home (wall clock of each animation frame).
   await js(`window.__homeFrames=[];(function f(){if(typeof homeActive==='function'&&homeActive()&&document.getElementById('homeView')&&!document.getElementById('homeView').hidden)window.__homeFrames.push(Date.now());if(window.__homeFrames.length<40)window.__hf=requestAnimationFrame(f)})();1`);
   removed.length=0;const asked=Date.now();
   if(how==='Home tab'){const id=await homeId();assert(id!=null,lang+': a Home tab exists');await js('kinan.activate('+JSON.stringify(id)+');1')}
   else await js('kinan.home();1');
   await until(lang+' '+how+': the website view leaves the window',()=>removed.find(r=>r.view===view),3000);
   await pause(300);
   const gone=removed.find(r=>r.view===view).at,frames=JSON.parse(await js('cancelAnimationFrame(window.__hf);JSON.stringify(window.__homeFrames)'));
   const before=frames.filter(t=>t<=gone).length;
   assert(before>=2,lang+' '+how+': the website stays until the shell has drawn Home for two frames (Home frames before it left: '+before+', left '+(gone-asked)+'ms after the switch, first Home frame '+(frames[0]!=null?frames[0]-asked+'ms':'none')+')');
   assert(gone-asked<=700,lang+' '+how+': the website does not stay on screen long after Home is drawn ('+(gone-asked)+'ms)');
   assert(!win.contentView.children.includes(view),lang+' '+how+': the website view is out of the window afterwards');
   console.log('  ok '+lang+' '+how+': website left '+(gone-asked)+'ms after the switch, after '+before+' Home frames');
   // Close the website tab again (it is Home now after the Home button) to keep the strip short.
   await js("(()=>{const t=browser.tabs.filter(t=>t.url!=='kinan://home');for(const x of t)kinan.closeTab(x.id);return 1})()");await pause(400);
  }
  console.log('OK Home without a gap '+lang);
 }
 // 2. The pinned list glide.
 await openSite();
 await js("pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=false;save();kex.appearance();refresh();1");await pause(1200);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(800);
  if(!(await js("document.body.classList.contains('kx-vertical-icons')"))){await js("document.getElementById('vtabsCollapse').click();1");await pause(900)}
  const side=await js('document.body.dataset.vtabsSide');
  const page=siteView().getBounds(),z=win.webContents.getZoomFactor()||1;
  // A point well inside the page, on the rail's side: the wider rail covers it later; the page edge passes over it first.
  const px=side==='right'?(page.x+page.width)/z-60:page.x/z+60,py=page.y/z+page.height/z/2;
  const rest=await pixel(px,py);
  assert(rest.a>=250,lang+': at rest under a website the shell paints the page area too (alpha '+rest.a+'), so a late shell frame never shows black there');
  {const id=await js('browser.activeId'),mx=(page.x+page.width/2)/z,my=(page.y+page.height)/z-40;
   await js('showTabContext('+id+',40,120);1');await until('tab menu raised',async()=>(await pixel(mx,my)).a<20,3000).catch(()=>{});
   const open=await pixel(mx,my);await js('closeTabContext();1');await pause(500);
   assert(open.a<20,lang+': with a menu open over the website the shell is clear in the page area (alpha '+open.a+'), so the page still shows');}
  // Hold the glide on its first frame (the shell's clock is frozen by pausing rAF) to read what the shell paints there.
  await js("window.__raf=window.requestAnimationFrame;window.requestAnimationFrame=()=>0;document.getElementById('vtabsCollapse').click();1");
  await until('glide starts',()=>js("document.body.classList.contains('kx-vtabs-morph')"),3000);await pause(250);
  const mid=await pixel(px,py),bar=await pixel(side==='right'?(page.x+page.width)/z+6:page.x/z-6,py); // the strip beside the page at the same height
  await js("window.requestAnimationFrame=window.__raf;(function k(){if(typeof vtabsMorphRun!=='undefined'&&vtabsMorphRun)vtabsMorphRun.finish(false)})();1");await pause(900);
  assert(mid.a>=250,lang+': while the list glides the shell paints under the page area beside the rail (alpha '+mid.a+'), so a page edge that runs ahead shows the wash, not the window');
  assert(Math.abs(mid.r-bar.r)+Math.abs(mid.g-bar.g)+Math.abs(mid.b-bar.b)<=60,lang+': that paint is the colour beside the page (rgb '+[mid.r,mid.g,mid.b]+' vs beside '+[bar.r,bar.g,bar.b]+')');
  const now=siteView().getBounds(),after=await pixel((now.x+now.width/2)/z,(now.y+now.height/2)/z); // the page's middle (the rail is wider now)
  assert(after.a>=250,lang+': after the glide the shell still paints under the page (alpha '+after.a+')');
  await js("document.getElementById('vtabsCollapse').click();1");await pause(900);
  console.log('OK pinned glide paints the wash '+lang);
 }
 console.log('PASS shell gap runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
