'use strict';
// Site styles «مظهر الموقع» in the real app: a saved rule reaches the open page without a reload, deleting restores it,
// and the picker (real mouse clicks in the page) brings the chosen selector back to the editor.
// Run with: npx electron scripts/site-styles-runtime.js
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-styles-')));
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(read,label,tries=160)=>{for(let n=0;n<tries;n++){try{const v=await read();if(v)return v}catch{}await pause(50)}throw Error(label)};
setTimeout(()=>{console.log('FAIL site styles: timed out');app.exit(1)},60000);
(async()=>{try{
  await app.whenReady();
  const server=http.createServer((q,s)=>{s.writeHead(200,{'content-type':'text/html'});s.end('<!doctype html><title>styled</title><body style="margin:0"><h1 id="target" style="margin:0;height:200px">Heading</h1>')});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port+'/';
  const shell=await until(()=>BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html')),'the shell window');
  shell.setBounds({x:0,y:0,width:1280,height:840});
  const js=code=>shell.webContents.executeJavaScript(code,true);
  await until(()=>js('typeof browser==="object"&&!!browser&&typeof KinanSiteStyles==="object"'),'the bridge');
  await js('window.kinan.navigate(browser.activeId,'+JSON.stringify(base)+')');
  const page=await until(()=>webContents.getAllWebContents().find(c=>c.getURL()===base&&!c.isLoading()),'the page');
  const color=()=>page.executeJavaScript('getComputedStyle(document.getElementById("target")).color');
  const original=await color();
  // Site-owned calendar, context menu and reaction controls must not inherit the shell tint.
  await page.executeJavaScript(`document.body.insertAdjacentHTML('beforeend','<div id="siteControls"><div role="dialog"><button style="color:green">Today</button><button>12</button></div><div role="menu"><div role="menuitem">Reply</div><button>Like</button><button>Heart</button></div></div>')`);
  const previous=await js('pref.look.accentGradient');
  for(const on of [false,true,false]){
   await js('pref.look.accentGradient='+on+';applyTheme();kex.appearance();save();true');
   await pause(500);
   const images=await page.executeJavaScript('Array.from(document.querySelectorAll("#siteControls button,#siteControls [role=menuitem]"),b=>getComputedStyle(b).backgroundImage)');
   assert.deepEqual(images,Array(5).fill('none'),'site controls stay untouched with button gradient '+on);
  }
  await js('pref.look.accentGradient='+previous+';applyTheme();kex.appearance();save();true');
  await page.executeJavaScript('document.getElementById("siteControls").remove()');

  const saved=await js('window.kinan.siteStyleSave({url:'+JSON.stringify(base)+',selector:"#target",options:{color:"#ff0000"},css:""})');
  assert.equal(saved.ok,true,'the rule is saved: '+JSON.stringify(saved));
  await until(async()=>await color()==='rgb(255, 0, 0)','the open page takes the rule without a reload');
  assert.equal((await js('window.kinan.siteStyleSave({url:'+JSON.stringify(base)+',css:"@import url(https://x.test/a.css)",options:{}})')).ok,false,'an import is refused');
  assert.equal(await js('window.kinan.siteStyleDelete('+JSON.stringify(saved.rule.host)+')'),true);
  await until(async()=>await color()===original,'deleting restores the page');

  await js('KinanSiteStyles.openForTab(browser.activeId)');
  await until(()=>js('!activeModal&&!!document.querySelector("#siteDarkPopover #siteLookEditor [data-ss-pick]")&&hasOpenOverlay()'),'the editor opens above the page, inside the address-bar window');
  await js('document.querySelector("#siteLookEditor [data-ss-pick]").click()');
  await until(()=>js('document.getElementById("siteDarkPopover").hidden'),'the window closes while picking');
  await pause(600);
  for(const type of ['mouseMove','mouseDown','mouseUp']){page.sendInputEvent({type,x:60,y:60,button:'left',clickCount:1});await pause(150)}
  await until(()=>js('!document.getElementById("siteDarkPopover").hidden&&document.querySelector("#siteLookEditor")?.textContent.includes("#target")'),'the picked selector returns to the editor');
  console.log('PASS site styles: a rule reaches the open page and leaves it, imports are refused, and the picker returns the clicked element.');
  app.exit(0);
}catch(error){console.log('FAIL site styles:',error&&error.message||error);app.exit(1)}})();
