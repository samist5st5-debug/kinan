'use strict';
// Live check (owner 2026-12-09: «the vertical tabs: when the list expands a colour shows and the widening is not smooth,
// and going back to the icons is not smooth»). The icon rail opened by the pointer (setVtabsPeek, ui/app-toolbar.js)
// swaps its tiles for rows when it opens and the rows back for tiles when it folds. A tile's favicon is 22px and a row's
// 28px, a few pixels apart, so each swap made every icon jump and change size in one frame. Now each icon glides from
// where it was (vtabsIconGlide). Per drawn frame, in Arabic and English, opening and folding: no icon moves or changes
// its whole way in a frame or two, nor faster than 10px per 60fps frame (the swap used to jump its whole 6 to 8px at once), the icons end at their own place and size, and no tab row or tile
// runs a CSS transition across the swap (a colour fading between the tile's and the row's).
// Run: npm run check:vtabs-peek-smooth
const {app,BrowserWindow,webContents,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vtabs-peek-smooth-'));
const requestedScale=Number(process.env.KINAN_VTABS_DSF)||0;
if(requestedScale)app.commandLine.appendSwitch('force-device-scale-factor',String(requestedScale));
if(process.platform==='win32'){
 app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
 app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
}
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL vtabs peek smooth deadline');app.exit(1)},150000);
// During the glide, check transitions on the actual rows and icons. Pointer hover before opening and the intentional name/close-button fades are separate.
const RECORD=`window.__frames=[];(function f(ts){const r=document.getElementById('verticalTabs');if(r){const icons={};
 for(const s of r.querySelectorAll('#tabs .tab .tab-symbol')){const t=s.closest('.tab'),k=(t.dataset.activate||'')+'|'+(t.dataset.site||'');if(icons[k])continue;const q=s.getBoundingClientRect();icons[k]=[q.left+q.width/2,q.top+q.height/2,q.width]}
 const gliding=document.body.classList.contains('kx-vtabs-peek-glide');
 const fades=gliding?document.getAnimations().filter(a=>a instanceof CSSTransition&&a.effect?.target?.matches?.('#verticalTabs #tabs .tab,#verticalTabs #tabs .tab-symbol')).map(a=>a.transitionProperty):[];
 const curves=document.getAnimations().filter(a=>a.effect?.target?.matches?.('#verticalTabs #tabs .tab .tab-symbol')).map(a=>a.effect.getTiming().easing);
 window.__frames.push({t:ts||performance.now(),icons,fades,curves,peek:document.body.classList.contains('kx-vtabs-peek')})}
 if(window.__frames.length<600)requestAnimationFrame(f)})();1`;
function check(label,frames){
 // A jump is an icon crossing its way in one frame (the old swap: the whole way at once). A glide spreads it over frames.
 // Since the pinned tiles are 48px (2026-12-10) an icon travels up to ~30px between tile and row, and the frame rate here
 // (software, ~35fps) is not the screen's, so per icon: it moves on at least 4 frames when its way is over 2.5px, and no
 // frame moves it faster than 10px per 60fps frame (16.7ms).
 let worst={d:0};const moves={},total={};
 for(const f of frames)for(const [k,[x,y,w]] of Object.entries(f.icons)){const a=frames[0].icons[k];if(!a)continue;
  total[k]=Math.max(total[k]||0,Math.abs(x-a[0])+Math.abs(y-a[1])+Math.abs(w-a[2]))}
 for(let i=1;i<frames.length;i++)for(const [k,[x,y,w]] of Object.entries(frames[i].icons)){
  const p=frames[i-1].icons[k];if(!p)continue;
  const step=Math.max(Math.abs(x-p[0]),Math.abs(y-p[1]),Math.abs(w-p[2])),dt=Math.max(frames[i].t-frames[i-1].t,16.7);
  if(step>.2)moves[k]=(moves[k]||0)+1;
  const d=step*16.7/dt;if(d>worst.d)worst={d,k,i,dt:Math.round(dt),from:p,to:[x,y,w]};
 }
 for(const [k,way] of Object.entries(total))if(way>2.5)assert((moves[k]||0)>=4,label+': icon '+k+' crossed its '+way.toFixed(1)+'px way in '+(moves[k]||0)+' frame(s), not a glide');
 assert(worst.d<=10,label+': an icon moved '+worst.d.toFixed(2)+'px per 60fps frame '+JSON.stringify(worst));
 const fades=[...new Set(frames.flatMap(f=>f.fades))];
 assert.deepEqual(fades,[],label+': no tab runs a CSS transition across the swap '+JSON.stringify({before:[...new Set(frames.filter(f=>!f.peek).flatMap(f=>f.fades))],after:[...new Set(frames.filter(f=>f.peek).flatMap(f=>f.fades))]}));
}
(async()=>{try{
 server=http.createServer((q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>t'+q.url.replace(/\W/g,'')+'</title><style>html,body{margin:0;height:100%;background:#f0f}</style>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 // Do not let a covering Windows window suspend the fixture's frame recorder.
 win.webContents.setBackgroundThrottling(false);
 win.show();win.focus();win.setSize(1280,860);await pause(400);
 if(requestedScale){
  const scale=screen.getDisplayMatching(win.getBounds()).scaleFactor;
  assert(Math.abs(scale-requestedScale)<.02,'requested display scale '+requestedScale+', actual '+scale);
  console.log('Windows vertical rail fixture display scale: '+scale);
 }
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.tabHoverPreview=false;save();1');
 const base='http://127.0.0.1:'+server.address().port+'/';
 for(let i=0;i<3;i++)await js('kinan.newTab('+JSON.stringify(base+'p'+i)+');1');
 await until('websites',()=>webContents.getAllWebContents().filter(w=>w.getURL().startsWith(base)&&!w.isLoading()).length>=3);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=true;save();kex.sync();render();1');
  await until(lang+' icon rail',()=>js('document.body.classList.contains("kx-vertical-icons")'));await pause(1200);
  win.focus();win.webContents.sendInputEvent({type:'mouseMove',x:600,y:500});await pause(300);
  const rest=await js(`[...document.querySelectorAll('#verticalTabs #tabs .tab .tab-symbol')].map(s=>Math.round(s.getBoundingClientRect().width))`);
  await js(RECORD);
  const tile=await js('(()=>{const r=document.querySelector("#verticalTabs #tabs .tab").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()');
  const side=await js('document.body.dataset.vtabsSide||(document.documentElement.dir==="ltr"?"left":"right")');
  const move=(x,y)=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(x),y:Math.round(y)});
  let lastEnter=0;
  try{await until(lang+' open',async()=>{
   if(Date.now()-lastEnter>600){lastEnter=Date.now();win.focus();move(tile.x+(side==='left'?-6:6),tile.y);await pause(20);move(tile.x,tile.y)}
   return js('document.body.classList.contains("kx-vtabs-peek")&&!document.body.classList.contains("kx-vtabs-peek-prep")');
  })}catch(e){
   const d=await js('({body:document.body.className,icons:!!pref.verticalTabsIcons,hover:!!pref.verticalTabsHoverExpand,reduce:KinanMotion.reduced(),prep:!!vtabsPrepRaf,run:!!vtabsPeekRun,point:[innerWidth,innerHeight,devicePixelRatio],rail:$("verticalTabs")?.getBoundingClientRect().toJSON(),frames:window.__frames?.length})');
   throw Error(e.message+' '+JSON.stringify({tile,d}));
  }
  await pause(700);
  const opened=await js('window.__frames.splice(0)');
  check(lang+' opening',opened);
  // Opening, the icons ride with the rail: the same curve as the rail's width (the motion system's --ease-rail, cubic-bezier(.33,1,.68,1), which
  // vtabsCurve(true) names), not a faster start that runs ahead of it (owner 2026-12-10: the icons must not run ahead of the rail).
  const openCurves=[...new Set(opened.flatMap(f=>f.curves))];
  assert(openCurves.length>0,lang+': the icons glide on opening');
  const nums=c=>(c.match(/-?[\d.]+/g)||[]).map(Number).join(),railCurve=nums(await js("KinanMotion.token(vtabsCurve(true))"));
  assert.deepEqual(openCurves.map(nums),[railCurve],lang+': the icons open on the rail\'s own curve');
  const rows=await js(`[...document.querySelectorAll('#verticalTabs #tabs .tab .tab-symbol')].map(s=>Math.round(s.getBoundingClientRect().width))`);
  await js('setVtabsPeek(false);1');
  await until(lang+' folded',()=>js('document.body.classList.contains("kx-vertical-icons")&&!document.body.classList.contains("kx-vtabs-peek")'));await pause(700);
  const folded=await js('window.__frames.splice(0)');
  check(lang+' folding',folded);
  assert.deepEqual(await js(`[...document.querySelectorAll('#verticalTabs #tabs .tab .tab-symbol')].map(s=>Math.round(s.getBoundingClientRect().width))`),rest,lang+': the icons end at their own size');
  console.log('OK vtabs peek smooth '+lang+' (icons '+rest[0]+'px in tiles, '+rows[0]+'px in rows)');
  await js('pref.verticalTabs=false;kex.sync();render();1');await pause(600);
 }
 console.log('PASS vtabs peek smooth runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
