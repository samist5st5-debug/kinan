'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// The gradient picker (colour rules: docs/project/themes.md) in the real shell with real mouse and keyboard input. Throwaway profile, no network.
//   npm run check:picker            (--only=<part of a case name> runs those cases alone)
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {app,BrowserWindow}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-picker-profile-'));app.setPath('userData',profile);
app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const only=(process.argv.find(a=>a.startsWith('--only='))||'').slice(7);
let w;
const js=code=>w.webContents.executeJavaScript(code,true);
async function waitFor(code,label){for(let n=0;n<600;n++){try{if(await js(code))return}catch{}await pause(50)}throw Error('Timeout: '+label)}
// A fresh look and a freshly opened Colors page.
async function open(look={}){
 await js(`(()=>{closeDialog();pref.theme='soft';pref.look=KINAN_THEME.normalizeLook(${JSON.stringify(look)});save();applyTheme();kex.appearance()})()`);
 await reopen();
}
async function reopen(){
 await js(`(()=>{closeDialog();kex.openCustomize('colors')})()`);
 await waitFor(`document.querySelectorAll('#customizeModal .kx-grad-dot').length>0`,'picker drawn');
 await js(`document.querySelector('#customizeModal .kx-grad-field').scrollIntoView({block:'center'})`);await pause(250);
}
const click=selector=>js(`document.querySelector('#customizeModal ${selector}').click()`).then(()=>pause(150));
const live=()=>js(`JSON.parse(JSON.stringify(pref.look))`);
// What the picker holds, as the colours it would save.
const shownPoints=()=>js(`document.querySelector('#customizeModal [data-kx-grad-codes]').textContent.split(/\\s+/).filter(Boolean)`);
const rule=()=>js(`document.querySelector('#customizeModal [data-kx-grad]').dataset.harmony`);
const selected=()=>js(`Number(document.querySelector('#customizeModal .kx-grad-dot.is-selected')?.dataset.i)`);
const centre=i=>js(`(()=>{const r=document.querySelector('#customizeModal .kx-grad-dot[data-i="${i}"]').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`);
// Real mouse input.
const mouse=(type,p)=>w.webContents.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),button:'left',clickCount:1,...(type==='mouseUp'?{}:{modifiers:type==='mouseMove'?['leftButtonDown']:[]})});
async function press(p){w.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x),y:Math.round(p.y)});await pause(40);mouse('mouseDown',p);await pause(60)}
async function moveTo(from,to){for(let i=1;i<=6;i++){mouse('mouseMove',{x:from.x+(to.x-from.x)*i/6,y:from.y+(to.y-from.y)*i/6});await pause(30)}}
async function release(p){mouse('mouseUp',p);await pause(250)}
async function drag(from,to){await press(from);await moveTo(from,to);await release(to)}
// Enter presses a focused button through its «char» event.
async function key(keyCode,after=120){
 w.webContents.sendInputEvent({type:'keyDown',keyCode});if(keyCode==='Return')w.webContents.sendInputEvent({type:'char',keyCode:'\r'});
 w.webContents.sendInputEvent({type:'keyUp',keyCode});await pause(after);
}
// The copy in the profile (what the next start and the other windows read).
async function profileHolds(points){
 let seen;
 for(let n=0;n<60;n++){try{seen=(await readFixtureProfile(profile)).uiPreferences.dashboardLayout.look.customGradient}catch{}if(String(seen)===String(points))return;await pause(50)}
 assert.deepEqual(seen,points,'the profile copy');
}
const stored=()=>js(`JSON.parse(localStorage.getItem('kinan-home-v1')).look`);

const CASES={
 async 'saved: the delete button shows without hovering, and a delete can be undone'(){
  const two=[['#9479ec','#9fd46e'],['#3f74d1']];
  await open({savedGradients:two});
  const x=await js(`(()=>{const b=document.querySelector('#customizeModal [data-kx-grad-unsave="0"]');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
   return{opacity:getComputedStyle(b).opacity,hovered:b.parentElement.matches(':hover'),label:b.getAttribute('aria-label')===t('kxGradUnsave'),
    hit:[[-11,0],[11,0],[0,-11],[0,11]].every(([dx,dy])=>b.contains(document.elementFromPoint(cx+dx,cy+dy)))}})()`);
  assert.deepEqual(x,{opacity:'1',hovered:false,label:true,hit:true},'visible without hover, named, 24px to press');
  // Offered by the notice, on top of the open window and pressable there.
  const undo=()=>js(`(()=>{const b=document.querySelector('#notice:not([hidden]) .notice-action');if(!b)return false;const r=b.getBoundingClientRect();return b.textContent===t('kxStudioSectionUndo')&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b})()`);
  assert.equal(await undo(),false);
  await click('[data-kx-grad-unsave="0"]');await pause(150);
  assert.deepEqual((await stored()).savedGradients,[two[1]]);assert.equal(await undo(),true,'undo is offered');
  assert.equal(await js(`document.activeElement.classList.contains('notice-action')`),true,'and has the focus, for the keyboard');
  await key('Return',250);
  assert.deepEqual((await stored()).savedGradients,two,'back in its place');assert.equal(await undo(),false);
  // Deleting the only one left keeps the undo on screen.
  await open({savedGradients:[two[0]]});await click('[data-kx-grad-unsave="0"]');await pause(150);
  assert.equal(await undo(),true);await js(`document.querySelector('#notice .notice-action').click()`);await pause(150);assert.deepEqual((await stored()).savedGradients,[two[0]]);
 },
 async 'saved: at eight a message says so, and the oldest is never dropped'(){
  const eight=Array.from({length:8},(_,i)=>['#1'+i+'4488']);
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1'],savedGradients:eight});
  await js(`document.getElementById('notice').textContent=''`);
  await click('[data-kx-grad-op="save"]');await pause(200);
  assert.deepEqual((await stored()).savedGradients,eight,'nothing dropped, nothing added');
  assert.equal(await js(`document.getElementById('notice').textContent.includes(t('kxGradSavedFull'))`),true,'the message says the list is full');
  // One that is already in the list only moves to the front: no message, nothing lost.
  await open({accent:'custom',customColor:eight[5][0],customGradient:eight[5],savedGradients:eight});
  await click('[data-kx-grad-op="save"]');await pause(200);
  assert.deepEqual((await stored()).savedGradients,[eight[5],...eight.filter((_,i)=>i!==5)]);
  // An undo pressed after the list has filled again (here by another window) must not push the oldest out.
  await open({savedGradients:eight});await click('[data-kx-grad-unsave="0"]');await pause(150);
  await js(`pref.look.savedGradients.push(['#abcdef']);save();document.querySelector('#notice .notice-action').click()`);await pause(200);
  assert.deepEqual((await stored()).savedGradients,[...eight.slice(1),['#abcdef']]);
  assert.equal(await js(`document.getElementById('notice').textContent.includes(t('kxGradSavedFull'))`),true);
 },
 async 'closing: closing the window in the middle of a drag leaves no unsaved colour'(){
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1']});
  const from=await centre(0),to={x:from.x-40,y:from.y+30};
  await press(from);await moveTo(from,to);await pause(150);
  const shown=(await live()).customGradient;assert.notDeepEqual(shown,['#3f74d1'],'the drag shows its colour live');
  await js(`closeDialog()`);await pause(150);
  assert.deepEqual((await stored()).customGradient,shown,'saved as the window closes, the button still held');
  await release(to);
  assert.deepEqual((await stored()).customGradient,shown);await profileHolds(shown);
 },
 async 'closing: closing right after an arrow press saves without waiting'(){
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1']});
  await js(`document.querySelector('#customizeModal .kx-grad-dot').focus()`);await key('Right',60);
  const shown=(await live()).customGradient;assert.notDeepEqual(shown,['#3f74d1']);
  await js(`closeDialog()`);
  assert.deepEqual((await stored()).customGradient,shown);
 },
 async 'closing: the shell closing in the middle of a drag still saves the colour'(){
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1']});
  const from=await centre(0),to={x:from.x+10,y:from.y-45};
  await press(from);await moveTo(from,to);await pause(150);
  const shown=(await live()).customGradient;assert.notDeepEqual(shown,['#3f74d1']);
  // The page goes away (as on closing the window): only what its unload handlers save is left.
  w.webContents.reload();await pause(300);
  await waitFor(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'&&uiPreferencesRestored`,'shell back');
  await release(to);
  assert.deepEqual((await stored()).customGradient,shown);await profileHolds(shown);
  await js(`(()=>{const st=document.createElement('style');st.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(st)})()`);
 },
 async 'keyboard: arrows move any selected point, and it is saved once the presses stop'(){
  const points=['#3f74d1','#ffc56a','#bf3060'];
  await open({accent:'custom',customColor:points[0],customGradient:points,gradientHarmony:'free'});
  await js(`document.querySelector('#customizeModal .kx-grad-field').focus()`);
  await key('Tab');await key('Tab');
  assert.equal(await js(`document.activeElement.dataset.i`),'1','Tab reaches each point');assert.equal(await selected(),1,'and selects it');
  assert.equal(await js(`document.activeElement.getAttribute('aria-label')`),await js(`t('kxGradDot').replace('{n}',2)+' #ffc56a'`),'each point has a name');
  await js(`(()=>{window.__saves=0;const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='kinan-home-v1')window.__saves++;return set.call(this,k,v)}})()`);
  const hsv=hex=>{const n=parseInt(hex.slice(1),16),r=n>>16&255,g=n>>8&255,b=n&255,max=Math.max(r,g,b),d=max-Math.min(r,g,b);return{h:d?(max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4)*60:0,s:max?d/max:0,v:max}};
  for(let i=0;i<5;i++)await key('Right',60);
  const mid=await live();
  assert.equal(await js(`window.__saves`),0,'nothing is saved while the keys go on');
  assert(Math.abs(hsv(mid.customGradient[1]).h-hsv(points[1]).h-15)<1.5,'the window follows live, 3 degrees a press: '+mid.customGradient[1]);
  assert.deepEqual([mid.customGradient[0],mid.customGradient[2]],[points[0],points[2]],'only the selected point moves');
  await pause(900);
  assert.equal(await js(`window.__saves`),1,'one save after the presses stop');assert.deepEqual((await stored()).customGradient,mid.customGradient);
  for(let i=0;i<5;i++)await key('Down',60);await pause(900);
  const lower=(await stored()).customGradient[1];
  assert(Math.abs(hsv(mid.customGradient[1]).s-hsv(lower).s-.1)<.01&&Math.abs(hsv(lower).h-hsv(mid.customGradient[1]).h)<1.5&&hsv(lower).v===255,'down lowers the saturation alone: '+lower);
  await key('Up');await key('Left');await pause(900);
  assert(hsv((await stored()).customGradient[1]).s>hsv(lower).s,'up raises it');
  await key('Delete');await pause(300);
  assert.deepEqual((await stored()).customGradient,[points[0],points[2]],'Delete removes the selected point');
  assert.equal(await js(`document.activeElement.classList.contains('kx-grad-dot')`),true,'the focus stays on a point');
 },
 async 'pointer: pressing a point selects it without moving it, and only a drag moves it'(){
  const points=['#3f74d1','#ffc56a','#bf3060'];
  await open({accent:'custom',customColor:points[0],customGradient:points,gradientHarmony:'free'});
  const at=await centre(2);
  // Off the exact centre and with the 2px a hand moves while clicking: still a press, not a drag.
  await drag({x:at.x+6,y:at.y+5},{x:at.x+8,y:at.y+5});
  assert.deepEqual(await shownPoints(),points,'a press moves nothing');assert.deepEqual((await stored()).customGradient,points);
  assert.equal(await selected(),2);
  assert.equal(await js(`Number(document.querySelector('#customizeModal [data-kx-grad-v]').value)`),75,'the slider shows the selected point (#bf3060)');
  const field=await js(`(()=>{const r=document.querySelector('#customizeModal .kx-grad-field').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height*.9}})()`);
  await drag(field,field);assert.deepEqual(await shownPoints(),points,'a press on the empty circle moves nothing');
  const from=await centre(1),grab={x:from.x+7,y:from.y};
  await drag(grab,{x:grab.x-24,y:grab.y+18});
  const after=await shownPoints(),to=await centre(1);
  assert(after[1]!==points[1],'the dragged point moved');assert.deepEqual([after[0],after[2]],[points[0],points[2]],'alone');
  assert(Math.abs(to.x-from.x+24)<=2&&Math.abs(to.y-from.y-18)<=2,'it keeps the place under the hand, no jump to the pointer: '+JSON.stringify({from,to}));
  assert.deepEqual((await stored()).customGradient,after,'letting go saves');
 },
 async 'pointer: the visible remove button deletes the selected point'(){
  const points=['#3f74d1','#ffc56a','#bf3060'];
  await open({accent:'custom',customColor:points[0],customGradient:points,gradientHarmony:'free'});
  const middle=await centre(1);await drag(middle,middle);
  const button=await js(`(()=>{const b=document.querySelector('#customizeModal [data-kx-grad-op="remove"]'),r=b.getBoundingClientRect();return{w:r.width,h:r.height,o:getComputedStyle(b).opacity,label:b.getAttribute('aria-label')===t('kxGradRemove')}})()`);
  assert(button.w>=24&&button.h>=24&&button.o==='1'&&button.label,'a visible, named button: '+JSON.stringify(button));
  await click('[data-kx-grad-op="remove"]');
  assert.deepEqual((await stored()).customGradient,[points[0],points[2]]);
  // The right-click shortcut stays.
  await js(`document.querySelector('#customizeModal .kx-grad-dot[data-i="0"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);await pause(150);
  assert.deepEqual((await stored()).customGradient,[points[2]]);
 },
 async 'harmony: the chosen rule is still there after closing and opening the window'(){
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1','#ffc56a','#bf3060']});
  assert.equal(await rule(),'free','saved points open free: nothing follows');
  await click('[data-kx-grad-op="harmony"]');await click('[data-kx-grad-op="harmony"]');
  const chosen=await rule();assert.notEqual(chosen,'free');const points=await shownPoints();
  await reopen();
  assert.equal(await rule(),chosen);assert.deepEqual(await shownPoints(),points);
  assert.equal(await js(`KINAN_THEME.normalizeLook(JSON.parse(localStorage.getItem('kinan-home-v1')).look).gradientHarmony`),chosen,'it is part of the saved look');
  for(let i=0;i<4&&await rule()!=='free';i++)await click('[data-kx-grad-op="harmony"]');
  await reopen();assert.equal(await rule(),'free','«free» is remembered too');
  // Adding a third point while free leaves the second one where it is.
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1','#ffc56a'],gradientHarmony:'free'});
  await click('[data-kx-grad-op="add"]');
  assert.equal(await rule(),'free');assert.deepEqual((await stored()).customGradient.slice(0,2),['#3f74d1','#ffc56a']);
  // A saved gradient is loaded as it was saved: no rule may move its points.
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1','#ffc56a'],gradientHarmony:'complementary',savedGradients:[['#9479ec','#9fd46e']]});
  await click('[data-kx-grad-saved="0"]');await pause(200);assert.equal(await rule(),'free');
 },
 async 'load: a saved gradient loads its points into the picker'(){
  const saved=['#9479ec','#9fd46e'];
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1'],savedGradients:[saved]});
  await click('[data-kx-grad-saved="0"]');await pause(200);
  assert.deepEqual(await shownPoints(),saved);
 },
 async 'load: a ready gradient loads its points into the picker, and editing starts from them'(){
  // Blue Hour was folded into Dusk Sky (2026-12-21); High Noon is a ready gradient of four points like it was.
  const mine=['#101014','#ffffff'];
  await open({accent:'custom',customColor:mine[0],customGradient:mine});
  await click('[data-kx-look-accent="highNoon"]');await pause(200);
  const ready=await js(`[...KINAN_THEME.SETS.highNoon.stops]`);
  assert.deepEqual(await shownPoints(),ready,'the picker shows the ready gradient');
  assert.deepEqual((await stored()).customGradient,mine,'looking at a ready gradient keeps the custom one');
  await click('[data-kx-look-accent="custom"]');await pause(200);
  assert.deepEqual(await shownPoints(),mine,'back on the custom chip the picker shows it again');
  await click('[data-kx-look-accent="highNoon"]');await pause(200);await click('[data-kx-grad-op="remove"]');
  assert.deepEqual((await stored()).customGradient,ready.slice(1),'a change made on a ready gradient (here: removing its selected first point) starts from its points');
 },
 async 'brightness: opening a dark-to-light gradient and saving it again changes nothing'(){
  const points=['#7db6f0','#3f74d1','#2a3a92'];
  await open({accent:'custom',customColor:points[0],customGradient:points});
  // Save without a change: the picker's own save button and a brightness slider released where it already stands.
  await click('[data-kx-grad-op="save"]');
  assert.deepEqual((await stored()).customGradient,points);assert.deepEqual((await stored()).savedGradients[0],points);
  await js(`document.querySelector('#customizeModal [data-kx-grad-v]').dispatchEvent(new Event('change',{bubbles:true}))`);await pause(150);
  assert.deepEqual((await stored()).customGradient,points,'releasing the slider untouched keeps every point');
 },
 async 'brightness: the slider moves the selected point alone, with no floor'(){
  const points=['#7db6f0','#3f74d1','#2a3a92'];
  await open({accent:'custom',customColor:points[0],customGradient:points});
  const slider=v=>js(`(()=>{const r=document.querySelector('#customizeModal [data-kx-grad-v]');r.value=${v};for(const type of ['input','change'])r.dispatchEvent(new Event(type,{bubbles:true}));return Number(r.value)})()`).then(async value=>{await pause(150);return value});
  const shown=()=>js(`Number(document.querySelector('#customizeModal [data-kx-grad-v]').value)`);
  assert.equal(await shown(),94,'the slider shows the selected (first) point: #7db6f0');
  assert.equal(await slider(10),10,'the slider has no floor');
  const l=await stored();assert.deepEqual(l.customGradient.slice(1),points.slice(1),'the other points keep their colours');
  assert.equal(Math.max(...[1,3,5].map(i=>parseInt(l.customGradient[0].slice(i,i+2),16))),26,'the first point is at 10% brightness');
  // A near-black point the person chose stays as chosen when the picker opens on it.
  await open({accent:'custom',customColor:'#101014',customGradient:['#101014','#ffffff']});
  await click('[data-kx-grad-op="save"]');assert.deepEqual((await stored()).customGradient,['#101014','#ffffff']);
 },
 async 'toggles: the Colors page has the button and loading-line gradient switches'(){
  await open({accentGradient:true,loadingGradient:false});
  const read=()=>js(`[...document.querySelectorAll('#customizeModal [data-kx-look-switch]')].map(i=>[i.dataset.kxLookSwitch,i.checked,i.getAttribute('role'),i.closest('label').textContent.trim()===t(i.dataset.kxLookSwitch==='accentGradient'?'kxGradAccent':'kxGradLoading')])`);
  assert.deepEqual(await read(),[['accentGradient',true,'switch',true],['loadingGradient',false,'switch',true]]);
  await click('[data-kx-look-switch="accentGradient"]');await click('[data-kx-look-switch="loadingGradient"]');
  const l=await stored();assert.deepEqual([l.accentGradient,l.loadingGradient],[false,true],'each switch saves its own key');
  assert.deepEqual(await js(`[document.body.dataset.lookAccentGradient,document.body.dataset.lookLoadingGradient]`),['false','true'],'and repaints at once');
  await reopen();assert.deepEqual((await read()).map(x=>x[1]),[false,true],'the page reopens with the saved switches');
 },
 async 'background: Home\'s theme gradient has no colour of its own, so no wallpaper suggestion is offered'(){
  // Since 2026-12-04 the gradient wallpaper is the theme's own wash (no per-colour gradient or abstract art), so the Colors page
  // never offers «the wallpaper's colours» and the command bar has no such colour.
  const mine=['#101014','#ffffff'];
  const wall=mode=>js(`pref.wallpaper.mode='${mode}';save();kex.appearance()`).then(()=>pause(150));
  const count=()=>js(`document.querySelectorAll('#customizeModal [data-kx-wall-colors]').length`);
  await open({accent:'custom',customColor:mine[0],customGradient:mine});
  for(const mode of ['gradient','color','image']){await wall(mode);await reopen();assert.equal(await count(),0,mode)}
  const before=await stored();assert.deepEqual([before.accent,before.customGradient],['custom',mine],'showing the page changes no colour');
  await wall('gradient');assert.equal(await js(`commandCatalog().colors.some(c=>c.id==='background')`),false);
 },
 async 'home: «my colour on Home» paints the theme gradient and never touches the saved wallpaper'(){
  const mine=['#3f74d1','#ffc56a','#bf3060'],PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const source=()=>js(`decodeURIComponent(document.documentElement.style.getPropertyValue('--wall-source'))`);
  // Home wears the theme gradient: no picture of its own (--wall-source none); zen-sheet.css paints the bars' wash on the card.
  const wearing=async()=>(await source())==='none'&&await js(`document.body.dataset.wallMode`)==='gradient';
  const washed=()=>js(`(()=>{const b=getComputedStyle(document.querySelector('.homeview .background'),'::before');return b.backgroundAttachment.startsWith('fixed')&&b.backgroundImage.includes('linear-gradient')&&b.filter==='none'})()`);
  const boxes=()=>js(`[...document.querySelectorAll('[data-kx-home-colour]')].map(i=>[i.checked,i.getAttribute('role'),i.closest('label').textContent.trim()===t('kxHomeColor')])`);
  const savedWall=()=>js(`JSON.stringify(JSON.parse(localStorage.getItem('kinan-home-v1')).wallpaper)`);
  const set=code=>js(`(()=>{${code};save();kex.appearance()})()`).then(()=>pause(200));
  // The switch lives in Wallpaper, not beside the picker (bf8bec06, 2026-11-29: «it decides what Home shows»).
  const wallpaperPage=()=>js(`(()=>{closeDialog();kex.openCustomize('background')})()`).then(()=>pause(300));
  await open({accent:'custom',customColor:mine[0],customGradient:mine});
  await set(`pref.highContrast=false;localStorage.setItem('kinan-wallpaper-v1','${PNG}');KINAN_HOME_APPEARANCE.setImage('${PNG}');pref.wallpaper=KINAN_HOME_APPEARANCE.normalize({mode:'image',dim:.4,blur:6})`);await wallpaperPage();
  assert.equal((await stored()).homeGradient,false,'off by default');
  assert.deepEqual(await boxes(),[[false,'switch',true]],'in Wallpaper, unchecked');
  const before=await savedWall(),userSource=await source();
  await click('[data-kx-home-colour]');await pause(200);
  assert.equal((await stored()).homeGradient,true);
  assert.equal(await wearing(),true,'Home wears the theme gradient');assert.equal(await washed(),true,'the fixed wash of the bars');
  assert.equal(await js(`document.documentElement.style.getPropertyValue('--wall-dim')+'|'+document.documentElement.style.getPropertyValue('--wall-blur')`),'0|0px','painted clean');
  assert.equal(await savedWall(),before,'the saved wallpaper is untouched');
  // Live while the picker moves, before anything is saved: the wash is the body's own --wash-stops, so Home follows it.
  await reopen();const stops=()=>js(`document.body.style.getPropertyValue('--wash-stops')`),was=await stops();
  await js(`document.querySelector('#customizeModal .kx-grad-dot').focus()`);for(let i=0;i<6;i++)await key('Right',30);
  assert.notEqual(await stops(),was,'follows the picker live');assert.equal(await wearing(),true);
  await pause(900);assert.equal(await savedWall(),before);
  // A saved theme-gradient wallpaper stays the theme gradient through picker edits and ready chips.
  await set(`pref.wallpaper=KINAN_HOME_APPEARANCE.normalize({mode:'gradient'})`);await reopen();
  await click('[data-kx-grad-op="remove"]');await click('[data-kx-look-accent="firstLight"]');await pause(200);
  assert.equal(await js(`pref.wallpaper.mode`),'gradient','the saved wallpaper is not replaced');
  assert.equal(await wearing(),true,'a ready colour too');
  // The switch, with the same state, in Wallpaper.
  await js(`(()=>{closeDialog();kex.openCustomize('background')})()`);await pause(300);
  assert.deepEqual(await boxes(),[[true,'switch',true]]);
  await click('[data-kx-home-colour]');await pause(250);
  assert.deepEqual((await boxes()).map(x=>x[0]),[false]);
  assert.equal(await js(`pref.wallpaper.mode`),'gradient');
  // Choosing a wallpaper while the switch is on shows that wallpaper: the switch goes off (sami: «الخلفية لا تتغير»).
  await js(`(()=>{closeDialog();kex.openCustomize('background')})()`);await pause(300);
  await click('[data-kx-home-colour]');await pause(250);assert.equal((await stored()).homeGradient,true);
  await click('[data-kx-wall-set="mute"]');await pause(250);
  assert.equal((await stored()).homeGradient,false,'picking a wallpaper turns «my colour on Home» off');
  assert.deepEqual((await boxes()).map(x=>x[0]),[false],'and the switch shows it');
  assert.equal(await js(`pref.wallpaper.mode+'|'+pref.wallpaper.colorSource`),'color|mute');
  await set(`pref.wallpaper=KINAN_HOME_APPEARANCE.normalize({mode:'gradient'})`);
  await wallpaperPage();assert.deepEqual((await boxes()).map(x=>x[0]),[false],'Wallpaper shows the same state');
  // Off: the picture comes back as it was; high contrast and a private window never wear the gradient.
  await set(`pref.wallpaper=KINAN_HOME_APPEARANCE.normalize({mode:'image',dim:.4,blur:6});pref.look.homeGradient=true`);
  assert.equal(await wearing(),true);
  await set(`pref.highContrast=true`);assert.equal(await source(),userSource,'high contrast keeps the picture');
  await set(`pref.highContrast=false`);
  await js(`document.body.classList.add('private-mode');applyWallpaper()`);assert.equal(await source(),userSource,'a private window keeps the picture');
  await js(`document.body.classList.remove('private-mode');applyWallpaper()`);assert.equal(await wearing(),true);
  await set(`pref.look.homeGradient=false`);assert.equal(await source(),userSource);assert.equal(await js(`pref.wallpaper.dim+'|'+pref.wallpaper.blur`),'0.4|6');
  // A folder wallpaper keeps its mode, index and interval.
  await set(`pref.wallpaper=KINAN_HOME_APPEARANCE.normalize({mode:'folder',folderIndex:3,every:15});pref.look.homeGradient=true`);
  assert.equal(await wearing(),true);assert.equal(await js(`pref.wallpaper.mode+'|'+pref.wallpaper.folderIndex+'|'+pref.wallpaper.every`),'folder|3|15');
  // Another window switches it off.
  await set(`pref.wallpaper=KINAN_HOME_APPEARANCE.normalize({mode:'image'})`);await wallpaperPage();
  await js(`(()=>{const o=JSON.parse(localStorage.getItem('kinan-home-v1'));o.look={...o.look,homeGradient:false};o.fieldStamps.look=Date.now()+5000;
   dispatchEvent(new StorageEvent('storage',{key:'kinan-home-v1',newValue:JSON.stringify(o)}))})()`);await pause(300);
  assert.equal(await source(),userSource,'follows another window');assert.deepEqual((await boxes()).map(x=>x[0]),[false]);
  // The command bar.
  assert.equal(await js(`(()=>{const p=KINAN_COMMANDS.parse('شغل لوني على خلفية الرئيسية',commandContext()).plan;return p?p.action+'|'+p.id+'|'+p.on:''})()`),'feature|homeGradient|true');
  await js(`runCommandPlan({action:'feature',id:'homeGradient',on:true})`);await pause(300);assert.equal((await stored()).homeGradient,true);
  // The profile copy, and after a restart of the shell.
  for(let n=0;n<60;n++){try{if((await readFixtureProfile(profile)).uiPreferences.dashboardLayout.look.homeGradient===true)break}catch{}await pause(50)}
  assert.equal((await readFixtureProfile(profile)).uiPreferences.dashboardLayout.look.homeGradient,true,'the profile copy');
  w.webContents.reload();await pause(300);
  await waitFor(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'&&uiPreferencesRestored`,'shell back');await pause(800);
  assert.equal(await wearing(),true,'still on after a restart');
  await set(`pref.look.homeGradient=false`);
  await js(`(()=>{const st=document.createElement('style');st.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(st)})()`);
 },
 async 'switches: moving the picker leaves a switched-off gradient off'(){
  await open({accent:'custom',customColor:'#3f74d1',customGradient:['#3f74d1'],accentGradient:false,loadingGradient:false});
  await click('[data-kx-grad-op="add"]');
  const l=await stored();
  assert.equal(l.customGradient.length,2,'the pick itself is saved');
  assert.deepEqual([l.accentGradient,l.loadingGradient],[false,false],'both switches stay off');
 },
};

(async()=>{
 await app.whenReady();
 for(let n=0;n<600&&!w;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));await pause(50)}
 await waitFor(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'&&uiPreferencesRestored`,'shell ready');
 await pause(1000);w.unmaximize();w.setBounds({x:0,y:0,width:1280,height:900});await pause(500);
 await js(`(()=>{const st=document.createElement('style');st.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(st)})()`);
 const failed=[];let ran=0;
 for(const [name,run] of Object.entries(CASES)){
  if(only&&!name.includes(only))continue;
  ran++;
  try{await run();console.log('ok   '+name)}catch(error){failed.push(name);console.log('FAIL '+name+'\n     '+String(error.message).split('\n').join('\n     '))}
 }
 if(!ran)failed.push('no case matches --only='+only);
 console.log(failed.length?'FAIL gradient picker runtime: '+failed.length+' of '+ran:'PASS gradient picker runtime: '+ran+' cases');
 app.exit(failed.length?1:0);
})().catch(error=>{console.error(error&&error.stack||error);app.exit(1)});
setTimeout(()=>{console.error('timed out');app.exit(1)},240000);
