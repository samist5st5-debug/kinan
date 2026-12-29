'use strict';
// Real Electron IPC/layout checks. Synthetic pages, temporary profile, no external network or Windows claims.
const {app,BrowserWindow,session,webContents}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-runtime-'));
fs.writeFileSync(path.join(temporary,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:true}));
app.setPath('userData',temporary);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){try{if(await test())return}catch{}await pause(30)}throw Error('Timeout '+label)}
const js=(win,code)=>win.webContents.executeJavaScript(code,true);
const isBar=w=>w.webContents.getURL().endsWith('/electron/floating/floating-bar.html');
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating runtime deadline\n');app.exit(1)},80000);
(async()=>{try{
 await app.whenReady();await session.defaultSession.protocol.handle('https',()=>new Response('<!doctype html><title>Floating fixture</title><a href="file:///etc/passwd">blocked</a><p>Safe fixture</p>',{headers:{'content-type':'text/html'}}));
 let normal;await until('normal shell',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&js(normal,'typeof browser!=="undefined"&&!!browser.activeId')});
 await until('saved flag restores card before any toggle',()=>BrowserWindow.getAllWindows().some(isBar));
 assert.equal(await js(normal,'kinan.floatingToggle()'),true);
 assert.equal(await js(normal,'kinan.floatingToggle(true)'),true);let bar;await until('surface bar ready',()=>{bar=BrowserWindow.getAllWindows().find(isBar);return bar&&js(bar,'typeof floating!=="undefined"&&!!document.querySelector("#search svg")')});
 assert.match(await js(bar,'document.querySelector("#q").placeholder'),/جوجل/);
 const resizeChrome=async width=>{
  bar.setBounds({x:0,y:0,width,height:86});
  // Windows rounds the native bounds and renderer viewport independently at fractional DPI.
  await until('renderer resized to '+width,async()=>Math.abs(await js(bar,'innerWidth')-width)<=2);
 };
 for(const width of [1040,800,380]){await resizeChrome(width);const layout=await js(bar,`(()=>{const q=document.querySelector('#search').getBoundingClientRect();return [...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect(),p=b.parentElement.getBoundingClientRect();return r.x>=p.x&&r.right<=p.right&&r.y>=p.y&&r.bottom<=p.bottom}).map(b=>{const r=b.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {action:b.dataset.action||'submit',works:hit===b||b.contains(hit),overlap:b.closest('#search')?false:r.x<q.right&&r.right>q.x&&r.y<q.bottom&&r.bottom>q.y}})})()`);assert(layout.every(b=>b.works&&!b.overlap),JSON.stringify(layout));}
 await resizeChrome(1040);
 const chromeLayout=()=>js(bar,'('+function(){
  const rect=selector=>document.querySelector(selector).getBoundingClientRect();
  const order=(selector,rtl)=>[...document.querySelectorAll(selector)].sort((a,b)=>
   (a.getBoundingClientRect().left-b.getBoundingClientRect().left)*(rtl?-1:1)).map(b=>b.dataset.action);
  const rtl=document.documentElement.dir==='rtl',tools=rect('.tools'),address=rect('#search'),nav=rect('.navigation'),
    controls=rect('.caption-controls'),strip=rect('.tabstrip'),more=rect('.tools .more');
  // At fractional Windows scaling, rectangles that share an edge can differ by a fraction of a CSS pixel.
  const overlap=rtl?controls.right-strip.left:strip.right-controls.left;
  const caption=rect('.caption-controls [data-action="close"]');
  const outer=[...document.querySelectorAll('.tools button:not([hidden])')].at(-1).getBoundingClientRect();
  const aligned=Math.abs(rtl?caption.left-outer.left:caption.right-outer.right)<=.25;
  const bare=[...document.querySelectorAll('.tools button:not([hidden]),.navigation button')].every(button=>{
   const css=getComputedStyle(button);return button.matches(':hover')||(css.borderTopWidth==='0px'&&css.backgroundColor==='rgba(0, 0, 0, 0)');
  });
  return {bare,aligned,sameSize:Math.abs(caption.width-outer.width)<=.25&&Math.abs(caption.height-outer.height)<=.25,
   controls:order('.caption-controls button',!rtl),nav:order('.navigation button',rtl),
   separate:overlap<=.25,
   lower:rtl?nav.left>=address.right&&tools.right<=address.left:nav.right<=address.left&&tools.left>=address.right,
   lastTool:more.width===0||([...document.querySelectorAll('.tools button:not([hidden])')].at(-1)?.classList.contains('more')&&more.left>=tools.left&&more.right<=tools.right),
   glass:getComputedStyle(document.querySelector('#sheet')).backdropFilter.includes('blur(')&&!document.getElementById('grip')};
 }+')()');
 const assertChrome=async()=>assert.deepEqual(await chromeLayout(),{
  controls:['close','collapse','fullscreen'],nav:['back','forward','reload','home'],
  bare:true,aligned:true,sameSize:true,separate:true,lower:true,lastTool:true,glass:true
 });
 await assertChrome();
 await resizeChrome(480);await assertChrome();
 await resizeChrome(1040);

 if(process.env.KINAN_FLOATING_SCREENSHOT)fs.writeFileSync(process.env.KINAN_FLOATING_SCREENSHOT,(await bar.webContents.capturePage()).toPNG());
 const impostor=new BrowserWindow({show:false,webPreferences:{preload:path.resolve(__dirname,'../electron/floating/floating-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
 await impostor.loadFile(path.resolve(__dirname,'../electron/floating/floating-bar.html'));
 assert.match(await js(impostor,'floating.action("downloads").then(()=>"unexpected",e=>e.message)'),/Unauthorized UI sender/);impostor.destroy();
 assert.equal(await js(bar,'floating.navigate("https://fixture.test/one")'),true);let page;await until('floating page',()=>{page=webContents.getAllWebContents().find(w=>w.getURL()==='https://fixture.test/one');return page});
 assert.equal(await page.executeJavaScript('typeof kinan'), 'undefined');assert.equal(page.getLastWebPreferences().sandbox,true);assert.equal(bar.webContents.getLastWebPreferences().sandbox,true);
 assert.equal(await js(bar,'floating.navigate("file:///etc/passwd")'),false);assert.equal(page.getURL(),'https://fixture.test/one');
 assert.equal(await js(bar,'floating.navigate("example.com")'),true);assert.equal(page.getURL(),'https://example.com/');
 assert.equal(await js(bar,'floating.navigate("words to search")'),true);assert.equal(page.getURL(),'https://www.google.com/search?q=words%20to%20search');
 assert.equal(await js(bar,'floating.close()'),true);assert(bar.isVisible());await until("collapsed toolbar state delivered",async()=>await js(bar,'document.querySelector("[data-action=collapse]").getAttribute("aria-expanded")')==="false");
 const appearance=()=>js(bar,'({bg:getComputedStyle(document.querySelector("#sheet")).background,color:getComputedStyle(document.querySelector("#browserChrome [data-action=close] svg")).color,radius:getComputedStyle(document.querySelector("#sheet")).borderRadius})');const original=await appearance();assert.equal(original.color,'rgb(23, 27, 34)');assert.equal(original.radius,'16px'); // the corner setting's default (soft): the main popover shell --r-lg (floating-corners-runtime.js checks every option)
 await js(normal,'kinan.setLanguage("en")');await until('English floating',()=>js(bar,'document.documentElement.lang==="en"&&document.documentElement.dir==="ltr"'));assert.deepEqual(await appearance(),original);
 await resizeChrome(320);
 await until('compact toolbar repainted',()=>js(bar,'document.querySelectorAll(".tools button:not([hidden])").length===1'));
 await assertChrome();
 await resizeChrome(1040);
 for(const theme of ['soft','midnight','system']){await js(normal,'pref.theme='+JSON.stringify(theme)+';applyTheme()');assert.deepEqual(await appearance(),original)}
 const count=BrowserWindow.getAllWindows().length;await js(normal,'kinan.floatingToggle(true)');assert.equal(BrowserWindow.getAllWindows().length,count);
 // Toolbar routing from the dedicated preload works while ordinary site content has no privileged bridge.
 assert.equal(await js(bar,'floating.action("downloads")'),true);
 assert.equal(await js(normal,'kinan.floatingToggle(false)'),true);await until('disabled destroys page + chrome',()=>bar.isDestroyed()&&page.isDestroyed());
 assert.equal(BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&isBar(w)).length,0);
 assert.equal(await js(normal,'kinan.floatingToggle(true)'),true);await until('restart creates one bar',()=>BrowserWindow.getAllWindows().filter(isBar).length===1);
 const enabledBar=BrowserWindow.getAllWindows().find(isBar);assert.notEqual(enabledBar.id,bar.id);await js(normal,'kinan.floatingToggle(false)');
 fs.writeSync(1,'PASS floating Electron: actual guarded IPC, search/domain URLs, safe page sandbox, file rejection, collapse vs disable, saved startup, restart/no duplicate, clear pill surface, AR/EN and hit testing at 1040/800/380px\n');
 clearTimeout(deadline);app.exit(0);
}catch(error){fs.writeSync(2,'FAIL floating runtime '+error.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
