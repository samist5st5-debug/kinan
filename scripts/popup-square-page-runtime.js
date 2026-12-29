'use strict';
// Owner 2026-12-12 (QUEUE #1, image 01-popup-repaint-strip.webp: «شريط فاتح عند فتح نافذة منبثقة فوق صفحة مفتوحة»).
// Opening a popup (here «حفظ سريع في المفضلة», tab search, the main menu) over a page with translucent cards (backdrop-filter)
// left a light vertical band on the page. The owner's diagnosis: KINAN rounds the page's corners (the page view's
// setBorderRadius), and while the shell is raised for a popup only part of the page repaints, and those translucent cards
// repaint that part against the wrong backdrop. The owner's fix: while the shell is above the page, the page is square
// and the shell's frame (ui/app-events.js applyPageFrame, then drawn ABOVE the page) draws the rounded corners.
// This check, in Arabic and English, at rest / popup open / popup closed:
//  - at rest the page view is rounded (radius r) and the frame's hole is r+2 (page-corner-seal, the frame is under it);
//  - while a popup is open the page view's radius is 0, its bounds do not move, the shell is above it and the frame's
//    hole is exactly r (above the page it is the visible corner, the same curve the page had);
//  - after it closes the page is rounded again and the hole is r+2.
// The band itself is read off the screen (desktopCapturer; a window source, or the whole screen cut to the window): with
// the quick-bookmark popup open, the page outside the popup and its shadow must look as it did at rest. Under xvfb the
// old code drew the band (2636 pixels 5+ levels lighter, evidence/popup-before), the new code 2. Where the screen cannot
// be read the check says so and keeps to the layout rules. KINAN_POPUP_DSF=1.25/1.5 for other scalings;
// KINAN_POPUP_SHOTS=dir keeps the screen shots (at rest / popup open). The owner's Windows PC is still the final word.
// Run: npm run check:popup-square-page
const {app,BrowserWindow,webContents,desktopCapturer}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popup-square-page-'));
app.setPath('userData',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
if(process.env.KINAN_POPUP_DSF)app.commandLine.appendSwitch('force-device-scale-factor',process.env.KINAN_POPUP_DSF);
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const SHOTS=process.env.KINAN_POPUP_SHOTS||'';
// A page like the owner's: a soft gradient with translucent cards (backdrop-filter) down its left side.
const PAGE='<!doctype html><meta charset=utf-8><title>surface</title><style>html,body{margin:0;min-height:100%}'+
 'body{background:linear-gradient(160deg,#9fb6d8,#dfe7f1 60%,#b9c9de);font:16px sans-serif;min-height:100vh}'+
 '.card{width:380px;height:150px;margin:16px;border-radius:24px;background:rgba(255,255,255,.35);backdrop-filter:blur(18px) saturate(1.4);box-shadow:0 2px 12px rgba(0,0,0,.08)}</style>'+
 '<div class=card></div><div class=card></div><div class=card></div><div class=card></div><div class=card></div>';
let win,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL popup square page deadline');app.exit(1)},150000);
const HOLE=`(()=>{const f=document.querySelector('body>.kx-page-frame:not([hidden])');if(!f)return null;const cs=getComputedStyle(f);
 return {left:parseFloat(cs.borderLeftWidth),top:parseFloat(cs.borderTopWidth),tl:cs.borderTopLeftRadius,r:parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--page-frame-r'))||0}})()`;
// The hole's own radius: the frame's outer radius less the border it rounds around (applyPageFrame: ri+l / ri+t).
const holeRadius=h=>{const [a]=String(h.tl).split(' ').map(parseFloat);return Math.round((a-h.left)*10)/10};
async function screen(name){
 try{
  const [W,H]=win.getContentSize(),sources=await desktopCapturer.getSources({types:['window'],thumbnailSize:{width:W,height:H}});
  let image=(sources.find(s=>s.id===win.getMediaSourceId())||sources.find(s=>/KINAN|كنان/i.test(s.name)))?.thumbnail;
  // No window list (a display without a window manager): the whole screen, cut to the window.
  if(!image||image.isEmpty()){
   const {screen}=require('electron'),d=screen.getPrimaryDisplay(),b=win.getContentBounds();
   const all=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:d.size.width,height:d.size.height}});
   if(all[0]&&!all[0].thumbnail.isEmpty())image=all[0].thumbnail.crop({x:b.x,y:b.y,width:Math.min(b.width,d.size.width-b.x),height:Math.min(b.height,d.size.height-b.y)});
  }
  if(image&&!image.isEmpty()){if(SHOTS){fs.mkdirSync(SHOTS,{recursive:true});fs.writeFileSync(path.join(SHOTS,'popup-square-page-'+name+'.png'),image.toPNG())}return image}
  console.log('INFO no screen shot for '+name+' (desktopCapturer gave nothing)');
 }catch(e){console.log('INFO screen shot failed: '+e.message)}
 return null;
}
// The band itself, where the screen can be read: the page as the screen shows it with the popup open against the same
// page at rest, outside the popup and its shadow (MARGIN). The band was a lighter rectangle on the translucent cards around the
// popup (evidence/popup-before), up to 10 levels lighter with sharp edges; the popup's own shadow changes the page by
// at most 3 levels. Answers how many pixels changed by 5 levels or more.
const MARGIN=20; // the popup's shadow reaches about 16px
function bandPixels(rest,open,box,pageTop,scale){
 const a=rest.toBitmap(),b=open.toBitmap(),{width:W,height:H}=rest.getSize();
 if(open.getSize().width!==W||open.getSize().height!==H)return null;
 const x0=Math.floor((box.x-MARGIN)*scale),x1=Math.ceil((box.x+box.width+MARGIN)*scale),y0=Math.floor((box.y-MARGIN)*scale),y1=Math.ceil((box.y+box.height+MARGIN)*scale);
 let n=0;
 for(let y=Math.ceil(pageTop*scale);y<H;y++)for(let x=0;x<W-24*scale;x++){ // the page's scroll bar (right) is left out
  if(x>=x0&&x<x1&&y>=y0&&y<y1)continue;
  const i=(y*W+x)*4;if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>=5)n++;
 }
 return n;
}
(async()=>{try{
 server=http.createServer((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(PAGE)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 const url='http://127.0.0.1:'+server.address().port+'/';
 await js('kinan.newTab('+JSON.stringify(url)+');1');
 let page=null;
 await until('website',()=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===url);page=wc&&win.contentView.children.find(v=>v.webContents===wc);return wc&&!wc.isLoading()&&!!page});
 const raised=()=>{const kids=win.contentView.children;return kids.indexOf(kids.find(v=>v.webContents===win.webContents))>kids.indexOf(page)};
 const POPUPS=[
  ['quick bookmark','quickBookmarkDialog()',`document.querySelector('#dialogRoot [data-close-dialog]')?.click()`,`!!document.querySelector('#dialogRoot .modal')&&!document.getElementById('dialogRoot').hidden`],
  ['tab search','openTabOverflow()','closeTabOverflow()',`!document.getElementById('tabOverflowMenu').hidden`],
  ['main menu',`document.getElementById('mainmenu').click()`,'hideMenu()',`!document.getElementById('menu').hidden`]];
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(900);
  for(const [name,open,close,shown] of POPUPS){
   const label=lang+' '+name;
   await until(label+': at rest, rounded',()=>!raised()&&page.kinanRadius>0,4000);
   const r=page.kinanRadius,bounds=JSON.stringify(page.getBounds());
   let hole=await js(HOLE);assert(hole,label+': the page frame is drawn');
   await until(label+': at rest the hole is r+2',async()=>{hole=await js(HOLE);return Math.abs(holeRadius(hole)-(hole.r+2))<=0.6},3000).catch(()=>{});
   assert(Math.abs(holeRadius(hole)-(hole.r+2))<=0.6,label+': at rest the frame (under the page) curves 2px wider than the page (r+2), got '+holeRadius(hole)+' for r='+hole.r);
   const restShot=lang==='ar'&&name==='quick bookmark'?await screen('rest'):null;
   await js(open+';1');await until(label+' open',()=>js(shown));await until(label+': shell raised',()=>raised(),3000);
   await until(label+': page square while the popup is open',()=>page.kinanRadius===0,3000).catch(()=>{});
   if(restShot){
    await pause(400);const openShot=await screen('open');
    const box=await js(`(()=>{const r=document.querySelector('#dialogRoot .modal').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
    const zoom=win.webContents.getZoomFactor()||1,scale=1; // both screen shots are asked for in window (DIP) pixels
    const z={x:box.x*zoom,y:box.y*zoom,width:box.width*zoom,height:box.height*zoom},band=openShot?bandPixels(restShot,openShot,z,page.getBounds().y,scale):null;
    console.log('INFO '+label+': page pixels changed by the popup outside it and its shadow: '+band);
    if(band!==null)assert(band<=40,label+': no light band on the page around the popup ('+band+' pixels changed by 5+ levels outside the popup)');
   }
   assert.equal(page.kinanRadius,0,label+': while the popup is open the page view is square (radius 0), not '+page.kinanRadius);
   assert.equal(JSON.stringify(page.getBounds()),bounds,label+': the page does not move');
   await until(label+': frame draws the corners',async()=>{hole=await js(HOLE);return !!hole&&Math.abs(holeRadius(hole)-hole.r)<=0.6},3000).catch(()=>{});
   assert(hole&&Math.abs(holeRadius(hole)-hole.r)<=0.6&&hole.r>=4,label+': above the page the frame\'s hole is the page\'s own radius r, got '+(hole&&holeRadius(hole))+' for r='+(hole&&hole.r));
   await js(close+';1');await until(label+' closed',async()=>!(await js(shown)));
   await until(label+': rounded again',()=>!raised()&&page.kinanRadius===r,3000).catch(()=>{});
   assert.equal(page.kinanRadius,r,label+': after it closes the page is rounded again');
   await until(label+': hole back to r+2',async()=>{hole=await js(HOLE);return Math.abs(holeRadius(hole)-(hole.r+2))<=0.6},3000).catch(()=>{});
   assert(Math.abs(holeRadius(hole)-(hole.r+2))<=0.6,label+': after it closes the frame is r+2 again');
   console.log('OK '+label+': square page under the raised shell, frame draws the corners, rounded again after');
  }
 }
 console.log('PASS popup square page runtime (Windows 100/125/150% still to be seen by the owner)');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
