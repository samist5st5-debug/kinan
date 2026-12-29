'use strict';
// Windows feedback 2, item 3 (the History search field): a drag in a field of a popup over a website selects its text,
// every time. On Windows the page's native view can keep the pointer after the shell is raised; main then forwards the
// page's mouse to the shell (view-layout.js bindChromeInput, chrome-input.js). Electron's before-mouse-event gives no
// button state, so the forwarded moves of a drag arrived as moves with no button held: the drag selected text only on
// every other try (and popover-input-runtime's drag step failed now and then since cc3911dc). The forwarded moves now
// carry the held button. Native input is sent to the PAGE under the History dialog, four drags in a row, Arabic and
// English: each selects, and the field sees the button held during the moves.
// Run: npm run check:history-drag
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-history-drag-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,wc,view;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const point=(sel,rx)=>js('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return{x:r.x+r.width*'+rx+',y:r.y+r.height/2}})()');
// Input sent to the website's view at the shell point p (the misrouted path).
function underMouse(type,p,extra={}){const b=view.getBounds(),z=win.webContents.getZoomFactor();wc.sendInputEvent({type,x:Math.round(p.x*z-b.x),y:Math.round(p.y*z-b.y),...extra})}
const deadline=setTimeout(()=>{console.error('FAIL history drag deadline');app.exit(1)},110000);
(async()=>{let server;try{
 server=http.createServer((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Under</title><body style="margin:0;height:3000px">')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:900});await pause(300);
 const url='http://127.0.0.1:'+server.address().port;await js('kinan.newTab('+JSON.stringify(url)+')');
 await until('page',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith(url));view=win.contentView.children.find(v=>v.webContents===wc);return view&&!wc.isLoading()});
 const failures=[];
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('historyManager()');await until('history',()=>js('activeModal==="history-search"'));await pause(400);
  await js('(()=>{const h=document.getElementById("historySearch");window.__moves=[];h.addEventListener("mousemove",e=>window.__moves.push(e.buttons),true);return 1})()');
  for(let n=0;n<4;n++){
   await js('(()=>{const h=document.getElementById("historySearch");h.value="native pointer selection";h.dir="ltr";h.setSelectionRange(0,0);window.__moves.length=0;return 1})()');
   const start=await point('#historySearch',.08),end=await point('#historySearch',.7);
   underMouse('mouseDown',start,{button:'left',clickCount:1});
   for(let step=1;step<=8;step++){underMouse('mouseMove',{x:start.x+(end.x-start.x)*step/8,y:start.y},{button:'left',modifiers:['leftButtonDown']});await pause(15)}
   underMouse('mouseUp',end,{button:'left',clickCount:1});
   let sel='';await until(lang+' drag '+n+' lands',async()=>{sel=await js('(()=>{const e=document.getElementById("historySearch");return e.selectionStart+"-"+e.selectionEnd})()');return sel!=='0-0'},2000).catch(()=>{});
   const moves=await js('window.__moves.slice()');
   if(!/^(\d+)-(\d+)$/.test(sel)||sel.split('-')[0]===sel.split('-')[1])failures.push(lang+' drag '+n+': nothing selected ('+sel+')');
   if(!moves.length||moves.some(b=>b!==1))failures.push(lang+' drag '+n+': the field saw the moves with buttons '+JSON.stringify(moves));
   underMouse('mouseMove',{x:start.x,y:start.y+260});await pause(250);
  }
  await js('closeDialog()');await until('closed',()=>js('!activeModal'));
 }
 assert.deepEqual(failures,[]);
 console.log('PASS history drag: four drags in a row select text in the History search field over a website (ar, en).');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL history drag:',e.message||e);clearTimeout(deadline);server?.close();app.exit(1)}})();
