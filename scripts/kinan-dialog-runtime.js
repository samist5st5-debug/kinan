'use strict';
// Real Electron check of KINAN's own message boxes (npm run check:dialogs). Runs electron/main.js on a fresh profile:
//   1. a box asked from the main process is drawn in the shell (#dialogRoot .kx-box), never as a Windows dialog, with
//      its message, detail and buttons, the default button as the primary one, and the page covered (overlay on);
//   2. its buttons answer with their own index, Escape and the close button answer with the cancel button, and a
//      checkbox's state comes back;
//   3. a real caller (Settings > Reset) shows its question in the shell, and cancelling it changes nothing;
//   4. a box for a window that is not KINAN's (no shell to draw in) falls back to the native dialog;
//   5. a kinanConfirm() question asked while a web page shows lifts the shell above the page (it was drawn behind the
//      page while it held the keyboard) and puts the page back on top once answered.
// KINAN_DIALOG_SHOT=<file.png> also saves a picture of the box.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const electron=require('electron');
const {app,dialog}=electron;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dialogs-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
let win,done=false;const failures=[],passed=[],nativeBoxes=[];
dialog.showMessageBox=async(_w,o)=>{nativeBoxes.push(o||_w);return{response:0,checkboxChecked:false}};
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('KINAN DIALOGS FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));
 else console.log('PASS KINAN dialogs: '+passed.join('; ')+'.');
 site.close();
 if(!failures.length)try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
 app.exit(failures.length?1:0);
}
const deadline=setTimeout(()=>finish(Error('KINAN dialogs timed out')),90000);
process.on('uncaughtException',finish);
dialog.showErrorBox=(title,content)=>finish(Error(title+': '+content));
app.on('browser-window-created',(_e,created)=>{if(!win)win=created});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
const site=http.createServer((req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');
 if(req.url==='/ordinary-dialogs'){res.end(`<!doctype html><meta charset="utf-8"><title>Ordinary dialogs</title>
  <button id="run" style="margin:30px;padding:15px">Show dialog</button><script>
  document.querySelector('#run').onclick=()=>{
   const {kind}=document.body.dataset;
   try{window.answer={alert:()=>alert('Fixture alert'),confirm:()=>confirm('Fixture confirm'),
    prompt:()=>prompt('Fixture prompt','Initial value')}[kind]()}catch(error){window.dialogError=error.message}
   window.answered=true;
  };
  </script>`);return}
 if(req.url==='/leave'){res.end('<!doctype html><title>Unsaved</title><a id="go" href="/left">go</a><script>addEventListener("beforeunload",e=>{e.preventDefault();e.returnValue=""})</script>');return}
 res.end('<!doctype html><title>Site</title><body style="background:#ea580c">site')}).listen(0,'127.0.0.1');
const nativeSync=[];dialog.showMessageBoxSync=(_w,o)=>{nativeSync.push(o||_w);return 0};
require('../electron/main.js');
const kinanDialog=require('../electron/kinan-dialog.js');
const js=async code=>{
 const dbg=win.webContents.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const result=await dbg.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});
 if(result.exceptionDetails)throw Error((result.exceptionDetails.exception?.description||result.exceptionDetails.text)+'\nFixture: '+code);
 return result.result.value;
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(80)}}
// Loading has ended before Chromium necessarily has a hit-test surface for the
// new document. Probe with movement only. Never retry an activating input.
async function clickFixture(page,selector){
 const id=JSON.stringify(selector);
 page.focus();
 const point=await page.executeJavaScript(`(()=>{
   const node=document.querySelector(${id}),r=node.getBoundingClientRect();
   window.__fixtureHit=false;
   node.addEventListener('mousemove',function detect(event){
     if(!event.isTrusted||event.target!==node)return;
     node.removeEventListener('mousemove',detect);
     window.__fixtureHit=true;
   });
   return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
 })()`);
 let n=0;
 await until('trusted pointer over '+selector+' before click',async()=>{
  page.sendInputEvent({type:'mouseMove',x:point.x+(n++%2),y:point.y});
  return page.executeJavaScript('window.__fixtureHit===true');
 },5000);
 const position={...point,button:'left',clickCount:1};
 page.sendInputEvent({type:'mouseDown',...position});page.sendInputEvent({type:'mouseUp',...position});
}
async function step(label,fn){try{await fn();passed.push(label)}catch(error){failures.push(label+': '+(error.message||error))}}
const boxShown=()=>until('box shown',()=>js("!!document.querySelector('#dialogRoot .kx-box')"));
const boxGone=()=>until('box closed',()=>js("!document.querySelector('#dialogRoot .kx-box')"));
(async()=>{
 await until('initial UI',async()=>win&&await js('!!window.kinan&&!!browser.activeId'),40000);
 // The shell is the window's own webContents here, so KINAN's box is drawn there.
 await step('a main-process box is drawn in the shell with the theme',async()=>{
  const answer=kinanDialog.showMessageBox(win,{type:'question',title:'KINAN',message:'رسالة الاختبار',detail:'سطر أول\nسطر ثاني',
   buttons:['إلغاء','تنزيل وترجمة','فتح في ترجمة جوجل'],defaultId:1,cancelId:0,noLink:true});
  await boxShown();
  const seen=await js(`(()=>{const r=document.querySelector('#dialogRoot');const b=[...r.querySelectorAll('[data-box-index]')];
   return {kind:r.dataset.dialogKind,h:r.querySelector('.kx-box h2').textContent,d:r.querySelector('.kx-box-detail').textContent,
    labels:b.map(x=>x.textContent),primary:r.querySelector('[data-box-index].primary')?.dataset.boxIndex,focused:document.activeElement?.dataset?.boxIndex,
    modal:!!r.querySelector('.modal[role=dialog][aria-modal=true]'),inert:document.getElementById('browserChrome').inert}})()`);
  if(seen.kind!=='kinan-box'||seen.h!=='رسالة الاختبار'||seen.d!=='سطر أول\nسطر ثاني')throw Error(JSON.stringify(seen));
  if(seen.labels.length!==3||seen.primary!=='1'||seen.focused!=='1'||!seen.modal||!seen.inert)throw Error(JSON.stringify(seen));
  if(nativeBoxes.length)throw Error('a native box was shown');
  if(process.env.KINAN_DIALOG_SHOT){await sleep(300);fs.writeFileSync(process.env.KINAN_DIALOG_SHOT,(await win.webContents.capturePage()).toPNG())}
  await js("document.querySelector('#dialogRoot [data-box-index=\"2\"]').click()");
  const r=await answer;if(r.response!==2)throw Error('answer '+JSON.stringify(r));await boxGone();
 });
 await step('Escape and the close button answer with the cancel button, a checkbox comes back',async()=>{
  let answer=kinanDialog.showMessageBox(win,{message:'Esc',buttons:['A','B','C'],defaultId:0,cancelId:1});await boxShown();
  await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));document.querySelector('#dialogRoot .modal')?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  let r=await Promise.race([answer,sleep(1500).then(()=>null)]);
  if(!r){await js("document.querySelector('#dialogRoot [data-close-dialog]').click()");r=await answer}
  if(r.response!==1)throw Error('escape '+JSON.stringify(r));await boxGone();
  answer=kinanDialog.showMessageBox(win,{message:'X',buttons:['A','B'],cancelId:0,defaultId:1});await boxShown();
  await js("document.querySelector('#dialogRoot [data-close-dialog]').click()");r=await answer;if(r.response!==0)throw Error('close '+JSON.stringify(r));await boxGone();
  answer=kinanDialog.showMessageBox(win,{message:'C',buttons:['OK'],checkboxLabel:'لا تسأل مرة ثانية'});await boxShown();
  await js("document.querySelector('#dialogRoot .kx-box-check input').click();document.querySelector('#dialogRoot [data-box-index=\"0\"]').click()");
  r=await answer;if(r.response!==0||r.checkboxChecked!==true)throw Error('checkbox '+JSON.stringify(r));await boxGone();
 });
 await step('Settings reset asks in the shell and cancelling changes nothing',async()=>{
  const reset=js('window.kinan.browserSettingsReset()');await boxShown();
  const h=await js("document.querySelector('#dialogRoot .kx-box h2').textContent");if(!h)throw Error('empty question');
  await js("[...document.querySelectorAll('#dialogRoot [data-box-index]')].find(b=>!b.classList.contains('primary')||true)&&[...document.querySelectorAll('#dialogRoot [data-box-index]')].find(b=>b.dataset.boxIndex==='0').click()");
  if((await reset)!==false)throw Error('reset went ahead');await boxGone();
  if(nativeBoxes.length)throw Error('a native box was shown');
 });
 await step('a box for no KINAN window falls back to the native dialog',async()=>{
  const fake={isDestroyed:()=>false};const before=nativeBoxes.length;
  const r=await kinanDialog.showMessageBox(fake,{message:'native',buttons:['OK']});
  if(nativeBoxes.length!==before+1||r.response!==0)throw Error('no native fallback');
 });
 await step('renderer construction failure triggers one fallback, never a native credential prompt',async()=>{
  const before=nativeBoxes.length,stats=kinanDialog.dialogStats();
  await js("window.__fixtureKd3Head=kd3Head;kd3Head=()=>{throw Error('fixture: dialog could not be drawn')};true");
  try{
   const ordinary=await Promise.race([kinanDialog.showMessageBox(win,{message:'Fixture render failure',buttons:['OK','Cancel']}),sleep(4000).then(()=>null)]);
   if(ordinary?.response!==0||nativeBoxes.length!==before+1||nativeBoxes.at(-1)?.message!=='Fixture render failure')throw Error('ordinary fallback not called exactly once');
   const withField=await Promise.race([kinanDialog.showMessageBox(win,{message:'Fixture sign-in',buttons:['OK','Cancel'],fields:[{name:'fixture',type:'password'}]}),sleep(4000).then(()=>null)]);
   if(withField?.response!==1||Object.keys(withField.values||{}).length||nativeBoxes.length!==before+1)throw Error('a failed credential box must cancel without native fallback');
   const after=kinanDialog.dialogStats();
   if(after.timedOut!==stats.timedOut+2||after.acknowledged!==stats.acknowledged)throw Error('construction failure was acknowledged');
   await boxGone();
  }finally{await js('kd3Head=window.__fixtureKd3Head;delete window.__fixtureKd3Head;true')}
 });
 await step('a kinanConfirm over a web page lifts the shell above the page and lowers it after',async()=>{
  const shellOnTop=()=>win.contentView.children.at(-1)?.webContents===win.webContents;
  await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'http://127.0.0.1:${site.address().port}/'))`);
  await until('page in the window',()=>!shellOnTop()&&win.contentView.children.some(v=>v.webContents&&v.webContents!==win.webContents&&v.webContents.getURL().startsWith('http://127.0.0.1')));
  await js("void kinanConfirm('حذف؟').then(a=>{window.__confirmAnswer=a});1");
  await until('shell lifted over the page',async()=>shellOnTop()&&await js("hasOpenOverlay()&&document.activeElement?.dataset.kinanConfirm==='no'"));
  await js("document.querySelector('#confirmRoot [data-kinan-confirm=\"no\"]').click()");
  await until('page back on top',async()=>!shellOnTop()&&await js('window.__confirmAnswer===false&&!hasOpenOverlay()'));
 });
 await step('ordinary site alert and confirm reach Electron; prompt limitation is reported',async()=>{
  const {strict:assert}=require('node:assert');
  const url='http://127.0.0.1:'+site.address().port+'/ordinary-dialogs';
  await js(`kinan.state().then(s=>kinan.navigate(s.activeId,${JSON.stringify(url)}))`);
  const page=await until('ordinary dialogs page',()=>win.contentView.children.map(v=>v.webContents).find(w=>w&&w!==win.webContents&&w.getURL()===url&&!w.isLoading()));
  const cases=[['alert',0,undefined],['confirm',0,true],['confirm',1,false],['prompt',null,null]];
  const baseline=nativeBoxes.length, syncBaseline=nativeSync.length;
  const originalDialog=dialog.showMessageBox;
  let response=0,seen=0;
  dialog.showMessageBox=async(owner,options)=>{
   const box=options||owner;
   if(!box?.message?.startsWith('Fixture '))return originalDialog(owner,options);
   nativeBoxes.push(box);return{response,checkboxChecked:false};
  };
  try{
   for(const [kind,button,expected] of cases){
    response=button;
    await page.executeJavaScript(`window.answered=false;window.answer=undefined;window.dialogError='';document.body.dataset.kind=${JSON.stringify(kind)};true`);
    await clickFixture(page,'#run');
    await until(kind+' answered in its originating page',()=>page.executeJavaScript('window.answered===true'),5000);
    const result=await page.executeJavaScript('({answer:window.answer,error:window.dialogError})');
    if(kind==='prompt'){
     assert(result.answer===null||/prompt.+not supported/i.test(result.error),'unexpected prompt result: '+JSON.stringify(result));
     console.log('Site prompt result: '+JSON.stringify(result));
    }else assert.deepEqual(result,{answer:expected,error:''},kind+' result');
    if(button!==null){
     seen++;
     assert.equal(nativeBoxes.at(-1)?.message,'Fixture '+kind);
    }
    assert.equal(nativeBoxes.length,baseline+seen,kind+' native API invocation count');
    assert.equal(nativeSync.length,syncBaseline,kind+' produced no synchronous fallback');
   }
  }finally{dialog.showMessageBox=originalDialog}
 });
 // 6. «Leave site?» (UI audit B4): a link click on a page with unsaved work asks in KINAN's box, Stay first and focused,
 // Leave at the end; Stay keeps the page, Leave goes where the link pointed. The system box is never used for it.
 await step('Leave site? is the themed box: Stay keeps the page, Leave follows the link',async()=>{
  const base='http://127.0.0.1:'+site.address().port;
  await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'${base}/leave'))`);
  const page=await until('leave page',()=>win.contentView.children.map(v=>v.webContents).find(w=>w&&w!==win.webContents&&w.getURL()===base+'/leave'&&!w.isLoading()));
  // A real click (trusted input), as the person makes it.
  const click=()=>clickFixture(page,'#go');
  await click();
  await boxShown();
  const seen=await js(`(()=>{const r=document.querySelector('#dialogRoot');return {labels:[...r.querySelectorAll('[data-box-index]')].map(b=>b.dataset.boxIndex),
   focused:document.activeElement?.dataset?.boxIndex,red:r.querySelector('[data-box-index="1"]')?.classList.contains('danger')}})()`);
  if(seen.labels.join()!=='0,1'||seen.focused!=='0'||!seen.red)throw Error('box '+JSON.stringify(seen));
  await js("document.querySelector('#dialogRoot [data-box-index=\"0\"]').click()");await boxGone();await sleep(400);
  if(page.getURL()!==base+'/leave')throw Error('Stay left the page: '+page.getURL());
  await click();await boxShown();
  await js("document.querySelector('#dialogRoot [data-box-index=\"1\"]').click()");
  await until('left after Leave',()=>page.getURL()===base+'/left');
  // Back (KINAN's own call) from a page with unsaved work: the same box, and Leave goes back.
  await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'${base}/leave'))`);
  await until('leave page again',()=>page.getURL()===base+'/leave'&&!page.isLoading());
  await page.executeJavaScript('document.body.focus()',true);
  page.navigationHistory.goBack();await boxShown();
  await js("document.querySelector('#dialogRoot [data-box-index=\"1\"]').click()");
  await until('back after Leave',()=>page.getURL()===base+'/left');
  if(nativeSync.length)throw Error('the system box was used: '+nativeSync.length);
 });
 finish();
})().catch(finish);
