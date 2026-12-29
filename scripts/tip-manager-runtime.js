'use strict';
// One tip manager (KinanMotion.tips, ui/kinan-motion.js), live in the floating bar with a stand-in for its preload: the
// first tip waits --t-tip-delay, the next button's tip opens at once and glides there on --ease-spring for --t-med
// (moves only), a pass over the bar's background keeps the warm window, a press drops it; under reduced motion the tip
// jumps (no glide) and opens without a wait. Arabic and English. The «?» tips and the tab hover card use the same object
// (scripts/motion-system-qa.js §7; tab-preview-runtime, tip-glide-runtime for the toolbar tips over a website).
// usage: electron scripts/tip-manager-runtime.js
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tips-'));app.setPath('userData',dir);app.disableHardwareAcceleration();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
setTimeout(()=>{console.error('FAIL tip manager: deadline');app.exit(1)},60000);
app.on('window-all-closed',()=>{});
const preload=(lang,reduced)=>{const f=path.join(dir,lang+(reduced?'-r':'')+'.js');fs.writeFileSync(f,`
 window.floating={action:async name=>name==='state'?{}:true,navigate:async()=>true,close(){},onFocusAddress(){},onState(){},onToast(){}};
 document.addEventListener('DOMContentLoaded',()=>{document.documentElement.lang=${JSON.stringify(lang)};${reduced?"document.body.classList.add('kx-reduced-motion');":''}});`);return f};
async function run(lang,reduced){
 const win=new BrowserWindow({show:true,x:20,y:20,width:900,height:140,frame:false,webPreferences:{preload:preload(lang,reduced),contextIsolation:false,sandbox:false}});
 await win.loadFile(path.join(__dirname,'../electron/floating/floating-bar.html'));await pause(900);
 const js=c=>win.webContents.executeJavaScript(c,true);
 const tag=t=>lang+(reduced?' reduced':'')+': '+t;
 // two neighbouring buttons that are on screen
 const spots=await js(`[...document.querySelectorAll('button[aria-label]')].filter(b=>b.checkVisibility()&&b.getBoundingClientRect().width>8).slice(0,3).map(b=>{const r=b.getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})`);
 assert(spots.length>=2,tag('two buttons on the bar'));
 const move=([x,y])=>win.webContents.sendInputEvent({type:'mouseMove',x,y});
 const state=()=>js(`(()=>{const t=document.getElementById('tip'),a=t.getAnimations().find(x=>x.id==='km-tip');const r=t.getBoundingClientRect();
  return {shown:!t.hidden,text:t.textContent,left:parseFloat(t.style.left),glide:a?{ms:a.effect.getTiming().duration,easing:a.effect.getTiming().easing}:null,x:Math.round(r.x)}})()`);
 move([4,130]);await pause(80);move(spots[0]);
 await pause(120);let s=await state();
 if(reduced)assert.equal(s.shown,true,tag('no wait under reduced motion'));else assert.equal(s.shown,false,tag('the first tip waits'));
 await pause(260);s=await state();assert.equal(s.shown,true,tag('the first tip shows after --t-tip-delay'));assert.equal(s.glide,null,tag('the first tip does not glide in'));
 const first=s;
 move(spots[1]);await pause(30);s=await state();
 assert.equal(s.shown,true,tag('the next tip opens at once'));assert.notEqual(s.text,first.text,tag('it names the next button'));
 if(reduced)assert.equal(s.glide,null,tag('it jumps under reduced motion'));
 else{
  const spring=await js(`getComputedStyle(document.body).getPropertyValue('--ease-spring').trim()`),med=await js(`parseFloat(getComputedStyle(document.body).getPropertyValue('--t-med'))`);
  const nums=t=>(String(t).match(/-?[\d.]+/g)||[]).map(Number);
  assert.deepEqual([s.glide?.ms,nums(s.glide?.easing)],[med,nums(spring)],tag('it glides on --ease-spring for --t-med'));
  assert.notEqual(s.x,Math.round(s.left),tag('mid-glide it stands between the two places'));
 }
 await pause(400);s=await state();assert.equal(Math.abs(s.x-Math.round(s.left))<=1,true,tag('it settles at its place'));
 // the bar's background between buttons hides the tip but keeps the warm window
 move([spots[1][0],2]);await pause(60);assert.equal((await state()).shown,false,tag('off the buttons the tip hides'));
 move(spots[0]);await pause(30);assert.equal((await state()).shown,true,tag('back within --t-tip-warm it opens at once'));
 // a press drops it
 win.webContents.sendInputEvent({type:'mouseDown',x:spots[0][0],y:spots[0][1],button:'left',clickCount:1});await pause(40);
 assert.equal((await state()).shown,false,tag('a press drops the tip'));
 win.webContents.sendInputEvent({type:'mouseUp',x:spots[0][0],y:spots[0][1],button:'left',clickCount:1});
 win.destroy();
}
app.whenReady().then(async()=>{try{
 for(const lang of ['ar','en'])for(const reduced of [false,true])await run(lang,reduced);
 console.log('PASS tip manager: the floating bar tips share the toolbar tips\' timing and glide (first waits, next opens at once and glides on the spring, settles, warm across gaps, press drops it, jump under reduced motion), Arabic and English.');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}});
