'use strict';
// Live check: with the spatial canvas open, the toolbar's canvas button is one item of the board's own bar (owner
// 2026-12-08: it used to float under the bar where #canvasToolbar sits, below ⛶ + 46%), never a floating copy over the
// board: same icon, same name and tooltip, pressed, and a press closes the canvas. Earlier (Windows 0.9.166, bug 13) the
// floating copy covered the bar's «image» button; it stays one button in the bar whatever the toolbar layout. Arabic and English.
// Run: npm run check:canvas-opener
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-canvas-opener-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL canvas opener deadline');app.exit(1)},120000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(300);
  await js('KinanCanvas.toggle()');await until('canvas open',()=>js('document.body.classList.contains("kinan-canvas-open")'));await pause(900);
  const look=()=>js(`(()=>{const bar=document.querySelector('#kinanCanvas .cv-bar'),tools=bar.querySelector('.cv-tools'),o=document.querySelector('#kinanCanvas .cv-opener');
   const icon=document.querySelector('#canvasToolbar svg')?.innerHTML||'';
   const drawn=[...document.querySelectorAll('#kinanCanvas button')].filter(b=>b.getClientRects().length&&!b.hidden&&icon&&b.querySelector('svg')?.innerHTML===icon);
   const or=o.getBoundingClientRect(),br=bar.getBoundingClientRect(),hit=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1;
   const covered=[...bar.querySelectorAll(':is(.cv-btn,.cv-zoom-level,[role=tab])')].filter(e=>e!==o&&e.getBoundingClientRect().width&&hit(e.getBoundingClientRect(),or)).map(e=>e.dataset.cv||e.className);
   return{shown:!o.hidden&&or.width>0,inTools:o.parentElement===tools&&tools.lastElementChild===o,inBar:or.top>=br.top-1&&or.bottom<=br.bottom+1,position:getComputedStyle(o).position,
    copies:drawn.length,outside:drawn.filter(b=>!bar.contains(b)).length,svgs:o.querySelectorAll('svg').length,covered,
    tip:o.dataset.kTip,label:o.getAttribute('aria-label'),pressed:o.getAttribute('aria-pressed'),name:document.getElementById('canvasToolbar').getAttribute('aria-label'),
    size:[Math.round(or.width),Math.round(or.height)],btn:(()=>{const r=tools.querySelector('.cv-btn').getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]})()}})()`);
  const check=(r,when)=>{
   assert(r.shown,lang+' '+when+': the canvas button is shown while the canvas is open');
   assert(r.inTools&&r.inBar,lang+' '+when+': it is an item of the board bar\'s tools '+JSON.stringify(r));
   assert.notEqual(r.position,'absolute',lang+' '+when+': not placed over the board');
   assert.equal(r.copies,1,lang+' '+when+': one canvas button on the board');assert.equal(r.outside,0,lang+' '+when+': no floating copy outside the bar');
   assert.equal(r.svgs,1,lang+' '+when+': one icon in it');assert.deepEqual(r.covered,[],lang+' '+when+': it covers no control of the bar');
   assert.equal(r.tip,r.name,lang+' '+when+': same tooltip as the toolbar button');assert.equal(r.label,r.name);assert.equal(r.pressed,'true');
   assert.deepEqual(r.size,r.btn,lang+' '+when+': the size of the bar\'s buttons');
  };
  check(await look(),'default layout');
  // The owner's earlier layout (Windows 0.9.166): the toolbar's canvas button exactly under the bar's «image» button.
  await js(`(()=>{const img=document.querySelector('#kinanCanvas .cv-bar [data-cv="image"]').getBoundingClientRect(),b=document.getElementById('canvasToolbar');
   Object.assign(b.style,{position:'fixed',left:img.left+'px',top:img.top+'px',width:img.width+'px',height:img.height+'px',zIndex:1});dispatchEvent(new Event('resize'))})()`);
  await pause(300);
  check(await look(),'toolbar button under the camera');
  if(process.env.KINAN_CANVAS_SHOT&&lang==='ar'){await js(`document.getElementById('canvasToolbar').removeAttribute('style'),dispatchEvent(new Event('resize'))`);await pause(400);
   const img=await win.webContents.capturePage();const bar=await js('(()=>{const r=document.querySelector("#kinanCanvas .cv-bar").getBoundingClientRect();return {x:0,y:0,width:Math.round(innerWidth),height:Math.round(r.bottom+90)}})()');
   fs.mkdirSync(path.dirname(process.env.KINAN_CANVAS_SHOT),{recursive:true});fs.writeFileSync(process.env.KINAN_CANVAS_SHOT,img.crop(bar).toPNG());fs.writeFileSync(process.env.KINAN_CANVAS_SHOT.replace(/\.png$/,'-full.png'),img.toPNG())}
  await js(`document.querySelector('#kinanCanvas .cv-opener').click()`);
  await until(lang+': the canvas button closes the canvas',()=>js('!document.body.classList.contains("kinan-canvas-open")'),4000);
  await js(`document.getElementById('canvasToolbar').removeAttribute('style')`);await pause(500);
  console.log('OK canvas opener '+lang);
 }
 console.log('PASS canvas opener runtime');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
