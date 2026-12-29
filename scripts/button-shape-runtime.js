'use strict';
// Live check (owner, Windows 0.9.166/0.9.167, bug 5 as he meant it): the buttons inside KINAN's own popups, panels, sheets
// and dialogs (the × of the downloads popup, its trash, a sheet's back arrow, a dialog's ×…) take the corner chosen in
// Customize (sharp / soft / round), the same as the toolbar's buttons (--r-sm, 9px × --r-k). The window's own buttons
// (minimise, maximise, close) are NOT part of it: they stay as they were before 6fa060a9 (square fill, 0px), for every
// choice. Arabic and English.
// Run: npm run check:button-shape
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-button-shape-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL button shape deadline');app.exit(1)},150000);
// The corner the fill is drawn with: the inner (padding-box) radius, so a transparent inset border is allowed.
const RADIUS='const rad=e=>{const s=getComputedStyle(e);return Math.max(0,parseFloat(s.borderTopLeftRadius)-parseFloat(s.borderTopWidth))},outer=e=>parseFloat(getComputedStyle(e).borderTopLeftRadius);';
const WINDOW=`(()=>{${RADIUS}return{toolbar:rad(document.getElementById('back')),min:rad(document.getElementById('windowMinimize')),max:rad(document.getElementById('windowMaximize')),close:rad(document.getElementById('windowClose'))}})()`;
// Every small icon-only button (an svg, no words, at most 44px) that a popup / panel / sheet / dialog draws, wherever it sits
// in it (header × / trash / back, a row's action, a bar's button).
const ICONS=`(()=>{${RADIUS}const out=[];
 for(const b of document.querySelectorAll('button')){
  // The custom gradient picker (.kx-grad, its round colour wheel and ±) is off-limits by the owner's rule; the spatial canvas too.
  if(b.closest('#browserChrome,#quickSidebar,#homeView,#settingsView,#bookmarkExplorerView,.window-controls,#kinanCanvas,.kx-grad,.kx-saved-grad'))continue;
  const r=b.getBoundingClientRect();if(!r.width||!r.height||r.width>44||r.height>44)continue;
  if(!b.querySelector('svg')||(b.textContent||'').trim())continue;
  const s=getComputedStyle(b);if(s.visibility==='hidden'||s.display==='none')continue;
  const owner=b.closest('[id]');out.push({name:(owner?.id||'?')+' '+(String(b.className||'')||Object.keys(b.dataset).join(',')||b.id||b.ariaLabel),r:rad(b),o:outer(b),h:r.height});
 }return out})()`;
const SURFACES=[
 ['downloads popup','openDownloadsPopover()','#downloadsPopover:not([hidden]) [data-download-popover-close]'],
 // The owner's screenshot: rows with their own actions (delete, open the page, folder, retry…).
 ['downloads popup rows',"browser.downloads=[{id:'s1',filename:'KINAN-3-main.zip',status:'completed',receivedBytes:8,totalBytes:8,path:'/tmp/KINAN-3-main.zip',url:'https://example.com/a.zip',startTime:Date.now()},{id:'s2',filename:'Resolve.zip',status:'interrupted',receivedBytes:4,totalBytes:8,url:'https://example.com/b.zip',startTime:Date.now()-5000}];closeDownloadsPopover();openDownloadsPopover()",'#downloadsPopover:not([hidden]) .recent-file-actions button'],
 ['history','historyManager()','#dialogRoot .dialog-close'],
 ['bookmarks','bookmarksManager()','#dialogRoot .dialog-close'],
 ['downloads sheet','downloadManager()','#dialogRoot .dialog-close'],
 ['sessions','sessionsManager()','#dialogRoot .dialog-close'],
 ['notes','notesManager()','#dialogRoot .dialog-close'],
 ['question dialog',"kinanConfirm('?',{confirmLabel:'kxConfirmOk'})",'#confirmRoot .dialog-close'],
 ['customize','kex.openCustomize()','#customizeModal .kx-custom-close'],
 ['customize section',"kex.openCustomize('colors')",'#customizeModal .kx-studio-back'],
 ['update card','openUpdateDialog()','#updateCard .kx-upd-x'],
 ['add-ons panel','openAddonsLauncher()','#addonsLauncher:not([hidden]) button'],
 ['reader settings','openReaderSettings()','#readerPopover:not([hidden]) [data-reader-close]'],
];
const CLOSE_ALL=`try{closeDialog()}catch{};try{closeDownloadsPopover()}catch{};try{closeReaderSettings()}catch{};try{closeUpdateCard()}catch{};try{closeAddonsLauncher()}catch{};
 document.querySelector('#confirmRoot .dialog-close')?.click();1`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 const before=await js('document.body.dataset.lookRadius||""');
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(300);
  // 1. The window's own buttons stay as before 6fa060a9: square, whatever the choice.
  for(const shape of ['sharp','soft','round']){
   await js(`document.body.dataset.lookRadius=${JSON.stringify(shape)};1`);await pause(80);
   const w=await js(WINDOW);assert(w.toolbar>0,lang+' '+shape+': toolbar button corner read');
   for(const k of ['min','max','close'])assert.equal(w[k],0,lang+' '+shape+': the window button '+k+' keeps its square fill (as before 6fa060a9), corner '+w[k]+'px');
  }
  // 2. Every popup / panel / sheet / dialog icon button follows the choice like the toolbar's.
  for(const [label,open,anchor] of SURFACES){
   await js(CLOSE_ALL);await pause(250);
   await js('(async()=>{'+open+'})();1');await until(label+' open',()=>js(`[...document.querySelectorAll(${JSON.stringify(anchor)})].some(e=>e.getBoundingClientRect().width>0)`));await pause(200);
   const seen={};
   for(const shape of ['sharp','soft','round']){
    await js(`document.body.dataset.lookRadius=${JSON.stringify(shape)};1`);await pause(80);
    const tool=(await js(WINDOW)).toolbar,icons=await js(ICONS);
    assert(icons.length,lang+' '+label+': has icon buttons');
    // The shared icon button (.k-ib) draws a 1px border around the same outer corner as the toolbar's (--btn-r): either corner may match.
    for(const b of icons)assert(Math.abs(b.r-tool)<0.6||Math.abs(b.o-tool)<0.6,lang+' '+label+' '+shape+': «'+b.name+'» corner '+b.r+'px = toolbar '+tool+'px');
    seen[shape]=icons.length;
   }
   console.log('  ok '+lang+' '+label+' ('+seen.soft+' buttons)');
  }
  await js(CLOSE_ALL);await pause(250);
  console.log('OK button shape '+lang);
 }
 await js(`document.body.dataset.lookRadius=${JSON.stringify(before)}||'soft';1`);
 console.log('PASS button shape runtime');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
