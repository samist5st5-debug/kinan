'use strict';
// Real Electron check of window.open(..., 'popup,width=W,height=H') (hark/popups), with real input, local pages only:
// the requested size is the page area (not the whole window), a size under the normal window's minimum is honoured,
// and the popup shows only a read-only address bar and the window buttons (no tabs, toolbar or bookmarks), in
// Arabic (RTL) and in English. Normal windows keep their chrome. npm run check:popups. Not a Windows acceptance test.
// Window buttons must take real clicks (popup close fix, 2026-12-14): Chromium adds and subtracts app regions in document
// order, so a -webkit-app-region:drag box that comes after .window-controls and covers a button turns that button into
// window caption for the OS, and a real mouse click never reaches it (the popup's .navigation reserved the buttons' room
// with padding, so its drag box ran under close, maximize and minimize). sendInputEvent and CDP skip the OS hit test,
// so the layout rule below is checked on every platform, in Arabic and English, on popups, normal windows and vertical
// tabs. On Linux with an X display and XTest (libXtst through python3, or xdotool) a real click on the popup's close
// button must also close it; elsewhere that part is skipped and says so.
const {app,BrowserWindow,webContents,screen}=require('electron'),{execFileSync}=require('node:child_process'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popup-qa-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar'}));
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// No drag box may follow .window-controls in the document (and not contain it) while it covers a visible window button.
const DRAG_PROBE=`(()=>{const wc=document.querySelector('.window-controls');if(!wc)return{error:'no .window-controls'};
 const box=el=>{const r=el.getBoundingClientRect();return[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)]};
 const shown=el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};
 const buttons=[...wc.querySelectorAll('button')].filter(shown),hits=[];
 for(const el of document.querySelectorAll('*')){
  const s=getComputedStyle(el);if((s.getPropertyValue('-webkit-app-region')||s.webkitAppRegion)!=='drag'||!shown(el))continue;
  if(el.contains(wc)||!(wc.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING))continue;
  const r=el.getBoundingClientRect();
  for(const b of buttons){const q=b.getBoundingClientRect();if(r.left<q.right&&r.right>q.left&&r.top<q.bottom&&r.bottom>q.top)
   hits.push((el.id?'#'+el.id:el.tagName.toLowerCase())+(el.classList.length?'.'+[...el.classList].join('.'):'')+' '+JSON.stringify(box(el))+' covers #'+b.id+' '+JSON.stringify(box(b)))}
 }
 return{buttons:buttons.length,hits}})()`;
// A real OS click (XTest) at screen pixels; null where it cannot run, and the real-click part is then skipped.
const XTEST_PY=['import ctypes,sys,time','x=ctypes.CDLL("libX11.so.6");t=ctypes.CDLL("libXtst.so.6");x.XOpenDisplay.restype=ctypes.c_void_p','d=x.XOpenDisplay(None)',
 'if not d: sys.exit(2)','d=ctypes.c_void_p(d)','if sys.argv[1:]==["probe"]: sys.exit(0)','X,Y=int(sys.argv[1]),int(sys.argv[2])',
 't.XTestFakeMotionEvent(d,-1,X,Y,0);x.XFlush(d);time.sleep(0.15)','t.XTestFakeMotionEvent(d,-1,X+1,Y,0);x.XFlush(d);time.sleep(0.15)',
 't.XTestFakeButtonEvent(d,1,True,0);x.XFlush(d);time.sleep(0.08)','t.XTestFakeButtonEvent(d,1,False,0);x.XFlush(d);time.sleep(0.1)'].join('\n');
const realClick=(()=>{
 if(process.platform!=='linux'||!process.env.DISPLAY||process.env.XDG_SESSION_TYPE==='wayland'||process.env.KINAN_NO_XTEST)return null;
 try{execFileSync('python3',['-c',XTEST_PY,'probe'],{stdio:'ignore'});return(x,y)=>execFileSync('python3',['-c',XTEST_PY,String(x),String(y)],{stdio:'ignore'})}catch{}
 try{execFileSync('xdotool',['version'],{stdio:'ignore'});return(x,y)=>execFileSync('xdotool',['mousemove',String(x),String(y),'sleep','0.15','click','1'],{stdio:'ignore'})}catch{}
 return null})();
let realClicks=0;
const timer=setTimeout(()=>{console.error('FAIL popup window runtime deadline');app.exit(1)},240000);
const page=body=>'<!doctype html><meta charset=utf-8><title>popup fixture</title><body style="margin:0;font:16px sans-serif">'+body;
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');if(u.pathname.startsWith('/favicon')){res.writeHead(204);return res.end()}
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
 if(u.pathname==='/')return res.end(page('<button id=small style="display:block;width:300px;height:60px" onclick="window.open(\'/p?small\',\'small\',\'popup,width=420,height=330\')">small</button>'+
  '<button id=large style="display:block;width:300px;height:60px" onclick="window.open(\'/p?large\',\'large\',\'width=800,height=600\')">large</button>'));
 res.end(page('<p id=inside>popup page</p>'));
});
(async()=>{try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 await app.whenReady();
 const shells=()=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().endsWith('/ui/index.html'));
 const until=async(label,test,limit=200)=>{for(let i=0;i<limit;i++){try{if(await test())return}catch{}await wait(50)}throw Error('Timed out: '+label)};
 await until('the shell',()=>shells().length===1);const win=shells()[0];
 const js=(w,code)=>w.webContents.executeJavaScript(code,true);
 const noDragOverButtons=async(w,label)=>{
  const r=await js(w,DRAG_PROBE);assert(!r.error,label+': '+r.error);
  assert(r.buttons>=3,label+': close, maximize and minimize are shown ('+r.buttons+' buttons)');
  assert.deepEqual(r.hits,[],label+': no drag region after .window-controls covers a window button (a real click there would move the window instead)');
 };
 const vertical=async on=>{await js(win,'(()=>{pref.verticalTabs='+on+';save();kex.sync();render();return 1})()');
  await until('vertical tabs '+on,()=>js(win,'document.body.classList.contains("kx-vertical-tabs")==='+on));await wait(300)};
 await until('the shell is ready',()=>js(win,'typeof browser!=="undefined"&&!!browser.activeId'));
 const id=await js(win,'kinan.newTab('+JSON.stringify(base+'/')+')');await js(win,'kinan.activate('+id+')');
 let opener;await until('the opener page',()=>{opener=webContents.getAllWebContents().find(w=>w.getURL()===base+'/');return opener&&!opener.isLoading()});
 await wait(300);
 const press=async selector=>{
  const at=await opener.executeJavaScript('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()');
  opener.focus();opener.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(80);
  opener.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});opener.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});
 };
 const check=async(selector,query,want,language,layout='')=>{
  await js(win,'kinan.activate('+id+')');await wait(150);await press(selector);
  await until('the popup window '+selector,()=>shells().length===2);
  const popup=shells().find(w=>w!==win);
  let guest;await until('the popup page',()=>{guest=webContents.getAllWebContents().find(w=>w.getURL()===base+'/p?'+query);return guest&&!guest.isLoading()});
  await until('the popup chrome is laid out',()=>js(popup,'document.body.classList.contains("popup-window")'));
  await wait(400);
  const inner=await guest.executeJavaScript('[innerWidth,innerHeight]');
  assert(Math.abs(inner[0]-want[0])<=2&&Math.abs(inner[1]-want[1])<=2,language+': the page area is the requested size '+JSON.stringify(want)+', got '+JSON.stringify(inner)+' in a window of '+JSON.stringify(popup.getContentSize()));
  const shown=await js(popup,`(()=>{const visible=el=>{if(!el)return false;const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none"};
   const a=document.getElementById("address"),wc=document.querySelector(".window-controls").getBoundingClientRect();
   return{dir:document.documentElement.dir,tabs:visible(document.getElementById("tabs")),newtab:visible(document.getElementById("newtab")),
    menu:visible(document.getElementById("mainmenu")),back:visible(document.querySelector("#toolbarNavigation button")),home:visible(document.getElementById("home")),
    reload:visible(document.getElementById("reload")),bookmarks:visible(document.getElementById("bookmarkBar")),address:visible(a),readOnly:a.readOnly,value:a.value,
    close:visible(document.getElementById("windowClose")),minimize:visible(document.getElementById("windowMinimize")),maximize:visible(document.getElementById("windowMaximize")),
    controlsLeft:wc.left<innerWidth/2,addressOverControls:(()=>{const r=a.getBoundingClientRect();return r.left<wc.right&&r.right>wc.left&&r.top<wc.bottom&&r.bottom>wc.top})(),
    chromeHeight:Math.round(document.getElementById("browserChrome").getBoundingClientRect().height)}})()`);
  assert.equal(shown.dir,language==='ar'?'rtl':'ltr');
  assert.deepEqual({tabs:shown.tabs,newtab:shown.newtab,menu:shown.menu,back:shown.back,home:shown.home,reload:shown.reload,bookmarks:shown.bookmarks},
   {tabs:false,newtab:false,menu:false,back:false,home:false,reload:false,bookmarks:false},language+': no tabs, toolbar or bookmarks in a popup '+JSON.stringify(shown));
  assert(shown.address&&shown.readOnly,language+': a read-only address bar '+JSON.stringify(shown));
  assert(shown.value.includes('127.0.0.1'),language+': the address shows where the popup is: '+shown.value);
  assert(shown.close&&shown.minimize&&shown.maximize,language+': the window buttons stay');
  assert.equal(shown.controlsLeft,language==='ar',language+': window buttons on the language side (left in Arabic, right in English)');
  assert.equal(shown.addressOverControls,false,language+': the address bar never sits under the window buttons');
  assert(shown.chromeHeight<=60,language+': a single compact bar, got '+shown.chromeHeight);
  await noDragOverButtons(popup,language+' popup '+query+layout);
  // Typing cannot navigate the popup.
  await js(popup,'(()=>{const a=document.getElementById("address");a.focus();document.getElementById("addressForm").requestSubmit()})()');await wait(300);
  assert.equal(guest.getURL(),base+'/p?'+query,'submitting the read-only address does not navigate');
  if(realClick){
   // A person's click on close: the OS hit test runs, so a drag region over the button would swallow it.
   const r=await js(popup,'(()=>{const b=document.getElementById("windowClose").getBoundingClientRect();return[b.left+b.width/2,b.top+b.height/2]})()');
   const cb=popup.getContentBounds(),z=popup.webContents.getZoomFactor(),sf=screen.getDisplayMatching(popup.getBounds()).scaleFactor||1;
   popup.focus();await wait(250);realClick(Math.round((cb.x+r[0]*z)*sf),Math.round((cb.y+r[1]*z)*sf));
   try{await until('a real click on close closes the popup',()=>popup.isDestroyed()&&shells().length===1,80)}
   catch{throw Error(language+' popup '+query+layout+': a real (XTest) click on the close button did not close the popup')}
   realClicks++;
  }else{popup.close();await until('the popup closed',()=>shells().length===1)}
 };
 await check('#small','small',[420,330],'ar');
 await check('#large','large',[800,600],'ar');
 // The normal window keeps its full chrome.
 assert.deepEqual(await js(win,'[document.body.classList.contains("popup-window"),!!document.getElementById("tabs").getBoundingClientRect().width,document.getElementById("address").readOnly]'),[false,true,false],'the main window is unchanged');
 await noDragOverButtons(win,'ar normal window');
 await vertical(true);await noDragOverButtons(win,'ar vertical tabs window');await check('#small','small',[420,330],'ar',' (vertical tabs)');await vertical(false);
 await js(win,'kinan.setLanguage("en")');
 await until('English',()=>js(win,'document.documentElement.dir==="ltr"'));
 await check('#small','small',[420,330],'en');
 await noDragOverButtons(win,'en normal window');
 await vertical(true);await noDragOverButtons(win,'en vertical tabs window');await check('#small','small',[420,330],'en',' (vertical tabs)');await vertical(false);
 console.log('PASS popup window runtime: requested size is the page area (420x330 below the window minimum, 800x600), popups show only a read-only address bar and window buttons in Arabic and English; normal windows unchanged; '+
  'no drag region covers the window buttons (popup, normal and vertical-tabs windows, Arabic and English); '+(realClick?realClicks+' real XTest clicks on close closed the popup.':'real-click part SKIPPED (needs Linux, an X display and libXtst through python3, or xdotool).'));
 clearTimeout(timer);server.close();app.exit(0);
}catch(error){console.error('FAIL popup window runtime',error);app.exit(1)}})();
