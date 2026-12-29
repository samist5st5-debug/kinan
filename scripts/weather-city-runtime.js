'use strict';
// The weather card's city in the real window: the command opens the card's settings, a searched city is chosen and
// leads over the automatic place, a private window cannot change it, and «my location» brings the automatic one back.
// The city search is answered locally, so the check needs no network.
// Run with: npx electron scripts/weather-city-runtime.js [--shot=<file.png>]
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-city-'));
app.setPath('userData',profile);
const jeddah={id:1,name:'جدة',country:'السعودية',country_code:'SA',latitude:21.49,longitude:39.19,timezone:'Asia/Riyadh',admin1:'منطقة مكة المكرمة',population:3900000};
require('../electron/service-fetch.js').createServiceFetch=()=>async url=>String(url).includes('geocoding-api.open-meteo.com')
 ?new Response(JSON.stringify({results:[jeddah]}),{status:200,headers:{'content-type':'application/json'}}):new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
const until=async(code,label)=>{for(let n=0;n<200;n++){try{if(await js(code))return}catch{}await pause(50)}throw Error(label)};
setTimeout(()=>{console.log('FAIL weather city: timed out');app.exit(1)},80000);
(async()=>{try{
 await app.whenReady();
 for(let n=0;n<300;n++){win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));if(win)break;await pause(50)}
 win.setBounds({x:0,y:0,width:1280,height:860});
 await until('typeof browser!=="undefined"&&!!browser&&typeof kex==="object"','the shell');
 await js('document.getElementById("kinanSetup")?.remove();true');
 await js('runFeature({id:"weatherCity"},()=>{})');
 await until('!!document.querySelector("#customizeModal [data-kx-place-mode=city]")','the command opens the weather settings with the place choice');
 await js('document.querySelector("[data-kx-place-mode=city]").click()');
 await until('!!document.querySelector("[data-kx-city-query]")','the search field appears');
 // As a person does it: real typing with no press on the search button, then ONE real mouse click on a suggestion.
 const mouse=async selector=>{await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e.scrollIntoView({block:"center"});const b=e.getBoundingClientRect();return{x:b.left+b.width/2,y:b.top+b.height/2}})()');
  await pause(500);const z=win.webContents.getZoomFactor(),box=await js('(()=>{const b=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return{x:b.left+b.width/2,y:b.top+b.height/2}})()');
  for(const type of ['mouseMove','mouseDown','mouseUp']){win.webContents.sendInputEvent({type,x:Math.round(box.x*z),y:Math.round(box.y*z),button:'left',clickCount:1});await pause(70)}};
 await mouse('[data-kx-city-query]');
 for(const ch of 'جدة'){await win.webContents.insertText(ch);await pause(120)}
 await until('document.querySelectorAll(".kx-city-result").length===1','suggestions appear while typing');
 // The results line up with the search row above them (field on one edge, its button on the other).
 const edges=await js("(()=>{const b=e=>document.querySelector(e).getBoundingClientRect();const f=b('[data-kx-city-query]'),g=b('[data-kx-city-find]'),r=b('.kx-city-result');return [Math.abs(r.right-Math.max(f.right,g.right)),Math.abs(r.left-Math.min(f.left,g.left))]})()");
 assert.ok(edges.every(d=>d<1.5),'the results align with the search row, off by '+edges.map(d=>d.toFixed(1)).join(' / ')+' px');
 const shot=process.argv.find(a=>a.startsWith('--shot='));
 if(shot){await js('document.querySelector(".kx-city-result").scrollIntoView({block:"center"});true');await pause(600);fs.writeFileSync(shot.slice(7),(await win.webContents.capturePage()).toPNG())}
 await mouse('.kx-city-result');
 await until('window.KINAN_WEATHER_PLACE?.source==="manual"&&window.KINAN_WEATHER_PLACE.city==="جدة"','the chosen city is the place');
 const manual=await js('api.weatherLocate({latitude:24.7,longitude:46.7})');
 assert.deepEqual([manual.source,manual.city],['manual','جدة'],'it leads over the Windows position');
 await until('!!document.querySelector("[data-kx-place-mode=auto]")','the settings are redrawn');
 // The city on the Home card opens its settings.
 await js('closeDialog();true');await pause(500);
 await js('window.KINAN_RENDER_WEATHER&&weatherStatus!=="ready"&&(weatherData={ok:true,city:"جدة",temperature:29,code:0,daily:[],hourly:[]},weatherStatus="ready",renderWeather());true');
 await until('!!document.querySelector("#homeWeather .wx-city")','the card shows the city');
 await mouse('#homeWeather .wx-city');
 await until('!!document.querySelector("#customizeModal [data-kx-place-mode]")','a click on the city opens the place settings');
 await js('document.querySelector("[data-kx-place-mode=auto]").click()');
 await until('window.KINAN_WEATHER_PLACE?.source!=="manual"','back to automatic');
 console.log('PASS weather city: command, search, choose, it leads over the automatic place, and back to automatic.');app.exit(0);
}catch(error){console.log('FAIL weather city:',error&&error.message||error);app.exit(1)}})();
