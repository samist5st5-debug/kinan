'use strict';
// Live check (Electron): Escape only closes the topmost open layer of the shell and never opens anything (owner
// 2026-12-06: Escape on Home sometimes opened the Customize window, and with another popup open it opened Customize
// instead of only closing that popup). Real key presses (sendInputEvent) on Home, Arabic and English:
//  - nothing open: Escape (focus on the page body, the Home search, Home's own customize button) opens nothing;
//  - each popup / menu / dialog open: one Escape closes it, opens nothing else, and Customize stays closed;
//  - Customize open on a section: Escape goes back to its list, a second Escape closes it; it never reopens.
// Run: npm run check:esc-top-layer
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-esc-layer-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
async function esc(){win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await pause(20);win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await pause(450)}
// Every layer that can be open, by name: the hasOpenOverlay list, the dialog root, the confirm root and Customize.
const LAYERS=`(()=>{const v=id=>{const e=document.getElementById(id);return !!e&&!e.hidden&&e.getClientRects().length>0};
 const out=['menu','tabContext','bookmarkBarMenu','toolbarMoreMenu','tabOverflowMenu','homeAddMenu','downloadsPopover','siteInfoPopover','adBlockPopover','videoSkipPopover','screenshotPopover','homeSuggest','notesMenu'].filter(v);
 if(document.querySelector('#customizeModal .kx-studio')||activeModal==='kinan-customize')out.push('customize');
 else if(activeModal)out.push('modal:'+activeModal);
 if(document.getElementById('confirmRoot')?.firstChild)out.push('confirm');
 if([...document.querySelectorAll('.hn-menu,.sticky-menu,[data-notes-menu]')].some(e=>!e.hidden&&e.getClientRects().length))out.push('notes-menu');
 return out})()`;
const layers=()=>js(LAYERS);
async function closeAll(){for(let i=0;i<4&&(await layers()).length;i++){await js(`(()=>{try{closeAllPopups(true)}catch{};try{if(activeModal)closeDialog?.()}catch{};return 1})()`);await pause(200)}}
app.whenReady().then(async()=>{try{
 await until('window',()=>(win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'))),20000);
 win.setBounds({x:0,y:0,width:1280,height:800});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'"),30000);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");await pause(800);
 check(await js('homeActive()'),'Home is the current page');
 for(const lang of ['ar','en']){
  await js(`(()=>{setLanguage('${lang}');return 1})()`);await pause(600);await closeAll();
  const tag=lang;
  // --- nothing open (also right after Customize was opened on a section and closed by its own close)
  await js("kex.openCustomize('colors')");await pause(400);await js('closeDialog()');await pause(300);
  for(const [where,focus] of [['body',"document.activeElement?.blur();document.body.focus()"],['home search',"$('query')?.focus()"],['customize button',"$('homeCustomizeFloating')?.focus()"],['notes button',"$('homeNotesFloating')?.focus()"]]){
   await js(`(()=>{${focus};return 1})()`);await pause(100);
   for(let i=0;i<3;i++){await esc();const l=await layers();check(!l.length,`${tag} nothing open, focus on ${where}: Escape ${i+1} opens nothing (${l.join(',')||'none'})`)}
  }
  // --- one layer open: one Escape closes it alone
  const openers=[
   ['main menu',"$('mainmenu').click()"],
   ['toolbar more',"openToolbarMore()"],
   ['tab search',"openTabOverflow()"],
   ['Home add menu',"openHomeAddMenu()"],
   ['downloads',"openDownloadsPopover()"],
   ['Home search suggestions',"$('query').focus();$('query').value='a';$('query').dispatchEvent(new Event('input',{bubbles:true}))"],
   ['add-site dialog',"addSiteDialog()"],
   ['confirm',"window.__c=kinanConfirm?.({title:'x',message:'y'})"],
   ['sticky note menu',"$('homeNotesFloating').click()"],
  ];
  // Each popup twice: with the focus it takes itself, and with focus fallen back to the page body (a click on the popup's
  // own blank area, a redraw that removed the focused control).
  for(const [name,code] of openers)for(const blur of [false,true]){
   await closeAll();
   // Customize opened on a section and closed another way (its sheet's own close, not Escape) leaves the window's
   // section view behind: the state in which Escape used to draw Customize again (root cause, owner 2026-12-06).
   await js("kex.openCustomize('colors')");await pause(400);await js('closeDialog()');await pause(300);
   try{await js(`(()=>{${code};return 1})()`)}catch(e){console.log(`note: ${name} opener threw: ${String(e.message||e).slice(0,120)}`)}
   await pause(500);if(blur)await js("(()=>{document.activeElement?.blur();return 1})()");
   const before=await layers(),k=`${tag} ${name}${blur?' (focus on body)':''}`;
   if(!before.length){console.log(`note: ${k}: nothing measurable opened (skipped)`);await closeAll();continue}
   await esc();const after=await layers();
   check(!after.includes('customize'),`${k} open (${before.join(',')}): Escape never opens Customize (${after.join(',')||'none'})`);
   check(after.length<before.length&&after.every(x=>before.includes(x)),`${k}: Escape closes only the top layer (${before.join(',')} → ${after.join(',')||'none'})`);
   if(after.length){await esc();const again=await layers();check(!again.includes('customize'),`${k}: a second Escape opens nothing (${again.join(',')||'none'})`)}
   await closeAll();
  }
  // --- Customize itself: section → list → closed; never reopens
  await js("kex.openCustomize('colors')");await pause(700);
  check((await layers()).includes('customize'),`${tag}: Customize opened on a section`);
  await esc();check((await layers()).includes('customize')&&await js("!!document.querySelector('#customizeModal .kx-studio')"),`${tag}: Escape on a section goes back to the list (Customize still open)`);
  await esc();let l=await layers();check(!l.includes('customize'),`${tag}: a second Escape closes Customize (${l.join(',')||'none'})`);
  for(let i=0;i<3;i++){await esc();l=await layers();check(!l.length,`${tag}: after Customize closed, Escape ${i+1} opens nothing (${l.join(',')||'none'})`)}
  // Customize opened from Home's own button and closed with its ×-less sheet by Escape: focus returns to the button;
  // Escape there must not press it again.
  await js("$('homeCustomizeFloating').click()");await pause(700);
  check((await layers()).includes('customize'),`${tag}: Home's customize button opens Customize`);
  for(let i=0;i<2;i++)await esc();l=await layers();check(!l.includes('customize'),`${tag}: Escape closes Customize opened from Home (${l.join(',')||'none'})`);
  for(let i=0;i<3;i++){await esc();l=await layers();check(!l.length,`${tag}: focus back on Home, Escape ${i+1} opens nothing (${l.join(',')||'none'})`)}
 }
 console.log(`esc top layer: ${passed} passed, ${failures.length} failed`);
 app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
