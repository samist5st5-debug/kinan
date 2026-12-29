'use strict';
// Calls in the real app, the way Meet/Teams/Zoom use them: a local page asks for the camera and microphone (fake
// devices), then for screen sharing. The permission box is answered by a stub; the screen picker is driven for real.
// Run with: npx electron scripts/calls-runtime.js
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-calls-')));
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('disable-gpu');
// KINAN draws its questions inside its own window; the test routes them to the stub below.
process.env.KINAN_NATIVE_MESSAGE_BOXES='1';
const asked=[];let screenAnswer=1;
dialog.showMessageBox=async(_w,options)=>{asked.push(options?.message||_w?.message||'');return{response:asked.length>1?screenAnswer:1,checkboxChecked:false}};
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(read,label,tries=200)=>{for(let n=0;n<tries;n++){const v=await read();if(v)return v;await pause(50)}throw Error(label)};
let finished=false;
setTimeout(()=>{if(!finished){console.log('FAIL calls: timed out');app.exit(1)}},118000);
(async()=>{try{
  await app.whenReady();
  const server=http.createServer((q,s)=>{s.writeHead(200,{'content-type':'text/html'});s.end('<!doctype html><title>call</title><body>call')});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port+'/';
  const shell=await until(()=>BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html')),'the shell window');
  await until(()=>shell.webContents.executeJavaScript('typeof api==="object"&&typeof browser==="object"&&!!browser').catch(()=>false),'the bridge');
  await shell.webContents.executeJavaScript('window.kinan.navigate(browser.activeId,'+JSON.stringify(base)+')',true);
  const page=await until(()=>webContents.getAllWebContents().find(c=>c.getURL()===base&&!c.isLoading()),'the call page').catch(async e=>{throw Error(e.message+' '+JSON.stringify(webContents.getAllWebContents().map(c=>c.getURL().slice(0,80)))+' '+await shell.webContents.executeJavaScript('JSON.stringify({a:browser.activeId,t:browser.tabs.map(x=>x.url)})'))});
  const run=code=>page.executeJavaScript(code,true);

  const av=await run("navigator.mediaDevices.getUserMedia({video:true,audio:true}).then(s=>{const k=s.getTracks().map(t=>t.kind).sort().join();s.getTracks().forEach(t=>t.stop());return k},e=>'error:'+e.name)");
  console.log('camera+mic ->',av,'asked',asked.length);
  assert.equal(av,'audio,video','camera and microphone work after one question');
  assert.equal(asked.length,1,'asked once');
  assert.equal(await run("navigator.permissions.query({name:'camera'}).then(s=>s.state)"),'granted','the site sees the permission as granted');

  // The old desktop constraint and getDisplayMedia are both refused on Block, and neither is ever silent.
  screenAnswer=0;
  for(const [label,code] of [['old desktop constraint',"navigator.mediaDevices.getUserMedia({video:{mandatory:{chromeMediaSource:'desktop'}}})"],['getDisplayMedia','navigator.mediaDevices.getDisplayMedia({video:true})']]){
    const before=asked.length;
    assert.equal(await run(code+".then(s=>{s.getTracks().forEach(t=>t.stop());return 'captured'},()=>'refused')"),'refused',label+' is refused on Block');
    assert.equal(asked.length,before+1,label+' asked the person first');
  }
  assert.equal(BrowserWindow.getAllWindows().length,1,'no picker after Block');
  screenAnswer=1;

  // Screen sharing: Chrome's picker. Cancel first, then share a screen.
  const share=()=>run("window.__share=navigator.mediaDevices.getDisplayMedia({video:true,audio:true}).then(s=>{const k=s.getVideoTracks().length;s.getTracks().forEach(t=>t.stop());return 'video:'+k},e=>'error:'+e.name);true");
  const picker=()=>until(()=>BrowserWindow.getAllWindows().find(x=>x!==shell&&x.getTitle()!=='kinan-sharing'&&x.webContents.getURL().startsWith('data:text/html')&&!x.webContents.isLoading()),'the screen picker opens');
  await share();
  let win=await picker();
  await win.webContents.executeJavaScript('document.querySelector("button.x").click();true',true);
  assert.match(await run('window.__share'),/^error:/,'closing the picker refuses the share');
  await pause(300);
  await share();
  win=await picker();
  const choices=await win.webContents.executeJavaScript("document.querySelectorAll('input[name=s]').length");
  assert.ok(choices>=1,'at least one thing to share');
  assert.equal(await win.webContents.executeJavaScript("!!document.querySelector('input[name=s]:checked')"),false,'nothing is chosen for the person');
  await win.webContents.executeJavaScript("document.querySelector('input[name=s]').click();document.querySelector('button[value=share]').click();true",true);
  assert.equal(await run('window.__share'),'video:1','the chosen screen reaches the page');

  // The «stop sharing» bar: shown while a page shares, and its button really ends the capture.
  const bar=()=>BrowserWindow.getAllWindows().find(x=>!x.isDestroyed()&&x.getTitle()==='kinan-sharing');
  const keep=async(target,code='navigator.mediaDevices.getDisplayMedia({video:true})')=>{
    await target.executeJavaScript("window.__ended=false;window.__alive=1;window.__got="+code+".then(s=>{window.__track=s.getVideoTracks()[0];window.__track.addEventListener('ended',()=>{window.__ended=true});return 'ok'},e=>e.name);true",true);
    const w=await picker();
    await w.webContents.executeJavaScript("document.querySelector('input[name=s]').click();document.querySelector('button[value=share]').click();true",true);
    assert.equal(await target.executeJavaScript('window.__got'),'ok');
    return until(()=>bar()&&!bar().webContents.isLoading()&&bar(),'the sharing bar appears');
  };
  let strip=await keep(page);
  assert.ok(strip.isAlwaysOnTop(),'the bar stays above other windows');
  await strip.webContents.executeJavaScript("document.querySelector('button.stop').click();true",true);
  await until(()=>!bar(),'the bar closes after Stop');
  assert.deepEqual(await run('[window.__track.readyState,window.__ended,window.__alive]'),['ended',true,1],'the capture ended, the page was told, and it was not reloaded');
  await pause(300);
  await keep(page);
  await run('window.__track.stop();true');
  await until(()=>!bar(),'the bar closes when the page stops sharing itself');
  // A page that gets around KINAN's wrapper cannot keep capturing after Stop: it is reloaded.
  await pause(300);
  strip=await keep(page,"(()=>{const f=document.createElement('iframe');document.body.append(f);return f.contentWindow.MediaDevices.prototype.getDisplayMedia.call(navigator.mediaDevices,{video:true})})()");
  await strip.webContents.executeJavaScript("document.querySelector('button.stop').click();true",true);
  await until(()=>!bar(),'the bar closes');
  await until(async()=>await run('window.__alive||0').catch(()=>1)===0,'a capture KINAN cannot reach is ended by reloading the page');
  // A pop-up window the site opens can share too.
  await pause(500);
  // KINAN's pop-up blocker wants a real click: a button in the page, clicked with the mouse.
  await run("(()=>{const b=document.createElement('button');b.id='pop';b.textContent='call';b.style.cssText='position:fixed;left:0;top:0;width:200px;height:120px;z-index:9';b.onclick=()=>window.open('/popup','call','width=700,height=500');document.body.append(b);return true})()");
  await pause(300);
  for(const type of ['mouseMove','mouseDown','mouseUp']){page.sendInputEvent({type,x:60,y:60,button:'left',clickCount:1});await pause(80)}
  const popup=await until(()=>webContents.getAllWebContents().find(c=>c.getURL()===base+'popup'&&!c.isLoading()),'the pop-up opens');
  await pause(600);
  strip=await keep(popup);
  await strip.webContents.executeJavaScript("document.querySelector('button.stop').click();true",true);
  await until(()=>!bar(),'the pop-up share stops');
  // The floating browser is a window of its own: the same question, picker and bar.
  await pause(500);
  await shell.webContents.executeJavaScript('window.kinan.floatingToggle(true).then(()=>window.kinan.floatingOpen())',true);
  // Its page is created when an address is typed in its bar, as the person does.
  const barWin=await until(()=>BrowserWindow.getAllWindows().find(x=>!x.isDestroyed()&&x.webContents.getURL().endsWith('/floating-bar.html')&&!x.webContents.isLoading()),'the floating bar');
  await pause(500);barWin.focus();barWin.webContents.focus();
  await barWin.webContents.executeJavaScript('(()=>{const q=document.querySelector("#q");q.focus();q.value='+JSON.stringify(base+'float')+';q.dispatchEvent(new Event("input",{bubbles:true}));return true})()',true);
  for(const type of ['keyDown','char','keyUp'])barWin.webContents.sendInputEvent({type,keyCode:type==='char'?'\r':'Enter'});
  const floating=await until(()=>webContents.getAllWebContents().find(c=>c.getURL()===base+'float'&&!c.isLoading()),'the floating browser shows the page').catch(e=>{throw Error(e.message+' '+JSON.stringify(webContents.getAllWebContents().map(c=>c.getURL().slice(-40))))});
  await pause(900);
  strip=await keep(floating);
  await strip.webContents.executeJavaScript("document.querySelector('button.stop').click();true",true);
  await until(()=>!bar(),'the floating share stops');
  finished=true;
  console.log('PASS calls: camera and microphone after one question; the picker refuses on close and shares the choice; the sharing bar stops the capture (reloading a page that avoids it), closes when the page stops, and a pop-up and the floating browser can share ('+choices+' choices).');
  app.exit(0);
}catch(error){console.log('FAIL calls:',error&&error.message||error);app.exit(1)}})();
