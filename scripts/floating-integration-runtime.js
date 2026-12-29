'use strict';
// Owner report 2026-12-16 (Windows 11): every tool in the floating bar works in the floating window, pressed with real
// mouse input (sendInputEvent on the bar), not only through floating.action: the ad blocker, video skip and screenshot
// open their cards, bookmarks drops its list (a row opens in the floating window), the site button opens site settings
// (permissions saved, zoom applied to the floating page), reader mode stays in the floating window and toggles back,
// «…» is the last button of the tools, private/settings open in a main window with the floating page moved out of the
// way, the VPN toggles, and no window gets a system backdrop (Acrylic squared the corners on Windows).
// KINAN_FLOAT_SHOTS=<folder> also saves capturePage pictures of the bar and the cards (composited over a light desktop).
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-integration-'));
fs.writeFileSync(path.join(directory,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:true,vpnSelection:'kinan',language:process.env.KINAN_FLOAT_LANG==='en'?'en':'ar',
 bookmarks:[{url:'https://news.fixture.test/article',title:'Fixture article',folderId:null,addedAt:1},{url:'https://shop.fixture.test/',title:'Fixture shop',folderId:'f1',addedAt:2}],bookmarkFolders:[{id:'f1',name:'Work',parentId:null}],
 uiPreferences:{dashboardLayout:{toolbarItems:['adblock','private','vpn','videoSkip','screenshot','settings','bookmarks']}}}));
app.setPath('userData',directory);app.setPath('downloads',directory);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
// No window may get a system backdrop (Acrylic): it is drawn over the whole rectangle on Windows 11.
const materials=[];const realMaterial=BrowserWindow.prototype.setBackgroundMaterial;
BrowserWindow.prototype.setBackgroundMaterial=function(value){materials.push(value);return realMaterial?.call(this,value)};
let vpnOn=false;
require('../electron/vpn/browser-vpn.js').createBrowserVpn=()=>({state:()=>({status:vpnOn?'connected':'disconnected',available:true,verified:vpnOn}),active:()=>vpnOn,applySession:async()=>{},applyContents:()=>{},credentialsFor:()=>null,tunnelExited(){},healthCheck:()=>({ok:true}),async connect(){vpnOn=true;return{ok:true}},async disconnect(){vpnOn=false;return{ok:true}}});
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=(w,code)=>w.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout '+label)}
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating integration deadline\n');app.exit(1)},150000);
const PARAS=Array.from({length:14},(_,i)=>'<p>Paragraph '+(i+1)+' of the fixture article. KINAN reads this long text in its reader view, which needs a real article with many sentences, so this line goes on for a while to look like a story worth reading in full.</p>').join('');
const ARTICLE='<!doctype html><html lang="en"><head><title>Fixture article</title></head><body><header><nav><a href="/">Home</a></nav></header><main><article><h1>Floating reader fixture</h1>'+PARAS+'</article></main><footer>Footer</footer></body></html>';
const shotsDir=process.env.KINAN_FLOAT_SHOTS||'';
// A transparent window captured alone has no backdrop: it is drawn over a light grey desktop so a square behind the
// rounded corners would show (the owner's Windows report), then saved as PNG.
async function shot(win,name){
 if(!shotsDir)return;fs.mkdirSync(shotsDir,{recursive:true});
 const image=await (win.webContents||win).capturePage();const {width,height}=image.getSize();if(!width||!height)return;
 const html='<body style="margin:0;background:#dfe3e8"><canvas id=c width='+(width+24)+' height='+(height+24)+'></canvas><script>const i=new Image();i.onload=()=>{const c=document.getElementById("c").getContext("2d");c.fillStyle="#dfe3e8";c.fillRect(0,0,'+(width+24)+','+(height+24)+');c.drawImage(i,12,12,'+width+','+height+');document.title="done"};i.src="'+image.toDataURL()+'"</script></body>';
 const w=new BrowserWindow({show:false,width:width+24,height:height+24,webPreferences:{offscreen:false}});await w.loadURL('data:text/html,'+encodeURIComponent(html));
 await until('composite',()=>w.webContents.getTitle()==='done');const out=await w.webContents.executeJavaScript('document.getElementById("c").toDataURL("image/png")');
 fs.writeFileSync(path.join(shotsDir,name+'.png'),Buffer.from(out.split(',')[1],'base64'));w.destroy();
}
async function fitTestBar(bar,width){
 // On Windows, transparent native bounds and the renderer can update at different
 // times after a card closes. Reissue the test-only resize and check both widths.
 let native=0,inner=0;
 for(let i=0;i<4;i++){
  bar.setBounds({...bar.getBounds(),width});
  for(let j=0;j<12;j++){
   await pause(65);
   native=bar.getContentBounds().width;inner=await js(bar,'innerWidth');
   if(Math.abs(native-width)<=1&&Math.abs(inner-width)<=1)return;
  }
 }
 assert.fail('Test bar width '+width+' not reached (native '+native+', renderer '+inner+')');
}
async function click(win,selector){
 const box=await js(win,'(()=>{const n=document.querySelector('+JSON.stringify(selector)+');if(!n||n.hidden||!n.getClientRects().length)return null;const r=n.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()');
 assert(box,'visible control '+selector);
 win.webContents.sendInputEvent({type:'mouseMove',x:box.x,y:box.y});
 win.webContents.sendInputEvent({type:'mouseDown',x:box.x,y:box.y,button:'left',clickCount:1});
 win.webContents.sendInputEvent({type:'mouseUp',x:box.x,y:box.y,button:'left',clickCount:1});
}
// A tool is pressed on the bar when it is shown there, else from the «…» menu (a real click on its row).
async function tool(bar,id){
 if(await js(bar,'(()=>{const b=document.querySelector(".tools [data-action=\\"'+id+'\\"]");return !!b&&!b.hidden&&b.getClientRects().length>0})()'))return click(bar,'.tools [data-action="'+id+'"]');
 await click(bar,'.tools .more');let menu;await until('«…» menu for '+id,()=>{menu=surface('floating-tools.html');return menu&&js(menu,'!!document.querySelector(".tool[data-id=\\"'+id+'\\"]")')});
 await click(menu,'.tool[data-id="'+id+'"]');
}
const surface=file=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/electron/floating/'+file));
async function card(file){let w;await until(file,()=>{w=surface(file);return w&&js(w,'typeof floating!=="undefined"&&document.querySelectorAll("#list > *").length>0')});await pause(150);return w}
async function closeCard(w){void js(w,'void floating.action("panel-close")').catch(()=>{});await until('card closed',()=>w.isDestroyed())}
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>new Response(request.url.includes('news.fixture')?ARTICLE:'<!doctype html><title>Fixture shop</title><h1>Shop</h1>',{headers:{'content-type':'text/html'}}));
 let normal,bar;
 await until('normal',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&js(normal,'typeof kinan!=="undefined"&&kinan.state().then(s=>s.activeId)')});
 await until('bar',()=>{bar=surface('floating-bar.html');return bar&&js(bar,'typeof floating!=="undefined"')});
 await fitTestBar(bar,1040);
 const results=[];
 // 1. «…» is the last button of the tools group, after downloads and history.
 await until('overflow',()=>js(bar,'!document.querySelector(".tools .more").hidden'));
 const order=await js(bar,'[...document.querySelector(".tools").children].filter(b=>!b.hidden).map(b=>b.dataset.action||"more")');
 assert.equal(order.at(-1),'more','«…» is last');assert.deepEqual(order.slice(-3),['downloads','history','more']);results.push('«…» last');
 assert.equal(await js(bar,'document.documentElement.dataset.material'),'none','no system material');
 // 2. Load the article in the floating window.
 assert.equal(await js(bar,'floating.navigate("https://news.fixture.test/article")'),true);
 let page;await until('floating page',()=>{page=webContents.getAllWebContents().find(w=>w.getURL()==='https://news.fixture.test/article');return page&&!page.isLoading()});
 const tabsBefore=(await js(normal,'kinan.state()')).tabs.length;
 // 3. Reader mode in the floating window (real click), and back.
 await until('reader offered',()=>js(bar,'!document.querySelector("[data-action=reader]").hidden'),20000);
 await click(bar,'[data-action="reader"]');
 await until('reader view in floating',()=>page.getURL().startsWith('data:text/html'));
 await until('reader pressed',()=>js(bar,'document.querySelector("[data-action=reader]").getAttribute("aria-pressed")==="true"'),8000);
 assert.equal(await js(bar,'document.getElementById("q").value'),'https://news.fixture.test/article','the bar keeps the article address');
 assert.equal((await js(normal,'kinan.state()')).tabs.length,tabsBefore,'no main-window tab opened for reader mode');
 assert(await page.executeJavaScript('document.body.innerText.includes("Paragraph 3")'),'the article is shown in the reader page');
 const pageWindow=BrowserWindow.getAllWindows().find(w=>w.contentView?.children?.some(v=>v.webContents===page));
 await pause(300);await shot(page,'reader-floating-page');await shot(bar,'reader-floating-bar');
 await click(bar,'[data-action="reader"]');await until('reader left',()=>page.getURL()==='https://news.fixture.test/article'&&!page.isLoading());
 results.push('reader in floating + back');
 async function checkPanel(win,name){
  const b=bar.getBounds(),p=pageWindow.getBounds(),w=win.getBounds();
  const center=await js(bar,`(()=>{let n=document.querySelector('[data-action="${name}"]');if(n.hidden)n=document.querySelector('.more');const r=n.getBoundingClientRect();return r.left+r.width/2})()`);
  const detail=JSON.stringify({name,b,p,w,center});
  assert(Math.abs(b.x-p.x)<=1&&Math.abs(b.width-p.width)<=1,detail);
  assert(w.x>=p.x-1&&w.x+w.width<=p.x+p.width+1&&w.y>=p.y-1&&w.y+w.height<=p.y+p.height+1,detail);
  assert(w.x<=b.x+center&&w.x+w.width>=b.x+center,detail);
 }
 await tool(bar,'downloads');
 await until('downloads visible',()=>surface('floating-downloads.html')?.isVisible());
 const dl=surface('floating-downloads.html');await pause(200);await checkPanel(dl,'downloads');
 dl.close();await until('downloads closed',()=>dl.isDestroyed());
 results.push('downloads inside page under its button');
 // 4. The bar itself.
 await shot(bar,'floating-bar');
 // 5. Ad blocker: the button opens the block report; its switch is the shared ad blocker.
 await tool(bar,'adblock');let report=await card('floating-adblock.html');
 await shot(report,'adblock-card');
 const before=(await js(normal,'kinan.adblockStatus()')).enabled;
 await click(report,'.row.has-switch input');await until('adblock toggled',async()=>(await js(normal,'kinan.adblockStatus()')).enabled===!before);
 await click(report,'.row.has-switch input');await until('adblock back',async()=>(await js(normal,'kinan.adblockStatus()')).enabled===before);
 await closeCard(report);results.push('adblock card + switch');
 // 6. Video skip card and its switch.
 await tool(bar,'video-skip');const skip=await card('floating-video-skip.html');
 const vs=(await js(normal,'kinan.videoSkipSettings()')).enabled;await click(skip,'.row.has-switch input');await until('video skip toggled',async()=>(await js(normal,'kinan.videoSkipSettings()')).enabled===!vs);
 await click(skip,'.row.has-switch input');await until('video skip back',async()=>(await js(normal,'kinan.videoSkipSettings()')).enabled===vs);await closeCard(skip);results.push('video-skip card + switch');
 // 7. VPN toggles from its button (fixture tunnel).
 await tool(bar,'vpn');await until('vpn on',()=>vpnOn);await tool(bar,'vpn');await until('vpn off',()=>!vpnOn);results.push('vpn toggle');
 // 8. Screenshot card: the visible part of the floating page goes to the clipboard (the capture preference: copy and save).
 await tool(bar,'screenshot');const capture=await card('floating-screenshot.html');await checkPanel(capture,'screenshot');await shot(capture,'screenshot-card');
 assert.equal(await js(capture,'document.querySelectorAll(".row.mode").length'),3,'region, visible, full page');
 await click(capture,'.row.mode:nth-child(2)');let toastText='';await until('capture reported',async()=>{toastText=await js(bar,'document.getElementById("status").textContent');return !!toastText},10000);const I18N=require('../ui/i18n.js'),lang=process.env.KINAN_FLOAT_LANG==='en'?'en':'ar';
 assert(['screenshotToastCopiedSaved','screenshotToastCopied','screenshotToastSaved'].map(k=>I18N.t(lang,k)).includes(toastText),'the bar reports the capture: '+toastText);results.push('screenshot visible → copied/saved ('+toastText+')');
 // 9. Site settings from the button in the address field.
 await until('site button',()=>js(bar,'!document.getElementById("siteInfo").hidden'));
 await click(bar,'#siteInfo');const site=await card('floating-site.html');await shot(site,'site-settings');
 assert.match(await js(site,'document.getElementById("title").textContent'),/news\.fixture\.test/);
 await click(site,'[data-permission="notifications"][data-value="block"]');
 await until('permission saved',async()=>(await js(normal,'kinan.sitePermissionGet("https://news.fixture.test/article")'))?.notifications==='block');
 const mainZoom=require('../electron/browser-zoom.js'),beforeZoom=mainZoom.level();
 const sameSite=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 await sameSite.loadURL('https://news.fixture.test/article');
 const peerZoom=sameSite.webContents.getZoomFactor();
 const effectiveZoom=async()=>page.getZoomFactor()*Number(await page.executeJavaScript('getComputedStyle(document.documentElement).zoom'));
 const zoom0=await effectiveZoom();await click(site,'.zoom [data-zoom="1"]');await until('zoom in applied',async()=>Math.abs(await effectiveZoom()-zoom0*1.1)<.01);
 await pause(200);
 assert.equal(sameSite.webContents.getZoomFactor(),peerZoom,'same host stays at its own zoom');
 sameSite.webContents.setZoomFactor(1.25);
 await pause(250);
 assert(Math.abs(await effectiveZoom()-1.1)<.01,'main host zoom leaves floating page unchanged');
 sameSite.webContents.setZoomFactor(peerZoom);
 sameSite.destroy();
 assert.equal(mainZoom.level(),beforeZoom,'floating zoom leaves the browser level unchanged');
 await click(site,'.zoom [data-zoom="0"]');await until('zoom reset',async()=>Math.abs(await effectiveZoom()-1)<.01);
 await closeCard(site);
 page.sendInputEvent({type:'keyDown',keyCode:'=',modifiers:['control']});
 page.sendInputEvent({type:'keyUp',keyCode:'=',modifiers:['control']});
 await until('Ctrl +',async()=>Math.abs(await effectiveZoom()-1.1)<.01);
 page.sendInputEvent({type:'mouseWheel',x:40,y:50,deltaY:-120,modifiers:['control']});
 await until('Ctrl wheel',async()=>Math.abs(await effectiveZoom()-1)<.01);
 assert.equal(mainZoom.level(),beforeZoom);
 results.push('site settings + isolated zoom + Ctrl keys/wheel');
 // 10. Bookmarks drop down; a row opens in the floating window.
 await tool(bar,'bookmarks');let marks=await card('floating-bookmarks.html');await shot(marks,'bookmarks-dropdown');
 const rows=await js(marks,'[...document.querySelectorAll(".row.site b")].map(b=>b.textContent)');assert(rows.includes('Fixture article')&&rows.includes('Fixture shop'),'bookmarks listed');
 assert(await js(marks,'[...document.querySelectorAll(".section")].some(s=>s.textContent==="Work")'),'folder heading');
 await click(marks,'.row.site[title="https://shop.fixture.test/"]');await until('opened in floating',()=>page.getURL()==='https://shop.fixture.test/');
 // (the list leaves first: close motion, floating-surfaces.js leave, --t-fast)
 await until('list closes',()=>marks.isDestroyed()||!marks.isVisible());results.push('bookmarks dropdown opens in floating');
 // 11. Star: adds then removes the current page.
 const starCount=async()=>(await js(normal,'kinan.state()')).bookmarks.filter(b=>b.url==='https://shop.fixture.test/').length;
 await click(bar,'[data-action="bookmark"]');await until('unstarred',async()=>await starCount()===0);await click(bar,'[data-action="bookmark"]');await until('starred',async()=>await starCount()===1);results.push('star add/remove');
 // 12. «…» menu screenshot (with a narrower bar so some tools overflow).
 await fitTestBar(bar,900);await until('overflow narrow',()=>js(bar,'!document.querySelector(".tools .more").hidden'));await pause(200);
 await click(bar,'.tools .more');let menu;await until('menu',()=>{menu=surface('floating-tools.html');return menu&&js(menu,'document.querySelectorAll(".tool").length>0')});await pause(150);await shot(menu,'more-menu');
 void js(menu,'void floating.action("tools-close")').catch(()=>{});await until('menu closed',()=>menu.isDestroyed());await fitTestBar(bar,1040);await pause(250);
 // 13. Private window and Settings open in a main window, and the floating page steps out of the way.
 const mains=()=>BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/ui/index.html')).length;
 const n=mains();await tool(bar,'private');await until('private window',()=>mains()===n+1);
 await until('page collapsed',()=>!pageWindow.isVisible());results.push('private window (main) + page collapsed');
 assert.deepEqual(materials,[],'no setBackgroundMaterial call');
 fs.writeSync(1,'PASS floating integration Electron (real clicks): '+results.join('; ')+'; no system backdrop. Windows drag regions, DWM and real VPN not exercised.\n');
 clearTimeout(deadline);app.exit(0);
}catch(error){fs.writeSync(2,'FAIL floating integration '+error.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
