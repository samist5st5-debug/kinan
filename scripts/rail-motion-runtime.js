'use strict';
// Live check (Electron) of the rail's show / hide motion — static counterpart: rail-motion-qa.js (in npm run check).
//  - pinned toggle (collapse / expand button), Arabic (rail on the right) and English (left), UI zoom 1 and 1.25: the rail
//    width passes through intermediate widths, the page bounds follow it (the page edge is within 3 device px of the rail
//    edge whenever both are sampled), and the page has its final bounds no later than ~2 frames after the rail;
//  - hover-expand (owner 2026-12-09): the shell is never raised or lowered (no ui-overlay call); the page is pushed flush
//    with the open list (vtabsPeekGlide); the fold leaves the rail at its icon width and the page back at its place.
//    The frame-by-frame measure over a dark page is scripts/vtabs-peek-push-runtime.js.
// Run: npm run check:rail-motion
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-rail-motion-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><title>Page</title><body style="background:#3a6ea5"></body>')}).listen(0,'127.0.0.1');
// ui-overlay (the shell raised above / lowered under the page): recorded in the main process, wall clock.
const overlayCalls=[];{const {ipcMain}=require('electron'),h=ipcMain.handle.bind(ipcMain);ipcMain.handle=(ch,fn)=>h(ch,ch==='kinan:ui-overlay'?(e,...a)=>{const v=fn(e,...a);overlayCalls.push({s:a[0],t:Date.now()});return v}:fn)}
require('../electron/main.js');
const zoom=require('../electron/browser-zoom.js');
let win;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const pageBounds=()=>{const v=win.contentView.children.find(c=>c.webContents&&/127\.0\.0\.1/.test(c.webContents.getURL())&&c.getBounds().width>0);return v&&v.getBounds()};
async function sample(action,ms){
  const pages=[],t0=Date.now();const poll=setInterval(()=>{const b=pageBounds();if(b)pages.push({t:Date.now()-t0,x:b.x,w:b.width})},4);
  await js(`window.__rm=[];(function loop(){const r=document.getElementById('verticalTabs');if(r){const b=r.getBoundingClientRect();window.__rm.push({t:performance.timeOrigin+performance.now()-${t0},l:b.left,r:b.right,w:b.width})}window.__rmId=requestAnimationFrame(loop)})();1`);
  await action();await pause(ms);clearInterval(poll);
  const rails=JSON.parse(await js('cancelAnimationFrame(window.__rmId);JSON.stringify(window.__rm)'));
  return {rails,pages};
}
async function pinned(tag,side,scale){
  const dpr=win.webContents.getZoomFactor();
  for(const dir of ['expand','collapse']){
    const s=await sample(()=>js("document.getElementById('vtabsCollapse').click();1"),700);
    const ws=[...new Set(s.rails.map(r=>Math.round(r.w)))];const from=ws[0],to=Math.round(s.rails.at(-1).w);
    const mid=ws.filter(w=>w>Math.min(from,to)+2&&w<Math.max(from,to)-2);
    check(mid.length>=1,`${tag} ${dir}: the rail glides (${from}→${to}px through ${mid.length} widths)`);
    // page edge vs rail edge (device px), sampled at the same moments (the page lags by at most a frame)
    const edge=r=>side==='right'?r.l*dpr:r.r*dpr,pageEdge=p=>side==='right'?p.x+p.w:p.x;
    let worst=0;for(const r of s.rails){const p=[...s.pages].reverse().find(p=>p.t<=r.t+40&&p.t>=r.t-4);if(p)worst=Math.max(worst,Math.min(...s.pages.filter(q=>Math.abs(q.t-r.t)<=40).map(q=>Math.abs(pageEdge(q)-edge(r)))))}
    check(worst<=3,`${tag} ${dir}: the page edge follows the rail edge (worst ${worst.toFixed(1)} device px)`);
    const railDone=s.rails.find(r=>Math.abs(r.w-to)<0.5)?.t,finalPage=s.pages.at(-1),pageDone=s.pages.find(p=>p.x===finalPage.x&&p.w===finalPage.w)?.t;
    check(railDone!=null&&pageDone!=null&&pageDone-railDone<=60,`${tag} ${dir}: the page has its final size with the rail (page ${pageDone}ms, rail ${railDone}ms)`);
    check(Math.abs(pageEdge(finalPage)-edge(s.rails.at(-1)))<=2,`${tag} ${dir}: the page ends flush with the rail`);
    await pause(250);
  }
}
async function hover(tag,side){
  await js("pref.showHints=false;pref.tabHoverPreview=false;pref.verticalTabsHoverExpand=true;pref.verticalTabsIcons=true;save();kex.appearance();1");await pause(500); // no rail tip or hover card: they raise the shell on their own
  overlayCalls.length=0;
  await js(`window.__mo=new MutationObserver(()=>{if(document.body.classList.contains('kx-vtabs-peek')&&!window.__peekAt)window.__peekAt=Date.now()});window.__mo.observe(document.body,{attributes:true,attributeFilter:['class']});window.__peekAt=0;1`);
  const before=pageBounds();
  const t=JSON.parse(await js(`(()=>{const b=document.querySelector('#verticalTabs .tab').getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()`));
  win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(t.x+(side==='left'?-8:8)),y:Math.round(t.y)});await pause(20);win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(t.x),y:Math.round(t.y)});
  await until('peek',()=>js("document.body.classList.contains('kx-vtabs-peek')"),3000).catch(()=>{});await pause(500);
  const r={peek:await js("window.__peekAt")};
  check(r.peek>0,`${tag}: hover-expand opens`);
  const open=pageBounds(),dpr=win.webContents.getZoomFactor(),railEdge=await js(`(()=>{const b=document.getElementById('verticalTabs').getBoundingClientRect();return ${JSON.stringify(side)}==='right'?b.left:b.right})()`);
  check(before&&open&&Math.abs((side==='right'?open.x+open.width:open.x)-railEdge*dpr)<=2,`${tag}: the open list pushes the page (page edge flush with the rail)`);
  win.webContents.sendInputEvent({type:'mouseMove',x:500,y:400});
  await until('folds',()=>js("!document.body.classList.contains('kx-vtabs-peek')"),3000).catch(()=>{});await pause(300);
  check(await js("document.body.classList.contains('kx-vertical-icons')&&Math.round(document.getElementById('verticalTabs').getBoundingClientRect().width)<=72"),`${tag}: folds back to the icon rail`);
  const after=pageBounds();check(before&&after&&before.x===after.x&&before.width===after.width,`${tag}: the page is back at its place after the fold`);
  check(!overlayCalls.length,`${tag}: the shell is never raised or lowered for the open list (ui-overlay ${JSON.stringify(overlayCalls.map(o=>o.s))})`);
  await js("window.__mo.disconnect();pref.verticalTabsHoverExpand=false;save();kex.appearance();1");
}
app.whenReady().then(async()=>{try{
  await until('window',()=>(win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'))),20000);
  win.setBounds({x:0,y:0,width:1000,height:640});
  await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'"),30000);
  await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
  const port=server.address().port;
  for(let i=0;i<4;i++){await js(`kinan.newTab('http://127.0.0.1:${port}/p${i}')`);await pause(250)}
  await until('page',()=>pageBounds(),15000);
  for(const lang of ['ar','en'])for(const scale of [1,1.25]){
    zoom.set(scale);await js(`(()=>{setLanguage('${lang}');pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=false;save();kex.appearance();refresh();return 1})()`);
    await pause(900);win.webContents.sendInputEvent({type:'mouseMove',x:500,y:400});
    const side=await js('document.body.dataset.vtabsSide'),tag=`${lang} ×${scale}`;
    await pinned(tag+' pinned',side,scale);
    if(scale===1)await hover(tag+' hover',side);
  }
  zoom.set(1);
  console.log(`rail motion runtime: ${passed} passed, ${failures.length} failed`);
  app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
