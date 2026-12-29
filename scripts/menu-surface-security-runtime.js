'use strict';
const {app,BrowserWindow,nativeImage}=require('electron'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-menu-security-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});require('../electron/main.js');
let win,server,exfil=0;
const delay=ms=>new Promise(r=>setTimeout(r,ms)),sh=(w,code)=>w.webContents.executeJavaScript(code,true);
async function until(label,test,ms=18000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(40)}throw Error('timeout '+label)}
function finish(e){server?.close();if(e)console.error(e.stack||e);app.exit(e?1:0)}
setTimeout(()=>finish(Error('deadline')),100000).unref();
const detached=w=>w.contentView.children.find(v=>v.webContents?.getURL().endsWith('/ui/menu-surface.html')&&v.getVisible?.()===true);
(async()=>{
 server=http.createServer((q,res)=>{if(q.url==='/exfil'){exfil++;res.end('NO');return}res.end('<!doctype html><title>Fixture</title><style>html,body{background:#28456c}</style><main>Fixture</main>')});await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell',()=>sh(win,'typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 win.show();win.focus();const url='http://hark.com:'+server.address().port+'/';await sh(win,'document.getElementById("kinanSetup")?.remove();pref.showHints=false;kinan.newTab('+JSON.stringify(url)+');1');
 const page=await until('fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));await delay(1500);
 assert.equal(await page.webContents.executeJavaScript('typeof api'),'undefined');
 // Source generates real recent download markup from a wholly artificial row.
 const hostile='<img src="http://hark.com:'+server.address().port+'/exfil" onerror="window.pwn=1">.exe';
 const row={id:'fixture-blocked',filename:hostile,status:'completed',scan:'scanning',scanRequired:true,received:100,total:100};
 await sh(win,'browser.downloads='+JSON.stringify([row])+';openDownloadsPopover();1');
 const surface=await until('detached blocked row',()=>detached(win));
 await delay(300);
 const safe=await surface.webContents.executeJavaScript('({text:document.body.textContent,external:[...document.querySelectorAll("[src]")].filter(e=>/^https?:/i.test(e.getAttribute("src"))).length,actions:[...document.querySelectorAll("[data-recent-download]:not([disabled])")].map(e=>e.dataset.recentDownload),api:typeof api,pwn:typeof pwn})');
 console.log('blocked row',JSON.stringify(safe));assert(safe.text.includes('<img'));assert.equal(safe.external,0);assert.equal(safe.api,'undefined');assert.equal(safe.pwn,'undefined');assert(!safe.actions.includes('file')&&!safe.actions.includes('folder')&&!safe.actions.includes('retry'));
 assert.equal(exfil,0);console.log('PASS scan-required waiting row stays disabled and filename is inert');
 await sh(win,'closeDownloadsPopover();1');await until('parked',()=>!surface.getVisible());
 // Payload cannot create a URL, script, frame, executable event attribute, or unbounded rect.
 const sentinel=path.join(profile,'synthetic-sentinel.png');const png=nativeImage.createFromBitmap(Buffer.from([0,0,255,255]),{width:1,height:1}).toPNG();assert(png.length>0);fs.writeFileSync(sentinel,png);
 const attack={seq:999,rect:{x:100,y:100,width:300,height:200},lang:'en',dir:'ltr',classes:'',vars:{},panels:[{id:'menu',x:5,y:5,width:250,height:100,scroll:0,tree:['div',false,{id:'menu'},[
  ['img',false,{SRC:pathToFileURL(sentinel).href,STYLE:'background:url('+url+'exfil)',ONERROR:'window.pwn=1'},[]],['img',false,{src:url+'exfil',onerror:'window.pwn=1'},[]],['script',false,{},[['window.pwn=1']]],['iframe',false,{src:url+'exfil'},[]],['button',false,{type:'button'},[['Fixture']]]
 ]]}]};
 assert.equal(await sh(win,'api.menuSurface('+JSON.stringify({...attack,rect:{x:-100,y:0,width:300,height:100}})+')'),false);
 assert.equal(await sh(win,'api.menuSurface('+JSON.stringify(attack)+')'),true);
 await delay(500);
 const sanitized=await surface.webContents.executeJavaScript('({src:document.querySelector("img")?.getAttribute("src"),script:!!document.querySelector("#menu script"),frame:!!document.querySelector("iframe"),handler:document.querySelector("img")?.hasAttribute("onerror"),style:document.querySelector("img")?.getAttribute("style"),pwn:typeof pwn,api:typeof api})');
 assert.equal(sanitized.src,null);assert.equal(sanitized.script,false);assert.equal(sanitized.frame,false);assert.equal(sanitized.handler,false);assert.equal(sanitized.style,null);assert.equal(sanitized.pwn,'undefined');assert.equal(sanitized.api,'undefined');assert.equal(exfil,0);
 const local=await surface.webContents.executeJavaScript('new Promise(r=>{const im=new Image();im.onload=()=>r(true);im.onerror=()=>r(false);im.src='+JSON.stringify(pathToFileURL(sentinel).href)+';setTimeout(()=>r(false),1000)})');
 assert.equal(local,false,'renderer session cannot load arbitrary local profile file');
 console.log('PASS hostile tree and rect rejected or rendered inert, zero external requests');
 await sh(win,'api.menuSurface(null)');await until('parked',()=>!surface.getVisible());
 // A private popup owns a distinct ephemeral native view and no normal history.
 await sh(win,'api.private()');const privateWin=await until('private shell',async()=>{for(const w of BrowserWindow.getAllWindows()){if(w===win||!w.webContents.getURL().endsWith('/ui/index.html'))continue;if(await sh(w,'typeof browser!=="undefined"&&browser.private===true'))return w}});
 privateWin.show();privateWin.focus();await sh(privateWin,'kinan.newTab('+JSON.stringify(url)+');1');await until('private website',()=>privateWin.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));await delay(600);
 await sh(privateWin,'popupMenu("main");1');const pv=await until('private detached',()=>detached(privateWin));assert.notEqual(pv.webContents.id,surface.webContents.id);
 const priv=await pv.webContents.executeJavaScript('({floating:!!document.querySelector("[data-kx-menu=floating]"),history:!!document.querySelector(".kx-cascade-trigger"),api:typeof api})');assert.equal(priv.floating,false);assert.equal(priv.history,false);assert.equal(priv.api,'undefined');console.log('PASS private menu keeps its own native surface and existing private history/tool policy');
 await sh(privateWin,'hideMenu();1');await until('private parked',()=>!pv.getVisible());
 finish();
})().catch(finish);
