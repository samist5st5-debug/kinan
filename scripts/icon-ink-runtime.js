'use strict';
// Live check (Electron): toolbar icons are drawn in the theme's icon ink (owner 2026-12-06). ui/kinan-icons.css fixed
// --ki-ink at #111 (light) / #f4f5f7 (dark, midnight, private) and `.toolbar-button .ki{color:var(--ki-ink)}` repainted
// every drawn icon with it, so the theme-tinted --icon-ink the buttons carry never reached the line. For the light and
// dark (midnight) themes, a few theme colours, a private window and high contrast, the drawn .ki colour of the toolbar
// buttons equals the button's --icon-ink (--text in high contrast), changes with the theme colour, and reads against the
// toolbar behind it: ≥4.5:1 (at least 3:1 for a non-text mark, which is what WCAG 1.4.11 asks of icons).
// Run: npm run check:icon-ink
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-icon-ink-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(60)}throw Error('Timeout: '+label)}
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
// The drawn colour of each toolbar icon and the ink it should be, as rgb, plus the toolbar's colour sampled beside it.
const PROBE=`(()=>{const cv=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
 const rgb=c=>{cv.clearRect(0,0,1,1);cv.fillStyle='#000';cv.fillStyle=c;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;return[d[0],d[1],d[2]]};
 const hc=document.body.classList.contains('kx-high-contrast');
 return [...document.querySelectorAll('.toolbar-button')].filter(b=>b.getClientRects().length&&b.querySelector('svg.ki')&&!b.matches(':hover,[aria-pressed="true"],.is-active,.on,#windowClose,.nav-update')).slice(0,8).map(b=>{
  const k=b.querySelector('svg.ki'),r=b.getBoundingClientRect(),bs=getComputedStyle(b);
  const want=hc?bs.getPropertyValue('--text').trim():bs.getPropertyValue('--icon-ink').trim();
  return{id:b.id||b.className.toString().slice(0,30),drawn:rgb(getComputedStyle(k).color),want:rgb(want),x:Math.round(r.left+2),y:Math.round(r.top+r.height/2),w:Math.round(r.width)}})})()`;
const L=c=>{const v=c.map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]};
const ratio=(a,b)=>{const x=L(a),y=L(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
async function measure(win,tag){
 const js=c=>win.webContents.executeJavaScript(c,true);
 const items=await js(PROBE);check(items.length>=3,`${tag}: toolbar icons found (${items.length})`);
 const img=await win.webContents.capturePage(),size=img.getSize(),bmp=img.toBitmap(),f=size.width/(await js('innerWidth'));
 // the toolbar's own colour just outside each button (the start side of the button, 4px out), as painted
 const at=(x,y)=>{const i=(Math.round(y*f)*size.width+Math.round(x*f))*4;return[bmp[i+2],bmp[i+1],bmp[i]]};
 let worst=99;
 for(const it of items){
  check(it.drawn.every((v,i)=>Math.abs(v-it.want[i])<=2),`${tag} ${it.id}: drawn icon rgb(${it.drawn}) = theme ink rgb(${it.want})`);
  const bg=at(Math.max(1,it.x-6),it.y),r=ratio(it.drawn,bg);worst=Math.min(worst,r);
  check(r>=3,`${tag} ${it.id}: icon contrast ${r.toFixed(2)}:1 against the toolbar rgb(${bg}) (≥3:1)`);
 }
 console.log(`${tag}: lowest icon contrast ${worst.toFixed(2)}:1`);
 return items.map(i=>i.drawn.join(','));
}
app.whenReady().then(async()=>{try{
 const win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 win.setBounds({x:0,y:0,width:1280,height:760});const js=c=>win.webContents.executeJavaScript(c,true);
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'"));
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");await pause(800);
 win.webContents.sendInputEvent({type:'mouseMove',x:640,y:600});
 const seen={};
 for(const lang of ['ar','en'])for(const theme of ['soft','midnight'])for(const accent of ['meadow','emberRose','goldenHour']){
  const ok=await js(`(()=>{setLanguage('${lang}');pref.look=pref.look||{};pref.look.accent='${accent}';pref.highContrast=false;save();setTheme('${theme}');applyWallpaper();kex.appearance();render();return document.body.classList.contains('dark')===${theme==='midnight'}})()`);
  check(ok,`${lang} ${theme} ${accent}: theme applied`);await pause(700);
  seen[`${lang}|${theme}|${accent}`]=(await measure(win,`${lang} ${theme} ${accent}`))[0];
 }
 for(const theme of ['soft','midnight'])check(new Set(['meadow','emberRose','goldenHour'].map(a=>seen[`ar|${theme}|${a}`])).size>1,`${theme}: the icon ink changes with the theme colour (${['meadow','emberRose','goldenHour'].map(a=>seen[`ar|${theme}|${a}`]).join(' / ')})`);
 // high contrast: --text
 await js("(()=>{pref.highContrast=true;save();setTheme('soft');kex.appearance();render();return 1})()");await pause(700);
 await measure(win,'high contrast light');
 await js("(()=>{pref.highContrast=false;save();kex.appearance();render();return 1})()");await pause(500);
 // a private window
 await js("runCommand('privateWindow');true").catch(()=>0);
 const priv=await until('private window',()=>BrowserWindow.getAllWindows().find(w=>w!==win&&w.webContents.getURL().endsWith('/ui/index.html')),8000).catch(()=>null);
 if(priv){await until('private ui',()=>priv.webContents.executeJavaScript("typeof browser!=='undefined'&&!!browser.activeId&&document.body.classList.contains('private-mode')",true),20000).catch(()=>0);
  priv.setBounds({x:0,y:0,width:1280,height:760});await pause(1200);await measure(priv,'private window')}
 else check(false,'a private window opens for the check');
 console.log(`icon ink: ${passed} passed, ${failures.length} failed`);
 app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
