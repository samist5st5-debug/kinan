'use strict';
// Live checks for the UI audit of 2026-12-06 (branch hark/audit-ui), in Arabic and English, on the real shell.
// Each item is its own step (run one with --only=item1 or KINAN_AUDIT_ONLY=item1). Run: npm run check:audit-ui
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-audit-ui-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const only=(process.argv.find(a=>a.startsWith('--only='))||'').slice(7)||process.env.KINAN_AUDIT_ONLY||'';
const STEPS=[];
// The translation offer main would give for a page (electron/translation/translate-hint.js), set by a step.
let fakeTranslateHint=null;
// The tip view's answers (electron/hint-view.js) when a step drives them: a function of the call, else main's own.
let fakeHintView=null;
const step=(name,fn)=>STEPS.push({name,fn});
const hidden=id=>js('!document.getElementById('+JSON.stringify(id)+')||document.getElementById('+JSON.stringify(id)+').hidden');

// Item 1: «مظهر الموقع» and the translate surfaces never show together: opening one closes the other.
step('item1',async lang=>{
 const hint=`translateHintState={name:'English',lang:'en',installed:true,tabId:browser.activeId,url:'https://example.org/'};renderTranslateHint();1`;
 const openTp=`document.getElementById('translateButton').hidden=false;openTranslatePopover().then(()=>1)`;
 await js(openTp);await until('translate popover open',async()=>!(await hidden('translatePopover')));
 await js('window.KINAN_SITE_DARK.open();1');await until('site appearance open',async()=>!(await hidden('siteDarkPopover')));
 assert(await hidden('translatePopover'),lang+': site appearance opened over the translate popover');
 await js('window.KINAN_SITE_DARK.close();1');
 await js(hint);await until('translate hint shown',async()=>!(await hidden('translateHint')));
 await js('window.KINAN_SITE_DARK.open();1');await until('site appearance open',async()=>!(await hidden('siteDarkPopover')));
 assert(await hidden('translateHint'),lang+': site appearance opened over the translate hint');
 await js(openTp);await until('translate popover open',async()=>!(await hidden('translatePopover')));
 assert(await hidden('siteDarkPopover'),lang+': the translate popover opened over site appearance');
 await js('closeTranslatePopover();window.KINAN_SITE_DARK.close();1');
});

// Item 3: a page in another language no longer opens the translate offer over the page by itself: the translate button
// in the address field gets a small mark instead (nothing covers the page, no overlay), a press on it opens the offer,
// and «not now» keeps the mark away for that site.
step('item3',async lang=>{
 const host=lang+'-audit.example.org',url='https://'+host+'/page';
 fakeTranslateHint={tabId:await js('browser.activeId'),lang:'en',name:'English',installed:true,mb:20,url};
 await js(`window.__realCurrent=window.__realCurrent||current;
  window.current=()=>({...__realCurrent(),url:${JSON.stringify(url)},loading:false});
  translateNeed.set(browser.activeId,{url:${JSON.stringify(url)},need:true});syncTranslateButton();translateHintKey='';checkTranslateHint();1`);
 await pause(1100);
 assert(await hidden('translateHint'),lang+': the translate offer opened over the page by itself');
 assert(await js(`document.getElementById('translateButton').classList.contains('kx-translate-offer')&&!document.getElementById('translateButton').hidden`),lang+': the translate button carries the offer mark');
 assert(!(await js('hasOpenOverlay()')),lang+': the offer mark raises nothing over the page');
 await js(`document.getElementById('translateButton').click();1`);
 await until(lang+': a press on the marked button opens the offer',async()=>!(await hidden('translateHint')));
 await js(`document.querySelector('[data-translate-hint="later"]').click();1`);
 assert(await hidden('translateHint'),lang+': «not now» closes the offer');
 assert(!(await js(`document.getElementById('translateButton').classList.contains('kx-translate-offer')`)),lang+': «not now» removes the mark');
 await js(`translateHintKey='';checkTranslateHint();1`);await pause(1000);
 assert(!(await js(`document.getElementById('translateButton').classList.contains('kx-translate-offer')`)),lang+': the site stays dismissed');
 await js(`window.current=__realCurrent;translateNeed.clear();translateHintKey='';1`);fakeTranslateHint=null;await js(`syncTranslateButton();closeTranslatePopover();hideTranslateHint();1`);
});

// Item 5: a submenu's arrow points the way its panel really opens. In Arabic the main menu (☰) stands at the window's
// left edge, so its submenu has no room on the left and opens on the right: the arrow said left.
step('item5',async lang=>{
 const center=sel=>js('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()');
 const click=p=>{win.webContents.sendInputEvent({type:'mouseDown',x:p.x,y:p.y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x:p.x,y:p.y,button:'left',clickCount:1})};
 click(await center('#mainmenu'));await until('main menu',async()=>!(await hidden('menu')));await pause(300);
 win.webContents.sendInputEvent({type:'mouseMove',...await center('#menu .kx-cascade-trigger')});
 await until('submenu',async()=>!(await hidden('kxSubmenu')));await pause(300);
 const g=JSON.parse(await js(`(()=>{const m=document.getElementById('menu').getBoundingClientRect(),p=document.getElementById('kxSubmenu').getBoundingClientRect(),a=document.querySelector('#menu .kx-cascade-trigger .kx-cascade-arrow svg');
  const box=a.getBoundingClientRect(),t=new DOMMatrix(getComputedStyle(a).transform==='none'?undefined:getComputedStyle(a).transform);return JSON.stringify({opensRight:p.left>=m.right-1,opensLeft:p.right<=m.left+1,arrowRight:t.a>0})})()`));
 assert(g.opensRight||g.opensLeft,lang+': the submenu is beside the menu '+JSON.stringify(g));
 assert.equal(g.arrowRight,g.opensRight,lang+': the arrow points where the submenu opened '+JSON.stringify(g));
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await js('hideMenu();1');await pause(200);
});

// Item 7: every «?» in Settings › Performance sits right after the words of its setting (a select row's bare label put
// it in the middle of the row, far from the text).
step('item7',async lang=>{
 await js(`settingsPanel('performance');1`);
 await until('performance settings',()=>js(`!!document.querySelector('#settingsView [data-kx-performance="restoreTabLimit"]')&&document.querySelectorAll('#settingsView .k-hint').length>0`));await pause(500);
 const gaps=JSON.parse(await js(`(()=>{const out=[],rtl=document.documentElement.dir!=='ltr';
  for(const mark of document.querySelectorAll('#settingsView .k-hint')){const row=mark.closest('.kx-select,.kx-toggle');if(!row||!row.closest('#settingsView')||!mark.getClientRects().length)continue;
   const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.textContent.trim()&&!n.parentElement.closest('select,option,textarea,.k-hint,.kx-switch')?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT});
   const node=walker.nextNode();if(!node)continue;const r=document.createRange();r.selectNodeContents(node);const t=r.getBoundingClientRect(),m=mark.getBoundingClientRect();
   out.push({text:node.textContent.trim().slice(0,30),gap:Math.round(rtl?t.left-m.right:m.left-t.right)})}return JSON.stringify(out)})()`));
 assert(gaps.length>=3,lang+': the performance «?» marks were found '+JSON.stringify(gaps));
 for(const g of gaps)assert(g.gap>=0&&g.gap<=12,lang+': «?» right after «'+g.text+'» (gap '+g.gap+'px)');
 await js(`kinan.state().then(s=>{const t=s.tabs.find(x=>x.url==='kinan://settings');return t?kinan.closeTab(t.id):0}).then(()=>1)`);await pause(300);
});

// Item 8c: the page menu's class (.kx-themed-menu) never outlives its menu: not on #tabContext after any close (even one
// that hid it directly) and not on the submenu panel, which copied it and kept it.
step('item8c',async lang=>{
 const items=`[{id:'1',label:t('reload'),enabled:true,accel:'Ctrl+R'},{id:'2',label:t('ctxPageMedia'),enabled:true,submenu:[{id:'3',label:t('ctxCopyLink'),enabled:true},{id:'4',label:t('back'),enabled:true}]}]`;
 await js(`showThemedContext({seq:0,x:400,y:300,items:${items}});1`);
 await until('themed menu',async()=>!(await hidden('tabContext')));
 await js(`window.KINAN_SUBMENU.open(document.querySelector('#tabContext .kx-cascade-trigger'));1`);
 await until('submenu',async()=>!(await hidden('kxSubmenu')));
 await js(`closeTabContext();1`);await pause(100);
 const cls=()=>js(`JSON.stringify([document.getElementById('tabContext').className,document.getElementById('kxSubmenu')?.className||''])`);
 assert(!/kx-themed-menu/.test(await cls()),lang+': the page menu class outlived its menu '+await cls());
 await js(`showThemedContext({seq:0,x:400,y:300,items:${items}});document.getElementById('tabContext').hidden=true;showTabStripContext(400,300);1`);
 assert(!/kx-themed-menu/.test(await js(`document.getElementById('tabContext').className`)),lang+': the tab strip menu wears the page menu class');
 await js(`closeTabContext();1`);
});

// Item 8d: one tip on screen. An answer from the tip view for an older tip (here a refusal arriving late) used to make
// the shell draw the current tip itself while the tip view showed it too: two tips.
step('item8d',async lang=>{
 const calls=[];let release=null;
 fakeHintView=data=>{if(!data)return true;calls.push(data.lines.join('|'));
  if(calls.length===1)return new Promise(r=>{release=()=>r(false)});return true};
 const targets=JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#browserChrome .navigation button[id]')].filter(b=>b.getClientRects().length&&(b.dataset.kTip||b.title)).slice(0,2).map(b=>'#'+b.id))`));
 assert(targets.length===2&&targets.every(id=>id.length>1),lang+': two toolbar controls with tips '+JSON.stringify(targets));
 const over=id=>js(`document.querySelector(${JSON.stringify(targets[0])}).dispatchEvent(new PointerEvent('pointerout',{bubbles:true,relatedTarget:document.querySelector(${JSON.stringify(id)})}));document.querySelector(${JSON.stringify(id)}).dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));1`);
 await js(`document.querySelector(${JSON.stringify(targets[0])}).dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));1`);
 await until(lang+': the first tip asks the tip view',()=>calls.length>=1,3000);
 await over(targets[1]);await until(lang+': the second tip asks the tip view',()=>calls.length>=2,3000);await pause(150);
 release();await pause(300);
 const state=JSON.parse(await js(`(()=>{const t=document.getElementById('kHintTip');return JSON.stringify({remote:t.classList.contains('k-hint-tip-remote'),raised:t.dataset.beside==='1',shown:!t.hidden})})()`));
 assert(state.shown&&state.remote&&!state.raised,lang+': the late answer for the old tip made the shell draw the tip as well '+JSON.stringify(state));
 fakeHintView=null;await js(`window.KINAN_HINT.hide(0);1`);await pause(200);
});

const deadline=setTimeout(()=>{console.error('FAIL audit-ui deadline');app.exit(1)},240000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 {const {ipcMain}=require('electron');ipcMain.removeHandler('kinan:translate-hint');ipcMain.handle('kinan:translate-hint',()=>fakeTranslateHint)}
 {const {ipcMain}=require('electron');const own=ipcMain._invokeHandlers?.get?.('kinan:hint-view');
  if(own){ipcMain.removeHandler('kinan:hint-view');ipcMain.handle('kinan:hint-view',(e,...a)=>fakeHintView?fakeHintView(a[0]):own(e,...a))}}
 const run=STEPS.filter(s=>!only||only.split(',').includes(s.name));
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(200);
  for(const s of run){await s.fn(lang);console.log('  ok '+s.name+' '+lang)}
 }
 clearTimeout(deadline);console.log('PASS audit-ui runtime: '+run.map(s=>s.name).join(', '));app.exit(0);
}catch(error){console.error('FAIL audit-ui runtime',error);app.exit(1)}})();
