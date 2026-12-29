'use strict';
// Choices keep the chosen one in sight (owner 2026-12-22: in Customize, the theme mode and the search engine picker the
// chosen option disappeared while the pointer moved over the options). Real pointer moves on a real window, Arabic, light
// and dark: for every choice group of Customize and Settings that wears the legal-switch chosen look (segmented strips,
// the Light / Dark / Device tiles, search engines, card styles, the legal switch), the chosen option is read as drawn
// (pixels) and as styled, at rest, under the pointer and while the pointer is on another option; then one option is picked
// and the same is read again on the new chosen one (Customize patches its window in place, which once stripped the
// highlight marks). Fails when the chosen option changes under the pointer, when it looks like a plain option or like the
// pointed one, or when pointing at an option shows nothing. kinan-motion.css §15; static half in scripts/motion-system-qa.js.
// Run: npm run check:choice-hover (Xvfb or a desktop; a headless backend draws no pointer hover).
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-choice-hover-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.log('FAIL choice hover: deadline');app.exit(1)},170000);
// The groups under test: where they live and the option selector. Each must have one chosen option and a plain one.
const GROUPS=[
 ['customize','modes','.kx-mode-tiles','.kx-mode-tile'],
 ['customize','colors','.kx-choices.kx-seg:has([data-kx-look-tint])','button'],
 ['customize','corners','.kx-choices.kx-seg:has([data-kx-look-radius])','button'],
 ['customize','homesearch','.search-engine-grid','.engine-option'],
 ['customize','cards','.kx-card-modes','.kx-card-mode'],
 ['settings','appearance','.kx-choices.kx-seg:has([data-kx-theme])','button'],
 ['settings','search','.search-engine-grid','.engine-option'],
 ['settings','legal','.legal-switch','.legal-switch-item']];
const CHOSEN='.selected,[aria-checked="true"],[aria-pressed="true"],[aria-selected="true"]';
// Settings is a page under the Customize window: the window closes first, as a person would close it
const open=(where,page)=>where==='customize'?`kex.openCustomize(${JSON.stringify(page)});1`:`document.querySelector('#customizeModal [data-close-dialog]')?.click();kex.openSettings(${JSON.stringify(page)});1`;
const scope=where=>where==='customize'?'#customizeModal':'#settingsView';
async function move(x,y){win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(x),y:Math.round(y)});await pause(420)}
// the option's own drawn fill: one pixel at its bottom centre (under the label, clear of icons and of tips above it)
async function pixel(r){const img=await win.webContents.capturePage({x:Math.round(r.x+r.w/2),y:Math.round(r.y+r.h-3),width:1,height:1});const d=img.toBitmap();return[d[2],d[1],d[0]]}
const dist=(a,b)=>a.reduce((s,v,i)=>s+Math.abs(v-b[i]),0);
async function read(host,item,scroll){
 return js(`(()=>{const h=document.querySelector(${JSON.stringify(host)});if(!h)return null;if(${!!scroll})h.scrollIntoView({block:'center',behavior:'instant'});
  const items=[...h.querySelectorAll(':scope>'+${JSON.stringify(item)})].filter(e=>e.getBoundingClientRect().width>4);
  const c=items.find(e=>e.matches(${JSON.stringify(CHOSEN)})),p=items.filter(e=>e!==c&&!e.matches(${JSON.stringify(CHOSEN)}));
  if(!c||p.length<2)return null;const box=e=>{const r=e.getBoundingClientRect();return{x:r.left,y:r.top,w:r.width,h:r.height}};
  const look=e=>{const s=getComputedStyle(e);return[s.backgroundColor,s.boxShadow,s.color,s.fontWeight].join('|')};
  return{c:box(c),p:box(p[0]),q:box(p[1]),cl:look(c),ci:items.indexOf(c),pi:items.indexOf(p[0]),qi:items.indexOf(p[1])}})()`);
}
async function check(tag,host,item,failures){
 let g=await read(host,item,true);if(!g){failures.push(tag+': group not found or no chosen + two plain options');return null}
 await pause(450);g=await read(host,item);
 await move(4,4);const rest=await pixel(g.c),plain=await pixel(g.p);const lookRest=g.cl;
 await move(g.c.x+g.c.w/2,g.c.y+g.c.h/2);const self=await pixel(g.c);const lookSelf=(await read(host,item)).cl;
 await move(g.p.x+g.p.w/2,g.p.y+g.p.h/2);const other=await pixel(g.c),pointed=await pixel(g.p);const lookOther=(await read(host,item)).cl;
 await move(4,4);
 const say=(what,x)=>failures.push(tag+': '+what+' '+JSON.stringify(x));
 if(dist(rest,self)>9||lookRest!==lookSelf)say('the chosen option changes under the pointer',{rest,self,lookRest,lookSelf});
 if(dist(rest,other)>9||lookRest!==lookOther)say('the chosen option changes while another option is pointed at',{rest,other,lookRest,lookOther});
 if(dist(rest,plain)<=12)say('the chosen option looks like a plain one',{rest,plain});
 if(dist(other,pointed)<=24)say('the chosen option looks like the pointed one',{chosen:other,pointed});
 if(dist(plain,pointed)<=6)say('pointing at an option shows nothing',{plain,pointed});
 console.log('measured '+tag+': chosen '+rest+' plain '+plain+' pointed '+pointed);
 return g;
}
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1400,height:900});win.focus();await pause(400);
 await js('document.getElementById("kinanSetup")?.remove();kinan.setLanguage("ar");1');await until('language',()=>js('document.documentElement.lang==="ar"'));
 const failures=[];
 for(const dark of [false,true]){
  await js(`pref.theme=${JSON.stringify(dark?'midnight':'soft')};save();applyTheme();kex.appearance();1`);await pause(500);
  for(const [where,page,host,item] of GROUPS){
   const tag=(dark?'dark ':'light ')+where+' '+page+' '+host;
   await js(open(where,page));await pause(where==='settings'?1200:700);
   const sel=scope(where)+' '+host;
   const g=await check(tag,sel,item,failures);
   // pick another option (a theme tile would flip the mode under test: the strips and lists only), then read again
   if(g&&!/mode-tile|data-kx-theme/.test(host)){
    await move(g.q.x+g.q.w/2,g.q.y+g.q.h/2);win.webContents.sendInputEvent({type:'mouseDown',x:Math.round(g.q.x+g.q.w/2),y:Math.round(g.q.y+g.q.h/2),button:'left',clickCount:1});
    win.webContents.sendInputEvent({type:'mouseUp',x:Math.round(g.q.x+g.q.w/2),y:Math.round(g.q.y+g.q.h/2),button:'left',clickCount:1});await pause(900);
    const after=await check(tag+' after a pick',sel,item,failures);
    if(after&&after.ci!==g.qi)failures.push(tag+': the pick did not take ('+after.ci+' vs '+g.qi+')');
    if(after){// put the first choice back
     await js(`document.querySelectorAll(${JSON.stringify(sel+'>'+item)})[${g.ci}]?.click();1`);await pause(500);}
   }
  }
 }
 // the highlight marks survive Customize's in-place patch: every choice host still answers the pointer after page changes
 await js(open('customize','homesearch'));await pause(600);await js(open('customize','cards'));await pause(600);await js(open('customize','homesearch'));await pause(600);
 const marks=await js(`[...document.querySelectorAll('#customizeModal .search-engine-grid,#customizeModal .kx-custom-card')].map(h=>(h.className.split(' ')[0])+':'+(h.dataset.kmHl?'ok':'lost'))`);
 for(const m of marks)if(!m.endsWith(':ok'))failures.push('Customize patch stripped a highlight host: '+m);
 for(const f of failures)console.log('FAIL '+f);
 if(failures.length){clearTimeout(deadline);app.exit(1);return}
 console.log('PASS choice hover runtime: every choice group keeps its chosen option unchanged under the pointer, distinct from a plain and from the pointed option, light and dark, before and after a pick.');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.log('FAIL choice hover:',e.message||e);clearTimeout(deadline);app.exit(1)}})();
