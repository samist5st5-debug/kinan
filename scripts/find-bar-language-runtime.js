'use strict';
// Live check (Electron), 2026-12-17: the find bar (ui/find-bar.js, Ctrl+F) built its words once, in the language of
// the first open, and kept them after the KINAN language changed (placeholder, the input's name for screen readers, and
// the previous / next / close buttons' names and tips stayed Arabic in English and the other way round).
// A real KINAN window, Arabic first, a page with the word three times:
//  1. Ctrl+F in the page opens the bar in Arabic; typing finds 3 matches;
//  2. with the bar open, Arabic → English: every word turns English, the bar is the same element (not rebuilt), the
//     query and the count (match n of 3) stay, the input keeps focus and the same selection;
//  3. English → Arabic the same way;
//  4. bar closed, language changed, bar opened again: it opens in the new language (both directions);
//  5. a language change made in another KINAN window (kinan:language-changed → syncLanguage) does the same.
// The expected words come from KINAN_I18N itself (kxFind, findPrevious, findNext, findClose), so the check follows the
// dictionary. Run: electron scripts/find-bar-language-runtime.js
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-find-language-'));
for(const key of ['userData','sessionData','downloads']){const dir=path.join(profile,key);fs.mkdirSync(dir);app.setPath(key,dir)}
app.setAppLogsPath(path.join(profile,'logs'));app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(app.getPath('userData'),'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const clip=require('../electron/clipboard-ipc.js'),registerClipboard=clip.registerClipboardIpc;
clip.registerClipboardIpc=opts=>registerClipboard({...opts,clipboard:{readText:async()=>'',writeText:async()=>{}}});
require('../electron/main.js');
const PAGE='<!doctype html><meta charset=utf-8><title>Find</title><body style="font:20px sans-serif">'+
 '<p>kiwi one</p><p>a kiwi two</p><p>last kiwi three</p></body>';
let win,server,page;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(fn,ms=4000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return true}catch{}await pause(50)}return false}
const check=(ok,msg)=>{if(ok){passed++;console.log('ok   '+msg)}else{failures.push(msg);console.log('FAIL '+msg)}};
const deadline=setTimeout(()=>{console.error('FAIL find bar language deadline');app.exit(1)},120000);
// Everything the bar shows or names, read in the shell.
const STATE=`(()=>{const bar=document.getElementById('kinanFindBar'),input=document.getElementById('kinanFindInput'),
 count=document.getElementById('kinanFindCount'),b=a=>bar&&bar.querySelector('[data-find="'+a+'"]');
 if(window.__findBar===undefined)window.__findBar=bar;
 return {exists:!!bar,same:!!bar&&window.__findBar===bar,open:!!bar&&!bar.hidden,lang:document.documentElement.lang,
  placeholder:input&&input.placeholder,aria:input&&input.getAttribute('aria-label'),value:input&&input.value,
  count:count&&count.textContent,focused:!!input&&document.activeElement===input&&document.hasFocus(),
  start:input&&input.selectionStart,end:input&&input.selectionEnd,
  prev:[b('prev')?.title,b('prev')?.getAttribute('aria-label')],next:[b('next')?.title,b('next')?.getAttribute('aria-label')],
  close:[b('close')?.title,b('close')?.getAttribute('aria-label')]}})()`;
const words=lang=>js(`(()=>{const t=k=>KINAN_I18N.t(${JSON.stringify(lang)},k);return {find:t('kxFind'),prev:t('findPrevious'),next:t('findNext'),close:t('findClose')}})()`);
function labelsAre(s,w,lang,when){
 check(s.lang===lang,when+': the shell is '+lang+' ('+s.lang+')');
 check(s.placeholder===w.find&&s.aria===w.find,when+': input placeholder and name are «'+w.find+'» (got «'+s.placeholder+'» / «'+s.aria+'»)');
 for(const k of ['prev','next','close'])
  check(s[k][0]===w[k]&&s[k][1]===w[k],when+': '+k+' button tip and name are «'+w[k]+'» (got «'+s[k][0]+'» / «'+s[k][1]+'»)');
}
const setLanguage=code=>js(`(()=>{setLanguage(${JSON.stringify(code)});return 1})()`);
(async()=>{try{
 server=http.createServer((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(PAGE)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until(async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"&&!!window.KINAN_FIND')},30000);
 win.setBounds({x:0,y:0,width:1200,height:800});await pause(400);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
 await setLanguage('ar');await pause(400);
 const url='http://127.0.0.1:'+server.address().port+'/';
 await js('kinan.newTab('+JSON.stringify(url)+');1');
 await until(()=>{page=webContents.getAllWebContents().find(w=>w.getURL()===url);return page&&!page.isLoading()},10000);await pause(600);
 const ar=await words('ar'),en=await words('en');
 check(ar.find!==en.find&&ar.prev!==en.prev&&ar.next!==en.next&&ar.close!==en.close,'the dictionary has different Arabic and English words for the bar');

 // 1. Ctrl+F in the page, type the query.
 win.focus();page.focus();await until(()=>page.isFocused(),2000);
 page.sendInputEvent({type:'keyDown',keyCode:'F',modifiers:['control']});page.sendInputEvent({type:'keyUp',keyCode:'F',modifiers:['control']});
 let opened=await until(async()=>(await js(STATE)).open,3000);
 if(!opened){console.log('INFO Ctrl+F did not reach the shell here; opening through KINAN_FIND.open()');await js('KINAN_FIND.open();1');opened=await until(async()=>(await js(STATE)).open,3000)}
 check(opened,'the find bar opens (shortcut or explicit fixture fallback)');
 await until(async()=>(await js(STATE)).focused,3000);
 win.webContents.insertText('kiwi');
 check(await until(async()=>/^\d+\/3$/.test((await js(STATE)).count),5000),'typing «kiwi» finds 3 matches ('+(await js(STATE)).count+')');
 // Move to the second match, so the count is not just the first one.
 await js("document.getElementById('kinanFindInput').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));1");
 await until(async()=>(await js(STATE)).count==='2/3',3000);
 await js("(()=>{const i=document.getElementById('kinanFindInput');i.focus();i.setSelectionRange(1,3);return 1})()");
 let before=await js(STATE);
 check(before.count==='2/3'&&before.focused&&before.start===1&&before.end===3,'before the switch: count 2/3, input focused, selection 1–3 ('+JSON.stringify([before.count,before.focused,before.start,before.end])+')');
 labelsAre(before,ar,'ar','open in Arabic');

 // 2 and 3. Switch with the bar open, both ways.
 for(const [lang,w] of [['en',en],['ar',ar]]){
  await setLanguage(lang);await pause(500);
  const s=await js(STATE),when='open bar, switched to '+lang;
  labelsAre(s,w,lang,when);
  check(s.open&&s.same,when+': the bar stays open and is the same element (not rebuilt)');
  check(s.value==='kiwi',when+': the query is kept ('+s.value+')');
  check(s.count===before.count,when+': the count is kept ('+s.count+')');
  check(s.focused&&s.start===1&&s.end===3,when+': the input keeps focus and selection 1–3 ('+JSON.stringify([s.focused,s.start,s.end])+')');
  // The search still works after the switch: next goes to 3/3.
  if(lang==='en'){await js("document.querySelector('#kinanFindBar [data-find=\"next\"]').click();1");
   check(await until(async()=>(await js(STATE)).count==='3/3',3000),when+': next still moves on (3/3)');
   await js("(()=>{const i=document.getElementById('kinanFindInput');i.focus();i.setSelectionRange(1,3);return 1})()");before=await js(STATE)}
 }

 // 4. Closed bar: switch, then open again.
 for(const [lang,w] of [['en',en],['ar',ar]]){
  await js('KINAN_FIND.close();1');await until(async()=>!(await js(STATE)).open,2000);
  await setLanguage(lang);await pause(400);
  await js('KINAN_FIND.open();1');await until(async()=>(await js(STATE)).open,3000);await pause(200);
  const s=await js(STATE);
  check(s.open,'closed bar, switched to '+lang+': it opens again');
  labelsAre(s,w,lang,'closed bar, switched to '+lang+', reopened');
 }

 // 5. The language changed in another KINAN window reaches this one through kinan:language-changed → syncLanguage()
 // (app-boot.js); the open bar follows that path too and keeps its query and focus.
 await js("(()=>{const i=document.getElementById('kinanFindInput');i.focus();i.setSelectionRange(0,2);return 1})()");
 await js('(()=>{syncLanguage("en");return 1})()');await pause(400);
 {const s=await js(STATE),when='open bar, local invocation of the cross-window language handler';
  labelsAre(s,en,'en',when);
  check(s.open&&s.same&&s.value==='kiwi'&&s.focused&&s.start===0&&s.end===2,when+': open, same bar, query, focus and selection 0–2 kept ('+JSON.stringify([s.open,s.same,s.value,s.focused,s.start,s.end])+')')}

 console.log(`find bar language: ${passed} passed, ${failures.length} failed`);
 clearTimeout(deadline);server.close();app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
