'use strict';
// Live checks for the UX audit fixes of 2026-12-11 (branch hark/ux-audit-fixes), in Arabic and English, on the real shell.
// Each item is its own step (run one with --only=item1 or KINAN_UX_ONLY=item1). Run: npm run check:ux-fixes
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-ux-fixes-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,SITE='';
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const only=(process.argv.find(a=>a.startsWith('--only='))||'').slice(7)||process.env.KINAN_UX_ONLY||'';
const STEPS=[];const step=(name,fn)=>STEPS.push({name,fn});
async function size(w,h){
 if(win.isMaximized())win.unmaximize();
 win.setSize(w,h);
 try{await until('window '+w+'x'+h,()=>{const b=win.getBounds();return Math.abs(b.width-w)<=3&&Math.abs(b.height-h)<=3},5000)}
 catch(e){throw Error(e.message+' native='+JSON.stringify(win.getBounds())+' content='+JSON.stringify(win.getContentBounds())+' css='+JSON.stringify(await js('({w:innerWidth,h:innerHeight,dpr:devicePixelRatio})')))}
 await pause(300)
}
const closeAll='(()=>{try{closeAllPopups(true)}catch{};try{hideMenu()}catch{};try{if(activeModal)closeDialog()}catch{};return 1})()';

// Item 1: the main menu fits the window: at 1440x900 every item (Exit too) shows without scrolling; at 1024x700 it stays
// inside the window and scrolls with a thin themed bar. The zoom row's icons sit in the middle of their buttons.
step('item1',async lang=>{
 for(const [w,h,fits] of [[1440,900,true],[1024,700,false]]){
  await size(w,h);await js(closeAll);await js('kex.openMenu();1');await until('menu open',()=>js(`!$('menu').hidden`));await pause(250);
  const m=JSON.parse(await js(`(()=>{const m=$('menu'),r=m.getBoundingClientRect(),exit=m.querySelector('[data-kx-menu="exit"]').getBoundingClientRect();
   const zoom=[...m.querySelectorAll('.kx-zoom button')].map(b=>{const a=b.getBoundingClientRect(),s=b.querySelector('svg').getBoundingClientRect();return +((s.top+s.height/2)-(a.top+a.height/2)).toFixed(2)});
   const cs=getComputedStyle(m);return JSON.stringify({bottom:r.bottom,ih:innerHeight,sh:m.scrollHeight,ch:m.clientHeight,exitBottom:exit.bottom,
    bar:m.offsetWidth-m.clientWidth-parseFloat(cs.borderLeftWidth)-parseFloat(cs.borderRightWidth),zoom})})()`));
  assert(m.bottom<=m.ih-4,lang+' '+w+'x'+h+': the menu runs past the window '+JSON.stringify(m));
  if(fits){
   assert(m.sh<=m.ch+1,lang+' '+w+'x'+h+': the menu has to scroll at this height '+JSON.stringify(m));
   assert(m.exitBottom<=m.bottom,lang+' '+w+'x'+h+': Exit is cut off '+JSON.stringify(m));
   // Browser CSS pixels are fractional under Windows zoom; a rounding residue of 1px is not a scrollbar.
   assert(Math.abs(m.bar)<=1,lang+': a scroll bar shows when nothing scrolls: '+JSON.stringify(m));
  }else{
   assert(m.sh>m.ch,lang+': expected the 700px window to need scrolling');
   assert(m.bar>1&&m.bar<=7,lang+' '+w+'x'+h+': the scroll bar is not the thin one ('+m.bar+'px)');
  }
  assert(m.zoom.length===3&&m.zoom.every(d=>Math.abs(d)<=0.5),lang+': the zoom row icons sit off centre '+JSON.stringify(m.zoom));
  await js(closeAll);
 }
 await size(1440,900);
});

// Item 2: one tab search. The command (command bar, shortcut, main menu) opened a side drawer while the toolbar button opened the
// compact popup at the button; both open the popup now, at the button, and the row names its address in its tip.
step('item2',async lang=>{
 // Seed the address assertion even when this case runs alone on a fresh Home-only profile.
 const target=SITE+'/tab-search-'+lang;
 await js('navigate('+JSON.stringify(target)+')');
 await until(lang+': fixture tab URL',()=>js('browser.tabs.some(tab=>tab.url==='+JSON.stringify(target)+')'));
 for(const how of [`runCommand('tabSearch')`,`kex.openMenu();document.querySelector('#menu [data-kx-menu="tab-search"]').click()`,`$('tabSearchButton').click()`]){
  await js(closeAll);await pause(150);await js(how+';1');await pause(400);
  const s=JSON.parse(await js(`(()=>{const m=$('tabOverflowMenu'),r=m.getBoundingClientRect(),b=$('tabSearchButton').getBoundingClientRect();
   return JSON.stringify({open:!m.hidden,dialog:!!document.querySelector('#dialogRoot .tab-search, #dialogRoot #tabSearchResults')||!!(typeof activeModal!=='undefined'&&activeModal&&document.getElementById('tabSearchResults')),
    focus:document.activeElement?.id,near:r.top>=b.bottom-2&&r.top<=b.bottom+24&&Math.min(Math.abs(r.left-b.left),Math.abs(r.right-b.right))<=Math.max(40,r.width),
    tip:[...m.querySelectorAll('[data-overflow-tab]')].map(b=>b.title).join(' ')})})()`));
  assert(s.open&&!s.dialog,lang+': '+how+' did not open the tab search popup '+JSON.stringify(s));
  assert(s.near,lang+': '+how+': the popup is not at the tab search button '+JSON.stringify(s));
  assert.equal(s.focus,'tabSearchInput',lang+': '+how+': the search field has the focus');
  assert(s.tip.includes(target)&&!s.tip.includes('kinan://'),lang+': the row tip names the fixture address '+JSON.stringify(s.tip));
 }
 await js(closeAll);
});

step('item2closed',async lang=>{
 const target=SITE+'/recently-closed-'+lang;
 await size(1024,700);
 await js('kinan.newTab('+JSON.stringify(target)+')');
 const getTab='browser.tabs.find(t=>t.url==='+JSON.stringify(target)+')?.id';
 await until(lang+' fixture opened',()=>js(getTab));
 const id=await js(getTab);
 await js('kinan.closeTab('+JSON.stringify(id)+')');
 await until(lang+' fixture closed',()=>js('(browser.closedTabs||[]).some(t=>t.url==='+JSON.stringify(target)+')'));
 await js(closeAll);
 win.focus();win.webContents.focus();
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:['control','shift']});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:['control','shift']});
 await until(lang+' actual Ctrl+Shift+A opens search',()=>js('!$("tabOverflowMenu").hidden&&document.activeElement?.id==="tabSearchInput"'));
 const row='[...document.querySelectorAll("[data-overflow-closed]")].find(r=>r.title.includes('+JSON.stringify(target)+'))';
 await js('('+row+')?.click()');
 await until(lang+' recently closed page reopened',()=>js(getTab));
 assert.equal(await js('!!$("tabOverflowMenu").hidden'),true,'tab search closed after restore');
 await size(1440,900);
});

// Item 3: an entry whose two parts (a split pair) have the same name shows it once, not «X | X».
step('item3',async lang=>{
 const name=await js(`tabSearchName({splitPair:[{id:91,title:'تعذّر فتح الصفحة',url:'https://a.example/'},{id:92,title:'تعذّر فتح الصفحة',url:'https://b.example/'}]})`);
 assert.equal(name,'تعذّر فتح الصفحة',lang+': equal halves are named once');
 const two=await js(`tabSearchName({splitPair:[{id:91,title:'أ',url:'https://a.example/'},{id:92,title:'ب',url:'https://b.example/'}]})`);
 assert.equal(two,'أ | ب',lang+': different halves keep both names');
});

// Item 4: the site info card (the lock) of a tab whose page failed to load said «الاتصال آمن» with a lock; it says the page
// did not load, with a neutral icon, and keeps the secure wording for a page that did load.
step('item4',async lang=>{
 await js(closeAll);await js(`navigate('https://unreachable.example/')`);
 await until(lang+': the page fails',()=>js(`!!browser.tabs.find(t=>t.id===browser.activeId)?.loadFailed`),20000);await pause(300);
 await js('openSiteInfo();1');await until('site info',()=>js(`!$('siteInfoPopover').hidden`));
 const s=JSON.parse(await js(`(()=>{const st=document.querySelector('#siteInfoPopover .site-info-status');return JSON.stringify({cls:st.className,text:st.querySelector('b').textContent,icon:st.querySelector('svg')?.getAttribute('data-icon')||st.querySelector('svg')?.outerHTML.slice(0,80)})})()`));
 assert(!/is-secure/.test(s.cls)&&s.text!==await js(`t('siteInfoSecure')`),lang+': a failed page is called secure '+JSON.stringify(s));
 assert.equal(s.text,await js(`t('siteInfoNotLoaded')`),lang+': the failed page says it did not load');
 await js(closeAll);
});

// Item 6: an empty list shows one empty state (icon, title, helper line: the .pw-empty card) and no button with nothing to act on:
// no «مسح التنزيلات المنتهية», «حذف المحدد», «تحديد جميع النتائج», «مسح الكل» or «تصدير» over an empty list.
const shown=sel=>`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return !!e&&e.getClientRects().length>0&&!e.closest('[hidden]')})()`;
const emptyCard=scope=>`(()=>{const e=document.querySelector(${JSON.stringify(scope)}+' .pw-empty');return !!e&&e.getClientRects().length>0&&!!e.querySelector('.pw-empty-icon svg')&&!!e.querySelector('strong')?.textContent.trim()})()`;
step('item6',async lang=>{
 const check=async(name,open,scope,gone,hint=true)=>{
  await js(closeAll);await pause(150);await js(open+';1');await pause(900);
  assert(await js(emptyCard(scope)),lang+': '+name+': no empty state card (icon + title)');
  if(hint)assert(await js(`!!document.querySelector(${JSON.stringify(scope)}+' .pw-empty p')?.textContent.trim()`),lang+': '+name+': the empty state has no helper line');
  for(const sel of gone)assert(!(await js(shown(sel))),lang+': '+name+': '+sel+' shows over an empty list');
 };
 await check('downloads','downloadManager()','#dialogRoot',['[data-downloads-clear]']);
 await check('sessions','sessionsManager()','#dialogRoot',[]);
 await check('notes','notesManager()','#dialogRoot',['[data-notes-export]']);
 await check('clipboard','openClipboardPanel()','#clipboardPanel',['[data-clipboard-clear-all]']);
 // History: a search that matches nothing (the profile may hold a visit from an earlier step).
 await js(closeAll);await js('historyManager();1');await pause(500);
 await js(`(()=>{const s=$('historySearch');s.value='zzqqxx-nothing';s.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);await pause(1200);
 assert(await js(emptyCard('#dialogRoot')),lang+': history: no empty state card');
 for(const sel of ['#historySelectAll','#historyDeleteSelected'])assert(!(await js(shown(sel))),lang+': history: '+sel+' shows over an empty list');
 await js(closeAll);
 // The bookmarks manager (kinan://bookmarks) with no bookmark.
 await js('openBookmarksExplorer();1');await until(lang+': bookmarks manager',()=>js(`!!document.querySelector('.bm-list')`),8000);await pause(600);
 assert(await js(emptyCard('.bm-list')),lang+': bookmarks: no empty state card');
 await js(`api.close?.(browser.activeId);1`).catch(()=>{});await pause(600);await js(closeAll);
});

// Item 7: Customize. (a) one selection control: every choice strip is the segmented track (font, corners and density were bordered
// chips or separate filled buttons); (b) the panel is as tall as its page (Bookmarks bar and Theme left two thirds empty), capped
// by the window; (c) «بحث الرئيسية» has the «الافتراضي» button of the other pages, and it works.
step('item7',async lang=>{
 await js(closeAll);
 for(const page of ['modes','layout','corners','tabs','sidebar','bookmarkbar','sidepanel','homesearch']){
  await js(`kex.openCustomize(${JSON.stringify(page)});1`);await pause(500);
  const odd=await js(`[...document.querySelectorAll('#customizeModal .kx-choices')].filter(c=>c.getClientRects().length&&c.querySelector('button')&&!c.classList.contains('kx-seg')&&!c.parentElement.classList.contains('kx-select')).map(c=>c.querySelector('button').getAttributeNames().find(a=>a.startsWith('data-'))).join(',')`);
  assert.equal(odd,'',lang+' '+page+': a choice strip that is not the segmented control');
 }
 for(const page of ['bookmarkbar','modes','corners']){
  await js(`kex.openCustomize(${JSON.stringify(page)});1`);await pause(600);
  const g=JSON.parse(await js(`(()=>{const m=document.querySelector('#customizeModal .modal').getBoundingClientRect(),b=document.querySelector('#customizeModal .kx-studio-body'),last=[...b.children].filter(c=>c.getClientRects().length).pop().getBoundingClientRect();
   return JSON.stringify({h:m.height,bottom:m.bottom,ih:innerHeight,gap:m.bottom-last.bottom,scroll:b.scrollHeight-b.clientHeight})})()`));
  assert(g.gap<=48,lang+' '+page+': the panel runs '+Math.round(g.gap)+'px past its content '+JSON.stringify(g));
  assert(g.bottom<=g.ih-4&&g.scroll<=1,lang+' '+page+': the panel must still hold its page '+JSON.stringify(g));
 }
 await js(`kex.openCustomize('layout');1`);await pause(400);
 const tall=JSON.parse(await js(`(()=>{const m=document.querySelector('#customizeModal .modal').getBoundingClientRect();return JSON.stringify({bottom:m.bottom,ih:innerHeight})})()`));
 assert(tall.bottom<=tall.ih-4,lang+': a long page stays inside the window '+JSON.stringify(tall));
 await js(`kex.openCustomize('homesearch');1`);await pause(500);
 assert(await js(`!!document.querySelector('#customizeModal [data-kx-studio-default="homesearch"]')`),lang+': «بحث الرئيسية» has no «الافتراضي» button');
 await js(`(()=>{const x=document.querySelector('#customizeModal [data-home-search], #customizeModal [data-hb-visible="search"]');if(x&&x.checked)x.click();return 1})()`);await pause(300);
 await js(`document.querySelector('#customizeModal [data-kx-studio-default="homesearch"]').click();1`);await pause(600);
 const after=JSON.parse(await js(`JSON.stringify({search:pref.home?.searchVisible,engine:browser.searchEngine||'google',undo:!!document.querySelector('#customizeModal [data-kx-studio-undo]')})`));
 assert(after.search===true&&after.engine==='google'&&after.undo,lang+': the default button resets the Home search '+JSON.stringify(after));
 await js(closeAll);await js(`document.querySelector('#customizeModal .kx-custom-close')?.click();1`);await pause(300);
});

// Item 8: names. «مظهر الموقع»'s three sliders show their names (السطوع, التباين, الدفء) in the row, in the row's own text style;
// #downloadAsk, #historySelectAll and the shared settings switch (the bookmarks bar one among them) carry an aria-label.
step('item8',async lang=>{
 await js(closeAll);await js(`navigate(${JSON.stringify(SITE+'/item8')})`);
 await until(lang+': site loaded',()=>js(`(browser.tabs.find(t=>t.id===browser.activeId)?.url||'').includes('/item8')&&!!browser.tabs.find(t=>t.id===browser.activeId)?.siteDark?.available`),20000);await pause(300);
 await js('KINAN_SITE_DARK.open();1');await until('site styles',()=>js(`!$('siteDarkPopover').hidden&&!!document.querySelector('[data-site-dark-row]')`));await pause(200);
 const rows=JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#siteDarkPopover [data-site-dark-row]')].map(r=>{const s=[...r.children].find(c=>c.tagName==='SPAN'&&!c.classList.contains('site-dark-icon'));const b=s&&s.getBoundingClientRect();
  return {key:r.dataset.siteDarkRow,text:s?s.textContent.trim():'',seen:!!b&&b.width>0,fs:s?parseFloat(getComputedStyle(s).fontSize):0,aria:r.querySelector('input[type=range]').getAttribute('aria-label'),
   clip:!!s&&s.scrollWidth>s.clientWidth+1,sl:r.querySelector('input[type=range]').getBoundingClientRect().width}}))`));
 const want=await js(`JSON.stringify([t('siteDarkBrightness'),t('siteDarkContrast'),t('siteDarkSepia')])`);
 assert.equal(JSON.stringify(rows.map(r=>r.text)),want,lang+': the sliders show no names '+JSON.stringify(rows));
 for(const r of rows){assert(r.seen&&r.fs>=11&&!r.clip&&r.sl>=120,lang+': '+r.key+' label '+JSON.stringify(r));assert.equal(r.aria,r.text,lang+': '+r.key+' keeps its accessible name')}
 // The three sliders start at the same place (the labels share one width).
 const starts=JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#siteDarkPopover [data-site-dark-row] input[type=range]')].map(i=>Math.round(i.getBoundingClientRect().right)))`));
 assert(new Set(starts).size===1,lang+': the sliders do not line up '+JSON.stringify(starts));
 await js(closeAll);await js('KINAN_SITE_DARK.open();1').catch(()=>{});await js(closeAll);
 await js('downloadManager();1');await pause(500);
 assert.equal(await js(`$('downloadAsk')?.getAttribute('aria-label')||''`),await js(`t('downloadChooseLocation')`),lang+': #downloadAsk has no aria-label');
 await js(closeAll);await js('historyManager();1');await pause(700);
 assert.equal(await js(`$('historySelectAll')?.getAttribute('aria-label')||''`),await js(`t('historySelectAll')`),lang+': #historySelectAll has no aria-label');
 await js(closeAll);await js(`kex.openCustomize('bookmarkbar');1`);await pause(500);
 assert.equal(await js(`document.querySelector('#customizeModal input[data-kx-pref="bookmarkBarVisible"]')?.getAttribute('aria-label')||''`),await js(`t('kxBookmarkBarShow')`),lang+': the bookmarks bar switch has no aria-label');
 assert.equal(await js(`[...document.querySelectorAll('input[data-kx-pref][role=switch]')].filter(i=>!i.getAttribute('aria-label')).length`),0,lang+': a settings switch without a name');
 await js(closeAll);await js(`document.querySelector('#customizeModal .kx-custom-close')?.click();1`);await pause(300);
});

// Item 9: the address bar offers «ابحث عن …» as its first row as soon as something is typed, even with an empty history and
// for text that looks like an address; the row searches with the person's engine (it does not open the address).
step('item9',async lang=>{
 await js(closeAll);
 const type=async text=>{await js(`(()=>{const a=$('address');a.focus();a.value=${JSON.stringify(text)};a.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);await pause(350)};
 for(const text of ['zzqqxx kinan','kin','example.com']){
  await type(text);
  const r=JSON.parse(await js(`(()=>{const box=$('addressSuggest'),row=box.querySelector('.address-suggest-row');return JSON.stringify({open:!box.hidden&&!!row,first:addressSuggestions[0]||null,text:row?row.textContent:'',icon:row?.querySelector('.address-suggest-icon svg')?1:0})})()`));
  assert(r.open&&r.first&&r.first.kind==='web',lang+': '+text+': no search row first '+JSON.stringify(r));
  assert(r.text.includes(text)&&r.text.includes(await js(`t('addressSearchFor').split('{0}')[0].trim()`)),lang+': '+text+': the row does not say «ابحث عن» '+JSON.stringify(r));
 }
 await type('example.com');
 await js(`document.querySelector('#addressSuggest .address-suggest-row').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));1`);
 await until(lang+': the row searches',()=>js(`/[?&]q=example\.com/.test(browser.tabs.find(t=>t.id===browser.activeId)?.url||'')`),8000);
 await js(closeAll);await js(`$('address').blur();1`);
});

// Item 10: the address field's right-click menu opens at the pointer (it took the OS cursor, which a synthetic or keyboard
// click does not move: the menu sat in the window's corner) and offers «لصق والانتقال», enabled only with text on the clipboard.
step('item10',async lang=>{
 const {clipboard}=require('electron');
 const menuAt=async()=>{
  await js(closeAll);await pause(150);
  const [x,y]=JSON.parse(await js(`(()=>{const r=$('address').getBoundingClientRect();return JSON.stringify([Math.round(r.left+r.width*0.3),Math.round(r.top+r.height/2)])})()`));
  win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'right',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'right',clickCount:1});
  win.webContents.sendInputEvent({type:'contextMenu',x,y,button:'right'});
  await until(lang+': the menu opens',()=>js(`!$('tabContext').hidden&&$('tabContext').classList.contains('kx-themed-menu')`),5000);await pause(250);
  const m=JSON.parse(await js(`(()=>{const r=$('tabContext').getBoundingClientRect();const go=[...$('tabContext').querySelectorAll('button')].find(b=>b.textContent.includes(t('ctxPasteAndGo')));return JSON.stringify({l:r.left,r:r.right,t:r.top,b:r.bottom,go:go?(go.disabled?'off':'on'):'none'})})()`));
  return {x,y,m};
 };
 await clipboard.writeText('example.org');
 const a=await menuAt();
 assert(Math.min(Math.abs(a.m.l-a.x),Math.abs(a.m.r-a.x))<=10&&Math.min(Math.abs(a.m.t-a.y),Math.abs(a.m.b-a.y))<=10,lang+': the menu is not at the pointer '+JSON.stringify(a));
 assert.equal(a.m.go,'on',lang+': «لصق والانتقال» is missing or off with text on the clipboard');
 await js(`[...$('tabContext').querySelectorAll('button')].find(b=>b.textContent.includes(t('ctxPasteAndGo'))).click();1`);
 await until(lang+': paste and go opens the address',()=>js(`(browser.tabs.find(t=>t.id===browser.activeId)?.url||'').includes('example.org')`),8000);
 await clipboard.clear();
 const b=await menuAt();
 assert.equal(b.m.go,'off',lang+': «لصق والانتقال» must be off with an empty clipboard');
 // The clipboard manager recorded the copied address: emptied again, so the next steps (item6's empty list) start clean.
 await js(closeAll);await js(`Promise.resolve(api.clipboardClear?.()).catch(()=>{}).then(()=>1)`);await pause(300);await js(`$('address').blur();1`);
});

// Windows test item 3 (owner 2026-12-11): select part of the address, right-click: the selection vanished and the field
// lost the keyboard (the menu took the focus and the field's blur put the page's address back). The field keeps its
// text, its selection and the focus while the menu is open; Copy copies that selection; Esc gives the field back as it was.
step('winfix3',async lang=>{
 const {clipboard}=require('electron');
 await js(closeAll);await js('navigate('+JSON.stringify(SITE+'/selection-'+lang)+')');
 await until(lang+': the site shows',()=>js(`(browser.tabs.find(t=>t.id===browser.activeId)?.url||'').includes('/selection-')`),8000);await pause(400);
 const FIELD=`JSON.stringify((()=>{const a=$('address');return{focus:document.activeElement===a,value:a.value,start:a.selectionStart,end:a.selectionEnd,sel:a.value.slice(a.selectionStart,a.selectionEnd),menu:!$('tabContext').hidden}})())`;
 const select=async()=>{await js(`(()=>{const a=$('address');a.focus();a.value=${JSON.stringify(SITE+'/selection-'+lang)};a.setSelectionRange(7,16);return 1})()`);await pause(250);return JSON.parse(await js(FIELD))};
 const rightClick=async()=>{
  // On the selected text itself (a press outside a selection moves the caret, as in every browser): the middle of the
  // selected characters, measured in the field's own font, direction and scroll.
  const [x,y]=JSON.parse(await js(`(()=>{const a=$('address'),r=a.getBoundingClientRect(),cs=getComputedStyle(a),c=document.createElement('canvas').getContext('2d');c.font=cs.font;
   const w=n=>c.measureText(a.value.slice(0,n)).width,mid=(w(a.selectionStart)+w(a.selectionEnd))/2,full=c.measureText(a.value).width;
   const inner=r.width-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight)-parseFloat(cs.borderLeftWidth)-parseFloat(cs.borderRightWidth);
   const align=cs.textAlign,start=r.left+parseFloat(cs.paddingLeft)+parseFloat(cs.borderLeftWidth)+(align==='center'?Math.max(0,(inner-full)/2):align==='right'||align==='end'&&cs.direction==='ltr'?Math.max(0,inner-full):0)-a.scrollLeft;
   return JSON.stringify([Math.round(start+mid),Math.round(r.top+r.height/2)])})()`));
  win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'right',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'right',clickCount:1});
  win.webContents.sendInputEvent({type:'contextMenu',x,y,button:'right'});
  await until(lang+': the menu opens',()=>js(`!$('tabContext').hidden&&$('tabContext').classList.contains('kx-themed-menu')`),5000);await pause(400);
 };
 const before=await select();assert(before.focus&&before.sel.length===9,lang+': the test selection '+JSON.stringify(before));
 await rightClick();
 const open=JSON.parse(await js(FIELD));
 assert(open.menu,lang+': the menu is open');
 assert.equal(open.value,before.value,lang+': the field keeps its text while the menu is open');
 assert.deepEqual([open.start,open.end],[before.start,before.end],lang+': the field keeps its selection while the menu is open '+JSON.stringify(open));
 assert(open.focus,lang+': the field keeps the keyboard focus while the menu is open '+JSON.stringify(open));
 // Esc closes the menu and the field is as it was.
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
 await until(lang+': the menu closes',()=>js(`$('tabContext').hidden`),4000);await pause(300);
 const after=JSON.parse(await js(FIELD));
 assert(after.focus&&after.value===before.value&&after.start===before.start&&after.end===before.end,lang+': after Esc the field has its focus and selection back '+JSON.stringify(after));
 // Copy copies the selection.
 await clipboard.writeText('-');await rightClick();
 await js(`[...$('tabContext').querySelectorAll('button')].find(b=>b.textContent.includes(t('ctxCopy'))).click();1`);
 await until(lang+': Copy copies the selection',async()=>(await clipboard.readText())===before.sel,4000);
 const copied=JSON.parse(await js(FIELD));
 assert(copied.focus&&copied.start===before.start&&copied.end===before.end,lang+': after Copy the field keeps focus and selection '+JSON.stringify(copied));
 // The clipboard manager recorded the copied text: the system clipboard and the list are emptied (as in item10), so the
 // next language's item6 opens an empty list again (it failed in the full run: «clipboard: no empty state card»).
 await clipboard.clear();await js(closeAll);await js(`Promise.resolve(api.clipboardClear?.()).catch(()=>{}).then(()=>1)`);await pause(300);await js(`$('address').blur();1`);
});

// Item 11: the Hark panel opened as a blank white box until its page arrived. The card now shows a loader (a kinan-icons icon
// turning, the price watch's busy style, in the card's theme ink) and keeps the page view hidden until the page has loaded.
let harkDelay=null;
step('item11',async lang=>{
 const {session,webContents}=require('electron');
 if(!harkDelay){harkDelay={ms:2500};await session.fromPartition('persist:hark').protocol.handle('https',async()=>{await pause(harkDelay.ms);return new Response('<!doctype html><meta charset=utf-8><title>Hark</title><body style="background:#fff"><h1>Hark</h1>',{headers:{'content-type':'text/html; charset=utf-8'}})})}
 await js(closeAll);
 // A fresh card each language: an earlier card is taken down (its frame closed, as hark-lifecycle does), so the page loads anew.
 const old=webContents.getAllWebContents().find(c=>c.getURL().includes('hark-card.html'));
 if(old){old.close({waitForBeforeUnload:false});await until(lang+': the old card is gone',()=>old.isDestroyed()&&!win.contentView.children.some(v=>v.webContents?.getURL?.().includes('hark')),8000)}
 await js('kinan.harkToggle()');
 let frame;await until(lang+': the card frame',()=>{frame=webContents.getAllWebContents().find(c=>c.getURL().includes('hark-card.html'));return frame&&!frame.isLoading()},8000);
 const harkSession=session.fromPartition('persist:hark'),harkView=()=>win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&v.webContents.session===harkSession);
 await until(lang+': the loader shows',()=>frame.executeJavaScript(`document.body.classList.contains('is-loading')`),3000);
 const l=JSON.parse(await frame.executeJavaScript(`(()=>{const e=document.getElementById('loading');const r=e?.getBoundingClientRect();return JSON.stringify({shown:!!e&&getComputedStyle(e).display!=='none'&&r.width>0,icon:!!e?.querySelector('svg.ki'),spin:e?getComputedStyle(e.querySelector('svg')).animationName:'',text:e?.textContent.trim()||'',fs:e?parseFloat(getComputedStyle(e).fontSize):0,role:e?.getAttribute('role')})})()`));
 assert(l.shown&&l.icon&&l.spin!=='none'&&l.text&&l.fs>=11&&l.role==='status',lang+': no loading state in the Hark card '+JSON.stringify(l));
 const v=harkView();assert(v&&v.getVisible()===false,lang+': the blank page view covers the loader while it loads');
 await until(lang+': the page arrives',()=>{const x=harkView();return x&&!x.webContents.isLoading()&&x.getVisible()},harkDelay.ms+8000);
 await until(lang+': the loader goes',async()=>!(await frame.executeJavaScript(`document.body.classList.contains('is-loading')`)),3000);
 await js('kinan.harkToggle()');await pause(200);
});

const deadline=setTimeout(()=>{console.error('FAIL ux-fixes deadline');app.exit(1)},420000);
(async()=>{try{
 const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/html; charset=utf-8'});r.end('<!doctype html><meta charset=utf-8><title>صفحة تجريبية</title><h1>'+q.url+'</h1>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));SITE='http://127.0.0.1:'+server.address().port;
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')},30000);
 await size(1440,900);
 const run=STEPS.filter(s=>!only||only.split(',').includes(s.name));
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(300);
  for(const s of run){await s.fn(lang);console.log('  ok '+s.name+' '+lang)}
 }
 clearTimeout(deadline);server.close();console.log('PASS ux-fixes runtime: '+run.map(s=>s.name).join(', '));app.exit(0);
}catch(error){console.error('FAIL ux-fixes runtime',error);app.exit(1)}})();
