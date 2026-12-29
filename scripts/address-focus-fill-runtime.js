'use strict';
// Run with Electron, e.g. electron scripts/address-focus-fill-runtime.js.
// Uses shell markup/styles only, with no application services or user profile.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..','ui'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-focus-fill-'));
app.setPath('userData',temp);
app.setPath('sessionData',temp);
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:880,height:400});
 const html=read('index.html');
 const form=html.match(/<form id="addressForm"[\s\S]*?<\/form>/)[0];
 const css=[...html.matchAll(/<link rel="stylesheet" href="([^"]+\.css)"/g)].map(([,f])=>read(f)).join('\n');
 const fixture='<meta charset="utf-8"><style>'+css+'\nbody{--accent:#346bc1}.fixture{width:640px;margin:30px auto}</style><div class="fixture">'+form+'</div>';
 await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(fixture));
 const wc=win.webContents;
 wc.debugger.attach('1.3');
 const js=s=>wc.executeJavaScript(s);
 await js(`document.body.classList.add('kx-reduced-motion');for(const id of ['secure','siteDarkButton']){
  const b=document.getElementById(id);b.hidden=false;b.style.setProperty('display','inline-flex','important');
  b.addEventListener('click',()=>b.setAttribute('aria-expanded','true'));
 }; void 0`);
 const point=sel=>js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 const event=async(type,sel)=>{
  const pt=await point(sel); assert.equal(await js(`document.elementFromPoint(${pt.x},${pt.y})?.closest('button,input')?.id`),sel.slice(1));
  await wc.debugger.sendCommand('Input.dispatchMouseEvent',{type,...pt,button:'left',clickCount:1});
 };
 const bg=()=>js('getComputedStyle(document.querySelector("#addressForm")).backgroundColor');
 for(const [lang,dir] of [['ar','rtl'],['en','ltr']]){
  await js(`document.documentElement.lang='${lang}';document.documentElement.dir='${dir}';document.activeElement.blur();`);
  const idle=await bg();
  assert.notEqual(idle,'rgb(255, 255, 255)');
  for(const id of ['secure','siteDarkButton']){
   await event('mousePressed','#'+id);
   assert.equal(await js('document.activeElement.id'),id);
   assert.equal(await bg(),idle,lang+' '+id+' mouse-down must not whiten the field');
   await event('mouseReleased','#'+id);
   assert.equal(await js(`document.getElementById('${id}').getAttribute('aria-expanded')`),'true');
   assert.equal(await bg(),idle,lang+' '+id+' after click');
  }
  await event('mousePressed','#address');await event('mouseReleased','#address');
  assert.equal(await js('document.activeElement.id'),'address');
  assert.equal(await bg(),'rgb(255, 255, 255)',lang+' input focus');
  for(const type of ['keyDown','keyUp'])await wc.debugger.sendCommand('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  assert.equal(await js('document.activeElement.id'),'siteDarkButton',lang+' keeps the button in the Tab order');
  assert.equal(await js('document.activeElement.matches(":focus-visible")'),true);
  assert.equal(await bg(),idle,lang+' keyboard button focus does not whiten the field');
  assert.match(await js('getComputedStyle(document.querySelector("#addressForm")).boxShadow'),/3px/,lang+' focus ring remains');
 }
 console.log('PASS native Chromium input in light theme: idle fill during both adjacent panel-button clicks; true input focus turns white in ar/en');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
