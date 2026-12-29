'use strict';
// Command bar on real Electron: the shortcut opens it, a typed Arabic sentence previews then runs, closing can be
// undone, a site named from the bar is found again by that name, tabs move to a new window and come back, and a
// group gets the name from the sentence. Pages are local (site hosts are mapped to 127.0.0.1), nothing reaches the web.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-command-bar-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP www.aramex.com 127.0.0.1, MAP track.example.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win,server;
const js=(code,w=win)=>w.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+label)}
const shells=()=>BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/ui/index.html'));
async function say(text){
 await js('openCommandBar()');
 await until('bar open',()=>js('activeModal==="command-bar"&&!!document.getElementById("commandInput")'));
 await pause(150); // windows and names arrive after the first paint
 await js('(()=>{const i=document.getElementById("commandInput");i.value='+JSON.stringify(text)+';i.dispatchEvent(new Event("input",{bubbles:true}))})()');
 const preview=await js('document.querySelector(".command-row[aria-selected=true]")?.textContent||document.querySelector(".command-row")?.textContent||""');
 await js('document.getElementById("commandInput").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))');
 await until('bar closed',()=>js('activeModal!=="command-bar"'));
 return preview;
}
const tabs=(w=win)=>js('api.state().then(s=>s.tabs.map(t=>({id:t.id,url:t.url,title:t.title,groupId:t.groupId})))',w);
const deadline=setTimeout(()=>{console.error('FAIL command bar deadline');app.exit(1)},150000);
(async()=>{try{
 server=http.createServer((req,res)=>{const title=req.url.startsWith('/track')?'Shipment '+req.url.slice(-1)+' | Aramex':'Dashboard';
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>'+title+'</title><h1>'+title+'</h1>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 const port=server.address().port,yt=n=>'http://www.aramex.com:'+port+'/track?n='+n,track='http://track.example.com:'+port+'/dashboard';
 await until('shell',async()=>{win=shells()[0];return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof openCommandBar==="function"')});
 for(const url of [yt(1),yt(2),track])await js('api.newTab('+JSON.stringify(url)+')');
 await until("pages titled",async()=>(await tabs()).filter(t=>/Aramex|Dashboard/.test(t.title)).length===3).catch(async e=>{console.log(JSON.stringify(await tabs()));throw e});

 // The shortcut opens the bar through the shared command registry.
 await js('api.shortcutRun("commandBar")');
 await until('shortcut opens the bar',()=>js('activeModal==="command-bar"'));
 await until('command options',()=>js('!!document.getElementById("commandRow1")'));
 // the one keyboard cursor is the shared highlight (kinan-motion.js): the pill sits under exactly one row (no focus ring)
 const ring=()=>js('(()=>{const p=document.querySelector("#commandResults .km-hl.km-on");if(!p)return [];const a=p.getBoundingClientRect();return [...document.querySelectorAll(".command-row")].filter(e=>{const b=e.getBoundingClientRect();const y=a.top+a.height/2;return a.height>4&&y>b.top&&y<b.bottom}).map(e=>e.id)})()');
 for(const [keyCode,id] of [['Down',0],['Tab',0],['Tab',1]]){
  for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode});
  await until('one command cursor after '+keyCode+' to '+id,async()=>{const ids=await ring();return ids.length===1&&ids[0]==='commandRow'+id},1500);
 }
 await js('closeDialog()');

 // Close by site, with the preview naming the count, then undo.
 const preview=await say('أغلق كل تبويبات أرامكس');
 assert.match(preview,/إغلاق 2 تبويب/,'preview: '+preview);
 await until('aramex closed',async()=>!(await tabs()).some(t=>t.url.includes('aramex')));
 const undo=await say('');
 assert.match(undo,/تراجع/,'undo row first: '+undo);
 await until('aramex back',async()=>(await tabs()).filter(t=>t.url.includes('aramex')).length===2);

 // Name a site from the bar, then reach it by that name.
 const trackId=(await tabs()).find(t=>t.url.includes('track.example.com')).id;
 await js('api.activate('+trackId+')');await until('track active',()=>js('api.state().then(s=>s.activeId==='+trackId+')'));
 await say('سمّ هذا التبويب منصة التتبع');
 assert.deepEqual(await js('api.commandAliases()'),{'track.example.com':'منصة التتبع'});
 const other=(await tabs()).find(t=>t.url.includes('aramex')).id;
 await js('api.activate('+other+')');await until('other active',()=>js('api.state().then(s=>s.activeId==='+other+')'));
 await say('افتح منصة التتبع');
 await until('switched by name',()=>js('api.state().then(s=>s.activeId==='+trackId+')'));

 // Move to a new window, then bring that window's tabs back here.
 await say('انقل منصة التتبع لنافذة جديدة');
 await until('second window',()=>shells().length===2);
 const second=shells().find(w=>w!==win);
 await until('track in the new window',async()=>(await tabs(second)).some(t=>t.url.includes('track.example.com')));
 assert.ok(!(await tabs()).some(t=>t.url.includes('track.example.com')),'moved, not copied');
 assert.deepEqual((await js('api.commandWindows()')).map(w=>[w.index,w.current]),[[1,true],[2,false]]);
 await say('اجمع كل تبويبات النافذة الثانية هنا');
 await until('window gathered',()=>shells().length===1);
 await until('track back',async()=>(await tabs()).some(t=>t.url.includes('track.example.com')));

 // A group named from the sentence.
 await say('اجمع تبويبات أرامكس باسم شحنات');
 await until('grouped',async()=>{const s=await js('api.state()');const ids=s.tabs.filter(t=>t.url.includes('aramex')).map(t=>t.groupId);return ids.length===2&&ids[0]&&ids[0]===ids[1]&&s.groups.find(g=>g.id===ids[0])?.name==='شحنات'});

 // Phase two: everything in KINAN through the same bar.
 await say('الوضع الداكن');
 await until('dark theme',()=>js('pref.theme==="midnight"'));
 await say('غير اللون إلى أزرق');
 await until('blue accent',()=>js('pref.look.accent==="highNoon"')); // «أزرق» is High Noon since Blue Hour was folded (2026-12-21); the old id 'blue' is retired
 await say('اخف زر الالتقاط');
 await until('screenshot button hidden',()=>js('!pref.toolbarItems.includes("screenshot")'));
 await say('أظهر زر الالتقاط');
 await until('screenshot button back',()=>js('pref.toolbarItems.includes("screenshot")'));
 await say('أوقف مانع الإعلانات');
 await until('blocker off',()=>js('api.state().then(s=>s.adBlockEnabled===false)'));
 await say('شغل المانع');
 await until('blocker on',()=>js('api.state().then(s=>s.adBlockEnabled===true)'));
 await say('افتح إعدادات الخصوصية');
 await until('privacy settings',async()=>(await tabs()).some(t=>t.url==='kinan://settings'));

 // An unclear sentence offers close commands instead of acting.
 await js('openCommandBar()');await until('bar',()=>js('!!document.getElementById("commandInput")'));
 await js('(()=>{const i=document.getElementById("commandInput");i.value="التنزيلات";i.dispatchEvent(new Event("input",{bubbles:true}))})()');
 assert.ok(await js('[...document.querySelectorAll(".command-row")].some(r=>r.textContent.includes("التنزيلات"))'),'suggests the downloads command');
 await js('closeDialog()');

 console.log('PASS command bar runtime: shortcut opens it, Arabic sentences preview and run, close then undo, own site names, move to a new window and gather back, named group; theme, color, toolbar button, ad blocker and settings from phase two; suggestions.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(error){console.error('FAIL command bar runtime:',error);clearTimeout(deadline);app.exit(1)}})();
