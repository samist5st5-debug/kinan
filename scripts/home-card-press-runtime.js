'use strict';
// Owner O3 + O4 (2026-12-06), with real mouse input in the real shell: a Home card moves when it is dragged from
// anywhere on its body (the sports card too, not only its edge), after a few pixels of travel; and a press that stays
// still is a click on what is under it: the sports card's rail and expand buttons, the wallpaper card's picture and its
// arrow. Before, the card took the pointer capture on the press, so Chromium sent the click to the card and no button
// inside it worked, and the sports card's body was kept out of dragging. Throwaway profile, no network.
//   npm run check:home-card-press
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {app,BrowserWindow}=require('electron');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-card-press-')));
app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-renderer-backgrounding');
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let w;const js=code=>w.webContents.executeJavaScript(code,true);
async function waitFor(code,label){for(let n=0;n<600;n++){try{if(await js(code))return}catch{}await pause(50)}throw Error('Timeout: '+label)}
const at=(sel,fx=.5,fy=.5)=>js(`(()=>{const n=document.querySelector(${JSON.stringify(sel)});if(!n||!n.getClientRects().length)return null;const r=n.getBoundingClientRect();return{x:r.left+r.width*${fx},y:r.top+r.height*${fy}}})()`);
const send=(type,p,extra={})=>w.webContents.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),button:'left',clickCount:1,...extra});
async function press(p){send('mouseMove',p);await pause(40);send('mouseDown',p);await pause(60)}
async function release(p){send('mouseUp',p);await pause(250)}
async function drag(from,dx,dy){await press(from);for(let i=1;i<=8;i++){send('mouseMove',{x:from.x+dx*i/8,y:from.y+dy*i/8},{modifiers:['leftButtonDown']});await pause(30)}await release({x:from.x+dx,y:from.y+dy})}
// Counts clicks that reach this element itself (as its own handler would see them).
const watch=sel=>js(`(()=>{const n=document.querySelector(${JSON.stringify(sel)});window.__hits=window.__hits||{};window.__hits[${JSON.stringify(sel)}]=0;
 n.addEventListener('click',e=>{window.__hits[${JSON.stringify(sel)}]++;e.preventDefault();e.stopImmediatePropagation()});return true})()`);
const hits=sel=>js(`window.__hits[${JSON.stringify(sel)}]`);
const cardBox=id=>js(`(()=>{const r=document.querySelector('#homeView .hb-card[data-card=${id}]').getBoundingClientRect();return{x:Math.round(r.left),y:Math.round(r.top)}})()`);
const CASES={
 async 'a still press clicks the buttons inside the cards (sports rail and expand, wallpaper picture and arrow)'(){
  const missed=[];
  // The arrow shows once a folder is chosen; the fixture has none, so the card is drawn as it is with one.
  await js(`document.getElementById('homeWallCard').classList.remove('hb-wall-empty')`);
  for(const sel of ['#homeSports .hb-rail-button','#homeSports [data-kc-expand]','#homeWallCard [data-wall-home]','#homeWallCard [data-wall-step]']){
   const p=await at(sel);if(!p){missed.push(sel+' (not drawn)');continue}
   await watch(sel);await press(p);await release(p);
   if(await hits(sel)!==1)missed.push(sel);
  }
  assert.deepEqual(missed,[],'these did not get their click');
 },
 async 'the sports card moves when dragged from the middle of its body'(){
  const before=await cardBox('sports'),p=await at('#homeLeague',.5,.3);assert(p,'the sports body is drawn');
  await drag(p,0,-70); // up: the card sits at the bottom of Home
  const after=await cardBox('sports');
  assert(Math.abs(after.y-before.y)>=40,'moved: '+JSON.stringify({before,after}));
 },
 async 'a sideways swipe on the sports pages stays the swipe: the card does not move'(){
  const p=await at('#homeLeague #kcPanel');if(!p){console.log('     (no pages panel drawn without data: skipped)');return}
  const before=await cardBox('sports');await drag(p,-80,4);
  assert.deepEqual(await cardBox('sports'),before);
 },
 async 'a press on a button that then travels moves the card, and is not a click'(){
  const sel='#homeSports .hb-rail-button',before=await cardBox('sports'),p=await at(sel);assert(p);
  await watch(sel);await drag(p,0,-60);
  assert.equal(await hits(sel),0,'no click after a drag');
  const after=await cardBox('sports');assert(Math.abs(after.y-before.y)>=30,'moved: '+JSON.stringify({before,after}));
 },
};
(async()=>{
 await app.whenReady();
 for(let n=0;n<600&&!w;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));await pause(50)}
 await waitFor(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'&&uiPreferencesRestored`,'shell ready');
 await pause(800);w.unmaximize();w.setBounds({x:0,y:0,width:1400,height:950});await pause(800);
 await js(`(()=>{const st=document.createElement('style');st.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(st)})()`);
 await waitFor(`!document.getElementById('homeView').hidden&&!!document.querySelector('#homeSports:not([hidden]) .hb-rail-button')`,'Home with its cards');
 const failed=[];
 for(const [name,run] of Object.entries(CASES)){
  try{await run();console.log('ok   '+name)}catch(error){failed.push(name);console.log('FAIL '+name+'\n     '+String(error.message).split('\n').join('\n     '))}
 }
 console.log(failed.length?'FAIL home card press: '+failed.length+' of '+Object.keys(CASES).length:'PASS home card press: '+Object.keys(CASES).length+' cases');
 app.exit(failed.length?1:0);
})().catch(error=>{console.error(error&&error.stack||error);app.exit(1)});
setTimeout(()=>{console.error('timed out');app.exit(1)},120000);
