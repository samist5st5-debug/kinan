'use strict';
// Page zoom 25%–500% in Chrome / Edge steps from every surface (owner 2026-12-06): Ctrl + wheel on a website and on
// Home, Ctrl + / − (the zoomIn / zoomOut commands), the menu's zoom row and the zoom bubble's − / + all walk
// 25 33 50 67 75 80 90 100 110 125 150 175 200 250 300 400 500, stop at the ends, and show the level as a whole percent.
// A level saved before (between two steps or out of range) is clamped into 25%–500% at start: browser-zoom-persist-qa.js.
// Run: npm run check:zoom-steps
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-zoom-steps-'));app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP kinan-fixture.test 127.0.0.1, MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><body style="height:3000px">zoom</body>')});
require('../electron/main.js');
const ZOOM=require('../electron/browser-zoom.js');
const LEVELS=[.25,.33,.5,.67,.75,.8,.9,1,1.1,1.25,1.5,1.75,2,2.5,3,4,5];
const failures=[];let passed=0;const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const pause=ms=>new Promise(r=>setTimeout(r,ms));const near=(a,b)=>Math.abs(a-b)<1e-6;
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(40)}throw Error('Timeout: '+label)}
app.whenReady().then(async()=>{try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://kinan-fixture.test:'+server.address().port;
 const win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')),20000);
 const js=c=>win.webContents.executeJavaScript(c,true);win.setBounds({x:0,y:0,width:1280,height:800});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof kinan!=='undefined'"),20000);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
 // Walk a surface up 20 times and down 20 times; every move must land on the next Chrome level. A move at 25% or 500%
 // has nothing to wait for, so it waits one paced beat instead (a real wheel sends one event a frame): sent in a burst,
 // Chromium still delivered the queued page wheels one a frame after the walk had reset to 100%, and they stepped the
 // next walk down (2026-12-07: «110 125 150 50 67…» alone, 3 of 3 runs, once the page view stopped shrinking at 500%).
 const bound=async(want,at)=>{if(near(want,at))await pause(120)};
 async function walk(tag,move,read=async()=>ZOOM.level()){
  await js('kinan.pageZoom(1)');await until(tag+' at 100%',async()=>near(await read(),1));
  const seen=[];let at=1;
  for(let i=0;i<20;i++){await move(1);const want=LEVELS.find(l=>l>at+1e-9)??5;await bound(want,at);await until(`${tag} in from ${at}`,async()=>near(await read(),want),2500).catch(()=>0);at=await read();seen.push(at)}
  check(near(at,5),`${tag}: zoom in stops at 500% (${Math.round(at*100)}%)`);
  const up=[...new Set(seen.map(v=>Math.round(v*100)))];check(JSON.stringify(up)===JSON.stringify([110,125,150,175,200,250,300,400,500]),`${tag}: in walks 110…500 (${up.join(' ')})`);
  const down=[];
  for(let i=0;i<25;i++){await move(-1);const want=[...LEVELS].reverse().find(l=>l<at-1e-9)??.25;await bound(want,at);await until(`${tag} out from ${at}`,async()=>near(await read(),want),2500).catch(()=>0);at=await read();down.push(at)}
  check(near(at,.25),`${tag}: zoom out stops at 25% (${Math.round(at*100)}%)`);
  const dn=[...new Set(down.map(v=>Math.round(v*100)))];check(JSON.stringify(dn)===JSON.stringify([400,300,250,200,175,150,125,110,100,90,80,75,67,50,33,25]),`${tag}: out walks 400…25 (${dn.join(' ')})`);
  console.log(`${tag}: done`);await js('kinan.pageZoom(1)');
 }
 // 1. A website: Ctrl + wheel (page preload → main) and Ctrl + / − (zoomIn / zoomOut commands). The wheel is sent near
 // the page's top: at 500% the shell (one level with the page) is drawn 5× and leaves the page a short strip.
 await js('kinan.newTab('+JSON.stringify(base+'/page')+')');let page;
 await until('page',()=>{const v=win.contentView.children.find(v=>v.webContents&&v.webContents.getURL()===base+'/page'&&!v.webContents.isLoading());page=v?.webContents;return !!page},15000);
 await pause(300);
 await walk('website Ctrl + wheel',async d=>{page.sendInputEvent({type:'mouseWheel',x:100,y:30,deltaX:0,deltaY:d>0?120:-120,wheelTicksY:d>0?1:-1,modifiers:['control']})},async()=>page.getZoomFactor());
 await walk('Ctrl + / −',async d=>{await js(`runCommand('${d>0?'zoomIn':'zoomOut'}');1`)});
 // the page is drawn at the level (25% and 500% are real factors, not clamped by Chromium)
 for(const l of [.25,.33,.67,5]){await js(`kinan.pageZoom(${l})`);await until('factor '+l,()=>near(page.getZoomFactor(),l)).catch(()=>0);check(near(page.getZoomFactor(),l),`the website is drawn at ${Math.round(l*100)}% (${page.getZoomFactor()})`)}
 // 2. The zoom bubble's − / +.
 await js('kinan.pageZoom(1)');await js('showZoomBubble(1);1');
 await walk('zoom bubble − / +',async d=>{await js(`(()=>{showZoomBubble(browserZoomNow());document.querySelector('#zoomBubble [data-zoom-step="${d>0?'in':'out'}"]').click();return 1})()`.replace('browserZoomNow()',String(ZOOM.level())))});
 await js('kinan.pageZoom(4);showZoomBubble(4);1');
 check(await js("document.querySelector('#zoomBubble output').textContent")==='400%','the bubble shows 400%');
 await js('kinan.pageZoom(.33);showZoomBubble(.33);1');
 check(await js("document.querySelector('#zoomBubble output').textContent")==='33%','the bubble shows 33% (not 30%)');
 await js("hideZoomBubble();1");
 // 3. The menu's zoom row.
 await js('kinan.pageZoom(1)');await js("document.getElementById('mainmenu')?.click();1");
 await until('menu zoom row',()=>js("!!document.querySelector('[data-kx-zoom=\"1\"]')&&!!document.querySelector('[data-kx-zoom=\"1\"]').getClientRects().length")).catch(()=>0);
 const rowThere=await js("!!document.querySelector('[data-kx-zoom=\"1\"]')");check(rowThere,'the menu has its zoom row');
 if(rowThere){
  await walk('menu zoom row',async d=>{await js(`document.querySelector('[data-kx-zoom="${d>0?1:-1}"]').click();1`)});
  await js('kinan.pageZoom(.67)');await until('row 67',()=>js("document.getElementById('kxZoomOutput')?.textContent==='67%'")).catch(()=>0);
  check(await js("document.getElementById('kxZoomOutput')?.textContent")==='67%','the menu row shows 67%');
 }
 await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1");await pause(200);
 // 4. Ctrl + wheel on Home (the shell itself).
 await js('kinan.newTab("kinan://home")');await pause(800);
 await walk('Home Ctrl + wheel',async d=>{win.webContents.focus();win.webContents.sendInputEvent({type:'mouseWheel',x:640,y:500,deltaX:0,deltaY:d>0?120:-120,modifiers:['control'],canScroll:true})});
 await js('kinan.pageZoom(1)');
 console.log(`zoom steps: ${passed} passed, ${failures.length} failed`);server.close();app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
