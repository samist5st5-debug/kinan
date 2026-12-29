'use strict';
// Agreed motion 3a (owner 2026-12-09): picking an option of a segmented control in settings (kinan-experience.js
// segmented()) slides one shared pill from the old option to the new one, transform only, on the spring curve
// (--ease-spring), instead of the old option's fill blinking out and the new one's blinking in. Reduced motion: no pill.
// Per drawn frame, Arabic and English: the pill passes through in-between places, only transform animates, the pill wears
// the selected option's own fill (no new colour), it ends exactly on the new option and is gone after; with KINAN's reduced
// motion nothing slides.
// Run: npm run check:seg-pill
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-seg-pill-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL seg pill deadline');app.exit(1)},100000);
// The control under test: the colour tint strip in Customize (four options, harmless to change).
const SEG=`document.querySelector('#customizeModal .kx-seg:has([data-kx-look-tint])')`;
const RECORD=`(()=>{window.__seg=[];const f=()=>{const s=${SEG},p=s&&s.querySelector('.kx-seg-pill');
 window.__seg.push(p?{x:p.getBoundingClientRect().left,w:p.getBoundingClientRect().width,anims:p.getAnimations().map(a=>a.effect.getKeyframes().flatMap(k=>Object.keys(k).filter(n=>!['offset','easing','composite','computedOffset'].includes(n)))).flat(),bg:getComputedStyle(p).backgroundColor}:null);
 if(window.__seg.length<90)requestAnimationFrame(f)};requestAnimationFrame(f);return 1})()`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 await js('document.getElementById("kinanSetup")?.remove();1');
 const failures=[];
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('kex.openCustomize("colors");1');await until(lang+' customize',()=>js(SEG+'!==null'));await pause(500);
  for(const [from,to] of [['none','strong'],['strong','soft']]){
   await js(`${SEG}.querySelector('[data-kx-look-tint="${from}"]').click();1`);await pause(600);
   await js(RECORD);await js(`${SEG}.querySelector('[data-kx-look-tint="${to}"]').click();1`);await pause(1600);
   const frames=await js('window.__seg'),pills=frames.filter(Boolean);
   const end=await js(`(()=>{const b=${SEG}.querySelector('button.selected').getBoundingClientRect();return{x:b.left,w:b.width,bg:getComputedStyle(${SEG}.querySelector('button.selected')).backgroundColor,left:!!${SEG}.querySelector('.kx-seg-pill')}})()`);
   const xs=[...new Set(pills.map(p=>Math.round(p.x)))];
   const tag=lang+' '+from+'->'+to;
   if(xs.length<4)failures.push(tag+': the pill does not slide (positions '+xs.join(',')+')');
   const props=[...new Set(pills.flatMap(p=>p.anims))];
   if(props.some(p=>p!=='transform'))failures.push(tag+': the pill animates '+props.join(',')+' (transform only)');
   const last=pills.at(-1);if(last&&(Math.abs(last.x-end.x)>1.5||Math.abs(last.w-end.w)>1.5))failures.push(tag+': the pill does not end on the new option '+JSON.stringify({last,end}));
   if(pills.length&&pills.some(p=>p.bg!==pills[0].bg))failures.push(tag+': the pill changes colour while it slides');
   if(pills.length&&pills[0].bg!==end.bg)failures.push(tag+': the pill wears '+pills[0].bg+', the selected option '+end.bg);
   if(end.left)failures.push(tag+': the pill stays after the slide');
   console.log('measured '+tag+': '+pills.length+' frames with the pill, '+xs.length+' places');
  }
  // Reduced motion: no pill at all.
  await js('pref.reducedMotion=true;kex.appearance();1');await until('reduced',()=>js('document.body.classList.contains("kx-reduced-motion")'));
  await js(RECORD);await js(`${SEG}.querySelector('[data-kx-look-tint="none"]').click();1`);await pause(800);
  if((await js('window.__seg')).some(Boolean))failures.push(lang+': a pill slides under reduced motion');
  await js('pref.reducedMotion=false;kex.appearance();1');
  console.log('OK seg pill '+lang);
 }
 for(const f of failures)console.log('FAIL '+f);
 assert.deepEqual(failures,[]);
 console.log('PASS seg pill runtime: one shared pill slides between the options of a segmented control, transform only, in the option\'s own fill; still under reduced motion.');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.log('FAIL seg pill:',e.message||e);clearTimeout(deadline);app.exit(1)}})();
