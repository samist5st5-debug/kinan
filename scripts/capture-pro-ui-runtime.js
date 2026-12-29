'use strict';
// The screenshot-pro interface in a real KINAN renderer (not the main capture path, see capture-runtime.js):
// the new «after capture» and «format» rows in the screenshot popover, and the corner card after a capture —
// light Arabic and dark English, with screenshots saved for review.
// Run with: npx electron scripts/capture-pro-ui-runtime.js --shots
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
// Never the person's clipboard, and test windows stay off screen.
require('./capture-quiet-env.js');
const userData=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-capture-ui-'));
app.setPath('userData',userData);
app.commandLine.appendSwitch('disable-gpu');
const shots=process.argv.includes('--shots');
const outDir=path.join(__dirname,'..','docs','screenshots','screenshot-pro');
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let w;
const js=code=>w.webContents.executeJavaScript(code,true);
const wait=async(code,label)=>{for(let n=0;n<600;n++){try{if(await js(code))return}catch{}await pause(50)}throw Error(label)};
const shot=async name=>{
  await pause(500);
  const picture=await w.webContents.capturePage();
  if(shots){fs.mkdirSync(outDir,{recursive:true});fs.writeFileSync(path.join(outDir,name+'.png'),picture.toPNG())}
  return picture.getSize();
};
(async()=>{try{
  await app.whenReady();
  for(let n=0;n<300;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(w)break;await pause(50)}
  assert(w,'the shell window appears');
  w.setBounds({x:-4200,y:60,width:1280,height:820});
  await wait('typeof openScreenshotPopover==="function"&&typeof KinanCaptureToast!=="undefined"','shell functions');
  const thumb='data:image/jpeg;base64,'+(await w.webContents.capturePage()).resize({width:240}).toJPEG(70).toString('base64');

  // Light Arabic: the popover offers the three «after capture» choices and the three shapes.
  await js('setTheme("soft");setLanguage("ar")');
  await wait('document.documentElement.lang==="ar"&&!document.body.classList.contains("dark")','light arabic');
  await js('openScreenshotPopover()');
  await wait('!document.querySelector("#screenshotPopover").hidden&&document.querySelector("[data-capture-choice=after]")!==null','screenshot popover');
  const popover=await js('({after:[...document.querySelectorAll("[data-capture-choice=after]")].map(o=>o.dataset.value),format:[...document.querySelectorAll("[data-capture-choice=format]")].map(o=>o.dataset.value),hidden:document.querySelector("#screenshotPopover").hidden})');
  assert.deepEqual(popover.after,['copy','save','both'],'three «after capture» choices');
  assert.deepEqual(popover.format,['png','jpg','webp','page-pdf','image-pdf'],'PNG, JPG, WebP and the two PDF shapes');
  assert.equal(await js('document.querySelector("[data-capture-choice=format][aria-checked=true]").dataset.value'),'png','PNG is the default');
  assert.equal(await js('document.querySelector("[data-capture-choice=after][aria-checked=true]").dataset.value'),'both','the default reads «both»');
  await shot('popover-ar-light');
  await js('closeScreenshotPopover()');

  // The corner card: copied and saved, then the long-page reason.
  await js('KinanCaptureToast.show('+JSON.stringify({ok:true,format:'image',copied:true,saved:true,files:['KINAN-2026-11-28_10-00-00.png'],thumb})+')');
  await pause(300);
  const card=await js('(()=>{const n=document.querySelector("#captureToast");if(!n||n.hidden)return {hidden:true};const r=n.getBoundingClientRect();return {hidden:false,text:n.textContent.trim(),x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,innerWidth:innerWidth,innerHeight:innerHeight,buttons:[...n.querySelectorAll("button")].map(b=>b.textContent.trim()),focus:document.activeElement===n}})()');
  assert.equal(card.hidden,false,'the card shows');
  console.log('card ->',JSON.stringify({text:card.text,buttons:card.buttons}));
  assert.match(card.text,/نُسخت وحُفظت/,'it says the picture was copied: '+card.text);
  assert(card.buttons.length>=2,'a saved capture offers edit and the folder');
  // Icons only, each named by a tip and an accessible label (Sami: no words on buttons).
  const iconOnly=root=>js('[...document.querySelectorAll('+JSON.stringify(root)+')].filter(b=>!((b.textContent.trim()===""||b.matches("[role=radio]"))&&(b.querySelector("svg.ki")||b.matches(".capture-toast-thumb,[role=radio]"))&&b.dataset.kTip&&b.getAttribute("aria-label"))).map(b=>b.outerHTML.slice(0,90))');
  assert.deepEqual(await iconOnly('#captureToast button'),[],'card buttons are named icons');
  await js('openScreenshotPopover()');await pause(300);
  assert.deepEqual(await iconOnly('#screenshotPopover button'),[],'popover buttons are named icons');
  await js('closeScreenshotPopover()');
  assert.equal(card.focus,false,'it never takes the focus');
  assert(card.x>=0&&card.y>=0&&card.right<=card.innerWidth&&card.bottom<=card.innerHeight,'the card is inside the window');
  const sizeLight=await shot('card-ar-light');
  assert(sizeLight.width>100);

  // Dark English, the long-page reason (saved only) and the PDF wording.
  await js('KinanCaptureToast.hide();setTheme("midnight");setLanguage("en")');
  await wait('document.documentElement.lang==="en"&&document.body.classList.contains("dark")','dark english');
  await js('KinanCaptureToast.show('+JSON.stringify({ok:true,format:'pdf',pdfKind:'page',copied:false,saved:true,thumb})+')');
  await pause(350);
  const darkCard=await js('(()=>{const n=document.querySelector("#captureToast");const r=n.getBoundingClientRect();return {text:n.textContent.trim(),x:r.x,right:r.right,width:r.width,dir:getComputedStyle(n).direction}})()');
  assert.match(darkCard.text,/PDF.* was saved/,'the PDF is reported as a saved document');
  await shot('card-en-dark');

  // It hides itself after five seconds, and Escape closes it sooner.
  await pause(5600);
  assert.equal(await js('document.querySelector("#captureToast").hidden'),true,'the card hides by itself');
  await js('KinanCaptureToast.show({ok:true,format:"image",copied:true,saved:false})');
  await pause(250);
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  await pause(300);
  assert.equal(await js('document.querySelector("#captureToast").hidden'),true,'Escape closes the card');

  console.log('PASS capture UI: popover has 3 «after capture» choices and 5 save formats (PNG, JPG, WebP, page PDF, image PDF) light/dark, the card shows the copy result outside page focus, sits inside the window and closes on 5 s and on Escape. Shots: '+(shots?outDir:'none'));
  app.exit(0);
}catch(error){console.error(error&&error.stack||error);app.exit(1)}})();
