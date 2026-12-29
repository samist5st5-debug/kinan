'use strict';
// Live check (owner 2026-12-09: «the edges are not whole, there is a white dot»). Over a website the shell lies UNDER the
// page view and paints the bars' wash around it (.kx-page-frame, ui/app-events.js applyPageFrame) with a rounded hole of
// the page's own radius. The page view cuts its corners with Chromium's own anti-aliasing and the frame cut its hole with
// CSS anti-aliasing on the same curve: where both edges were part-clear (the half-covered pixels of the arc), the window's
// own background (near white) showed through both, as a light dot at each rounded corner, clearest at 125% / 150%.
// The frame must be solid under the whole arc: every shell pixel inside the corner square that is on or outside the
// page's curve (anti-aliasing band included) is fully opaque, while the page's inner area stays clear. Checked at 125%
// (KINAN_SEAL_DSF=1.5 for 150%) in Arabic and English, with the horizontal strip and with the vertical tab list (the corner beside the list).
// Run: npm run check:page-corner-seal
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-corner-seal-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');app.commandLine.appendSwitch('force-device-scale-factor',process.env.KINAN_SEAL_DSF||'1.25');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL page corner seal deadline');app.exit(1)},150000);
(async()=>{try{
 server=http.createServer((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>seal</title><style>html,body{margin:0;height:100%;background:#f0f}</style>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 const url='http://127.0.0.1:'+server.address().port+'/';
 await js('kinan.newTab('+JSON.stringify(url)+');1');
 let page=null;
 await until('website',()=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===url);page=wc&&win.contentView.children.find(v=>v.webContents===wc);return wc&&!wc.isLoading()&&!!page});
 for(const lang of ['ar','en'])for(const layout of ['strip','vertical']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('pref.verticalTabs='+(layout==='vertical')+';pref.verticalTabsIcons=false;kex.sync();render();1');await pause(1200);
  const kids=win.contentView.children;assert(kids.indexOf(win.contentView.children.find(v=>v.webContents===win.webContents))<kids.indexOf(page),lang+' '+layout+': the shell lies under the page at rest');
  const zoom=win.webContents.getZoomFactor()||1,b=page.getBounds(),box={x:b.x/zoom,y:b.y/zoom,w:b.width/zoom};
  // The frame main sent last (a layout change sends a new one): read the radius once it has held for a moment.
  const radius=()=>js('parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--page-frame-r"))||0');
  let r=await radius();for(let i=0;i<40;i++){await pause(150);const next=await radius();if(next===r&&r>=4)break;r=next}
  if(process.env.KINAN_SEAL_DEBUG)console.log('DEBUG',await js('JSON.stringify({bg:getComputedStyle(document.querySelector("body>.kx-page-frame")).backgroundColor,img:getComputedStyle(document.querySelector("body>.kx-page-frame")).backgroundImage.slice(0,300),br:getComputedStyle(document.querySelector("body>.kx-page-frame")).borderTopLeftRadius,frames:[...document.querySelectorAll("body>.kx-page-frame")].map(e=>e.style.cssText)})'),JSON.stringify(b));
  assert(r>=4,lang+' '+layout+': the page has a rounded corner ('+r+')');
  const img=await win.webContents.capturePage(),size=img.getSize(),dsf=size.width/win.getContentSize()[0],bmp=img.toBitmap();
  const alpha=(X,Y)=>bmp[(Y*size.width+X)*4+3];
  const leaks=[];let clearInside=0;
  // In device pixels, the way the window draws the page: its edges land on whole device pixels (the view's bounds are
  // rounded to the screen's grid) and its corner radius is r device-scaled.
  const L=Math.round(box.x*dsf),R=Math.round((box.x+box.w)*dsf),T=Math.round(box.y*dsf),rd=r*dsf;
  for(const corner of ['left','right']){
   const cx=corner==='left'?L+rd:R-rd,cy=T+rd;
   const x0=corner==='left'?L:Math.floor(R-rd),x1=corner==='left'?Math.ceil(L+rd):R;
   for(let Y=T;Y<Math.ceil(T+rd);Y++)for(let X=x0;X<x1;X++){
    const px=X+.5,py=Y+.5;
    const outward=corner==='left'?px<=cx:px>=cx;if(!outward||py>cy)continue;
    const d=Math.hypot(px-cx,py-cy);
    // What shows of the window here: the part of the pixel the page's curve leaves open (its anti-aliased cover, one
    // device pixel wide, centred on the curve) times the part the frame leaves open. Up to 6% is below what an eye sees
    // on a light edge; a part-clear frame on the curve itself let about half the window's white through.
    const page=Math.max(0,Math.min(1,rd-d+.5)),leak=(1-alpha(X,Y)/255)*(1-page);
    if(leak>.06)leaks.push(corner+'@'+X+','+Y+' a='+alpha(X,Y)+' d='+(d/dsf).toFixed(2)+' leak='+leak.toFixed(2));
    if(d<rd-2.5*dsf&&alpha(X,Y)===0)clearInside++;
   }
  }
  if(leaks.length)console.log('LEAKS',leaks.slice(0,12).join(' ; '),JSON.stringify(box));
  assert.deepEqual(leaks,[],lang+' '+layout+': the frame is solid under the whole rounded corner (no part-clear pixel for the window to show through) r='+r);
  // Since 2026-12-13 (owner's phone video: black strips on Windows where a late shell frame was clear) the shell paints
  // under the page at rest too (zen-sheet.css html.kx-shell-under); the page lies above it (asserted above) and shows.
  assert.equal(clearInside,0,lang+' '+layout+': at rest the shell paints under the page\'s corner as well');
  console.log('OK page corner seal '+lang+' '+layout);
 }
 console.log('PASS page corner seal runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
