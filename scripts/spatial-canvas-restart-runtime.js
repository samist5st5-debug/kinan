'use strict';
// Real restart check for the spatial canvas (run by scripts/spatial-canvas-check.js, part of npm run check:canvas).
// Phase 1 (KINAN_CANVAS_PHASE=1): a fresh profile, three tabs (two in a tab group), the board opened, a card dragged,
// a sticky note typed, an arrow drawn between two cards, a link card, a heading and an image clip added; then KINAN quits the normal way
// (app.quit: session + profile written by before-quit). Phase 2 (KINAN_CANVAS_PHASE=2): the same profile starts with
// session restore and the tabs, their card keys, the group, and the board (cards in place, frame, note, arrow, link, heading, image)
// must all come back. The pages come from a server the wrapper keeps running across both phases (no internet).
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path');
const {app}=require('electron');
const PHASE=process.env.KINAN_CANVAS_PHASE,PROFILE=process.env.KINAN_CANVAS_PROFILE,SITE=process.env.KINAN_CANVAS_SITE;
if(!PHASE||!PROFILE||!SITE){console.error('Run through scripts/spatial-canvas-check.js');process.exit(2)}
app.setPath('userData',PROFILE);
const EXPECT=path.join(PROFILE,'canvas-restart-expect.json');
let win,done=false;const failures=[],passed=[];
function finish(error,quit){if(done)return;done=true;if(error)failures.push(error.stack||String(error));
 const label='spatial canvas restart phase '+PHASE;
 if(failures.length)console.error('KINAN CANVAS RESTART CHECK FAILED ('+label+'):\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));
 else console.log('PASS '+label+': '+passed.join('; ')+'.');
 // Phase 1 quits the way a person closes KINAN, so the session and the profile are written by the app itself.
 if(!failures.length&&quit)app.quit();else app.exit(failures.length?1:0)}
setTimeout(()=>finish(Error('timed out')),90000);process.on('uncaughtException',finish);
app.on('browser-window-created',(_e,w)=>{if(!win)win=w});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(100)}}
const shell=code=>win.webContents.executeJavaScript(code);
const isOpen=()=>shell('document.getElementById("kinanCanvas")?.hidden===false');
const saved=()=>shell('window.kinan.canvasState()');
const key=(k,mods)=>{win.webContents.sendInputEvent({type:'keyDown',keyCode:k,modifiers:mods||[]});win.webContents.sendInputEvent({type:'keyUp',keyCode:k,modifiers:mods||[]})};
const mouse=(type,x,y)=>win.webContents.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1});
async function dragBy(from,dx,dy){mouse('mouseDown',from.x,from.y);for(let i=1;i<=6;i++){mouse('mouseMove',from.x+dx*i/6,from.y+dy*i/6);await sleep(16)}mouse('mouseUp',from.x+dx,from.y+dy);await sleep(250)}
const rectQ=sel=>shell(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()`);
const tabs=()=>shell('browser.tabs.map(t=>({url:t.url,key:t.canvasKey,groupId:t.groupId||null}))');
const check=async(name,fn)=>{try{await fn();passed.push(name)}catch(e){failures.push(name+': '+e.message)}};
const board=s=>s.boards.find(b=>b.id===s.active)||s.boards[0];

async function phase1(){
 await shell(`window.kinan.navigate(browser.activeId,${JSON.stringify(SITE+'/a')})`);
 await shell(`window.kinan.newTab(${JSON.stringify(SITE+'/b')})`);await shell(`window.kinan.newTab(${JSON.stringify(SITE+'/c')})`);
 await until('three tabs',async()=>(await shell('browser.tabs.length'))===3&&(await shell(`browser.tabs.every(t=>t.url.startsWith(${JSON.stringify(SITE)}))`)),20000);
 const ids=await shell('browser.tabs.map(t=>t.id)');
 await shell(`window.kinan.groupTab(${ids[1]},'new')`);
 const groupId=await until('group',()=>shell(`browser.tabs.find(t=>t.id===${ids[1]})?.groupId`),3000);
 await shell(`window.kinan.groupTab(${ids[2]},${JSON.stringify(groupId)})`).catch(()=>{});
 await shell(`window.kinan.updateGroup(${JSON.stringify(groupId)},{name:'Restart group'})`).catch(()=>{});
 // The board reads the page pictures when it opens: wait for the front page to have one (the image clip below needs it).
 await until('front page picture',()=>shell('window.kinan.canvasSnapshot().then(s=>!!s[browser.activeId])'),15000);
 await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);
 await until('three cards and a frame',()=>shell('document.querySelectorAll("#kinanCanvas .cv-card").length===3&&document.querySelectorAll("#kinanCanvas .cv-frame").length===1'),5000);
 await sleep(400);
 await check('a card dragged on the board',async()=>{
  const k=await shell(`browser.tabs.find(t=>t.id===${ids[0]}).canvasKey`),r=await rectQ(`#kinanCanvas [data-item="c:${k}"] .cv-card-body`);
  const before=board(await saved()).cards[k];
  await dragBy({x:r.x+r.w/2,y:r.y+r.h/2},0,140);
  await until('saved',async()=>{const c=board(await saved()).cards[k];return c&&before&&c.y!==before.y},3000)});
 await check('an arrow drawn from one card to another',async()=>{
  const ka=await shell(`browser.tabs.find(t=>t.id===${ids[0]}).canvasKey`),kc=await shell(`browser.tabs.find(t=>t.id===${ids[2]}).canvasKey`);
  const d=await rectQ(`#kinanCanvas [data-item="c:${ka}"] .cv-dot`),b=await rectQ(`#kinanCanvas [data-item="c:${kc}"] .cv-card-body`);
  if(!d||!b)throw Error('dot or target missing');
  await dragBy({x:d.x+d.w/2,y:d.y+d.h/2},(b.x+b.w/2)-(d.x+d.w/2),(b.y+b.h/2)-(d.y+d.h/2));
  await until('arrow saved',async()=>(board(await saved()).arrows||[]).length===1,3000)});
 await check('a sticky note typed',async()=>{
  await shell('document.querySelector("#kinanCanvas .cv-viewport").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'N'});win.webContents.sendInputEvent({type:'char',keyCode:'n'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'N'});
  await until('editing',()=>shell('document.activeElement?.classList.contains("cv-note-text")'),3000);
  await win.webContents.insertText('بعد الإغلاق\nAfter restart');await sleep(100);key('Escape');
  await until('note saved',async()=>(board(await saved()).notes||[])[0]?.text==='بعد الإغلاق\nAfter restart',3000)});
 await check('a link card added',async()=>{
  if(!(await shell(`window.KinanCanvas.addLink({url:${JSON.stringify(SITE+'/b?kept=1')},title:'Kept link'})`)))throw Error('addLink refused');
  await until('link saved',async()=>(board(await saved()).links||[]).length===1,3000)});
 await check('a heading and an image clip added',async()=>{
  await shell('window.KinanCanvas.addText()');await until('editing',()=>shell('document.activeElement?.classList.contains("cv-text-body")'),3000);
  await win.webContents.insertText('Heading عنوان');key('Return');
  if(!(await shell('window.KinanCanvas.clipCard().then(m=>!!m)')))throw Error('clip refused');
  await until('saved',async()=>{const b=board(await saved());return (b.texts||[])[0]?.text==='Heading عنوان'&&(b.images||[]).length===1},3000)});
 await shell('window.KinanCanvas.leave()');await until('closed',async()=>!(await isOpen()),3000);
 const expect={tabs:await tabs(),canvas:await saved(),groupId};
 fs.writeFileSync(EXPECT,JSON.stringify(expect));
 await sleep(1500); // let the debounced session save run once more before quitting
 finish(null,true);
}

async function phase2(){
 const expect=JSON.parse(fs.readFileSync(EXPECT,'utf8'));
 await check('the tabs come back with their card keys and their group',async()=>{
  const got=await until('restored tabs',async()=>{const t=await tabs();return t.length===expect.tabs.length&&t},20000);
  for(const [i,t] of expect.tabs.entries()){const g=got[i];
   if(g.url!==t.url||g.key!==t.key||g.groupId!==t.groupId)throw Error('tab '+i+': '+JSON.stringify({expected:t,got:g}))}});
 await check('the saved board is the same after the restart',async()=>{
  const s=await saved(),a=JSON.stringify(board(s)),b=JSON.stringify(board(expect.canvas));
  if(a!==b)throw Error('board differs:\nbefore '+b+'\nafter  '+a)});
 await check('the board shows the cards, the frame, the note, the arrow and the link again',async()=>{
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);
  const b=board(expect.canvas),keys=expect.tabs.map(t=>t.key);
  await until('items',()=>shell(`(()=>{const q=s=>document.querySelectorAll('#kinanCanvas '+s).length;
   return ${JSON.stringify(keys)}.every(k=>document.querySelector('#kinanCanvas [data-item="c:'+k+'"]'))&&q('.cv-card')===${keys.length}&&q('.cv-frame')===1&&q('.cv-note')===1&&q('.cv-arrow')===1&&q('.cv-linkcard')===1&&q('.cv-text')===1&&q('.cv-clip img')===1})()`),5000);
  const text=await shell('document.querySelector("#kinanCanvas .cv-note-text").innerText');
  if(text.trim()!==b.notes[0].text)throw Error('note text: '+JSON.stringify(text));
  // Still where they were: the board did not re-place the cards it already knew.
  await sleep(600);const now=board(await saved());
  for(const k of keys){const x=now.cards[k],y=b.cards[k];if(!x||x.x!==y.x||x.y!==y.y)throw Error('card moved: '+JSON.stringify({k,before:y,after:x}))}
  await shell('window.KinanCanvas.leave()')});
 finish();
}

(async()=>{
 await until('initial UI',async()=>win&&await shell('!!window.kinan && !!browser.activeId && !!window.KinanCanvas'),30000);
 if(PHASE==='1')await phase1();else await phase2();
})().catch(finish);
