'use strict';
// Local-only Electron fixture. No real credentials or external sites.
// Run: electron scripts/page-windows-runtime.js
// Add --interactive-print on Windows to exercise the site's native print dialog.
const {app,BrowserWindow,webContents}=require('electron');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-windows-'));
const downloads=path.join(directory,'downloads');fs.mkdirSync(downloads);
app.setPath('userData',directory);app.setPath('downloads',downloads);
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(test,label,timeout=10000){
 const deadline=Date.now()+timeout;
 while(Date.now()<deadline){const value=await test();if(value)return value;await wait(50)}
 throw Error('Timed out: '+label);
}
let server;
(async()=>{try{
 await app.whenReady();
 const win=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')),'shell');
 const js=code=>win.webContents.executeJavaScript(code,true),state=()=>js('kinan.state()');
 await until(()=>js('typeof kinan!=="undefined"'),'bridge');
 let requests=[];
 const page=`<!doctype html><meta charset=utf-8><style>button,a{display:block;padding:8px;margin:5px}</style>
 <button id=blank onclick="lastHandle=window.open('','report');if(lastHandle){lastHandle.document.write('<title>Generated invoice</title><h1 id=invoice>KINAN invoice 42</h1>');lastHandle.document.close();lastHandle.invoice=42}">Generated report</button>
 <button id=regular onclick="lastHandle=window.open('/report','regular')">Normal report</button>
 <button id=again onclick="lastHandle=window.open('/report?second=1','regular')">Reuse named report</button>
 <form method=post action=/post target=_blank><input type=hidden name=invoice value="42 & Arabic عربي"><button id=post>POST report</button></form>
 <form method=post enctype=multipart/form-data action=/multipart target=_blank><input type=hidden name=invoice value="multipart-42"><button id=multipart>Multipart report</button></form>
 <form method=post action=/keyboard target=_blank><input id=keyboard name=invoice value="keyboard-42"><button>Enter report</button></form>
 <button id=late onclick="setTimeout(()=>window.open('/slow','_blank'),4000)">Slow report</button><button id=tooLate onclick="setTimeout(()=>window.open('/too-late','_blank'),6500)">Report after the click's permission ended</button>
 <a id=blob target=_blank>Blob report</a><a id=download download=invoice.txt>Blob download</a>
 <button id=same onclick="location.href=document.getElementById('blob').href">Blob in same tab</button>
 <div id=shadow></div><button id=pointer>Open at pointerdown</button>
 <button id=bad onclick="window.open('file:///etc/passwd','_blank')">Unsafe URL</button>
 <script>var lastHandle;document.cookie='fixture=kinan42;SameSite=Lax';
 document.getElementById('blob').href=URL.createObjectURL(new Blob(['<title>Blob invoice</title><h1>KINAN blob report</h1>'],{type:'text/html'}));
 document.getElementById('download').href=URL.createObjectURL(new Blob(['KINAN-BLOB-DOWNLOAD-42'],{type:'text/plain'}));
 const root=document.getElementById('shadow').attachShadow({mode:'open'});root.innerHTML='<button id=inside>Shadow report</button>';root.getElementById('inside').onclick=()=>window.open('/shadow-report','_blank');
 document.getElementById('pointer').addEventListener('pointerdown',()=>window.open('/pointer-report','_blank'));
 setTimeout(()=>window.open('/unrequested','_blank'),400);</script>`;
 server=http.createServer((req,res)=>{
  let body=[];req.on('data',data=>body.push(data));req.on('end',()=>{
   if(req.url==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(page);return}
   requests.push({url:req.url,method:req.method,headers:req.headers,body:Buffer.concat(body).toString()});
   res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end('<title>Server report</title><h1>report</h1>');
  });
 }).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const id=await js('kinan.newTab('+JSON.stringify(base+'/')+')');
 const opener=await until(()=>webContents.getAllWebContents().find(w=>w.getURL()===base+'/'),'fixture');
 await until(()=>opener.executeJavaScript('!!document.getElementById("pointer")'),'fixture ready');await wait(700);
 assert(!requests.some(r=>r.url==='/unrequested'),'unrequested windows stay blocked');
 async function press(wc,expression){
  const point=await wc.executeJavaScript(`(()=>{const el=${expression};el.scrollIntoView();const r=el.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  wc.sendInputEvent({type:'mouseMove',...point});
  wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});
  wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
 }
 async function click(key,shadow=false){
  win.focus();await js('kinan.activate('+id+')');await wait(100);
  await press(opener,shadow?'document.getElementById("shadow").shadowRoot.getElementById("inside")':'document.getElementById('+JSON.stringify(key)+')');
 }
 async function childAfter(key,shadow=false){
  const before=new Set((await state()).tabs.map(t=>t.id));await click(key,shadow);
  const tab=await until(async()=>(await state()).tabs.find(t=>!before.has(t.id)),key+' creates tab');
  const wc=await until(()=>webContents.getAllWebContents().find(w=>w.id!==opener.id&&
   (w.getURL()===tab.url||tab.url==='about:blank'&&w.getURL()==='about:blank')),key+' native contents');
  return {tab,wc};
 }
 const blank=await childAfter('blank');
 await until(()=>blank.wc.executeJavaScript('document.getElementById("invoice")?.textContent'),'written report');
 assert.equal(await opener.executeJavaScript('!!lastHandle && !lastHandle.closed && lastHandle.invoice===42'),true,'window.open returns a live child reference');
 assert.equal(await blank.wc.executeJavaScript('!!window.opener'),true,'child retains opener');
 const pdf=await blank.wc.printToPDF({printBackground:true});assert.equal(pdf.subarray(0,4).toString(),'%PDF','generated report prints to PDF');
 await blank.wc.savePage(path.join(directory,'generated-invoice.html'),'HTMLComplete');
 assert(fs.readFileSync(path.join(directory,'generated-invoice.html'),'utf8').includes('KINAN invoice 42'),'generated report can be saved');
 if(process.argv.includes('--interactive-print')){
  await blank.wc.executeJavaScript('window.print()');console.log('Manual check: confirm/cancel the Windows print dialog for the generated invoice.');
 }
 await blank.wc.executeJavaScript('window.close()').catch(()=>{});
 await until(async()=>!(await state()).tabs.some(t=>t.id===blank.tab.id),'script close removes tab');
 const regular=await childAfter('regular');
 await until(()=>requests.find(r=>r.url==='/report'),'regular request');
 const request=requests.find(r=>r.url==='/report');assert.equal(request.headers.referer,base+'/');assert(request.headers.cookie.includes('fixture=kinan42'));
 const before=(await state()).tabs.length;await click('again');await until(()=>requests.find(r=>r.url==='/report?second=1'),'named reuse');
 assert.equal((await state()).tabs.length,before,'named targets reuse the same child');
 await js('kinan.closeTab('+regular.tab.id+')');
 for(const [key,url] of [['post','/post'],['multipart','/multipart']]){
  const child=await childAfter(key);const req=await until(()=>requests.find(r=>r.url===url),url+' request');
  assert.equal(req.method,'POST');assert(req.headers.cookie.includes('fixture=kinan42'));assert.equal(req.headers.referer,base+'/');
  if(key==='post')assert.equal(new URLSearchParams(req.body).get('invoice'),'42 & Arabic عربي');
  else{assert(req.headers['content-type'].includes('multipart/form-data; boundary='));assert(req.body.includes('multipart-42'))}
  assert.equal(child.wc.session,opener.session,'native guest shares account session');await js('kinan.closeTab('+child.tab.id+')');
 }
 const keyboardBefore=new Set((await state()).tabs.map(t=>t.id));await click('keyboard');
 opener.sendInputEvent({type:'keyDown',keyCode:'Enter'});opener.sendInputEvent({type:'char',keyCode:'Enter'});opener.sendInputEvent({type:'keyUp',keyCode:'Enter'});
 const keyboardTab=await until(async()=>(await state()).tabs.find(t=>!keyboardBefore.has(t.id)),'keyboard form');
 const keyboardRequest=await until(()=>requests.find(r=>r.url==='/keyboard'),'keyboard POST');
 assert.equal(keyboardRequest.method,'POST');assert.equal(new URLSearchParams(keyboardRequest.body).get('invoice'),'keyboard-42');
 await js('kinan.closeTab('+keyboardTab.id+')');
 for(const [key,url,shadow] of [['pointer','/pointer-report',false],['shadow','/shadow-report',true],['late','/slow',false]]){
  const child=await childAfter(key,shadow);await until(()=>requests.find(r=>r.url===url),url);await js('kinan.closeTab('+child.tab.id+')');
 }
 // Chrome keeps a click's permission for 5 seconds: a real address opened 6.5 s later is blocked (this used to be 6 s and
 // expected a tab, which was stale since popup-policy.js limits real addresses to CONTROL_WINDOW; about:blank/blob get 10 s).
 {const count0=(await state()).tabs.length;await click('tooLate');await wait(7500);
  assert.equal((await state()).tabs.length,count0,'a window opened after the click permission ended is blocked');assert(!requests.some(r=>r.url==='/too-late'));}
 const blob=await childAfter('blob');await until(()=>blob.wc.executeJavaScript('document.body.textContent.includes("KINAN blob report")'),'blob render');await js('kinan.closeTab('+blob.tab.id+')');
 await click('download');await until(()=>fs.readdirSync(downloads).some(name=>name.endsWith('.txt')&&
  fs.readFileSync(path.join(downloads,name),'utf8')==='KINAN-BLOB-DOWNLOAD-42'),'complete blob download');
 const count=(await state()).tabs.length;await click('bad');await wait(200);assert.equal((await state()).tabs.length,count,'unsafe schemes blocked');
 await click('same');await until(()=>opener.getURL().startsWith('blob:'),'same-tab blob navigation');
 await until(async()=>(await state()).tabs.find(t=>t.id===id)?.url.startsWith('blob:'),'blob URL reflected in shell');
 // Real account and private partitions: the report stays with its opener and
 // cannot pick up a cookie from the normal browser or another account.
 await opener.session.cookies.set({url:base,name:'context',value:'normal'});
 const created=await js('kinan.accountCreate("Report test","teal")');assert(created.ok);
 async function verifyPartition(owner,accountId,label){
  owner.focus();const run=code=>owner.webContents.executeJavaScript(code,true);
  const before=new Set(webContents.getAllWebContents().map(w=>w.id));
  const tabId=await run('kinan.newTab('+JSON.stringify(base+'/')+','+JSON.stringify(accountId)+')');
  const page=await until(()=>webContents.getAllWebContents().find(w=>!before.has(w.id)&&w.getURL()===base+'/'),label+' page');
  await until(()=>page.executeJavaScript('!!document.getElementById("regular")'),'partition fixture');
  assert(!(await page.session.cookies.get({url:base,name:'context'})).length,label+' does not inherit normal cookies');
  await page.session.cookies.set({url:base,name:'context',value:label});await wait(100);
  const beforeReports=requests.filter(r=>r.url==='/report').length;
  const beforeChild=new Set(webContents.getAllWebContents().map(w=>w.id));await press(page,'document.getElementById("regular")');
  const child=await until(()=>webContents.getAllWebContents().find(w=>!beforeChild.has(w.id)&&w.getURL()===base+'/report'),label+' report');
  assert.equal(child.session,page.session,label+' guest retains session');
  await until(()=>requests.filter(r=>r.url==='/report').length>beforeReports,label+' request');
  assert(requests.filter(r=>r.url==='/report').at(-1).headers.cookie.includes('context='+label));
  const prefs=child.getLastWebPreferences();assert(prefs.sandbox&&prefs.contextIsolation&&!prefs.nodeIntegration&&prefs.nodeIntegrationInSubFrames===true);
  const tabs=(await run('kinan.state()')).tabs;
  assert.equal(tabs.find(t=>t.url===base+'/report').accountId,accountId||null);
  for(const tab of tabs.filter(t=>t.id===tabId||t.url===base+'/report'))await run('kinan.closeTab('+tab.id+')');
 }
 await verifyPartition(win,created.accounts[0].id,'account');
 await js('kinan.private()');
 const privateWindow=await until(()=>BrowserWindow.getAllWindows().find(w=>w!==win&&w.webContents.getURL().endsWith('/ui/index.html')),'private shell');
 await until(()=>privateWindow.webContents.executeJavaScript('typeof kinan!=="undefined"'),'private bridge');
 await verifyPartition(privateWindow,null,'private');
 assert.equal((await opener.session.cookies.get({url:base,name:'context'}))[0].value,'normal');
 console.log('PASS native page windows runtime: WindowProxy/opener, document.write, PDF/HTML save, window.close, named reuse, POST/multipart/keyboard/referrer/cookies, pointer/shadow/slow controls, blob render/download/navigation, normal/account/private isolation, unsafe and unsolicited windows.');
 server.close();app.exit(0);
}catch(error){console.error(error);server?.close();app.exit(1)}})();
