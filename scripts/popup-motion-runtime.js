'use strict';
// Agreed motion 3d (owner 2026-12-09): a popup grows from the button that opened it (transform-origin at that button's
// middle) on the spring curve and closes at once; pressing the next button while a popup is open swaps the popups with no
// close-and-grow animation. Real clicks over a website, Arabic and English:
//  - Downloads opened from its button: its open animation runs and its transform-origin is the button's middle;
//  - then the extensions button pressed while Downloads is open: the extensions popup shows with no animation running;
//  - opened on its own again, it grows again; closing is immediate (hidden at once);
//  - reduced motion: no popup animation.
// Run: npm run check:popup-motion
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popup-motion-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Page</title><body style="background:#eee">')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL popup motion deadline');app.exit(1)},100000);
const click=async p=>{win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});await pause(20);
 win.webContents.sendInputEvent({type:'mouseDown',x:p.x,y:p.y,button:'left',clickCount:1});await pause(15);win.webContents.sendInputEvent({type:'mouseUp',x:p.x,y:p.y,button:'left',clickCount:1})};
const center=id=>js(`(()=>{const r=document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
// The popup's state right after it shows: its running CSS animations and where it grows from, against its button.
const state=(panel,button)=>js(`(()=>{const p=document.getElementById(${JSON.stringify(panel)});if(!p||p.hidden)return null;const b=document.getElementById(${JSON.stringify(button)}).getBoundingClientRect(),r=p.getBoundingClientRect(),o=getComputedStyle(p).transformOrigin.split(' ').map(parseFloat);
 return{anims:p.getAnimations().filter(a=>a.playState==='running').map(a=>a.animationName||a.id||'?'),ox:o[0],want:b.left+b.width/2-(parseFloat(p.style.left)||p.offsetLeft)}})()`);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:820});await pause(500);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=false;for(const id of ["downloads","extensions"])if(!pref.toolbarItems.includes(id))pref.toolbarItems.push(id);save();kex.refresh();renderBrowser();overlay();true');
 await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'http://127.0.0.1:${server.address().port}/'))`);await until('page',()=>js('browser.tabs[0].title==="Page"'));
 const failures=[];
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(500);
  const down=await center('downloadsToolbar'),addons=await center('addons');
  await click(down);await until(lang+' downloads',async()=>!!(await state('downloadsPopover','downloadsToolbar')),2000);
  const d=await state('downloadsPopover','downloadsToolbar');
  if(!d.anims.length)failures.push(lang+': Downloads opened with no grow animation');
  if(Math.abs(d.ox-d.want)>2)failures.push(lang+': Downloads grows from x='+d.ox+', its button is at x='+d.want.toFixed(1));
  await pause(400);
  // The next button while Downloads is open: a swap, no animation.
  await click(addons);await until(lang+' extensions',async()=>!!(await state('addonsLauncher','addons')),2000);
  const a=await state('addonsLauncher','addons');
  if(a.anims.length)failures.push(lang+': the extensions popup grew again when swapped in from Downloads ('+a.anims.join(',')+')');
  if(!(await js(`document.getElementById('downloadsPopover').hidden`)))failures.push(lang+': Downloads stayed open after the swap');
  // Closing is immediate; opening on its own grows again.
  await js('closeAddonsLauncher();1');
  if(!(await js(`document.getElementById('addonsLauncher').hidden`)))failures.push(lang+': closing is not immediate');
  win.webContents.sendInputEvent({type:'mouseMove',x:640,y:600});await pause(400);
  await click(addons);await until(lang+' extensions alone',async()=>!!(await state('addonsLauncher','addons')),2000);
  const b=await state('addonsLauncher','addons');
  if(!b.anims.length)failures.push(lang+': the extensions popup opened alone with no grow animation');
  if(Math.abs(b.ox-b.want)>2)failures.push(lang+': the extensions popup grows from x='+b.ox+', its button is at x='+b.want.toFixed(1));
  await js('closeAddonsLauncher();1');await pause(300);
  // Reduced motion.
  await js('pref.reducedMotion=true;kex.appearance();1');await until('reduced',()=>js('document.body.classList.contains("kx-reduced-motion")'));
  await click(down);await until(lang+' downloads reduced',async()=>!!(await state('downloadsPopover','downloadsToolbar')),2000);
  const r=await state('downloadsPopover','downloadsToolbar');if(r.anims.length)failures.push(lang+': a popup animates under reduced motion');
  await js('closeDownloadsPopover();pref.reducedMotion=false;kex.appearance();1');await pause(300);
  console.log('measured '+lang+': downloads '+JSON.stringify(d)+', swapped '+JSON.stringify(a)+', alone '+JSON.stringify(b));
 }
 for(const f of failures)console.log('FAIL '+f);
 assert.deepEqual(failures,[]);
 console.log('PASS popup motion: popups grow from their button, swap without a re-grow, close at once, still under reduced motion.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL popup motion:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
