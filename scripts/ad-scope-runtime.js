'use strict';
// Owned loopback server and isolated Electron session; no downloads from real filter publishers.
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {createAdBlocker,CACHE_HEADER}=require('../electron/adblock/ad-blocker');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-ad-scope-'));
app.setPath('userData',path.join(root,'profile'));app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('host-resolver-rules','MAP qa-page.test 127.0.0.1, MAP qa-cdn.test 127.0.0.1, MAP * ~NOTFOUND');
const hostRule=port=>'|http://qa-cdn.test:'+port+'/ad.js|$script';
const fixture=port=>'[Adblock Plus 2.0]\n'+hostRule(port)+'\nqa-page.test##.fixture-ad\nqa-page.test##.fixture-note:style(color: red)\n';
const cachePath=path.join(root,'hosts.txt');
const requested=new Set();
const server=http.createServer((req,res)=>{
 const hostname=req.headers.host?.split(':')[0];
 if(!['qa-page.test','qa-cdn.test'].includes(hostname)){res.writeHead(404);return res.end()}
 requested.add(req.url);
 res.setHeader('cache-control','no-store');res.setHeader('access-control-allow-origin','*');
 if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<!doctype html><p class="fixture-ad">Ad</p><p class="fixture-note">Normal note</p>')}
 res.setHeader('content-type',req.url.endsWith('.js')?'text/javascript':'text/plain');
 res.end(req.url.endsWith('.js')?'void 0;':'benign-fixture');
});
const timer=setTimeout(()=>{console.error('Ad scope QA timeout');app.exit(1)},30000);
(async()=>{
 await app.whenReady();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const actualPort=server.address().port;
 fs.writeFileSync(cachePath,CACHE_HEADER+'\nvalid-fixture.test\n'+hostRule(actualPort)+'\n');
 fs.writeFileSync(path.join(root,'liste-ar.txt'),fixture(actualPort));
 const fetchImpl=async()=>new Response('',{status:503});
 const filter=createAdBlocker({cachePath,fetchImpl});
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 const port=server.address().port,base='http://qa-page.test:'+port+'/',cdn='http://qa-cdn.test:'+port+'/';
 assert(filter.attach(win.webContents.session));await filter.initialize({cookies:false});
 assert(!filter.isBlocked(cdn),'scoped rule did not become a host block');
 await win.loadURL(base);
 const runScripts=()=>win.webContents.executeJavaScript('(async()=>{const load=u=>new Promise(r=>{const s=document.createElement("script");s.src=u;s.onload=()=>r(true);s.onerror=()=>r(false);document.body.append(s)});return {normal:await load('+JSON.stringify(cdn+'normal.js')+'),ad:await load('+JSON.stringify(cdn+'ad.js')+')}})()');
 assert.deepEqual(await runScripts(),{normal:true,ad:false});
 assert(requested.has('/normal.js')&&!requested.has('/ad.js'),'normal reached loopback and blocked ad did not');
 const sameAsData=await win.webContents.executeJavaScript('fetch('+JSON.stringify(cdn+'ad.js')+').then(r=>r.ok)');
 assert.equal(sameAsData,true,'the same URL as a data request is not blocked by a script-only rule');
 requested.delete('/ad.js');
 const css=filter.cosmetics(base,{classes:['fixture-ad','fixture-note'],ids:[]});
 assert(css.includes('fixture-ad')&&!css.includes('fixture-note'));
 await win.webContents.insertCSS(css);
 const result=await win.webContents.executeJavaScript('[...document.querySelectorAll("p")].map(e=>getComputedStyle(e).display)');
 assert.deepEqual(result,['none','block']);
 filter.setEnabled(false);
 assert.deepEqual(await runScripts(),{normal:true,ad:true});
 assert(requested.has('/ad.js'),'same URL does load with blocker disabled');
 clearTimeout(timer);win.destroy();server.close();console.log('PASS Windows native ad filtering: scoped script only, benign sibling, cosmetic selector and off switch.');app.exit(0);
})().catch(e=>{clearTimeout(timer);console.error(e);app.exit(1)});
