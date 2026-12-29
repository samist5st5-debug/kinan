'use strict';
// Clearing finished downloads and KINAN's own yes/no question (kinanConfirm), Node only. Runs the shell's real code
// (ui/app-toolbar.js: kinanConfirm and its click/Escape handlers; ui/app.js: the overlay sync; ui/app-managers.js:
// clearFinishedDownloads) on a linkedom document with a fake preload API, and checks:
//   - the question keeps the shell above the page while it is up (it counts as an open overlay),
//   - its shade is gone and the overlay is read again after yes, after cancel, after Escape, and after an IPC error,
//   - clearing calls downloads-clear once after yes, never after cancel, and shows a notice when it fails or throws,
//   - a press inside the question cannot close the dialog or panel it was asked from (the stuck grey bars bug),
//   - the toolbar's recent downloads and the download list both clear through clearFinishedDownloads(button), which asks
//     in place (KinanMotion.confirm, motion system 2026-12-20) instead of the kinanConfirm dialog,
//   - no native confirm() is used for it, and the notice is translated in both languages.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {parseHTML}=require('linkedom');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const toolbar=require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n'),app=read('ui/app.js'),managers=require('./ui-source.js').partSource('app-managers.js').replace(/\r\n/g,'\n'),events=require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n'),i18n=read('ui/i18n.js');

// The source of one top-level function, braces balanced (strings in these functions never hold unmatched braces).
function fnSource(src,name){
 let start=src.indexOf('function '+name+'(');assert(start>=0,'missing function '+name);
 if(src.slice(start-6,start)==='async ')start-=6;
 let i=src.indexOf('{',start),depth=0;
 for(;i<src.length;i++){if(src[i]==='{')depth++;else if(src[i]==='}'&&--depth===0)return src.slice(start,i+1)}
 throw Error('unbalanced '+name);
}
const confirmBlock=toolbar.slice(toolbar.indexOf('let kinanConfirmResolve'),toolbar.indexOf('function showDialog('));
assert(confirmBlock.includes('function kinanConfirm(')&&confirmBlock.includes("addEventListener('keydown'"),'kinanConfirm block found');
const overlayCode=['confirmOpen','hasOpenOverlay','passiveOverlayOnly','overlay'].map(n=>fnSource(app,n)).join('\n');
const clearCode=fnSource(managers,'clearFinishedDownloads');

function makeShell(){
 const {window,document}=parseHTML('<!doctype html><html><body><div id="browserChrome"></div><div id="menu" hidden></div>'+
  '<section id="downloadsPopover" hidden></section><div id="dialogRoot"></div><input id="address"><div id="notice" hidden></div><button id="opener">x</button></body></html>');
 const calls={uiOverlay:[],clear:0,notices:[]};
 const ctx={window,document,console,Promise,Error,HTMLElement:window.HTMLElement,KinanIcons:{svg:()=>'<svg></svg>'},
  queueMicrotask:fn=>Promise.resolve().then(fn),
  $:id=>document.getElementById(id),esc:s=>String(s),t:k=>k,
  activeModal:null,browser:{private:false,downloads:[]},
  liveDownload:d=>['progressing','paused'].includes(d.status),
  notice:key=>calls.notices.push(key),
  api:{uiOverlay:async state=>{calls.uiOverlay.push(state);return true},downloadsClear:async()=>{calls.clear++;return true}}};
 // The inline question: asked counts each ask; answer(yes) settles it.
 const ask={asked:0,answer:null};ctx.KinanMotion={confirm:button=>{ask.asked++;ask.button=button;return new Promise(r=>{ask.answer=r})}};
 vm.createContext(ctx);
 vm.runInContext('let overlaySyncQueued=false,lastOverlayOpen=null;\n'+overlayCode+'\n'+confirmBlock+'\n'+clearCode+
  '\nthis.kinanConfirm=kinanConfirm;this.clearFinishedDownloads=clearFinishedDownloads;this.hasOpenOverlay=hasOpenOverlay;',ctx);
 const flush=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))};
 const shade=()=>document.querySelector('#confirmRoot .shade');
 const click=answer=>document.querySelector('#confirmRoot [data-kinan-confirm="'+answer+'"]').dispatchEvent(new window.Event('click',{bubbles:true}));
 const lastOverlay=()=>calls.uiOverlay[calls.uiOverlay.length-1];
 return {ctx,document,window,calls,flush,shade,click,lastOverlay,ask};
}

(async()=>{
 // 1. The question raises the shell above the page on its own and lets it go after yes.
 {const s=makeShell();
  const answer=s.ctx.kinanConfirm('q?',{confirmLabel:'kxConfirmClear'});await s.flush();
  assert(s.shade(),'the question is drawn');assert.equal(s.ctx.hasOpenOverlay(),true,'an open question is an open overlay');
  assert.equal(s.lastOverlay(),true,'the shell stays above the page while the question is up');
  s.click('yes');assert.equal(await answer,true);await s.flush();
  assert.equal(s.shade(),null,'shade removed after yes');assert.equal(s.lastOverlay(),false,'overlay released after yes');}
 // 2. Cancel and Escape: no, shade gone, overlay released.
 {const s=makeShell();
  let answer=s.ctx.kinanConfirm('q?');await s.flush();s.click('no');assert.equal(await answer,false);await s.flush();
  assert.equal(s.shade(),null,'shade removed after cancel');assert.equal(s.lastOverlay(),false,'overlay released after cancel');
  answer=s.ctx.kinanConfirm('q?');await s.flush();
  const esc=new s.window.Event('keydown',{bubbles:true,cancelable:true});esc.key='Escape';s.document.dispatchEvent(esc);
  assert.equal(await answer,false);await s.flush();
  assert.equal(s.shade(),null,'shade removed after Escape');assert.equal(s.lastOverlay(),false,'overlay released after Escape');}
 // 3. The question asked over a dialog that is still open keeps the overlay for that dialog afterwards.
 {const s=makeShell();s.ctx.activeModal='download-manager';
  const answer=s.ctx.kinanConfirm('q?');await s.flush();s.click('no');await answer;await s.flush();
  assert.equal(s.shade(),null);assert.notEqual(s.lastOverlay(),false,'the dialog under the question keeps the shell raised');}
 // 4. Clearing: asks in place on its own button, clears once after yes, keeps running downloads out of it, no error notice.
 {const s=makeShell();s.ctx.browser.downloads=[{id:'a',status:'completed'},{id:'b',status:'progressing'}];const button={};
  const run=s.ctx.clearFinishedDownloads(button);await s.flush();assert.equal(s.ask.asked,1,'clearing asks first');assert.equal(s.ask.button,button,'it asks on the pressed button');
  assert.equal(s.shade(),null,'no dialog shade: the question is inline');assert.equal(s.calls.clear,0,'nothing cleared before the answer');
  s.ask.answer(true);assert.equal(await run,true);await s.flush();
  assert.equal(s.calls.clear,1,'downloads-clear called once');assert.deepEqual(s.calls.notices,['commandDownloadsCleared']);}
 // 5. Cancel clears nothing.
 {const s=makeShell();s.ctx.browser.downloads=[{id:'a',status:'completed'}];
  const run=s.ctx.clearFinishedDownloads({});await s.flush();s.ask.answer(false);assert.equal(await run,false);await s.flush();
  assert.equal(s.calls.clear,0,'cancel clears nothing');assert.deepEqual(s.calls.notices,[]);}
 // 6. IPC error (rejected) and refusal (false): a KINAN notice, overlay read again.
 for(const failing of [async()=>{throw Error('ipc-denied')},async()=>false]){
  const s=makeShell();s.ctx.browser.downloads=[{id:'a',status:'completed'}];s.ctx.api.downloadsClear=failing;
  const run=s.ctx.clearFinishedDownloads({});await s.flush();s.ask.answer(true);assert.equal(await run,false);await s.flush();
  assert.deepEqual(s.calls.notices,['downloadsClearFailed'],'a failed clear says so');assert.equal(s.lastOverlay(),false,'overlay read again after an IPC error');}
 // 7. Nothing finished (only running downloads) or a private window: no question, nothing cleared.
 {const s=makeShell();s.ctx.browser.downloads=[{id:'b',status:'progressing'}];
  assert.equal(await s.ctx.clearFinishedDownloads({}),false);assert.equal(s.ask.asked,0);assert.equal(s.calls.clear,0);
  s.ctx.browser={private:true,downloads:[{id:'a',status:'completed'}]};assert.equal(await s.ctx.clearFinishedDownloads({}),false);assert.equal(s.calls.clear,0);}

 // 8. Wiring. A press inside the question answers only it: the shared outside-press handler returns first.
 const down=events.slice(events.indexOf("document.addEventListener('pointerdown',e=>{"));
 const firstStatement=down.split('\n').slice(1).find(l=>!l.trim().startsWith('//'));
 assert.match(firstStatement,/if\(e\.target\.closest\?\.\('#confirmRoot'\)\)return;/,'pointerdown ignores presses inside #confirmRoot before any outside dismissal');
 assert.match(fnSource(toolbar,'settleKinanConfirm'),/finally\{overlay\(\)\}/,'settling a question always reads the overlay again');
 // Both entry points clear through the one function; no native confirm for it.
 assert.match(events,/data-downloads-clear'\)\)\{void clearFinishedDownloads\(b\);return\}/,'download list clears through clearFinishedDownloads');
 assert.match(managers,/\[data-download-popover-clear\]'\)\)return void clearFinishedDownloads\(event\.target\.closest\('\[data-download-popover-clear\]'\)\)/,'recent downloads popover clears through clearFinishedDownloads');
 assert.match(managers,/data-download-popover-clear title="'\+esc\(t\('downloadsClear'\)\)/,'the popover has a labelled clear button');
 assert(!/downloadsClear\(\)/.test(events.replace(/api\.downloadsClear/g,'')),'no second clear path in app-events');
 assert(!/[^.\w]confirm\(/.test(managers+events),'no native confirm() in the downloads UI');
 // The failure notice exists in Arabic and English.
 assert.equal((i18n.match(/"downloadsClearFailed":/g)||[]).length,2,'downloadsClearFailed in ar and en');
 console.log('PASS downloads clear: kinanConfirm raises and releases the shell overlay (yes, cancel, Escape); clearing asks in place on its own button, clears once after yes, never after cancel, failure notice, presses inside a question never close what is under it, popover and list share clearFinishedDownloads.');
})().catch(error=>{console.error(error);process.exit(1)});
