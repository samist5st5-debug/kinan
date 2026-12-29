'use strict';
// Real clicks, default settings (ad blocking on). A person asking for a window gets it however the site
// opens it (link, button, role=button, code that waits for the network); a window nobody asked for does not open.
const {app,BrowserWindow,webContents}=require('electron'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popup-qa-'));
app.setPath('userData',profile);app.setPath('downloads',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popup-dl-')));app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{try{
 await app.whenReady();let win;
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 const js=c=>win.webContents.executeJavaScript(c,true);
 let hits=[];
 const page=`<!doctype html><meta charset=utf-8><body style="font:16px sans-serif">
  <p><a id=A href="/hitA?x=1" target=_blank style="display:block;padding:10px">A anchor target=_blank</a></p>
  <p><button id=B onclick="window.open('/hitB','_blank')" style="padding:10px">B button window.open</button></p>
  <p><a id=C href="/hitC" onclick="event.preventDefault();window.open('/hitC?utm=1','_blank')" style="display:block;padding:10px">C anchor whose code opens another address</a></p>
  <p><a id=D href="/hitD" style="display:block;padding:10px">D anchor, same tab</a></p>
  <p><a id=E href="/hitE.zip" download style="display:block;padding:10px">E download</a></p>
  <p><div id=G role=button onclick="window.open('/hitG','_blank')" style="padding:10px;border:1px solid">G role=button</div></p>
  <p><a id=I href="/hitI" onclick="event.preventDefault();fetch('/api').then(()=>new Promise(r=>setTimeout(r,1200))).then(()=>window.open('/hitI','_blank'))" style="display:block;padding:10px">I opens after the network answers</a></p>
  <p id=J onclick="window.open('/hitJ','_blank')" style="padding:20px;background:#eee">J plain text with a click handler (ad style)</p>
  <div id=L style="height:80px"></div>
  <div id=M style="height:80px;background:#ddd"></div>
  <script>document.addEventListener('click',e=>{if(e.target.id==='L')window.open('/hitL','_blank');if(e.target.id==='M')window.open('http://localhost:__PORT__/hitM','_blank')});setTimeout(()=>window.open('/hitK','_blank'),400)</script>`;
 const server=http.createServer((req,res)=>{
  if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end(page.replace('__PORT__',server.address().port))}
  if(req.url==='/api'){res.writeHead(200,{'content-type':'application/json'});return res.end('{}')}
  if(!req.url.startsWith('/favicon'))hits.push(req.url);
  res.writeHead(200,{'content-type':req.url.endsWith('.zip')?'application/zip':'text/html'});res.end(req.url.endsWith('.zip')?'PK':'<title>'+req.url+'</title>hit');
 }).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"'));i++)await wait(50);
 const id=await js('kinan.newTab('+JSON.stringify(base+'/')+')');await wait(1500);
 const tab=webContents.getAllWebContents().find(w=>w.getURL()===base+'/');
 assert(!hits.some(x=>x.startsWith('/hitK')),'A window opened by the page on its own, with no click, never opens');
 const click=async key=>{
  hits=[];await js('kinan.activate('+id+')');await wait(250);
  const at=await tab.executeJavaScript(`(()=>{const r=document.getElementById(${JSON.stringify(key)}).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  const before=(await js('kinan.state()')).tabs.length;
  tab.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(80);
  tab.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});tab.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});
  await wait(key==='I'?2400:1200);
  const state=await js('kinan.state()');
  const out={opened:state.tabs.length-before,requested:hits.join(',')};
  for(const t of state.tabs.filter(t=>t.id!==id&&/\/hit/.test(t.url)))await js('kinan.closeTab('+t.id+')');
  await wait(150);return out;
 };
 for(const key of ['A','B','C','G','I']){const r=await click(key);assert.equal(r.opened,1,key+' opens a tab ('+JSON.stringify(r)+')');assert(r.requested.includes('/hit'+key),key+' requested its address')}
 // J and L are plain page space opening the clicked site's OWN page: allowed (a click is user activation, as in Chrome;
 // popup-policy.js). This used to expect nothing, which was stale; the ad-style case is M (another site), still blocked.
 for(const key of ['J','L']){const r=await click(key);assert.equal(r.opened,1,key+' (plain space, same site) opens the site\'s own page');assert(r.requested.includes('/hit'+key))}
 {const r=await click('M');assert.equal(r.opened,0,'M (plain space opening another site) opens nothing');assert(!r.requested.includes('/hitM'))}
 let r=await click('E');assert(r.requested.includes('/hitE.zip'),'A download link still downloads');
 r=await click('D');assert.equal(r.opened,0,'A plain link navigates the same tab');assert(r.requested.includes('/hitD'));
 server.close();
 console.log('PASS popup clicks runtime: links, buttons, role=button, handler-opened and late windows open on a click; ad-style clicks and unprompted windows stay blocked.');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}})();
