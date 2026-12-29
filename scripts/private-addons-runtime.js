'use strict';
// Local synthetic sites only. Keep all windows hidden and all profile writes under a new test directory.
const {app,webContents,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-private-qa-'));
for(const key of ['userData','sessionData','downloads'])app.setPath(key,root);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP doubleclick.net 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1');
app.on('browser-window-created',(_,win)=>{win.show=win.showInactive=win.maximize=win.focus=()=>{}});
dialog.showErrorBox=(a,b)=>console.error(a,b);dialog.showMessageBox=async()=>({response:0});
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/legacy-reminder-cleanup.js').retire=async()=>{};
require('../electron/widevine.js').waitForWidevine=async()=>{};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=(w,exp)=>w.webContents.executeJavaScript(exp,true);
async function until(name,f){for(let i=0;i<200;i++){const v=await f();if(v)return v;await pause(40)}throw Error(name)}
const server=http.createServer((req,res)=>{
 if(req.url==='/qa-private-tool-2'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><html lang="en"><title>Local QA</title><article><h1>Local QA</h1>'+Array.from({length:12},(_,i)=>'<p>Example paragraph '+i+'. A local article describes how birds move through the valley during the spring. They rest along the river before crossing the mountains and returning to their nests. </p>').join('')+'</article></html>')}
 res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Local QA</title><p>Local QA</p>');
});
server.listen(0,'127.0.0.1');
// Stub the offer, not the UI or the command dispatch. No model or page is sent anywhere.
const hints=require('../electron/translation/translate-hint.js'),create=hints.createTranslateHint;
hints.createTranslateHint=o=>create({...o,pageTranslation:{language:async()=>({from:'fr',to:'ar',available:true})}});
// Keep the OS clipboard and real VPN untouched. Exercise the original screenshot handler.
const capture=require('../electron/capture/capture-ipc.js'),oldCapture=capture.registerCaptureIpc;
let copies=0;
capture.registerCaptureIpc=opts=>oldCapture({...opts,handle:(k,fn)=>opts.handle(k,k==='capture-screenshot'?async(...args)=>{const out=await fn(...args);assert(out.ok&&out.copied&&!out.saved);return out}:fn),clipboard:{writeImage:img=>{if(!img.isEmpty())copies++}}});
const vpn=require('../electron/vpn/vpn-ipc.js'),register=vpn.registerVpnIpc;
let toggles=0;
vpn.registerVpnIpc=options=>register({...options,handle:(key,fn)=>options.handle(key,key==='encrypted-status'?()=>({supported:true,installed:true,status:'disconnected',provider:'browser'}):key==='encrypted-toggle'?()=>{toggles++;return {ok:true}}:fn)});
try{require('../electron/main.js')}catch(error){console.error(error);app.exit(1)}
const shell=async(old=[])=>{
 const win=await until('new shell',()=>BrowserWindow.getAllWindows().find(w=>!old.includes(w)&&w.webContents.getURL().endsWith('/ui/index.html')));
 await until('ready',()=>js(win,"typeof browser!=='undefined'&&browser.activeId"));
 assert(!win.isVisible());return win;
};
const privateWin=async w=>{const old=BrowserWindow.getAllWindows();await js(w,"document.getElementById('privateToolbar').click()");return shell(old)};
const open=async(w,url)=>{
 const id=await js(w,'kinan.newTab('+JSON.stringify(url)+')');
 const wc=await until('page '+url,()=>webContents.getAllWebContents().find(c=>c.getURL()===url&&!c.isLoading()));
 return {id,webContents:wc};
};
const deadline=setTimeout(()=>app.exit(3),45000);
(async()=>{
 await app.whenReady();
 const n=await shell(),url='http://127.0.0.1:'+server.address().port+'/';
 const normal=await open(n,url+'normal');await js(normal,"document.cookie='user=normal';localStorage.k='normal'");

 const a=await privateWin(n);await pause(420);
 console.log('tools',await js(a,"addonTools()"));
 await js(a,"document.getElementById('homeNotesFloating').click()");await pause(250);
 await js(a,"(()=>{const el=document.querySelector('.kn-text');el.value='qa-note-859';el.dispatchEvent(new Event('input',{bubbles:true}))})()");
 assert.equal(await js(a,"document.querySelector('.kn-text').value"),'qa-note-859');
 const one=await open(a,url+'qa-private-tool');await pause(450);
 const request=wc=>js(wc,'fetch('+JSON.stringify('http://doubleclick.net:'+server.address().port+'/pixel?'+Date.now())+', {mode:"no-cors",cache:"no-store"}).then(()=>true,()=>false)');
 await until('normal adblock ready',()=>js(n,'kinan.adblockStatus().then(s=>s.ready)'));
 assert.equal(await request(normal),false,'normal blocks');assert.equal(await request(one),false,'private blocks');
 await js(a,"document.getElementById('adblock').click()");await until('private report',()=>js(a,"!!document.querySelector('[data-block-report-global]')"));
 await js(a,"document.querySelector('[data-block-report-global]').click()");
 await until('private off',()=>js(a,'kinan.adblockReport().then(s=>!s.enabled)'));
 assert.equal(await request(one),true,'private control truly disables');assert.equal(await request(normal),false,'normal unchanged');
 await js(a,"document.querySelector('[data-block-report-global]').click()");await until('private on',()=>js(a,'kinan.adblockReport().then(s=>s.enabled)'));
 assert.equal(await request(one),false,'private turns back on');
 assert(await js(a,'kinan.adblockSiteOff(true)'));assert.equal(await request(one),true,'private site exception');assert.equal(await request(normal),false,'normal unaffected by exception');
 assert(await js(a,'kinan.adblockSiteOff(false)'));assert.equal(await request(one),false,'exception revoked');
 assert(await js(n,'kinan.adblockSetEnabled(false)'));assert.equal(await request(normal),true,'normal disabled');assert.equal(await request(one),false,'private on independently');
 assert(await js(a,'kinan.adblockSetEnabled(false)'));assert.equal(await request(one),true);
 assert(await js(a,'kinan.adblockSetEnabled(true)'));assert.equal(await request(one),false,'private can enable while normal disabled');
 assert(await js(n,'kinan.adblockSetEnabled(true)'));await js(a,'closeBlockReport()');
 console.log('PASS private adblock real requests, UI switch, site exception and ordinary independence');
 // Hidden views otherwise return an empty bitmap on Windows.
 const wc=one.webContents,grab=wc.capturePage.bind(wc);
 wc.setBackgroundThrottling(false);
 wc.capturePage=async area=>{const img=await grab(area,{stayHidden:true,stayAwake:true});return img};
 const click=async key=>{
  await js(a,`(()=>{const key='${key}';if(addonTools().includes(key)){document.getElementById('addons').click();document.querySelector('[data-addon="'+key+'"]').click()}else toolbarNodes()[key].click()})()`);
  await pause(350);
 };
 for(const key of ['screenshot','adblock','videoSkip','priceWatch','mediaPanel','vpn','downloads','canvas','pdfEditor']){
  await click(key);
  const panel={screenshot:'screenshotPopover',adblock:'adBlockPopover',videoSkip:'videoSkipPopover',priceWatch:'priceWatchPopover',mediaPanel:'mediaPanelPopover',downloads:'downloadsPopover',canvas:'kinanCanvas'}[key];
  if(panel)assert(await js(a,"document.getElementById('"+panel+"').getClientRects().length"),key);
  if(key==='screenshot'){await js(a,"document.querySelector('[data-capture-go]').click()");await until("private capture",()=>copies===1)}
  if(key==='videoSkip')assert(await js(a,"document.querySelector('[data-video-skip-toggle]').disabled"));
  if(key==='priceWatch')assert.deepEqual(await js(a,"kinan.priceWatchState().then(x=>[x.private,x.items.length])"),[true,0]);
  if(key==='adblock')assert.deepEqual(await js(a,"kinan.adblockReport().then(x=>[x.private,x.totals])"),[true,null]);
  if(key==='canvas')await click('canvas');
  if(key==='pdfEditor')assert.equal(await js(a,'current().url'),'kinan://pdf');
  await js(a,"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");await pause(100);
 }

 assert.equal(toggles,1);
 await js(a,"kex.openSettings('extensions')");await pause(600);
 const registry=require('../electron/internal-addons.js').list;
 assert.deepEqual(await js(a,"Array.from(document.querySelectorAll('[data-kx-addon]')).map(x=>x.dataset.kxAddon)"),registry.filter(x=>x.page==='extensions').map(x=>x.card));
 assert(await js(a,"document.querySelector('[data-kx-vsub-enabled]').disabled"));
 await js(a,"kex.openSettings('stickyNotes')");await pause(400);
 assert(await js(a,"!!document.querySelector('[data-kx-addon=stickyNotes]')"));
 const extra=await privateWin(n);await pause(300);
 assert.equal(await js(extra,"document.querySelectorAll('.kn-text').length"),0);
 const web=await open(extra,url+'qa-private-tool-2');
 web.webContents.session.protocol.handle('https',request=>new Response(
  request.url==='https://shop.test/checkout'?'<html><body><label>Card<input autocomplete="cc-number"></label><div>Grand total: SAR 499</div></body></html>':'<html>Local fixture</html>',{headers:{'content-type':'text/html'}}));
 const press=async id=>{await js(extra,"document.getElementById('"+id+"').click()");await pause(250)};
 await press('harkToggle');
 const hark=webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://app.hark.com'));
 assert.equal(hark?.session,web.webContents.session);
 await press('harkToggle');
 await press('readerToggle');await pause(550);assert(await js(extra,'current().reader'));await press('readerToggle');await pause(1400);
 for(const id of ['siteDarkButton','translateButton','couponsButton','tabSearchButton','historyToolbar','bookmarksToolbar']){
  if(id==='couponsButton'){
   assert(await js(extra,"$('couponsButton').hidden&&$('couponsPopover').hidden"));
   await web.webContents.loadURL('https://shop.test/checkout');
   await until('checkout button',()=>js(extra,"!$('couponsButton').hidden&&$('couponsButton').getClientRects().length"));
   assert(await js(extra,"$('couponsPopover').hidden"));
  }
  await press(id);if(id==='translateButton'&&await js(extra,"$('translateHint').hidden&&$('translatePopover').hidden"))await press(id);
  const control={siteDarkButton:'siteDarkPopover',translateButton:'translatePopover',couponsButton:'couponsPopover',tabSearchButton:'tabSearchInput',historyToolbar:'historySearch',bookmarksToolbar:'bookmarkExplorerView'}[id];
  assert(await js(extra,"document.getElementById('"+control+"')?.getClientRects().length"),id);
  if(id==='couponsButton'){
   const probe=await js(extra,'kinan.couponsProbe()');assert.deepEqual([probe.host,probe.checkout,probe.total,probe.currency],['shop.test',true,499,'SAR']);
   await web.webContents.loadURL(url+'qa-private-tool-2');
   await until('coupons hidden on article',()=>js(extra,"$('couponsButton').hidden&&$('couponsPopover').hidden"));
   continue;
  }
  await js(extra,"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
 }
 assert(await js(extra,"['clipboardButton','siteNoteButton','siteAppButton'].every(id=>document.getElementById(id).hidden)"));
 await open(extra,url+'qa-private-tool-3');await press('splitToolbar');
 assert.equal(await js(extra,'browser.split?.ids?.length'),2);
 web.webContents.session.protocol.unhandle('https');
 const saved=await require('../electron/profile-store.js').loadProfileStoreAsync(path.join(root,'kinan-data.json'),{safeStorage:require('electron').safeStorage,sanitize:false});
 assert(saved.value);assert(!/qa-note-859|qa-private-tool/.test(JSON.stringify(saved.value)));
 assert(await js(a,'kinan.adblockSetEnabled(false)'));
 assert.equal(await js(extra,'kinan.adblockReport().then(s=>s.enabled)'),false,'private windows share temporary choice');
 a.destroy();extra.destroy();await pause(400);
 const fresh=await privateWin(n);await pause(300);assert.equal(await js(fresh,'kinan.adblockReport().then(s=>s.enabled)'),true,'fresh private uses normal default');assert.deepEqual(await js(fresh,'kinan.adblockAllowedSites()'),[]);
 console.log('PASS private choices shared until last close, then reset');
 console.log('PASS add-ons, panels, persistent profile');clearTimeout(deadline);server.close();app.exit(0);
})().catch(e=>{console.error('FAIL',e);app.exit(1)});
