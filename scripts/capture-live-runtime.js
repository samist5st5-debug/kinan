'use strict';
// Screenshots as a person uses them: the whole app over a local web page, with mouse and keys sent to whichever view is
// on top at that point (no events made inside a page). Every section runs and reports, so one failure hides no other.
// Run with: npx electron scripts/capture-live-runtime.js [--shots=<dir>]
// KINAN_DSF=1.5 repeats it at another Windows scaling; KINAN_ROOT points it at another checkout of the app.
// The clipboard is an in-memory stand-in and the window stays off screen (capture-quiet-env.js).
const {app,BrowserWindow,clipboard,desktopCapturer,nativeImage}=require('electron');
// Never the person's clipboard, and test windows stay off screen.
require('./capture-quiet-env.js');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const ROOT=process.env.KINAN_ROOT||path.join(__dirname,'..');
const shots=(process.argv.find(a=>a.startsWith('--shots='))||'').slice(8);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-capture-live-'));
app.setPath('userData',path.join(temp,'profile'));
app.setPath('downloads',path.join(temp,'downloads'));
if(process.env.KINAN_DSF)app.commandLine.appendSwitch('force-device-scale-factor',process.env.KINAN_DSF);
require(path.join(ROOT,'electron','main.js'));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const PAGE='<!doctype html><meta charset="utf-8"><title>capture page</title><body style="margin:0;background:#fff;color:#111;font:22px Segoe UI"><h1 dir="rtl" style="margin:20px">صفحة اختبار اللقطة في كنان</h1><p style="margin:20px">The quick brown fox jumps over the lazy dog 0123456789</p><div id="red" style="margin:20px;width:300px;height:160px;background:#e11010"></div><div style="height:2000px;background:linear-gradient(#cde,#fed)"></div>';
const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/html; charset=utf-8'});r.end(PAGE)});
let w,url;
const js=code=>w.webContents.executeJavaScript(code,true);
const within=(promise,ms,label)=>Promise.race([promise,pause(ms).then(()=>{throw Error('stuck: '+label)})]);
async function wait(test,label,n=160){for(let i=0;i<n;i++){try{if(await test())return}catch{}await pause(50)}throw Error('timeout: '+label)}
const page=()=>w.contentView.children.find(v=>v.webContents!==w.webContents&&v.webContents.getURL().startsWith('http'));
const inPage=code=>page().webContents.executeJavaScript(code,true);
// The view a real pointer would reach: the last child that is visible and contains the point.
const viewAt=(x,y)=>[...w.contentView.children].reverse().find(v=>{const b=v.getBounds();return v.getVisible?.()!==false&&x>=b.x&&y>=b.y&&x<b.x+b.width&&y<b.y+b.height});
let held=null;
function mouse(type,x,y,button='left'){
 const view=held||viewAt(x,y),b=view.getBounds();if(type==='mouseDown')held=view;
 view.webContents.sendInputEvent({type,x:Math.round(x-b.x),y:Math.round(y-b.y),button,clickCount:1,modifiers:held&&type==='mouseMove'?['leftButtonDown']:[]});
 if(type==='mouseUp')held=null;
}
async function click(x,y,button){mouse('mouseMove',x,y);await pause(30);mouse('mouseDown',x,y,button);await pause(40);mouse('mouseUp',x,y,button);await pause(120)}
async function drag(x1,y1,x2,y2,during){mouse('mouseMove',x1,y1);await pause(40);mouse('mouseDown',x1,y1);await pause(60);
 for(let i=1;i<=6;i++){mouse('mouseMove',x1+(x2-x1)*i/6,y1+(y2-y1)*i/6);await pause(30)}
 // A window nobody sees gets few animation frames, and Chromium holds mouse moves until one: a key press delivers them.
 if(during){held.webContents.sendInputEvent({type:'keyDown',keyCode:'Shift'});held.webContents.sendInputEvent({type:'keyUp',keyCode:'Shift'});await pause(120);await during()}mouse('mouseUp',x2,y2);await pause(200)}
async function key(keyCode,wc=w.webContents){wc.sendInputEvent({type:'keyDown',keyCode});if(keyCode==='Enter')wc.sendInputEvent({type:'char',keyCode:'\r'});wc.sendInputEvent({type:'keyUp',keyCode});await pause(250)}
async function type(text){for(const ch of text){w.webContents.sendInputEvent({type:'char',keyCode:ch});await pause(15)}await pause(150)}
async function frame(name){
 if(!shots)return;await pause(350);const b=w.getBounds();
 const all=await desktopCapturer.getSources({types:['window'],thumbnailSize:{width:b.width,height:b.height}});
 const source=all.find(s=>s.id===w.getMediaSourceId());if(source){fs.mkdirSync(shots,{recursive:true});fs.writeFileSync(path.join(shots,name+'.png'),source.thumbnail.toPNG())}
}
async function clipboardPng(){const items=await clipboard.read();const item=(Array.isArray(items)?items:[items])[0];return Buffer.from(await(await item.getType('image/png')).arrayBuffer())}
// Share of pixels that are the page's red block (BGRA bitmap).
function redness(image){const data=image.toBitmap();let n=0;for(let i=0;i<data.length;i+=4)if(data[i+2]>180&&data[i+1]<70&&data[i]<70)n++;return n/(data.length/4)}
const rectOf=selector=>js('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()');
const clickOn=async selector=>{const r=await rectOf(selector);await click(r.x+r.w/2,r.y+r.h/2)};
const picker=()=>inPage('!!document.getElementById("__kinanCaptureOverlay")');
const screenshots=()=>path.join(temp,'downloads','KINAN Screenshots');
async function openRegion(){
 await js('window.__run="pending";void runScreenshot("region",0).then(()=>{window.__run="done"})');
 await wait(picker,'the region picker opens');await pause(300);
}
async function redBox(){const r=await inPage('(()=>{const r=document.getElementById("red").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()');
 const zoom=page().webContents.getZoomFactor(),b=page().getBounds();return{x:b.x+r.x*zoom,y:b.y+r.y*zoom,w:r.w*zoom,h:r.h*zoom}}
async function laidOut(){await wait(async()=>{const wc=page().webContents,b=page().getBounds(),zoom=wc.getZoomFactor();
 const inner=await wc.executeJavaScript('innerWidth');return Math.abs(inner*zoom-b.width)<3&&Math.abs((await wc.capturePage()).getSize().width-b.width*Number(process.env.KINAN_DSF||(await js('devicePixelRatio/'+w.webContents.getZoomFactor()))))<6},'the page is laid out at its size',200)}
async function reset(){
 try{await js('KinanEditor.close();closeScreenshotPopover();KinanCaptureToast.hide();closeDownloadsPopover()')}catch{}
 try{await page()?.webContents.executeJavaScriptInIsolatedWorld(1998,[{code:'window.__kinanCaptureCancel&&window.__kinanCaptureCancel();var o=document.getElementById("__kinanCaptureOverlay");o&&o.remove()'}])}catch{}
 const tabs=await js('browser.tabs.map(t=>({id:t.id,url:t.url}))');
 const site=tabs.find(t=>t.url.startsWith('http'));
 if(site){await js('api.activate('+site.id+')');for(const t of tabs)if(t.id!==site.id)await js('api.closeTab('+t.id+')')}
 if((await js('browser.tabs.find(t=>t.id===browser.activeId)?.url'))!==url)await js('api.navigate(browser.activeId,'+JSON.stringify(url)+')');
 await wait(async()=>!!page()&&!page().webContents.isLoading(),'the page is back');
 page().webContents.setZoomFactor(1);await pause(700);await laidOut();
 mouse('mouseMove',600,300);
}
const results=[];
async function section(name,body){
 try{await reset();await within(body(),45000,name);results.push([name,'ok']);console.log('PASS',name)}
 catch(error){held=null;results.push([name,'FAIL']);console.log('FAIL',name,'->',String(error?.message||error).split('\n').slice(0,6).join(' | '))}
}
(async()=>{try{
 await app.whenReady();await new Promise(r=>server.listen(0,'127.0.0.1',r));url='http://127.0.0.1:'+server.address().port+'/';
 await wait(async()=>(w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'))),'the window',400);
 await wait(()=>js('typeof openScreenshotPopover==="function"&&typeof api==="object"'),'the shell');
 await js('document.getElementById("kinanSetup")?.remove();api.navigate(browser.activeId,'+JSON.stringify(url)+')');
 await wait(async()=>!!page()&&!page().webContents.isLoading(),'the page');
 w.unmaximize();w.setBounds({x:-4200,y:60,width:1200,height:800});w.show();w.focus();await pause(2000);

 await section('popover: options side by side in aligned rows, and its size and place never change',async()=>{
  const rows=()=>js('[...document.querySelectorAll("#screenshotPopover .capture-row .kx-seg")].map(n=>{const r=n.getBoundingClientRect(),parts=[...n.children].map(b=>b.getBoundingClientRect().width);return {x:r.x,w:r.width,parts,clipped:[...n.querySelectorAll(".capture-face")].some(f=>f.scrollWidth>f.parentElement.clientWidth+0.5)}})');
  for(const [lang,theme] of [['ar','soft'],['en','midnight']]){
   await js('closeScreenshotPopover();setTheme("'+theme+'");setLanguage("'+lang+'")');await pause(700);
   await js('document.getElementById("notice").hidden=true;openScreenshotPopover()');await pause(700);
   assert.equal(await js('document.querySelectorAll("#screenshotPopover select,#screenshotPopover .capture-folder-row").length'),0,'no drop-down lists and no folder line');
   const found=await rows();assert.equal(found.length,3,'three option rows');
   for(const row of found){
    assert.ok(Math.abs(row.x-found[0].x)<1&&Math.abs(row.w-found[0].w)<1,'the rows are not aligned: '+JSON.stringify(found));
    assert.ok(Math.max(...row.parts)-Math.min(...row.parts)<1,'unequal segments: '+row.parts);
    assert.equal(row.clipped,false,'a label does not fit its segment');
   }
   assert.deepEqual(await js('[...document.querySelectorAll("[data-capture-choice=format]")].map(b=>b.textContent.trim())'),['PNG','JPG','WebP','PDF','PDF'],'format names are Latin in both languages');
   const go=await rectOf('#screenshotPopover [data-capture-go]'),side=await rectOf('#screenshotPopover [data-capture-folder]');
   assert.ok(go.w>=88&&go.w<=110&&go.h>=side.h&&go.h-side.h<=4,'the capture button: '+JSON.stringify({go,side}));
   assert.ok((await js('document.querySelector("[data-capture-folder]").dataset.kTip')).includes('KINAN Screenshots'),'the folder path is the folder button tip');
   const first=await rectOf('#screenshotPopover');
   console.log('popover',lang,JSON.stringify({popover:first,rows:found.map(r=>({x:r.x,w:r.w})),go}));
   await js('window.__row=document.querySelector("#screenshotPopover .capture-mode-row")');
   for(const mode of ['full','region','video','visible']){
    const label=await js('(()=>{const r=document.querySelector(\'#screenshotPopover input[value="'+mode+'"]\').parentElement.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    await click(label.x,label.y);await pause(150);
    assert.deepEqual(await rectOf('#screenshotPopover'),first,'the popover moved or resized on «'+mode+'»');
    assert.equal(await js('window.__row.isConnected'),true,'the popover was rebuilt on «'+mode+'»');
    assert.equal(await js('[...document.querySelectorAll("[data-capture-choice=format]")].every(b=>b.disabled)'),mode==='video','the format row is disabled for a video only');
    if(mode==='video')await frame('popover-video-'+lang);
    if(mode==='visible')await frame('popover-'+lang);
   }
   await clickOn('[data-capture-choice=delay][data-value="5"]');
   assert.equal(await js('document.querySelector("[data-capture-choice=delay][aria-checked=true]").dataset.value'),'5','a segment is chosen by a click');
   await js('document.querySelector("[data-capture-choice=delay][aria-checked=true]").focus()');
   await key(lang==='ar'?'Left':'Right');
   assert.equal(await js('document.activeElement.dataset.value+document.activeElement.getAttribute("aria-checked")'),'10true','the arrow keys move through the radios');
   await clickOn('[data-capture-choice=delay][data-value="0"]');
  }
  await js('closeScreenshotPopover();setTheme("soft");setLanguage("ar")');await pause(600);await js('document.getElementById("notice").hidden=true');
 });
 for(const zoom of [1,1.25]){
  await section('region at page zoom '+zoom+': releasing the drag takes exactly the selection, with nothing of the picker in it',async()=>{
   page().webContents.setZoomFactor(zoom);await pause(900);await laidOut();
   clipboard.clear();await openRegion();await frame('picker-idle-z'+zoom);
   const red=await redBox();
   // Screen pixels per window unit (Windows scaling), whatever the shell's own zoom is.
   const scale=(await page().webContents.capturePage()).getSize().width/page().getBounds().width;
   await click(red.x+40,red.y+40);
   assert.equal(await picker(),true,'a click without a drag takes nothing and keeps waiting');
   // 4 px inside the red block: any frame line or size tag in the picture is a pixel that is not red.
   await drag(red.x+4,red.y+4,red.x+red.w-4,red.y+red.h-4,()=>frame('picker-dragging-z'+zoom));
   await wait(()=>js('window.__run==="done"'),'releasing the button takes the picture',80);
   assert.equal(await picker(),false,'the picker is gone');
   const image=nativeImage.createFromBuffer(await clipboardPng()),size=image.getSize();
   if(shots)fs.writeFileSync(path.join(shots,'clipboard-region-z'+zoom+'.png'),image.toPNG());
   assert.ok(Math.abs(size.width-(red.w-8)*scale)<=3&&Math.abs(size.height-(red.h-8)*scale)<=3,'wrong size '+JSON.stringify(size)+' for '+JSON.stringify(red)+' x'+scale);
   assert.ok(redness(image)>0.999,'pixels that are not the selected block: '+(1-redness(image)).toFixed(4));
  });
 }

 await section('vertical tabs and a delay: the countdown, then the freeze, then the exact area',async()=>{
  await js('pref.verticalTabs=true;save();kex.appearance();refresh()');await pause(1000);await laidOut();
  try{
   clipboard.clear();await js('window.__run="pending";void runScreenshot("region",3).then(()=>{window.__run="done"})');
   await pause(1200);assert.equal(await picker(),false,'the picker waits for the countdown');
   await wait(picker,'the picker opens after the countdown',100);await pause(300);
   const red=await redBox();await drag(red.x+4,red.y+4,red.x+red.w-4,red.y+red.h-4);
   await wait(()=>js('window.__run==="done"'),'releasing takes the picture',80);
   assert.ok(redness(nativeImage.createFromBuffer(await clipboardPng()))>0.999,'the picture is exactly the selection');
  }finally{await js('pref.verticalTabs=false;save();kex.appearance();refresh()');await pause(800)}
 });
 // Exactly one thing appears after a capture, in every «after capture» mode.
 const surfaces=()=>js(`['downloadsPopover','screenshotPopover','captureToast','captureEditor','notice','updateBubble'].filter(id=>{const n=document.getElementById(id);return n&&!n.hidden&&n.getClientRects().length})`);
 for(const after of ['copy','save','both']){
  await section('after a capture one surface only: '+after,async()=>{
   await js('api.capturePrefsSet({after:"'+after+'"})');await pause(300);await js('document.getElementById("notice").hidden=true');
   mouse('mouseMove',600,300);await js('runScreenshot("visible",0)');
   for(const at of [500,900]){
    await pause(at);
    assert.deepEqual(await surfaces(),['captureToast'],'visible surfaces');
    assert.equal(await js('document.getElementById("downloadsToolbar").textContent.trim()'),'','the downloads button counts the screenshot');
   }
   const shape=await js('(()=>{const n=document.getElementById("captureToast"),r=n.getBoundingClientRect();return {w:r.width,h:r.height,buttons:n.querySelectorAll("button").length,thumb:!!n.querySelector("button.capture-toast-thumb"),focus:n.contains(document.activeElement),text:n.textContent.trim()}})()');
   assert.ok(shape.h<=52&&shape.w<=420,'the message is small: '+JSON.stringify(shape));assert.equal(shape.focus,false,'it never takes the focus');
   const where=await js('(()=>{const r=document.getElementById("captureToast").getBoundingClientRect();return {off:Math.abs(r.x+r.width/2-innerWidth/2),bottom:innerHeight-r.bottom}})()');
   assert.ok(where.off<=1&&where.bottom>=0&&where.bottom<=30,'bottom centre of the window: '+JSON.stringify(where));
   assert.equal(shape.text,{copy:'نُسخت اللقطة',save:'حُفظت اللقطة',both:'نُسخت وحُفظت'}[after]);
   await frame('toast-'+after+'-ar-light');
   if(after==='copy'){assert.equal(shape.buttons,0,'copy only: nothing to press');await pause(1200);assert.deepEqual(await surfaces(),[],'it leaves after about two seconds')}
   else{
    assert.ok(shape.thumb&&shape.buttons===3,'saved: the thumbnail and two icons: '+JSON.stringify(shape));
    await js('setTheme("midnight");setLanguage("en")');await pause(500);await js('KinanCaptureToast.hide();document.getElementById("notice").hidden=true');await pause(300);
    await js('runScreenshot("visible",0)');await pause(700);await frame('toast-'+after+'-en-dark');
    await js('setTheme("soft");setLanguage("ar")');await pause(500);await js('KinanCaptureToast.hide();document.getElementById("notice").hidden=true');await pause(300);
    await js('runScreenshot("visible",0)');await pause(700);
    // It leaves after three seconds, and stays while the pointer is on it.
    const card=await rectOf('#captureToast .capture-toast-status');mouse('mouseMove',card.x+card.w/2,card.y+card.h/2);await pause(3600);
    assert.deepEqual(await surfaces(),['captureToast'],'it stays under the pointer');
    mouse('mouseMove',600,300);await pause(3500);
    assert.deepEqual(await surfaces(),[],'it leaves three seconds after the pointer');
    await js('runScreenshot("visible",0)');await pause(700);
    await clickOn('#captureToast button.capture-toast-thumb');
    await wait(()=>js('KinanEditor.state().open'),'pressing the thumbnail opens the editor',60);await pause(500);
    assert.deepEqual(await surfaces(),['captureEditor'],'the message makes way for the editor');
   }
   await pause(300);
  });
 }
 try{await js('api.capturePrefsSet({after:"both"})')}catch{}
 await section('full page: as tall as the page, nothing repeated or skipped',async()=>{
  const m=await inPage('({h:document.scrollingElement.scrollHeight,w:innerWidth,vh:innerHeight})');
  const result=await js('api.captureScreenshot({mode:"full"})');assert.equal(result.ok,true,JSON.stringify(result.error));
  const image=nativeImage.createFromPath(path.join(screenshots(),result.files[0])),size=image.getSize(),ratio=size.width/m.w;
  if(shots)fs.copyFileSync(path.join(screenshots(),result.files[0]),path.join(shots,'full.png'));
  assert.ok(Math.abs(size.height-m.h*ratio)<=4,'height '+size.height+' instead of '+Math.round(m.h*ratio));
  const reds=redness(image)*size.width*size.height,expected=300*160*ratio*ratio;
  assert.ok(Math.abs(reds-expected)/expected<0.03,'the red block appears '+(reds/expected).toFixed(2)+' times');
 });

 const exits={
  'Escape in the page':()=>key('Escape',page().webContents),
  'Escape in the toolbar':()=>key('Escape',w.webContents),
  'the screenshot button again':()=>js('openScreenshotPopover()'),
  'a new tab':()=>js('api.newTab("kinan://home")'),
  'a navigation':()=>inPage('location.href="/again"'),
  'the right button':async()=>{const b=page().getBounds();await click(b.x+200,b.y+200,'right')},
 };
 for(const [name,leave] of Object.entries(exits)){
  await section('the picker always has a way out: '+name,async()=>{
   await openRegion();await leave();
   await wait(()=>js('window.__run==="done"'),'the capture is still waiting after '+name,60);
   if(page())assert.equal(await picker(),false,'the picker is still covering the page after '+name);
  });
 }

 await section('Escape cancels the countdown',async()=>{
  const before=fs.existsSync(screenshots())?fs.readdirSync(screenshots()).length:0;
  await js('window.__run="pending";void runScreenshot("visible",5).then(()=>{window.__run="done"})');await pause(900);
  await key('Escape',page().webContents);
  await wait(()=>js('window.__run==="done"'),'the countdown ignores Escape',30);
  assert.equal(fs.existsSync(screenshots())?fs.readdirSync(screenshots()).length:0,before,'a cancelled capture saved a file');
 });

 await section('the countdown number is not in the picture',async()=>{
  clipboard.clear();await js('runScreenshot("visible",1)');
  const live=await page().webContents.capturePage(),taken=nativeImage.createFromBuffer(await clipboardPng());
  const a=live.toBitmap(),b=taken.toBitmap();assert.equal(a.length,b.length,'same size');
  let different=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>60)different++;
  assert.ok(different/(a.length/4)<0.001,'the picture differs from the page in '+different+' pixels');
 });

 await section('editor: typing, pen, arrow, pixelate and crop happen on the picture, under the pointer',async()=>{
  const name='KINAN-live-edit.png';fs.mkdirSync(screenshots(),{recursive:true});
  // A white picture wider than the editor, so the canvas is shown scaled down (the case coordinates go wrong in).
  const W=2000,H=1000;fs.writeFileSync(path.join(screenshots(),name),nativeImage.createFromBitmap(Buffer.alloc(W*H*4,255),{width:W,height:H}).toPNG());
  await js('api.captureEditLoad('+JSON.stringify(name)+').then(r=>KinanEditor.open(r))');
  await wait(()=>js('KinanEditor.state().open&&document.querySelector("#captureEditorCanvas").width==='+W),'the editor opens');await pause(500);
  const canvas=()=>rectOf('#captureEditorCanvas');
  let c=await canvas();assert.ok(c.w<W*0.8,'the canvas is scaled: '+c.w);
  const at=(fx,fy)=>[c.x+c.w*fx,c.y+c.h*fy];
  // The colour of the shown canvas at a screen point.
  const pixel=(x,y)=>js('(()=>{const v=document.querySelector("#captureEditorCanvas"),r=v.getBoundingClientRect();const d=v.getContext("2d").getImageData(Math.floor(('+x+'-r.left)*v.width/r.width),Math.floor(('+y+'-r.top)*v.height/r.height),1,1).data;return [d[0],d[1],d[2]]})()');
  const isRed=p=>p[0]>180&&p[1]<110&&p[2]<110;

  await clickOn('#captureEditorPen');
  let live=null;
  await drag(...at(0.1,0.2),...at(0.4,0.2),async()=>{await pause(120);live=await pixel(...at(0.25,0.2))});
  assert.ok(isRed(live),'the pen draws while dragging: '+live);
  assert.ok(isRed(await pixel(...at(0.25,0.2))),'the pen line is where the pointer went');

  await clickOn('#captureEditor [data-editor-color="#2563eb"]');
  await clickOn('#captureEditorArrow');await drag(...at(0.1,0.4),...at(0.4,0.4));
  const blue=await pixel(...at(0.2,0.4));assert.ok(blue[2]>180&&blue[0]<110,'the arrow is under the pointer, in the chosen colour: '+blue);

  await clickOn('#captureEditorTextTool');await clickOn('#captureEditor [data-editor-color="#e5484d"]');
  const [tx,ty]=at(0.7,0.55);await click(tx,ty);
  assert.equal(await js('document.activeElement?.id'),'captureEditorType','a caret appears where the picture was clicked');
  await type('مرحبا kinan');
  const field=await rectOf('#captureEditorType');
  assert.ok(Math.abs(field.x+field.w-tx)<=4&&Math.abs(field.y+field.h/2-ty)<=4,'Arabic starts at the click and runs to the left: '+JSON.stringify({field,tx,ty}));
  assert.equal(await js('document.activeElement.value'),'مرحبا kinan');
  assert.equal(await js('document.activeElement.dir'),'rtl');
  await frame('editor-typing');
  const inked=()=>js('(()=>{const v=document.querySelector("#captureEditorCanvas"),r=v.getBoundingClientRect(),k=v.width/r.width;const d=v.getContext("2d").getImageData(Math.floor(('+(field.x)+'-r.left)*k),Math.floor(('+(field.y)+'-r.top)*k),Math.floor('+field.w+'*k),Math.floor('+field.h+'*k)).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]>180&&d[i+1]<140&&d[i+2]<140)n++;return n})()');
  const before=await js('KinanEditor.state().ops');
  await key('Enter');
  assert.equal(await js('KinanEditor.state().ops'),before+1,'Enter puts the words on the picture');
  assert.ok(await inked()>100,'the words are drawn exactly where they were typed');
  await frame('editor-committed');

  await click(...at(0.5,0.8));await type('drop');await key('Escape');
  assert.deepEqual(await js('[KinanEditor.state().open,KinanEditor.state().typing,KinanEditor.state().ops]'),[true,false,before+1],'Escape drops only the words');
  await click(...at(0.2,0.8));await type('Hello');await click(...at(0.6,0.9));
  assert.equal(await js('KinanEditor.state().ops'),before+2,'a click elsewhere keeps the words');

  await clickOn('#captureEditorPixelate');await drag(...at(0.1,0.15),...at(0.4,0.25));
  const mixed=await pixel(...at(0.25,0.2));assert.ok(!isRed(mixed)&&mixed[1]<250,'the dragged area is blurred: '+mixed);
  await clickOn('#captureEditorCrop');await drag(...at(0.25,0.25),...at(0.75,0.75),()=>frame('editor-crop-preview'));
  const cut=await js('({w:document.querySelector("#captureEditorCanvas").width,h:document.querySelector("#captureEditorCanvas").height})');
  assert.ok(Math.abs(cut.w-W/2)<=6&&Math.abs(cut.h-H/2)<=6,'the crop is the dragged box: '+JSON.stringify(cut));
  // Leaving with unsaved work asks, and the question is reachable (above the editor).
  await key('Escape');await pause(300);await frame('editor-discard-question');
  const ok=await js('(()=>{const b=document.querySelector("#confirmRoot button");if(!b)return false;const r=b.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!hit&&hit.closest("button")===b})()');
  assert.equal(ok,true,'the discard question is on top and clickable');
  await key('Escape');await pause(300);
  assert.equal(await js('KinanEditor.state().open'),true,'refusing the question keeps the editor');
  await js('KinanEditor.close()');await pause(500);
  assert.equal(await js('!!document.getElementById("browserChrome").inert'),false,'the bars work again');
  assert.equal(await js('hasOpenOverlay()&&!passiveOverlayOnly()'),false,'nothing is left covering the page');
 });

 const failed=results.filter(r=>r[1]!=='ok').length;
 console.log(failed?'FAIL capture live: '+failed+' of '+results.length+' sections':'PASS capture live: '+results.length+' sections');
 server.close();app.exit(failed?1:0);
}catch(error){console.error('FAIL capture live:',error?.stack||error);app.exit(1)}})();
