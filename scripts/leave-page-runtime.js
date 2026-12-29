'use strict';
// Real Chromium unload event and actual KINAN dialog. Local fixtures only.
const {app,BrowserWindow,webContents,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const req=x=>require(path.join(__dirname,'..','electron',x));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-leave-qa-profile-'));
const stage=m=>fs.appendFileSync(path.join(root,'stages.log'),m+String.fromCharCode(10));
for(const key of ['userData','sessionData','downloads']){const d=path.join(root,key);fs.mkdirSync(d);app.setPath(key,d)}
app.setAppLogsPath(path.join(root,'logs'));
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
req('service-fetch').createServiceFetch=()=>global.fetch;
const clip=req('clipboard-ipc'),reg=clip.registerClipboardIpc;
clip.registerClipboardIpc=o=>reg({...o,clipboard:{readText:async()=>'',writeText:async()=>{}}});
let nativeFallback=0;
dialog.showMessageBoxSync=()=>{nativeFallback++;return 0};
const counts={draft:0,next:0};
const s=http.createServer((q,r)=>{
 r.setHeader('Content-Type','text/html; charset=utf-8');
 if(q.url==='/draft'){counts.draft++;r.end('<!doctype html><title>QA draft</title><input id="draft"><a id="next" style="display:block;width:150px;height:42px" href="/next">Continue</a><script>addEventListener("beforeunload",e=>{e.preventDefault();e.returnValue=true})</script>')}
 else if(q.url==='/next'){counts.next++;r.end('<!doctype html><title>QA next</title><p id="next-ok">arrived</p>')}
 else r.end('other');
});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const fail=e=>{stage('failed '+e.stack);console.error('LEAVE_NATIVE_FAIL',e.stack);app.exit(1)};
const deadline=setTimeout(()=>fail(new Error('timeout')),45000);
req('main');stage('required main');
async function until(label,fn){for(let i=0;i<110;i++){try{const v=await fn();if(v)return v}catch{}await wait(90)}throw Error(label)}
(async()=>{
 await app.whenReady();await new Promise((r,j)=>s.once('error',j).listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+s.address().port;
 const win=await until('initial shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')&&!w.webContents.isLoading()));
 stage('shell');const js=code=>win.webContents.executeJavaScript(code,true);
 await until('bridge',()=>js('typeof kinan!=="undefined"'));
 await js('kinan.newTab('+JSON.stringify(base+'/draft')+')');
 const page=await until('source',()=>webContents.getAllWebContents().find(w=>w.getURL()===base+'/draft'&&!w.isLoading()));
 await page.executeJavaScript('document.querySelector("#draft").value="retained fixture"');
 stage('page loaded'); page.on('will-prevent-unload',()=>stage('will-prevent-unload event'));
 const click=async()=>{
  const armed=await page.executeJavaScript('document.querySelector("#draft").focus(); navigator.userActivation.hasBeenActive',true);
  stage('activation '+armed);
  const activeId=(await js('kinan.state()')).activeId;
  void js('kinan.navigate('+JSON.stringify(activeId)+','+JSON.stringify(base+'/next')+')').catch(e=>stage('navigate response '+e.message));
 };
 const box=()=>js('document.querySelectorAll("#dialogRoot .kx-box [data-box-index]").length');
 const press=i=>js('document.querySelector("#dialogRoot .kx-box [data-box-index=\\"'+i+'\\"]").click()');
 await click();stage('clicked first');await until('Stay/Leave question',async()=>(await box())===2);
 assert.equal(counts.next,0);assert.equal(page.getURL(),base+'/draft');
 stage('offered first');await press(0);await until('Stay closes question',async()=>(await box())===0);
 assert.equal(await page.executeJavaScript('document.getElementById("draft").value'),'retained fixture');
 assert.equal(counts.next,0);assert.equal(page.getURL(),base+'/draft');
 await click();await until('fresh Stay/Leave question',async()=>(await box())===2);
 stage('offered second');await press(1);await until('exact destination loaded',()=>page.getURL()===base+'/next'&&!page.isLoading());
 assert.equal(await page.executeJavaScript('document.getElementById("next-ok").textContent'),'arrived');
 assert.equal(counts.next,1);assert.equal(counts.draft,1);assert.equal(nativeFallback,0);
 stage('pass');clearTimeout(deadline);s.close();console.log('LEAVE_NATIVE_PASS stay=draft_preserved leave=one_exact_request nativeFallback=0');
 app.exit(0);
})().catch(fail);



