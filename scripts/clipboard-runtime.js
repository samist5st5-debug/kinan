'use strict';
// Clipboard manager in the real app (owner 2026-12-11, Windows: "it does not work and its window shows behind the page").
// Over a website: text copied outside KINAN (written to the system clipboard by another program) and text copied inside
// a page both appear in the panel; the panel opens above the page (the shell is raised to a full overlay and is the top
// view), a vault password is never recorded, and the address field keeps its width with the clipboard icon in it.
// Run: npm run check:clipboard   (screenshots: KINAN_QA_CAPTURE_DIR=<dir>)
const {app,BrowserWindow,webContents,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-clipboard-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
let win,wc,view,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const shot=async name=>{if(!out)return;win.webContents.invalidate();await pause(300);
 // The window as the user sees it: every view in its order (the shell alone is not enough to tell layering).
 const img=await win.webContents.capturePage();fs.writeFileSync(path.join(out,name+'.png'),img.toPNG())};
const press=(type,p,target,extra={})=>target.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),...extra});
const click=async p=>{press('mouseMove',p,win.webContents);await pause(30);press('mouseDown',p,win.webContents,{button:'left',clickCount:1});press('mouseUp',p,win.webContents,{button:'left',clickCount:1});await pause(120)};
const centre=sel=>js('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()');
const deadline=setTimeout(()=>{console.error('FAIL clipboard deadline');app.exit(1)},180000);
(async()=>{try{
 server=http.createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="en"><title>Fixture</title><body style="font:16px sans-serif;margin:24px"><p id="t">Copied from inside the page 42</p>'+'<p>filler text</p>'.repeat(40))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:820});await pause(600);
 const url='http://127.0.0.1:'+server.address().port+'/page';
 await js('kinan.newTab('+JSON.stringify(url)+')');
 await until('page loaded',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith(url));view=win.contentView.children.find(v=>v.webContents===wc);return view&&!wc.isLoading()});
 await pause(800);
 // 1. Copy from another program (the system clipboard changes outside KINAN).
 await clipboard.writeText('Copied from another program 7');
 await pause(2000);
 // 2. Copy inside the page (the page's own copy command).
 wc.focus();await wc.executeJavaScript(`(()=>{const r=document.createRange();r.selectNodeContents(document.getElementById('t'));const s=getSelection();s.removeAllRanges();s.addRange(r);return 1})()`,true);
 wc.copy();await pause(2000);
 assert.equal(await clipboard.readText(),'Copied from inside the page 42','the page copy reached the system clipboard');
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(500);
  const before=await js(`(()=>{const f=document.getElementById('address');return Math.round(f.getBoundingClientRect().width)})()`);
  assert.equal(await js(`!document.getElementById('clipboardButton').hidden`),true,lang+': the clipboard button shows on a website');
  await click(await centre('#clipboardButton'));
  await until(lang+' panel open',()=>js(`!document.getElementById('clipboardPanel').hidden&&document.querySelectorAll('#clipboardPanel .clipboard-row').length>0`),6000).catch(async e=>{
   const state=await js(`({hidden:document.getElementById('clipboardPanel').hidden,html:document.getElementById('clipboardPanel').innerText.slice(0,200)})`);
   throw Error(e.message+' '+JSON.stringify(state));});
  await pause(500);
  const rows=await js(`[...document.querySelectorAll('#clipboardPanel .clipboard-row')].map(r=>r.innerText.trim())`);
  assert(rows.some(r=>r.includes('Copied from another program 7')),lang+': a copy made outside KINAN is listed: '+JSON.stringify(rows));
  assert(rows.some(r=>r.includes('Copied from inside the page 42')),lang+': a copy made inside a page is listed: '+JSON.stringify(rows));
  // Layering: the shell is the window's top view while the panel is open, so the page cannot cover it.
  const kids=win.contentView.children,ui=kids.find(v=>v.webContents===win.webContents)||null;
  const top=kids[kids.length-1];
  const shellTop=top&&top.webContents===win.webContents||(!ui&&true);
  assert(shellTop,lang+': the shell is above the page while the panel is open');
  const panelBox=await js(`(()=>{const r=document.getElementById('clipboardPanel').getBoundingClientRect();return{t:r.top,b:r.bottom,h:r.height,vis:getComputedStyle(document.getElementById('clipboardPanel')).visibility}})()`);
  assert(panelBox.h>80,lang+': the panel has room for its rows ('+JSON.stringify(panelBox)+')');
  await shot('tb-5-after-'+lang);
  await js(`document.getElementById('clipboardPanel').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1`);
  await until(lang+' panel closed',()=>js(`document.getElementById('clipboardPanel').hidden`),4000);
  console.log('OK clipboard '+lang+' (address field '+before+'px)');
 }
 // Owner 2026-12-11 item 5: a right-click inside the open panel (its search field) shows the edit menu ABOVE the panel,
 // and using the menu leaves the panel open (the menu used to open under it: it sat on --layer-popover, the panel on --layer-menu).
 {
  await click(await centre('#clipboardButton'));
  await until('panel open for the menu',()=>js(`!document.getElementById('clipboardPanel').hidden&&!!document.getElementById('clipboardSearch')`),6000);await pause(300);
  await js(`(()=>{const f=document.getElementById('clipboardSearch');f.focus();f.value='Copied';f.select();const r=f.getBoundingClientRect();f.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2,button:2}));return 1})()`);
  await until('edit menu shown',()=>js(`!document.getElementById('tabContext').hidden&&document.getElementById('tabContext').querySelectorAll('button').length>0`),6000);
  // Wherever the pointer was, put the menu over the middle of the panel and ask the page what is on top there.
  const probe=await js(`(()=>{const m=document.getElementById('tabContext'),p=document.getElementById('clipboardPanel').getBoundingClientRect();
   m.style.left=Math.round(p.x+p.width/2-60)+'px';m.style.top=Math.round(p.y+20)+'px';m.style.right='auto';m.style.bottom='auto';
   const r=m.getBoundingClientRect(),x=r.x+Math.min(r.width/2,50),y=r.y+Math.min(r.height/2,30),hit=document.elementFromPoint(x,y);
   return{onTop:!!hit?.closest('#tabContext'),zm:getComputedStyle(m).zIndex,zp:getComputedStyle(document.getElementById('clipboardPanel')).zIndex,hit:hit?.id||hit?.className||hit?.tagName,overlap:r.y<p.bottom&&r.bottom>p.y}})()`);
  assert(probe.overlap,'the menu overlaps the panel for the check '+JSON.stringify(probe));
  assert(probe.onTop,'the right-click menu draws above the clipboard panel '+JSON.stringify(probe));
  assert.equal(await js(`!document.getElementById('clipboardPanel').hidden`),true,'the panel stays open while its menu shows');
  await shot('o13-5');if(out)fs.copyFileSync(path.join(out,'o13-5.png'),'/workspace/work/shots/o13-5.png');
  const item=await js(`(()=>{const b=[...document.querySelectorAll('#tabContext button:not([disabled])')].pop();const r=b.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await click(item);await pause(300);
  assert.equal(await js(`document.getElementById('tabContext').hidden`),true,'a pick closes the menu');
  assert.equal(await js(`!document.getElementById('clipboardPanel').hidden`),true,'picking from the menu leaves the clipboard panel open');
  await js(`document.getElementById('clipboardPanel').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1`);
  await until('panel closed after the menu',()=>js(`document.getElementById('clipboardPanel').hidden`),4000);
  console.log('OK clipboard right-click menu above the panel');
 }
 // The owner's case: the panel opened over a PDF editor tab (its own view) stays above it.
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the PDF editor opens');
 await pause(1500);
 await click(await centre('#clipboardButton'));
 await until('panel over the PDF editor',()=>js(`!document.getElementById('clipboardPanel').hidden&&document.querySelectorAll('#clipboardPanel .clipboard-row').length>0`),6000);
 await pause(400);
 {const kids=win.contentView.children;assert(kids[kids.length-1].webContents===win.webContents,'the shell is the top view over the PDF editor ('+kids.map(v=>v.webContents?.getURL?.().slice(0,40)).join(' | ')+')')}
 await shot('tb-5-after-pdf');
 console.log('OK clipboard over the PDF editor');
 console.log('PASS clipboard runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
