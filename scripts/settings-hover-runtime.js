'use strict';
// Real settings navigation, using the shared browser mouse input (synthetic profile, no sites).
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-settings-hover-')));
app.setPath('downloads',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-settings-hover-dl-')));
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{try{
 await app.whenReady();let win;
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));if(win)break;await wait(50)}
 assert(win,'shell starts');const js=code=>win.webContents.executeJavaScript(code,true);
 const until=async(label,fn)=>{for(let i=0;i<100;i++){if(await fn())return;await wait(50)}throw Error(label)};
 await until('settings ready',()=>js('typeof kinan!=="undefined"&&typeof kex!=="undefined"'));
 // Keep the isolated fixture rendered when other desktop windows have focus; avoid startup restoration races.
 win.webContents.setBackgroundThrottling(false);await wait(1000);win.maximize();await until('maximised fixture',()=>win.isMaximized());win.webContents.focus();win.webContents.debugger.attach('1.3');await wait(1000);
 const def='#kx-tab-default',adv='#kxSettingsNav [data-kx-nav-toggle]';
 const move=async(sel)=>{for(let i=0;i<5;i++){const pt=await js('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...pt});await wait(100);if(await js('document.querySelector('+JSON.stringify(sel)+').matches(":hover")'))return}throw Error('Mouse did not reach '+sel)};
 const state=()=>js('(()=>{const n=document.querySelector("#kxSettingsNav"),d=document.querySelector("#kx-tab-default"),a=n.querySelector("[data-kx-nav-toggle]"),p=n.querySelector(":scope>.km-hl"),f=n.querySelector(":scope>.kx-flow"),rect=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]},ink=e=>getComputedStyle(e).backgroundColor;return {pill:rect(p),pillCount:n.querySelectorAll(":scope>.km-hl").length,shown:p.classList.contains("km-on"),def:rect(d),adv:rect(a),defHover:d.matches(":hover"),advHover:a.matches(":hover"),defBg:ink(d),advBg:ink(a),advTagged:a.classList.contains("km-hl-item"),selected:d.getAttribute("aria-selected"),flow:f?{rect:rect(f),visibility:getComputedStyle(f).visibility,display:getComputedStyle(f).display}:null}})()');
 const at=(p,r)=>p.every((v,i)=>Math.abs(v-r[i])<=2);
 // Pointer events and compositor states can settle on separate frames. Wait for the actual pill geometry.
 const settled=async(sel)=>{await move(sel);let result;for(let i=0;i<40;i++){result=await state();if(result.shown&&at(result.pill,sel===def?result.def:result.adv))return result;await wait(50)}throw Error('Shared pill did not reach '+sel+': '+JSON.stringify(result))};
 const transparent=s=>s==='rgba(0, 0, 0, 0)'||s==='transparent';
 for(const lang of ['ar','en'])for(const dark of [false,true])for(const reduced of [false,true]){
  await js('setLanguage('+JSON.stringify(lang)+');setTheme('+JSON.stringify(dark?'midnight':'soft')+');pref.reducedMotion='+reduced+';save();applyTheme();kex.appearance();kex.openSettings("siteApps")');
  await until('advanced heading present',()=>js('!!document.querySelector("#kxSettingsNav [data-kx-nav-toggle]")'));await until('language, theme and reduced motion',()=>js('document.documentElement.lang==='+JSON.stringify(lang)+'&&document.body.classList.contains("dark")==='+dark+'&&document.body.classList.contains("kx-reduced-motion")==='+reduced));
  if(await js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").getAttribute("aria-expanded")==="true"'))await js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").click()');
  await js('(()=>{const n=document.querySelector("#kxSettingsNav");n.scrollTop=n.scrollHeight})()');await wait(350);
  const first=await settled(def);
  const next=await settled(adv);
  const last=await settled(def);
  const details=JSON.stringify({lang,dark,reduced,first,next,last});
  assert(first.defHover&&first.shown&&at(first.pill,first.def),'default row owns pill: '+details);
  assert(next.advHover&&next.advTagged&&next.shown&&at(next.pill,next.adv)&&transparent(next.advBg)&&transparent(next.defBg)&&next.pillCount===1,'advanced row uses the same single pill; not two backgrounds: '+details);
  assert(last.defHover&&last.shown&&at(last.pill,last.def)&&transparent(last.advBg)&&last.pillCount===1,'pill returns to default: '+details);
  assert.equal(last.selected,'false','hover must not select a page');console.log('PASS '+lang+' dark='+dark+' reduced='+reduced+' single shared pill');
  await js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").click()');await until('advanced expands',()=>js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").getAttribute("aria-expanded")==="true"'));
  await js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").click()');await until('advanced collapses',()=>js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").getAttribute("aria-expanded")==="false"'));
 }
 console.log('PASS settings hover: one shared pill between default browser and advanced, AR/EN light/dark reduced motion on/off; expansion and selection unchanged');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}})();
