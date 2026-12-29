'use strict';
// Exercise the private address bar using real Chromium input events, including recovery from a failed navigation.
// A disposable profile and loopback-only origin; never open the user's browser profile.
const {app,BrowserWindow,webContents,dialog}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-private-navigation-'));
for(const key of ['userData','sessionData','downloads'])app.setPath(key,root);
fs.writeFileSync(path.join(root,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.on('browser-window-created',(_,win)=>{win.show=win.showInactive=win.maximize=()=>{}});
dialog.showErrorBox=(a,b)=>console.error(a,b);dialog.showMessageBox=async()=>({response:0});
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/legacy-reminder-cleanup.js').retire=async()=>{};
require('../electron/widevine.js').waitForWidevine=async()=>{};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=(w,expr)=>w.webContents.executeJavaScript(expr,true);
async function until(label,fn,timeout=12000){const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await pause(40)}throw Error(label)}
const server=http.createServer((req,res)=>{if(req.url==='/slow'){setTimeout(()=>{res.statusCode=302;res.setHeader('Location','/redirect');res.end()},900);return}res.setHeader('Content-Type','text/html');res.end('<title>Local '+req.url+'</title><input id="field">')});
server.listen(0,'127.0.0.1');require('../electron/main.js');
const key=(wc,k,mods=[])=>{wc.sendInputEvent({type:'keyDown',keyCode:k,modifiers:mods});if(k.length===1&&!mods.length||k==='Enter')wc.sendInputEvent({type:'char',keyCode:k==='Enter'?'\r':k});wc.sendInputEvent({type:'keyUp',keyCode:k,modifiers:mods})};
const state=w=>js(w,'({active:document.activeElement?.id,value:document.getElementById("address").value,tabs:browser.tabs.map(t=>[t.url,t.loading,t.loadFailed])})');
(async()=>{try{
 await app.whenReady();
 let normal;await until('normal shell ready',async()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&await js(normal,'typeof browser!=="undefined"&&!!browser.activeId')});
 await js(normal,'window.KINAN_SETUP?.isOpen()&&KINAN_SETUP.close(false)');
 await js(normal,'document.getElementById("privateToolbar").click()');
 let win;await until('private ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w!==normal&&w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js(win,'typeof browser!=="undefined"&&browser.private&&!!browser.activeId')});
 const wc=win.webContents,url='http://127.0.0.1:'+server.address().port;
 await js(win,'document.getElementById("address").focus()');
 const navigate=async(target,failed=false)=>{
  const r=await js(win,'(()=>{const r=document.getElementById("address").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  wc.focus();for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,x:Math.round(r.x),y:Math.round(r.y),button:'left',clickCount:1});await pause(200);
  key(wc,'A',['control']);for(const c of target){key(wc,c);await pause(25)}
  assert.equal((await state(win)).value,target,'typed address');key(wc,'Enter');
  await until('navigation '+target,async()=>{const s=await state(win);return s.tabs.some(t=>t[0]===target&&!t[1]&&t[2]===failed)});
  if(!failed){const page=webContents.getAllWebContents().find(w=>w.getURL()===target);assert(page);assert((await page.executeJavaScript('document.title')).startsWith('Local '))}
 };
 await navigate(url+'/first');
 await navigate('https://not-real.invalid/',true);
 await navigate(url+'/recovery');
  // A slow redirect must never erase a new address that the user is already entering.
 await js(win,'kinan.navigate(browser.activeId,'+JSON.stringify(url+'/slow')+')');
 await pause(200);
 const r=await js(win,'(()=>{const r=document.getElementById("address").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
 wc.focus();for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,x:Math.round(r.x),y:Math.round(r.y),button:'left',clickCount:1});await pause(180);
 key(wc,'A',['control']);for(const c of url+'/during-redirect'){key(wc,c);await pause(55)}
 const typed=await state(win);console.log('redirect typing',JSON.stringify(typed));
 assert.equal(typed.value,url+'/during-redirect','redirect must not erase currently edited address');
 key(wc,'Enter');await until('redirect typing navigation',async()=>(await state(win)).tabs.some(t=>t[0]===url+'/during-redirect'&&!t[1]&&!t[2]));
 const page=webContents.getAllWebContents().find(w=>w.getURL()===url+'/during-redirect');
 page.focus();key(page,'L',['control']);
 await until('Ctrl+L focuses shell',()=>js(win,'document.activeElement===$("address")'));
 key(wc,'A',['control']);for(const c of url+'/shortcut'){key(wc,c);await pause(25)}
 assert.equal((await state(win)).value,url+'/shortcut');key(wc,'Enter');
 await until('Ctrl+L navigation',async()=>(await state(win)).tabs.some(t=>t[0]===url+'/shortcut'&&!t[1]&&!t[2]));
 console.log('PASS private native address input, local navigation, failed-page recovery, redirect typing and Ctrl+L');
 }catch(e){console.error(e);process.exitCode=1}finally{server.close();app.exit(process.exitCode||0);console.log('QA_PROFILE',root)} })();
setTimeout(()=>app.exit(3),45000).unref();

