'use strict';
// Sites/load stress fixes: session fetch never throws on an odd HTTP status,
// failed navigations log as one short warning (or not at all), and a cancelled error page is not logged.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {EventEmitter}=require('node:events'),{Readable}=require('node:stream');
const root=path.join(__dirname,'..');
const {createSessionFetch,validStatus}=require('../electron/session-fetch.js');
const {classifyConsole,isAbortedNavigation}=require('../electron/log-filter.js');

function fakeNet(answer){
 return {request(){const r=new EventEmitter();r.setHeader=()=>{};r.write=()=>{};r.abort=()=>{r.aborted=true};
  r.end=()=>setImmediate(()=>answer(r));return r}};
}
function message(statusCode,headers={}){const m=Readable.from([Buffer.from('x')]);m.statusCode=statusCode;m.statusMessage='';m.headers=headers;return m}
(async()=>{
 let uncaught=null;const onUncaught=e=>{uncaught=e};process.on('uncaughtException',onUncaught);
 for(const status of [101,103,0,600,999]){
  const fetch=createSessionFetch({net:fakeNet(r=>r.emit('response',message(status))),credentialsFor:()=>null});
  await assert.rejects(fetch({}, 'https://example.test/'),e=>e.code==='ERR_BAD_STATUS','status '+status+' rejects');
 }
 const manual=createSessionFetch({net:fakeNet(r=>r.emit('redirect',150,'GET','https://b.test/',{})),credentialsFor:()=>null});
 await assert.rejects(manual({},'https://a.test/',{redirect:'manual'}),e=>e.code==='ERR_BAD_STATUS');
 const bad=createSessionFetch({net:fakeNet(r=>r.emit('response',message(200,{'x-bad':'a\u0000b'}))),credentialsFor:()=>null});
 await assert.rejects(bad({},'https://a.test/'));
 const ok=createSessionFetch({net:fakeNet(r=>r.emit('response',message(200,{'content-type':'text/plain'}))),credentialsFor:()=>null});
 const res=await ok({},'https://a.test/');assert.equal(res.status,200);assert.equal(await res.text(),'x');
 // A cross-origin Referer goes as its origin only (net refused the full page address: ERR_BLOCKED_BY_CLIENT).
 const sent={};const ref=createSessionFetch({net:{request(){const r=new EventEmitter();r.setHeader=(k,v)=>{sent[k]=v};r.write=()=>{};r.abort=()=>{};r.end=()=>setImmediate(()=>r.emit('response',message(200)));return r}},credentialsFor:()=>null});
 await ref({},'https://cdn.test/v.mp4',{headers:{Referer:'https://www.site.test/reels/123/?x=1'}});assert.equal(sent.referer,'https://www.site.test/');
 await ref({},'https://www.site.test/v.mp4',{headers:{Referer:'https://www.site.test/reels/123/'}});assert.equal(sent.referer,'https://www.site.test/reels/123/');
 await new Promise(r=>setTimeout(r,20));process.off('uncaughtException',onUncaught);
 assert.equal(uncaught,null,'no uncaught exception from session fetch: '+uncaught);
 assert.equal(validStatus(200),true);assert.equal(validStatus(599),true);assert.equal(validStatus(199),false);

 const warn='(node:46696) electron: Failed to load URL: https://www.noon.com/saudi-ar/x?q=secret with error: ERR_NAME_NOT_RESOLVED';
 assert.deepEqual(classifyConsole('error',[warn]),{kind:'load-failed',parts:['www.noon.com','ERR_NAME_NOT_RESOLVED']});
 assert.equal(classifyConsole('error',['(node:1) electron: Failed to load URL: https://aax-eu.amazon-adsystem.com/x with error: ERR_BLOCKED_BY_CLIENT']),null);
 assert.equal(classifyConsole('error',['(node:1) electron: Failed to load URL: https://a.test/ with error: ERR_ABORTED']),null);
 assert.equal(classifyConsole('error',['(Use `KINAN Browser --trace-warnings ...` to show where the warning was created)']),null);
 assert.deepEqual(classifyConsole('warn',['Something real',1]),{kind:'warn',parts:['Something real',1]});
 assert.equal(isAbortedNavigation({errno:-3,code:'ERR_ABORTED'}),true);
 assert.equal(isAbortedNavigation(new Error("ERR_ABORTED (-3) loading 'https://www.google.com/'")),true);
 assert.equal(isAbortedNavigation(new Error("ERR_FAILED (-2) loading 'x'")),false);

 // pageState: history copied once per history change, not twice per tab per snapshot
 {const {pageState}=require('../electron/page-state.js');let copies=0,entries=[{url:'a'},{url:'b'},{url:'b'}],active=2,url='b';
  const history={getAllEntries:()=>{copies++;return entries.map(e=>({...e}))},getActiveIndex:()=>active,length:()=>entries.length,canGoBack:()=>active>0,canGoForward:()=>active<entries.length-1};
  const wc={isDestroyed:()=>false,navigationHistory:history,isAudioMuted:()=>false,getURL:()=>url};const tab={view:{webContents:wc}};
  assert.deepEqual(pageState(tab),{canGoBack:true,canGoForward:false,muted:false});const first=copies;
  for(let i=0;i<50;i++)pageState(tab);assert.equal(copies,first,'unchanged history is not copied again');
  active=0;url='a';assert.deepEqual(pageState(tab),{canGoBack:false,canGoForward:true,muted:false},'moved index recomputes');
  entries=[{url:'a'},{url:'a'}];active=1;url='a';assert.deepEqual(pageState(tab),{canGoBack:false,canGoForward:false,muted:false},'same-URL duplicates still skipped');}
 // local translation manifest: a missing file is not re-read on every call
 {const {createLocalTranslator}=require('../electron/translation/local-translate.js');const real=fs.readFileSync;let reads=0;
  fs.readFileSync=function(file,...rest){if(String(file).endsWith('manifest.json'))reads++;return real.call(this,file,...rest)};
  try{const tr=createLocalTranslator({root:path.join(require('node:os').tmpdir(),'kinan-no-translation-'+process.pid),verify:false});
   for(let i=0;i<100;i++)tr.available?.('ar','en');assert.ok(reads<=1,'missing manifest read '+reads+' times');}finally{fs.readFileSync=real}}

 const main=fs.readFileSync(path.join(root,'electron/main.js'),'utf8');
 assert.match(main,/classifyConsole\(level,args\)/,'main console hook goes through classifyConsole');
 const actions=fs.readFileSync(path.join(root,'electron/page-actions.js'),'utf8');
 assert.match(actions,/if\(!isAbortedNavigation\(error\)\)console\.warn\('Offline error page could not be shown:'/);
 console.log('sites-load QA passed');
})().catch(e=>{console.error(e);process.exit(1)});
