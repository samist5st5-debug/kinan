'use strict';
// Live check (owner, Windows 0.9.166, bug 16): closing the Home search suggestions pulled the dim with it: the Home card was
// zoomed (scale 1.03) and blurred while the field had focus and shrank back over half a second on close, so a band slid in
// at the card's top edge. The dim and the list must close in place: the Home card never moves or changes size (open or
// close), the dim only fades, and the list fades where it was (it takes no press meanwhile), in Arabic and English.
// Run: npm run check:home-suggest-close
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-home-suggest-close-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',
 bookmarks:[{id:'b1',title:'Example one',url:'https://example.com/one'},{id:'b2',title:'Example two',url:'https://example.com/two'}]}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL home suggest close deadline');app.exit(1)},120000);
// Every animation frame for ms: the Home card's box, its transform, the dim's alpha, the list copy's box and opacity.
const FRAMES=ms=>`new Promise(done=>{const out=[],end=performance.now()+${ms},card=document.querySelector('#homeView .background');
 const step=()=>{const r=card.getBoundingClientRect(),cs=getComputedStyle(card),dim=getComputedStyle(card,'::after').backgroundColor,
  ghost=document.querySelector('#homeSuggest.suggest-leaving'),g=ghost?.getBoundingClientRect();
  const a=(dim.match(/[\\d.]+/g)||[]).map(Number);
  out.push({box:[r.x,r.y,r.width,r.height].map(n=>Math.round(n*10)/10).join(','),transform:cs.transform,filter:cs.filter,
   dim:/rgba|\\//.test(dim)?(a[3]??0):(dim==='transparent'?0:1),field:document.getElementById('quickSearch').classList.contains('suggest-open'),ghost:ghost?{box:[g.x,g.y,g.width,g.height].map(n=>Math.round(n)).join(','),opacity:+getComputedStyle(ghost).opacity}:null});
  if(performance.now()<end)requestAnimationFrame(step);else done(out)};requestAnimationFrame(step)})`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&homeActive()')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(600);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(500);
  const rest=await js(FRAMES(60));const box=rest[0].box;
  await js(`(()=>{const q=document.getElementById('query');q.focus();q.value='example';q.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  await until(lang+' suggestions open',()=>js(`!document.getElementById('homeSuggest').hidden&&document.querySelectorAll('#homeSuggest .address-suggest-row').length>0`));
  const opening=await js(FRAMES(700));
  const open=opening[opening.length-1];
  for(const f of opening)assert.equal(f.box,box,lang+' opening: the Home card does not move or grow (was '+box+', got '+f.box+' transform '+f.transform+')');
  assert(open.dim>0.05,lang+' open: the Home card is dimmed while the field has focus (dim '+open.dim+')');
  assert.equal(open.filter,'none',lang+' open: no filter on the Home card itself (a blur needs a zoom to hide its soft edges)');
  const listBox=await js(`(()=>{const r=document.getElementById('homeSuggest').getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round).join(',')})()`);
  // Close: focus leaves the field (a click elsewhere on Home).
  const closing=js(FRAMES(900));await js(`document.getElementById('query').blur();1`);const frames=await closing;
  for(const f of frames)assert.equal(f.box,box,lang+' closing: the Home card stays where it is (no slide; got '+f.box+' transform '+f.transform+')');
  const dims=frames.map(f=>f.dim);
  for(let i=1;i<dims.length;i++)assert(dims[i]<=dims[i-1]+0.002,lang+' closing: the dim only fades out ('+dims.slice(0,i+1).join(' → ')+')');
  assert(dims[dims.length-1]<0.01,lang+' closed: no dim is left ('+dims[dims.length-1]+')');
  assert(dims.some(d=>d>0.01&&d<open.dim-0.01),lang+' closing: the dim fades (not cut at once): '+dims.join(','));
  const ghosts=frames.filter(f=>f.ghost);
  assert(ghosts.length>=2,lang+' closing: the list fades out where it was (it fades for a moment before it closes)');
  for(const f of ghosts){assert.equal(f.ghost.box,listBox,lang+' closing: the fading list does not move');assert(f.field,lang+' closing: the field and the fading list stay one card')}
  for(let i=1;i<ghosts.length;i++)assert(ghosts[i].ghost.opacity<=ghosts[i-1].ghost.opacity+0.002,lang+' closing: the list only fades');
  assert.equal(frames[frames.length-1].ghost,null,lang+' closed: the fade is over');
  assert(await js(`document.getElementById('homeSuggest').hidden&&!document.getElementById('quickSearch').classList.contains('suggest-open')`),lang+' closed: the list is closed');
  // Esc closes the same way, and reopening at once never leaves a copy behind.
  await js(`(()=>{const q=document.getElementById('query');q.focus();q.value='example';q.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  await until(lang+' reopened',()=>js(`!document.getElementById('homeSuggest').hidden`));
  await js(`document.getElementById('query').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));1`);
  await js(`(()=>{const q=document.getElementById('query');q.focus();q.value='example';q.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  await until(lang+' reopened after Esc',()=>js(`!document.getElementById('homeSuggest').hidden`));
  assert.equal(await js(`document.querySelectorAll('#homeSuggest.suggest-leaving').length`),0,lang+' typing again keeps the list at once (no fade left on it)');
  await js(`document.getElementById('query').blur();1`);await pause(700);
  console.log('OK home suggest close '+lang);
 }
 console.log('PASS home suggest close runtime');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
