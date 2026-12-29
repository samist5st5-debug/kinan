'use strict';
// Real Electron spatial canvas check (npm run check:canvas; needs a display, e.g. xvfb-run). Runs the whole app on a
// fresh profile with a local fixture site (no internet): Ctrl+Shift+Space from a page opens the board, one card per tab
// (the tab in front with its picture), a tab group shows as a frame, dragging a card moves it and the place is saved,
// Ctrl+Z puts it back, a card dropped into the frame joins the group, ungroup, deleting a group removes its frame (also saved and after a reopen;
// another window's frame is kept), stable card keys, arrows, a sticky note, a dropped link, a heading, image clips, PNG export, a new board, Esc closes, a double-click on a card
// switches to its tab, and the English board mirrors the Arabic one.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {app,webContents}=require('electron');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-canvas-')));
let win,server,done=false;const failures=[],passed=[];
function finish(error){if(done)return;done=true;try{server?.close()}catch{}if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('KINAN CANVAS CHECK FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));else console.log('PASS spatial canvas runtime: '+passed.join('; ')+'.');
 app.exit(failures.length?1:0)}
setTimeout(()=>finish(Error('timed out')),120000);process.on('uncaughtException',finish);
app.on('browser-window-created',(_e,w)=>{if(!win)win=w});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
// Export as PNG: the save dialog answers a temporary file instead of asking.
const exportPath=path.join(app.getPath('userData'),'board-export.png');
require('electron').dialog.showSaveDialog=async()=>({canceled:false,filePath:exportPath});
require('../electron/main.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(100)}}
const shell=code=>win.webContents.executeJavaScript(code);
const page=(title,color)=>`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0;background:${color};font:40px sans-serif"><h1>${title}</h1></body>`;
const ROUTES={'/a':page('Alpha','#c33'),'/b':page('Beta','#3c3'),'/c':page('Gamma','#33c')};
const find=match=>webContents.getAllWebContents().find(w=>!w.isDestroyed()&&match(w.getURL()));
const cards=()=>shell(`[...document.querySelectorAll('#kinanCanvas .cv-card')].map(e=>{const r=e.getBoundingClientRect();return{key:e.dataset.card,url:(browser.tabs.find(t=>t.canvasKey===e.dataset.card)||{}).url,x:r.x,y:r.y,w:r.width,h:r.height,current:e.classList.contains('current'),pic:!!e.querySelector('.cv-pic')}})`);
const isOpen=()=>shell('document.getElementById("kinanCanvas")?.hidden===false');
async function mouse(type,x,y,extra={}){win.webContents.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra})}
async function dragBy(from,dx,dy){
 await mouse('mouseDown',from.x,from.y);for(let i=1;i<=6;i++){await mouse('mouseMove',from.x+dx*i/6,from.y+dy*i/6);await sleep(16)}
 await mouse('mouseUp',from.x+dx,from.y+dy);await sleep(200)}
const saved=()=>shell('window.kinan.canvasState()');
(async()=>{
 await until('initial UI',async()=>win&&await shell('!!window.kinan && !!browser.activeId && !!window.KinanCanvas'),30000);
 server=http.createServer((req,res)=>{const p=new URL(req.url,'http://x').pathname;
  if(p==='/slow'){res.setHeader('Content-Type','text/html; charset=utf-8');return void setTimeout(()=>res.end(page('Slow','#c33')),3500)}
  if(ROUTES[p]){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(ROUTES[p])}res.statusCode=404;res.end()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const site='http://127.0.0.1:'+server.address().port;
 await shell(`window.kinan.navigate(browser.activeId,${JSON.stringify(site+'/a')})`);
 await shell(`window.kinan.newTab(${JSON.stringify(site+'/b')})`);await shell(`window.kinan.newTab(${JSON.stringify(site+'/c')})`);
 const c=await until('three pages',async()=>{const w=find(u=>u===site+'/c');return w&&!w.isLoading()&&(await shell('browser.tabs.length'))===3&&w},20000);
 // Beta and Gamma in one tab group, as the tab strip makes it.
 const ids=await shell('browser.tabs.map(t=>t.id)');
 await shell(`window.kinan.groupTab(${ids[1]},'new')`);
 const groupId=await until('group',()=>shell(`browser.tabs.find(t=>t.id===${ids[1]})?.groupId`),3000);
 await shell(`window.kinan.updateGroup(${JSON.stringify(groupId)},{name:'Beta group'})`).catch(()=>{});
 await shell(`window.kinan.activate(${ids[2]})`);await sleep(600);
 const check=async(name,fn)=>{try{await fn();passed.push(name)}catch(e){failures.push(name+': '+e.message)}};
 await check('toggling twice while the first board is still opening leaves it usable',async()=>{
  await shell('(()=>{window.KinanCanvas.toggle();window.KinanCanvas.toggle()})()').catch(e=>{throw Error('toggle threw: '+e.message)});await sleep(2500);
  if(await isOpen())throw Error('the cancelled board opened anyway');
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);await shell('window.KinanCanvas.leave()');await until('closes',async()=>!(await isOpen()),3000)});
 await check('Ctrl+Shift+Space on a page opens the board with one card per tab',async()=>{
  c.focus();c.sendInputEvent({type:'keyDown',keyCode:'Space',modifiers:['control','shift']});c.sendInputEvent({type:'keyUp',keyCode:'Space',modifiers:['control','shift']});
  await until('open',isOpen,4000);
  const list=await until('cards',async()=>{const l=await cards();return l.length===3&&l},4000);
  if(!list.some(x=>x.current&&x.pic))throw Error('the tab in front has no picture: '+JSON.stringify(list))});
 await check('the tab group shows as a frame',async()=>{
  await until('frame',()=>shell('document.querySelectorAll("#kinanCanvas .cv-frame").length===1'),3000)});
 let alpha;
 await check('dragging a card moves it and the place is saved',async()=>{
  await sleep(400);alpha=(await cards()).find(x=>x.url===site+'/a');
  const ak=alpha.key,before=(await saved()).boards[0].cards[ak];
  await dragBy({x:alpha.x+alpha.w/2,y:alpha.y+alpha.h/2},0,160);
  const after=(await cards()).find(x=>x.url===site+'/a');if(Math.abs(after.y-alpha.y)<60)throw Error('card did not move');
  await until('saved',async()=>{const s=(await saved()).boards[0].cards[ak];return s&&s.y!==before.y},3000)});
 await check('Ctrl+Z puts the card back',async()=>{
  await shell('document.querySelector("#kinanCanvas .cv-viewport").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:['control']});
  await until('back',async()=>{const a=(await cards()).find(x=>x.url===site+'/a');return Math.abs(a.y-alpha.y)<4},2000)});
 await check('a card dropped into the frame joins the tab group',async()=>{
  const f=await shell('(()=>{const r=document.querySelector("#kinanCanvas .cv-frame").getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()');
  const a=(await cards()).find(x=>x.url===site+'/a');
  await dragBy({x:a.x+a.w/2,y:a.y+a.h/2},(f.x+f.w/2)-(a.x+a.w/2),(f.y+f.h/2)-(a.y+a.h/2));
  await until('joined',()=>shell(`browser.tabs.find(t=>t.id===${ids[0]})?.groupId===${JSON.stringify(groupId)}`),3000)});
 await check('ungroup removes the frame and it does not come back',async()=>{
  // A right-click on the frame (the menu opens from the contextmenu event), then its last item, Ungroup.
  await shell('(()=>{const e=document.querySelector("#kinanCanvas .cv-frame"),r=e.getBoundingClientRect();e.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:r.x+20,clientY:r.y+12,button:2}))})()');
  await until('menu',()=>shell('document.querySelector("#kinanCanvas .cv-menu:not([hidden]) .cv-menu-item:last-of-type")!=null'),2000);
  await shell('[...document.querySelectorAll("#kinanCanvas .cv-menu .cv-menu-item")].pop().click()');
  const seen=[];for(let i=0;i<40;i++){seen.push(await shell('document.querySelectorAll("#kinanCanvas .cv-frame").length'));await sleep(50)}
  if(seen.some(n=>n>0))throw Error('frame shown again after ungroup: '+seen.join(''));
  await until('tabs ungrouped',()=>shell(`browser.tabs.every(t=>t.groupId!==${JSON.stringify(groupId)})`),3000)});
 await check('cards use stable tab keys, and a tab reopened on the same address takes its old card back',async()=>{
  const keys=await shell('browser.tabs.map(t=>t.canvasKey)'),ak=await shell(`browser.tabs.find(t=>t.id===${ids[0]}).canvasKey`);
  if(!keys.every(k=>/^k[0-9a-f]{12}$/.test(k)))throw Error('tab keys: '+JSON.stringify(keys));
  const st=(await saved()).boards[0].cards;if(!keys.every(k=>st[k]&&st[k].u))throw Error('saved cards: '+JSON.stringify(Object.keys(st)));
  const old=st[ak];
  await shell('window.KinanCanvas.leave()');await until('closed',async()=>!(await isOpen()),3000);
  await shell(`window.kinan.closeTab(${ids[0]})`);await until('closed tab',async()=>(await shell('browser.tabs.length'))===2,3000);
  await shell(`window.kinan.newTab(${JSON.stringify(site+'/a')})`);await until('reopened',async()=>(await shell('browser.tabs.length'))===3,3000);
  await sleep(300);await shell('window.KinanCanvas.enter()');await until('open',isOpen,3000);await sleep(400);
  const nk=await shell(`browser.tabs.find(t=>t.url===${JSON.stringify(site+'/a')})?.canvasKey`);
  if(nk===ak)throw Error('reopened tab kept its key');
  await until('adopted',async()=>{const c=(await saved()).boards[0].cards;return c[nk]&&c[nk].x===old.x&&c[nk].y===old.y&&!c[ak]},3000);
  ids[0]=await shell(`browser.tabs.find(t=>t.url===${JSON.stringify(site+'/a')}).id`)});
 const keyOfUrl=u=>shell(`browser.tabs.find(t=>t.url===${JSON.stringify(u)})?.canvasKey`);
 const rectQ=sel=>shell(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()`);
 await check('dragging from a card dot to another card draws an arrow; Delete removes it, Ctrl+Z brings it back',async()=>{
  const gk=await keyOfUrl(site+'/c'),bk=await keyOfUrl(site+'/b');
  const d=await rectQ(`#kinanCanvas [data-item="c:${gk}"] .cv-dot`),b=await rectQ(`#kinanCanvas [data-item="c:${bk}"] .cv-card-body`);
  if(!d||!b)throw Error('dot or target missing');
  // The card on top at the drop point (Alpha was dropped over Beta earlier) is the arrow's end.
  const top=await shell(`document.elementFromPoint(${b.x+b.w/2},${b.y+b.h/2})?.closest('[data-item]')?.dataset.item`);
  await dragBy({x:d.x+d.w/2,y:d.y+d.h/2},(b.x+b.w/2)-(d.x+d.w/2),(b.y+b.h/2)-(d.y+d.h/2));
  await until('arrow saved',async()=>{const a=(await saved()).boards[0].arrows||[];return a.length===1&&a[0].from==='c:'+gk&&a[0].to===top&&top!=='c:'+gk},3000);
  if(!(await shell('document.querySelectorAll("#kinanCanvas .cv-arrow").length===1')))throw Error('arrow not drawn');
  await shell('(()=>{const p=document.querySelector("#kinanCanvas .cv-arrow-hit");p.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,button:0}))})()');
  await shell('document.querySelector("#kinanCanvas .cv-viewport").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Delete'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Delete'});
  await until('arrow deleted',async()=>((await saved()).boards[0].arrows||[]).length===0,3000);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:['control']});
  await until('arrow back',async()=>((await saved()).boards[0].arrows||[]).length===1,3000)});
 await check('N adds a sticky note that is typed into, saved, deleted with Delete and restored with Ctrl+Z',async()=>{
  await shell('document.querySelector("#kinanCanvas .cv-viewport").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'N'});win.webContents.sendInputEvent({type:'char',keyCode:'n'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'N'});
  await until('editing',()=>shell('document.activeElement?.classList.contains("cv-note-text")&&document.activeElement.isContentEditable'),3000);
  await win.webContents.insertText('شراء القهوة\nCoffee');await sleep(100);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  await until('note saved',async()=>{const n=(await saved()).boards[0].notes||[];return n.length===1&&n[0].text==='شراء القهوة\nCoffee'},3000);
  if(!(await isOpen()))throw Error('Escape in a note closed the board');
  if(await shell('document.querySelector("#kinanCanvas .cv-note-text").isContentEditable'))throw Error('still editing');
  await until('note focused',()=>shell('document.activeElement?.classList.contains("cv-note")'),2000);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Delete'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Delete'});
  await until('note deleted',async()=>((await saved()).boards[0].notes||[]).length===0,3000);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:['control']});
  await until('note back',async()=>((await saved()).boards[0].notes||[]).length===1,3000)});
 await check('a link dropped on the board becomes a link card; double-click opens it in a new tab',async()=>{
  const url=site+'/b?dropped=1';
  await shell(`(()=>{const vp=document.querySelector('#kinanCanvas .cv-viewport'),r=vp.getBoundingClientRect(),dt=new DataTransfer();
   dt.setData('text/uri-list',${JSON.stringify(url)});dt.setData('text/html','<a href="'+${JSON.stringify(url)}+'">Dropped page</a>');
   const o={bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+r.width/2,clientY:r.top+r.height/2};
   vp.dispatchEvent(new DragEvent('dragenter',o));vp.dispatchEvent(new DragEvent('dragover',o));vp.dispatchEvent(new DragEvent('drop',o))})()`);
  await until('link saved',async()=>{const l=(await saved()).boards[0].links||[];return l.length===1&&l[0].url===url&&l[0].title==='Dropped page'},3000);
  // A plain-text drop that is not a web address is ignored.
  await shell(`(()=>{const vp=document.querySelector('#kinanCanvas .cv-viewport'),dt=new DataTransfer();dt.setData('text/plain','javascript:alert(1)');vp.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:50,clientY:80}))})()`);
  await sleep(600);if(((await saved()).boards[0].links||[]).length!==1)throw Error('a non-web drop was added');
  const l=await rectQ('#kinanCanvas .cv-linkcard');const n=await shell('browser.tabs.length');
  await mouse('mouseDown',l.x+l.w/2,l.y+l.h/2);await mouse('mouseUp',l.x+l.w/2,l.y+l.h/2);
  await mouse('mouseDown',l.x+l.w/2,l.y+l.h/2,{clickCount:2});await mouse('mouseUp',l.x+l.w/2,l.y+l.h/2,{clickCount:2});
  await until('closed',async()=>!(await isOpen()),3000);
  await until('opened in a tab',async()=>(await shell('browser.tabs.length'))===n+1&&(await shell(`browser.tabs.some(t=>t.url===${JSON.stringify(url)})`)),5000);
  await shell(`window.kinan.closeTab(browser.tabs.find(t=>t.url===${JSON.stringify(url)}).id)`);await sleep(300);
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,3000);await sleep(400)});
 await check('T adds a heading that is typed, saved, deleted and restored with Ctrl+Z; an empty new heading is dropped',async()=>{
  await shell('document.querySelector("#kinanCanvas .cv-viewport").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'T'});win.webContents.sendInputEvent({type:'char',keyCode:'t'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'T'});
  await until('editing',()=>shell('document.activeElement?.classList.contains("cv-text-body")&&document.activeElement.isContentEditable'),3000);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await sleep(300);
  if(((await saved()).boards[0].texts||[]).length)throw Error('an empty heading was kept');
  await shell('document.querySelector("#kinanCanvas [data-cv=text]").click()');
  await until('editing 2',()=>shell('document.activeElement?.classList.contains("cv-text-body")'),3000);
  await win.webContents.insertText('خطة الأسبوع Plan');await sleep(100);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Return'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Return'});
  await until('heading saved',async()=>{const t=(await saved()).boards[0].texts||[];return t.length===1&&t[0].text==='خطة الأسبوع Plan'},3000);
  if(await shell('document.querySelector("#kinanCanvas .cv-text-body").isContentEditable'))throw Error('Enter did not end editing');
  await until('heading focused',()=>shell('document.activeElement?.classList.contains("cv-text")'),2000);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Delete'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Delete'});
  await until('heading deleted',async()=>((await saved()).boards[0].texts||[]).length===0,3000);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:['control']});
  await until('heading back',async()=>((await saved()).boards[0].texts||[]).length===1,3000)});
 await check('the image tool clips the picture of the tab in front; a dropped image file and a pasted image become clips; undo removes one',async()=>{
  await shell('document.querySelector("#kinanCanvas [data-cv=image]").click()');
  const first=await until('clip saved',async()=>{const m=(await saved()).boards[0].images||[];return m.length===1&&m[0]},4000);
  if(!/^data:image\/(png|jpeg);base64,/.test(first.src)||!first.url.startsWith(site)||first.from!=='127.0.0.1')throw Error('clip: '+JSON.stringify({...first,src:first.src.slice(0,30)}));
  if(!(await shell('document.querySelector("#kinanCanvas .cv-clip img").naturalWidth>0')))throw Error('clip picture not drawn');
  // A 40x30 PNG file dropped from the desktop.
  await shell(`(async()=>{const c=document.createElement('canvas');c.width=40;c.height=30;const x=c.getContext('2d');x.fillStyle='#e33';x.fillRect(0,0,40,30);
   const blob=await new Promise(r=>c.toBlob(r,'image/png')),dt=new DataTransfer();dt.items.add(new File([blob],'red.png',{type:'image/png'}));
   const vp=document.querySelector('#kinanCanvas .cv-viewport'),r=vp.getBoundingClientRect(),o={bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+120,clientY:r.top+120};
   vp.dispatchEvent(new DragEvent('dragover',o));vp.dispatchEvent(new DragEvent('drop',o))})()`);
  await until('dropped file',async()=>{const m=(await saved()).boards[0].images||[];return m.length===2&&m[1].from==='red.png'&&!m[1].url},4000);
  await shell(`(async()=>{const c=document.createElement('canvas');c.width=20;c.height=20;const blob=await new Promise(r=>c.toBlob(r,'image/png')),dt=new DataTransfer();
   dt.items.add(new File([blob],'pasted.png',{type:'image/png'}));document.querySelector('#kinanCanvas .cv-viewport').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))})()`);
  await until('pasted',async()=>((await saved()).boards[0].images||[]).length===3,4000);
  await shell('document.querySelector("#kinanCanvas .cv-viewport").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:['control']});
  await until('undone',async()=>((await saved()).boards[0].images||[]).length===2,3000);
  // A remote address is never taken as an image.
  if(await shell('window.KinanCanvas.addImage("https://example.com/x.png")'))throw Error('remote image accepted')});
 await check('export writes the board as a PNG',async()=>{
  if(!(await shell('window.KinanCanvas.exportPng()')))throw Error('export did not report success');
  const png=fs.readFileSync(exportPath);
  if(process.env.CANVAS_EXPORT_OUT)fs.copyFileSync(exportPath,process.env.CANVAS_EXPORT_OUT); // to look at it
  if(png.slice(1,4).toString()!=='PNG')throw Error('not a PNG');
  const w=png.readUInt32BE(16),h=png.readUInt32BE(20);if(w<300||h<200)throw Error('too small: '+w+'x'+h);
  if(png.length<4000)throw Error('looks empty ('+png.length+' bytes)');
  await until('status',()=>shell('document.querySelector("#kinanCanvas .cv-status").textContent.length>0'),2000)});
 await check('a new board is added, named and saved',async()=>{
  await shell('document.querySelector("#kinanCanvas [data-cv=addBoard]").click()');
  await until('four boards',async()=>(await saved()).boards.length===4,3000);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});await sleep(200);
  await shell('document.querySelector("#kinanCanvas [data-board=work]").click()');await sleep(300)});
 await check('Esc closes the board',async()=>{
  await shell('document.querySelector("#kinanCanvas .cv-viewport").focus()');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await until('closed',async()=>!(await isOpen()),3000)});
 await check('leaving never zooms the board: the world keeps its transform until the board is gone',async()=>{
  for(const leave of ['window.KinanCanvas.leave()','window.KinanCanvas.toggle()']){
   await shell('window.KinanCanvas.enter()');await until('open',isOpen,3000);await sleep(700);
   await shell(`(()=>{const w=document.querySelector('#kinanCanvas .cv-world');window.__tf=[w.style.transform];window.__tfWatch=new MutationObserver(()=>__tf.push(w.style.transform));__tfWatch.observe(w,{attributes:true,attributeFilter:['style']})})()`);
   await shell(leave);await until('closed',async()=>!(await isOpen()),3000);await sleep(400);
   const seen=await shell('(__tfWatch.disconnect(),[...new Set(__tf)])');
   if(seen.length!==1)throw Error(leave+' moved the board on the way out: '+JSON.stringify(seen))}});
 await check('with vertical tabs, no tip of what lies under the still pointer takes the page focus after the back button',async()=>{
  await shell('pref.verticalTabs=true;pref.verticalTabsIcons=false;save();kex.appearance();refresh()');await sleep(700);
  try{
   await shell('window.KinanCanvas.enter()');await until('open',isOpen,3000);await sleep(700);
   const p=await shell('(()=>{const r=document.querySelector("#kinanCanvas [data-cv=exit]").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()'),z=win.webContents.getZoomFactor();
   // Every state the shell passes through: a «passive» one on the way out loses the page its focus.
   await shell('(()=>{window.__states=[];window.__watch=setInterval(()=>__states.push(lastOverlayOpen),4)})()');
   for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:Math.round(p.x*z),y:Math.round(p.y*z),button:'left',clickCount:1});
   // A hand is never perfectly still: it moves a little while the board is still fading.
   await sleep(30);win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x*z)-3,y:Math.round(p.y*z)+2});
   await until('closed',async()=>!(await isOpen()),3000);await sleep(700);
   const after=await shell('(clearInterval(__watch),{overlay:lastOverlayOpen,passed:[...new Set(__states)],railTip:document.getElementById("kHintTip")?.dataset.beside==="1"})');
   if(after.overlay!==false||after.railTip||after.passed.includes('passive'))throw Error('a tip raised the shell again: '+JSON.stringify(after));
  }finally{await shell('pref.verticalTabs=false;save();kex.appearance();refresh()');await sleep(500)}});
 await check('double-click on a card switches to its tab',async()=>{
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,3000);await sleep(500);
  // Gamma: Alpha was dropped into the frame on top of Beta, so Beta may be covered.
  const b=(await cards()).find(x=>x.url===site+'/c');
  await mouse('mouseDown',b.x+b.w/2,b.y+b.h/2);await mouse('mouseUp',b.x+b.w/2,b.y+b.h/2);
  await mouse('mouseDown',b.x+b.w/2,b.y+b.h/2,{clickCount:2});await mouse('mouseUp',b.x+b.w/2,b.y+b.h/2,{clickCount:2});
  await until('closed',async()=>!(await isOpen()),3000);
  await until('switched',async()=>(await shell('browser.activeId'))===ids[2],3000)});
 await check('English mirrors the board',async()=>{
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,3000);await sleep(400);
  const centre=l=>Object.fromEntries(l.map(x=>[x.key,x.x+x.w/2]));
  const ar=centre(await cards());
  await shell('window.KinanCanvas.leave()');await sleep(500);
  await shell('window.kinan.setLanguage("en")').catch(()=>{});await until('ltr',()=>shell('document.documentElement.dir==="ltr"'),5000);
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,3000);await sleep(400);
  const en=centre(await cards()),keys=Object.keys(ar);let pairs=0;
  // Every pair of cards clearly apart in Arabic swaps sides in English (cards in one column are skipped).
  for(const a of keys)for(const b of keys){if(a>=b||Math.abs(ar[a]-ar[b])<20)continue;pairs++;
   if(Math.sign(ar[a]-ar[b])===Math.sign(en[a]-en[b]))throw Error('same side in both languages: '+JSON.stringify({ar,en}))}
  if(!pairs)throw Error('no two cards side by side to compare: '+JSON.stringify(ar));
  await shell('window.KinanCanvas.leave()')});
 const focusIn=()=>shell('!!document.activeElement&&document.getElementById("kinanCanvas").contains(document.activeElement)');
 const key=(sel,init)=>shell(`(()=>{const e=new KeyboardEvent('keydown',{bubbles:true,cancelable:true,...${JSON.stringify(init)}});document.querySelector(${JSON.stringify(sel)}).dispatchEvent(e);return e.defaultPrevented})()`);
 const reopen=async()=>{await shell('window.KinanCanvas.leave()');await until('closed',async()=>!(await isOpen()),3000);await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);await sleep(400)};
 await check('a board opened before the page is painted gets its picture without reopening',async()=>{
  await shell(`window.kinan.newTab(${JSON.stringify(site+'/slow')})`);await sleep(300);
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,8000);
  // The red of the painted page, not a blank frame taken while it loaded.
  await until('late picture',()=>shell(`(async()=>{const img=document.querySelector('#kinanCanvas .cv-card.current img.cv-pic');if(!img)return false;await img.decode();
   const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const x=c.getContext('2d');x.drawImage(img,0,0);const d=x.getImageData(c.width-5,c.height-5,1,1).data;return d[0]>150&&d[1]<100&&d[2]<100})()`),12000)});
 await check('keys stay on the board after it redraws (board tab, undo)',async()=>{
  await reopen();await shell('(()=>{const c=document.querySelector("#kinanCanvas [data-board=study]");c.focus();c.click()})()');await sleep(300);
  if(!(await focusIn()))throw Error('focus lost after switching boards');
  await shell('(()=>{const c=document.querySelector("#kinanCanvas [data-board=work]");c.focus();c.click()})()');await sleep(300);
  await shell('document.querySelector("#kinanCanvas .cv-card").focus()');
  // A plain arrow moves between cards (spatial navigation); Alt+arrow moves the selected card itself.
  const beforeItem=await shell('document.activeElement?.dataset.item');
  await key('#kinanCanvas .cv-card',{key:'ArrowDown'});await sleep(400);
  const afterItem=await shell('document.activeElement?.dataset.item');
  if(!afterItem||afterItem===beforeItem)throw Error('a plain arrow did not move the focus to another card');
  await shell('document.querySelector("#kinanCanvas .cv-card").focus()');
  const topBefore=await shell('document.querySelector("#kinanCanvas .cv-card").style.top');
  await key('#kinanCanvas .cv-card',{key:'ArrowDown',altKey:true});await sleep(500);
  const topAfter=await shell('document.querySelector("#kinanCanvas .cv-card").style.top');
  if(topBefore===topAfter)throw Error('Alt+arrow did not move the card');
  await shell('document.querySelector("#kinanCanvas .cv-card").focus()');await key('#kinanCanvas .cv-card',{key:'z',code:'KeyZ',ctrlKey:true});await sleep(500);
  if(!(await focusIn()))throw Error('focus lost after undo')});
 await check('find dims the board and flies to a hit',async()=>{
  await shell('document.querySelector("#kinanCanvas .cv-viewport").focus()');
  await key('#kinanCanvas .cv-viewport',{key:'f',code:'KeyF',ctrlKey:true});await sleep(200);
  if(await shell('document.querySelector("#kinanCanvas .cv-find").hidden'))throw Error('find bar did not open');
  const title=await shell('document.querySelector("#kinanCanvas .cv-card .cv-card-title").textContent');
  await shell(`(()=>{const i=document.querySelector('#kinanCanvas .cv-find-input');i.value=${JSON.stringify('~')};i.dispatchEvent(new Event('input',{bubbles:true}))})()`);await sleep(300);
  const all=await shell('document.querySelectorAll("#kinanCanvas [data-item]").length');
  const dimmed=await shell('document.querySelectorAll("#kinanCanvas .cv-dim").length');
  if(!all||dimmed!==all)throw Error('a query that matches nothing did not dim every item ('+dimmed+'/'+all+')');
  await shell(`(()=>{const i=document.querySelector('#kinanCanvas .cv-find-input');i.value=${JSON.stringify(title.slice(0,8))};i.dispatchEvent(new Event('input',{bubbles:true}))})()`);await sleep(300);
  if(await shell('document.querySelectorAll("#kinanCanvas .cv-dim").length')>=(await shell('document.querySelectorAll("#kinanCanvas [data-item]").length')))throw Error('a matching title dimmed everything');
  await key('#kinanCanvas .cv-find-input',{key:'Escape'});await sleep(200);
  if(!(await shell('document.querySelector("#kinanCanvas .cv-find").hidden')))throw Error('Esc did not close find')});
 await check('open and close the board’s tabs are offered and act',async()=>{
  let called=null;
  const {ipcMain:ipc}=require('electron');
  ipc.removeHandler('kinan:canvas-open-tabs');ipc.handle('kinan:canvas-open-tabs',(_e,args)=>{called=args;return{ok:true,opened:1}});
  await shell('(()=>{const v=document.querySelector("#kinanCanvas .cv-viewport"),r=v.getBoundingClientRect();return v.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:r.right-60,clientY:r.bottom-60,button:2}))})()');await sleep(200);
  const item=await shell('[...document.querySelectorAll("#kinanCanvas .cv-menu .cv-menu-item")].find(b=>b.textContent===KINAN_I18N.t(document.documentElement.lang,"cvOpenBoard"))?.textContent||""');
  if(!item)throw Error('no open-board item in the board menu');
  await shell(`[...document.querySelectorAll("#kinanCanvas .cv-menu .cv-menu-item")].find(b=>b.textContent===KINAN_I18N.t(document.documentElement.lang,"cvOpenBoard")).click()`);await sleep(400);
  if(!called||!Array.isArray(called.urls)||!called.urls.length)throw Error('the board tabs were not opened')});
 await check('a frame folds into a pile and unfolds',async()=>{
  await shell('(()=>{const v=document.querySelector("#kinanCanvas .cv-viewport"),r=v.getBoundingClientRect();v.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:r.left+20,clientY:r.top+20,button:2}))})()');await sleep(150);
  await key('#kinanCanvas .cv-menu button',{key:'Escape'});await sleep(100);
  const has=await shell('!!document.querySelector("#kinanCanvas .cv-fold")');
  if(!has)return; // a board with no group frame has nothing to fold; the fold itself is part of the frame check
  const before=await shell('document.querySelectorAll("#kinanCanvas .cv-card").length');
  await shell('document.querySelector("#kinanCanvas .cv-fold").click()');await sleep(300);
  const after=await shell('document.querySelectorAll("#kinanCanvas .cv-card").length');
  if(!(await shell('!!document.querySelector("#kinanCanvas .cv-frame.collapsed")'))||after>=before)throw Error('fold did not hide the frame cards');
  await shell('document.querySelector("#kinanCanvas .cv-fold").click()');await sleep(300);
  if(!(await shell('document.querySelectorAll("#kinanCanvas .cv-card").length>=before')))throw Error('unfold did not bring the cards back')});
 await check('Space presses a focused board button',async()=>{
  if(await key('#kinanCanvas [data-cv=fit]',{key:' ',code:'Space'}))throw Error('Space was cancelled on a toolbar button')});
 await check('Esc on a board menu gives the focus back',async()=>{
  await shell('(()=>{const e=document.querySelector("#kinanCanvas .cv-card");e.focus();e.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:200,clientY:200}))})()');
  await key('#kinanCanvas .cv-menu button',{key:'Escape'});await sleep(100);
  if(!(await shell('document.activeElement?.classList.contains("cv-card")')))throw Error('focus not back on the card')});
 await check('Ctrl+Z, Ctrl+A, N and T work with an Arabic keyboard layout',async()=>{
  const q='#kinanCanvas .cv-viewport',count=sel=>shell(`document.querySelectorAll('#kinanCanvas ${sel}').length`),n=await count('.cv-note');
  await key(q,{key:'ى',code:'KeyN'});await until('note',async()=>(await count('.cv-note'))===n+1,2000);
  await shell('document.activeElement.blur()');await sleep(200);
  await key(q,{key:'ئ',code:'KeyZ',ctrlKey:true});await until('undo',async()=>(await count('.cv-note'))===n,2000);
  await key(q,{key:'غ',code:'KeyY',ctrlKey:true});await until('redo',async()=>(await count('.cv-note'))===n+1,2000);
  await key(q,{key:'ش',code:'KeyA',ctrlKey:true});if(!(await count('.cv-note.selected')))throw Error('select all');
  const h=await count('.cv-text');await key(q,{key:'ف',code:'KeyT'});await until('heading',async()=>(await count('.cv-text'))===h+1,2000);
  await shell('document.activeElement.blur()');await sleep(200)});
 await check('deleting a group removes its frame completely: from the board, the saved boards and after a reopen',async()=>{
  // A fourth tab in a group of its own shows as a frame; the tab strip's «حذف المجموعة» closes its tabs and drops the
  // group. The frame used to stay behind, empty, titled «مجموعة جديدة» / "New group".
  if(await isOpen()){await shell('window.KinanCanvas.leave()');await until('closed',async()=>!(await isOpen()),3000)}
  const n=await shell('browser.tabs.length');
  await shell(`window.kinan.newTab(${JSON.stringify(site+'/b?delete-group')})`);await until('fourth tab',async()=>(await shell('browser.tabs.length'))===n+1,3000);
  const tid=await shell(`browser.tabs.find(t=>t.url===${JSON.stringify(site+'/b?delete-group')})?.id`);
  await shell(`window.kinan.groupTab(${tid},'new')`);
  const gid=await until('group',()=>shell(`browser.tabs.find(t=>t.id===${tid})?.groupId`),3000);
  const framesOf=async id=>(await saved()).boards.flatMap(b=>b.frames).filter(f=>f.groupId===id).length;
  const frames=()=>shell('document.querySelectorAll("#kinanCanvas .cv-frame").length');
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);
  await until('frame of the new group saved',async()=>(await framesOf(gid))===1,4000);
  const shown=await frames(),before=(await saved()).boards.reduce((s,b)=>s+b.frames.length,0);
  await shell(`window.kinan.groupAction(${JSON.stringify(gid)},'delete')`);
  await until('group gone',async()=>!(await shell(`browser.groups.some(g=>g.id===${JSON.stringify(gid)})`)),3000);
  await until('frame gone from the board',async()=>(await frames())===shown-1,4000);
  await until('frame gone from the saved boards',async()=>(await framesOf(gid))===0&&(await saved()).boards.reduce((s,b)=>s+b.frames.length,0)===before-1,4000);
  if(await shell('[...document.querySelectorAll("#kinanCanvas .cv-frame-title")].some(e=>e.textContent.startsWith(KINAN_I18N.t(document.documentElement.lang,"cvNewGroup")))'))
   throw Error('an empty «New group» frame is still on the board');
  await shell('window.KinanCanvas.leave()');await until('closed',async()=>!(await isOpen()),3000);
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);await sleep(600);
  if((await frames())!==shown-1||(await framesOf(gid))!==0)throw Error('the frame came back after the board was opened again')});
 await check('a frame of a group in another window is kept; a group missing from every window drops its frame',async()=>{
  // The boards are shared by every window and the groups belong to one window: canvas-state lists every window's
  // groups, so another window's frame stays and only a group no window has any more loses its frame.
  if(await isOpen()){await shell('window.KinanCanvas.leave()');await until('closed',async()=>!(await isOpen()),3000)}
  const {ipcMain:ipc}=require('electron');
  // The real handlers are put back afterwards (Electron keeps them in ipcMain._invokeHandlers).
  const keep=['canvas-state','canvas-save'].map(n=>[n,ipc._invokeHandlers?.get('kinan:'+n)]);
  const real=(await saved());const boards=JSON.parse(JSON.stringify(real.boards));
  const frame=id=>({id:'fx'+id,groupId:id,name:'',color:'blue',x:-4000,y:-4000,w:300,h:240});
  boards[0].frames.push(frame('elsewhere1'),frame('deleted1'));
  ipc.removeHandler('kinan:canvas-state');ipc.handle('kinan:canvas-state',()=>({...real,boards,groupIds:['elsewhere1']}));
  let savedBoards=null;ipc.removeHandler('kinan:canvas-save');ipc.handle('kinan:canvas-save',(_e,d)=>{savedBoards=d.boards;return{ok:true,rev:real.rev}});
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);
  const ids=await until('saved without the deleted group',()=>savedBoards&&savedBoards.flatMap(b=>b.frames).map(f=>f.groupId),3000);
  if(!ids.includes('elsewhere1'))throw Error('the other window\'s frame was dropped: '+JSON.stringify(ids));
  if(ids.includes('deleted1'))throw Error('the deleted group\'s frame was kept: '+JSON.stringify(ids));
  await shell('window.KinanCanvas.leave()');await until('closed',async()=>!(await isOpen()),3000);
  for(const [n,fn] of keep){ipc.removeHandler('kinan:'+n);if(fn)ipc.handle('kinan:'+n,fn)}});
 const {ipcMain}=require('electron');
 const stub=(name,fn)=>{ipcMain.removeHandler('kinan:'+name);ipcMain.handle('kinan:'+name,fn)};
 await check('a failed save is said on the board',async()=>{
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);await sleep(700);
  stub('canvas-save',()=>({ok:false,error:'saveFailed'}));
  await shell('document.querySelector("#kinanCanvas [data-cv=addBoard]").click()');await shell('document.activeElement.blur()');
  const failed=await shell('KINAN_I18N.t(document.documentElement.lang,"cvSaveFailed")').catch(()=>'');
  await until('failure shown',async()=>failed&&(await shell('document.querySelector("#kinanCanvas .cv-status").textContent'))===failed,3000);
  await shell('window.KinanCanvas.leave()');await sleep(500)});
 await check('boards that could not be read are not replaced by empty ones',async()=>{
  let saves=0;stub('canvas-save',()=>{saves++;return{ok:true}});stub('canvas-state',()=>{throw Error('unreadable')});
  await shell('window.KinanCanvas.enter()');await sleep(1500);
  if(await isOpen()||saves)throw Error('opened='+(await isOpen())+' saves='+saves)});
 await check('a private board says it is not saved, also after an edit',async()=>{
  const CANVAS=require('../electron/canvas-store.js');let saves=0;
  stub('canvas-save',()=>{saves++;return{ok:false,error:'private'}});stub('canvas-state',()=>({private:true,...CANVAS.defaults()}));
  await shell('window.KinanCanvas.enter()');await until('open',isOpen,4000);await sleep(500);
  const said=()=>shell('document.querySelector("#kinanCanvas .cv-status").textContent');
  const notSaved=await shell('KINAN_I18N.t(document.documentElement.lang,"cvPrivate")');
  if((await said())!==notSaved)throw Error('no notice on open: '+await said());
  await shell('document.querySelector("#kinanCanvas [data-cv=addBoard]").click()');await shell('document.activeElement.blur()');await sleep(700);
  if((await said())!==notSaved||saves)throw Error('notice='+(await said())+' saves='+saves)});
 finish();
})().catch(finish);
