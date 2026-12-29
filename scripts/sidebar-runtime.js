'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-sidebar-qa-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({downloads:[{id:'old-transfer',filename:'interrupted.bin',status:'progressing',at:1,received:1,total:2}]}));
global.fetch=async()=>new Response('{}',{status:503});
let win;const logs=[];app.on('web-contents-created',(_e,w)=>w.on('console-message',e=>{if(String(e.message).includes('[KinanIcons] unknown'))logs.push(e.message)}));
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));const js=code=>win.webContents.executeJavaScript(code,true);
async function until(code){for(let i=0;i<200;i++){try{if(await js(code))return}catch{}await wait(50)}throw Error('Sidebar timeout: '+code)}
(async()=>{try{
 // The Windows runner can take over 10 s to open the first window: wait up to 30 s, then say so.
 await app.whenReady();for(let i=0;i<600;i++){win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));if(win)break;await wait(50)}
 assert(win,'Browser window opened within 30 s');win.setBounds({x:0,y:0,width:1440,height:1000});await until('typeof kex!=="undefined"');
 assert(await js('document.getElementById("downloadCount").hidden && !document.getElementById("downloadsToolbar").classList.contains("has-active")'),'A saved transfer from a previous process is not a live download');
 const out=path.join(root,'docs/screenshots/installer');fs.mkdirSync(out,{recursive:true});
 for(const language of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(language)+')');await until('document.documentElement.lang==='+JSON.stringify(language));
  await js('pref.sidebarVisible=true;kex.sync();render();');await until('document.querySelectorAll("#quickSidebar button svg").length===7');
  const paths=await js('Array.from(document.querySelectorAll("#quickSidebar button svg path.ki-line"),p=>p.getAttribute("d"))');assert.equal(new Set(paths).size,7,'Seven distinct semantic sidebar paths');
  assert(await js('document.querySelector("[data-kx-sidebar=home]").getAttribute("aria-current")==="page"'));
  for(const theme of ['soft','midnight']){
   await js('pref.theme='+JSON.stringify(theme)+';applyTheme();');await wait(100);
   // The rail sits on the left in Arabic and mirrors to the right in English.
   const shotWidth=Math.min(400,win.getContentSize()[0]),shotX=language==='en'?win.getContentSize()[0]-shotWidth:0;
   fs.writeFileSync(path.join(out,'sidebar-'+language+'-'+theme+'.png'),(await win.webContents.capturePage({x:shotX,y:100,width:shotWidth,height:500})).toPNG());
  }
  await js('document.querySelector("[data-kx-sidebar=settings]").click()');await until('!document.getElementById("settingsView").hidden');
  await js('document.querySelector("[data-kx-sidebar=home]").click()');await until('!document.getElementById("homeView").hidden');
  // Auto-hide slides the rail off its own edge (left in Arabic, right in English); hovering that edge brings it back.
  for(const edgeLanguage of ['en','ar']){
  await js('kinan.setLanguage('+JSON.stringify(edgeLanguage)+')');await until('document.documentElement.lang==='+JSON.stringify(edgeLanguage));
  await js('pref.sidebarAutoHide=true;kex.sync();render();');
  const right=edgeLanguage==='en';
  assert.equal(await js('document.body.dataset.kxSide'),right?'right':'left');
  const point=await js('(()=>{const r=document.getElementById("quickSidebar").getBoundingClientRect();return {x:'+(right?'innerWidth-3':'3')+',y:Math.round(r.top+25)}})()');
  const clickX=right?point.x-22:25;
  win.webContents.sendInputEvent({type:'mouseMove',...point});
  await until('new DOMMatrix(getComputedStyle(document.getElementById("quickSidebar")).transform).m41===0');
  win.webContents.sendInputEvent({type:'mouseDown',button:'left',x:clickX,y:point.y,clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',button:'left',x:clickX,y:point.y,clickCount:1});
  await until('document.activeElement?.matches("[data-kx-sidebar=home]")');
  win.webContents.sendInputEvent({type:'mouseMove',x:500,y:point.y});
  await until(right?'new DOMMatrix(getComputedStyle(document.getElementById("quickSidebar")).transform).m41>=40':'new DOMMatrix(getComputedStyle(document.getElementById("quickSidebar")).transform).m41<=-40');
  await js('document.getElementById("query").focus();pref.sidebarAutoHide=false;kex.sync()');
  }
  await js('pref.sidebarAutoHide=true;kex.sync();render();');
  // Keyboard focus still reveals the controls without requiring a pointer.
  await js('document.getElementById("query").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});
  win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  await js('document.querySelector("[data-kx-sidebar=home]").focus()');
  await until('new DOMMatrix(getComputedStyle(document.getElementById("quickSidebar")).transform).m41===0');
  await js('document.getElementById("query").focus();pref.sidebarAutoHide=false;kex.sync()');
  await js('pref.sidebarVisible=false;kex.sync();render();');assert(await js('document.getElementById("quickSidebar").hidden'));
 }
 assert.deepEqual(logs,[]);console.log('PASS actual Electron sidebar: seven distinct library icons, Arabic/English, light/dark, active state, Settings/Home navigation, pointer-click auto-hide, retained keyboard access and complete hide.');app.exit(0);
 }catch(e){console.error(e.stack);app.exit(1)}})();
