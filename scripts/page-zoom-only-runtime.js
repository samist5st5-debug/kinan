'use strict';
// Page zoom zooms only the page, like Chrome (owner 2026-12-07: at 500% the toolbar and tabs were drawn five times as
// tall and the website got a ~150px strip). At 25%, 100% and 500%: the shell stays at its interface size, the toolbar
// and tab strip keep their height, the website's view keeps its place and size and is drawn at the level, and Home's
// content takes the level as CSS zoom. The spatial canvas «اللوح المكاني» keeps its own board zoom: the board looks the
// same at any page level, and zooming the board never changes the page level.
// Run: npm run check:page-zoom-only
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-zoom-only-'));app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP kinan-fixture.test 127.0.0.1, MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><body style="height:3000px">zoom</body>')});
require('../electron/main.js');
const ZOOM=require('../electron/browser-zoom.js');
const failures=[];let passed=0;const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const pause=ms=>new Promise(r=>setTimeout(r,ms));const near=(a,b,e=1e-6)=>Math.abs(a-b)<e;
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(40)}throw Error('Timeout: '+label)}
app.whenReady().then(async()=>{try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://kinan-fixture.test:'+server.address().port;
 const win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')),20000);
 const js=c=>win.webContents.executeJavaScript(c,true);win.setBounds({x:0,y:0,width:1280,height:800});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof kinan!=='undefined'&&!!window.KinanCanvas"),20000);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
 const chrome=()=>js(`(()=>{const h=s=>{const e=document.querySelector(s);return e?e.getBoundingClientRect().height:-1};return{chrome:h('#browserChrome'),tabs:h('.tabstrip'),address:h('#address')}})()`);
 const levels=[.25,1,5];
 // 1. Home (drawn in the shell): the interface keeps its size, Home's content takes the level.
 const home={};
 for(const l of levels){
  await js(`kinan.pageZoom(${l})`);await until('level '+l,()=>near(ZOOM.level(),l));await pause(350);
  const f=win.webContents.getZoomFactor(),c=await chrome(),z=await js(`parseFloat(getComputedStyle(document.querySelector('#homeView>.dashboard-main')).zoom)`);
  home[l]={f,px:{chrome:c.chrome*f,tabs:c.tabs*f,address:c.address*f}};
  check(near(f,1),`Home at ${l*100}%: the shell stays at its interface size 100% (${f})`);
  check(near(z,l,1e-3),`Home at ${l*100}%: Home's content is zoomed to the level (${z})`);
 }
 for(const k of ['chrome','tabs','address'])check(levels.every(l=>near(home[l].px[k],home[1].px[k],.6)),`Home: ${k} height constant at 25/100/500% (${levels.map(l=>home[l].px[k].toFixed(1)).join(' / ')})`);
 // 2. A website: its view keeps place and size, the toolbar and tabs keep their height, the page is drawn at the level.
 await js('kinan.pageZoom(1)');
 await js('kinan.newTab('+JSON.stringify(base+'/page')+')');let view;
 await until('page',()=>{view=win.contentView.children.find(v=>v.webContents&&v.webContents.getURL()===base+'/page'&&!v.webContents.isLoading());return !!view},15000);
 await pause(400);
 const site={};
 for(const l of levels){
  await js(`kinan.pageZoom(${l})`);await until('page factor '+l,()=>near(view.webContents.getZoomFactor(),l));await pause(400);
  const f=win.webContents.getZoomFactor(),c=await chrome(),b=view.getBounds();
  site[l]={f,b,px:{chrome:c.chrome*f,tabs:c.tabs*f,address:c.address*f}};
  check(near(f,1),`website at ${l*100}%: the shell stays at 100% (${f})`);
  check(near(view.webContents.getZoomFactor(),l),`website at ${l*100}%: the page is drawn at the level`);
 }
 for(const k of ['chrome','tabs','address'])check(levels.every(l=>near(site[l].px[k],site[1].px[k],.6)),`website: ${k} height constant at 25/100/500% (${levels.map(l=>site[l].px[k].toFixed(1)).join(' / ')})`);
 check(levels.every(l=>JSON.stringify(site[l].b)===JSON.stringify(site[1].b)),`website: the page view keeps its place and size (${levels.map(l=>JSON.stringify(site[l].b)).join(' ')})`);
 check(site[5].b.height>=500,`website at 500%: the page keeps most of the 800px window (${site[5].b.height}px tall)`);
 // 3. The spatial canvas keeps its own zoom: same board at page 100% and 500%, and its zoom never moves the page level.
 const board=async()=>{await js('window.KinanCanvas.enter()');await until('canvas open',()=>js('document.getElementById("kinanCanvas")?.hidden===false'),5000);await pause(700);
  const r=await js(`(()=>{const w=document.querySelector('#kinanCanvas .cv-world');return{level:document.querySelector('#kinanCanvas .cv-zoom-level')?.textContent||'',bar:document.querySelector('#kinanCanvas .cv-bar').getBoundingClientRect().height,transform:getComputedStyle(w).transform}})()`);return r};
 const leave=async()=>{await js('window.KinanCanvas.leave()');await until('canvas closed',async()=>!(await js('document.getElementById("kinanCanvas")?.hidden===false')),4000);await pause(300)};
 await js('kinan.pageZoom(1)');await until('100%',()=>near(ZOOM.level(),1));await pause(300);
 const at100=await board();await leave();
 await js('kinan.pageZoom(5)');await until('500%',()=>near(ZOOM.level(),5));await pause(300);
 const at500=await board();
 check(at100.level===at500.level&&at100.level!=='',`canvas: the board zoom is the same at page 100% and 500% (${at100.level} / ${at500.level})`);
 check(near(at100.bar,at500.bar,.5),`canvas: the board's bar keeps its height (${at100.bar} / ${at500.bar})`);
 check(at100.transform===at500.transform,`canvas: the board is laid out the same (${at100.transform} / ${at500.transform})`);
 await js(`document.querySelector('#kinanCanvas [data-cv="zoomIn"]').click()`);await pause(300);
 await js(`document.querySelector('#kinanCanvas [data-cv="zoomIn"]').click()`);await pause(300);
 const after=await js(`document.querySelector('#kinanCanvas .cv-zoom-level').textContent`);
 check(after!==at500.level,`canvas: its own + changes the board zoom (${at500.level} → ${after})`);
 check(near(ZOOM.level(),5)&&near(view.webContents.getZoomFactor(),5),`canvas: zooming the board leaves the page level at 500% (${ZOOM.level()})`);
 check(near(win.webContents.getZoomFactor(),1),'canvas: zooming the board leaves the interface at 100%');
 await js(`runCommand('zoomIn');1`);await pause(300);
 check(near(ZOOM.level(),5),`canvas: Ctrl + = with the board open zooms the board, not the page (${ZOOM.level()})`);
 await leave();
 await js('kinan.pageZoom(1)');await pause(200);
 console.log(`page zoom only: ${passed} passed, ${failures.length} failed`);server.close();app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
