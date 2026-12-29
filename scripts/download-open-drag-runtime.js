'use strict';
// Real Electron: the downloads lists stay still while downloads run, and say so when a file cannot be opened.
//  A. Floating downloads window (electron/floating/floating-downloads.*): progress ticks do not move a row's parts around (the
//     row is not re-ordered or re-inserted every second); the parts keep their order name, text, progress, buttons;
//     the size text uses even-width digits (no width jitter); a file that cannot be opened (moved or deleted) says so
//     with downloadOpenFailed, not the generic error.
//  B. Toolbar recent downloads (ui/app-managers.js, the real code in a bare page): a redraw after a status change keeps
//     the list's scroll position; the detail text uses even-width digits; opening a file or its folder that fails
//     (moved or deleted) shows the downloadOpenFailed notice.
//  C. Drag-out: the floating window's finished, unflagged file name is draggable (buttons, rows in progress and
//     flagged files are not), a drag asks main (download-drag) and a refused drag (file moved or deleted) shows
//     downloadDragFailed; a click right after a drag does not open the file. The popover says a refused drag too.
//     npm run check:download-open-drag
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-opendrag-'));app.setPath('userData',path.join(root,'profile'));app.disableHardwareAcceleration();
const delay=ms=>new Promise(r=>setTimeout(r,ms)),repo=path.join(__dirname,'..');
const failures=[],check=async(label,fn)=>{try{await fn();console.log('PASS '+label)}catch(e){failures.push(label);console.log('FAIL '+label+': '+e.message)}};
app.whenReady().then(async()=>{const wins=[];try{
 // A. Floating downloads window with a stand-in for its preload (window.floating.action).
 const preload=path.join(root,'floating-preload.js');
 fs.writeFileSync(preload,`window.__acts=[];window.__open=false;window.__state={language:'en',items:[
  {id:'p1',filename:'big file.bin',status:'progressing',received:1048576,total:10485760,canResume:true},
  {id:'c1',filename:'تقرير مالي 2026.pdf',status:'completed',received:2048,total:2048},
  {id:'t1',filename:'bad tool.exe',status:'completed',received:2048,total:2048,scan:'threat'}]};window.__drag=false;window.__dragIds=[];
 window.floating={action:async(name,data)=>{window.__acts.push(name);if(name==='downloads-state')return JSON.parse(JSON.stringify(window.__state));if(name==='download-open-file')return window.__open;if(name==='download-drag'){window.__dragIds.push(data&&data.id);return window.__drag}return true}};`);
 const fw=new BrowserWindow({show:false,width:420,height:500,webPreferences:{preload,contextIsolation:false,sandbox:false}});wins.push(fw);
 await fw.loadFile(path.join(repo,'electron/floating/floating-downloads.html'));await delay(600);
 const run=js=>fw.webContents.executeJavaScript(js);
 await check('A floating window: progress ticks leave the rows still, parts in order, even-width digits',async()=>{
  await run(`window.__moves=0;new MutationObserver(list=>{for(const m of list)if(m.type==='childList'&&(m.target.classList?.contains('item')||m.target.id==='list'))window.__moves+=m.addedNodes.length+m.removedNodes.length}).observe(document.getElementById('list'),{childList:true,subtree:true});
   window.__tick=setInterval(()=>{window.__state.items[0].received+=262144},300);true`);
  await delay(2600);const r=await run(`clearInterval(window.__tick);({moves:window.__moves,order:[...document.querySelectorAll('#list .item')].map(row=>[...row.children].map(c=>c.tagName.toLowerCase()+(c.className?'.'+c.className.split(' ')[0]:'')).join(' ')),
   digits:getComputedStyle(document.querySelector('#list .item small')).fontVariantNumeric,value:Number(document.querySelector('#list .km-progress')?.getAttribute('aria-valuenow'))})`);
  assert.ok(r.value>10,'progress moved ('+r.value+'%)');
  assert.equal(r.moves,0,'row parts re-inserted on progress ticks: '+r.moves+' node moves');
  assert.equal(r.order[0],'strong.name small span.km-progress div.actions','progressing row order: '+r.order[0]);
  assert.equal(r.order[1],'strong.name small div.actions','finished row order: '+r.order[1]);
  assert.match(r.digits,/tabular-nums/,'size text digits: '+r.digits);
 });
 await check('A floating window: a file that cannot be opened says so (downloadOpenFailed)',async()=>{
  const text=await run(`KINAN_I18N.t('en','downloadOpenFailed')`);assert.ok(text&&text!=='downloadOpenFailed','key exists: '+text);
  await run(`window.__acts=[];const n=[...document.querySelectorAll('#list .item')].find(r=>r.dataset.id==='c1').querySelector('.name');n.click();n.click();true`);await delay(300);
  const r=await run(`({message:document.getElementById('message').textContent,opens:window.__acts.filter(a=>a==='download-open-file').length})`);
  assert.equal(r.message,text,'message: '+r.message);
  await run(`window.__acts=[];document.querySelector('#list .item[data-id="c1"] .actions button:last-child').click();true`);await delay(300);
  assert.ok((await run(`window.__acts.includes('download-open')`)),'folder button asks main');
 });
 await check('C floating window: drag-out of a finished file; refused drag says downloadDragFailed; click after a drag ignored',async()=>{
  const text=await run(`KINAN_I18N.t('en','downloadDragFailed')`);assert.ok(text&&text!=='downloadDragFailed','key exists: '+text);
  const r=await run(`(()=>{const rows=Object.fromEntries([...document.querySelectorAll('#list .item')].map(r=>[r.dataset.id,r]));
   return({done:rows.c1.querySelector('.name').draggable,running:rows.p1.querySelector('.name').draggable,flagged:rows.t1.querySelector('.name').draggable,buttons:[...document.querySelectorAll('#list .actions button')].some(b=>b.draggable)})})()`);
  assert.deepEqual(r,{done:true,running:false,flagged:false,buttons:false},'draggable parts: '+JSON.stringify(r));
  await run(`(()=>{window.__acts=[];document.getElementById('message').textContent='';const n=document.querySelector('#list .item[data-id="c1"] .name');const e=new DragEvent('dragstart',{bubbles:true,cancelable:true});n.dispatchEvent(e);window.__prevented=e.defaultPrevented;n.click();return true})()`);await delay(300);
  const s=await run(`({ids:window.__dragIds,prevented:window.__prevented,message:document.getElementById('message').textContent,opens:window.__acts.filter(a=>a==='download-open-file').length})`);
  assert.deepEqual(s.ids,['c1'],'drag asks main for that row');assert.equal(s.prevented,true,'the page drag is replaced by the file drag');
  assert.equal(s.message,text,'refused drag message: '+s.message);assert.equal(s.opens,0,'a click right after a drag does not open the file');
  await delay(500);await run(`document.querySelector('#list .item[data-id="c1"] .name').click();true`);await delay(200);assert.equal(await run(`window.__acts.filter(a=>a==='download-open-file').length`),1,'a later click opens');
  await run(`window.__drag=true;document.getElementById('message').textContent='';document.querySelector('#list .item[data-id="t1"] .name').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true}));document.querySelector('#list .item[data-id="c1"] .name').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true}));true`);await delay(200);
  const u=await run(`({ids:window.__dragIds,message:document.getElementById('message').textContent})`);assert.deepEqual(u.ids,['c1','c1'],'a flagged row never asks');assert.equal(u.message,'','a drag that started says nothing');
 });
 await check('A floating window: pending, unverified and threat verdicts never offer file actions',async()=>{
  const inspect=()=>run(`(()=>{const r=document.querySelector('#list .item[data-id="s1"]');return {drag:r.querySelector('.name').draggable,open:r.querySelector('.name').classList.contains('openable'),text:r.querySelector('small').textContent,actions:r.querySelectorAll('.actions button').length}})()`);
  await run(`window.__state.items.push({id:'s1',filename:'inert.exe',status:'completed',scan:'scanning',scanRequired:true,received:100,total:100});true`);
  for(const [state,key] of [['scanning','downloadScanBusy'],['unavailable','downloadScanNone'],['missing','downloadScanMissing'],['threat','downloadScanThreatKept']]){
   await run(`window.__state.items[3].scan='${state}';true`);await delay(1100);
   const r=await inspect();assert.deepEqual(r,{drag:false,open:false,text:await run(`KINAN_I18N.t('en','${key}')`),actions:0});
  }
  await run(`window.__state.items[3].scan='clean';true`);await delay(1100);
  const clean=await inspect();assert.equal(clean.open,true);assert.equal(clean.drag,true);assert.equal(clean.actions,2);
 });
 // B. Toolbar recent downloads: the real list code from ui/app-managers.js in a bare page with the real stylesheet.
 const ui=require('./ui-source.js').partSource('app-managers.js'),a=ui.indexOf('const DOWNLOAD_STATUS_KEYS='),b=ui.indexOf('// Browsing history:',a);assert(a>=0&&b>a,'download list code');
 const page=path.join(root,'popover.html');
 fs.writeFileSync(page,`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${new URL('file://'+path.join(repo,'ui/design-v2.css')).href}"><link rel="stylesheet" href="${new URL('file://'+path.join(repo,'ui/experience-v2.css')).href}"><style>.recent-download-list{max-height:220px!important;overflow:auto!important}</style></head><body><div id="downloadsPopover" class="chrome-popover"></div></body></html>`);
 const pw=new BrowserWindow({show:false,width:600,height:700,webPreferences:{contextIsolation:false,sandbox:false}});wins.push(pw);await pw.loadFile(page);
 const prun=js=>pw.webContents.executeJavaScript(js);
 const stubs=`var notices=[],openResult=false,dragResult=false;var $=id=>document.getElementById(id),t=k=>k,esc=x=>String(x).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),locale='en',activeModal='',downloadsPopoverOnly='';
  var browser={private:false,downloads:[]},downloadIconCache=new Map(),downloadIconRequested=new Map(),KinanIcons={svg:()=>'<svg></svg>'};
  var api={downloadIcon:async()=>'',downloadOpenFile:async()=>openResult,downloadOpen:async()=>openResult,downloadControl:async()=>true,downloadRemove:async()=>true,downloadRetry:async()=>true,downloadSource:async()=>true,uiOverlay:async()=>true,downloadDragStart:async()=>dragResult};
  var notice=k=>notices.push(k),refresh=()=>{},closeDownloadsPopover=()=>{},closeDialog=()=>{},hasOpenOverlay=()=>false,kex={openSettings(){}},kinanConfirm=async()=>true,overlay=()=>{},markDownloadsSeen=()=>{},showDialog=()=>{},
   fileTypeBadge=n=>'<b>'+esc(String(n).split('.').pop())+'</b>',openDownloadsPopover=()=>{},rowIcon=(attrs,key)=>'<button type="button" '+attrs+' aria-label="'+key+'"></button>',validURL=u=>/^https?:/.test(u||''),downloadBytes=n=>(n/1048576).toFixed(1)+' MB';`;
 const pdfEditable=ui.match(/^function pdfEditable\(d\)\{[^\r\n]*\}/m)?.[0];
 assert(pdfEditable,'the shell PDF action helper is present');
 await prun(fs.readFileSync(path.join(repo,'ui/motion-curve.js'),'utf8')+';true');
 const motionInit=await prun('try{'+fs.readFileSync(path.join(repo,'ui/kinan-motion.js'),'utf8')+';null}catch(e){String(e.stack)}');assert.equal(motionInit,null,'motion fixture initialization');
 const listInit=await prun('try{'+stubs+';var pref={};'+pdfEditable+';'+ui.slice(a,b)+';window.drawRecentDownloads=drawRecentDownloads;null}catch(e){String(e.stack)}');assert.equal(listInit,null,'download fixture initialization');
 await check('B recent downloads: a redraw after a status change keeps the scroll position; even-width digits',async()=>{
  await prun(`browser.downloads=Array.from({length:8},(_,i)=>({id:'d'+i,filename:'file '+i+'.zip',status:i===5?'progressing':'completed',received:i===5?100:2048,total:2048,url:'https://x.example/'+i,path:'/tmp/f'+i,at:Date.now()}));drawRecentDownloads();
   const l=document.querySelector('.recent-download-list');l.scrollTop=120;true`);
  const before=await prun(`document.querySelector('.recent-download-list').scrollTop`);assert.ok(before>=100,'the list scrolls ('+before+')');
  const r=await prun(`browser.downloads[5].received=1500;drawRecentDownloads();const s1=document.querySelector('.recent-download-list').scrollTop;
   browser.downloads[5]={...browser.downloads[5],status:'completed',received:2048};drawRecentDownloads();
   ({patched:s1,rebuilt:document.querySelector('.recent-download-list').scrollTop,digits:getComputedStyle(document.querySelector('.recent-file-info small')).fontVariantNumeric})`);
  assert.equal(r.patched,before,'progress tick keeps the scroll');assert.equal(r.rebuilt,before,'status change redraw keeps the scroll (was '+before+', now '+r.rebuilt+')');
  assert.match(r.digits,/tabular-nums/,'detail digits: '+r.digits);
 });
 await check('B recent downloads: opening a moved or deleted file, or its folder, shows downloadOpenFailed',async()=>{
  await prun(`notices=[];openResult=false;document.querySelector('[data-recent-download="file"][data-id="d0"]').click();true`);await delay(100);
  await prun(`document.querySelector('[data-recent-download="folder"][data-id="d0"]').click();true`);await delay(100);
  assert.deepEqual(await prun('notices'),['downloadOpenFailed','downloadOpenFailed']);
  await prun(`notices=[];openResult=true;document.querySelector('[data-recent-download="file"][data-id="d1"]').click();true`);await delay(100);assert.deepEqual(await prun('notices'),[],'no notice when it opened');
 });
 await check('C recent downloads: a refused drag (file moved or deleted) shows downloadDragFailed',async()=>{
  await prun(`notices=[];dragResult=false;document.querySelector('[data-drag-download="d0"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true}));true`);await delay(150);
  assert.deepEqual(await prun('notices'),['downloadDragFailed']);
  await prun(`notices=[];dragResult=true;document.querySelector('[data-drag-download="d1"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true}));true`);await delay(150);assert.deepEqual(await prun('notices'),[],'no notice when the drag started');
 });
 await check('B recent downloads: scanner result changes the row and enabled actions',async()=>{
  await prun(`browser.downloads=[{id:'safe-test',filename:'inert.exe',status:'completed',scan:'scanning',scanRequired:true,received:100,total:100}];drawRecentDownloads();true`);
  const state=()=>prun(`(()=>{const r=document.querySelector('[data-dl-row="safe-test"]');return {disabled:r.querySelector('.recent-file-name').disabled,details:r.querySelector('[data-dl-detail]').textContent,drag:r.draggable,actions:r.querySelectorAll('.recent-file-actions button').length}})()`);
  assert.deepEqual(await state(),{disabled:true,details:'downloadScanBusy',drag:false,actions:0});
  await prun(`browser.downloads[0].scan='threat';drawRecentDownloads();true`);
  assert.deepEqual(await state(),{disabled:true,details:'downloadScanThreatKept',drag:false,actions:1});
  await prun(`browser.downloads[0].scan='clean';drawRecentDownloads();true`);
  const clean=await state();assert.equal(clean.disabled,false);assert.equal(clean.drag,true);assert.match(clean.details,/downloadScanClean/);
 });
 assert.deepEqual(failures,[],'failed: '+failures.join(', '));
}finally{for(const w of wins)if(!w.isDestroyed())w.destroy();try{fs.rmSync(root,{recursive:true,force:true})}catch{}}
}).then(()=>app.exit(0),e=>{console.error(e.message);app.exit(1)});
