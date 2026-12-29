'use strict';
// Owner 2026-12-09 (real Windows): a press on a toolbar icon that opens a popup (the Downloads list «التنزيلات الأخيرة»)
// moved the focus into it (UI audit B6) and that focus alone showed the tip of the first button inside it («مسح التنزيلات
// المنتهية», the trash button) at once, with the pointer nowhere near it. A tip shows on focus only for keyboard focus
// (Tab, arrows): focus moved by opening a popup with the mouse shows nothing; hover tips are unchanged; Tab still shows tips.
// Real mouse and keyboard input over a website, Arabic and English: the Downloads list and the extensions popup (both
// take the focus when opened), opened by a click: no tip in the shell and none in the tip view; then Tab shows the tip of
// the focused control.
// Run: npm run check:tip-focus
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tip-focus-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
// The hidden test window must keep delivering focus and animation frames on Windows.
for(const flag of ['disable-renderer-backgrounding','disable-backgrounding-occluded-windows','disable-background-timer-throttling'])app.commandLine.appendSwitch(flag);
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
// With no downloads only Close has a tip and Tab can leave the panel before the next tip.
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',
 downloads:[{id:'fixture',filename:'fixture.txt',status:'completed',total:12,received:12,at:Date.now(),url:'https://fixture.invalid/file.txt',path:path.join(profile,'fixture.txt')}]}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Page</title><body style="margin:0;background:#eee;height:100vh">')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL tip focus deadline');app.exit(1)},110000);
const tipView=()=>win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&/\/ui\/hint-view\.html$/.test(v.webContents.getURL()));
// A tip anywhere: the shell's own (#kHintTip shown) or the tip view on screen (more than its parked corner pixel).
async function tipShown(){
 const shell=await js(`(()=>{const t=document.getElementById('kHintTip');return !!t&&!t.hidden&&t.classList.contains('k-hint-tip-on')?t.textContent:''})()`);
 const v=tipView();let view=false;
 if(v&&v.getVisible?.()!==false){const b=v.getBounds(),[W,H]=win.getContentSize();view=Math.min(W,b.x+b.width)-Math.max(0,b.x)>=2&&Math.min(H,b.y+b.height)-Math.max(0,b.y)>=2}
 if(shell)return shell;
 if(!view)return '';
 return (await v.webContents.executeJavaScript('document.getElementById("tip")?.textContent'))||'(tip view)';
}
const click=async p=>{win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});await pause(30);
 win.webContents.sendInputEvent({type:'mouseDown',x:p.x,y:p.y,button:'left',clickCount:1});await pause(20);win.webContents.sendInputEvent({type:'mouseUp',x:p.x,y:p.y,button:'left',clickCount:1})};
const key=async(code,modifiers=[])=>{win.webContents.sendInputEvent({type:'keyDown',keyCode:code,modifiers});win.webContents.sendInputEvent({type:'keyUp',keyCode:code,modifiers})};
async function stableFocus(panel,previous=-1){
 let last=-1,focus;
 await until(panel+' stable focus after '+previous,async()=>{
  const current=await js(`(()=>{const p=document.getElementById(${JSON.stringify(panel)}),a=document.activeElement;
   if(!document.hasFocus()||!p?.contains(a)||!a.getClientRects().length)return null;
   const tip=a.closest('[data-k-tip],[data-k-hint]');
   return {index:[...p.querySelectorAll('*')].indexOf(a),text:a.matches('input,textarea')?'':tip?.dataset.kTip||tip?.dataset.kHint||''};
  })()`);
  const ready=current&&current.index>=0&&current.index!==previous&&current.index===last;
  last=current?.index??-1;focus=current;return ready;
 },3000);
 return focus;
}
async function tabTip(panel,from,backward){
 for(let n=0;n<6;n++){
  await key('Tab',backward?['shift']:[]);
  const focus=await stableFocus(panel,from.index);
  if(focus.text){
   await until(panel+(backward?' Shift+Tab':' Tab')+' tip at '+focus.index,async()=>(await tipShown())===focus.text,2000);
   return focus;
  }
  from=focus;
 }
 throw Error(panel+' no tipped keyboard control');
}
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:820});await pause(600);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=true;for(const id of ["downloads","extensions"])if(!pref.toolbarItems.includes(id))pref.toolbarItems.push(id);save();kex.refresh();renderBrowser();overlay();true');
 await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'http://127.0.0.1:${server.address().port}/'))`);
 await until('page',()=>js('browser.tabs[0].title==="Page"'));
 win.focus();win.webContents.focus();
 const failures=[];
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(500);
  for(const [name,button,panel,close] of [
   ['downloads','downloadsToolbar','downloadsPopover','closeDownloadsPopover()'],
   ['extensions','addons','addonsLauncher','closeAddonsLauncher()']]){
   const at=await js(`(()=>{const r=document.getElementById(${JSON.stringify(button)})?.getBoundingClientRect();return r&&r.width?{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}:null})()`);
   if(!at){failures.push(lang+' '+name+': button '+button+' not on the toolbar');continue}
   win.focus();win.webContents.focus();
   await until('shell focused',async()=>win.isFocused()&&win.webContents.isFocused()&&await js('document.hasFocus()'));
   await click(at);
   try{
   const initial=await stableFocus(panel);
   // The pointer rests on the button that opened the popup, as a person's does (its own tip stays off: it was pressed and
   // its popup is open).
   const focused=await js(`(()=>{const a=document.activeElement;const h=a&&a.closest&&a.closest('[data-k-tip],[title]');return a?(a.id||a.className||a.tagName)+' tip='+(h?(h.dataset.kTip||h.title):''):''})()`);
   for(let i=0;i<12;i++){await pause(60);const s=await tipShown();if(s){failures.push(lang+' '+name+': a tip shows after opening by click, with no hover ('+s+'; focus on '+focused+')');break}}
   const forward=await tabTip(panel,initial,false);
   const back=await tabTip(panel,forward,true);
   assert.equal(back.index,initial.index,'Shift+Tab returns to the initial control');
   await key('Escape');
   await until(panel+' Esc closes the popup and hides tips',async()=>await js('document.getElementById('+JSON.stringify(panel)+').hidden')&&!await tipShown(),2500);
   console.log('OK tip focus '+lang+' '+name+' Tab '+forward.index+' Shift+Tab '+back.index+' Esc');
   }catch(error){failures.push(lang+' '+name+': '+error.message)}
   finally{await js(close+';1');await pause(500)}
  }
 }
 for(const f of failures)console.log("FAIL "+f);
 assert.deepEqual(failures,[]);
 console.log('PASS tip focus runtime: popups opened by the mouse show no tip on the focus they take; Tab and Shift+Tab show the focused tip and Escape dismisses it.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL tip focus:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
