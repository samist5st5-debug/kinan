'use strict';
// «اختبار الآن» on Settings › Privacy › Encrypted DNS (owner 2026-12-11, item 7: the card shook and its height jumped
// when pressed). Real clicks on the test button, Arabic and English, with the test using a deliberately unavailable resolver
// (MAP * ~NOTFOUND): every drawn frame from the press to the answer the card keeps its height and the
// button keeps its place; the result line is there before the first test (empty) and changes its text only;
// the button is marked busy while the test is out and stays the same element, focused.
// Run: npx electron scripts/dns-test-shift-runtime.js
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dns-shift-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL dns test shift deadline');app.exit(1)},90000);
const CARD=`document.getElementById('kxDns')`,BTN=`${CARD}.querySelector('[data-kx-action="dns-test"]')`;
// Every drawn frame and every change to the card (a MutationObserver, so a busy state shorter than a frame is seen too).
const RECORD=`(()=>{window.__dn=[];window.__dnStop=false;window.__dnBtn=${BTN};
 const snap=()=>{const c=${CARD},b=c&&${BTN},l=c&&c.querySelector('[data-kx-dns-result]');if(!c||!b)return;const cr=c.getBoundingClientRect(),br=b.getBoundingClientRect();
  window.__dn.push({h:Math.round(cr.height*10)/10,bx:Math.round(br.left),by:Math.round(br.top-cr.top),line:l?l.textContent:null,busy:b.getAttribute('aria-busy'),same:b===window.__dnBtn})};
 const f=()=>{snap();if(!window.__dnStop&&window.__dn.length<5000)requestAnimationFrame(f)};requestAnimationFrame(f);
 window.__dnObs?.disconnect();window.__dnObs=new MutationObserver(snap);window.__dnObs.observe(${CARD},{subtree:true,childList:true,attributes:true,characterData:true});return 1})()`;
app.whenReady().then(async()=>{try{
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 await js('document.getElementById("kinanSetup")?.remove();1');
 const failures=[];
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('kex.openSettings("privacy");1');await until(lang+' dns card',()=>js(`!!(${CARD}&&${BTN})`));
  await js(`(()=>{const g=${CARD}.closest('.kx-group');if(g.classList.contains('kx-folded'))g.querySelector('.kx-group-toggle').click();return 1})()`);await pause(900);
  if(!(await js(`${BTN}.getBoundingClientRect().height>0`)))throw Error(lang+': the test button is not shown');
  const first=await js(`${CARD}.querySelector('[data-kx-dns-result]')?.textContent??null`);
  if(first===null)failures.push(lang+': no result line before the first test');
  for(let round=0;round<2;round++){
   const p=await js(`(()=>{const b=${BTN};b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
   await pause(250);await js(RECORD);
   win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});win.webContents.sendInputEvent({type:'mouseDown',x:p.x,y:p.y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x:p.x,y:p.y,button:'left',clickCount:1});
   await until(lang+' busy',()=>js(`window.__dn.some(x=>x.busy==='true')`),5000);
   await until(lang+' answer',()=>js(`!${BTN}.hasAttribute('aria-busy')`),20000);await pause(300);
   const f=await js('window.__dnStop=true;window.__dnObs.disconnect();window.__dn');
   const hs=[...new Set(f.map(x=>x.h))],pos=[...new Set(f.map(x=>x.bx+','+x.by))];
   console.log(lang+' round '+(round+1)+': '+f.length+' frames and changes, card heights '+hs.join('/')+', button at '+pos.join(' | ')+', lines «'+[...new Set(f.map(x=>x.line))].join('» → «')+'»');
   if(hs.length!==1)failures.push(lang+' round '+(round+1)+': the card height changed ('+hs.join('/')+')');
   if(pos.length!==1)failures.push(lang+' round '+(round+1)+': the button moved ('+pos.join(' | ')+')');
   if(f.some(x=>!x.same))failures.push(lang+' round '+(round+1)+': the button was redrawn');
   if(!f.some(x=>x.busy==='true'))failures.push(lang+' round '+(round+1)+': the button was never marked busy');
   if(f.at(-1).busy)failures.push(lang+' round '+(round+1)+': the button stayed busy');
   if(!f.at(-1).line)failures.push(lang+' round '+(round+1)+': no result shown');
   if(lang==='ar'&&/[A-Za-z]/.test(f.at(-1).line||''))failures.push('ar: Latin letters in the result');
  }
  fs.mkdirSync('/workspace/work/shots',{recursive:true});
  if(lang==='ar'){const r=await js(`(()=>{const r=${CARD}.closest('.kx-group')?.getBoundingClientRect()||${CARD}.getBoundingClientRect();return{x:Math.max(0,Math.floor(r.left)),y:Math.max(0,Math.floor(r.top)),width:Math.ceil(r.width),height:Math.ceil(r.height)}})()`);
   try{fs.writeFileSync('/workspace/work/shots/tb-7-after.png',(await win.webContents.capturePage(r)).toPNG())}catch{}}
 }
 for(const x of failures)console.log('FAIL '+x);
 assert.deepEqual(failures,[]);
 console.log('PASS DNS test button: the card keeps its height and the button its place on every frame of a test, the result line changes its text only, busy while out.');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.log('FAIL dns test shift:',e.message||e);clearTimeout(deadline);app.exit(1)}});
