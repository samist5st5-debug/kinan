'use strict';
// Screenshot phase 4 in a real KINAN renderer on Windows: a saved picture enters the history, the history dialog
// lists it, pinning opens an always-on-top window on that file, and Windows OCR reads the words back.
// Run with: npx electron scripts/capture-extras-runtime.js
const {app,BrowserWindow}=require('electron');
// Never the person's clipboard, and test windows stay off screen.
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-extras-')));
// Its own downloads folder: the test never writes into the person's screenshots.
app.setPath('downloads',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-extras-dl-')));
app.commandLine.appendSwitch('disable-gpu');
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let w;
const js=code=>w.webContents.executeJavaScript(code,true);
const wait=async(code,label)=>{for(let n=0;n<600;n++){try{if(await js(code))return}catch{}await pause(50)}throw Error(label)};
(async()=>{try{
  await app.whenReady();
  for(let n=0;n<300;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(w)break;await pause(50)}
  assert(w,'the shell window appears');
  await wait('typeof KinanCaptureToast!=="undefined"&&typeof api==="object"','the card layer and the bridge');
  const saved=await js(`(()=>{const c=document.createElement('canvas');c.width=900;c.height=260;const x=c.getContext('2d');
    x.fillStyle='#fff';x.fillRect(0,0,900,260);x.fillStyle='#000';x.font='64px Arial';x.fillText('KINAN browser 2026',40,150);
    return api.captureEditSave({dataUrl:c.toDataURL('image/png')})})()`);
  assert.equal(saved?.ok,true,'the picture is saved');
  const history=await js('api.captureHistory()');
  assert.equal(history.items[0]?.name,saved.file,'the saved picture heads the history');
  assert.ok(history.items[0].thumb.startsWith('data:image/'),'with a thumbnail');
  await js('KinanCaptureToast.openHistory()');
  await wait('document.querySelectorAll(".capture-history li button").length>=2&&hasOpenOverlay()','the history dialog lists it above the page');
  assert.equal(await js('!document.querySelector("#screenshotPopover").hidden&&!activeModal'),true,'recent screenshots are a small popover, not a dialog');
  assert.deepEqual(await js('[...document.querySelectorAll("#screenshotPopover button")].filter(b=>!(b.textContent.trim()===""&&b.dataset.kTip&&b.getAttribute("aria-label"))).map(b=>b.outerHTML.slice(0,90))'),[],'its buttons are named icons');
  // Back returns to the capture view and the popover stays open.
  await js('document.querySelector("#screenshotPopover [data-capture-back]").click()');await pause(200);
  assert.equal(await js('!document.querySelector("#screenshotPopover").hidden&&!!document.querySelector("[data-capture-go]")'),true,'back keeps the popover open');
  await js('closeScreenshotPopover()');

  assert.equal((await js('api.capturePin("../x.png")')).ok,false,'a path is refused');
  assert.equal((await js('api.capturePin('+JSON.stringify(saved.file)+')')).ok,true,'the picture is pinned');
  const pin=BrowserWindow.getAllWindows().find(x=>x!==w&&x.getTitle().endsWith('.png'));
  assert.ok(pin,'a pin window exists: '+JSON.stringify(BrowserWindow.getAllWindows().map(x=>[x.getTitle(),x.isAlwaysOnTop(),x.webContents.getURL().slice(0,60)])));
  assert.ok(pin.isAlwaysOnTop(),'always on top');assert.ok(pin.webContents.getURL().startsWith('file:'),'on the file itself');
  assert.equal(await pin.webContents.executeJavaScript('!!document.querySelector("#kinanPinClose svg")'),true,'the pinned window carries the KINAN ×');
  const closed=new Promise(resolve=>pin.once('closed',resolve));
  await pin.webContents.executeJavaScript('document.getElementById("kinanPinClose").click();true');
  await closed;

  const probe=await js('api.captureOcr(null)');
  if(!probe.available){console.log('PASS (history, pin) — OCR is not available on this machine, so it was NOT tested');app.exit(0);return}
  const read=await js('api.captureOcr('+JSON.stringify(saved.file)+')');
  assert.equal(read.ok,true,'OCR answers: '+JSON.stringify(read));
  assert.match(read.text,/KINAN\s+browser/i,'the words are read back: '+read.text);
  console.log('PASS screenshot phase 4: history, history dialog, pin, and Windows OCR read «'+read.text+'»');
  app.exit(0);
}catch(error){console.error('FAIL screenshot phase 4:',error&&error.message||error);app.exit(1)}})();
