'use strict';
// Screenshot editor look (owner 2026-12-11, Windows screenshots): the panel keeps its width when the Text tool shows
// the font and size lists (item 9); drawing tools show their own icon as the cursor, never the plain crosshair
// (item 3); the callout is one outline whose tail opens out of the body, with no line across its mouth (item 10);
// Save is a plain icon button like its neighbours, not a filled accent block (item 12); a custom colour opens the
// app's own colour chooser (item 11, never <input type=color>). Arabic and English.
// Run: npm run check:screenshot-editor-look   (screenshots: KINAN_QA_CAPTURE_DIR=<dir>)
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-shot-look-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const shot=async name=>{if(!out)return;win.webContents.invalidate();await pause(300);fs.writeFileSync(path.join(out,name+'.png'),(await win.webContents.capturePage()).toPNG())};
const send=(type,x,y,extra={})=>win.webContents.sendInputEvent({type,x:Math.round(x),y:Math.round(y),...extra});
// Image px -> window px on the editor canvas.
const at=(x,y)=>js(`(()=>{const c=document.getElementById('captureEditorCanvas'),r=c.getBoundingClientRect();return{x:r.left+${x}*r.width/c.width,y:r.top+${y}*r.height/c.height}})()`);
async function drag(x1,y1,x2,y2){const a=await at(x1,y1),b=await at(x2,y2);send('mouseMove',a.x,a.y);await pause(30);send('mouseDown',a.x,a.y,{button:'left',clickCount:1});
 for(let i=1;i<=8;i++){send('mouseMove',a.x+(b.x-a.x)*i/8,a.y+(b.y-a.y)*i/8,{modifiers:['leftButtonDown']});await pause(15)}send('mouseUp',b.x,b.y,{button:'left',clickCount:1});await pause(120)}
const pixel=(x,y)=>js(`(()=>{const c=document.getElementById('captureEditorCanvas'),d=c.getContext('2d').getImageData(${x},${y},1,1).data;return [d[0],d[1],d[2]]})()`);
const deadline=setTimeout(()=>{console.error('FAIL screenshot editor look deadline');app.exit(1)},170000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof KinanEditor!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(500);
 const dataUrl=await js(`(()=>{const c=document.createElement('canvas');c.width=600;c.height=400;const g=c.getContext('2d');g.fillStyle='#ffffff';g.fillRect(0,0,600,400);return c.toDataURL('image/png')})()`);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(300);
  await js('KinanEditor.open('+JSON.stringify({dataUrl,name:'look.png'})+')');
  await until('editor open',()=>js('KinanEditor.state().open===true&&document.getElementById("captureEditorCanvas").width===600'));await pause(300);
  const W=()=>js(`(()=>{const r=document.querySelector('.capture-editor-panel').getBoundingClientRect();return Math.round(r.width)+'x'+Math.round(r.height)})()`);
  // 9: the panel does not grow when Text shows its lists, nor when an item is selected.
  await js(`document.getElementById('captureEditorPen').click();1`);await pause(150);const before=await W();
  await js(`document.getElementById('captureEditorTextTool').click();1`);await pause(150);const text=await W();
  assert.equal(text,before,lang+': the panel keeps its size when the Text tool shows the font and size lists');
  await shot('tb-9-after-'+lang);
  // Owner 2026-12-11 item 2: choosing a font or a size (any of them, a long local font name too, and a font that draws
  // wider once it has loaded) never changes the panel's size either.
  await js(`(()=>{document.body.style.setProperty('--kx-local-font',JSON.stringify('Extraordinarily Long Local Font Family Name Condensed Bold Italic'));return 1})()`);
  await js('KinanEditor.close()');await pause(200);await js('KinanEditor.open('+JSON.stringify({dataUrl,name:'look.png'})+')');
  await until('editor reopened',()=>js('KinanEditor.state().open===true&&document.getElementById("captureEditorCanvas").width===600'));await pause(200);
  await js(`document.getElementById('captureEditorTextTool').click();1`);await pause(150);
  const base=await W(),fontW=()=>js(`Math.round(document.getElementById('captureEditorFont').getBoundingClientRect().width)`),baseFont=await fontW();
  const keys=await js(`[...document.getElementById('captureEditorFont').options].map(o=>o.value)`);
  assert(keys.includes('local')&&await js(`[...document.getElementById('captureEditorFont').options].find(o=>o.value==='local').textContent.length>40`),lang+': the long local font name is in the list');
  const pick=(id,v)=>js(`(()=>{const s=document.getElementById(${JSON.stringify(id)});s.value=${JSON.stringify(v)};s.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`);
  for(const k of [...keys,...keys.slice().reverse()]){await pick('captureEditorFont',k);await pause(80);
   assert.equal(await W(),base,lang+': the panel keeps its size after choosing the font '+k+' ('+await js(`[...document.querySelectorAll('.capture-editor-panel header *')].filter(e=>e.offsetWidth).map(e=>(e.id||e.className)+':'+e.offsetWidth).join(' ')`)+')');assert.equal(await fontW(),baseFont,lang+': the font list keeps its width after choosing '+k)}
  for(const v of ['12','48','24']){await pick('captureEditorFontSize',v);await pause(60);assert.equal(await W(),base,lang+': the panel keeps its size after choosing size '+v)}
  // A font that finished loading draws its row wider than the fallback did: the list must not follow it.
  await js(`(()=>{for(const o of document.getElementById('captureEditorFont').options)o.style.fontSize='22px';return 1})()`);await pause(100);
  await pick('captureEditorFont','cairo');await pause(80);
  assert.equal(await W(),base,lang+': the panel keeps its size when a font loads wider');
  // A line of text selected with another font keeps it too.
  await drag(150,150,151,151);await pause(100);
  assert.equal(await W(),base,lang+': the panel keeps its size with the text tool in use');
  await shot('o13-2-'+lang);
  await js(`(()=>{for(const o of document.getElementById('captureEditorFont').options)o.style.fontSize='';document.body.style.removeProperty('--kx-local-font');return 1})()`);
  await js('KinanEditor.close()');await pause(200);await js('KinanEditor.open('+JSON.stringify({dataUrl,name:'look.png'})+')');
  await until('editor reopened 2',()=>js('KinanEditor.state().open===true&&document.getElementById("captureEditorCanvas").width===600'));await pause(200);
  if(await js('KinanEditor.state().typing'))await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1`);
  // 3: each drawing tool has its icon as the cursor (a url image), not the bare crosshair.
  const cursors={};
  for(const id of ['Pen','Arrow','Crop','Pixelate']){await js(`document.getElementById('captureEditor${id}').click();1`);await pause(60);cursors[id]=await js(`getComputedStyle(document.getElementById('captureEditorCanvas')).cursor`)}
  await js(`(()=>{document.getElementById('captureEditorShapes').click();document.querySelector('[data-editor-shape="callout"]').click();return 1})()`);await pause(80);
  cursors.shape=await js(`getComputedStyle(document.getElementById('captureEditorCanvas')).cursor`);
  for(const [k,v] of Object.entries(cursors))assert(/^url\(/.test(v)&&!/^crosshair$/.test(v),lang+': '+k+' cursor is its icon ('+v.slice(0,40)+')');
  // 10: the callout, drawn 100,80 -> 400,230 on white: stroke on the bottom edge away from the tail, open mouth over the tail.
  await drag(100,80,400,230);await pause(200);
  const x=100,w=300,y=80,h=150;
  const edge=await pixel(Math.round(x+w*.75),y+h),mouth=await pixel(Math.round(x+w*.31),y+h),inside=await pixel(Math.round(x+w*.31),y+h+6);
  const ink=p=>p[0]+p[1]+p[2]<700;
  assert(ink(edge),lang+': the callout body has its bottom edge ('+edge+')');
  assert(!ink(mouth),lang+': no line across the tail\'s mouth (one outline) ('+mouth+')');
  assert(!ink(inside),lang+': the tail is open inside, joined to the body ('+inside+')');
  await shot('tb-10-after-'+lang);
  // 12: Save is a plain icon button (transparent at rest) like Close.
  const save=await js(`getComputedStyle(document.getElementById('captureEditorSave')).backgroundColor`),close=await js(`getComputedStyle(document.getElementById('captureEditorClose')).backgroundColor`);
  assert.equal(save,close,lang+': Save rests like the other icon buttons ('+save+' vs '+close+')');
  // 11: a custom colour button opens KINAN's own colour chooser; picking from it sets the colour.
  assert.equal(await js(`document.querySelectorAll('#captureEditor input[type="color"]').length`),0,'no input type=color');
  await js(`document.getElementById('captureEditorCustomColor').click();1`);
  await until(lang+' colour chooser open',()=>js(`!!document.querySelector('body>.kpdf-color')`),3000);
  const z=await js(`(()=>{const b=document.querySelector('body>.kpdf-color').getBoundingClientRect(),e=document.elementFromPoint(b.left+b.width/2,b.top+20);return !!e&&!!e.closest('.kpdf-color')})()`);
  assert(z,lang+': the colour chooser draws above the editor');
  await shot('tb-11-after-'+lang);
  await js(`document.querySelector('body>.kpdf-color .kpdf-cswatch[data-colour="#000000"]').click();1`);await pause(100);
  assert.equal(await js('KinanEditor.state().color'),'#000000',lang+': the picked colour is the editor colour');
  assert.equal(await js(`document.getElementById('captureEditorCustomColor').getAttribute('aria-pressed')`),'true',lang+': the custom colour button shows it is the colour in use');
  await js('KinanEditor.close()');await pause(400);
  console.log('OK screenshot editor look '+lang);
 }
 console.log('PASS screenshot editor look');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
