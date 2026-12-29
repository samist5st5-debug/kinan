'use strict';
// Live check (owner 2026-12-09: «when the sidebar shows, the favourites bar shakes»; fixed before and back again).
// Customize › Sidebar «عند المرور» over a website: the bar that slides in from the window edge used to raise the whole
// shell above the page and lower it when it folded. Each raise and each lower reordered the window's native views, and
// on Windows that repainted the bars for a frame (the shake). Now the bar is shown by the window's side-peek view
// (electron/side-peek-view.js) and the shell's view must never move for it.
// Checked in Arabic and English: the shell is never taken out, put back or reordered from the moment the bar is asked for
// until it has folded; the shell is never raised (no overlay); the bars do not move by a pixel on any frame; the side-peek
// view is on screen at the bar's place and shows the bar (opaque) and the page beside the joint (clear); the pointer on
// a button shows that button's tip through the tip view; a press runs the shell's own button and folds the bar; the
// pointer leaving folds it; a click on the strip of page beside the joint reaches the page.
// Run: npm run check:side-peek-steady
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-side-peek-steady-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL side peek steady deadline');app.exit(1)},170000);
const BARS=`(()=>{const q=s=>{const r=document.querySelector(s)?.getBoundingClientRect();return r?[r.top,r.left,r.width,r.height].map(n=>Math.round(n*10)/10).join(','):''};
 return [q('#browserChrome .tabstrip'),q('#address'),q('#bookmarkBar')].join('|')})()`;
(async()=>{try{
 const clicks=[];
 server=http.createServer((q,res)=>{if(q.url.startsWith('/click')){clicks.push(q.url);res.end('ok');return}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
  res.end('<!doctype html><title>peek</title><style>html,body{margin:0;height:100%;background:#f0f}</style><script>addEventListener("mousedown",e=>fetch("/click?x="+e.clientX+"&y="+e.clientY))</script>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 await js('kinan.setLanguage("ar")');await pause(300);
 await js('pref.bookmarkBarVisible=true;kex.sync();render();1');
 const url='http://127.0.0.1:'+server.address().port+'/';
 await js('kinan.newTab('+JSON.stringify(url)+');1');
 let page=null;
 await until('website',()=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===url);page=wc&&win.contentView.children.find(v=>v.webContents===wc);return wc&&!wc.isLoading()&&!!page});
 const root=win.contentView,shellMoves=[];
 for(const m of ['addChildView','removeChildView']){const own=root[m].bind(root);root[m]=(view,...a)=>{if(view?.webContents===win.webContents)shellMoves.push(m+' '+(new Error().stack.split('\n')[2]||'').trim());return own(view,...a)}}
 const raised=()=>{const kids=root.children;return kids.indexOf(kids.find(v=>v.webContents===win.webContents))>kids.indexOf(page)};
 const peekView=()=>root.children.find(v=>/\/ui\/side-peek\.html$/.test(v.webContents.getURL()));
 const hintView=()=>root.children.find(v=>/\/ui\/hint-view\.html$/.test(v.webContents.getURL()));
 const [W,H]=win.getContentSize();
 const onScreen=v=>{if(!v||v.getVisible?.()===false)return false;const b=v.getBounds();return b.x<W-2&&b.y<H-2&&b.width>8};
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('pref.sidebarVisible=true;pref.sidebarAutoHide=true;kex.sync();render();1');
  await until(lang+' hover mode',()=>js('document.body.classList.contains("kx-sidebar-auto")&&document.documentElement.classList.contains("page-framed")'));await pause(700);
  const before=await js(BARS);shellMoves.length=0;
  await js(`window.__bars=[];window.__overlay=[];(function f(){window.__bars.push(${BARS});if(lastOverlayOpen)window.__overlay.push(String(lastOverlayOpen));if(window.__bars.length<900)requestAnimationFrame(f)})();1`);
  // What the page edge does after its short rest (app-events.js api.onSidebarEdge).
  await js('setSidebarPeek(true);1');
  await until(lang+': the side-peek view is on screen',()=>onScreen(peekView()),6000);await pause(400);
  const view=peekView(),vb=view.getBounds(),side=await js('document.body.dataset.kxSide');
  const geo=await js(`(()=>{const r=document.getElementById('quickSidebar').getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,width:r.width}})()`);
  assert.equal(raised(),false,lang+': the shell stays under the page while the bar shows');
  assert(Math.abs(vb.y-geo.top)<=1,lang+': the view starts under the bars ('+vb.y+' vs '+geo.top+')');
  if(side==='right')assert(Math.abs(vb.x+vb.width-W)<=1,lang+': the view sits at the right edge');else assert(vb.x<=1,lang+': the view sits at the left edge');
  assert.equal(root.children[root.children.length-1],view,lang+': the view is above the page');
  // The picture: the bar is opaque, the page beside the joint (below the rounded corner) is clear.
  const img=await view.webContents.capturePage(),sz=img.getSize(),z=sz.width/vb.width,bmp=img.toBitmap(),a=(x,y)=>bmp[(Math.round(y*z)*sz.width+Math.round(x*z))*4+3];
  const barX=side==='right'?vb.width-geo.width/2:geo.width/2,stripX=side==='right'?3:vb.width-3;
  assert.equal(a(barX,vb.height-20),255,lang+': the view shows the bar');
  assert.equal(a(stripX,vb.height/2),0,lang+': the view is clear over the page beside the joint');
  // Hover a button: its tip through the tip view, the shell still where it was.
  const buttons=await js(`[...document.querySelectorAll('#quickSidebar [data-kx-sidebar]')].map(b=>{const r=b.getBoundingClientRect();return{key:b.dataset.kxSidebar,y:r.top+r.height/2}})`);
  const pick=buttons.find(b=>b.key==='history')||buttons[0],bx=Math.round(barX),by=Math.round(pick.y-vb.y);
  view.webContents.sendInputEvent({type:'mouseMove',x:bx,y:by});
  await until(lang+': the tip shows through the tip view',()=>onScreen(hintView()),4000);
  assert.equal(raised(),false,lang+': no raise for the tip');
  // A press on the strip of page beside the joint reaches the page.
  clicks.length=0;
  for(const type of ['mouseDown','mouseUp'])view.webContents.sendInputEvent({type,x:stripX,y:Math.round(vb.height/2),button:'left',clickCount:1});
  await until(lang+': the page gets the press beside the joint',()=>clicks.length>0,4000);
  // Back on the button, then a press: the shell's own button runs and the bar folds.
  view.webContents.sendInputEvent({type:'mouseMove',x:bx,y:by});await pause(120);
  // The press is caught before the button's own work (it would open a panel, which raises the shell for good reason).
  await js(`window.__pressed=null;window.addEventListener('click',e=>{const b=e.target.closest?.('#quickSidebar [data-kx-sidebar]');if(!b)return;window.__pressed=b.dataset.kxSidebar;e.stopImmediatePropagation();e.preventDefault()},{capture:true,once:true});1`);
  for(const type of ['mouseDown','mouseUp'])view.webContents.sendInputEvent({type,x:bx,y:by,button:'left',clickCount:1});
  await until(lang+': the press ran the shell button',()=>js('window.__pressed==='+JSON.stringify(pick.key)),4000);
  await until(lang+': the bar folds after a press',()=>!onScreen(peekView()),4000);
  await js('setSidebarPeek(true);1');await until(lang+': shown again',()=>onScreen(peekView()),6000);await pause(200);
  view.webContents.sendInputEvent({type:'mouseMove',x:bx,y:by});await pause(100);
  view.webContents.sendInputEvent({type:'mouseLeave',x:-5,y:by});
  await until(lang+': the bar folds when the pointer leaves',()=>!onScreen(peekView()),4000);await pause(300);
  const frames=await js('window.__bars'),overlays=await js('window.__overlay');
  assert.deepEqual(shellMoves,[],lang+': the shell view is never taken out, put back or reordered for the sidebar');
  assert.deepEqual([...new Set(frames.filter(f=>f!==before))],[],lang+': the tab strip, address row and favourites bar never move');
  assert.deepEqual(overlays,[],lang+': the shell is never raised for the sidebar');
  await js('pref.sidebarVisible=false;pref.sidebarAutoHide=false;kex.sync();render();1');await pause(300);
  console.log('OK side peek steady '+lang);
 }
 console.log('PASS side peek steady runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
