'use strict';
// Floating corners (2026-12-17), real Electron: every floating window follows the main browser's corner setting
// (Customize › Corners, uiPreferences look.radius) on the main window's own scale. For each option, set in the main window
// the way Customize sets it (pref.look.radius, save, applyTheme), with the floating windows open (no restart), the computed
// border-radius of the bar's sheet, its address field, a bar button, a tab tile, the tab hover card, the «…» menu card and
// a tool card equals the main window's matching element (popover shell, address field, toolbar button, tab tile, hover
// card, menu); the page window's corner equals the main window's page card corner (--zen-r-page). Arabic and English.
// FLOAT_CORNERS_SHOTS=<dir> also saves the windows' pictures for the smallest and largest corners.
const {app,BrowserWindow,session,webContents}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-corners-'));
fs.writeFileSync(path.join(directory,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:true,language:'ar',
 uiPreferences:{dashboardLayout:{tabHoverPreview:true,tabPreviewImages:false}}}));
app.setPath('userData',directory);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const {applyFloatingMaterial}=require('../electron/floating/floating-material.js');
const {cornersOf}=require('../electron/floating/floating-corners.js');
const SHOTS=process.env.FLOAT_CORNERS_SHOTS||'';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){try{if(await test())return}catch{}await pause(40)}throw Error('Timeout '+label)}
const js=(win,code)=>win.webContents.executeJavaScript(code,true);
const fileOf=w=>w.webContents.getURL().split('/').pop();
const windowOf=file=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&fileOf(w)===file);
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating corners deadline\n');app.exit(1)},170000);
// The radius a selector computes to (all four corners, so a corner left behind shows), or of a probe element with a class.
const RADIUS=`(sel,pseudo)=>{const n=document.querySelector(sel);if(!n)return null;const c=getComputedStyle(n,pseudo||null);return [c.borderTopLeftRadius,c.borderTopRightRadius,c.borderBottomRightRadius,c.borderBottomLeftRadius].join(' ')}`;
const PROBE=`cls=>{const n=document.createElement('div');n.className=cls;document.body.append(n);const c=getComputedStyle(n),v=[c.borderTopLeftRadius,c.borderTopRightRadius,c.borderBottomRightRadius,c.borderBottomLeftRadius].join(' ');n.remove();return v}`;
const same=px=>[px,px,px,px].join(' ');
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>new Response('<!doctype html><title>'+new URL(request.url).hostname+'</title><body style="background:#eef">'+request.url+'</body>',{headers:{'content-type':'text/html'}}));
 // ---- the window shapes main draws natively (Windows): the region follows the radius it is given, live ----
 {let r=16;const rows=[];const fake={isDestroyed:()=>false,getBounds:()=>({width:200,height:60}),setShape:x=>{rows.splice(0,rows.length,...x)},on(){},removeListener(){},
   setBackgroundColor(){},contentView:{setBackgroundColor(){}},webContents:{on(){},removeListener(){},isDestroyed:()=>false}};
  const dispose=applyFloatingMaterial(fake,{platform:'win32',radius:()=>r});
  const inset=()=>rows[0].x;const soft=inset();r=8;dispose.reshape();const sharp=inset();r=21.6;dispose.reshape();const round=inset();
  assert(sharp<soft&&soft<round,'the click-through region follows the corner: '+[sharp,soft,round]);dispose();
  assert.match(fs.readFileSync(path.join(__dirname,'..','electron','view-layout.js'),'utf8'),/const \{PAGE_RADIUS\}=require\('\.\/floating\/floating-corners\.js'\)/,'the page window corner is the main page card corner (view-layout.js takes PAGE_RADIUS from floating-corners.js)')}

 let normal,bar;
 await until('main window',()=>{normal=windowOf('index.html');return normal&&js(normal,'typeof browser!=="undefined"&&!!browser.activeId')});
 await until('floating bar',()=>{bar=windowOf('floating-bar.html');return bar&&js(bar,'typeof floating!=="undefined"&&!!window.KINAN_FLOAT_TABS')});
 // Two tabs: a tile to measure and one to rest on for the hover card.
 assert.equal(await js(bar,'floating.navigate("https://one.test/a")'),true);
 await until('first page',()=>webContents.getAllWebContents().some(w=>w.getURL()==='https://one.test/a'));
 assert.equal(await js(bar,'floating.action("tab-new",{})'),true);
 assert.equal(await js(bar,'floating.navigate("https://two.test/b")'),true);
 await until('two tiles',async()=>(await js(bar,'document.querySelectorAll("#tabs [data-activate]").length'))===2&&webContents.getAllWebContents().some(w=>w.getURL()==='https://two.test/b'));
 const state=()=>js(bar,'JSON.parse(JSON.stringify(browser))');
 const card=()=>windowOf('floating-tabcard.html'),menu=()=>windowOf('floating-tools.html'),panel=()=>windowOf('floating-history.html');
 async function openCards(){
  if(!card()){const s=await state(),rest=s.tabs.find(t=>t.id!==s.activeId);const box=await js(bar,'(()=>{const r=document.querySelector(\'#tabs [data-activate="'+rest.id+'"]\').getBoundingClientRect();return{x:Math.round(r.left),width:Math.round(r.width),bottom:Math.round(r.bottom)}})()');
   assert.equal(await js(bar,'floating.action("tab-card",'+JSON.stringify({id:rest.id,anchor:box})+')'),true,'the hover card opens');await until('hover card',()=>card()&&js(card(),'!document.getElementById("tabPreview").hidden'))}
  if(!menu()){assert.equal(await js(bar,'floating.action("tools-menu",{ids:["adblock","screenshot","bookmarks"],anchor:{x:40,width:32}})'),true,'the «…» menu opens');await until('menu card',()=>menu()&&js(menu(),'!!document.querySelector(".tool")'))}
 }
 const setCorners=value=>js(normal,`pref.look.radius=${JSON.stringify(value)};save();applyTheme();kex.appearance();true`);
 async function measure(){
  const main=await js(normal,`(()=>{const r=${RADIUS},p=${PROBE};return{address:r('#addressForm'),button:r('.navigation .toolbar-button'),tab:r('#tabs .tab'),
   hoverCard:p('tab-preview'),menu:p('kinan-main-menu'),page:(()=>{const d=document.createElement('div');d.style.borderRadius='var(--zen-r-page)';document.body.append(d);const r=getComputedStyle(d).borderTopLeftRadius;d.remove();return r})(),rk:getComputedStyle(document.body).getPropertyValue('--r-k').trim()}})()`);
  const floating=await js(bar,`(()=>{const r=${RADIUS};return{sheet:r('#sheet'),address:r('#search'),button:r('.caption-controls [data-action="collapse"]'),tool:r('#bar [data-action="downloads"]'),
   tab:r('#tabs .tab'),newTab:r('#newtab'),mark:document.documentElement.dataset.lookRadius+'/'+document.body.dataset.lookRadius}})()`);
  floating.hoverCard=await js(card(),`(${RADIUS})('body','::before')`);
  floating.menu=await js(menu(),`(${RADIUS})('body','::before')`);floating.menuRow=await js(menu(),`(${RADIUS})('.tool')`);
  floating.corners=await js(bar,'JSON.parse(JSON.stringify(pageState.corners||null))');
  return{main,floating};
 }
 async function shoot(tag){
  if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});await pause(250);
  for(const [name,win] of [['bar',bar],['hover-card',card()],['menu',menu()],['history',panel()]]){if(!win)continue;
   const image=await win.webContents.capturePage();fs.writeFileSync(path.join(SHOTS,tag+'-'+name+'.png'),image.toPNG())}
 }
 const report=[];
 for(const language of ['ar','en']){
  if(language==='en'){await js(normal,'kinan.setLanguage("en")');await until('English floating',()=>js(bar,'document.documentElement.dir==="ltr"'))}
  for(const corner of ['sharp','soft','round','sharp']){
   await openCards();
   const before={card:card().id,menu:menu().id,bar:bar.id};
   await setCorners(corner);
   await until('floating windows take '+corner,async()=>(await js(bar,'document.documentElement.dataset.lookRadius'))===corner&&(await js(card(),'document.documentElement.dataset.lookRadius'))===corner&&(await js(menu(),'document.documentElement.dataset.lookRadius'))===corner);
   // Live: the same windows, redrawn (no reload, no new window).
   assert.deepEqual({card:card().id,menu:menu().id,bar:bar.id},before,'the open windows follow the change without reopening');
   const {main,floating}=await measure();report.push({language,corner,main,floating});
   const k={sharp:.5,soft:1,round:1.35}[corner];
   assert.equal(Number(main.rk),k,'main scale '+corner);
   assert.equal(floating.mark,corner+'/'+corner);
   assert.equal(floating.sheet,main.menu,corner+': the bar sheet is the main popover shell');
   assert.equal(floating.address,main.address,corner+': the address field');
   assert.equal(floating.button,main.button,corner+': a bar button');
   assert.equal(floating.tool,main.button,corner+': a tool button');
   assert.equal(floating.tab,main.tab,corner+': a tab tile');
   assert.equal(floating.hoverCard,main.hoverCard,corner+': the tab hover card');
   assert.equal(floating.menu,main.menu,corner+': the «…» menu card');
   assert.equal(floating.menuRow,main.button,corner+': a menu row (the main menu item corner --r-sm)');
   const pictures=corner!=='soft'&&report.filter(x=>x.language===language&&x.corner===corner).length===1;
   if(pictures)await shoot(language+'-'+corner);
   // A tool card (history; the cards replace one another, so it opens after the menu was measured).
   assert.equal(await js(bar,'floating.action("history")'),true);await until('history card',()=>panel()&&!menu()&&js(panel(),'document.documentElement.dataset.lookRadius==="'+corner+'"&&!!document.getElementById("list")'));
   floating.panel=await js(panel(),`(${RADIUS})('body','::before')`);floating.search=await js(panel(),`(${RADIUS})('#query')`);
   assert.equal(floating.panel,main.menu,corner+': a tool card');assert.equal(floating.search,main.address,corner+': a card\'s search field is an address field');
   assert.equal(floating.corners.name,corner);assert.equal(floating.corners.page+'px',main.page,corner+': the page window corner is the main page card corner');
   const c=cornersOf(corner);assert.equal(same(c.sheet+'px'),floating.sheet,corner+': the bar region radius is the sheet corner');
   assert.equal(same(c.hoverCard+'px'),floating.hoverCard,corner+': the hover card region radius');
   if(pictures)await shoot(language+'-'+corner);
   await js(bar,'void floating.action("history-close")').catch(()=>{});if(panel())panel().close();await until('history closed',()=>!panel());
  }
 }
 fs.writeSync(1,report.map(x=>x.language+' '+x.corner+' main '+JSON.stringify(x.main)+'\n   floating '+JSON.stringify(x.floating)).join('\n')+'\n');
 fs.writeSync(1,'PASS floating corners: sheet, address field, buttons, tab tiles, hover card, menu and tool cards follow the corner setting live (ar, en)\n');
 clearTimeout(deadline);app.exit(0);
}catch(error){fs.writeSync(2,'FAIL '+(error?.stack||error)+'\n');app.exit(1)}})();
