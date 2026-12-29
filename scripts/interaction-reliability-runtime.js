'use strict';
// Isolated actual Electron: single-click generated downloads, late history
// titles, cached-only icons, hover/focus and UI responsiveness under page churn.
const {app,BrowserWindow,session,webContents,Menu,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const root=process.env.KINAN_QA_SOURCE_ROOT||path.join(__dirname,'..');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-interactions-')),downloads=path.join(profile,'downloads');fs.mkdirSync(downloads);
app.setPath('userData',profile);app.setPath('downloads',downloads);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP history.fixture.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',siteIconVersion:2,siteIcons:{'history.fixture.test':png}}));
let serviceCalls=0,decrypts=0,menuTemplate=null,menuClose=null,failHistory=false;
const originalHandle=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,listener)=>originalHandle(channel,(...args)=>{if(channel==='kinan:history-query'&&failHistory)throw Error('injected-history-failure');return listener(...args)});
require(path.join(root,'electron/service-fetch.js')).createServiceFetch=()=>async()=>{serviceCalls++;return new Response('{}',{status:503})};
const vault=require(path.join(root,'electron/vault/secure-vault.js')),decode=vault.decode;
vault.decode=(...args)=>{decrypts++;return decode(...args)};
// The native menu OS surface is injected; the real IPC, CSS suspension,
// selection handler, session and focus restoration still execute.
const buildNativeMenu=Menu.buildFromTemplate.bind(Menu);
Menu.buildFromTemplate=items=>{const menu=buildNativeMenu(items);menu.popup=options=>{menuTemplate=items;menuClose=options.callback||(()=>{})};return menu};
require(path.join(root,'electron/main.js'));ipcMain.handle=originalHandle;
const pause=ms=>new Promise(r=>setTimeout(r,ms));let win,wc,server,hits=[];
const js=async code=>{try{return await win.webContents.executeJavaScript(code,true)}catch(e){if(!code.startsWith('typeof'))console.error('INTERACTION SHELL EXEC FAILED',code);throw e}},state=()=>js('kinan.state()');
async function until(label,test,timeout=12000){const end=Date.now()+timeout;while(Date.now()<end){try{if(await test())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
async function click(contents,expression){
 const p=await contents.executeJavaScript('(()=>{const e='+expression+';e.scrollIntoView();const r=e.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
 contents.sendInputEvent({type:'mouseMove',...p});contents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...p});contents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...p});
}
const deadline=setTimeout(()=>{console.error('FAIL interaction runtime deadline');app.exit(1)},120000);
(async()=>{try{
 server=http.createServer((req,res)=>{
  if(req.url.startsWith('/file.zip')){hits.push(req.url);res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="one-click.zip"'});return res.end('PK-KINAN-ONE-CLICK')}
  if(req.url==='/prepare'){setTimeout(()=>{res.writeHead(200,{'Content-Type':'application/octet-stream'});res.end('PK-GENERATED')},300);return}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
  res.end('<!doctype html><meta charset=utf-8><title>Initial title</title><style>button,a{display:block;padding:12px;margin:8px}body{font:16px sans-serif}</style><a id="direct" href="/file.zip?direct" download>Download attached file</a><button id="popup" onclick="window.open(\'/file.zip?popup\',\'_blank\')">Open attachment</button><button id="generated" onclick="fetch(\'/prepare\').then(r=>r.blob()).then(b=>{const a=document.createElement(\'a\');a.href=window.URL.createObjectURL(b);a.download=\'generated.zip\';a.click()})">Prepare attachment</button><p id="text">Select this text</p><script>setTimeout(()=>document.title="Final attachment page title",500)</script>');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://history.fixture.test:'+server.address().port;
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.webContents.on('console-message',event=>{if(event.level==='error'||event.level===3)console.log('SHELL console',event.message)});
 win.setBounds({x:0,y:0,width:1440,height:1000});
 session.defaultSession.on('will-download',(_event,item)=>item.setSavePath(path.join(downloads,item.getFilename())));
 const id=await js('kinan.newTab('+JSON.stringify(base+'/')+')');
 await until('attachment page',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith(base));return wc&&!wc.isLoading()});
 wc.on('console-message',event=>console.log('FIXTURE console',event.message));
 await until('final title stored',()=>js('kinan.historyQuery().then(rows=>rows.some(r=>r.url.startsWith('+JSON.stringify(base)+')&&r.title==="Final attachment page title"))'));
 for(const key of ['direct','popup','generated']){
  await js('kinan.activate('+id+')');await pause(100);
  const before=(await state()).downloads.length;
  await click(wc,'document.getElementById('+JSON.stringify(key)+')');
  await until('single '+key+' click completes',async()=>(await state()).downloads.filter(d=>d.status==='completed').length>before);
 }
 assert.equal(hits.filter(h=>h.includes('direct')).length,1,'one direct click sends one request');
 assert.equal(hits.filter(h=>h.includes('popup')).length,1,'one popup click sends one request');
 assert(fs.readFileSync(path.join(downloads,'generated.zip'),'utf8').includes('PK-GENERATED'));
 await js('kinan.activate('+id+')');failHistory=true;await js('historyManager()');
 await until('history load error is actionable',()=>js('!!document.querySelector("[data-history-retry]")&&document.getElementById("historyResultList").getAttribute("aria-busy")=="false"'));
 failHistory=false;await click(win.webContents,'document.querySelector("[data-history-retry]")');
 await until('history icon',()=>js('!!document.querySelector(".history-site-icon img")'));
 const serviceBefore=serviceCalls;await js('refreshHistoryResults()');await pause(300);
 assert.equal(serviceCalls,serviceBefore,'history icons never contact a provider');
 assert(await js('!document.getElementById("historyResultList").textContent.includes(t("loading"))'));
 await js('closeDialog()');
 // A shell reload while a popover is open must not leave a full-window
 // transparent overlay on top of the webpage.
 await js('openDownloadsPopover()');win.webContents.reload();
 await until('shell returns after reload',()=>js('typeof browser!=="undefined"&&browser.activeId==='+id));
 const shell=win.contentView.children.find(v=>v.webContents===win.webContents);
 assert.notEqual(win.contentView.children.at(-1),shell,'the website receives input after shell recovery');
 for(const language of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(language)+')');
  await js('kex.openSettings("vpn")');
  await until('VPN settings navigation ready',()=>js('!!document.querySelector("#kxSettingsNav button")&&!document.getElementById("settingsView").hidden'));
  const first=await js('(()=>{const b=document.querySelector("#kxSettingsNav button");const r=b.getBoundingClientRect();return{x:Math.round(r.x+20),y:Math.round(r.y+r.height/2)}})()');
  win.webContents.sendInputEvent({type:'mouseMove',...first});
  await until('hover reaches settings item',()=>js('!!document.querySelector("#kxSettingsNav button:hover")'));
  await js('kex.openSettings("extensions")');
  await until('add-on cards ready',()=>js('!!document.querySelector("[data-kx-action=ext-adv-video]")'));
  // B+: the segment-kind selects are on the video-skip «Advanced settings» page.
  await js('document.querySelector("[data-kx-action=ext-adv-video]").click()');
  await until('add-on settings ready',()=>js('!!document.querySelector(".kx-adv-page [data-kx-video-mode]")'));
  await click(win.webContents,'document.querySelector("[data-kx-video-mode]")');
  assert(await js('CSS.supports("selector(select:open)")'),'native select state is available');
  const choice=language==='ar'?'End':'Home',expected=language==='ar'?'off':'auto';
  win.webContents.sendInputEvent({type:'keyDown',keyCode:choice});win.webContents.sendInputEvent({type:'keyUp',keyCode:choice});
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Return'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Return'});
  await until('native select accepts chosen option',()=>js('kinan.videoSkipSettings().then(s=>s.modes.sponsor==='+JSON.stringify(expected)+')'));
 }
 await js('kinan.activate('+id+')');
 await until('attachment tab active before native menu',()=>js('browser.activeId==='+id+'&&!document.body.classList.contains("kx-native-select-open")'));
 const made=await js('kinan.accountCreate("Fixture account")'),account=made.accounts.find(a=>a.name==='Fixture account');
 menuTemplate=null;await js('kinan.accountMenu("new-tab")');
 await until('native account menu prepared',()=>!!menuTemplate);
 assert(await js('getComputedStyle(document.querySelector(".tabstrip")).webkitAppRegion==="no-drag"'));
 const item=menuTemplate.find(x=>x.label==='Fixture account');assert(item?.click);item.click();menuClose();
 await until('native drag region restored',()=>js('getComputedStyle(document.querySelector(".tabstrip")).webkitAppRegion==="drag"'));
 await until('selected account opens',async()=>(await state()).tabs.some(t=>t.accountId===account.id));
 await js('kinan.activate('+id+')');
 // Representative load: 12 lightweight pages and bursty title updates.
 const heapBefore=process.memoryUsage().heapUsed;
 const memoryBefore=app.getAppMetrics().reduce((n,m)=>n+(m.memory?.workingSetSize||0),0);
 for(let i=0;i<12;i++)await js('kinan.newTab('+JSON.stringify(base+'/churn?'+i)+')');
 await pause(500);const beforeDecrypt=decrypts;
 for(let i=0;i<100;i++)wc.emit('page-title-updated',{},'Burst '+i);
 const timings=[];for(let i=0;i<20;i++){const start=performance.now();await state();timings.push(performance.now()-start)}
 const memoryAfter=app.getAppMetrics().reduce((n,m)=>n+(m.memory?.workingSetSize||0),0);
 assert(decrypts-beforeDecrypt<=1,'state bursts do not repeatedly decode the password vault');
 const max=Math.max(...timings);assert(max<1500,'the shell keeps responding');
 console.log('MEASURE',JSON.stringify({stateCalls:20,maxStateMs:Math.round(max),vaultDecodesDuringBurst:decrypts-beforeDecrypt,memoryBeforeKiB:memoryBefore||null,memoryAfterKiB:memoryAfter||null,nodeHeapBeforeBytes:heapBefore,nodeHeapAfterBytes:process.memoryUsage().heapUsed}));
 const out=process.env.KINAN_QA_CAPTURE_DIR;
 if(out){fs.mkdirSync(out,{recursive:true});await js('historyManager()');await pause(150);fs.writeFileSync(path.join(out,'history.png'),(await win.webContents.capturePage()).toPNG())}
 console.log('PASS actual Electron interactions: one native pointer click for direct/window/generated downloads, final visit titles, cache-only history icons, shell recovery, settings hover, select drag guard, injected native account selection and responsive state bursts. Native Windows menus and production ChatGPT still require on-device verification.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(error){console.error('FAIL interactions',error.stack);clearTimeout(deadline);server?.close();app.exit(1)}})();
