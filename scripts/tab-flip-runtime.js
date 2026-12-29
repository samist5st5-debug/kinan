'use strict';
// Agreed motion 3b (owner 2026-12-09): the current tab in the top strip (a wide pill among circles, design-tabs.css
// «Islands») used to grow and shrink by animating width / max-width / flex-basis for .38s, so every tab re-laid out on every
// frame. Now the layout takes its final widths at once and the change plays FLIP style (tab-flow.js flipStrip): tabs slide
// with transform, the new pill opens with a clip. Quick clicks are interruptible: a second pick mid-glide starts each tab
// from where it is drawn. Per drawn frame, Arabic and English:
//  - no CSS transition of width / max-width / flex-basis runs on a tab, and every tab has its final layout width on the first
//    frame after the pick (no layout animation);
//  - the tabs do glide (in-between places) and end where the layout puts them;
//  - two picks 70ms apart: no tab jumps (its drawn start edge moves less than 40px between two frames);
//  - reduced motion: nothing animates.
// Run: npm run check:tab-flip
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tab-flip-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><title>T'+req.url.replace(/\W/g,'')+'</title><body style="background:#ddd">')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL tab flip deadline');app.exit(1)},110000);
// Per frame: each tab (by id) drawn box (transform and clip included: the clip's visible part) and layout width, and any
// CSS transition of a layout property on a tab.
const RECORD=`(()=>{window.__tf=[];const f=()=>{const tabs={};let lay=0;
 for(const t of document.querySelectorAll('.tabstrip:not(#verticalTabs) #tabs .tab[data-activate]')){const r=t.getBoundingClientRect(),cs=getComputedStyle(t);
  let l=r.left,w=r.width;const m=/inset\\(([-\\d.]+)px ([-\\d.]+)px ([-\\d.]+)px ([-\\d.]+)px/.exec(cs.clipPath);if(m){l+=+m[4];w-=(+m[2])+(+m[4])}
  tabs[t.dataset.activate]={l:Math.round(l*10)/10,r:Math.round((l+w)*10)/10,lw:t.offsetWidth}}
 const fades=document.getAnimations().filter(a=>a instanceof CSSTransition&&a.effect?.target?.closest?.('#tabs')&&/width|flex/.test(a.transitionProperty)).map(a=>a.transitionProperty);
 window.__tf.push({t:performance.now(),tabs,fades});if(window.__tf.length<120)requestAnimationFrame(f)};requestAnimationFrame(f);return 1})()`;
const ids=()=>js(`[...document.querySelectorAll('.tabstrip:not(#verticalTabs) #tabs .tab[data-activate]')].map(t=>t.dataset.activate)`);
const pick=id=>js(`(()=>{const t=document.querySelector('.tabstrip:not(#verticalTabs) #tabs .tab[data-activate="${id}"]');t.dispatchEvent(new MouseEvent('click',{bubbles:true}));return 1})()`);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:800});await pause(400);
 await js('document.getElementById("kinanSetup")?.remove();pref.verticalTabs=false;pref.tabHoverPreview=false;save();kex.sync();render();1');
 const port=server.address().port;for(let i=0;i<5;i++){await js(`kinan.newTab('http://127.0.0.1:${port}/p${i}');1`);await pause(150)}
 await pause(800);
 const failures=[];
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(700);
  const all=await ids();if(all.length<5){failures.push(lang+': only '+all.length+' tabs');continue}
  // One pick.
  await pick(all[0]);await pause(700);
  await js(RECORD);await pick(all[3]);await pause(1200);
  let frames=await js('window.__tf');
  const end=await js(`Object.fromEntries([...document.querySelectorAll('.tabstrip:not(#verticalTabs) #tabs .tab[data-activate]')].map(t=>{const r=t.getBoundingClientRect();return[t.dataset.activate,{l:Math.round(r.left*10)/10,lw:t.offsetWidth}]}))`);
  const fades=[...new Set(frames.flatMap(f=>f.fades))];if(fades.length)failures.push(lang+': layout transitions still run on tabs: '+fades.join(','));
  const changed=frames.findIndex(f=>f.tabs[all[3]]&&f.tabs[all[3]].lw===end[all[3]].lw);
  if(changed<0)failures.push(lang+': the new current tab never had its final width');
  else for(const f of frames.slice(changed))for(const [id,b] of Object.entries(f.tabs))if(end[id]&&b.lw!==end[id].lw){failures.push(lang+': tab '+id+' layout width animates ('+b.lw+' -> '+end[id].lw+')');break}
  const places=new Set(frames.map(f=>f.tabs[all[1]]?.l));if(places.size<4)failures.push(lang+': the tabs do not glide (tab '+all[1]+' places '+[...places].join(',')+')');
  const last=frames.at(-1);for(const [id,b] of Object.entries(last.tabs))if(end[id]&&Math.abs(b.l-end[id].l)>1){failures.push(lang+': tab '+id+' ends at '+b.l+', its place is '+end[id].l);break}
  // Two quick picks: no jump between frames.
  await js(RECORD);await pick(all[1]);await pause(70);await pick(all[4]);await pause(1200);
  frames=await js('window.__tf');
  let worst={d:0};
  for(let i=1;i<frames.length;i++)for(const [id,b] of Object.entries(frames[i].tabs)){const p=frames[i-1].tabs[id];if(!p)continue;
   const edge=lang==='ar'?['r','r']:['l','l'],d=Math.abs(b[edge[0]]-p[edge[1]]);if(d>worst.d)worst={d,id,i,from:p,to:b}}
  if(worst.d>=40)failures.push(lang+': a tab jumped '+worst.d+'px between two frames on a quick second pick '+JSON.stringify(worst));
  console.log('measured '+lang+': first pick, '+places.size+' places for one circle; quick picks, largest move between frames '+worst.d+'px');
  // Reduced motion: no animation at all.
  await js('pref.reducedMotion=true;kex.appearance();1');await until('reduced',()=>js('document.body.classList.contains("kx-reduced-motion")'));
  await pick(all[2]);await pause(30);
  const anims=await js(`document.getAnimations().filter(a=>a.effect?.target?.closest?.('#tabs')&&a.playState==='running').length`);
  if(anims)failures.push(lang+': '+anims+' tab animations run under reduced motion');
  await js('pref.reducedMotion=false;kex.appearance();1');await pause(300);
 }
 for(const f of failures)console.log('FAIL '+f);
 assert.deepEqual(failures,[]);
 console.log('PASS tab flip runtime: the current tab changes by transform and clip only (no width animation), interruptible, still under reduced motion.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL tab flip:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
