'use strict';
// Owner 2026-12-11 (Windows): the switches' knob was black ("gloomy") on the default gradient accent: the knob took
// contrast-color(accent), which picks black for every mid-tone accent. A knob (and a filled icon button) is white on
// the accent and turns dark only when the accent itself is light. Every palette colour, light and dark theme.
// Run: npm run check:controls-ink
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-controls-ink-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL controls ink deadline');app.exit(1)},150000);
const READ=`(()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
 const rgb=v=>{c.clearRect(0,0,1,1);c.fillStyle='#000';c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3)};
 const sw=[...document.querySelectorAll('.kx-toggle input[type="checkbox"]:checked')].find(e=>e.offsetWidth>0);
 return{accent:rgb(getComputedStyle(sw).backgroundColor),knob:rgb(getComputedStyle(sw,'::after').backgroundColor),grad:document.body.dataset.lookAccentGradient||''}})()`;
const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(500);
 await js('kex.openSettings("appearance")');await until('a switch that is on',()=>js(`[...document.querySelectorAll('.kx-toggle input[type="checkbox"]:checked')].some(e=>e.offsetWidth>0)`));
 const bad=[];let checked=0;
 for(const gradient of [true,false])for(const theme of ['soft','midnight'])for(const accent of await js('KINAN_THEME.colors')){
  await js('(()=>{pref.look=Object.assign({},pref.look,{accent:'+JSON.stringify(accent)+',accentGradient:'+gradient+'});setTheme('+JSON.stringify(theme)+');applyTheme();return 1})()');await pause(60);
  const m=await js(READ);checked++;
  const light=lum(m.accent)>0.5,knob=lum(m.knob);
  if(light?knob>0.2:knob<0.9)bad.push(theme+'/'+accent+(gradient?'/gradient':'')+' accent='+m.accent+' knob='+m.knob);
 }
 assert.deepEqual(bad,[],'the knob is white on the accent (dark only on a light accent)');
 console.log('PASS controls ink: '+checked+' accent/theme/gradient combinations');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
