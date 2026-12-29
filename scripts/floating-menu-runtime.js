'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Real Electron check for the floating browser's shortcuts (npm run check:floating:menu). Fresh temporary profile,
// the feature off, the whole app (electron/main.js):
//   - a jump-list launch (--kinan-floating-window) that arrives while KINAN is still starting is not lost: once
//     startup is done the feature is on and the bar is open;
//   - the main menu has "Floating browser" directly under "Private window", in Arabic and in English, with the
//     A3 icon and Alt+W (a default no other command uses);
//   - with the feature off, the menu item switches it on, shows the bar and focuses its address field;
//   - Alt+W (the shortcut command) does the same; a jump-list launch while running does the same;
//   - a private window's menu has no such item and the command is refused there;
//   - the jump list: New window, Private window, Floating browser, in that order, named in both languages, each with
//     its own .ico from windows/jumplist (packaged as resources/jumplist), refreshed when the language changes;
//   - a profile whose own shortcuts already use Alt+W keeps them (the command then has no key).
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {app,dialog,BrowserWindow}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-menu-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({floatingBrowserEnabled:false,language:'ar'}));
const I18N=require('../ui/i18n.js'),SHORTCUTS=require('../ui/shortcuts.js'),{jumpListTasks,ENTRIES}=require('../electron/jump-list.js');
const passed=[],failures=[];let done=false;
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('FLOATING MENU FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));
 else console.log('PASS floating menu: '+passed.join('; ')+'.');
 if(!failures.length)try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
 app.exit(failures.length?1:0);
}
const deadline=setTimeout(()=>finish(Error('floating menu check timed out')),100000);
process.on('uncaughtException',finish);
dialog.showErrorBox=(t,c)=>finish(Error(t+': '+c));
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
// A jump-list click right after the first launch: KINAN has not read the profile yet.
app.emit('second-instance',{},['kinan.exe','--kinan-floating-window'],profile,{});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=20000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(80)}}
const shells=()=>BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/ui/index.html'));
const bar=()=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/electron/floating/floating-bar.html'));
const saved=async()=>(await readFixtureProfile(profile));
const js=async(win,code)=>{
 const dbg=win.webContents.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const r=await dbg.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});
 if(r.exceptionDetails)throw Error((r.exceptionDetails.exception?.description||r.exceptionDetails.text)+'\nFixture: '+code);
 return r.result.value;
};
async function step(label,fn){try{await fn();passed.push(label)}catch(error){failures.push(label+': '+(error.message||error))}}
async function turnOff(){
 const b=bar();if(b){void b.webContents.executeJavaScript('void floating.action("close")').catch(()=>{});await until('bar closed',()=>!bar())}
 await until('feature off on disk',async()=>(await saved()).floatingBrowserEnabled===false);
}
async function addressFocused(){
 const b=await until('bar open',()=>{const b=bar();return b&&!b.webContents.isLoading()&&b.isVisible()&&b});
 return until('address focused',()=>b.webContents.executeJavaScript('document.activeElement&&document.activeElement.id==="q"'));
}
(async()=>{
 await app.whenReady();
 const main=await until('main window',async()=>{const w=shells()[0];return w&&await js(w,'!!window.kinan&&!!browser.activeId')&&w},40000);
 await step('jump-list launch during startup opens the bar once ready (feature switched on)',async()=>{
  await until('bar after startup',()=>bar());
  await until('feature on',async()=>(await saved()).floatingBrowserEnabled===true);
 });
 for(const language of ['ar','en'])await step('menu: Floating browser directly under Private window ('+language+')',async()=>{
  await js(main,`setLanguage('${language}');true`);
  const items=await js(main,`kex.openMenu();[...document.querySelectorAll('#menu [data-kx-menu]')].map(b=>({id:b.dataset.kxMenu,label:b.querySelector('.kx-menu-label')?.textContent||'',kbd:b.querySelector('kbd')?.textContent||'',icon:!!b.querySelector('svg.ki-floating-browser')}))`);
  await js(main,'hideMenu();true');
  const at=items.findIndex(i=>i.id==='private');
  assert.ok(at>=0,'no Private window item');
  const item=items[at+1];
  assert.equal(item?.id,'floating','item under Private window is '+item?.id);
  assert.equal(item.label,I18N.t(language,'kxFloatingBrowser'));
  assert.equal(item.kbd,'Alt+W');assert.ok(item.icon,'A3 floating-browser icon');
 });
 // The owner's map (2026-12-12): Alt+W (it was Ctrl+Alt+F).
 await step('Alt+W is a default no other command uses',async()=>{
  const defaults=SHORTCUTS.defaults();assert.equal(defaults.floatingBrowser,'Alt+W');
  assert.equal(Object.entries(defaults).filter(([,k])=>k==='Alt+W').length,1);
  assert.equal(SHORTCUTS.reserved('Alt+W'),false);
  // A custom key the shortcuts accept (Ctrl+Alt+<letter> is reserved for AltGr since ui/shortcuts.js's AltGr policy).
  const mine=SHORTCUTS.bindings({translate:'Alt+W',reader:'Ctrl+Shift+F9'});
  assert.equal(mine.translate,'Alt+W');assert.equal(mine.reader,'Ctrl+Shift+F9');assert.equal(mine.floatingBrowser,'','own key kept, the command then has none');
 });
 await step('menu item with the feature off: switches it on, shows the bar, focuses the address',async()=>{
  await turnOff();
  await js(main,`kex.openMenu();document.querySelector('[data-kx-menu="floating"]').click();true`);
  await addressFocused();await until('on again',async()=>(await saved()).floatingBrowserEnabled===true);
 });
 await step('Alt+W command with the feature off opens it',async()=>{
  await turnOff();
  assert.equal(await js(main,`api.shortcutRun('floatingBrowser',browser.activeId)`),true);
  await addressFocused();
 });
 await step('jump-list launch while running with the feature off opens it',async()=>{
  await turnOff();
  app.emit('second-instance',{},['kinan.exe','--kinan-floating-window'],profile,{});
  await addressFocused();
 });
 await step('private window: no Floating browser item, command refused',async()=>{
  await js(main,'api.private();true');
  const priv=await until('private window',async()=>{const w=shells().find(w=>w!==main);return w&&await js(w,'!!window.kinan&&!!browser.activeId&&browser.private===true')&&w},30000);
  const ids=await js(priv,`kex.openMenu();[...document.querySelectorAll('#menu [data-kx-menu]')].map(b=>b.dataset.kxMenu)`);
  assert.ok(ids.includes('private')&&!ids.includes('floating'),'private menu: '+ids.join(','));
  assert.equal(await js(priv,`api.shortcutRun('floatingBrowser',browser.activeId)`),false);
  assert.equal(await js(priv,`api.floatingOpen()`),false);
  priv.close();
 });
 await step('jump list: New window, Private window, Floating browser in both languages, own icons',async()=>{
  const iconDirectory=path.join(__dirname,'..','windows','jumplist');
  for(const language of ['ar','en']){
   const tasks=jumpListTasks({nativeText:key=>I18N.t(language,key),program:'C:\\KINAN Browser\\KINAN Browser.exe',iconDirectory});
   assert.deepEqual(tasks.map(t=>t.args),['--kinan-new-window','--kinan-private-window','--kinan-floating-window']);
   assert.deepEqual(tasks.map(t=>t.title),['kxNewWindow','privateWindow','kxFloatingBrowser'].map(k=>I18N.t(language,k)));
   for(const t of tasks){assert.ok(t.title&&t.title!==ENTRIES.find(e=>e.args===t.args).key,'translated title');assert.ok(t.iconPath.endsWith('.ico')&&fs.existsSync(t.iconPath),'own icon '+t.iconPath)}
  }
  const fallback=jumpListTasks({nativeText:k=>k,program:'P.exe',iconDirectory:path.join(profile,'none')});
  assert.ok(fallback.every(t=>t.iconPath==='P.exe'),'program icon when the .ico is missing');
  const pkg=require('../package.json');
  assert.ok(pkg.build.extraResources.some(r=>r.from==='windows/jumplist'&&r.to==='jumplist'),'icons are packaged as resources/jumplist');
  const controller=fs.readFileSync(path.join(__dirname,'..','electron','window-controller.js'),'utf8'),mainSource=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
  assert.match(controller,/events\.on\('language\.changed',\(\)=>\{\s*updateJumpList\(\);/,'refreshed on language change');
  assert.match(mainSource,/updateJumpList\(\);\s*refreshTaskbarShortcuts\(\);/,'set at every start (so after an update too)');
 });
 finish();
})().catch(finish);
