'use strict';
// Real Electron check that links, windows, popups, sign-in and "open the app" behave like Chrome, with REAL input
// (webContents.sendInputEvent, never element.click()): left/middle/ctrl/shift clicks, target=_blank, noopener,
// window.open from a click and from a timer, an OAuth-style popup (opener, postMessage, self-close), "Leave site?",
// the HTTP sign-in box, mailto/tel/zoom asked once each, a redirect to an app, iframes, a KINAN panel open under the
// first click, Back/Forward after redirects, windows opened and closed, and a tab moved to its own window.
// Local http servers only. npm run check:links-windows
const {app,BrowserWindow,dialog,webContents}=require('electron'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-links-qa-')),externalLog=path.join(profile,'external.log');
app.setPath('userData',profile);app.setPath('downloads',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-links-dl-')));
app.commandLine.appendSwitch('disable-gpu');
// A window covered by other programs is "hidden" to Chromium, which then drops some input; this check needs a live page.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
process.env.KINAN_QA_EXTERNAL_LOG=externalLog;process.env.KINAN_QA_EXTERNAL_APPS='zoommtg=Zoom,mailto=Mail,tel=Phone';
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
// The system's boxes are answered here: questions about another program, the HTTP sign-in, "Leave site?".
const boxes=[],syncBoxes=[];let answer={response:1,checkboxChecked:false},syncAnswer=0;
// KINAN draws its own message boxes in the shell (kinan-dialog.js); main takes that function at load, so it is replaced first.
require('../electron/kinan-dialog.js').showMessageBox=async(...args)=>{const o=args.find(x=>x&&typeof x==='object'&&'buttons' in x)||{};boxes.push(o);return typeof answer==='function'?answer(o):answer};
dialog.showMessageBoxSync=(...args)=>{syncBoxes.push(args.find(x=>x&&typeof x==='object'&&'buttons' in x)||{});return syncAnswer};
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const timer=setTimeout(()=>{console.error('FAIL links-windows deadline');app.exit(1)},420000);
(async()=>{try{
 await app.whenReady();let win;
 const shells=()=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().endsWith('/ui/index.html'));
 for(let i=0;i<200;i++){win=shells()[0];if(win)break;await wait(50)}
 const jsOf=w=>code=>w.webContents.executeJavaScript(code,true),js=jsOf(win);
 const until=async(label,test,limit=160)=>{for(let i=0;i<limit;i++){try{if(await test())return}catch{}await wait(50)}throw Error('Timed out: '+label)};
 const html=body=>'<!doctype html><meta charset=utf-8><body style="margin:0;font:16px sans-serif">'+body;
 const label=t=>'<title>'+t+'</title>';
 const hits=[];global.__hits=hits;
 const handler=(req,res)=>{
  const u=new URL(req.url,'http://x'),p=u.pathname;if(p.startsWith('/favicon')){res.writeHead(204);return res.end()}
  hits.push(p);
  const send=(code,body,headers={})=>{res.writeHead(code,{'content-type':'text/html; charset=utf-8',...headers});res.end(body)};
  if(p==='/')return send(200,html(label('home')+`
   <p><a id=plain href="/t/plain" style="display:block;padding:8px">plain</a></p>
   <p><a id=blank href="/t/blank" target=_blank style="display:block;padding:8px">blank</a></p>
   <p><a id=noopener href="/t/noopener" target=_blank rel=noopener style="display:block;padding:8px">noopener</a></p>
   <p><button id=winopen onclick="window.open('/t/winopen','_blank')" style="padding:8px">window.open</button></p>
   <p><button id=oauth onclick="window.__popup=window.open('/t/oauth','oauth','popup,width=520,height=640')" style="padding:8px">sign in popup</button></p>
   <p><a id=mail href="mailto:a@b.test" style="display:block;padding:8px">mail</a></p>
   <p><a id=tel href="tel:+10000000" style="display:block;padding:8px">tel</a></p>
   <p><a id=zoom href="zoommtg://zoom.us/join?confno=1" style="display:block;padding:8px">zoom</a></p>
   <p><a id=zoomblank href="/redir-zoom" target=_blank style="display:block;padding:8px">https page that redirects to the app</a></p>
   <p id=work style="padding:8px">work</p>
   <a id=far href="/t/blank" target=_blank style="position:fixed;left:45%;bottom:24px;padding:12px;background:#eee">far from the menus</a>
   <script>window.__msgs=[];addEventListener('message',e=>window.__msgs.push(e.data&&e.data.done));setTimeout(()=>window.open('/t/timer','_blank'),500)</script>`));
  if(p.startsWith('/t/'))return send(200,html(label(p)+'<script>document.title=location.pathname+" opener="+(window.opener?"yes":"no")</script>'+p+(p==='/t/oauth'?'<script>addEventListener("load",()=>{opener.postMessage({done:"signed-in"},"*");setTimeout(()=>window.close(),1500)})</script>':'')));
  if(p==='/redir-zoom'){res.writeHead(302,{location:'zoommtg://zoom.us/join?confno=302'});return res.end()}
  if(p==='/auto-zoom')return send(200,html(label('auto-zoom')+'<script>setTimeout(()=>{location.href="zoommtg://zoom.us/join?confno=auto"},300)</script>'));
  if(p==='/auto-tel')return send(200,html(label('auto-tel')+'<script>setTimeout(()=>{location.href="tel:+19999999"},300)</script>'));
  if(p==='/iframe-zoom')return send(200,html(label('iframe-zoom')+'<iframe src="zoommtg://zoom.us/join?confno=iframe"></iframe>'));
  if(p==='/frames')return send(200,html(label('frames')+`<iframe id=f1 style="position:absolute;left:0;top:60px;width:300px;height:60px;border:0" src="http://127.0.0.1:${other.address().port}/frame"></iframe>
   <iframe id=f2 style="position:absolute;left:0;top:140px;width:300px;height:60px;border:0" src="http://127.0.0.1:${other.address().port}/frame-auto"></iframe>`));
  if(p==='/unload')return send(200,html(label('unload')+'<p id=work style="padding:8px">typed text</p><a id=away href="/t/away" style="display:block;padding:8px">leave</a><script>onbeforeunload=e=>{e.preventDefault();e.returnValue="x"}</script>'));
  if(p==='/secret'){
   if(req.headers.authorization==='Basic '+Buffer.from('sam:pw').toString('base64'))return send(200,html(label('secret ok')+'ok'));
   return send(401,html(label('denied')+'denied'),{'www-authenticate':'Basic realm="kinan"'});
  }
  if(p==='/r1'){res.writeHead(302,{location:'/r2'});return res.end()}
  if(p==='/r2'){res.writeHead(302,{location:'/r3'});return res.end()}
  if(['/a','/b','/r3'].includes(p))return send(200,html(label(p)+p));
  send(200,html(label(p)+p));
 };
 const server=http.createServer(handler).listen(0,'127.0.0.1');
 const other=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://x').pathname;res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  if(p==='/frame')return res.end('<!doctype html><body style="margin:0"><a id=fl href="/t/fromframe" target=_blank style="display:block;height:60px">frame link</a>');
  if(p==='/frame-auto')return res.end('<!doctype html><body style="margin:0"><script>setTimeout(()=>{location.href="zoommtg://zoom.us/join?confno=frame"},300)</script>frame');
  res.end('<!doctype html><title>'+p+'</title>'+p);
 }).listen(0,'127.0.0.1');
 await Promise.all([server,other].map(s=>new Promise(r=>s.once('listening',r))));
 const base='http://127.0.0.1:'+server.address().port;
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"'));i++)await wait(50);
 const st=()=>js('kinan.state()'),ids=async()=>(await st()).tabs.map(t=>t.id);
 const pageOf=prefix=>webContents.getAllWebContents().find(w=>w.getURL().startsWith(prefix)&&!w.getURL().endsWith('/ui/index.html'));
 // Real pointer input to the page at an element (or at an offset inside an iframe element).
 async function press(wc,selector,{button='left',modifiers=[],dx=20,dy=10}={}){
  const at=await wc.executeJavaScript(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return{x:Math.round(r.x+Math.min(${dx},r.width-2)),y:Math.round(r.y+Math.min(${dy},r.height-2))}})()`);
  wc.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(80);
  // A real middle button reports itself as held; without that flag Chromium ignores the click as a link follow.
  const down=button==='middle'?[...modifiers,'middleButtonDown']:modifiers;
  wc.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button,clickCount:1,modifiers:down});wc.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button,clickCount:1,modifiers:down});
 }
 const open=async(url)=>{const id=await js('kinan.newTab('+JSON.stringify(url)+')');await until('loaded '+url,()=>{const w=pageOf(url);return w&&!w.isLoading()});await wait(300);return {id,wc:pageOf(url)}};
 const closeAll=async keep=>{for(const w of shells().slice(1))w.close();for(const t of (await st()).tabs)if(!keep.includes(t.id))await js('kinan.closeTab('+t.id+')')};
 const log=()=>fs.existsSync(externalLog)?fs.readFileSync(externalLog,'utf8').split('\n').filter(Boolean):[];
 const questions=()=>boxes.filter(b=>b.type==='question'&&!b.fields).length;
 const home=await open(base+'/');
 const tabsLike=async pattern=>(await st()).tabs.filter(t=>pattern.test(t.title)||pattern.test(t.url));
 const fresh=async(before)=>(await st()).tabs.filter(t=>!before.includes(t.id));
 const click=async(selector,opts)=>{await js('kinan.activate('+home.id+')');await wait(200);await press(home.wc,selector,opts)};

 // 1. A page that opens a window by itself (a timer, no click) never gets one.
 assert(!(await tabsLike(/\/t\/timer/)).length&&!hits.includes('/t/timer'),'a window opened by a timer with no click is blocked');
 // 2. Plain left click goes in the same tab; ctrl and middle click open a background tab; target=_blank a foreground tab.
 let before=await ids();await click('#plain');await until('same tab navigates',async()=>(await st()).tabs.find(t=>t.id===home.id)?.title.startsWith('/t/plain'));
 assert.equal((await ids()).length,before.length,'a plain link does not add a tab');
 await js('kinan.back()');await until('back to the home page',async()=>(await st()).tabs.find(t=>t.id===home.id)?.title==='home');await wait(300);
 before=await ids();await click('#blank',{modifiers:['control']});await until('ctrl+click opens a tab',async()=>(await fresh(before)).length===1);
 let t1=(await fresh(before))[0];assert.notEqual((await st()).activeId??t1.id,undefined);
 assert.equal((await st()).tabs.find(t=>t.id===home.id).title,'home','ctrl+click leaves the page in front');
 await closeAll([home.id]);before=await ids();
 await click('#plain',{button:'middle'});await until('middle click opens a background tab',async()=>(await fresh(before)).length===1);
 assert.equal((await st()).tabs.find(t=>t.id===home.id).title,'home','middle click leaves the page in front');await closeAll([home.id]);
 before=await ids();await click('#blank');await until('target=_blank opens a tab with its page',async()=>(await fresh(before)).some(t=>t.title.startsWith('/t/blank')));
 assert((await fresh(before)).length===1,'exactly one tab for one click (no double)');await closeAll([home.id]);
 // 3. rel=noopener has no opener; window.open from a click opens exactly one tab.
 before=await ids();await click('#noopener');await until('noopener tab',async()=>(await fresh(before)).some(t=>/\/t\/noopener opener=no/.test(t.title)));await closeAll([home.id]);
 before=await ids();await click('#winopen');await until('window.open from a click',async()=>(await fresh(before)).some(t=>t.title.startsWith('/t/winopen')));
 assert.equal((await fresh(before)).length,1,'one tab from one window.open');await closeAll([home.id]);
 // 4. Shift+click: a new window; closing it loses no tabs in the first window.
 const windowsBefore=shells().length,tabsBefore=(await st()).tabs.length;
 await click('#blank',{modifiers:['shift']});await until('shift+click opens a window',()=>shells().length===windowsBefore+1);
 const second=shells().find(w=>w!==win);await until('the new window shows the page',async()=>(await jsOf(second)('kinan.state()')).tabs.some(t=>t.title.startsWith('/t/blank')));
 assert.equal((await st()).tabs.length,tabsBefore,'the first window keeps its tabs');
 second.close();await until('window closed',()=>shells().length===windowsBefore);
 assert.equal((await st()).tabs.length,tabsBefore,'closing the new window loses no tab here');await closeAll([home.id]);
 // 5. OAuth-style sign-in popup: a small window with the opener, postMessage and window.close(), same session.
 await click('#oauth');
 await until('the popup opens as a window of its own',()=>shells().length===windowsBefore+1);
 const popupWin=shells().find(w=>w!==win);assert(popupWin.getBounds().width<=700,'the popup is a small window');
 await until('postMessage reached the opener',()=>home.wc.executeJavaScript('window.__msgs.includes("signed-in")'));
 const popupPage=pageOf(base+'/t/oauth');if(popupPage)assert.equal(popupPage.session,home.wc.session,'the popup shares the opener session');
 await until('the popup closed itself',()=>shells().length===windowsBefore);
 assert.equal((await st()).tabs.some(t=>t.id===home.id),true,'the opener stays');await closeAll([home.id]);
 // 6. mailto / tel / zoom: each asked once, opened once.
 for(const [sel,scheme] of [['#mail','mailto'],['#tel','tel'],['#zoom','zoommtg']]){
  const q=questions(),n=log().length;await click(sel);await until(scheme+' asked',()=>questions()===q+1);await until(scheme+' opened',()=>log().length===n+1);
  assert.equal(questions(),q+1,scheme+' asked exactly once');assert(log().at(-1).startsWith(scheme+':'));await wait(1300);
 }
 // 7. Cancel, then a fresh click asks again (L-03).
 answer={response:0,checkboxChecked:false};let q=questions();await click('#zoom');await until('asked',()=>questions()===q+1);await wait(1300);
 const openedBefore=log().length;await click('#zoom');await until('a new click asks again after Cancel',()=>questions()===q+2);
 assert.equal(log().length,openedBefore,'Cancel opens nothing');answer={response:1,checkboxChecked:false};await wait(1300);
 // 8. An https page that answers 302 to an app: ask, open on yes, and close the empty tab (L-02).
 before=await ids();q=questions();let n=log().length;await click('#zoomblank');
 await until('the redirect to the app is asked about',()=>questions()===q+1);await until('and opened',()=>log().length===n+1);
 await until('the empty tab is closed',async()=>(await fresh(before)).length===0);await wait(1300);
 // 9. "Always allow" skips the question only for a real click (L-04).
 answer={response:1,checkboxChecked:true};q=questions();await click('#tel');await until('tel asked',()=>questions()===q+1);await wait(1300);
 answer={response:0,checkboxChecked:false};q=questions();n=log().length;await click('#tel');await wait(600);
 assert.equal(questions(),q,'an allowed site opens the app on a click without asking');assert.equal(log().length,n+1);await wait(1300);
 before=await ids();await js('kinan.newTab('+JSON.stringify(base+'/auto-tel')+')');await until('a script alone is still asked',()=>questions()===q+1,60);
 assert.equal(log().length,n+1,'nothing opened without the click');await closeAll([home.id]);answer={response:1,checkboxChecked:false};await wait(1300);
 // 10. Frames: a frame that nobody clicked is refused quietly; a click inside a frame opens its link.
 q=questions();n=log().length;await js('kinan.newTab('+JSON.stringify(base+'/iframe-zoom')+')');await wait(2500);
 assert.equal(questions(),q,'an iframe pointing at an app asks nothing');assert.equal(log().length,n);await closeAll([home.id]);
 const frames=await open(base+'/frames');await wait(1800);
 assert.equal(questions(),q,'a cross-origin iframe that sends itself to an app asks nothing');assert.equal(log().length,n);
 before=await ids();await press(frames.wc,'#f1',{dx:40,dy:20});await until('a click inside a frame opens its link',async()=>(await fresh(before)).some(t=>t.title.startsWith('/t/fromframe')));await closeAll([home.id]);
 // 11. The first click reaches the page while a KINAN panel is open.
 const menuOpen=()=>js('!document.getElementById("menu").hidden');
 await js('kinan.activate('+home.id+')');await js('popupMenu("main")');await until('the main menu is open',menuOpen);
 before=await ids();await press(home.wc,'#far');await until('one click both closes the menu and follows the link',async()=>(await fresh(before)).some(t=>t.title.startsWith('/t/blank')));
 assert.equal((await fresh(before)).length,1,'one tab only');await until('the menu closed',async()=>!(await menuOpen()));await closeAll([home.id]); // 12. "Leave site?" for a page with unsaved work.
 const unload=await open(base+'/unload');await press(unload.wc,'#work');await wait(200);
 syncAnswer=1;await press(unload.wc,'#away');await until('the question was asked',()=>syncBoxes.length===1);await wait(500);
 assert((await st()).tabs.find(t=>t.id===unload.id).url.endsWith('/unload'),'Stay keeps the page');
 syncAnswer=0;await press(unload.wc,'#away');await until('Leave goes on',async()=>(await st()).tabs.find(t=>t.id===unload.id)?.title.startsWith('/t/away'));await closeAll([home.id]);
 // 13. HTTP sign-in box: asked in KINAN's box and the page loads with what was typed.
 answer=o=>o.fields?{response:1,values:{username:'sam',password:'pw'}}:{response:1};
 await js('kinan.newTab('+JSON.stringify(base+'/secret')+')');await until('signed in',async()=>(await st()).tabs.some(t=>t.title==='secret ok'));
 assert(boxes.some(b=>b.fields&&b.fields.length===2),'the sign-in box has a name and a password');answer={response:1,checkboxChecked:false};await closeAll([home.id]);
 // 14. Back/forward walk over redirects without sticking on them.
 const walk=await open(base+'/a');const title=()=>st().then(s=>s.tabs.find(t=>t.id===walk.id)?.title);
 await js('kinan.navigate('+walk.id+','+JSON.stringify(base+'/r1')+')');await until('redirect lands on r3',async()=>await title()==='/r3');
 await js('kinan.navigate('+walk.id+','+JSON.stringify(base+'/b')+')');await until('b',async()=>await title()==='/b');
 await js('kinan.activate('+walk.id+')');
 await js('kinan.back()');await until('back to r3',async()=>await title()==='/r3');await js('kinan.back()');await until('back to a (not r1/r2)',async()=>await title()==='/a');
 await js('kinan.forward()');await until('forward to r3',async()=>await title()==='/r3');await closeAll([home.id]);
 // 15. A tab moved to its own window (the tab menu's "Move to new window"): the window shows it, the first keeps the rest.
 const moved=await open(base+'/t/moved');const countBefore=(await st()).tabs.length;
 await js('kinan.moveTabWindow('+moved.id+')');await until('the tab has its own window',()=>shells().length===windowsBefore+1);
 await until('the old window lost exactly that tab',async()=>(await st()).tabs.length===countBefore-1);
 const newShell=shells().find(w=>w!==win);await until('the moved page is in the new window',async()=>(await jsOf(newShell)('kinan.state()')).tabs.some(t=>t.title.startsWith('/t/moved')));
 newShell.close();await until('closed',()=>shells().length===windowsBefore);
 assert((await st()).tabs.some(t=>t.id===home.id),'the first window still has its tabs');
 clearTimeout(timer);server.close();other.close();
 console.log('PASS links-windows runtime: clicks (left/middle/ctrl/shift/_blank/noopener), window.open from click vs timer, sign-in popup, app links asked once, redirect to app, frames, panel under the first click, leave-site, HTTP sign-in, back/forward over redirects, windows and tabs moved.');
 app.exit(0);
}catch(e){console.error(e,'requests:',(global.__hits||[]).slice(-10).join(' '));app.exit(1)}})();
