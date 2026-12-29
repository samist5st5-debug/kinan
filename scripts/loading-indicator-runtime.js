'use strict';
// Run with Electron. Optional KINAN_QA_SHOTS directory contains only these synthetic UI windows.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-indicator-'));
for(const key of ['userData','sessionData','downloads'])app.setPath(key,dir);
app.disableHardwareAcceleration();app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(dir,'kinan-data.json'),JSON.stringify({language:'ar',floatingBrowserEnabled:true,startupMode:'home'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=(win,code)=>win.webContents.executeJavaScript(code,true);
const get=file=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/'+file+'.html'));
async function wait(label,fn){for(let i=0;i<140;i++){try{if(await fn())return}catch{}await pause(80)}throw Error(label)}
const rect=(w,sel)=>js(w,'(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)}})()');
const mouse=(w,type,x,y,button='left')=>w.webContents.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button,clickCount:1});
async function point(w,sel){
 const r=await rect(w,sel),z=w.webContents.getZoomFactor();
 assert(r.width&&r.height,'visible '+sel);
 return [(r.x+r.width/2)*z,(r.y+r.height/2)*z];
}
async function click(w,sel,button='left'){
 const p=await point(w,sel);
 for(const type of ['mouseMove','mouseDown','mouseUp'])mouse(w,type,...p,button);
 await pause(280);
}
const shots=process.env.KINAN_QA_SHOTS;
const {session,webContents}=require('electron');
const site='https://ring.invalid';
let pending;
async function fixture(req){
 const path=new URL(req.url).pathname;
 if(!path.includes('quick')&&!path.includes('favicon'))await new Promise(resolve=>{pending=resolve});
 if(path.includes('fail'))return Response.error();
 return new Response('<!doctype html><title>مرحبا</title><h1>Local</h1>',{headers:{'Content-Type':'text/html','Cache-Control':'no-store'}});
}
const state=w=>js(w,`[...document.querySelectorAll('#tabs .tab[data-activate]')].map(t=>{
 const line=t.querySelector('.tab-loading-ring'),i=line?.querySelector('.ring-sweep'),s=getComputedStyle(t),r=t.getBoundingClientRect(),l=line?.getBoundingClientRect();
 return {id:Number(t.dataset.activate),active:t.classList.contains('current'),busy:t.classList.contains('is-loading'),ring:!!line,
  phase:i?.getAnimations()[0]?.currentTime,dash:i&&getComputedStyle(i).strokeDashoffset,stroke:i&&getComputedStyle(i).strokeWidth,lap:i?.pathLength.baseVal,clip:s.overflow,border:s.borderWidth,
  width:Math.round(r.width),offset:l&&Math.round(l.x-r.x),animation:i&&getComputedStyle(i).animationName};
})`);
async function run(w,name){
 const floating=name==='float';
 const nav=route=>js(w,(floating?'void floating.navigate(':'void kinan.navigate(browser.activeId,')+JSON.stringify(site+'/'+name+route)+')');
 const ready=async label=>wait(label,async()=>{const tabs=await state(w);return tabs.length>0&&tabs.every(t=>!t.busy&&!t.ring)});
 const busy=async label=>{
  await wait(name+' '+label,async()=>pending&&(await state(w)).some(t=>t.busy&&t.ring&&t.active&&t.phase>0));
  const item=(await state(w)).find(t=>t.active);await pause(330);
  const next=(await state(w)).find(t=>t.active);
  assert(item.id===next.id&&item.dash!==next.dash&&next.animation==='kx-ring-turn',name+' sweep did not advance');
  assert(item.stroke==='2px'&&item.lap===100,'uniform stroke and normalized path length');
  console.log(name,label,item.id,item.dash,next.dash,item.clip,item.border,item.width,item.offset);
  if(shots){
   const box=await rect(w,'#tabs .tab.current');
   fs.writeFileSync(path.join(shots,name+'-'+label+'.png'),(await w.webContents.capturePage(box)).toPNG());
  }
  if(label==='slow'){
   const edges=await js(w,`(()=>{
    const track=document.querySelector('#tabs .tab.current .tab-loading-ring rect'),r=track.getBBox();
    // Probe across the four straight edges in SVG coordinates, independent of device scale.
    return [[r.x,r.y+r.height/2,1,0],[r.x+r.width,r.y+r.height/2,1,0],
     [r.x+r.width/2,r.y,0,1],[r.x+r.width/2,r.y+r.height,0,1]].map(([x,y,dx,dy])=>{
      let n=0;
      for(let j=-20;j<20;j++){const d=(j+.5)/10;if(track.isPointInStroke(new DOMPoint(x+dx*d,y+dy*d)))n++}
      return n/10;
     });
   })()`);
   console.log(name,'stroke widths',edges);
   assert.deepEqual(edges,[2,2,2,2]);
   const phases=[];
   for(let step=0;step<12;step++){
    await pause(235);
    const active=(await state(w)).find(t=>t.active);
    assert(active.id===item.id&&active.busy&&active.ring&&active.phase!=null);
    phases.push(Math.round(active.phase));
   }
   console.log(name,'slow ring elapsed milliseconds',phases.join(','));
   assert(phases.at(-1)>phases[0]+2000,'sweep advances through two full turns');
  }
  return item.id;
 };
 function release(){const done=pending;pending=null;done()}
 await nav('quick');await pause(1200);await ready('initial');
 const first=(await state(w)).find(t=>t.active).id;
 await click(w,'#newtab');await wait('second tab',async()=>(await state(w)).length===2);
 await nav('slow');const second=await busy('slow');
 assert.notEqual(first,second);
 const activate=async id=>{
  await js(w,floating?'floating.action("tab-activate",{id:'+id+'})':'kinan.activate('+id+')');
  await wait('active '+id,async()=>(await state(w)).some(t=>t.active&&t.id===id));await pause(380);
 };
 await activate(first);
 const bg=await state(w);console.log(name,'switched',JSON.stringify(bg));
 assert.deepEqual(bg.filter(t=>t.ring||t.busy).map(t=>t.id),[second]);
 if(shots)fs.writeFileSync(path.join(shots,name+'-background.png'),(await w.webContents.capturePage(await rect(w,'#tabs'))).toPNG());
 await activate(second);release();await ready('complete');
 await pause(350);await click(w,floating?'[data-action="reload"]':'#reload');await busy('reload');
 const wc=webContents.getAllWebContents().find(x=>x.getURL()===site+'/'+name+'slow');
 if(floating)wc.stop();else await click(w,'#stopLoading');
 await ready('cancel');release();await pause(500);
 await nav('fail');await busy('failure');release();await pause(600);await ready('failure');
 console.log('PASS',name,'completion, switch, reload, cancellation and failure');
}
// Use the same origin and session. The native zoom must change the layout viewport
// in the target only, including after the other window has changed its own level.
async function checkZoom(){
 const m=get('index'),b=get('floating-bar');
 await js(m,'void kinan.navigate(browser.activeId,"'+site+'/quick-main")');
 await js(b,'void floating.navigate("'+site+'/quick-float")');
 const page=name=>webContents.getAllWebContents().find(w=>w.getURL()===site+'/quick-'+name&&!w.isLoading());
 await wait('both pages ready',()=>page('main')&&page('float'));
 const main=page('main'),floating=page('float');
 assert.equal(main.session,floating.session);
 assert.equal(floating.getZoomMode(),'isolated');
 const size=wc=>wc.executeJavaScript('innerWidth');
 await pause(400);
 const m0=await size(main),f0=await size(floating);
 for(const [w,wc,seq] of [[m,main,[['=',110,100],['=',125,100]]],
   [b,floating,[['-',125,90],['0',125,100],['=',125,110],['=',125,125]]],
   [m,main,[['0',100,125],['-',90,125],['0',100,125]]],[b,floating,[['0',100,100]]]]){
  w.focus();wc.focus();await pause(180);
  for(const [keyCode,mz,fz] of seq){
   for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode,modifiers:['control']});
   await wait('native zoom '+mz+'/'+fz,()=>Math.round(main.getZoomFactor()*100)===mz&&Math.round(floating.getZoomFactor()*100)===fz);
   await pause(250);
   const mw=await size(main),fw=await size(floating);
   console.log('zoom, viewport',mz,mw,fz,fw);
   assert(Math.abs(mw-m0*100/mz)<=2&&Math.abs(fw-f0*100/fz)<=2,'independent layout viewports');
  }
 }
 console.log('PASS native zoom, reset and same-site layout isolation');
}
setTimeout(()=>app.exit(2),90000);
(async()=>{
 await wait('startup',()=>get('index')&&get('floating-bar')&&js(get('index'),'!!browser.activeId'));
 await session.defaultSession.protocol.handle('https',fixture);
 for(const [w,name] of [[get('index'),'main'],[get('floating-bar'),'float']]){
  try{w.show();w.focus();await run(w,name)}catch(e){console.error(name,e.stack,JSON.stringify(await state(w)));if(pending){pending();pending=null}process.exitCode=1}
 }
 await checkZoom();
 app.exit(process.exitCode||0);
})().catch(e=>{console.error(e.stack);app.exit(1)});
