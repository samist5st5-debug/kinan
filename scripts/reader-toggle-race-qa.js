'use strict';
// Stress 0.9.119: pressing Reader several times quickly must not go Back past the article (each press used to call
// goBack before the first Back had landed) nor put two reader pages in history.
const assert=require('node:assert/strict');
const {createReaderSleepController}=require('../electron/reader-sleep-controller.js');
(async()=>{
 let backs=0,loads=0,url='https://news.test/a';
 const wc={isDestroyed:()=>false,getURL:()=>url,
  executeJavaScriptInIsolatedWorld:async()=>{await new Promise(r=>setTimeout(r,30));return{html:'<p>x</p>',title:'A',text:'x'}},
  loadURL:async u=>{loads++;url=u},navigationHistory:{canGoBack:()=>true,goBack:()=>{backs++}}};
 const t={id:1,view:{webContents:wc}},p={tabs:[t],activeId:1,win:{isDestroyed:()=>false}};
 const c=createReaderSleepController({getStore:()=>({readerPrefs:{}}),nativeText:k=>k,notify:()=>{},profiles:new Map([[1,p]]),
  releasePage:()=>{},safeWebURL:u=>/^https:/.test(u)});
 const fs=require('node:fs'),originalRead=fs.promises.readFile;
 let reads=0,release,executions=0;
 const execute=wc.executeJavaScriptInIsolatedWorld;
 wc.executeJavaScriptInIsolatedWorld=(...args)=>{executions++;return execute(...args)};
 try{
  fs.promises.readFile=(file,...args)=>{
   if(!String(file).endsWith('Readability.js'))return originalRead.call(fs.promises,file,...args);
   reads++;return reads===1?Promise.reject(Error('temporarily missing')):new Promise(resolve=>{release=resolve});
  };
  assert.equal((await c.enterReader(p,t)).reason,'not-article');
  assert.equal(executions,0,'no injection without the vendored source');
  const pending=c.enterReader(p,t);
  assert.equal(c.enterReader(p,t),pending,'in-flight work shared while asset is read');
  t.readerDocument=1; // Same-URL main-frame reload.
  release('/* test asset */');
  assert.deepEqual(await pending,{ok:false});
  assert.equal(reads,2,'read failure can be retried');
  assert.equal(executions,0,'not injected into a page navigated during the asset read');
  url='https://news.test/a';
 }finally{fs.promises.readFile=originalRead}
 let finishOld;
 wc.executeJavaScriptInIsolatedWorld=()=>new Promise(resolve=>{finishOld=resolve});
 const old=c.enterReader(p,t);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(typeof finishOld,'function');
 t.readerDocument++;
 wc.executeJavaScriptInIsolatedWorld=execute;
 const retry=c.enterReader(p,t);
 assert.notEqual(retry,old,'new document can retry while old extraction is pending');
 finishOld({html:'<p>old article</p>'});
 assert.deepEqual(await old,{ok:false});
 assert.equal((await retry).ok,true);
 assert.equal(loads,1,'only the retried document entered Reader');
 assert(!decodeURIComponent(url).includes('old article'));
 url='https://news.test/a';t.reader=null;t.readerLast=undefined;loads=0;
 const load=wc.loadURL;
 wc.loadURL=async()=>{throw Error('failed navigation')};
 assert.equal((await c.enterReader(p,t)).reason,'load-failed');
 assert.equal(t.reader,null);
 assert.equal(t.readerLast,undefined);
 wc.loadURL=load;
 const [a,b,c3]=await Promise.all([c.enterReader(p,t),c.enterReader(p,t),c.enterReader(p,t)]);
 assert.ok(a.ok&&b.ok&&c3.ok,'three quick presses all answer');
 assert.equal(loads,1,'one reader page loaded, not '+loads);
 assert.ok(t.reader,'reader mode on');
 for(let i=0;i<5;i++)assert.equal(c.exitReader(p,t),true);
 assert.equal(backs,1,'five quick presses go Back once, not '+backs);
 console.log('PASS reader toggle race: 3 quick enters load one reader page, 5 quick exits go Back once.');
})().catch(e=>{console.error(e);process.exit(1)});
