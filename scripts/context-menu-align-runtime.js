'use strict';
// Live check of the page right-click menu the shell draws (showThemedContext, ui/app-managers.js) with the rows a video
// page gives: check rows (loop, controls, picture in picture), plain rows, rows with a shortcut, a disabled one, and
// submenu rows. In Arabic every label ends on one right edge, every shortcut starts on one left edge, every submenu
// arrow sits at the left and points left, and the menu opens to the LEFT of the pointer (its submenus too), staying in
// the window at the edges. In English the same column rules hold mirrored and the menu still opens to the right.
// Run: npm run check:context-menu-align
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-ctx-align-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const settled=()=>js('Promise.all(document.getAnimations().map(a=>a.finish?.())).then(()=>true)');
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});
const panelOpen=()=>js('!!document.getElementById("kxSubmenu")&&!document.getElementById("kxSubmenu").hidden');
// The rows of the menu a video page gives (the same shapes main's serializeMenu sends), labels from the shell's strings.
const ITEMS=`(()=>{let n=0;const r=(key,extra={})=>({id:String(n++),label:t(key),enabled:true,accel:'',...extra});
 return [r('ctxMediaLoop',{checked:false}),r('ctxMediaControls',{checked:true}),r('ctxMediaPip',{checked:false}),{sep:true},
  r('ctxSaveThisVideo'),r('ctxPageMedia',{submenu:[r('ctxCopyLink'),r('ctxMediaLoop',{checked:true}),r('back',{accel:'Alt+Left'})]}),{sep:true},
  r('back',{accel:'Alt+Left'}),r('forward',{accel:'Alt+Right',enabled:false}),r('reload',{accel:'Ctrl+R'}),{sep:true},
  r('kxSavePage',{accel:'Ctrl+S'}),r('kxPrint',{accel:'Ctrl+P'}),r('ctxCopyPageAddress'),r('ctxOpenPageAccount',{submenu:[r('ctxCopyLink'),r('reload',{accel:'Ctrl+R'})]}),
  r('ctxTranslatePage'),{sep:true},r('ctxViewSource',{accel:'Ctrl+U'}),r('ctxInspect',{accel:'F12'})]})()`;
// Per row: the extent of the label's own glyphs (a Range over its text, so text-align inside a wide box counts), the
// shortcut box, the check mark box and the submenu arrow (with its drawn direction).
const COLUMNS=sel=>js(`(()=>{const out=[];for(const b of document.querySelectorAll(${JSON.stringify(sel)})){
  if(b.closest('.kx-cascade-items'))continue;
  const walker=document.createTreeWalker(b,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest('kbd,.kx-cascade-arrow,.themed-menu-check')||!n.textContent.trim()?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
  const node=walker.nextNode();if(!node)continue;const range=document.createRange();range.selectNodeContents(node);const l=range.getBoundingClientRect();
  const k=b.querySelector('kbd')?.getBoundingClientRect(),c=b.querySelector('.themed-menu-check')?.getBoundingClientRect(),a=b.querySelector('.kx-cascade-arrow');
  const ar=a?.getBoundingClientRect(),tf=n=>{const v=n?getComputedStyle(n).transform:'none';return new DOMMatrix(v==='none'?undefined:v)},m=a?tf(a).multiply(tf(a.querySelector('svg'))):null;
  out.push({text:node.textContent.trim(),lL:l.left,lR:l.right,kL:k?.left,kR:k?.right,cL:c?.left,cR:c?.right,aL:ar?.left,aR:ar?.right,aFlip:m?m.a<0:null,bL:b.getBoundingClientRect().left,bR:b.getBoundingClientRect().right})}return out})()`);
const spread=(rows,key)=>{const v=rows.map(r=>r[key]).filter(Number.isFinite);return v.length?Math.max(...v)-Math.min(...v):0};
function checkColumns(rows,lang,where){
 assert(rows.length>=2,where+': rows measured '+rows.length);
 const show=key=>JSON.stringify(rows.map(r=>[r.text,Math.round(r[key])]));
 if(lang==='ar'){
  assert(spread(rows,'lR')<=1,where+': Arabic labels end on one right edge '+show('lR'));
  assert(spread(rows,'kL')<=1,where+': shortcuts start on one left edge '+show('kL'));
  for(const r of rows){if(Number.isFinite(r.kR))assert(r.kR<r.lL,where+': shortcut left of its label '+r.text);if(Number.isFinite(r.aR)){assert(r.aR<r.lL,where+': arrow left of its label '+r.text);assert.equal(r.aFlip,true,where+': Arabic arrow points left '+r.text)}
   if(Number.isFinite(r.cL))assert(r.cL>r.lR,where+': the check mark is right of its label '+r.text)}
 }else{
  assert(spread(rows,'lL')<=1,where+': English labels start on one left edge '+show('lL'));
  assert(spread(rows,'kR')<=1,where+': shortcuts end on one right edge '+show('kR'));
  for(const r of rows){if(Number.isFinite(r.kL))assert(r.kL>r.lR,where+': shortcut right of its label '+r.text);if(Number.isFinite(r.aL)){assert(r.aL>r.lR,where+': arrow right of its label '+r.text);assert.equal(r.aFlip,false,where+': English arrow points right '+r.text)}
   if(Number.isFinite(r.cR))assert(r.cR<r.lL,where+': the check mark is left of its label '+r.text)}
 }
 assert(spread(rows,'aL')<=1,where+': submenu arrows in one column');
}
const menuRect=()=>js('(()=>{const r=document.getElementById("tabContext").getBoundingClientRect();return{l:r.left,r:r.right,t:r.top,b:r.bottom,w:innerWidth,h:innerHeight}})()');
const subRect=()=>js('(()=>{const r=document.getElementById("kxSubmenu").getBoundingClientRect();return{l:r.left,r:r.right,t:r.top,b:r.bottom}})()');
async function open(x,y){await js('closeTabContext(true);showThemedContext({seq:1,x:'+x+',y:'+y+',items:'+ITEMS+'})');await until('menu',()=>js('!document.getElementById("tabContext").hidden'));await settled();await pause(60);await settled()}
async function hoverSub(index){
 const p=await js('(()=>{const r=document.querySelectorAll("#tabContext .kx-cascade-trigger")['+index+'].getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()');
 move({x:p.x+20,y:p.y});await pause(30);move(p);await until('submenu',panelOpen,2500);await settled();await pause(60);await settled();
}
const deadline=setTimeout(()=>{console.error('FAIL context-menu-align deadline');app.exit(1)},150000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(200);
  const W=await js('innerWidth'),H=await js('innerHeight');
  // Middle of the window: the corner on the pointer, growing toward the reading end.
  await open(640,120);let m=await menuRect();
  if(lang==='ar')assert(Math.abs(m.r-640)<=1,'Arabic: the menu opens to the left of the pointer '+JSON.stringify(m));
  else assert(Math.abs(m.l-640)<=1,'English: the menu opens to the right of the pointer '+JSON.stringify(m));
  assert(Math.abs(m.t-120)<=1,'the menu top is at the pointer');
  const origin=()=>js('getComputedStyle(document.getElementById("tabContext")).transformOrigin.split(" ").map(parseFloat)');
  let o=await origin();
  assert(Math.abs(o[0]-(lang==='ar'?m.r-m.l:0))<=2&&Math.abs(o[1])<=2,lang+': it unfolds from the pointer corner '+JSON.stringify(o));
  checkColumns(await COLUMNS('#tabContext :is(button[data-themed-item],.kx-cascade-trigger)'),lang,lang+' menu');
  for(const i of [0,1]){
   await hoverSub(i);const s=await subRect();m=await menuRect();
   if(lang==='ar')assert(s.r<=m.l+1,'Arabic: submenu '+i+' opens to the left '+JSON.stringify({s,m}));else assert(s.l>=m.r-1,'English: submenu '+i+' opens to the right '+JSON.stringify({s,m}));
   checkColumns(await COLUMNS('#kxSubmenu button'),lang,lang+' submenu '+i);
   await js('KINAN_SUBMENU.close()');await pause(50);
  }
  // At the reading end's edge the menu flips to stay inside, and its submenu stays on screen.
  const edge=lang==='ar'?20:W-20;
  await open(edge,H-40);m=await menuRect();
  assert(m.l>=7&&m.r<=W-7&&m.t>=7&&m.b<=H-7,lang+': the menu stays inside the window at the edge '+JSON.stringify(m));
  o=await origin();assert(Math.abs(o[1]-(m.b-m.t))<=2,lang+': opened above the pointer, it unfolds from its bottom '+JSON.stringify(o));
  await hoverSub(1);const s=await subRect();
  assert(s.l>=7&&s.r<=W-7&&s.t>=7&&s.b<=H-7,lang+': the submenu stays inside the window at the edge '+JSON.stringify(s));
  // Right at the pointer's far side (Arabic: room on the left only just short): still never off screen.
  await js('closeTabContext(true)');
  console.log('context-menu-align '+lang+' ok');
 }
 console.log('context menu align runtime passed');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e);app.exit(1)}})();
