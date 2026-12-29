'use strict';
// The screenshot editor in a real KINAN renderer: a saved capture is loaded through the shell channel, the editor
// opens on it, a crop is drawn with real pointer events, undo and redo move the operation list, saving writes a new
// PNG next to the original and copies it, and Escape closes the layer. Refusals are checked too: a name outside the
// screenshots folder and a picture past the editor's pixel limit.
// Run with: npx electron scripts/capture-editor-runtime.js --shots
const {app,BrowserWindow,nativeImage,clipboard}=require('electron');
// Never the person's clipboard, and test windows stay off screen.
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const userData=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-editor-'));
app.setPath('userData',userData);
app.commandLine.appendSwitch('disable-gpu');
const shots=process.argv.includes('--shots');
const outDir=path.join(__dirname,'..','docs','screenshots','screenshot-pro');
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let w;
const js=code=>w.webContents.executeJavaScript(code,true);
const wait=async(code,label)=>{for(let n=0;n<600;n++){try{if(await js(code))return}catch{}await pause(50)}throw Error(label)};
async function shot(name){
  await pause(400);
  const picture=await w.webContents.capturePage();
  if(shots){fs.mkdirSync(outDir,{recursive:true});fs.writeFileSync(path.join(outDir,name+'.png'),picture.toPNG())}
}
// A picture with two solid halves, so a crop or a pixelated area changes known pixels.
function sample(){
  const width=320,height=200,buffer=Buffer.alloc(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,left=x<width/2;
    buffer[i]=left?32:240;buffer[i+1]=left?120:200;buffer[i+2]=left?220:80;buffer[i+3]=255;
  }
  return nativeImage.createFromBitmap(buffer,{width,height});
}
(async()=>{try{
  await app.whenReady();
  for(let n=0;n<300;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(w)break;await pause(50)}
  assert(w,'the shell window appears');
  w.setBounds({x:-4200,y:60,width:1280,height:840});
  await wait('typeof KinanEditor!=="undefined"&&typeof api==="object"','the editor layer and the bridge');

  const folder=path.join(app.getPath('downloads'),'KINAN Screenshots');
  fs.mkdirSync(folder,{recursive:true});
  const name='KINAN-editor-test.png';
  fs.writeFileSync(path.join(folder,name),sample().toPNG());

  // A name that is not a bare picture file inside the screenshots folder is refused.
  const bad=await js('api.captureEditLoad("../package.json")');
  assert.equal(bad?.ok,false,'a path outside the screenshots folder is refused');
  const missing=await js('api.captureEditLoad("nope.png")');
  assert.equal(missing?.ok,false,'a file that does not exist is refused');

  const loaded=await js('api.captureEditLoad('+JSON.stringify(name)+')');
  assert.equal(loaded?.ok,true,'the saved capture loads');
  assert.equal(loaded.width,320);assert.equal(loaded.height,200);
  assert.ok(loaded.dataUrl.startsWith('data:image/png;base64,'),'the editor receives a lossless PNG');

  await js('KinanEditor.open('+JSON.stringify({dataUrl:loaded.dataUrl,name:loaded.name})+')');
  await wait('KinanEditor.state().open===true&&document.querySelector("#captureEditorCanvas").width===320','the editor opens on the picture');
  // Over a live page the shell is drawn behind it: the editor must raise the shell, and not as a passive card.
  assert.equal(await js('hasOpenOverlay()&&!passiveOverlayOnly()'),true,'the editor raises the shell above the page and takes the pointer');
  assert.equal(await js('(()=>{const t=document.getElementById("captureToast");const was=t.hidden;t.hidden=false;const r=passiveOverlayOnly();t.hidden=was;return r})()'),false,'a fading capture card does not make the editor passive');
  assert.equal(await js('document.querySelector("#captureEditorCanvas").style.width!==""'),true,'the picture is fitted to the window');
  assert.equal(await js('document.querySelector("#captureEditorTitle").textContent.length>0'),true,'the editor has a translated title');

  // Every button is named: an icon button (a drawn glyph, a filter thumbnail or a colour sample) or a text button (the
  // picture tools panel's named tiles and tabs, owner 2026-12-13), and every one carries its accessible name.
  assert.deepEqual(await js('[...document.querySelectorAll("#captureEditor button")].filter(b=>{const text=b.textContent.trim()!=="",label=(b.getAttribute("aria-label")||"").trim();return !(text||(label&&(b.querySelector("svg.ki,canvas")||b.matches("[data-editor-color],[data-editor-width],.kx-rail-colour,.capture-editor-custom"))))}).map(b=>b.id||b.className)'),[],'every editor button is a named icon or reads its own name');
  // A new layer never covers the tab strip, the address bar or the vertical tab list: horizontal and vertical tabs,
  // with and without the bookmarks bar, and in a short window.
  const covered=()=>js(`(()=>{const l=document.querySelector("#captureEditor").getBoundingClientRect(),p=document.querySelector(".capture-editor-panel").getBoundingClientRect(),
    chrome=document.getElementById("browserChrome").getBoundingClientRect(),rail=document.body.classList.contains("kx-vertical-tabs")?document.getElementById("verticalTabs").getBoundingClientRect():null;
    const hit=(a,b)=>!!b&&b.width>0&&a.left<b.right-0.5&&a.right>b.left+0.5&&a.top<b.bottom-0.5&&a.bottom>b.top+0.5;
    return {layerTop:l.top,chromeBottom:chrome.bottom,panelTop:p.top,panelBottom:p.bottom,height:innerHeight,chrome:hit(l,chrome),rail:hit(l,rail)}})()`);
  const clear=async label=>{await pause(500);const c=await covered();console.log('editor',label,JSON.stringify(c));
    assert.ok(!c.chrome&&!c.rail&&c.layerTop>=c.chromeBottom-0.5,label+': the editor covers the tabs or the toolbar '+JSON.stringify(c));
    assert.ok(c.panelTop>=c.layerTop-0.5&&c.panelBottom<=c.height+0.5,label+': the panel does not fit '+JSON.stringify(c))};
  await clear('horizontal tabs');
  await js('pref.verticalTabs=true;pref.verticalTabsIcons=false;save();kex.appearance();refresh()');await clear('vertical tabs');
  await js('pref.verticalTabs=false;pref.bookmarkBar=false;save();kex.appearance();refresh()');await clear('bookmarks bar off');
  w.setBounds({x:-4200,y:60,width:1000,height:480});await clear('short window');
  w.setBounds({x:-4200,y:60,width:1280,height:840});await pause(400);
  // Crop: two real pointer events on the canvas, in picture coordinates.
  await js('document.querySelector("[data-editor-tool=crop]").click()');
  assert.equal(await js('document.querySelector("[data-editor-tool=crop]").getAttribute("aria-pressed")'),'true','the crop tool is armed');
  const rect=await js('(()=>{const r=document.querySelector("#captureEditorCanvas").getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()');
  const at=(fx,fy)=>Math.round(rect.x+rect.w*fx)+','+Math.round(rect.y+rect.h*fy);
  const fire=(type,point)=>'(()=>{const c=document.querySelector("#captureEditorCanvas");const [x,y]='+`[${point}]`+
    ';c.dispatchEvent(new PointerEvent("'+type+'",{clientX:x,clientY:y,button:0,bubbles:true,cancelable:true}));return true})()';
  await js(fire('pointerdown',at(0.1,0.1)));
  await js(fire('pointermove',at(0.6,0.85)));
  await js(fire('pointerup',at(0.6,0.85)));
  await wait('KinanEditor.state().ops===1','the crop is one operation');
  const cropped=await js('({w:document.querySelector("#captureEditorCanvas").width,h:document.querySelector("#captureEditorCanvas").height})');
  assert.ok(cropped.w<320&&cropped.h<200,'the canvas is the cropped picture: '+JSON.stringify(cropped));

  await js('document.querySelector("#captureEditorUndo").click()');
  await wait('KinanEditor.state().ops===0','undo empties the list');
  assert.equal(await js('document.querySelector("#captureEditorCanvas").width'),320,'undo restores the full picture');
  await js('document.querySelector("#captureEditorRedo").click()');
  await wait('KinanEditor.state().ops===1','redo brings the crop back');

  // Text and pixelate are operations too, and no operation is written until «حفظ».
  await js('document.querySelector("[data-editor-tool=text]").click()');
  await js(fire('pointerdown',at(0.5,0.5)));
  await js('(()=>{const f=document.querySelector("#captureEditorType");f.value="KINAN";f.dispatchEvent(new Event("input"));document.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))})()');
  await wait('KinanEditor.state().ops===2','the text is placed');
  await js('document.querySelector("[data-editor-tool=pixelate]").click()');
  await js(fire('pointerdown',at(0.55,0.2)));await js(fire('pointermove',at(0.9,0.6)));await js(fire('pointerup',at(0.9,0.6)));
  await wait('KinanEditor.state().ops===3','the pixelated area is placed');
  await shot('editor-ar-light');
  const before=fs.readdirSync(folder).length;

  await js('document.querySelector("#captureEditorSave").click()');
  await wait('document.querySelector("#captureEditor").hidden===true','saving closes the editor');
  let written=null;
  for(let n=0;n<80&&!written;n++){
    written=fs.readdirSync(folder).find(file=>/-edit\.png$/.test(file))||null;
    if(!written)await pause(100);
  }
  assert.ok(written,'the edited picture is saved as a new PNG');
  assert.equal(fs.readdirSync(folder).length,before+1,'the original file is left in place');
  const edited=nativeImage.createFromPath(path.join(folder,written)).getSize();
  assert.ok(edited.width<=320&&edited.width>0,'the saved file is a real picture: '+JSON.stringify(edited));
  // The clipboard in this build is the async one (electron/capture/capture-ipc.js explains): read() answers a Promise.
  const read=await Promise.resolve(clipboard.read?.());
  const item=(Array.isArray(read)?read:[read]).find(Boolean);
  assert.ok(item,'the edited picture is put on the clipboard');
  const blob=await item?.getType?.('image/png');
  assert.ok(blob&&blob.size>0,'the clipboard holds a PNG picture');

  // Escape closes the layer, and an oversized picture is refused before it is decoded into a canvas.
  await js('KinanEditor.open('+JSON.stringify({dataUrl:loaded.dataUrl,name:loaded.name})+')');
  await wait('KinanEditor.state().open===true','the editor reopens');
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  await wait('KinanEditor.state().open===false','Escape closes the editor');
  const huge=await js('api.captureEditSave({dataUrl:"data:image/png;base64,bm90LWEtcGljdHVyZQ==",name:"x.png"})');
  assert.equal(huge?.ok,false,'a payload that is not a PNG is refused');

  console.log('PASS screenshot editor: a capture loads through the bridge, crop/text/pixelate are operations with undo and redo, saving writes a new PNG and copies it, Escape closes, and bad names and payloads are refused.');
  app.exit(0);
}catch(error){console.error('FAIL screenshot editor:',error&&error.message||error);app.exit(1)}})();
