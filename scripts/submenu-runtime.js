'use strict';
// Live check of the cascading submenus in the tab menu (ui/menu-submenu.js) with real mouse and key input on the
// shell, in Arabic and English: hover opens beside the menu (left in Arabic, right in English) and flips at the
// screen edge, another row closes it, arrow keys and Enter enter and leave it, a row in it runs the original
// action, and closing the menu (or a press outside) closes it. Run: npm run check:submenu
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-submenu-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
// Menus pop in (a short slide and scale), so a row is aimed at once the menu and submenu have settled.
const settled=()=>js('Promise.all(document.getAnimations().filter(a=>a.effect?.target?.closest?.("#tabContext,#kxSubmenu")&&Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{}))).then(()=>true)');
const center=async sel=>{await settled();return js('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()')};
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});
const key=k=>win.webContents.sendInputEvent({type:'keyDown',keyCode:k});
const click=p=>{win.webContents.sendInputEvent({type:'mouseDown',x:p.x,y:p.y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x:p.x,y:p.y,button:'left',clickCount:1})};
const panelOpen=()=>js('!!document.getElementById("kxSubmenu")&&!document.getElementById("kxSubmenu").hidden');
const geometry=()=>js('(()=>{const m=document.getElementById("tabContext").getBoundingClientRect(),p=document.getElementById("kxSubmenu").getBoundingClientRect();return{mL:m.left,mR:m.right,pL:p.left,pR:p.right,inside:document.getElementById("tabContext").contains(document.getElementById("kxSubmenu"))}})()');
const deadline=setTimeout(()=>{console.error('FAIL submenu deadline');app.exit(1)},150000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('kinan.state().then(s=>Promise.all(s.tabs.slice(1).map(t=>kinan.closeTab(t.id))))');await pause(300);
  await js('kinan.newTab("kinan://home")');await until('two tabs',()=>js('browser.tabs.length===2'));
  const width=await js('innerWidth'),inward=lang==='ar'?'Left':'Right',outward=lang==='ar'?'Right':'Left';
  // Menu in the middle: the submenu opens on the reading side's far end.
  await js('showTabContext(browser.activeId,'+Math.round(width/2-150)+',80)');await until('menu',()=>js('!document.getElementById("tabContext").hidden'));
  assert.equal(await js('document.querySelectorAll("#tabContext details").length'),0,'no click-to-open groups');
  const labels=await js('[...document.querySelectorAll("#tabContext .kx-cascade-trigger")].map(b=>b.textContent.trim())');
  assert.deepEqual(labels.length,2,'tab groups and close-more are submenu rows: '+labels);
  const trigger='#tabContext .kx-cascade-trigger';
  const t=await center(trigger);move({x:t.x+30,y:t.y});await pause(40);move(t);
  assert.equal(await panelOpen(),false,'hover does not open at once');
  await until('hover opens the submenu',panelOpen,2000);
  let g=await geometry();
  assert(!g.inside,'the submenu floats outside the menu element');
  if(lang==='ar')assert(g.pR<=g.mL+1,'Arabic: submenu on the left '+JSON.stringify(g));else assert(g.pL>=g.mR-1,'English: submenu on the right '+JSON.stringify(g));
  assert.equal(await js('document.querySelector('+JSON.stringify(trigger)+').getAttribute("aria-expanded")'),'true');
  assert(await js('hasOpenOverlay()'),'the shell stays raised');
  // Into the panel: still open. Another row of the menu: closes.
  move(await center('#kxSubmenu button'));await pause(400);assert(await panelOpen(),'moving into the submenu keeps it open');
  move(await center('#tabContext [data-tab-action="reload"]'));await until('another row closes it',async()=>!(await panelOpen()),2000);
  // The second submenu row: hover switches to it.
  const second='#tabContext .kx-cascade:last-of-type .kx-cascade-trigger';
  move(await center(trigger));await until('first open',panelOpen,2000);
  move(await center(second));await until('switches submenus',()=>js('document.querySelector('+JSON.stringify(second)+').getAttribute("aria-expanded")==="true"'),2000);
  assert.equal(await js('document.querySelector('+JSON.stringify(trigger)+').getAttribute("aria-expanded")'),'false');
  // Keys: in (arrow toward the submenu / Enter), down, out (opposite arrow), Escape leaves the menu open.
  await js('KINAN_SUBMENU.close();document.querySelector('+JSON.stringify(second)+').focus()');
  key(inward);await until('arrow key opens and focuses',()=>js('!!document.activeElement.closest("#kxSubmenu")'),2000);
  key('Down');await pause(100);assert(await js('document.activeElement===document.querySelectorAll("#kxSubmenu button")[1]'),'down arrow moves in the submenu');
  key(outward);await until('opposite arrow returns',()=>js('document.activeElement.classList.contains("kx-cascade-trigger")'),2000);
  assert.equal(await panelOpen(),false);assert(await js('!document.getElementById("tabContext").hidden'),'the menu stays open');
  key('Return');await until('Enter opens',panelOpen,2000);
  key('Escape');await until('Escape closes the submenu only',async()=>!(await panelOpen())&&await js('!document.getElementById("tabContext").hidden'),2000);
  // A press outside closes both.
  move(await center(trigger));await until('reopen',panelOpen,2000);
  click({x:lang==='ar'?20:width-20,y:500});await until('outside press closes both',async()=>!(await panelOpen())&&await js('document.getElementById("tabContext").hidden'),2000);
  // A row in the submenu runs the original: «Close other tabs» leaves one tab.
  await js('showTabContext(browser.activeId,'+Math.round(width/2-150)+',80)');await until('menu again',()=>js('!document.getElementById("tabContext").hidden'));
  move(await center(second));await until('close-more open',panelOpen,2000);
  click(await center('#kxSubmenu [data-tab-action="close-others"]'));
  await until('close others ran',()=>js('browser.tabs.length===1'),5000);
  assert(await js('document.getElementById("tabContext").hidden&&document.getElementById("kxSubmenu").hidden'),'menu and submenu closed');
  // Flip: a menu at the reading side's far edge opens its submenu on the other side.
  await js('kinan.newTab("kinan://home")');await until('two tabs again',()=>js('browser.tabs.length===2'));
  await js('showTabContext(browser.activeId,'+(lang==='ar'?8:width)+',80)');await until('edge menu',()=>js('!document.getElementById("tabContext").hidden'));
  move(await center(trigger));await until('edge submenu',panelOpen,2000);g=await geometry();
  if(lang==='ar')assert(g.pL>=g.mR-1,'Arabic flips right at the left edge '+JSON.stringify(g));else assert(g.pR<=g.mL+1,'English flips left at the right edge '+JSON.stringify(g));
  await js('closeTabContext()');assert.equal(await panelOpen(),false,'closing the menu closes the submenu');
  console.log('submenu '+lang+' ok');
 }
 console.log('submenu runtime passed');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e);app.exit(1)}})();
