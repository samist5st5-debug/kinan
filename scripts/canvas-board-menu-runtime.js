'use strict';
// The board pill menu of the spatial canvas (owner 2026-12-07, screenshot: the «شغل» menu drawn under the board tabs and
// the + button). A right-click on a board pill opens its menu at the pointer, so the menu's top edge lies over the tab
// row: every point of the menu, its top edge included, must be the menu itself (nothing from the bar, the tabs, the +
// button or the canvas button drawn over it), the menu sits whole inside the window, Esc closes the menu only (the board
// stays open) and a second Esc closes the board. Arabic and English, light and dark. Screenshots: NAME=before|after SHOTS=<dir>.
// Run: npm run check:canvas-board-menu
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-board-menu-'));app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const failures=[];let passed=0;const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(60)}throw Error('Timeout: '+label)}
// Every sample point over the menu: a grid, plus a dense row 2px under its top edge (where the tab row lies).
const HIT=`(()=>{const m=document.querySelector('#kinanCanvas .cv-menu');if(!m||m.hidden)return null;const r=m.getBoundingClientRect(),bad=[];
 const pts=[];for(let i=0;i<=20;i++){const x=r.left+3+(r.width-6)*i/20;pts.push([x,r.top+2],[x,r.top+8],[x,r.bottom-3])}
 for(let j=1;j<6;j++)for(let i=0;i<=6;i++)pts.push([r.left+3+(r.width-6)*i/6,r.top+(r.height)*j/6]);
 for(const [x,y] of pts){const e=document.elementFromPoint(x,y);if(!e||!m.contains(e))bad.push(Math.round(x)+','+Math.round(y)+'→'+(e?(e.id?'#'+e.id:'')+'.'+String(e.className&&e.className.baseVal!==undefined?e.className.baseVal:e.className).split(' ').join('.'):'none'))}
 return{bad,r:{l:r.left,t:r.top,r:r.right,b:r.bottom},w:innerWidth,h:innerHeight,items:[...m.querySelectorAll('.cv-menu-item')].map(b=>b.textContent)}})()`;
app.whenReady().then(async()=>{try{
 const win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 const js=c=>win.webContents.executeJavaScript(c,true);win.setBounds({x:0,y:0,width:1280,height:720});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&!!window.KinanCanvas"));
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");await pause(500);
 const isOpen=()=>js('document.getElementById("kinanCanvas")?.hidden===false');
 for(const lang of ['ar','en'])for(const [mode,theme] of [['light','soft'],['dark','midnight']]){
  const tag=`${lang} ${mode}`;
  await js(`(()=>{setLanguage('${lang}');setTheme('${theme}');kex.appearance();render();return 1})()`);await pause(300);
  await js('window.KinanCanvas.enter()');await until(tag+' canvas open',isOpen,5000);await pause(700);
  // Right-click the open board's pill in its middle, the way the owner did.
  const chip=await until(tag+' board pill',()=>js(`(()=>{const c=document.querySelector('#kinanCanvas .cv-board.current');if(!c)return null;const r=c.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`),4000);
  win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(chip.x),y:Math.round(chip.y)});
  win.webContents.sendInputEvent({type:'mouseDown',x:Math.round(chip.x),y:Math.round(chip.y),button:'right',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',x:Math.round(chip.x),y:Math.round(chip.y),button:'right',clickCount:1});
  await until(tag+' menu open',()=>js(HIT),3000);await pause(150);const hit=await js(HIT);
  const want=['cvBoardRename','cvOpenBoard','cvCloseBoard','cvBoardSession','cvTidy','cvBoardDelete'];
  const labels=await js(`${JSON.stringify(want)}.map(k=>KINAN_I18N.t('${lang}',k))`);
  check(JSON.stringify(hit.items)===JSON.stringify(labels),`${tag}: the six board items in order (${hit.items.join(' | ')})`);
  if(lang==='ar')check(!/[A-Za-z]/.test(hit.items.join('')),`${tag}: no Latin letters in the Arabic menu`);
  check(hit.bad.length===0,`${tag}: nothing is drawn over the menu (${hit.bad.length} covered points: ${hit.bad.slice(0,6).join('; ')})`);
  check(hit.r.l>=0&&hit.r.t>=0&&hit.r.r<=hit.w&&hit.r.b<=hit.h,`${tag}: the menu sits whole inside the window (${JSON.stringify(hit.r)})`);
  check(hit.r.t<chip.y+20,`${tag}: the menu opens at the pointer on the tab row (top ${hit.r.t.toFixed(0)}, pointer ${chip.y.toFixed(0)})`);
  if(process.env.SHOTS&&lang==='ar'){
   const f=win.webContents.getZoomFactor(),pad=40;
   const x0=Math.max(0,Math.floor(Math.min(hit.r.l,chip.x-120)*f-pad)),y0=0,x1=Math.min(1280,Math.ceil(Math.max(hit.r.r,chip.x+120)*f+pad)),y1=Math.min(720,Math.ceil(hit.r.b*f+pad));
   const c=await win.webContents.capturePage({x:x0,y:y0,width:x1-x0,height:y1-y0});
   fs.mkdirSync(process.env.SHOTS,{recursive:true});fs.writeFileSync(path.join(process.env.SHOTS,`canvas-board-menu-ar-${mode}-${process.env.NAME||'after'}.png`),c.toPNG());
  }
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await pause(250);
  check(await js(`document.querySelector('#kinanCanvas .cv-menu').hidden===true`),`${tag}: Esc closes the menu`);
  check(await isOpen(),`${tag}: the first Esc leaves the board open (the menu is the top layer)`);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  check(await until(tag+' board closes',async()=>!(await isOpen()),3000).catch(()=>false),`${tag}: the second Esc closes the board`);
  await pause(300);
 }
 console.log(`canvas board menu: ${passed} passed, ${failures.length} failed`);app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
