'use strict';
// Native Chromium isolated-world retention test; explicit isolated directories, no translation model/network/user data.
const {app,BrowserWindow}=require('electron');const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.KINAN_RAM_ROOT,run=process.env.KINAN_RAM_RUN,forced=process.env.KINAN_RAM_FORCE_GC==='1',deferred=process.env.KINAN_RAM_DEFER_FINALIZATION==='1';
if(!root||!run)throw Error('Explicit isolated paths required');fs.mkdirSync(run,{recursive:true});app.setPath('userData',path.join(run,'profile'));app.setPath('sessionData',path.join(run,'session'));
const {SETUP,WORLD}=require(path.join(root,'electron/translation/page-translation.js'));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await app.whenReady();const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}}),wc=win.webContents;
 await wc.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><html lang="en"><body><main id="feed"></main><p id="live" title="Live title" dir="ltr" lang="en">Live original text</p></body></html>'));
 const iso=code=>wc.executeJavaScriptInIsolatedWorld(WORLD,[{code}]),main=code=>wc.executeJavaScript(code);
 wc.debugger.attach('1.3');await wc.debugger.sendCommand('HeapProfiler.enable');
 const sample=async(label)=>{const heap=await wc.debugger.sendCommand('Runtime.getHeapUsage'),m=app.getAppMetrics().find(p=>p.pid===wc.getOSProcessId());return{label,heap,privateKiB:m?.memory?.privateBytes||0,workingSetKiB:m?.memory?.workingSetSize||0}};
 const collectGC=async()=>{for(let i=0;i<3;i++){await wc.debugger.sendCommand('HeapProfiler.collectGarbage');await wait(50)}};
 if(deferred)await iso('window.FinalizationRegistry=class{register(){}unregister(){}};true');
 assert.equal(await iso(SETUP),true);await iso(`window.__kinanTranslate.dir='rtl';window.__kinanTranslate.lang='ar';window.fixtureRefs=[];true`);
 const liveOriginal=await main(`document.getElementById('live').outerHTML`);
 // Actual S.collect, take and apply logic, translated output mocked with deterministic strings—not a language model benchmark.
 const translate=async()=>iso(`(()=>{const S=window.__kinanTranslate;S.collect();let total=0;for(let tries=0;tries<300;tries++){
  const got=S.take(96);if(!got.items.length)break;S.apply(got.items.map(x=>x.i),got.items.map(x=>x.h?x.t:'T:'+x.t));total+=got.items.length;
 }return total})()`);
 await translate();assert.notEqual(await main(`document.getElementById('live').outerHTML`),liveOriginal);
 const start=await sample('start');
 let totalTranslated=0;const batches=12,perBatch=120;
 for(let batch=0;batch<batches;batch++){
  await main(`(()=>{const feed=document.getElementById('feed');for(let i=0;i<${perBatch};i++){
    const el=document.createElement('article');el.id='article-${batch}-'+i;el.title='Title '+i+' batch ${batch}';el.setAttribute('aria-label','ARIA untouched');el.lang='en';el.dir='ltr';
    const p=document.createElement('p');p.textContent='Original article ${batch} '+i+' '+('word '.repeat(160));el.append(p);
    const kept=document.createElement('pre');kept.textContent='unchanged payload '+('f'.repeat(8000))+i;el.append(kept);feed.append(el);
  }if(${batch}===0)window.keptFixture=feed.firstElementChild;return feed.children.length})()`);
  await iso(`(()=>{for(const node of document.getElementById('feed').children)window.fixtureRefs.push(new WeakRef(node));return true})()`);
  totalTranslated+=await translate();
  await main(`document.getElementById('feed').replaceChildren();true`);
  if(forced)await collectGC();else await wait(50);
 }
 await wait(1000);if(forced)await collectGC();
 if(deferred){for(let i=0;i<12;i++)await iso('window.__kinanTranslate.collect();true')}
 const end=await sample('after-churn');
 // Assess retention before reattaching the page's intentionally retained detached element. It must survive GC and restore.
 const retained=await iso(`(()=>{const S=window.__kinanTranslate;return{alive:window.fixtureRefs.reduce((n,r)=>n+!!r.deref(),0),orig:S.orig.size,attrs:S.attrs.size,aorig:S.aorig.size,items:S.items.size,todo:S.todo.size}})()`);
 await main(`document.getElementById('feed').append(window.keptFixture);true`);await translate();
 const beforeRestore=await main(`(()=>{const e=window.keptFixture;return {text:e.querySelector('p').textContent,title:e.title,lang:e.lang,dir:e.dir,aria:e.getAttribute('aria-label'),pre:e.querySelector('pre').textContent}})()`);
 await iso(`window.__kinanTranslate.restore()`);
 const afterRestore=await main(`(()=>{const e=window.keptFixture;return {text:e.querySelector('p').textContent,title:e.title,lang:e.lang,dir:e.dir,aria:e.getAttribute('aria-label'),pre:e.querySelector('pre').textContent,live:document.getElementById('live').outerHTML}})()`);
 const checks={live:afterRestore.live===liveOriginal,reattachedText:afterRestore.text==='Original article 0 0 '+'word '.repeat(160),reattachedTitle:afterRestore.title==='Title 0 batch 0',direction:afterRestore.lang==='en'&&afterRestore.dir==='ltr',aria:afterRestore.aria===beforeRestore.aria&&afterRestore.aria==='ARIA untouched',protectedText:afterRestore.pre===beforeRestore.pre};
 // Exercise retranslation and the real retry queue after Show Original. A stale response must not overwrite a changed node.
 await iso(`window.__kinanTranslate.dir='rtl';window.__kinanTranslate.lang='ar';true`);
 await main(`(()=>{const p=document.createElement('p');p.id='retry';p.textContent='Retry original';document.body.append(p);return true})()`);
 const queue=await iso(`(()=>{const S=window.__kinanTranslate;S.collect();return S.take(96)})()`);
 const retry=queue.items.find(x=>x.t==='Retry original');assert(retry);
 const replay=await iso(`(()=>{const S=window.__kinanTranslate;S.requeue();return S.take(96)})()`);
 checks.retry=replay.items.some(x=>x.i===retry.i&&x.t===retry.t);
 await main(`document.getElementById('retry').textContent='Page changed while pending';true`);
 await iso('window.__kinanTranslate.apply('+JSON.stringify(replay.items.map(x=>x.i))+','+JSON.stringify(replay.items.map(x=>x.h?x.t:'T:'+x.t))+')');
 checks.noStaleOverwrite=await main(`document.getElementById('retry').textContent==='Page changed while pending'`);await translate();
 checks.retranslated=await main(`document.getElementById('retry').textContent==='T:Page changed while pending'`);
 await iso('window.__kinanTranslate.restore()');checks.retryRestore=await main(`document.getElementById('retry').textContent==='Page changed while pending'`);
 await wc.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><html lang="en"><body><p>New document</p></body></html>'));
 checks.navigation=await iso('typeof window.__kinanTranslate==="undefined"');
 const report={root,forced,deferred,batches,perBatch,totalTranslated,start,end,retained,checks};fs.writeFileSync(path.join(run,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 assert(Object.values(checks).every(Boolean),'restore failed');wc.debugger.detach();win.destroy();app.quit();
})().catch(e=>{fs.writeFileSync(path.join(run,'error.txt'),String(e.stack||e));console.error(e);app.exit(1)});
