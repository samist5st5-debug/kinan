'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// The floating audit's run-reproducible findings (2026-12-16), each checked with real windows and local servers:
// #1 a typed loopback address opens over http; #2 a certificate failure shows the tabs' warning page (the address kept);
// #3 Esc right after Enter reports no failure; #5 a narrow bar keeps every button reachable (none half hidden, the rest in
// «…»); #8 a card reopened while it closes opens again; #9 an OS close of the bar leaves the feature on; #15 the address
// field follows the page while it is focused but untouched, and keeps what the person types.
const {app,BrowserWindow,webContents}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),https=require('node:https');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-audit-'));
fs.writeFileSync(path.join(directory,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:true,language:'ar',
 uiPreferences:{dashboardLayout:{toolbarItems:['adblock','private','vpn','videoSkip','screenshot','settings','bookmarks']}}}));
app.setPath('userData',directory);app.setPath('downloads',directory);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const I18N=require('../ui/i18n.js');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){try{if(await test())return}catch{}await pause(40)}throw Error('Timeout '+label)}
const js=(win,code)=>win.webContents.executeJavaScript(code,true);
const windowOf=file=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/electron/floating/'+file));
const page=(title,body='')=>'<!doctype html><title>'+title+'</title><body>'+body+'</body>';
const server=http.createServer((req,res)=>{
 if(req.url.startsWith('/slow')){setTimeout(()=>{res.writeHead(200,{'content-type':'text/html'});res.end(page('slow'))},800);return}
 res.writeHead(200,{'content-type':'text/html'});res.end(page(req.url.slice(1)||'root'));
});
const tls=https.createServer({key:fs.readFileSync(path.join(__dirname,'fixtures','floating-selfsigned-key.pem')),cert:fs.readFileSync(path.join(__dirname,'fixtures','floating-selfsigned-cert.pem'))},(req,res)=>{res.writeHead(200,{'content-type':'text/html'});res.end(page('tls'))});
const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',()=>resolve(s.address().port)));
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating audit deadline\n');app.exit(1)},110000);
(async()=>{try{
 await app.whenReady();
 const port=await listen(server),tlsPort=await listen(tls),B='http://127.0.0.1:'+port;
 let normal,bar;
 await until('main window',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&js(normal,'typeof browser!=="undefined"&&!!browser.activeId')});
 await until('floating bar',()=>{bar=windowOf('floating-bar.html');return bar&&js(bar,'typeof floating!=="undefined"&&!!window.KINAN_FLOAT_TABS')});
 // The page in view: the visible tab view in the floating page window.
 const current=()=>(windowOf('floating-page.html')?.contentView.children||[]).find(v=>v.getVisible?.()!==false&&v.webContents&&!v.webContents.isDestroyed())?.webContents||null;
 const status=()=>js(bar,'document.getElementById("status").textContent');
 const failed=I18N.t('ar','kxFloatingFailed');

 // #1: loopback typed without a scheme opens over http (the main address bar's rule), not https.
 assert.equal(await js(bar,'floating.navigate("127.0.0.1:'+port+'/loopback")'),true);
 await until('#1 loopback over http',()=>current()?.getURL()===B+'/loopback');
 assert.equal(await js(bar,'floating.navigate("localhost:'+port+'/named")'),true);
 await until('#1 localhost over http',()=>current()?.getURL()==='http://localhost:'+port+'/named');

 // #2: a certificate failure shows the tabs' warning page; the bar keeps the address that failed.
 const bad='https://127.0.0.1:'+tlsPort+'/';
 await js(bar,'floating.navigate('+JSON.stringify(bad)+')');
 await until('#2 warning page',()=>/^data:text\/html/.test(current()?.getURL()||''));
 const warning=await current().executeJavaScript('({text:document.body.innerText.length>20,proceed:[...document.querySelectorAll("a")].some(a=>a.href.includes("kinan-proceed.invalid"))})');
 assert(warning.text,'the warning explains itself');assert(warning.proceed,'it offers the warning page\'s own buttons');
 await until('#2 the address stays',()=>js(bar,'document.getElementById("q").value==='+JSON.stringify(bad)));

 // #3: Esc right after Enter (a collapse during the load) is not a failure.
 const nav=js(bar,'floating.navigate('+JSON.stringify(B+'/slow')+')');await pause(150);
 assert.equal(await js(bar,'floating.close()'),true);
 assert.equal(await nav,true,'#3 the navigation is not reported as failed');
 await until('#3 the page loaded',()=>webContents.getAllWebContents().some(wc=>!wc.isDestroyed()&&wc.getURL()===B+'/slow'));
 assert.notEqual(await status(),failed,'#3 no «request failed» line');
 await js(bar,'floating.action("collapse")');await until('page shown again',()=>windowOf('floating-page.html')?.isVisible());

 // #15: the field follows the page while focused but untouched, and keeps what is typed.
 await js(bar,'document.getElementById("q").focus();true');
 await current().executeJavaScript('location.href="/followed"');
 await until('#15 focused field follows',()=>js(bar,'document.activeElement.id==="q"&&document.getElementById("q").value==='+JSON.stringify(B+'/followed')));
 bar.webContents.sendInputEvent({type:'char',keyCode:'x'});await until('typed',()=>js(bar,'document.getElementById("q").value.endsWith("x")'));
 const typed=await js(bar,'document.getElementById("q").value');
 await current().executeJavaScript('location.href="/again"');await until('page moved',()=>current()?.getURL()===B+'/again');await pause(300);
 assert.equal(await js(bar,'document.getElementById("q").value'),typed,'#15 typing is never overwritten');
 await js(bar,'document.getElementById("q").blur();true');

 // #5: narrow bars: every shown button sits whole inside its row; hidden ones are never drawn; the rest are in «…».
 const layout=()=>js(bar,`(()=>{const bar=document.getElementById("sheet").getBoundingClientRect();return [...document.querySelectorAll("#bar button, .caption-controls button")].filter(b=>getComputedStyle(b).display!=="none").map(b=>{const r=b.getBoundingClientRect(),p=b.parentElement.getBoundingClientRect();
  return{id:b.dataset.action||b.className||b.type,hidden:b.hidden,whole:r.width>0&&r.left>=Math.max(p.left,bar.left)-.5&&r.right<=Math.min(p.right,bar.right)+.5}})})()`);
 const original=bar.getBounds();
 for(const width of [600,380,320]){
  bar.setBounds({...original,width});await pause(250);
  let shown;await until('#5 relayout at '+width,async()=>{shown=await layout();return shown.every(b=>!b.hidden&&b.whole)},4000).catch(()=>{});
  assert.deepEqual(shown.filter(b=>b.hidden).map(b=>b.id),[],'#5 a hidden button is never drawn at '+width);
  assert.deepEqual(shown.filter(b=>!b.whole).map(b=>b.id),[],'#5 no button cut off at '+width);
  assert(shown.some(b=>b.id==='close'),'#5 × always shown at '+width);
  assert(shown.some(b=>b.id==='collapse'),'#5 collapse always shown at '+width);
 }
 {await js(bar,'document.querySelector(".tools .more").click()');let menu;
  await until('#5 «…» menu',()=>{menu=windowOf('floating-tools.html');return menu&&js(menu,'document.querySelectorAll(".tool").length>0')});
  const ids=await js(menu,'[...document.querySelectorAll(".tool")].map(r=>r.dataset.id)');
  const inBar=(await layout()).map(b=>b.id);
  for(const id of ['home','back','forward','reload','fullscreen','collapse','downloads','history','adblock','vpn'])assert(ids.includes(id)||inBar.includes(id),'#5 '+id+' is in the bar or in «…» at 320px');
  void js(menu,'void floating.action("tools-close")').catch(()=>{});await until('menu closed',()=>menu.isDestroyed())}
 bar.setBounds(original);await pause(200);

 // #8: a card asked for again while it is closing opens again.
 assert.equal(await js(bar,'floating.action("downloads")'),true);await until('#8 card',()=>windowOf('floating-downloads.html')?.isVisible());
 await js(bar,'void floating.action("downloads-close");floating.action("downloads")');
 await pause(600);
 await until('#8 reopened card shown',()=>{const w=windowOf('floating-downloads.html');return w&&w.isVisible()});
 await js(bar,'floating.action("downloads-close")');await until('card closed',()=>!windowOf('floating-downloads.html'));

 // #9: an OS close of the bar (Alt+F4, the taskbar) closes the floating windows but leaves the feature on.
 bar.close();
 await until('#9 floating windows closed',()=>!windowOf('floating-bar.html')&&!windowOf('floating-page.html'));
 await pause(600);
 const saved=async()=>{try{return (await readFixtureProfile(directory))}catch{return {}}};
 await until('#9 saved',async()=>(await saved()).floatingTabs?.tabs?.length>=1);
 assert.notEqual((await saved()).floatingBrowserEnabled,false,'#9 the feature stays on');
 fs.writeSync(1,'PASS floating audit runtime: #1 loopback over http, #2 certificate warning page, #3 Esc after Enter, #5 narrow bars at 600/380/320, #8 card reopened while closing, #9 OS close keeps the feature on, #15 the field follows the page\n');
 clearTimeout(deadline);server.close();tls.close();app.exit(0);
}catch(error){fs.writeSync(2,'FAIL floating audit runtime '+error.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
