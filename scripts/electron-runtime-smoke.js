'use strict';
// Isolated regression fixtures do not need public APIs or location transmission.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
/* Electron UI smoke test. Uses an isolated temporary profile; never opens
 * production user data or produces a Windows installer/portable binary. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {app,dialog,nativeImage}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-smoke-'));
app.setPath('userData',profile);
const isolatedDownloads=path.join(profile,'download-fixtures');
fs.mkdirSync(isolatedDownloads,{recursive:true});
app.setPath('downloads',isolatedDownloads);
// Three images in one folder, and an open-directory answer, so the Home wallpaper card has real files to browse.
const wallpaperFixture=path.join(profile,'wallpapers');
fs.mkdirSync(wallpaperFixture,{recursive:true});
for(const [i,rgb] of [[0,[220,40,40]],[1,[40,120,220]],[2,[40,190,90]]]){
  const bitmap=Buffer.alloc(4*4*4);
  for(let p=0;p<16;p++)bitmap.set([rgb[2],rgb[1],rgb[0],255],p*4);
  fs.writeFileSync(path.join(wallpaperFixture,'wall-'+i+'.png'),nativeImage.createFromBitmap(bitmap,{width:4,height:4}).toPNG());
}
// A second folder, to choose while the wallpaper already comes from the first.
const secondFixture=path.join(profile,'wallpapers-2');
fs.mkdirSync(secondFixture,{recursive:true});
for(const [i,rgb] of [[0,[230,190,30]],[1,[140,60,200]]]){
  const bitmap=Buffer.alloc(4*4*4);
  for(let p=0;p<16;p++)bitmap.set([rgb[2],rgb[1],rgb[0],255],p*4);
  fs.writeFileSync(path.join(secondFixture,'other-'+i+'.png'),nativeImage.createFromBitmap(bitmap,{width:4,height:4}).toPNG());
}
let chosenFolder=wallpaperFixture;
const bookmarkFixture=path.join(profile,'bookmarks.html');
fs.writeFileSync(bookmarkFixture,'<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>\n<DT><A HREF="https://example.com/imported">Imported sample</A>\n</DL><p>\n');
const nativeOpenDialog=dialog.showOpenDialog.bind(dialog);
dialog.showOpenDialog=async(win,options)=>options?.properties?.includes('openDirectory')?{canceled:false,filePaths:[chosenFolder]}:
  options?.filters?.[0]?.name==='Bookmarks'?{canceled:false,filePaths:[bookmarkFixture]}:nativeOpenDialog(win,options);
// Never read this computer's other browsers or its default-browser choice: no import sources, and KINAN is not the default.
require('../electron/browser-import.js').discoverSources=()=>[];
require('../electron/default-browser.js').createDefaultBrowserReader=()=>({state:async()=>({supported:true,isDefault:false})});
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
let done=false,windowRef=null;
const problems=[];
function finish(error){
  if(done)return;
  done=true;
  clearTimeout(deadline);
  if(error)console.error('KINAN RUNTIME SMOKE FAILED:',error.stack||error);
  else console.log('KINAN RUNTIME SMOKE PASSED: preload, dashboard, buttons, main menu, settings, navigation, icons.');
  for(const problem of problems)console.error('Renderer:',problem);
  try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
  app.exit(error?1:0);
}
const deadline=setTimeout(()=>finish(Error('Electron UI did not become interactive within 90 seconds')),90000);
app.on('browser-window-created',(_event,win)=>{
  if(windowRef)return;
  windowRef=win;
  win.webContents.on('preload-error',(_event,filename,error)=>{
    problems.push('Preload '+filename+': '+error.message);
  });
  win.webContents.on('console-message',(details,level,message)=>{
    const text=typeof details==='object'?details.message:message;
    const severity=typeof details==='object'?details.level:level;
    if(severity==='error'||severity===3)problems.push(String(text));
  });
  win.webContents.on('render-process-gone',(_event,details)=>{
    problems.push('Renderer crashed: '+JSON.stringify(details));
  });
});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
async function until(label,test,limit=11000){
  const end=Date.now()+limit;
  let last;
  while(Date.now()<end){
    try{if(await test())return}catch(e){last=e}
    await new Promise(resolve=>setTimeout(resolve,120));
  }
  throw Error('Timeout: '+label+(last?' ('+last.message+')':''));
}
const js=code=>windowRef.webContents.executeJavaScript(code,true).catch(error=>{console.error('Script failed:',code.slice(0,180));throw error});
async function capture(name){
 const dir=process.env.KINAN_QA_CAPTURE_DIR;if(!dir)return;
 fs.mkdirSync(dir,{recursive:true});await new Promise(r=>setTimeout(r,140));
 try{fs.writeFileSync(path.join(dir,name+'.png'),(await windowRef.webContents.capturePage()).toPNG())}
 catch(error){throw Error('Capture '+name+': '+((error&&error.message)||error))}
}
async function run(){
  await until('browser window',async()=>windowRef&&!windowRef.isDestroyed());
  await until('IPC and initial tab',async()=>js("(async()=>Boolean(window.kinan && (await window.kinan.state()).tabs.length))()"));
  assert.equal(await js("typeof window.KINAN_EXPERIENCE"),'function');
  assert.equal(await js("typeof window.KINAN_BOOKMARKS_EXPLORER"),'function');
  const tabsBefore=await js("window.kinan.state().then(x=>x.tabs.length)");
  assert(tabsBefore>=1);
  const homeReady=await js("Boolean(document.querySelector('#quickSites .site') && document.querySelector('#homeClock') && document.querySelector('#homeDate') && document.getElementById('homeWeather'))");
  assert(homeReady,'Rebuilt Home must render search/shortcuts/daily/protection surfaces during bootstrap');
  if(process.env.KINAN_QA_CAPTURE_DIR){fs.mkdirSync(process.env.KINAN_QA_CAPTURE_DIR,{recursive:true});fs.writeFileSync(path.join(process.env.KINAN_QA_CAPTURE_DIR,'initial-home.png'),(await windowRef.webContents.capturePage()).toPNG())}
  await capture('initial-wallpaper');
  const shortcuts=await js("Array.from(document.querySelectorAll('.site-favicon')).map(x=>({loading:x.loading,hasFallback:!!x.parentElement.querySelector('.site-initial')}))");
  assert(shortcuts.length>0,'Default website shortcuts are missing');
  assert(shortcuts.every(x=>x.loading!=='lazy' && x.hasFallback),'Website icons need eager loading and visible initial fallbacks');
  console.log('Home paint diagnostic:',JSON.stringify(await js("(()=>({wall:pref.wallpaper,source:document.documentElement.style.getPropertyValue('--wall-source'),pseudo:getComputedStyle(document.getElementById('background'),'::before').backgroundImage,rect:document.getElementById('background').getBoundingClientRect().toJSON(),inert:document.getElementById('browserChrome').inert,tone:document.body.dataset.homeTone,engine:document.querySelector('#homeSearchEngine img')?.outerHTML,engineWidth:document.querySelector('#homeSearchEngine img')?.naturalWidth}))()")));
  const menuCheck=await js("(()=>{const m=document.getElementById('menu'),b=document.getElementById('mainmenu');const before=m.hidden,handler=typeof b.onclick;b.click();return{before,after:m.hidden,handler,menuText:m.textContent.slice(0,55),active:document.querySelector('#tabs .tab')?.textContent?.slice(0,30)}})()");
  console.log('Menu interaction diagnostic:',JSON.stringify(menuCheck));
  if(menuCheck.after){
    const direct=await js("(()=>{try{kex.openMenu();return{after:document.getElementById('menu').hidden,html:document.getElementById('menu').innerHTML.slice(0,120)}}catch(e){return{error:String(e),stack:e.stack}}})()");
    console.log('Direct menu diagnostic:',JSON.stringify(direct));
  }
  assert.equal(menuCheck.after,false,'Main menu did not open: '+JSON.stringify(menuCheck));
  assert(await js("document.getElementById('kinanMainMenu').parentElement===document.body"),
    'Unified menu must be isolated in a direct body portal');
  assert(await js("document.getElementById('customizeModal').parentElement===document.body"),
    'Customization modal must be a direct body child');
  assert.equal(await js("getComputedStyle(document.querySelector('#menu')).backdropFilter"),'none',
    'Never blur the live webpage/snapshot underneath the menu');
  const rtlSide=await js("(()=>{let r=document.querySelector('#menu').getBoundingClientRect();return [r.left,r.right]})()");
  assert(rtlSide[0]<35,'RTL main menu must anchor to the left');
  assert(!(await js("Boolean(document.querySelector('[data-kx-menu=customize],[data-kx-menu=sidebar]'))")),'Customize and Bars are no longer in the main menu');
  await js("kex.openCustomize()");
  assert(await js("Boolean(document.querySelector('#customizeModal .kx-customizer'))"),
    'Customizer must open in its isolated body-level modal');
  await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  assert.equal(await js("document.querySelector('#customizeModal .shade')"),null,
    'Escape must dismiss the customization modal without affecting webpage');
  await js("document.getElementById('mainmenu').click()");
  assert(await js("Boolean(document.querySelector('[data-kx-menu=settings]'))"),'Settings action missing');
  await js("document.querySelector('[data-kx-menu=settings]').click()");
  await until('working settings tab',async()=>js("Boolean(!document.getElementById('settingsView').hidden && document.querySelector('[data-kx-section=profile]'))"));
  assert(await js("Boolean(document.querySelector('[data-kx-section=profile][role=tab]') && document.getElementById('kxSettingsPanel').getAttribute('role')==='tabpanel')"),
    'Accessible Profile/Privacy/Appearance settings template must be operational');
  assert(await js("!document.querySelector('[data-kx-section=home]') && !document.querySelector('[data-kx-section=navigation]')"),'General Settings must not repeat Home/sidebar controls');
  // «Advanced settings» is a folded nav heading: System and the rest stay out of the way until it is clicked.
  const folded=await js("(()=>{const toggle=document.querySelector('#kxSettingsNav [data-kx-nav-toggle]'),system=document.querySelector('[data-kx-section=system]');return{expanded:toggle?.getAttribute('aria-expanded'),systemHidden:system?.hidden,downloadsHidden:document.querySelector('[data-kx-section=downloads]')?.hidden}})()");
  assert.equal(folded.expanded,'false','Advanced settings starts folded: '+JSON.stringify(folded));
  assert(folded.systemHidden&&!folded.downloadsHidden,'Only the advanced pages are behind the fold: '+JSON.stringify(folded));
  await js("document.querySelector('#kxSettingsNav [data-kx-nav-toggle]').click()");
  assert(await js("document.querySelector('#kxSettingsNav [data-kx-nav-toggle]').getAttribute('aria-expanded')==='true' && !document.querySelector('[data-kx-section=system]').hidden"),'Advanced settings unfolds on click');
  await js("document.querySelector('#kxSettingsNav [data-kx-nav-toggle]').click()");
  assert(await js("document.querySelector('[data-kx-section=system]').hidden"),'Advanced settings folds again');
  // Settings > Appearance is only the shortcut to the appearance window, which holds every theme control.
  await js("document.querySelector('[data-kx-section=appearance]').click()");
  await until('Settings > Appearance',async()=>js("Boolean(document.querySelector('#settingsView [data-kx-action=customize]'))"));
  // The appearance window owns the theme switch and accents; the Settings card is the shortcut plus the
  // quick light/dark choice and the tab/command options (Sami's review, 2026-11-13).
  assert(await js("!document.querySelector('#settingsView :is([data-kx-look-accent],.kx-theme-switch)')"),'Settings > Appearance must not repeat the appearance window controls');
  await js("document.querySelector('[data-kx-section=shortcuts]').click()");
  assert(await js("Boolean(document.querySelector('[data-shortcut-capture=history]'))"),'Shortcut editor must mount');
  await js("document.querySelector('[data-shortcut-capture=history]').dispatchEvent(new KeyboardEvent('keydown',{key:'F2',code:'F2',bubbles:true,cancelable:true}))");
  await until('custom binding saved',async()=>js("window.kinan.state().then(s=>s.shortcuts.history==='F2')"));
  await js("document.getElementById('mainmenu').click()");
  // History is a cascade row since 0.9.102: the shortcut sits on its "Open full history" entry.
assert.equal(await js("document.querySelector('[data-kx-menu=history-full] kbd').textContent"),'F2','Menu uses customized key');
  await js("hideMenu();document.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',code:'F2',bubbles:true,cancelable:true}))");
  await until('custom shortcut opens history',async()=>js("Boolean(document.getElementById('historySelectAll'))"));
  await js("closeDialog();window.kinan.shortcutsSet('reload','F6')");
  // The new binding reaches the shell in a later state message (slower on the Windows runner): wait for it.
  await until('Right-click menu reflects a customized shortcut',async()=>js("(showTabContext(browser.activeId,240,140),document.querySelector('[data-tab-action=reload] kbd')?.textContent==='F6')"));
  await js("closeTabContext();window.kinan.shortcutsSet('reset','')");
  await js("document.querySelector('[data-kx-section=about]').click()");
  assert(await js("document.querySelector('#kxSettingsNav [data-kx-nav-toggle]').getAttribute('aria-expanded')==='true' && !document.querySelector('[data-kx-section=about]').hidden"),'Opening an advanced page unfolds its group');
  assert(await js("Boolean(document.querySelector('#kxSettingsNav [data-kx-nav-toggle] .kx-nav-chevron svg'))"),'Advanced settings chevron survives a redraw');
  // The About brand is inline SVG (not an external image), so verify it truly rendered with its two paths.
  await until('About logo rendered',async()=>js("(()=>{const logo=document.querySelector('.kinan-about svg.brand-mark');if(!logo||logo.querySelectorAll('path').length!==2)return false;const box=logo.getBoundingClientRect();return box.width>0&&box.height>0})()"));
  assert(await js("document.querySelector('.kinan-about').textContent.includes('كنان')"),'Arabic brand spelling');
  await capture('about-kinan');
  await js("document.querySelector('[data-kx-action=legal-privacy]').click()");
  assert(await js("document.querySelector('.legal-document').textContent.includes('جوجل')"),'Policy discloses icon providers');
  await capture('privacy-policy');
  await js("kex.openCustomize('appearance')");
  assert(await js("Boolean(document.querySelector('#customizeModal .kx-customizer'))"),'Home experience settings must open');
  await js("document.querySelector('#customizeModal .shade').click()");
  assert(await js("Boolean(document.querySelector('#customizeModal .modal'))"),'Backdrop must not close customization');
  await js("document.querySelector('[data-kx-theme=midnight]').click()");
  assert(await js("document.body.classList.contains('dark')"),'Theme applies to the whole browser');
  // Theme colors are mixed in OKLCH from the chosen color: a dark surface has a low lightness.
  const customizerBackground=await js("getComputedStyle(document.querySelector('#customizeModal .modal')).backgroundColor");
  assert(/^oklch\((0\.[0-2]\d*|0\.3[0-4]\d*) /.test(customizerBackground),'Customizer must use dark theme tokens: '+customizerBackground);
  const customGeometry=await js("(()=>{const modal=document.querySelector('#customizeModal .modal').getBoundingClientRect(),content=document.querySelector('.kx-custom-content').getBoundingClientRect(),scroll=document.querySelector('.kx-custom-scroll');return{modalBottom:modal.bottom,contentBottom:content.bottom,scrollBottom:scroll.getBoundingClientRect().bottom,height:innerHeight,scrollable:scroll.scrollHeight>scroll.clientHeight}})()");
  assert(customGeometry.modalBottom<customGeometry.height,'Customizer remains inside viewport');
  assert(customGeometry.contentBottom<=customGeometry.modalBottom+1,'Customizer content stays inside modal');
  // The wallpaper controls stay reachable: their scroll area ends inside the modal. It scrolls only when they
  // are taller than the modal; when they fit (fewer controls, a taller window) there is nothing to scroll.
  assert(customGeometry.scrollBottom<=customGeometry.modalBottom+1,'Wallpaper controls stay within the modal: '+JSON.stringify(customGeometry));
  await capture('customizer-dark-appearance');
  // The card look has a page of its own since 2026-11-25 (it left Home elements).
  await js("document.querySelector('[data-kx-custom=cards]').click()");
  // «البطاقات»: the Home cards' own look (pref.home.cards), saved locally and in the native UI preferences.
  assert(await js("Boolean(document.querySelector('#customizeModal [data-hb-card-style=light]'))"),
    'Home card controls did not respond');
  await js("document.querySelector('#customizeModal [data-hb-card-style=light]').click()");
  assert.equal(await js("JSON.parse(localStorage.getItem('kinan-home-v1')).home.cards.style"),'light','Home card style was not saved');
  assert.equal(await js("(render(),document.getElementById('homeView').dataset.hbStyle)"),'light','Home cards take the chosen style when drawn');
  await until('native UI settings persistence',async()=>js("window.kinan.uiPreferences().then(p=>p.ui?.dashboardLayout?.home?.cards?.style==='light')"));
  assert(await js("window.kinan.uiPreferences().then(p=>['soft','midnight','system'].includes(p.ui.theme))"),
    'Native UI preferences must preserve selected theme');
  await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  assert.equal(await js("document.querySelector('#customizeModal .shade')"),null,
    'Escape must close Home Customizer before continuing Settings navigation');
  assert.equal(await js("window.kinan.uiPreferencesSet({theme:'script:invalid'})"),false,
    'Native preference IPC must reject unsupported themes');
  await js("document.querySelector('[data-kx-section=language]').click()");
  await js("document.querySelector('[data-kx-lang=en]').click()");
  await until('English UI direction',async()=>js("document.documentElement.dir==='ltr'"));
  await js("document.getElementById('mainmenu').click()");
  const englishMenu=await js("(()=>{const r=document.querySelector('#menu').getBoundingClientRect();return{right:innerWidth-r.right,left:r.left,dir:document.documentElement.dir}})()");
  assert(englishMenu.right<36,'English LTR main menu must anchor to right: '+JSON.stringify(englishMenu));
  await js("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
  assert(await js("document.getElementById('menu').hidden"),'Outside click must dismiss main menu');
  await js("document.querySelector('[data-kx-section=language]').click()");
  await js("document.querySelector('[data-kx-lang=ar]').click()");
  await until('Arabic UI direction restored',async()=>js("document.documentElement.dir==='rtl'"));

  const settingsGeometry=await js("(()=>{const main=document.querySelector('.kx-settings-main').getBoundingClientRect(),nav=document.querySelector('.kx-settings-nav').getBoundingClientRect(),brand=document.querySelector('.kx-settings-brand').getBoundingClientRect(),search=document.querySelector('.kx-settings-search').getBoundingClientRect();return{main:main.top,nav:nav.top,brand:brand.top,search:search.top}})()");
  assert(Math.abs(settingsGeometry.main-settingsGeometry.nav)<25,'Settings content and navigation share one row');
  assert(Math.abs(settingsGeometry.brand-settingsGeometry.search)<25,'Settings brand and search share one header row');
  await capture('settings-ar-dark');
  // Downloads keeps only its download switches; Performance and Default browser follow it as separate Browsing pages.
  await js("document.querySelector('[data-kx-section=downloads]').click()");
  await until('downloads page',async()=>js("Boolean(document.querySelector('[data-kx-group=kxDownloads]'))"));
  await capture('settings-downloads');
  await js("document.querySelector('[data-kx-section=performance]').click()");
  await until('performance page',async()=>js("Boolean(document.querySelector('[data-kx-group=kxPerformance]') && document.getElementById('kxPerformanceMetrics')?.querySelector('.kx-metric'))"));
  assert(await js("document.querySelector('#kxPerformanceMetrics').classList.contains('kx-perf-compact')"),'Performance metrics keep their compact layout');
  await js("document.querySelector('[data-kx-section=default]').click()");
  await until('default browser page',async()=>js("Boolean(document.querySelector('[data-kx-group=kxDefaultBrowser]') && document.querySelector('#kxDefaultStatus .kx-folder-row'))"));
  // KINAN VPN has no page of its own: its card sits on Add-ons, under the built-in add-ons.
  await js("document.querySelector('[data-kx-section=extensions]').click()");
  await until('extensions settings',async()=>js("Boolean(document.getElementById('kxExtensionList') && document.querySelector('.kx-internal-addon'))"));
  assert.equal(await js("typeof window.kinan.extensionsList"),'undefined','the retired add-on list channel stays gone');
  await until('VPN settings mounted',async()=>js("Boolean(document.getElementById('kxVpnProfiles'))"));
  const vpnResult=await js("window.kinan.vpnProfiles()");
  assert.equal(vpnResult.supported,process.platform==='win32');
  assert(Array.isArray(vpnResult.profiles),'Native profile list remains bounded and readable');


  await js("document.getElementById('newtab').click()");
  await until('new tab button',async()=>js("(async()=>{let s=await window.kinan.state();return s.tabs.length>"+tabsBefore+" && s.tabs.some(t=>t.url==='https://www.google.com/');})()"));
  await js("document.getElementById('home').click()");
  await until('home button',async()=>js("(async()=>{let s=await window.kinan.state();return s.tabs.find(t=>t.id===s.activeId)?.url==='kinan://home' && !document.getElementById('homeView').hidden})()"));
  await js("window.__originalWallpaper={...pref.wallpaper};pref.wallpaper={...pref.wallpaper,mode:'color',colorSource:'custom',color:'#ffffff',dim:0,overlay:0,opacity:1};render()");
  // The Brave-style cards draw their own --hb-* look; the wallpaper tone is still read for the whole Home.
  await until('automatic dark text on white wallpaper',async()=>js("document.body.dataset.homeTone==='dark'"));
  await js("pref.wallpaper.color='#000000';render()");
  await until('automatic light text on black wallpaper',async()=>js("document.body.dataset.homeTone==='light'"));
  await js("(()=>{const c=document.createElement('canvas');c.width=40;c.height=40;const ctx=c.getContext('2d');ctx.fillStyle='#fafafa';ctx.fillRect(0,0,40,40);const bytes=Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([bytes],'fixture.png',{type:'image/png'}));const input=document.getElementById('wallInput');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()");
  await until('uploaded wallpaper is compressed and stored',async()=>js("pref.wallpaper.mode==='image' && /^data:image\\/jpeg;base64,/.test(localStorage.getItem('kinan-wallpaper-v1')||'')"));
  const imageBefore=await js("localStorage.getItem('kinan-wallpaper-v1')");
  await js("setTheme('soft')");
  assert.equal(await js("localStorage.getItem('kinan-wallpaper-v1')"),imageBefore,'Theme never replaces a user wallpaper');
  await js("kex.openCustomize('background');document.querySelector('[data-kx-action=remove-wallpaper]').click()");
  assert.equal(await js("localStorage.getItem('kinan-wallpaper-v1')"),null,'Remove wallpaper clears stored file');
  await capture('customizer-soft-appearance');
  await js("document.querySelector('#customizeModal [data-close-dialog]').click();pref.wallpaper={...window.__originalWallpaper};save();render()");
  // The wallpaper preview card browses the chosen folder left/right; its picture changes KINAN's own background
  // (never the Windows desktop) and the hint shows only while the pointer is over the card.
  // The folder is chosen as a person does it: the appearance window › Wallpaper, the «folder» tile, then «Choose a folder»
  // (only the Windows dialog is answered by the fixture). Since 0.9.140 the card browses it only in that wallpaper mode.
  await js("kex.openCustomize('background')");
  await js("document.querySelector('#customizeModal [data-kx-wall-browse=folder]').click()");
  await until('folder panel',async()=>js("Boolean(document.querySelector('#customizeModal [data-kx-action=wallpaper-folder-choose]'))"));
  assert(await js("pref.wallpaper.mode!=='folder'"),'Opening the folder tile alone does not change the wallpaper');
  await js("document.querySelector('#customizeModal [data-kx-action=wallpaper-folder-choose]').click()");
  await until('wallpaper folder chosen',async()=>js("window.kinan.wallpaperFolderState().then(s=>s.chosen&&s.count===3)&&pref.wallpaper.mode==='folder'"));
  await js("document.querySelector('#customizeModal [data-close-dialog]').click()");
  // The card follows the wallpaper's source at once, without waiting for its one-minute clock, on every path that changes it.
  const cardPicture=()=>js("document.querySelector('#homeWallCard .hb-wall-image').style.backgroundImage");
  const showsPicture=async()=>(await cardPicture()).includes('data:image/jpeg');
  await until('the card shows the chosen folder at once',showsPicture,5000);
  const firstFolderPicture=await cardPicture();
  const openFolderPanel=()=>js("kex.openCustomize('background');if(!document.querySelector('#customizeModal [data-kx-action=wallpaper-folder-choose]'))document.querySelector('#customizeModal [data-kx-wall-browse=folder]').click()");
  const press=async selector=>{await until('control '+selector,async()=>js("Boolean(document.querySelector('#customizeModal "+selector+"'))"));await js("document.querySelector('#customizeModal "+selector+"').click()")};
  // Another source: the card leaves the folder (the online gallery is cut off here, so the card is empty).
  await js("kex.openCustomize('background')");await press('[data-kx-wall-set=grad]');
  await until('the card leaves the folder with another wallpaper',async()=>!(await showsPicture()),5000);
  // A folder picture pressed in the window.
  await openFolderPanel();await press('[data-kx-wall-pick="folder:0"]');
  await until('the card follows a folder picture pressed in the window',showsPicture,5000);
  // Another folder while the wallpaper already comes from one.
  chosenFolder=secondFixture;
  await openFolderPanel();await press('[data-kx-action=wallpaper-folder-choose]');
  await until('the card follows another folder at once',async()=>(await showsPicture())&&(await cardPicture())!==firstFolderPicture,5000);
  // Removing the folder.
  await openFolderPanel();await press('[data-kx-action=wallpaper-folder-clear]');
  await until('the card leaves a removed folder',async()=>!(await showsPicture())&&await js("pref.wallpaper.mode!=='folder'"),5000);
  // Back to the three-picture folder for the browsing checks below.
  chosenFolder=wallpaperFixture;
  await openFolderPanel();await press('[data-kx-action=wallpaper-folder-choose]');
  await until('the card shows the folder chosen again',async()=>(await cardPicture())===firstFolderPicture,5000);
  await js("document.querySelector('#customizeModal [data-close-dialog]').click()");
  const startedIndex=await js("Number(pref.wallpaper.folderIndex)||0");
  await js("window.__wallFirst=document.querySelector('#homeWallCard .hb-wall-image').style.backgroundImage");
  await js("document.querySelector('#homeWallCard [data-wall-step=\"1\"]').click()");
  await until('next wallpaper picture',async()=>js("document.querySelector('#homeWallCard .hb-wall-image').style.backgroundImage!==window.__wallFirst"));
  // One «next» arrow only (sami, 2026-11-14), at the end edge: the left in Arabic, the right in English.
  assert.equal(await js("document.querySelectorAll('#homeWallCard [data-wall-step]').length"),1,'One wallpaper arrow');
  for(let i=0;i<2;i++){const before=await js("document.querySelector('#homeWallCard .hb-wall-image').style.backgroundImage");
   await js("document.querySelector('#homeWallCard [data-wall-step=\"1\"]').click()");
   await until('next wallpaper picture '+(i+2),async()=>js("document.querySelector('#homeWallCard .hb-wall-image').style.backgroundImage!=="+JSON.stringify(before)));}
  await until('back to the first wallpaper picture',async()=>js("document.querySelector('#homeWallCard .hb-wall-image').style.backgroundImage===window.__wallFirst"));
  const wallRect=await js("document.querySelector('#homeWallCard').getBoundingClientRect().toJSON()");
  windowRef.webContents.sendInputEvent({type:'mouseMove',x:Math.round(wallRect.x+wallRect.width/2),y:Math.round(wallRect.y+wallRect.height/2)});
  await new Promise(r=>setTimeout(r,90));
  assert.equal(await js("getComputedStyle(document.querySelector('#homeWallCard .hb-wall-tip')).opacity"),'1','Wallpaper hint shows on hover');
  windowRef.webContents.sendInputEvent({type:'mouseMove',x:2,y:2});
  await new Promise(r=>setTimeout(r,60));
  assert.equal(await js("getComputedStyle(document.querySelector('#homeWallCard .hb-wall-tip')).opacity"),'0','Wallpaper hint hides when the pointer leaves');
  // Browse away from the picture KINAN already shows, so pressing it has something to change.
  await js("document.querySelector('#homeWallCard [data-wall-step=\"1\"]').click()");
  await until('another picture before applying',async()=>js("document.querySelector('#homeWallCard .hb-wall-image').style.backgroundImage!==window.__wallFirst"));
  await js("document.querySelector('#homeWallCard .hb-wall-image').click()");
  await until('picture applied to KINAN background',async()=>js("pref.wallpaper.mode==='folder'&&Number(pref.wallpaper.folderIndex)==="+(startedIndex+1)%3));
  assert(await js("/data:image\\/jpeg/.test(document.documentElement.style.getPropertyValue('--wall-source'))"),'The chosen picture becomes the KINAN background');
  await capture('home-wallpaper-preview');
  await js("pref.wallpaper={...window.__originalWallpaper};save();render()");
  assert(await js("pref.wallpaper.mode!=='folder'"),'The wallpaper fixture is cleaned up after the test');
  await js("(()=>{browser.apps=Array.from({length:7},(_,i)=>({id:'fixture-'+i,name:'Fixture '+i,path:'/tmp/not-a-real-app'}));render()})()");
  // «اختصاراتي»: sites, then programs, then one «+», in one row that wraps; no names, no remove buttons on Home.
  assert.equal(await js("document.querySelectorAll('#quickSites [data-launch]').length"),7);
  assert.equal(await js("document.querySelectorAll('#quickSites [data-home-shortcuts-manage]').length"),1);
  assert(await js("(()=>{const row=document.getElementById('quickSites'),k=[...row.children],lastSite=k.findLastIndex(x=>x.classList.contains('site'));return k.at(-1).hasAttribute('data-home-shortcuts-manage')&&k.findIndex(x=>x.hasAttribute('data-launch'))>lastSite&&getComputedStyle(row).flexWrap==='wrap'&&!row.querySelector('[data-remove-site],[data-remove-app],.site-name,.app-name')})()"),'Sites, then programs, then «+», in one wrapping row without names or remove buttons');
  await js("(()=>{browser.apps=Array.from({length:15},(_,i)=>({id:'fixture-'+i,name:'Fixture '+i,path:'/tmp/not-a-real-app'}));render()})()");
  assert.equal(await js("document.querySelectorAll('#quickSites [data-launch]').length"),15);
  const beforeFixtureSize=windowRef.getSize();windowRef.unmaximize();windowRef.setSize(1450,760);await new Promise(r=>setTimeout(r,140));
  await js("(()=>{browser.apps=Array.from({length:32},(_,i)=>({id:'expanded-'+i,name:'Expanded '+i,path:'/tmp/not-a-real-app'}));render()})()");
  assert.equal(await js("document.querySelectorAll('#quickSites [data-launch]').length"),15,'Home shows at most fifteen programs');
  assert.equal(await js('browser.apps.length'),32,'Existing saved programs are retained');
  await js("document.querySelector('#quickSites [data-home-shortcuts-manage]').click()");
  await until('«+» offers a site or a program',async()=>js("(()=>{const m=document.getElementById('homeAddMenu');return !!m&&!m.hidden&&m.querySelectorAll('[data-home-add]').length===2&&getComputedStyle(m).position==='fixed'})()"));
  const addMenuBox=await js("(()=>{const m=document.getElementById('homeAddMenu').getBoundingClientRect(),b=document.querySelector('#quickSites [data-home-shortcuts-manage]').getBoundingClientRect();return{inside:m.left>=8&&m.right<=innerWidth-8&&m.top>=8&&m.bottom<=innerHeight-8,below:m.top>=b.bottom}})()");
  assert(addMenuBox.inside&&addMenuBox.below,'The «+» menu opens under its tile, fully inside the window: '+JSON.stringify(addMenuBox));
  await capture('home-add-menu');
  await js("document.querySelector('#homeAddMenu [data-home-add=site]').click()");
  await until('«+» opens the site add form',async()=>js("activeModal==='add-site'&&Boolean(document.getElementById('singleSiteForm')&&document.getElementById('newSiteUrl'))"));
  await js('closeDialog()');
  // Programs are managed on Home elements › My shortcuts.
  await js("kex.openCustomize('shortcuts')");
  await until('Customize app manager',async()=>js("document.querySelectorAll('[data-home-remove-app]').length===32"));
  await js('closeDialog()');
  let programPickerCalls=0;
  const programDialog=dialog.showOpenDialog;
  dialog.showOpenDialog=async()=>{programPickerCalls++;return{canceled:true,filePaths:[]}};
  try{
    await js("document.querySelector('#quickSites [data-home-shortcuts-manage]').click()");
    await js("document.querySelector('#homeAddMenu [data-home-add=program]').click()");
    await until('«+» opens the program picker',async()=>programPickerCalls>0);
  }finally{dialog.showOpenDialog=programDialog}
  assert(await js("document.getElementById('homeAddMenu').hidden"),'Choosing a site or program closes the «+» menu');
  // Home has no «مهامي», and the Tasks feature is gone from the shell too (no task channels).
  assert(await js("!document.getElementById('homeTasks')&&!document.querySelector('.home-tasks,[data-task-add]')&&typeof taskUI==='undefined'"),'«مهامي» is not on Home');
  assert.equal(await js("typeof window.kinan.tasksState+typeof window.kinan.tasksAction"),'undefinedundefined','No task channels in the shell');
  // The cards never overlap each other or the search and shortcuts, even with a full shortcut row, and the page never scrolls.
  const homeOverlap="(()=>{const box=n=>n.getBoundingClientRect(),cut=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1;const cards=[...document.querySelectorAll('#homeView .hb-slot>.hb-card')].filter(n=>!n.hidden&&box(n).width).map(box),top=box(document.querySelector('#homeView .hb-top'));const bad=[];cards.forEach((a,i)=>{if(cut(a,top))bad.push('top/'+i);cards.slice(i+1).forEach((b,j)=>{if(cut(a,b))bad.push(i+'/'+(i+j+1))})});const v=document.getElementById('homeView');return JSON.stringify({cards:cards.length,bad,scroll:v.scrollHeight>v.clientHeight+1||document.documentElement.scrollWidth>innerWidth})})()";
  const expanded=JSON.parse(await js(homeOverlap));
  assert(expanded.cards>=3&&!expanded.bad.length&&!expanded.scroll,'Home cards, search and a full shortcut row do not overlap: '+JSON.stringify(expanded));
  await capture('home-expanded-shortcuts');
  await js("(()=>{browser.apps=[];render()})()");
  windowRef.setSize(...beforeFixtureSize);
  assert(await js("Boolean(document.querySelector('#homeSports #homeRail #homeCustomizeFloating'))"),'Customize sits in the sports card rail');
  // Free card placement: dragging one card saves its centre, keeps it clear of search/shortcuts and draws it there
  // again after a redraw. Clearing the centres returns the four original places.
  const freeDrag=await js("(()=>{const card=document.querySelector('#homeView .hb-card[data-card=weather]'),board=document.querySelector('#homeView .hb-main'),top=document.querySelector('#homeView .hb-top');if(!card||!board||!top)return{error:'missing'};const box=board.getBoundingClientRect(),from=card.getBoundingClientRect(),x=box.left+box.width*.5,y=box.top+box.height*.78;const pointer=(el,type,a,b)=>el.dispatchEvent(new PointerEvent(type,{pointerId:4,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,bubbles:true,cancelable:true,clientX:a,clientY:b}));pointer(card,'pointerdown',from.left+8,from.top+8);pointer(board,'pointermove',x,y);pointer(board,'pointerup',x,y);const p=pref.home.positions.weather,r=card.getBoundingClientRect(),t=top.getBoundingClientRect();return{mode:board.className,positioned:card.classList.contains('hb-positioned'),saved:!!p,inside:r.left>=box.left+13&&r.right<=box.right-13&&r.top>=box.top+13&&r.bottom<=box.bottom-13,clear:r.right<t.left-1||r.left>t.right+1||r.bottom<t.top-1||r.top>t.bottom+1,centre:p}})()");
  assert(freeDrag.saved&&freeDrag.positioned&&/hb-free/.test(freeDrag.mode||'')&&freeDrag.inside&&freeDrag.clear,'A card can be dragged anywhere clear of search/shortcuts: '+JSON.stringify(freeDrag));
  await js("render()");
  assert(await js("document.querySelector('#homeView .hb-main').classList.contains('hb-free') && document.querySelector('#homeView .hb-card[data-card=weather]').classList.contains('hb-positioned')"),'A saved free centre survives a redraw');
  await capture('home-free-placement');
  await js("pref.home.positions={};render()");
  assert(await js("!document.querySelector('#homeView .hb-main').classList.contains('hb-free') && !document.querySelector('#homeView .hb-card[data-card=weather]').classList.contains('hb-positioned')"),'Clearing the centres restores the four places');
  // A full (long) day card may sit above the search; the search yields only enough to clear it instead of moving far.
  const clockWindowSize=windowRef.getSize();
  windowRef.setSize(1280,800);await new Promise(r=>setTimeout(r,160));
  await js("(()=>{pref.home.cards.size.daily='full';pref.home.layout={topStart:['daily'],topEnd:['weather'],bottomStart:['sports'],bottomEnd:['wallpaper']};pref.home.positions={};save();render()})()");
  await new Promise(r=>setTimeout(r,120));
  const clockRoom=await js("(()=>{const c=document.querySelector('#homeView .hb-card[data-card=daily]').getBoundingClientRect(),t=document.querySelector('#homeView .hb-top').getBoundingClientRect(),m=document.querySelector('#homeView .hb-main').getBoundingClientRect();return{card:{top:c.top,bottom:c.bottom,left:c.left,right:c.right,width:c.width},top:{top:t.top,left:t.left,right:t.right},base:m.top+m.height*.11}})()");
  assert(clockRoom.card.width>=500&&clockRoom.card.right>clockRoom.top.left&&clockRoom.card.left<clockRoom.top.right,'The wide day card sits above the search: '+JSON.stringify(clockRoom));
  assert(clockRoom.top.top>=clockRoom.card.bottom+6&&clockRoom.top.top<=clockRoom.card.bottom+20,'The search keeps a small gap under the wide day card: '+JSON.stringify(clockRoom));
  assert(clockRoom.top.top-clockRoom.base<100,'The search moves down only a little for the wide day card: '+JSON.stringify(clockRoom));
  await capture('home-wide-clock-above-search');
  await js("(()=>{pref.home.cards.size.daily='auto';pref.home.layout=window.KINAN_HOME.defaultLayout();pref.home.positions={};save();render()})()");
  windowRef.setSize(...clockWindowSize);await new Promise(r=>setTimeout(r,160));
  await js("(()=>{browser.apps=[];render();document.getElementById('homeCustomizeFloating').click();document.querySelector('[data-kx-custom=home]').click();document.querySelector('#customizeModal .kx-home-open[data-kx-sub=day]').click()})()");
  // Home elements › Day card (0.9.151): the date chips hide one date and keep the other.
  await js("document.querySelector('#customizeModal [data-home-chip=gregorianDate]').click()");
  assert(await js("!document.querySelector('#homeDate .cal-tile,#homeDate .date-line-gregorian') && Boolean(document.querySelector('#homeDate .date-line-hijri,#homeDate .cal-text small'))"),'Hijri remains independent from the Gregorian date');
  await js("document.querySelector('#customizeModal [data-home-chip=gregorianDate]').click()");
  // The card's shape is obeyed by the Home cards it belongs to (calendar tile, full/compact forecast).
  await js("document.querySelector('#customizeModal [data-hb-card-size=daily][data-hb-size=full]').click()");
  await until('expanded day card',async()=>js("Boolean(document.querySelector('#homeDate .kinan-date-column[data-date-mode=full] .cal-tile'))"));
  await js("document.querySelector('#customizeModal [data-hb-card-size=daily][data-hb-size=compact]').click()");
  await until('compact day card',async()=>js("Boolean(document.querySelector('#homeDate .kinan-date-column[data-date-mode=compact] .date-compact'))"));
  const forecast="weatherData={ok:true,city:'Jeddah',temperature:31,apparent:34,humidity:60,wind:12,code:1,hourly:[0,1,2,3,4,5].map(i=>({time:new Date(Date.now()+i*36e5).toISOString(),code:1,temperature:30+i})),daily:[{date:'2026-11-14',tempMax:34,tempMin:26,code:1},{date:'2026-11-15',tempMax:33,tempMin:25,code:1},{date:'2026-11-16',tempMax:32,tempMin:24,code:1}]};weatherStatus='ready';renderWeather()";
  await js("pref.home.sections.wallpaperPreview=false;save();render()");
  // The weather card has its own page under Home elements.
  await js("document.querySelector('#customizeModal [data-kx-custom=home]').click();document.querySelector('#customizeModal .kx-home-open[data-kx-sub=weather]').click()");
  await js("document.querySelector('#customizeModal [data-hb-card-size=weather][data-hb-size=full]').click()");
  await js(forecast);
  assert(await js("Boolean(document.querySelector('#homeWeather .wx-card.wx-full')&&document.querySelector('#homeWeather .wx-days'))||document.getElementById('homeWeather').dataset.squeezed"),'The expanded weather card draws the full forecast (or stays compact when it would cover a card)');
  await js("document.querySelector('#customizeModal [data-hb-card-size=weather][data-hb-size=compact]').click()");
  await js(forecast);
  assert(await js("Boolean(document.querySelector('#homeWeather .wx-card.wx-compact')&&!document.querySelector('#homeWeather .wx-days'))"),'The compact weather card draws the compact forecast');
  await js("weatherData=null;weatherStatus='unavailable';pref.home.sections.wallpaperPreview=true;save();render()");
  // The search engine is chosen in Settings › Search.
  await js("document.querySelector('#customizeModal [data-close-dialog]').click();kex.openSettings('search')");
  await until('search engines',async()=>js("Boolean(document.querySelector('[data-home-engine=duckduckgo]'))"));
  await js("document.querySelector('[data-home-engine=duckduckgo]').click()");
  await capture('customizer-search-logos');
  await until('engine selection persists',async()=>js("window.kinan.state().then(s=>s.searchEngine==='duckduckgo')"));
  assert(await js("document.querySelectorAll('.engine-option img').length===6"),'Search engine choices have bundled logos');
  assert(await js("!document.querySelector('[data-task-row],.task-item')"),'No task rows are drawn on Home');
  // Sites are added straight from «+»: the choice opens the add-site form, not Customize.
  await js("document.querySelector('#quickSites [data-home-shortcuts-manage]').click()");
  await until('«+» site choice',async()=>js("Boolean(document.querySelector('#homeAddMenu [data-home-add=site]'))"));
  await js("document.querySelector('#homeAddMenu [data-home-add=site]').click()");
  await until('site add form',async()=>js("activeModal==='add-site'&&Boolean(document.getElementById('singleSiteForm'))"));
  await js("document.getElementById('newSiteName').value='Runtime site';document.getElementById('newSiteUrl').value='https://example.com/runtime'");
  await js("document.querySelector('#singleSiteForm [type=submit]').click()");
  await until('direct site added',async()=>js("Array.from(document.querySelectorAll('#quickSites .site')).some(x=>x.title==='Runtime site')"));
  assert(await js("pref.sites.some(s=>s.name==='Runtime site')"),'Add site is live');
  await js("(()=>{const i=pref.sites.findIndex(s=>s.name==='Runtime site');pref.sites.splice(i,1);save();render()})()");
  // My sites are edited inside the appearance window (Home elements › My shortcuts): add one there and see it on Home.
  // Home redraws only while it is shown (the Settings tab is current here), as when the person opens the window from Home.
  await js("window.kinan.home()");
  await until('Home is current again',async()=>js("homeActive()&&!document.getElementById('homeView').hidden"));
  await js("kex.openCustomize('shortcuts')");
  await until('shortcuts page',async()=>js("document.querySelector('#customizeModal .kx-studio')?.dataset.kxStudioPage==='homesearch'"));
  await js("document.getElementById('kxNewSiteName').value='Runtime site 2';document.getElementById('kxNewSiteUrl').value='https://example.com/runtime-2';document.querySelector('#customizeModal [data-kx-site-add]').click()");
  await until('panel site added',async()=>js("Array.from(document.querySelectorAll('#quickSites .site')).some(x=>x.title==='Runtime site 2')"));
  assert(await js("activeModal==='kinan-customize'"),'Adding a site keeps the appearance window open');
  await js("closeDialog();(()=>{const i=pref.sites.findIndex(s=>s.name==='Runtime site 2');pref.sites.splice(i,1);save();render()})()");
  const captureDir=process.env.KINAN_QA_CAPTURE_DIR;
  if(captureDir)fs.mkdirSync(captureDir,{recursive:true});
  windowRef.unmaximize();windowRef.setSize(1366,768);
  // The default-browser bar follows a bookmark import (since b413ccc nothing offers it on first run): the «tidy up» bar
  // comes first, never both, then the default bar, which stays dismissed; dismissing it restores the three chrome rows.
  assert(await js("!document.getElementById('defaultBrowserBar')"),'No default-browser bar before an import');
  assert.equal(await js("kex.openImport()"),true,'The bookmark file is imported');
  await until('tidy-up bar after the import',async()=>js("Boolean(document.getElementById('organizeBookmarksBar'))"));
  assert(await js("!document.getElementById('defaultBrowserBar')"),'One bar at a time');
  await js("document.querySelector('[data-kx-organize-bar=dismiss]').click()");
  await until('default browser bar after the tidy-up bar',async()=>js("Boolean(document.querySelector('#bookmarkBar + #defaultBrowserBar [data-kx-default-bar=set]'))&&!document.getElementById('organizeBookmarksBar')"));
  await js("document.querySelector('[data-kx-default-bar=dismiss]').click()");
  await until('default browser bar dismissed',async()=>js("!document.getElementById('defaultBrowserBar')"));
  assert(await js("kex.defaultBar().then(()=>!document.getElementById('defaultBrowserBar'))"),'A dismissed default-browser bar does not come back');
  for(const language of ['ar','en']){
   await js("setLanguage('"+language+"')");
   for(const theme of ['soft','midnight','system']){
    await js("setTheme('"+theme+"')");
    await new Promise(r=>setTimeout(r,130));
    const g=await js("(()=>{const d=document.getElementById('homeDailyCard').getBoundingClientRect(),r=document.getElementById('homeSports').getBoundingClientRect(),c=document.getElementById('browserChrome').getBoundingClientRect();return{dailyRight:d.right,dailyLeft:d.left,sportsLeft:r.left,sportsRight:r.right,dailyBottom:d.bottom,sportsTop:r.top,shell:c.height}})()");
    assert(Math.round(g.shell)>=130&&Math.round(g.shell)<=136,'Browser chrome includes the enlarged bookmarks bar: '+language+'/'+theme+' '+g.shell);
    // English mirrors Arabic: by default the today card is top end (left in Arabic, right in English) and the sports
    // card bottom start (right in Arabic, left in English).
    assert(language==='ar'?g.dailyRight<g.sportsLeft:g.sportsRight<g.dailyLeft,'Today and sports cards mirror: '+JSON.stringify(g));
    assert(g.dailyBottom<g.sportsTop,'Today card is above the sports card');
    const o=JSON.parse(await js(homeOverlap));assert(!o.bad.length&&!o.scroll,'Home cards and search must not overlap: '+JSON.stringify(o));
    if(captureDir)fs.writeFileSync(path.join(captureDir,'home-'+language+'-'+theme+'.png'),(await windowRef.webContents.capturePage()).toPNG());
   }
  }
  await js("setLanguage('ar')");
  windowRef.setMinimumSize(500,400); // Isolated fixture also checks CSS below the production minimum.
  for(const [width,height] of [[1920,1080],[2560,1440],[3440,1440],[900,720],[660,800]]){
   windowRef.setSize(width,height);await js("render()");await capture('home-'+width+'x'+height);
   const overflow=await js("document.documentElement.scrollWidth>innerWidth");assert(!overflow,'No horizontal page overflow at '+width);
   // Judge the settled layout: under 820px of board the cards become one scrolling column (0.9.132), applied a moment after
   // the resize (read before that, the gear still stood in its wide place and the check passed or failed by timing).
   const narrow=width<820;
   await until('layout settles at '+width,async()=>js("document.querySelector('#homeView .hb-main').classList.contains('hb-narrow')==="+narrow));
   await new Promise(r=>setTimeout(r,400));
   const gear="(()=>{const g=document.getElementById('homeCustomizeFloating'),r=g.getBoundingClientRect();return r.top>=90&&r.bottom<=innerHeight-4&&g.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()";
   // In the column the person scrolls to it with the wheel; in the wide layout it is on screen as it stands.
   if(narrow){const at=await js("(()=>{const r=document.querySelector('#homeView .hb-main').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(Math.min(innerHeight-60,r.y+r.height/2))}})()");
    for(let i=0;i<12&&!(await js(gear));i++){windowRef.webContents.sendInputEvent({type:'mouseWheel',x:at.x,y:at.y,deltaX:0,deltaY:-160,canScroll:true});await new Promise(r=>setTimeout(r,250))}}
   assert(await js(gear),'Home settings gear stays accessible at '+width+': '+await js("JSON.stringify(document.getElementById('homeCustomizeFloating').getBoundingClientRect())"));
   if(width>=900){const o=JSON.parse(await js(homeOverlap));assert(!o.bad.length,'Home cards and search do not overlap at '+width+': '+JSON.stringify(o));
    const aligned=await js("(()=>{const s=document.getElementById('homeSports').getBoundingClientRect();return s.left+s.width/2>innerWidth/2})()");assert(aligned,'Sports card stays on the physical right in Arabic at '+width)}
  }
  windowRef.setSize(1366,768);
  // Download collisions and UI tab stability, using a local loopback fixture
  // in the isolated smoke profile, never real user files or external servers.
  const server=http.createServer((_request,response)=>{
    const body=Buffer.from('KINAN local download fixture');
    response.writeHead(200,{
      'Content-Type':'application/octet-stream',
      'Content-Disposition':'attachment; filename="report.txt"',
      'Content-Length':body.length
    });
    response.end(body);
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  try{
    const url='http://127.0.0.1:'+server.address().port+'/download';
    const ses=require('electron').session.defaultSession;
    async function fixtureDownload(){
      const completed=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Download fixture timed out')),7000);
        const listener=(_event,item)=>{
          if(item.getURL()!==url)return;
          ses.removeListener('will-download',listener);
          item.once('done',(_ev,status)=>{
            clearTimeout(timer);
            if(status!=='completed')return reject(Error('Download status: '+status));
            resolve(item.getSavePath());
          });
        };
        ses.on('will-download',listener);
      });
      windowRef.webContents.downloadURL(url);
      return completed;
    }
    const first=await fixtureDownload(),second=await fixtureDownload();
    assert.notEqual(first,second,'Repeated download silently overwrote another file');
    assert(fs.existsSync(first)&&fs.existsSync(second),'Both fixtures must exist on disk');
    assert.equal(fs.readFileSync(first,'utf8'),'KINAN local download fixture');
    assert.equal(fs.readFileSync(second,'utf8'),'KINAN local download fixture');
    const state=await js("window.kinan.state()");
    assert(state.downloads.filter(x=>x.status==='completed').length>=2,
      'Completed fixture downloads must remain visible in history');
    await js("(()=>{const address=document.getElementById('address');address.focus();address.value='my unsent search query';return true})()");
    await until('navigation settles before non-tab notification',async()=>js("window.kinan.state().then(s=>s.tabs.every(t=>!t.loading))"));
    // The window was resized to 1366 earlier; wait until the page has that width and painted the strip for it, so a
    // late resize event is not mistaken for a repaint caused by the profile change below.
    await until('window settles at 1366 wide',async()=>js("innerWidth===1366"));
    await js("render()");
    await new Promise(resolve=>setTimeout(resolve,250));
    const tabStable=await js("(()=>{window.__tabBeforeDownloadNotification=document.querySelector('#tabs [data-activate]');return Boolean(window.__tabBeforeDownloadNotification)})()");
    assert(tabStable,'At least one tab must exist');
    await js("window.kinan.profileUpdate('Smoke Profile')");
    await new Promise(resolve=>setTimeout(resolve,160));
    assert(await js("document.querySelector('#tabs [data-activate]')===window.__tabBeforeDownloadNotification"),
      'Non-tab state changes must preserve the live tab DOM');
    assert.equal(await js("document.getElementById('address').value"),'my unsent search query',
      'Background profile/download notifications must never overwrite user typing in address bar');
  }finally{await new Promise(resolve=>server.close(resolve))}
  // Real native viewport, groups, native shortcuts and selection deletion.
  const fixture=http.createServer((_request,response)=>{response.setHeader('Content-Type','text/html');response.end('<!doctype html><title>KINAN viewport fixture</title><style>html,body{margin:0;width:100%;height:100%;background:#27a497}</style><input id="edit" value="native editing works">')});
  await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
  try{
    const url='http://127.0.0.1:'+fixture.address().port+'/page';
    const id=await js("window.kinan.newTab("+JSON.stringify(url)+")");
    // The shell is a view too (below the page): the website is the other one.
    const websiteView=()=>windowRef.contentView.children.find(v=>v.webContents&&v.webContents!==windowRef.webContents);
    await until('native webview',async()=>!!websiteView());
    const view=websiteView();
    await until('native page loaded',async()=>view.webContents.executeJavaScript("document.title==='KINAN viewport fixture'"));
    for(const visible of [true,false]){
      await js("pref.sidebarVisible="+visible+";kex.refresh()");
      await new Promise(r=>setTimeout(r,180));
      const area=windowRef.contentView.getBounds(),bounds=view.getBounds();
      // «الشريط الجانبي» «دائماً» on every page (owner, 2026-12-04): the website sits beside its 48px column.
      const column=visible?Math.round(48*area.width/await js('innerWidth')):0,right=await js('document.body.dataset.kxSide==="right"');
      assert.equal(bounds.x,right?0:column,'Website viewport sits beside the «Always» sidebar column (none when it is hidden)');
      assert.equal(bounds.x+bounds.width,area.width-(right?column:0),'Webpage reaches the far edge without a blank band');
      const radius=parseFloat(await js("(()=>{const d=document.createElement('div');d.style.borderRadius='var(--zen-r-page)';document.body.append(d);const r=getComputedStyle(d).borderTopLeftRadius;d.remove();return r})()"));
      assert.equal(bounds.y+bounds.height,area.height+Math.round(radius*windowRef.webContents.getZoomFactor()),'The bottom corner radius is clipped at the window edge');
    }
    await js("window.kinan.shortcutsSet('history','F2')");
    view.webContents.focus();view.webContents.sendInputEvent({type:'keyDown',keyCode:'F2'});view.webContents.sendInputEvent({type:'keyUp',keyCode:'F2'});
    await until('native website custom shortcut',async()=>js("Boolean(document.getElementById('historySelectAll'))"));
    await capture('history-selection');
    await js("closeDialog();window.kinan.shortcutsSet('reset','')");
    const second=await js("window.kinan.newTab("+JSON.stringify(url+'?second')+")");
    await js("window.kinan.groupTab("+id+",'new')");
    const group=await js("window.kinan.state().then(s=>s.tabs.find(t=>t.id==="+id+").groupId)");
    await js("window.kinan.groupTab("+second+","+JSON.stringify(group)+")");
    await js("window.kinan.updateGroup("+JSON.stringify(group)+",{name:'QA group',color:'blue',collapsed:true})");
    const groupState=await js("window.kinan.state()");
    assert(groupState.tabs.some(t=>t.id===groupState.activeId),'Collapse retains current tab');
    await js("window.kinan.groupAction("+JSON.stringify(group)+",'close')");
    await js("window.kinan.restoreTab()");
    const restored=await js("window.kinan.state()");assert.equal(restored.tabs.filter(t=>t.groupId===group).length,2,'Undo restores the entire closed group');
    await until('restored navigation finishes',async()=>js("window.kinan.state().then(s=>s.tabs.filter(t=>t.groupId==="+JSON.stringify(group)+").every(t=>!t.loading))"));
    await until('native history records',async()=>js("window.kinan.historyQuery().then(rows=>rows.length>=2)"));
    await until('restored renderer state',async()=>js("browser.activeId==="+restored.activeId));
    await js("historyManager()");await until('history query',async()=>js("historyRows.length>=2&&activeModal==='history-search'"));
    await js("document.getElementById('historySelectAll').click()");
    assert(await js("document.querySelectorAll('[data-history-select]:checked').length===historyRows.length"),'Select-all covers current results');
    await js("void deleteHistorySelection()");
    await until('history delete confirmation',async()=>js("Boolean(document.querySelector('#confirmRoot [data-kinan-confirm=yes]'))"));
    await js("document.querySelector('#confirmRoot [data-kinan-confirm=yes]').click()");
    await until('selected history deleted',async()=>js("historyRows.length===0"));
    await js("closeDialog();window.kinan.home()");
  }finally{await new Promise(resolve=>fixture.close(resolve))}
  // Critical regressions: UI must not silently fail before registering events.
  assert(!problems.some(p=>/Uncaught|ReferenceError|SyntaxError|Preload|Renderer crashed/i.test(p)),
    'Fatal renderer/preload errors: '+problems.join(' | '));
}
run().then(()=>finish(),finish);
