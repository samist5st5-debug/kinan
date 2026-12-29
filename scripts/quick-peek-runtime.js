'use strict';
// Real Electron Quick Peek check (npm run check:peek; needs a display, e.g. xvfb-run). Runs the whole app on a fresh
// profile with a local fixture site (no internet): Alt+click and a long press open a peek, the header shows the host
// after a redirect, a link inside a peek stacks a second one (next/prev), Esc and a click on the backdrop close the
// front peek, media in the tab pauses while peeking and resumes after, «open as tab» keeps the same webContents with
// no new navigation, «side by side» pins it in split view, and the history setting keeps peeks out of history, and
// the page menu's tab items (reload, back/forward, save, copy address, view source, inspect) act on the peeked page; «add to board» is
// feature-detected and hands the peek to KinanCanvas.addLink.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {app,webContents,clipboard}=require('electron');
// Check the menu's copy target without reading or writing the user's system clipboard.
let copiedText='';clipboard.writeText=value=>{copiedText=String(value)};
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-peek-')));
// On Windows a covered test window can pause muted media before the actual peek does.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const VIDEO=fs.readFileSync(path.join(__dirname,'fixtures','media','reel-v.mp4')),ICON=fs.readFileSync(path.join(__dirname,'..','assets','brand','icon-128.png'));
const menus=[],menuObjects=[];{const {Menu}=require('electron');Menu.prototype.popup=function(){menus.push(this.items.map(i=>i.label||''));menuObjects.push(this)}}
// Save page / view source / inspect from the peek's menu: the save dialog answers a temporary file.
const saveAsked=[];require('electron').dialog.showSaveDialog=async(_w,o)=>{saveAsked.push(o);return{canceled:false,filePath:path.join(app.getPath('userData'),'peek-saved.html')}};
let win,server,done=false;const failures=[],passed=[];
function finish(error){if(done)return;done=true;try{server?.close()}catch{}if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('KINAN QUICK PEEK CHECK FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));else console.log('PASS quick peek runtime: '+passed.join('; ')+'.');
 app.exit(failures.length?1:0)}
setTimeout(()=>finish(Error('timed out')),120000);process.on('uncaughtException',finish);
app.on('browser-window-created',(_e,w)=>{if(!win)win=w});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('./native-page-menus.js');require('../electron/main.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(100)}}
const shell=code=>win.webContents.executeJavaScript(code);
const link=(id,href,text)=>`<p><a id="${id}" href="${href}" style="display:inline-block;padding:12px;font-size:20px">${text}</a></p>`;
let site='',other='';
const page=(title,body)=>`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:20px">${body}</body>`;
const ROUTES={
 '/':()=>page('peek home',link('one','/r','one')+link('two','/second','two')+link('three','/third','three')+link('four','/fourth','four')+
  '<video id="v" src="/v.mp4" muted loop playsinline style="width:160px;height:160px"></video>'),
 '/target':()=>page('peek target',link('inner','/second','inner')+'<p>target page</p>'),
 '/second':()=>page('peek second','<p>second</p>'),'/third':()=>page('peek third','<p>third</p>'),'/fourth':()=>page('peek fourth','<p>fourth</p>')};
const find=match=>webContents.getAllWebContents().find(w=>!w.isDestroyed()&&match(w.getURL()));
const peekState=()=>shell('window.__kinanPeekFixtureState');
const act=(name,value)=>shell(`window.kinan.quickPeekAction(${JSON.stringify(name)},${value===true})`);
async function center(wc,id){return wc.executeJavaScript(`(()=>{const r=document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`)}
async function altClick(wc,id){const {x,y}=await center(wc,id);
 wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1,modifiers:['alt']});await sleep(30);
 wc.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1,modifiers:['alt']})}
async function longPress(wc,id){const {x,y}=await center(wc,id);
 wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});await sleep(750);
 wc.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1})}
async function history(){const list=await shell('window.kinan.historyQuery("","all")');return (Array.isArray(list)?list:list?.items||[]).map(x=>x.url||'')}
(async()=>{
 await until('initial UI',async()=>win&&await shell('!!window.kinan && !!browser.activeId'),30000);
 await shell('window.__kinanPeekFixtureState={open:false};window.kinan.onQuickPeek(state=>{window.__kinanPeekFixtureState=state});true');
 server=http.createServer((req,res)=>{const p=new URL(req.url,'http://x').pathname;
  if(p==='/r'){res.statusCode=302;res.setHeader('Location',other+'/target');return res.end()}
  if(p==='/favicon.ico'){res.setHeader('Content-Type','image/png');return res.end(ICON)}
  if(p==='/v.mp4'){res.setHeader('Content-Type','video/mp4');return res.end(VIDEO)}
  if(ROUTES[p]){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(ROUTES[p]())}res.statusCode=404;res.end()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;site='http://127.0.0.1:'+port;other='http://localhost:'+port;
 await shell(`window.kinan.navigate(browser.activeId,${JSON.stringify(site+'/')})`);
 const tab=await until('fixture page',async()=>{const wc=find(u=>u===site+'/');return wc&&!wc.isLoading()&&wc},20000);
 await tab.executeJavaScript('v.play().then(()=>true)',true);await sleep(1500); // a click sent while the window settles is lost
 const playing=()=>tab.executeJavaScript('!v.paused');
 const paused=async()=>{
  try{await until('paused',async()=>!(await playing()),3000)}catch(error){
   const state=await tab.executeJavaScript('({paused:v.paused,ready:v.readyState,time:v.currentTime,ended:v.ended,marked:window.__kinanPeekPaused?.length??null})');
   throw Error(error.message+' '+JSON.stringify(state),{cause:error});
  }
 };
 const check=async(name,fn)=>{try{await fn();passed.push(name)}catch(e){failures.push(name+': '+e.message)}};
 let target=null;
 await check('Alt+click opens a peek showing the host after the redirect',async()=>{
  await altClick(tab,'one');
  const s=await until('peek open',async()=>{const s=await peekState();return s.open&&!s.loading&&s.host&&s.host.startsWith('localhost')&&s},10000);
  if(s.count!==1)throw Error('count '+s.count);
  target=await until('peek page',async()=>find(u=>u===other+'/target'),5000);
  if(tab.getURL()!==site+'/')throw Error('the tab navigated: '+tab.getURL());
  if(!(await shell('document.body.classList.contains("quick-peek-open")&&!document.getElementById("quickPeek").hidden')))throw Error('card not drawn');
  if(!(await shell(`(()=>{
    const body=getComputedStyle(document.body),frame=document.querySelector('body>.kx-page-frame:not([hidden])');
    return body.backgroundColor==='rgba(0, 0, 0, 0)'&&body.backgroundImage==='none'&&(!frame||getComputedStyle(frame).maskImage!=='none');
  })()`)))throw Error('shell obscures the page behind Quick Peek')});
 await check('media in the tab pauses while peeking',paused);
 await check('peek stays out of history (setting on)',async()=>{const h=await history();if(h.some(u=>u.includes('/target')))throw Error('history has the peek')});
 await check('the header shows the site icon as a data: image',async()=>{
  await until('icon',async()=>/^data:image\//.test((await peekState()).favicon||''),6000);
  await until('drawn',()=>shell('!!document.querySelector(".quick-peek-favicon img")'),2000)});
 await check('right-click inside a peek opens the KINAN menu with «Quick Peek» on a link',async()=>{
  await sleep(800);menus.length=0;const {x,y}=await center(target,'inner');
  target.sendInputEvent({type:'mouseDown',x,y,button:'right',clickCount:1});target.sendInputEvent({type:'mouseUp',x,y,button:'right',clickCount:1});
  const m=await until('menu',async()=>menus.at(-1),3000);if(!m.some(l=>l==='نظرة سريعة'||l==='Quick Peek'))throw Error('menu: '+m.join(' | '))});
 // KINAN's page menu inside a peek: every item that acts on «the tab» must act on the peeked page, never on the tab
 // behind it (the peek stands in as {id:'quick-peek',quickPeek:true,view}).
 const L=await shell(`({reload:t('reload'),back:t('back'),forward:t('forward'),save:t('kxSavePage'),print:t('kxPrint'),copy:t('ctxCopyPageAddress'),translate:t('ctxTranslatePage'),original:t('ctxShowOriginal'),source:t('ctxViewSource'),inspect:t('ctxInspect')})`);
 async function peekMenu(){
  await sleep(300);menus.length=0;menuObjects.length=0;const x=60,y=40; // empty page area under the first lines
  target.sendInputEvent({type:'mouseDown',x,y:y+160,button:'right',clickCount:1});target.sendInputEvent({type:'mouseUp',x,y:y+160,button:'right',clickCount:1});
  const m=await until('page menu',async()=>menuObjects.at(-1),3000);const items=m.items;
  return{labels:items.map(i=>i.label),item:label=>items.find(i=>i.label===label)};
 }
 await check('peek menu: tab items are there and translate (which acts on the tab in front) is not',async()=>{
  const m=await peekMenu();
  for(const k of ['reload','back','forward','save','print','copy','source','inspect'])if(!m.item(L[k]))throw Error('missing «'+L[k]+'»: '+m.labels.join(' | '));
  if(m.item(L.translate)||m.item(L.original))throw Error('translate shown in a peek')});
 await check('peek menu: reload reloads the peeked page, not the tab',async()=>{
  let peekNav=0,tabNav=0;const a=(_e,_u,inPage,main)=>{if(main&&!inPage)peekNav++},b=(_e,_u,inPage,main)=>{if(main&&!inPage)tabNav++};
  target.on('did-start-navigation',a);tab.on('did-start-navigation',b);
  (await peekMenu()).item(L.reload).click();
  await until('peek reloaded',async()=>peekNav>0&&!target.isLoading(),5000);await sleep(300);
  target.off('did-start-navigation',a);tab.off('did-start-navigation',b);
  if(tabNav)throw Error('the tab behind reloaded');if(!(await peekState()).open)throw Error('peek closed')});
 await check('peek menu: copy page address copies the peeked address',async()=>{
  copiedText='';
  (await peekMenu()).item(L.copy).click();
  await until('copied',()=>copiedText===target.getURL(),3000)});
 await check('peek menu: save page saves the peeked page',async()=>{
  saveAsked.length=0;(await peekMenu()).item(L.save).click();
  await until('save dialog',async()=>saveAsked.length===1,3000);
  if(!/peek target\.html$/.test(saveAsked[0].defaultPath||''))throw Error('save asked for '+saveAsked[0].defaultPath);
  await until('saved file',async()=>{try{return /target page/.test(fs.readFileSync(path.join(app.getPath('userData'),'peek-saved.html'),'utf8'))}catch{return false}},5000)});
 await check('peek menu: view source opens the peeked page source',async()=>{
  const {BrowserWindow}=require('electron');(await peekMenu()).item(L.source).click();
  const w=await until('source window',async()=>BrowserWindow.getAllWindows().find(x=>x.getTitle()==='view-source:'+target.getURL()),4000);w.close()});
 await check('peek menu: inspect opens the tools for the peeked page',async()=>{
  (await peekMenu()).item(L.inspect).click();
  await until('devtools',async()=>target.isDevToolsOpened(),5000);target.closeDevTools();if(tab.isDevToolsOpened())throw Error('tools opened on the tab')});
 await check('peek menu: back and forward move the peeked page',async()=>{
  const start=target.getURL();await target.loadURL(other+'/third');
  let m=await peekMenu();if(!m.item(L.back).enabled)throw Error('back disabled');m.item(L.back).click();
  await until('back',async()=>target.getURL()===start&&!target.isLoading(),5000);
  m=await peekMenu();if(!m.item(L.forward).enabled)throw Error('forward disabled');m.item(L.forward).click();
  await until('forward',async()=>target.getURL()===other+'/third'&&!target.isLoading(),5000);
  m=await peekMenu();m.item(L.back).click();await until('back again',async()=>target.getURL()===start&&!target.isLoading(),5000);
  if(tab.getURL()!==site+'/')throw Error('the tab moved: '+tab.getURL())});
 await check('a link inside a peek stacks a second peek; next/prev switch',async()=>{
  await until('peek view shown',async()=>(await peekState()).open&&target.getURL().endsWith('/target'),3000);await sleep(500);
  await altClick(target,'inner');
  await until('stack of 2',async()=>{const s=await peekState();return s.count===2&&s.index===1},8000);
  await act('prev');await until('previous peek shown',async()=>(await peekState()).index===0,3000);
  await act('next');await until('next peek shown',async()=>(await peekState()).index===1,3000)});
 await check('Esc in the peek page closes the front peek',async()=>{
  const second=await until('second peek page',async()=>find(u=>u===other+'/second'),5000);
  await sleep(300);second.focus();second.sendInputEvent({type:'keyDown',keyCode:'Escape'});second.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  await until('one left',async()=>(await peekState()).count===1,4000)});
 await check('open as tab keeps the same page (no reload) and records history once',async()=>{
  const id=target.id;let navigations=0;target.on('did-start-navigation',(_e,_u,inPage,main)=>{if(main&&!inPage)navigations++});
  const before=await shell('browser.tabs.length');
  if(!await act('tab'))throw Error('action refused');
  await until('closed',async()=>!(await peekState()).open,3000);
  await until('new tab',async()=>(await shell('browser.tabs.length'))===before+1,4000);
  await sleep(700);
  if(target.isDestroyed()||target.id!==id)throw Error('webContents replaced');
  if(navigations)throw Error('navigated again ('+navigations+')');
  const h=await history();if(h.filter(u=>u.endsWith('/target')).length!==1)throw Error('history entries: '+h.filter(u=>u.endsWith('/target')).length)});
 await shell(`window.kinan.activate(${JSON.stringify(await shell('browser.tabs[0].id'))})`);await sleep(500);
 await tab.executeJavaScript('v.play().then(()=>true)',true);
 await check('a long press opens a peek',async()=>{
  await longPress(tab,'two');await until('peek open',async()=>{const s=await peekState();return s.open&&s.url.endsWith('/second')},8000);
  if(tab.getURL()!==site+'/')throw Error('the long press followed the link')});
 await check('a click on the backdrop closes the peek and the media resumes',async()=>{
  await sleep(600);const s=await peekState(),c=s.card;
  const x=Math.max(4,Math.round(c.x/2)),y=Math.round(c.y+c.height/2);
  win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});await sleep(30);
  win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});
  await until('closed by backdrop',async()=>!(await peekState()).open,3000);
  await until('media resumed',playing,3000)});
 await check('side by side pins the peek in split view beside its tab',async()=>{
  await altClick(tab,'three');await until('peek open',async()=>(await peekState()).open,8000);await sleep(400);
  if(!await act('pin'))throw Error('action refused');
  await until('split',async()=>{const ids=await shell('JSON.stringify(browser.split?.ids||browser.splitView?.ids||null)');return ids&&ids!=='null'&&JSON.parse(ids).length===2},4000);
  await until('media resumed',playing,3000)});
 await shell('window.kinan.splitView?.("close")').catch(()=>{});
 await check('setting off: a peek is recorded in history',async()=>{
  if(!await shell('window.kinan.browserPreference("quickPeekNoHistory",false)'))throw Error('preference refused');
  await shell(`window.kinan.activate(${JSON.stringify(await shell('browser.tabs[0].id'))})`);await sleep(400);
  await altClick(tab,'four');await until('peek open',async()=>{const s=await peekState();return s.open&&!s.loading},8000);
  await until('history entry',async()=>(await history()).some(u=>u.endsWith('/fourth')),4000);await act('close',true)});
 await check('«Add to board» is hidden without the canvas, and with it sends the peek to the board and closes the peek',async()=>{
  const hidden=()=>shell('document.querySelector("#quickPeek [data-peek=board]").hidden');
  // The build has the real board (ui/canvas.js): set it aside to check the button without one.
  await shell('window.__realCanvas=window.KinanCanvas;window.KinanCanvas=undefined;true');
  await altClick(tab,'four');await until('peek open',async()=>(await peekState()).open,8000);await sleep(300);
  if(!(await hidden()))throw Error('board button shown without the canvas');
  await act('close',true);await until('closed',async()=>!(await peekState()).open,3000);
  // A stand-in for ui/canvas.js (feat/spatial-canvas): KinanCanvas.addLink({url,title}).
  await shell('window.KinanCanvas={addLink:async l=>{window.__boardLinks=(window.__boardLinks||[]).concat([l]);return true}};true');
  await altClick(tab,'four');await until('peek open',async()=>{const s=await peekState();return s.open&&!s.loading},8000);await sleep(300);
  if(await hidden())throw Error('board button hidden with the canvas present');
  const label=await shell('document.querySelector("#quickPeek [data-peek=board]").getAttribute("aria-label")');
  if(label!==await shell('t("quickPeekAddToBoard")'))throw Error('label '+label);
  await shell('document.querySelector("#quickPeek [data-peek=board]").click()');
  await until('peek closed',async()=>!(await peekState()).open,3000);
  const sent=await until('link sent',()=>shell('window.__boardLinks'),3000);
  if(sent.length!==1||sent[0].url!==site+'/fourth'||sent[0].title!=='peek fourth')throw Error('sent '+JSON.stringify(sent));
  // The real board: the same button puts the peeked address on it as a link card.
  if(!(await shell('!!window.__realCanvas?.addLink')))throw Error('the board is not in this build');
  await shell('window.KinanCanvas=window.__realCanvas;true');
  await altClick(tab,'four');await until('peek open again',async()=>{const s=await peekState();return s.open&&!s.loading},8000);await sleep(300);
  await shell('document.querySelector("#quickPeek [data-peek=board]").click()');
  await until('peek closed again',async()=>!(await peekState()).open,3000);
  await until('link card on the real board',()=>shell('window.kinan.canvasState().then(s=>s.boards.some(b=>(b.links||[]).some(l=>l.url.endsWith("/fourth"))))'),5000);
  await shell('window.KinanCanvas.leave();true')});
 // Review checks (real Electron).
 const children=()=>win.contentView.children.map(v=>v.webContents?.getURL()||'');
 // The newest page at that address is the peek's (an earlier check left a tab on it too).
 const newest=url=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL()===url).sort((a,b)=>a.id-b.id).at(-1);
 const openPeek=async id=>{await act('close',true);await sleep(500);await altClick(tab,id);await until('peek open',async()=>{const s=await peekState();return s.open&&!s.loading},8000);await sleep(600)};
 const home=await shell('browser.tabs[0].id');
 await shell(`window.kinan.activate(${JSON.stringify(home)})`);await shell('window.kinan.splitView?.("close")').catch(()=>{});await sleep(500);
 await check('window.open in a peek: nothing without a click, one window with it',async()=>{
  await openPeek('three');const wc=await until('peek page',async()=>newest(site+'/third'),4000);
  await wc.executeJavaScript(`window.open(${JSON.stringify(site+'/second')});true`);await sleep(900);
  if((await peekState()).count!==1)throw Error('a script opened a window by itself');
  await wc.executeJavaScript(`(()=>{const b=document.createElement('button');b.id='pop';b.textContent='pop';b.style.cssText='font-size:30px;padding:20px';b.onclick=()=>window.open(${JSON.stringify(site+'/second')});document.body.prepend(b)})()`);
  await sleep(500);
  const {x,y}=await center(wc,'pop');wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});wc.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});
  await until('clicked window stacks',async()=>(await peekState()).count===2,5000);await act('close',true)});
 await check('a KINAN question shows above the peek, Esc answers it and the peek stays',async()=>{
  await openPeek('three');const shown=()=>children().includes(site+'/third');if(!shown())throw Error('peek page not in the window');
  await shell('window.__answer=undefined;kinanConfirm("?").then(a=>window.__answer=a);true');
  await until('page leaves the window',async()=>!shown(),3000);
  await sleep(500);if(!(await shell(`(()=>{const b=document.querySelector('#confirmRoot [data-kinan-confirm=no]').getBoundingClientRect();return !!document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('#confirmRoot')})()`)))throw Error('the question is under the peek layer');
  win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  await until('question answered',()=>shell('window.__answer===false'),3000);
  await until('peek page back',async()=>shown(),3000);if(!(await peekState()).open)throw Error('Esc closed the peek too');await act('close',true)});
 await check('Tab from the last header button goes into the page',async()=>{
  await openPeek('three');win.webContents.focus();await shell('document.querySelector("#quickPeek [data-peek=close]").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  const wc=newest(site+'/third');
  await until('page focused',async()=>wc.isFocused(),3000);await act('close',true)});
 await check('element full screen in a peek does not take the window',async()=>{
  await openPeek('three');const wc=newest(site+'/third');
  await wc.executeJavaScript('document.documentElement.requestFullscreen().then(()=>1,()=>0)',true);await sleep(1500);
  const full=win.isFullScreen(),element=await wc.executeJavaScript('!!document.fullscreenElement');await act('close',true);
  if(full||element)throw Error('full screen from a peek: window '+full+', element '+element)});
 await check('a page that closes itself closes its peek',async()=>{
  await openPeek('three');const wc=newest(site+'/third');
  await wc.executeJavaScript('setTimeout(()=>window.close(),50);true');await until('closed',async()=>!(await peekState()).open,4000)});
 await check('a long host is cut at its start in the header',async()=>{
  const long='http://paypal-secure-account-verification-login.aaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.evil.localhost:'+port+'/third';
  await tab.executeJavaScript(`document.getElementById('three').href=${JSON.stringify(long)};true`);await openPeek('three');
  if(process.env.KINAN_PEEK_SHOT)fs.writeFileSync(process.env.KINAN_PEEK_SHOT,(await win.webContents.capturePage()).toPNG());
  const cut=await shell('(()=>{const e=document.querySelector(".quick-peek-host");const r=document.createRange(),n=e.firstChild;r.setStart(n,n.length-12);r.setEnd(n,n.length-1);const a=r.getBoundingClientRect(),b=e.getBoundingClientRect();return{clipped:e.scrollWidth>e.clientWidth,endInside:a.left>=b.left-1&&a.right<=b.right+1}})()');
  await act('close',true);if(cut.clipped&&!cut.endInside)throw Error('the end of the host is hidden '+JSON.stringify(cut))});
 await check('switching tabs closes the peek, resumes the media and leaves the new page on top',async()=>{
  await shell(`window.kinan.newTab(${JSON.stringify(site+'/fourth')})`);await until('second tab',async()=>find(u=>u===site+'/fourth'),8000);await sleep(800);
  await shell(`window.kinan.activate(${JSON.stringify(home)})`);await sleep(600);await tab.executeJavaScript('v.play().then(()=>true)',true);
  await openPeek('two');await paused();await shell('window.kinan.activate(browser.tabs.at(-1).id)');
  // The fixture is muted video only, which Chromium keeps paused in a hidden tab: check that the resume ran there.
  await until('closed',async()=>!(await peekState()).open,3000);await until('resume ran',()=>tab.executeJavaScript('window.__kinanPeekPaused===null'),3000);await sleep(500);
  if(children().at(-1)!==site+'/fourth')throw Error('on top: '+JSON.stringify(children()))});
 finish();
})().catch(finish);
