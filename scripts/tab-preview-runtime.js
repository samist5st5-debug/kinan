'use strict';
// Live check of the tab hover card (ui/app-tab-preview.js) with real mouse input on the shell, over a website and
// over Home, in Arabic and English. On Windows the card showed its text for a moment and vanished, and its picture
// never came: the passive raise took the shell out of the window and put it back on top, which sends the hovered tab a
// mouseleave and the shell a blur, so the card hid itself, the shell dropped back, the pointer came back over the tab
// and the card showed again, in a loop, each time before its picture arrived. This checks that:
//  - the card stays up (title, site and picture) for as long as the pointer rests on the tab;
//  - showing it never takes the shell out of the window (a passive raise only reorders the views);
//  - the page keeps the keyboard while the card shows;
//  - a leave or blur that arrives right after the raise (what Windows sends) does not close it, a real move off the
//    strip does, and so does a press on a tab.
// Run: npm run check:tab-preview
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tab-preview-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const page=(title,color)=>`<!doctype html><title>${title}</title><body style="margin:0;background:${color};color:#fff;font:bold 40px sans-serif;display:grid;place-items:center;height:100vh"><div>${title}<br><input id="field"></div></body>`;
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(req.url.includes('blue')?page('Blue site','#2563eb'):page('Orange site','#ea580c'))}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});
const tabCenter=id=>js(`(()=>{const r=document.querySelector('#tabs [data-activate="${id}"]').getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
const card=()=>js(`(()=>{const c=document.getElementById('tabPreview');if(!c||c.hidden)return null;const img=c.querySelector('.tab-preview-shot:not([hidden]) img');
 return{title:c.querySelector('strong')?.textContent||'',host:c.querySelector('span')?.textContent||'',image:!!(img&&img.complete&&img.naturalWidth>0)}})()`);
const pageContents=()=>win.contentView.children.map(v=>v.webContents).filter(wc=>wc&&wc!==win.webContents&&/^http:\/\/127\.0\.0\.1/.test(wc.getURL()));
const deadline=setTimeout(()=>{console.error('FAIL tab preview deadline');app.exit(1)},170000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 // Count every time the shell is taken out of the window while a card shows.
 let shellRemovals=0;const remove=win.contentView.removeChildView.bind(win.contentView);
 win.contentView.removeChildView=view=>{if(view?.webContents===win.webContents)shellRemovals++;return remove(view)};
 const port=server.address().port,url=n=>`http://127.0.0.1:${port}/${n}`;
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('kinan.state().then(s=>Promise.all(s.tabs.slice(1).map(t=>kinan.closeTab(t.id))))');await pause(300);
  await js('pref.tabHoverPreview=true;pref.tabPreviewImages=true');
  await js(`kinan.state().then(s=>kinan.navigate(s.activeId,${JSON.stringify(url('blue'))}))`);
  await until('blue loaded',()=>js('browser.tabs[0].title==="Blue site"'));
  const blueId=await js('browser.tabs[0].id');
  // The pointer enters the strip (the window starts taking pictures), then another tab comes to the front.
  move({x:5,y:5});const blueTab=await tabCenter(blueId);move(blueTab);await pause(700);
  await js(`kinan.newTab(${JSON.stringify(url('orange'))})`);
  await until('orange in front',()=>js('browser.tabs.length===2&&browser.tabs[1].title==="Orange site"&&browser.activeId===browser.tabs[1].id'));
  await pause(900);
  // The page has the keyboard before the hover.
  const orange=pageContents().find(wc=>/orange/.test(wc.getURL()));assert(orange,'the orange page is in the window');
  orange.focus();await pause(200);assert(orange.isFocused(),'the page has the keyboard');
  for(const where of ['website','home']){
   if(where==='home'){
    await js('kinan.state().then(s=>kinan.navigate(s.activeId,"kinan://home"))');await until('home',()=>js('browser.tabs[1].url.startsWith("kinan://home")'));await pause(600);
   }
   shellRemovals=0;
   move({x:5,y:5});await pause(150);
   const target=await tabCenter(blueId);move({x:target.x-4,y:target.y});await pause(60);move(target);
   await until(where+': card shows',async()=>!!(await card()),4000);
   await until(where+': picture arrives',async()=>(await card())?.image,5000);
   // It stays: title, site and picture for as long as the pointer rests on the tab.
   for(let i=0;i<8;i++){const c=await card();assert(c&&c.image,where+' '+lang+': the card stays with its picture ('+i+')');assert.equal(c.title,'Blue site');assert.equal(c.host,'127.0.0.1');await pause(200)}
   assert.equal(shellRemovals,0,where+': a passive raise never takes the shell out of the window');
   if(where==='website'){
    assert(orange.isFocused(),'the page keeps the keyboard while the card shows');
    assert(!win.webContents.isFocused(),'the shell does not take the keyboard for the card');
   }
   // What Windows sends just after the raise: a leave on the strip and a blur, with the pointer still on the tab.
   await js('hideTabPreview()');
   move({x:5,y:5});await pause(120);move(target);await until(where+': card again',async()=>!!(await card()),4000);
   await js(`document.getElementById('tabs').dispatchEvent(new PointerEvent('pointerleave'));window.dispatchEvent(new Event('blur'))`);
   await pause(300);assert(await card(),where+': a leave or blur right after the raise does not close the card');
   move({x:target.x+2,y:target.y});await pause(200);assert(await card(),where+': moving on the tab keeps it');
   // A real move off the strip closes it.
   move({x:640,y:600});await until(where+': a move off the strip closes it',async()=>!(await card()),2000);
   // A press on a tab closes it too.
   move({x:5,y:5});await pause(120);move(target);await until(where+': card for the press',async()=>!!(await card()),4000);
   win.webContents.sendInputEvent({type:'mouseDown',x:target.x,y:target.y,button:'left',clickCount:1});
   await until(where+': a press closes it',async()=>!(await card()),2000);
   win.webContents.sendInputEvent({type:'mouseUp',x:target.x,y:target.y,button:'left',clickCount:1});await pause(500);
   // The press activated the blue tab: put the orange tab back in front for the next round.
   await js('kinan.activate(browser.tabs[1].id)');await pause(600);
   if(where==='website'){orange.focus();await pause(150)}
   console.log('OK tab hover card '+lang+' over '+where+': stays with title, site and picture; no shell reparent; page keeps the keyboard; spurious leave/blur ignored; real leave and press close it');
  }
 }
 console.log('PASS tab hover card runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e);clearTimeout(deadline);server.close();app.exit(1)}})();
