'use strict';
// Message boxes are stubbed on Electron's dialog below, so KINAN's own in-shell boxes are switched off here.
process.env.KINAN_NATIVE_MESSAGE_BOXES='1';
// Item B (perf/page-overhead), in the real KINAN shell: the page's watcher for new content sleeps once the page
// is quiet, and ads that arrive late are still hidden: one 5 s after load (watcher awake), one 14 s after load
// (watcher asleep, woken by the element count check) and one after an in-page (SPA) navigation at 24 s.
const {app,BrowserWindow,dialog}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-cosmetic-watch-'));app.setPath('userData',dir);app.setPath('downloads',dir);
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('host-resolver-rules','MAP kinan-fixture.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost');
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
dialog.showMessageBox=async()=>({response:0});
const deadline=setTimeout(()=>{console.error('Cosmetic watch runtime timeout');app.exit(1)},110000);
const page=`<!doctype html><meta charset="utf-8"><title>watch</title><body><p id="ordinary">article</p><script>
const add=(c,where=document.body)=>{const d=document.createElement('div');d.className=c;d.dataset.probe=c;d.textContent='ad';where.append(d)};
setTimeout(()=>add('sponsored-ad'),5000);
setTimeout(()=>add('ad-slot'),14000);
setTimeout(()=>{history.pushState({},'','/spa/next');document.body.innerHTML='<section class="spa-view"><p>next view</p></section>';add('sponsored-ad',document.querySelector('.spa-view'))},24000);
</script>`;
const server=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end(page)});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));let win;
const js=s=>win.webContents.executeJavaScript(s,true);
async function until(label,test,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await test())return}catch{}await pause(100)}throw Error('Timeout: '+label)}
(async()=>{try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://kinan-fixture.test:'+server.address().port;await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof kex!=="undefined"')},30000);
 await js('kinan.newTab('+JSON.stringify(base+'/watch')+')');let view;
 await until('page',async()=>{view=win.contentView.children.find(v=>v.webContents&&v.webContents!==win.webContents&&v.webContents.getURL().startsWith(base));return view&&!view.webContents.isLoading()},20000);
 const wc=view.webContents,started=Date.now();
 const hidden=probe=>wc.executeJavaScript(`(()=>{const el=document.querySelector('[data-probe="${probe}"]');return !!el&&getComputedStyle(el).display==='none'})()`);
 await until('ad at 5 s hidden',()=>hidden('sponsored-ad'),15000);
 const at5=Date.now()-started;
 await until('ad at 14 s hidden (watcher asleep)',()=>hidden('ad-slot'),20000);
 const at14=Date.now()-started;
 assert(at14<14000+6500,'the sleeping watcher noticed the late ad within a few seconds ('+at14+' ms after load)');
 await until('SPA navigation',()=>wc.executeJavaScript('location.pathname==="/spa/next"&&!!document.querySelector(".spa-view [data-probe]")'),20000);
 await until('ad after SPA navigation hidden',()=>hidden('sponsored-ad'),8000);
 assert.equal(await wc.executeJavaScript('getComputedStyle(document.querySelector(".spa-view p")).display'),'block','ordinary content stays visible');
 console.log('PASS cosmetic watcher (real shell): ads hidden at 5 s (by '+at5+' ms), at 14 s while the watcher slept (by '+at14+' ms) and after an SPA navigation; ordinary content visible.');
 clearTimeout(deadline);app.exit(0);
}catch(error){console.error('COSMETIC WATCH FAILED:',error.message);app.exit(1)}})();
