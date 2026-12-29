'use strict';
/* Site JavaScript dialogs (audit B-و5): a local page's alert() and confirm() must return their result to
   the window and tab that asked, including a dismissed confirm and a tab closed while its confirm is
   open. Run with: electron scripts/site-dialogs-runtime.js
   The dialogs are Chromium's own, so the check answers them through the DevTools protocol
   (Page.javascriptDialogOpening / Page.handleJavaScriptDialog) on each tab's own webContents, the way
   a person pressing OK or Cancel would. prompt() is probed and reported only: Electron does not
   provide a prompt dialog for pages, so no alternative interface is added here; the check only proves
   the page is not left hanging and records what prompt() returned. */
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {app,dialog,BrowserWindow}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-site-dialogs-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
let win,done=false;const failures=[],passed=[];
dialog.showErrorBox=(title,content)=>finish(Error(title+': '+content));
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('SITE DIALOGS FAILED:\n- '+failures.join('\n- ')+(passed.length?' (passed: '+passed.join(', ')+')':''));
 else console.log('PASS site dialogs: '+passed.join('; ')+'.');
 site.close();
 if(!failures.length)try{const resolved=fs.realpathSync(profile),base=fs.realpathSync(os.tmpdir());if(path.dirname(resolved).toLowerCase()===base.toLowerCase()&&path.basename(resolved).startsWith('kinan-site-dialogs-'))fs.rmSync(resolved,{recursive:true,force:true})}catch{}
 app.exit(failures.length?1:0);
}
const deadline=setTimeout(()=>finish(Error('site dialogs timed out')),90000);
process.on('uncaughtException',finish);
app.on('browser-window-created',(_e,created)=>{if(!win)win=created});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
const site=http.createServer((req,res)=>{
 const name=String(req.url||'/').replace(/\W/g,'')||'root';
 res.setHeader('content-type','text/html; charset=utf-8');
 res.end('<!doctype html><title>Dialog '+name+'</title><body>'+name+'<script>'+
  'window.__log={};window.__ask=kind=>setTimeout(()=>{try{'+
  'if(kind==="alert"){alert("alert-'+name+'");__log.alert="returned"}'+
  'else if(kind==="confirm"){__log.confirm=confirm("confirm-'+name+'")}'+
  'else{__log.prompt=prompt("prompt-'+name+'","default")}'+
  '}catch(error){__log[kind]="threw:"+error.message}},0);</script>');
}).listen(0,'127.0.0.1');
require('../electron/main.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(80)}}
async function step(label,fn){try{const note=await fn();passed.push(label+(note?' ('+note+')':''))}catch(error){failures.push(label+': '+(error.message||error))}}
const shellJs=code=>win.webContents.executeJavaScript(code,true);
const state=()=>shellJs('kinan.state()');
const pageFor=url=>win.contentView.children.map(v=>v.webContents).find(w=>w&&w!==win.webContents&&w.getURL()===url&&!w.isLoading());
// One DevTools session per tab: dialog openings queue here, answered on that tab only.
function dialogsOf(page){
 const dbg=page.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const queue=[],waiters=[];
 dbg.on('message',(_e,method,params)=>{
  if(method!=='Page.javascriptDialogOpening')return;
  if(waiters.length)waiters.shift()(params);else queue.push(params);
 });
 return{
  enable:()=>dbg.sendCommand('Page.enable'),
  opening:(label,timeout=10000)=>queue.length?Promise.resolve(queue.shift()):
   Promise.race([new Promise(r=>waiters.push(r)),sleep(timeout).then(()=>{throw Error('no dialog opened: '+label)})]),
  answer:accept=>dbg.sendCommand('Page.handleJavaScriptDialog',{accept:!!accept})
 };
}
(async()=>{
 await until('initial UI',async()=>win&&await shellJs('!!window.kinan&&!!browser.activeId'),40000);
 const base='http://127.0.0.1:'+site.address().port;
 const urlA=base+'/a',urlB=base+'/b',urlC=base+'/c';
 await shellJs(`kinan.state().then(s=>kinan.navigate(s.activeId,${JSON.stringify(urlA)}))`);
 const pageA=await until('tab A page',()=>pageFor(urlA));
 const dialogsA=dialogsOf(pageA);await dialogsA.enable();
 await step('alert returns to the tab that asked',async()=>{
  await pageA.executeJavaScript("window.__ask('alert')",true);
  const opening=await dialogsA.opening('alert A');
  if(opening.type!=='alert'||opening.message!=='alert-a')throw Error('opening '+JSON.stringify(opening));
  await dialogsA.answer(true);
  await until('alert returned in A',async()=>await pageA.executeJavaScript('window.__log.alert',true)==='returned');
 });
 await step('a dismissed confirm returns false to its tab',async()=>{
  await pageA.executeJavaScript("window.__ask('confirm')",true);
  const opening=await dialogsA.opening('confirm A');
  if(opening.type!=='confirm'||opening.message!=='confirm-a')throw Error('opening '+JSON.stringify(opening));
  await dialogsA.answer(false);
  await until('confirm false in A',async()=>await pageA.executeJavaScript('window.__log.confirm',true)===false);
 });
 let pageB,dialogsB;
 await step('an accepted confirm in a second tab returns true there and leaves the first tab alone',async()=>{
  await shellJs(`kinan.newTab(${JSON.stringify(urlB)})`);
  pageB=await until('tab B page',()=>pageFor(urlB));
  dialogsB=dialogsOf(pageB);await dialogsB.enable();
  await pageB.executeJavaScript("window.__ask('confirm')",true);
  const opening=await dialogsB.opening('confirm B');
  if(opening.type!=='confirm'||opening.message!=='confirm-b')throw Error('opening '+JSON.stringify(opening));
  await dialogsB.answer(true);
  await until('confirm true in B',async()=>await pageB.executeJavaScript('window.__log.confirm',true)===true);
  const inA=await pageA.executeJavaScript('window.__log.confirm',true);
  if(inA!==false)throw Error('tab A was answered by tab B: '+JSON.stringify(inA));
 });
 await step('prompt is probed and the page is not left hanging',async()=>{
  await pageB.executeJavaScript("window.__ask('prompt')",true);
  const opening=await Promise.race([dialogsB.opening('prompt B',4000).catch(()=>null),sleep(4500).then(()=>null)]);
  if(opening){
   if(opening.type!=='prompt')throw Error('opening '+JSON.stringify(opening));
   await dialogsB.answer(false);
  }
  await until('prompt settled in B',async()=>await pageB.executeJavaScript('"prompt" in window.__log',true));
  const value=await pageB.executeJavaScript('window.__log.prompt',true);
  return 'prompt() returned '+JSON.stringify(value)+(opening?' after a dismissed dialog':' with no dialog opening');
 });
 await step('closing a tab with its confirm open removes that tab and leaves the others working',async()=>{
  await shellJs(`kinan.newTab(${JSON.stringify(urlC)})`);
  const pageC=await until('tab C page',()=>pageFor(urlC));
  const dialogsC=dialogsOf(pageC);await dialogsC.enable();
  await pageC.executeJavaScript("window.__ask('confirm')",true);
  const opening=await dialogsC.opening('confirm C');
  if(opening.type!=='confirm'||opening.message!=='confirm-c')throw Error('opening '+JSON.stringify(opening));
  const before=await state();
  const tabC=(before.tabs||[]).find(t=>t.url===urlC);
  if(!tabC)throw Error('tab C not in state: '+JSON.stringify(before.tabs));
  await shellJs(`kinan.closeTab(${JSON.stringify(tabC.id)})`);
  try{
   await until('tab C closed',async()=>{const s=await state();return !(s.tabs||[]).some(t=>t.id===tabC.id)},8000);
  }catch{
   await dialogsC.answer(false).catch(()=>{});
   throw Error('the tab did not close while its confirm was open');
  }
  const stillB=await pageB.executeJavaScript('window.__log.confirm',true);
  if(stillB!==true)throw Error('tab B changed when tab C closed: '+JSON.stringify(stillB));
 });
 await step('a second browser window answers only its own dialog',async()=>{
  await shellJs('kinan.newWindow()');
  const other=await until('second browser shell',()=>BrowserWindow.getAllWindows().find(w=>w.id!==win.id&&w.webContents.getURL().endsWith('/ui/index.html')));
  const ojs=expr=>other.webContents.executeJavaScript(expr,true);
  await until('second browser ready',()=>ojs('!!window.kinan&&!!browser.activeId'));
  const urlD=base+'/secondwindow';
  await ojs('kinan.state().then(s=>kinan.navigate(s.activeId,'+JSON.stringify(urlD)+'))');
  const pageD=await until('second window page',()=>other.contentView.children.map(v=>v.webContents).find(w=>w&&w!==other.webContents&&w.getURL()===urlD&&!w.isLoading()));
  const dialogsD=dialogsOf(pageD);await dialogsD.enable();
  await pageD.executeJavaScript("window.__ask('confirm')",true);
  const opening=await dialogsD.opening('second window confirm');
  if(opening.type!=='confirm'||opening.message!=='confirm-secondwindow')throw Error('unexpected second dialog');
  await dialogsD.answer(false);
  await until('second window returned false',async()=>await pageD.executeJavaScript('window.__log.confirm',true)===false);
  if(await pageB.executeJavaScript('window.__log.confirm',true)!==true)throw Error('first window changed');
 });
 finish();
})().catch(finish);
