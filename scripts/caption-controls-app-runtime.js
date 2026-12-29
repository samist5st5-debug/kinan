'use strict';
// Runs the production shell against a disposable profile, not an installed copy.
const {app,BrowserWindow,dialog}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-chrome-controls-'));
app.setPath('userData',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',language:'ar',floatingBrowserEnabled:false}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
dialog.showMessageBox=async()=>({response:0,checkboxChecked:false});
require('../electron/main.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const timeout=setTimeout(()=>{console.error('FAIL chrome controls deadline');app.exit(1)},85000);
async function until(label,fn,iterations=125){
 for(let i=0;i<iterations;i++){try{const result=await fn();if(result)return result}catch{}await wait(40)}
 throw Error('Timeout: '+label);
}
function shell(){return BrowserWindow.getAllWindows().find(x=>!x.isDestroyed()&&x.webContents.getURL().endsWith('/ui/index.html'))}
(async()=>{
 await app.whenReady();
 const win=await until('actual KINAN shell',shell,500),js=code=>win.webContents.executeJavaScript(code,true);
 await until('shell ready',()=>js('typeof browser!=="undefined"&&!!browser.activeId'),375);
 await js('document.getElementById("kinanSetup")?.remove();true');
 const metrics=`[...document.querySelectorAll('.window-controls button')].map(b=>{
  const r=b.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),top:Math.round(r.top),
    x:r.x,edge:document.documentElement.dir==='rtl'?r.left:innerWidth-r.right,aria:b.getAttribute('aria-label'),
    noDrag:getComputedStyle(b).webkitAppRegion==='no-drag'}
 })`;
 for(const dir of ['rtl','ltr'])for(const vertical of [false,true]){
  const lang=dir==='rtl'?'ar':'en';
  await js(`(async()=>{await kinan.setLanguage('${lang}');pref.verticalTabs=${vertical};save();kex.sync();render();return true})()`);
  await until('direction and tab placement',()=>js(`document.documentElement.dir==='${dir}'&&!!document.getElementById('verticalTabs')===${vertical}`));
  win.restore();win.show();win.focus();
  if(win.isMaximized())win.unmaximize();
  await until('restored before maximize test',()=>!win.isMaximized());
  const [close,max,min]=await js(metrics);
  for(const m of [close,max,min]){assert.equal(m.w,40);assert.equal(m.h,34);assert.equal(m.top,0);assert(m.noDrag);assert(m.aria);}
  assert(Math.abs(close.edge)<1);assert.equal(close.x<min.x,dir==='rtl');
  const closeId=await js(`document.elementFromPoint(${dir==='rtl'?1:'innerWidth-2'},1)?.closest('button')?.id`);
  assert.equal(closeId,'windowClose');
  await js("document.getElementById('windowMaximize').focus();true");
  assert.equal(await js('document.activeElement.id'),'windowMaximize');
  // The focused native button's click dispatch exercises the real preload/IPC.
  // Physical keyboard delivery needs a foreground Windows desktop.
  await js('document.activeElement.click();true');
  await until('maximize caption',()=>win.isMaximized());
  await js("document.getElementById('windowMaximize').click();true");
  await until('restore caption',()=>!win.isMaximized());
  await js("document.getElementById('windowMinimize').click();true");
  await until('real minimize',()=>win.isMinimized());
  win.restore();
  console.log('PASS actual KINAN '+dir+' '+(vertical?'vertical':'horizontal')+': edge, accessible focus, maximize/restore/minimize');
 }
 const keeper=new BrowserWindow({show:false});
 await js("document.getElementById('windowClose').click();true").catch(()=>{});
 await until('real close',()=>win.isDestroyed());
 console.log('PASS actual KINAN close caption closed its window');
 keeper.destroy();clearTimeout(timeout);app.exit(0);
})().catch(e=>{console.error(e);app.exit(1)});
