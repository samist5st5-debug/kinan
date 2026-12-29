'use strict';
// Owner 2026-12-21: «the corners differ between Settings, Bookmarks, Home and a website». Every page meets the bars with one
// corner, the shared --zen-r-page (ui/kinan-motion.css, 8px × 1.25 on the corner setting, whole pixels): a website's native
// view (electron/view-layout.js, floating-corners.js PAGE_RADIUS), Home's card, the Settings and Bookmarks pages. Inside them
// the main card is --zen-r-card, the page's search field --zen-r-page and the chosen navigation row --zen-r-in. For each
// corner setting (sharp, soft, round), language (ar, en) and side panel side (left, right) the computed corners must be
// equal across the four pages, and the page card must start beside the pinned side bar (no bar inside the card).
// Run: npm run check:page-corners
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-corners-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
const site=path.join(profile,'site.html');fs.writeFileSync(site,'<!doctype html><title>corner fixture</title><body style="margin:0;background:#fff">site</body>');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const {PAGE_RADIUS,SCALE}=require('../electron/floating/floating-corners.js');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL page corners deadline');app.exit(1)},240000);
// A token's pixels (an unregistered custom property reads back as its text, so it is resolved on a probe's corner).
const TOKENS=`(()=>{const d=document.createElement('div');document.body.append(d);const px=t=>{d.style.borderRadius='var('+t+')';return parseFloat(getComputedStyle(d).borderTopLeftRadius)};
 const o={page:px('--zen-r-page'),card:px('--zen-r-card'),row:px('--zen-r-in')};d.remove();return o})()`;
// Both top corners of an element, and its box beside the side bar.
const READ=`(()=>{const q=s=>document.querySelector(s),top=s=>{const e=q(s);if(!e||!e.getClientRects().length)return null;const c=getComputedStyle(e);return [parseFloat(c.borderTopLeftRadius),parseFloat(c.borderTopRightRadius)]};
 const box=s=>{const e=q(s);if(!e)return null;const r=e.getBoundingClientRect();return{left:r.left,right:r.right}};
 return{home:top('#homeView .background'),settings:top('#settingsView'),bookmarks:top('#bookmarkExplorerView'),
  settingsCard:top('#settingsView .kx-settings-layout'),bookmarksCard:top('#bookmarkExplorerView .bm-workspace'),
  settingsSearch:top('#settingsView .kx-settings-search'),bookmarksSearch:top('#bookmarkExplorerView .bm-search'),homeSearch:top('#quickSearch'),
  settingsRow:top('#settingsView .kx-settings-nav .selected'),bookmarksRow:top('#bookmarkExplorerView .bm-folder.selected'),
  frame:document.documentElement.classList.contains('page-framed')?parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--page-frame-r')):null,
  bar:box('#quickSidebar'),settingsBox:box('#settingsView'),bookmarksBox:box('#bookmarkExplorerView'),homeBox:box('#homeView .background'),right:document.body.dataset.kxSide==='right'}})()`;
const both=(got,want,label)=>{assert(got,label+': not shown');assert.deepEqual(got.map(v=>Math.round(v*100)/100),[want,want].map(v=>Math.round(v*100)/100),label)};
// The page card starts where the pinned bar ends (its corner is beside the bar, never under it).
const beside=(g,boxName,label)=>{const b=g[boxName];assert(b&&g.bar,label+': no box');assert(Math.abs(g.right?b.right-g.bar.left:b.left-g.bar.right)<=1,label+': the card starts beside the side bar '+JSON.stringify({bar:g.bar,box:b}))};
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:820});await pause(400);
 await js(`(()=>{const st=document.createElement('style');st.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(st);return 1})()`);
 const nativeRadius=()=>{const v=win.contentView.children.find(c=>c!==win.webContents&&c.kinanRadius!=null&&c.getBounds().width>200);return v?v.kinanRadius:null};
 let n=0;
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  for(const side of ['left','right']){
   await js('pref.sidebarVisible=true;pref.sidebarAutoHide=false;pref.sidebarSide='+JSON.stringify(side)+';kex.sync();render();1');
   await until(side+' side',()=>js('document.body.dataset.kxSide==='+JSON.stringify(side)));
   for(const corner of Object.keys(SCALE)){
    await js('pref.look.radius='+JSON.stringify(corner)+';save();kex.appearance();1');
    await until(corner,()=>js('document.body.dataset.lookRadius==='+JSON.stringify(corner)));
    const label=lang+' '+side+' '+corner,t=await js(TOKENS);
    assert.equal(t.page,PAGE_RADIUS[corner],label+': --zen-r-page is the native page corner (floating-corners.js PAGE_RADIUS)');
    assert.equal(Math.round(t.card*100),Math.round(t.row*200),label+': --zen-r-card is twice --zen-r-in');
    await js('document.getElementById("home").click();1');await until('home',()=>js('!document.getElementById("homeView").hidden'));await pause(250);
    let g=await js(READ);both(g.home,t.page,label+' Home card');both(g.homeSearch,t.page,label+' Home search');beside(g,'homeBox',label+' Home');
    await js('kex.openSettings("profile");1');await until('settings',()=>js('!document.getElementById("settingsView").hidden&&!!document.querySelector("#settingsView .kx-settings-nav .selected")'));await pause(250);
    g=await js(READ);both(g.settings,t.page,label+' Settings page');both(g.settingsCard,t.card,label+' Settings card');both(g.settingsSearch,t.page,label+' Settings search');both(g.settingsRow,t.row,label+' Settings chosen row');beside(g,'settingsBox',label+' Settings');
    await js('openBookmarksExplorer();1');await until('bookmarks',()=>js('!document.getElementById("bookmarkExplorerView").hidden&&!!document.querySelector(".bm-folder.selected")'));await pause(250);
    g=await js(READ);both(g.bookmarks,t.page,label+' Bookmarks page');both(g.bookmarksCard,t.card,label+' Bookmarks card');both(g.bookmarksSearch,t.page,label+' Bookmarks search');both(g.bookmarksRow,t.row,label+' Bookmarks chosen row');beside(g,'bookmarksBox',label+' Bookmarks');
    await js('navigate('+JSON.stringify('file://'+site)+');1');
    await until('website framed',async()=>(await js(READ)).frame===t.page&&nativeRadius()===t.page);
    console.log('ok  ',label,'page',t.page,'card',t.card,'row',t.row);n++;
   }
  }
 }
 assert.equal(n,12);
 console.log('PASS page corners runtime');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
