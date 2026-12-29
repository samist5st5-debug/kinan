'use strict';
// Agreed motion 3e (owner 2026-12-09): a switch that has settings under it (dependents(), kinan-experience.js) opens them
// to their height as before, and the rows now come in one after another (opacity and transform only); flipping the switch
// back quickly turns the block round from the height it had reached. Real clicks on Settings › Appearance › the command
// bar switch, Arabic and English, per drawn frame:
//  - opening: each row animates only opacity / transform, and the second row becomes visible later than the first;
//  - the block moves on the first frame after the switch: no slide waits for a start time (Chrome held the height
//    transition two or three frames, ~60ms, behind the opacity/transform ones it started with);
//  - flipped back 90ms into the opening and again: the block's height never jumps (no more than its curve allows between
//    two frames, measured on the frame clock) and each turn starts from the height it was at;
//  - reduced motion: no row animation.
// Run: npm run check:dep-stagger
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dep-stagger-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL dep stagger deadline');app.exit(1)},100000);
const BLOCK=`document.querySelector('#settingsView [data-kx-depends="commandBar"]')`;
// One recorder at a time (a new one stops the old loop), each frame stamped with the frame clock (the time the slide runs on).
const RECORD=`(()=>{window.__dp=[];const gen=window.__dpGen=(window.__dpGen||0)+1;const f=ts=>{if(gen!==window.__dpGen)return;const b=${BLOCK};if(b){const rows=[...b.querySelectorAll(':scope>.kx-dependents-inner>*')].map(r=>{const cs=getComputedStyle(r);const row=r.getAnimations().find(a=>a.animationName==='kx-dep-row');return{o:+cs.opacity,d:row?row.effect.getComputedTiming().delay:null,props:r.getAnimations().flatMap(a=>a.effect.getKeyframes().flatMap(k=>Object.keys(k).filter(n=>!['offset','easing','composite','computedOffset'].includes(n))))}});
 window.__dp.push({t:ts,h:b.getBoundingClientRect().height,rows,pending:b.getAnimations({subtree:true}).filter(a=>a.pending).length})}if(window.__dp.length<160)requestAnimationFrame(f)};requestAnimationFrame(f);return 1})()`;
const click=async()=>{const p=await js(`(()=>{const c=document.querySelector('#settingsView input[data-kx-controls="commandBar"]');const t=c.closest('label')||c;t.scrollIntoView({block:'center'});const r=t.getBoundingClientRect();return{x:Math.round(r.left+r.width-30),y:Math.round(r.top+r.height/2),on:c.checked}})()`);
 win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});win.webContents.sendInputEvent({type:'mouseDown',x:p.x,y:p.y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x:p.x,y:p.y,button:'left',clickCount:1});return p.on};
const on=()=>js(`document.querySelector('#settingsView input[data-kx-controls="commandBar"]').checked`);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 await js('document.getElementById("kinanSetup")?.remove();pref.commandBarEnabled=true;save();1');
 const failures=[];
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('kex.openSettings("appearance");1');await until(lang+' settings',()=>js(BLOCK+'!==null'));await pause(600);
  if(await on()){await click();await until(lang+' off',async()=>!(await on()));await pause(700)}
  const full=await js(`${BLOCK}.querySelector('.kx-dependents-inner').scrollHeight`);
  // The block's own slide: its duration, and its curve's steepest slope (cubic-bezier(.2,0,0,1) is at most ~4.05 times
  // the straight line); a turn round is shortened by Chrome in proportion to the way left, so the bound holds for it too.
  const slideMs=await js(`(()=>{const cs=getComputedStyle(${BLOCK});const n=cs.transitionProperty.split(',').map(x=>x.trim()).indexOf('grid-template-rows');return parseFloat(cs.transitionDuration.split(',')[n])*1000})()`);
  const steep=full/slideMs*4.1;
  // Opening: staggered rows.
  await js(RECORD);await click();await until(lang+' on',()=>on());await pause(900);
  let f=await js('window.__dp');
  const props=[...new Set(f.flatMap(x=>x.rows.flatMap(r=>r.props)))];
  if(!props.length)failures.push(lang+': the rows do not animate when the block opens');
  if(props.some(p=>!['opacity','transform'].includes(p)))failures.push(lang+': the rows animate '+props.join(','));
  console.log('open '+lang+': '+f.slice(0,20).map(x=>Math.round(x.h)+':'+x.rows.map(r=>r.o.toFixed(2)).join('/')).join(' '));
  if(f.some(x=>x.pending))failures.push(lang+': the slide waited '+f.filter(x=>x.pending).length+' frame(s) for its start time after the switch moved');
  // Count from the frame the block starts opening: before the click its rows sit at full opacity inside the closed block.
  const from=Math.max(0,f.findIndex(x=>x.h>0||x.rows.some(r=>r.props.length)));
  const seen=i=>{const k=f.slice(from).findIndex(x=>x.rows[i]&&x.rows[i].o>.5);return k<0?Infinity:k};
  // One after another: the second row starts later than the first (its own delay), and is never seen before it. Frames
  // here can be 50ms apart, wider than the 30ms step, so both may show up in the same frame.
  const delays=f.find(x=>x.rows.length>=2&&x.rows[0].d!==null&&x.rows[1].d!==null)?.rows.map(r=>r.d)||[];
  if(f[0]?.rows.length>=2&&!(delays[1]-delays[0]>=20&&seen(1)>=seen(0)))failures.push(lang+': the rows do not come in one after another (delays '+delays.join('/')+'ms, first seen at frame '+seen(0)+', second '+seen(1)+')');
  // Quick flips: off 90ms into it, then on again.
  await click();await until(lang+' off again',async()=>!(await on()));await pause(700);
  await js(RECORD);await click();await pause(90);const h1=await js(`${BLOCK}.getBoundingClientRect().height`);await click();await pause(110);const h2=await js(`${BLOCK}.getBoundingClientRect().height`);await click();await pause(900);
  f=await js('window.__dp');
  if(f.some(x=>x.pending))failures.push(lang+': a quick flip waited '+f.filter(x=>x.pending).length+' frame(s) for its start time');
  let worst=0;for(let i=1;i<f.length;i++)worst=Math.max(worst,Math.abs(f[i].h-f[i-1].h)-(2+steep*(f[i].t-f[i-1].t)));
  console.log('heights '+lang+': '+f.map(x=>Math.round(x.h)+'@'+Math.round(x.t-f[0].t)).join(' '));
  if(worst>0)failures.push(lang+': the block height jumped '+worst.toFixed(1)+'px more than its slide allows on quick flips');
  if(!(await on()))failures.push(lang+': the switch did not end on');
  console.log('measured '+lang+': block '+full+'px, rows '+props.join('+')+', row delays '+delays.join('/')+'ms; quick flips at '+Math.round(h1)+' and '+Math.round(h2)+'px');
  // Reduced motion.
  await js('pref.reducedMotion=true;kex.appearance();1');await until('reduced',()=>js('document.body.classList.contains("kx-reduced-motion")'));
  await click();await pause(500);await js(RECORD);await click();await pause(500);
  f=await js('window.__dp');if(f.some(x=>x.rows.some(r=>r.props.length)))failures.push(lang+': rows animate under reduced motion');
  if(f.some(x=>x.h>.5&&x.h<full-.5))failures.push(lang+': the block slides under reduced motion ('+f.map(x=>Math.round(x.h)).join(' ')+')');
  await js('pref.reducedMotion=false;kex.appearance();1');await pause(300);
 }
 for(const x of failures)console.log('FAIL '+x);
 assert.deepEqual(failures,[]);
 console.log('PASS dep stagger: dependent settings open with their rows one after another (opacity/transform), turn round from their height on quick flips, still under reduced motion.');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.log('FAIL dep stagger:',e.message||e);clearTimeout(deadline);app.exit(1)}})();
