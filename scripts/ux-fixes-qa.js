'use strict';
// Node checks for the UX audit fixes of 2026-12-11 (branch hark/ux-audit-fixes); the live ones are in ux-fixes-runtime.js
// (npm run check:ux-fixes). One block per item; each failed on the base before its fix.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const I18N=require('../ui/i18n.js');
const checks=[];const check=(name,fn)=>checks.push({name,fn});
const both=key=>{const ar=I18N.translations.ar[key],en=I18N.translations.en[key];
 assert(typeof ar==='string'&&ar&&typeof en==='string'&&en,key+' is in Arabic and English');assert(!/[A-Za-z]/.test(ar),key+': no Latin letters in the Arabic text ('+ar+')')};

// Item 1: the main menu fits the window height (tight rows when it does not fit, a thin bar only when it still scrolls).
check('item1',()=>{
 const css=read('ui/design-v2.css'),kx=read('ui/kinan-experience.js');
 assert(/\.kinan-main-menu\.kx-menu-tight \.kx-menu-section button\{min-height:30px/.test(css),'tight rows for a short window');
 assert(/\.kinan-main-menu::-webkit-scrollbar\{width:6px\}/.test(css),'a thin bar on the main menu');
 assert(/\.kinan-main-menu \.kx-zoom button\{[^}]*place-items:center/.test(css),'the zoom row icons are centred');
 assert(/function fitMenu\(m\)/.test(kx)&&/fitMenu\(m\);/.test(kx),'openMenu fits the menu to the window');
});

// Item 2: the command and the menu open the same tab search popup as the button.
check('item2',()=>{
 const mgr=require('./ui-source.js').partSource('app-managers.js'),at=mgr.indexOf('function tabSearchDialog(){');
 assert(at>=0&&/return openTabOverflow\(\)/.test(mgr.slice(at,mgr.indexOf('\n}',at))),'tabSearchDialog opens the popup at the button');
 const {appSource,partSource}=require('./ui-source.js'),shell=appSource(),events=partSource('app-events.js');
 assert(!/\b(?:tabSearchDrawer|tabSearchRows|loadTabSearchSaved|tabSearchResults)\b/.test(shell),'old drawer and its event handlers are absent');
 assert(events.includes("tabOverflowMenu').onclick")&&events.includes("tabOverflowMenu').onkeydown"),'popup keeps the live pointer and keyboard paths');
});
// Item 3: equal halves of a split pair are named once.
check('item3',()=>{
 const src=require('./ui-source.js').partSource('app-toolbar.js'),at=src.indexOf('function tabSearchName(tab){');assert(at>=0,'tabSearchName exists');
 const fn=new Function('displayTab','return '+src.slice(at,src.indexOf('\n}',at)+2))(t=>t.title);
 assert.equal(fn({splitPair:[{title:'X'},{title:'X'}]}),'X');assert.equal(fn({splitPair:[{title:'X'},{title:'Y'}]}),'X | Y');
});

// Item 4: a page that failed to load is not «secure» in the site info card.
check('item4',()=>{
 both('siteInfoNotLoaded');both('siteInfoNotLoadedDetail');
 const src=require('./ui-source.js').partSource('app-panels.js');assert(/tab\.loadFailed\?'unloaded'/.test(src),'the site info card has a not-loaded state for a failed tab');
});

// Item 5: the bookmarks manager counts in words: «لا عناصر», «عنصر واحد», «عنصران», «3 عناصر», «11 عنصراً» (it said «0 العناصر»).
check('item5',()=>{
 const vm=require('node:vm'),context={window:{}};vm.createContext(context);vm.runInContext(read('ui/bookmarks-explorer.js'),context);
 const tools=context.window.KINAN_BOOKMARK_TOOLS;assert.equal(typeof tools.countText,'function','KINAN_BOOKMARK_TOOLS.countText');
 const say=(lang,n)=>tools.countText(n,key=>I18N.t(lang,key));
 assert.deepEqual([0,1,2,3,10,11,25].map(n=>say('ar',n)),['لا عناصر','عنصر واحد','عنصران','3 عناصر','10 عناصر','11 عنصراً','25 عنصراً']);
 assert.deepEqual([0,1,2,3,11].map(n=>say('en',n)),['No items','1 item','2 items','3 items','11 items']);
 assert(!/rows\.length\+' '\+escape\(t\('bookmarkExplorerItems'\)\)/.test(read('ui/bookmarks-explorer.js')),'the status line uses the counted wording');
});

// Item 6: one empty card (.pw-empty: icon, title, helper line) across the lists; no bulk or destructive button over an empty list.
check('item6',()=>{
 for(const k of ['historyEmpty','historyEmptyHint','historyNoResultsHint','downloadEmptyHint','bookmarkFolderEmptyHint','sessionsEmptyHint','notesEmptyHint','clipboardEmptyHint'])both(k);
 const mgr=require('./ui-source.js').partSource('app-managers.js'),pan=require('./ui-source.js').partSource('app-panels.js'),bm=read('ui/bookmarks-explorer.js');
 assert(/function emptyStateHTML\(icon,titleKey,hintKey\)/.test(mgr),'one empty-state helper');
 for(const [src,icon] of [[mgr,'history'],[mgr,'download'],[pan,'archive'],[pan,'sticky-note'],[pan,'clipboard']])assert(src.includes("emptyStateHTML('"+icon+"'"),'empty state with the '+icon+' icon');
 assert(/pw-empty-icon[\s\S]{0,120}'bookmarks'/.test(bm),'the bookmarks manager uses the same empty card');
 assert(/clear\.hidden=!items\.length/.test(mgr)&&/selectionRow\.hidden=!rows\.length/.test(mgr)&&/clearAll\.hidden=!clipboardItems\.length/.test(pan)&&/data-notes-export'\+\(exportHidden/.test(pan),'bulk buttons hide over an empty list');
});

// Item 7: Customize: one segmented control for font, corners and density; the panel as tall as its page; «الافتراضي» on Search.
check('item7',()=>{
 const kx=read('ui/kinan-experience.js'),zen=read('ui/zen-sheet.css');
 assert(!/pick\('data-kx-look-(font|radius|density)'/.test(kx),'font, corners and density are not drawn as chips any more');
 for(const a of ['font','radius','density'])assert(kx.includes("segStrip('kxLook"+(a==='font'?'Font':a==='radius'?'Radius':'Density')+"','data-kx-look-"+a+"'"),a+' is a segmented strip');
 assert(/#customizeModal:not\(#_\) \.modal\{[^}]*height:auto!important;max-height:100%!important/.test(zen),'Customize takes its page height');
 assert(/homesearch:\{homeSearch:true\}/.test(kx),'Search and shortcuts has a default reset');
});

// Item 8: «مظهر الموقع»'s sliders show their names; #downloadAsk, #historySelectAll and every settings switch have an aria-label.
check('item8',()=>{
 const sd=read('ui/site-dark.js'),mgr=require('./ui-source.js').partSource('app-managers.js'),kx=read('ui/kinan-experience.js');
 assert(/row\.append\(icon\(glyph\), el\('span', 'site-dark-label', t\(label\)\)\)/.test(sd),'each slider row shows its name');
 assert(/id="downloadAsk" type="checkbox" aria-label="'\+esc\(t\('downloadChooseLocation'\)\)/.test(mgr),'#downloadAsk is named');
 assert(/id="historySelectAll" type="checkbox" aria-label="'\+esc\(t\('historySelectAll'\)\)/.test(mgr),'#historySelectAll is named');
 assert(/const toggle=\(key,label,value,owns\)=>[^\n]*\n[^\n]*role="switch" aria-label="'\+tr\(label\)/.test(kx),'the shared settings switch is named');
});

// Item 9: the address bar's first row searches what is typed («ابحث عن …»), one engine table for main and the shell.
check('item9',()=>{
 const pan=require('./ui-source.js').partSource('app-panels.js'),main=read('electron/main.js');both('addressSearchFor');
 assert(/addressSuggestions=typed\.trim\(\)\?addressSuggestFor\(typed\):recentSuggestions\(\)/.test(pan),'typing lists the search row first');
 const A=require('../ui/address-input.js');
 assert.equal(A.searchURL('example.com','google'),'https://www.google.com/search?q=example.com');
 assert.equal(A.searchURL('قهوة','bing'),'https://www.bing.com/search?q='+encodeURIComponent('قهوة'));
 assert(main.includes("require('../ui/address-input.js').searchURL(value,store.searchEngine)")&&!main.includes("'https://www.google.com/search?q='+q"),'main searches through the same table');
});

// Windows test item 3: a menu opened on a text field keeps the field's keyboard and selection, and acts on the shell.
check('winfix3',()=>{
 const cm=read('electron/context-menus.js'),mg=require('./ui-source.js').partSource('app-managers.js'),ev=require('./ui-source.js').partSource('app-events.js');
 assert(cm.includes('void popupThemedMenu(p,items,at,p.win.webContents);return true;'),'a field menu acts on the shell');
 assert(mg.includes('if(!field)el.querySelector(\'button:not([disabled])\')?.focus(')&&mg.includes('function themedFieldBack(back)'),'the field keeps the keyboard and gets its selection back');
 assert(ev.includes('themedFieldBack(back);void api.themedMenuPick'),'a pick gives the field back first');
});
// Item 10: the address field's menu opens at the event's point and offers «لصق والانتقال» (only with text on the clipboard).
check('item10',()=>{
 const cm=read('electron/context-menus.js'),ev=require('./ui-source.js').partSource('app-events.js'),pan=require('./ui-source.js').partSource('app-panels.js');both('ctxPasteAndGo');
 assert(/api\.showUiContextMenu\(\{editable:!!editable,selection:selected,address:editable\?\.id==='address'&&!editable\.readOnly,x:e\.clientX,y:e\.clientY\}\)/.test(ev),'the shell sends the point and the address flag');
 assert(cm.includes('async function popupThemedMenu(p,items,at=null,owner=null,peekView=null)')&&cm.includes('if(at&&Number.isFinite(at.x)&&Number.isFinite(at.y)){x=Math.round(at.x);y=Math.round(at.y)}'),'the menu opens at the event point');
 assert(/label:nativeText\('ctxPasteAndGo'\),enabled:!!text/.test(cm)&&/await clipboard\.readText\(\)/.test(cm),'paste and go is on only with copied text');
 assert(/function addressPasteAndGo\(text\)/.test(pan),'the shell opens what was pasted');
});

// Item 11: the Hark card shows a loader (kinan-icons icon, the price watch's pw-spin, card theme ink) while its page is hidden and loading.
check('item11',()=>{
 const html=read('ui/hark-card.html'),css=read('ui/hark-card.css'),js=read('ui/hark-card.js'),ctl=read('electron/hark-controller.js'),pre=read('electron/hark-card-preload.js');
 assert(/<body class="is-loading">/.test(html)&&/id="loading" class="loading" role="status"/.test(html)&&/<script src="kinan-icons\.js"><\/script>\s*<script src="hark-card\.js">/.test(html),'the frame starts with its loader, icons from kinan-icons.js');
 assert(/\.loading\{[^}]*color:var\(--card-muted\);font-size:12px\}/.test(css)&&/\.loading svg\{[^}]*animation:pw-spin/.test(css),'the loader uses the card ink and the busy spin');
 assert(js.includes("createContextualFragment(window.KinanIcons.svg('reload'))")&&js.includes("api.onLoading?.(loading=>document.body.classList.toggle('is-loading',loading))"),'the frame follows the loading state');
 assert(ctl.includes('view.setVisible(false);')&&ctl.includes("frame.send('kinan:hark-card-loading',false)")&&pre.includes("'kinan:hark-card-loading'"),'the page view stays hidden until loaded');
});

(async()=>{
 const only=(process.argv.find(a=>a.startsWith('--only='))||'').slice(7);
 for(const c of checks){if(only&&!only.split(',').includes(c.name))continue;await c.fn();console.log('  ok '+c.name)}
 console.log('PASS ux-fixes qa');
})().catch(error=>{console.error('FAIL ux-fixes qa',error.message);process.exit(1)});
