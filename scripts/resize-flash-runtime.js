'use strict';
// Live check (Electron): no band of colour when the window is maximized / restored / minimized / resized, or when the
// browser zoom changes (owner 2026-12-06). A website sits in its own view under the shell; the main process places that
// view itself at once on every window resize (view-layout.js resizeView) and the shell reports its own layout a moment
// later (the «bounds» IPC). Root cause: resizeView turned the shell's CSS geometry into window pixels with
// contentWidth / the LAST REPORTED viewport width. Right after a resize the content width is new but the viewport width
// is still the old one, so the factor was wrong (1920/1280 = 1.5 on maximize): the page was placed with a header 1.5×
// too tall and a rail 1.5× too wide, uncovering a band of the window's own background between the toolbar and the page
// until the shell's next report moved it back (restore: the page slid under the toolbar). A zoom change was the same in
// reverse: the shell re-laid out at the new factor while the page kept its old place until the report.
// The check samples the page view's bounds every millisecond through each change, in Arabic and English, vertical tabs
// on and off: every placement after the change must be the settled one (header, side, rail), never a mis-scaled one.
// Run: npm run check:resize-flash
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-resize-flash-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><meta charset="utf-8"><title>Site</title><body style="background:#fff">site</body>')}).listen(0,'127.0.0.1');
require('../electron/main.js');
const ZOOM=require('../electron/browser-zoom.js');
let win;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(40)}throw Error('Timeout: '+label)}
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const pageView=()=>win.contentView.children.find(v=>{try{return /^http:\/\/127\.0\.0\.1:\d+\/site/.test(v.webContents.getURL())}catch{return false}});
const B=()=>{const v=pageView();return v?v.getBounds():null};
const same=(a,b,tol=1)=>a&&b&&['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<=tol);
// Run a change and record every distinct page placement until it settles (no new value for 700ms, at most 4s).
async function trace(change){
 const seen=[];let last=JSON.stringify(B()),stamp=Date.now();seen.push(JSON.parse(last));
 const timer=setInterval(()=>{const now=JSON.stringify(B());if(now!==last){last=now;stamp=Date.now();seen.push(JSON.parse(now))}},1);
 await change();
 const start=Date.now();while(Date.now()-stamp<700&&Date.now()-start<4000)await pause(20);
 clearInterval(timer);await pause(50);return{seen,final:B()};
}
// The page's distance from the window's edges that do not move with the size: top (header) and the start/rail side.
function judge(tag,{seen,final},{size}={}){
 check(!!final,`${tag}: the page view is there`);if(!final)return;
 const after=seen.slice(1);
 const bad=after.filter(b=>Math.abs(b.y-final.y)>1||(Math.abs(b.x-final.x)>1));
 check(!bad.length,`${tag}: every placement during the change keeps the settled header and side (final ${JSON.stringify(final)}; off: ${bad.slice(0,3).map(b=>JSON.stringify(b)).join(' ')})`);
 // the settled page reaches the window's far edges (it may run under the bottom edge by the page frame's radius, by design)
 if(size){const [w,h]=win.getContentSize();check(final.x+final.width<=w+1&&final.y+final.height>=h-1&&final.y+final.height<=h+24,`${tag}: the page reaches the window's bottom (${JSON.stringify(final)} in ${w}×${h})`)}
}
app.whenReady().then(async()=>{try{
 await until('window',()=>(win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'))),20000);
 win.setBounds({x:0,y:0,width:1280,height:800});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId"),30000);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
 await js(`kinan.newTab('http://127.0.0.1:${server.address().port}/site')`);
 await until('page view',()=>B()&&B().width>100,15000);await pause(1200);
 for(const lang of ['ar','en'])for(const vertical of [false,true]){
  await js(`(()=>{setLanguage('${lang}');pref.verticalTabs=${vertical};pref.verticalTabsIcons=false;save();kex.appearance();refresh();return 1})()`);
  win.unmaximize();win.setBounds({x:0,y:0,width:1280,height:800});await pause(1200);
  const tag=`${lang} ${vertical?'side list':'strip'}`;
  // grow / shrink by hand (Linux has no window manager under xvfb, so maximize is driven as the size it gives)
  judge(`${tag} grow 1280→1900`,await trace(async()=>win.setBounds({x:0,y:0,width:1900,height:1060})),{size:true});
  judge(`${tag} shrink 1900→1100`,await trace(async()=>win.setBounds({x:0,y:0,width:1100,height:700})),{size:true});
  judge(`${tag} maximize`,await trace(async()=>win.maximize()),{size:true});
  judge(`${tag} restore`,await trace(async()=>{win.unmaximize();win.setBounds({x:0,y:0,width:1280,height:800})}),{size:true});
  // minimize and back: nothing is squashed while hidden, and it comes back where it was
  const before=B();
  const m=await trace(async()=>{win.minimize();await pause(300);win.restore();win.show()});
  check(m.seen.every(b=>b.width>100&&b.height>100),`${tag} minimize/restore: the page is never squashed (${m.seen.map(b=>b.width+'×'+b.height).join(' ')})`);
  check(same(m.final,before),`${tag} minimize/restore: the page comes back where it was`);
  // browser zoom in / out / back (one level for shell and pages)
  for(const level of [1.25,0.8,1]){
   const z=await trace(async()=>{ZOOM.set(level,null);});
   judge(`${tag} zoom → ${Math.round(level*100)}%`,z,{size:true});
   // placed in the same turn as the zoom (before the shell can report): the first new placement is the final one
   const firstNew=z.seen.find((b,i)=>i>0);check(!firstNew||same(firstNew,z.final),`${tag} zoom → ${Math.round(level*100)}%: the page moves once, straight to its place (${z.seen.length-1} moves)`);
  }
 }
 // The window's own background (what any uncovered pixel would show) follows the theme surface, light and dark.
 for(const theme of ['light','dark']){
  await js(`(()=>{pref.theme='${theme}';save();applyTheme();applyWallpaper();kex.appearance();return 1})()`);await pause(900);
  const bg=win.getBackgroundColor(),fabric=await js(`getComputedStyle(document.body).getPropertyValue('--surface')`);
  check(/^#[0-9a-f]{6,8}$/i.test(bg)&&bg.toLowerCase()!=='#ffffff'||theme==='light',`${theme}: the window background is a theme colour (${bg}, surface ${fabric.trim()})`);
 }
 console.log(`resize flash: ${passed} passed, ${failures.length} failed`);
 app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
