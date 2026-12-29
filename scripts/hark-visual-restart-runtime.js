'use strict';
// Reopen an owned synthetic fixture profile from the preceding runtime.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),http=require('node:http');
const dir=path.resolve(process.argv.pop()||''),temp=path.resolve(os.tmpdir());
assert.equal(path.dirname(dir).toLowerCase(),temp.toLowerCase());
assert.match(path.basename(dir),/^kinan-hark-visual-[A-Za-z0-9]+$/);assert(fs.statSync(dir).isDirectory());
app.setPath('userData',dir);app.setPath('sessionData',dir);app.setPath('downloads',dir);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-component-update');app.commandLine.appendSwitch('disable-background-networking');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server;
function finish(e){server?.close();if(e)console.error(e.stack||e);app.exit(e?1:0)}
async function until(label,test,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{const r=await test();if(r)return r}catch{}await delay(50)}throw Error('timeout '+label)}
(async()=>{
 server=http.createServer((_r,res)=>{res.end('<!doctype html><title>Fixture</title><style>html,body{background:#28456c}.pane{backdrop-filter:blur(18px)}</style><div class=pane>Fixture</div>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 const win=await until('shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 const sh=code=>win.webContents.executeJavaScript(code,true);
 await until('shell API',()=>sh('typeof browser!=="undefined"&&!!browser.activeId'));
 const saved=await sh('api.siteStyleGet("hark.com")');assert.equal(saved?.options?.disableBackdropBlur,true,'saved preference survived launch');
 const url='http://hark.com:'+server.address().port+'/chat';
 await sh('kinan.newTab('+JSON.stringify(url)+');1');
 const v=await until('normal fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));
 await until('normal blur off after restart',()=>v.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter==="none"'));
 console.log('PASS restart: persisted site option applied automatically to the synthetic host');
 await sh('runCommand("privateWindow");1');
 const priv=await until('private shell',async()=>{for(const w of BrowserWindow.getAllWindows()){if(w===win||!w.webContents.getURL().endsWith('/ui/index.html'))continue;if(await w.webContents.executeJavaScript('typeof browser!=="undefined"&&browser.private===true'))return w}});
 const pv=code=>priv.webContents.executeJavaScript(code,true);
 await pv('kinan.newTab('+JSON.stringify(url)+');1');
 const page=await until('private fixture',()=>priv.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));
 await until('private initial blur unchanged',()=>page.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter==="blur(18px)"'));
 const choice=await pv('api.siteStyleSave('+JSON.stringify({url,host:'hark.com',options:{disableBackdropBlur:true}})+')');assert.equal(choice.ok,true);
 await until('private blur off',()=>page.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter==="none"'));
 const off=await pv('api.siteStyleSave('+JSON.stringify({url,host:'hark.com',options:{disableBackdropBlur:false}})+')');assert.equal(off.ok,true);
 await until('private blur restored',()=>page.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter==="blur(18px)"'));
 const normal=await sh('api.siteStyleGet("hark.com")');assert.equal(normal.options.disableBackdropBlur,true);
 console.log('PASS private: public profile choice not inherited; private-only option works without changing public profile');
 finish();
})().catch(finish);
setTimeout(()=>finish(Error('deadline')),50000).unref();
