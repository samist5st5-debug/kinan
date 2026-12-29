'use strict';
// Real Electron check of the one focus rule for popovers and sheets (UI audit B6, owner decision 2026-12-05;
// npm run check:focus-rule). Runs electron/main.js on a fresh profile, presses each opener with real mouse events and
// checks, for the downloads list, the extensions card, tab search, the main menu, the sports and customize sheets on Home,
// the search-engine page and the spatial canvas:
//   1. on open, focus is inside the surface on its first control (the search field in a search surface; a sheet's
//      close button only when it has nothing else);
//   2. Esc closes it and focus is back on the control that opened it;
//   3. a second press of the opener closes it (popovers and the canvas), focus on the opener;
//   4. a press outside closes the popovers and the sports sheet, focus on the opener.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const electron=require('electron');
const {app}=electron;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-focus-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({setupDone:true,firstRunDone:true,language:process.env.KINAN_LANG||'ar'}));
let win,done=false;const failures=[],passed=[];
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('FOCUS RULE FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));
 else console.log('PASS focus rule: '+passed.join('; ')+'.');
 if(!failures.length)try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
 app.exit(failures.length?1:0);
}
const deadline=setTimeout(()=>finish(Error('focus rule check timed out')),180000);
process.on('uncaughtException',finish);
app.on('browser-window-created',(_e,created)=>{if(!win)win=created});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const js=async code=>{
 const dbg=win.webContents.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const result=await dbg.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});
 if(result.exceptionDetails)throw Error((result.exceptionDetails.exception?.description||result.exceptionDetails.text)+'\nFixture: '+code.slice(0,200));
 return result.result.value;
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=8000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(80)}}
const send=(type,x,y)=>win.webContents.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1});
async function clickAt(x,y){send('mouseMove',x,y);await sleep(30);send('mouseDown',x,y);await sleep(40);send('mouseUp',x,y);await sleep(150)}
async function press(selector){const r=await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const b=e.getBoundingClientRect();return b.width&&b.height?{x:b.x+b.width/2,y:b.y+b.height/2}:null})()`);
 if(!r)throw Error('no visible '+selector);await clickAt(r.x,r.y)}
async function escape(){win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await sleep(450)}
// The surface that is open, by the test's own list; visible = laid out and not hidden by an ancestor.
const OPEN=`(sel=>{for(const e of document.querySelectorAll(sel)){if(e.closest('[hidden]'))continue;const r=e.getBoundingClientRect(),s=getComputedStyle(e);if(r.width>20&&r.height>20&&s.visibility!=='hidden'&&s.display!=='none')return e}return null})`;
// What the rule says should hold focus, computed here independently of the shell's helper.
const EXPECTED=`((surface,search)=>{const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[hidden],[inert]')};
 const all=[...surface.querySelectorAll('button,[href],input:not([type=hidden]),select,textarea,[tabindex]')].filter(e=>!e.disabled&&e.tabIndex>=0&&vis(e));
 if(search){const f=all.find(e=>e.matches('input[type=search],[role=searchbox],input[type=text],input:not([type])'));if(f)return f}
 const isClose=e=>e.matches('[data-close-dialog],.dialog-close,[data-close],.kx-sheet-close,[data-league-close]');
 return all.find(e=>!isClose(e))||all[0]||null})`;
const state=(surfaceSel,opener,search)=>js(`(()=>{const s=${OPEN}(${JSON.stringify(surfaceSel)}),a=document.activeElement,o=document.querySelector(${JSON.stringify(opener)});
 const d=e=>e?(e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\\s+/).slice(0,2).join('.'):'')+(e.type&&e.tagName==='INPUT'?'[type='+e.type+']':'')+([...e.attributes].filter(a=>a.name.startsWith('data-')).slice(0,1).map(a=>'['+a.name+']').join(''))):'none';
 const want=s?${EXPECTED}(s,${!!search}):null;
 return {open:!!s,inside:!!(s&&s.contains(a)),onExpected:!!(want&&a===want),onOpener:a===o,active:d(a),want:d(want)}})()`);
const closeAll=async()=>{await escape();await escape();await js(`(()=>{try{closeDialog()}catch{};try{window.KinanCanvas?.leave?.()}catch{};document.activeElement?.blur?.();return 1})()`);await sleep(500)};
const SURFACES=[
 {name:'downloads',opener:'#downloadsToolbar',surface:'#downloadsPopover',toggle:true,outside:true},
 {name:'extensions',opener:'#addons',surface:'#addonsLauncher',toggle:true,outside:true},
 {name:'tab search',opener:'#tabSearchButton',surface:'#tabOverflowMenu',search:true,toggle:true,outside:true},
 {name:'main menu',opener:'#mainmenu',surface:'#menu',toggle:true,outside:true},
 {name:'sports sheet',opener:'#homeSportsSettings',surface:'#dialogRoot .modal,#customizeModal .modal',outside:true},
 {name:'customize sheet',opener:'#homeCustomizeFloating',surface:'#dialogRoot .modal,#customizeModal .modal'},
 // The Customize window's own Esc rule: inside a section the first Esc goes back to the list of sections, the second closes.
 {name:'search-engine page',opener:'#homeSearchEngine',surface:'#dialogRoot .modal,#customizeModal .modal',escapes:2},
 {name:'spatial canvas',opener:'#canvasToolbar',again:'#kinanCanvas .cv-opener',surface:'#kinanCanvas',toggle:true,wait:1200} // the second press: its button in the board bar (the board covers the toolbar)
];
(async()=>{
 await until('initial UI',async()=>win&&await js('!!window.kinan&&!!browser.activeId&&typeof kex!=="undefined"'),40000);
 win.setBounds({x:0,y:0,width:1400,height:880});win.focus();await sleep(1500);
 // Another program holding the desktop focus must not change the result (document.hasFocus() stays true).
 await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 // The canvas and the downloads button must be on the toolbar for a mouse press.
 await js(`(()=>{try{pref.toolbarSides={...(pref.toolbarSides||{}),canvas:'nav',downloads:'nav',extensions:'nav'};save();refresh()}catch{}return 1})()`);await sleep(600);
 for(const s of SURFACES){
  const label=s.name;
  try{
   await closeAll();
   const there=await js(`!!document.querySelector(${JSON.stringify(s.opener)})?.getClientRects().length`);
   if(!there){failures.push(label+': opener '+s.opener+' not on screen');continue}
   await press(s.opener);await sleep(s.wait||600);
   let st=await state(s.surface,s.opener,s.search);
   if(!st.open){failures.push(label+': did not open');continue}
   if(!st.onExpected)failures.push(label+': on open focus is on '+st.active+', the rule says '+st.want);
   for(let n=0;n<(s.escapes||1);n++)await escape();await sleep(s.wait?600:0);st=await state(s.surface,s.opener,s.search);
   if(st.open)failures.push(label+': Esc did not close it');else if(!st.onOpener)failures.push(label+': after Esc focus is on '+st.active+', not the opener');
   if(s.toggle){
    await closeAll();await press(s.opener);await sleep(s.wait||600);await press(s.again||s.opener);await sleep(s.wait||600);st=await state(s.surface,s.opener,s.search);
    if(st.open)failures.push(label+': a second press of the opener did not close it');else if(!st.onOpener)failures.push(label+': after the second press focus is on '+st.active+', not the opener');
   }
   if(s.outside){
    await closeAll();await press(s.opener);await sleep(s.wait||600);
    const spot=await js(`(()=>{const s=${OPEN}(${JSON.stringify(s.surface)}),r=s.getBoundingClientRect();const x=r.left>innerWidth/2?Math.max(40,r.left-260):Math.min(innerWidth-40,r.right+260);return {x,y:Math.min(innerHeight-60,r.bottom+40)}})()`);
    await clickAt(spot.x,spot.y);await sleep(500);st=await state(s.surface,s.opener,s.search);
    if(st.open)failures.push(label+': a press outside did not close it');else if(!st.onOpener)failures.push(label+': after a press outside focus is on '+st.active+', not the opener');
   }
   if(!failures.some(f=>f.startsWith(label+':')))passed.push(label);
  }catch(error){failures.push(label+': '+(error.message||error))}
 }
 // Windows feedback bug 8: inside a Customize section (e.g. Theme) the first Esc goes back to the list even when
 // focus fell to the page body (a choice redraws its card and the pressed button leaves the DOM).
 try{
  await closeAll();await js(`(()=>{kex.openCustomize('modes');return 1})()`);await sleep(900);
  await js(`(()=>{document.activeElement?.blur?.();return 1})()`);
  await escape();
  const st=await js(`(()=>{const m=${OPEN}('#customizeModal .modal,#dialogRoot .modal');return {open:!!m,list:!!document.querySelector('#customizeModal .kx-studio-nav [data-kx-custom]')?.getClientRects().length}})()`);
  if(!st.open)failures.push('customize section Esc with focus on body: the window closed instead of going back to the list');
  else passed.push('customize section Esc with focus on body');
 }catch(error){failures.push('customize section Esc with focus on body: '+(error.message||error))}
 finish();
})().catch(finish);
