'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Real chrome/preload IPC and downloads. VPN transport is a fixture; no real tunnel is claimed.
const {app,BrowserWindow,session,webContents,dialog,shell}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');

const directory=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-tools-'));
fs.writeFileSync(path.join(directory,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:true,vpnSelection:'kinan'}));
app.setPath('userData',directory);app.setPath('downloads',directory);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
let vpnOn=false,connects=0,disconnects=0,fetches=0,opened='';
require('../electron/vpn/browser-vpn.js').createBrowserVpn=()=>({state:()=>({status:vpnOn?'connected':'disconnected',available:true,verified:vpnOn}),active:()=>vpnOn,applySession:async()=>{},applyContents:()=>{},credentialsFor:()=>null,tunnelExited(){},healthCheck:()=>({ok:true}),async connect(){vpnOn=true;connects++;return{ok:true}},async disconnect(){vpnOn=false;disconnects++;return{ok:true}}});
require('../electron/service-fetch.js').createServiceFetch=()=>async url=>{
 if(String(url).includes('sponsor.ajay.app')){fetches++;return new Response(JSON.stringify([{videoID:'abcdefghijk',segments:[{UUID:'fixture',category:'sponsor',actionType:'skip',segment:[2,8]}]}]))}
 return new Response('{}',{status:503});
};
shell.openPath=async file=>{opened=file;return ''};dialog.showSaveDialog=async()=>({canceled:false,filePath:path.join(directory,'floating.txt')});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=(w,code)=>w.webContents.executeJavaScript(code,true);
async function until(label,fn){const end=Date.now()+15000;while(Date.now()<end){try{if(await fn())return}catch{}await pause(35)}throw Error('Timeout '+label)}
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating tools deadline\n');app.exit(1)},85000);
(async()=>{try{
 await app.whenReady();await session.defaultSession.protocol.handle('https',request=>{
  if(request.url.includes('/file'))return new Response('floating download fixture',{headers:{'content-type':'application/octet-stream','content-disposition':'attachment; filename="floating.txt"'}});
  return new Response('<!doctype html><title>Floating bookmark fixture</title><meta itemprop="channelId" content="UCbbbbbbbbbbbbbbbbbbbbbb"><div id="movie_player"><video class="html5-main-video"></video><div class="ytp-progress-bar-container"></div></div>',{headers:{'content-type':'text/html'}});
 });
 let normal,bar;await until('normal',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&js(normal,'typeof kinan!=="undefined"&&kinan.state().then(s=>s.activeId)')});
 await until('bar',()=>{bar=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/electron/floating/floating-bar.html'));return bar&&js(bar,'typeof floating!=="undefined"')});
 // The address uses the remaining room after navigation and the visible tools.
 const layout=()=>js(bar,'({shown:[...document.querySelectorAll(".tools [data-action]")].filter(b=>!b.hidden&&b.offsetWidth).map(b=>b.dataset.action),more:!document.querySelector(".tools .more").hidden,field:Math.round(document.getElementById("search").getBoundingClientRect().width),width:innerWidth,clipped:(()=>{const n=document.querySelector(".tools").getBoundingClientRect();return [...document.querySelectorAll(".tools button")].filter(b=>!b.hidden).some(b=>{const r=b.getBoundingClientRect();return r.left<n.left-1||r.right>n.right+1})})()})');
 {const b=bar.getBounds();bar.setBounds({...b,width:1040});
  await js(normal,'pref.toolbarItems=["home","adblock","private","vpn","videoSkip","screenshot","settings","bookmarks","canvas"];save();applyToolbarItems();true');
  let l;await until('overflow «…»',async()=>{l=await layout();return l.more&&Math.abs(l.width-1040)<=2&&l.shown.length>2});
  assert(l.field>=144,'readable address field');assert(!l.clipped,'no tool cut off');assert(l.shown.length-2<=6,'at most six add-on tools in the bar');
  assert.deepEqual(l.shown.slice(0,-2),['adblock','private','vpn','video-skip','screenshot','settings','bookmarks'].slice(0,l.shown.length-2),'main toolbar order');
  bar.setBounds({...bar.getBounds(),width:1400});let w;await until('six at most in a wide bar',async()=>{w=await layout();return Math.abs(w.width-1400)<=2&&w.shown.length===8});
  assert(w.more&&w.field>l.field,'a wide bar keeps the extra tool in the menu and expands the address');
  bar.setBounds({...bar.getBounds(),width:500});let n;await until('relayout on resize',async()=>{n=await layout();return Math.abs(n.width-500)<=2&&!n.clipped&&n.shown.length<l.shown.length});
  assert(n.field>=143,'the field stays readable in a narrower bar');assert(n.more&&!n.clipped&&n.shown.length<l.shown.length,'fewer tools, the rest behind «…»');
  await js(bar,'document.querySelector(".tools .more").click()');let menu;
  await until('«…» menu',()=>{menu=BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/electron/floating/floating-tools.html'));return menu&&js(menu,'document.querySelectorAll(".tool").length>0')});
  const rows=await js(menu,'[...document.querySelectorAll(".tool")].map(r=>[r.dataset.id,r.textContent.trim().length>0,!!r.querySelector("svg")])');
  assert.deepEqual(rows.map(r=>r[0]),['adblock','private','vpn','video-skip','screenshot','settings','bookmarks'].slice(n.shown.length-2),'menu holds exactly the overflow, in order');assert(rows.every(r=>r[1]&&r[2]),'each row has a name and an icon');
  void js(menu,'void floating.action("tools-close")').catch(()=>{});await until('menu closed',()=>menu.isDestroyed());
  const setSparse=()=>js(normal,'pref.toolbarItems=["adblock","vpn","videoSkip"];save();applyToolbarItems();true');
  const sparseFits=async dense=>{const x=await layout();return !x.more&&x.shown.length===5&&x.width===dense.width&&x.field>dense.field;};
  await setSparse();await until('Arabic address grows with fewer tools at 500px',()=>sparseFits(n));
  await js(normal,'kinan.setLanguage("en")');
  await until('English tools layout',()=>js(bar,'document.documentElement.dir==="ltr"'));
  await js(normal,'pref.toolbarItems=["adblock","private","vpn","videoSkip","screenshot","settings","bookmarks"];save();applyToolbarItems();true');
  let english;await until('English tool overflow at 500px',async()=>{english=await layout();return english.width===n.width&&english.more&&!english.clipped;});
  await setSparse();await until('English address grows with fewer tools at 500px',()=>sparseFits(english));
  await js(normal,'kinan.setLanguage("ar")');
  await until('Arabic tools layout restored',()=>js(bar,'document.documentElement.dir==="rtl"'));
  bar.setBounds(b)}
 // The ad blocker's button opens its block report (as the main toolbar's does); its switch is the shared one.
 const card=async(file,action)=>{assert.equal(await js(bar,'floating.action('+JSON.stringify(action)+')'),true);let w;await until(file,()=>{w=BrowserWindow.getAllWindows().find(x=>!x.isDestroyed()&&x.webContents.getURL().endsWith('/electron/floating/'+file));return w&&js(w,'typeof floating!=="undefined"&&document.querySelectorAll("#list > *").length>0')});return w};
 {const report=await card('floating-adblock.html','adblock');
  assert.equal(await js(report,'floating.action("adblock-toggle")'),true);assert.equal((await js(normal,'kinan.adblockStatus()')).enabled,false);
  assert.equal(await js(report,'floating.action("adblock-toggle")'),true);assert.equal((await js(normal,'kinan.adblockStatus()')).enabled,true);
  void js(report,'void floating.action("panel-close")').catch(()=>{});await until('report closed',()=>report.isDestroyed())}
 assert.equal(await js(bar,'floating.action("vpn")'),true);assert(vpnOn);assert.equal(connects,1);
 assert.equal(await js(bar,'floating.action("vpn")'),true);assert(!vpnOn);assert.equal(disconnects,1);
 assert.equal(await js(bar,'floating.navigate("https://www.youtube.com/watch?v=abcdefghijk")'),true);
 const page=webContents.getAllWebContents().find(w=>w.getURL().includes('watch?v=abcdefghijk'));assert(page);
 await until('SponsorBlock request from floating player',()=>fetches>0);
 await page.executeJavaScriptInIsolatedWorld(999,[{code:'(()=>{const v=document.querySelector("video");Object.defineProperty(v,"duration",{value:90});Object.defineProperty(v,"paused",{get:()=>false});Object.defineProperty(v,"seeking",{get:()=>false});Object.defineProperty(v,"currentTime",{value:3,writable:true});v.dispatchEvent(new Event("timeupdate"))})()'}]);
 await until('actual segment skipped',()=>page.executeJavaScriptInIsolatedWorld(999,[{code:'document.querySelector("video").currentTime>=8'}]));
 {const skip=await card('floating-video-skip.html','video-skip');
  assert.equal(await js(skip,'floating.action("video-skip-toggle")'),true);assert.equal((await js(normal,'kinan.videoSkipSettings()')).enabled,false);
  assert.equal(await js(skip,'floating.action("video-skip-toggle")'),true);assert.equal((await js(normal,'kinan.videoSkipSettings()')).enabled,true);
  void js(skip,'void floating.action("panel-close")').catch(()=>{});await until('video skip closed',()=>skip.isDestroyed())}
 // The star adds the page, a second press removes it, a third adds it back (one entry, never a duplicate).
 const starred=async()=>(await js(normal,'kinan.state()')).bookmarks.filter(b=>b.url.includes('watch?v=abcdefghijk')).length;
 assert.equal(await js(bar,'floating.action("bookmark")'),true);assert.equal(await starred(),1);assert.equal(await js(bar,'floating.action("bookmark")'),true);assert.equal(await starred(),0);
 assert.equal(await js(bar,'floating.action("bookmark")'),true);assert.equal(await starred(),1);
 assert.equal(await js(bar,'floating.action("downloads")'),true);let downloads;
 await until('standalone downloads',()=>{downloads=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/electron/floating/floating-downloads.html'));return downloads&&js(downloads,'typeof floating!=="undefined"')});
 const fromPanel=await js(downloads,'floating.navigate("https://malicious.test").then(()=>"unexpected",e=>e.message)');assert.match(fromPanel,/Unauthorized UI sender/);
 normal.close();await until('main closed independently',()=>normal.isDestroyed());assert(!bar.isDestroyed());
 page.downloadURL('https://fixture.test/file');await until('download without main',()=>fs.existsSync(path.join(directory,'floating.txt')));
 let items;await until('download finished in standalone list',async()=>{items=await js(downloads,'floating.action("downloads-state")');return items.items.some(x=>x.status==='completed'&&x.filename==='floating.txt')});
 const item=items.items.find(x=>x.filename==='floating.txt');assert.equal(await js(downloads,'floating.action("download-open-file",'+JSON.stringify({id:item.id})+')'),true);assert.equal(opened,path.join(directory,'floating.txt'));
 void js(downloads,'void floating.action("downloads-close")').catch(()=>{});await until('download panel closed',()=>downloads.isDestroyed());
 new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 void js(bar,'void floating.action("close")').catch(()=>{});await until('close persists disabled',()=>bar.isDestroyed());
 // The switch is saved by the debounced background writer (main.js persist(): ~300 ms, temp file + rename), not at once:
 // wait for the saved profile instead of reading it the instant the bar is gone.
 const saved=async()=>{try{return (await readFixtureProfile(directory)).floatingBrowserEnabled}catch{return undefined}};
 await until('close persists disabled on disk',async()=>(await saved())===false);assert.equal((await saved()),false);
 fs.writeSync(1,'PASS floating tools Electron: flexible address field, «…» overflow (six max, resize and list-change relayout, glass menu rows), shared adblock toggle from the block report card, selected VPN connect/disconnect fixture, real SponsorBlock preload skip and disable/re-enable from its card, star add/remove/add, standalone downloads after main closes, completed-file open, panel channel restriction, persistent X close. Production VPN not exercised.\n');
 clearTimeout(deadline);app.exit(0);
}catch(error){fs.writeSync(2,'FAIL floating tools '+error.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
