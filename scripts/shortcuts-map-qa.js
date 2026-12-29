'use strict';
// The owner's shortcut map (kinan-shortcuts PDF, 2026-12-12): every default, the fixed extra keys, Ctrl+9 = last tab,
// no duplicate or reserved key, saved keys kept, both languages named, and each new command wired to its feature.
// Plain Node only (runs the same on Windows): no Electron, no display.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const S=require('../ui/shortcuts.js'),I=require('../ui/i18n.js');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
let checks=0;const ok=(value,message)=>{assert.ok(value,message);checks++};const eq=(a,b,message)=>{assert.deepEqual(a,b,message);checks++};

// 1. Every default on the sheet, section by section (● new command, ○ changed key).
const MAP={
 tabs:{newTab:'Ctrl+T',closeTab:'Ctrl+W',restoreTab:'Ctrl+Shift+T',nextTab:'Ctrl+Tab',previousTab:'Ctrl+Shift+Tab',
  tab1:'Ctrl+1',tab2:'Ctrl+2',tab3:'Ctrl+3',tab4:'Ctrl+4',tab5:'Ctrl+5',tab6:'Ctrl+6',tab7:'Ctrl+7',tab8:'Ctrl+8',tab9:'Ctrl+9',
  address:'Ctrl+L',reload:'Ctrl+R',hardReload:'Ctrl+Shift+R',back:'Alt+Left',forward:'Alt+Right',home:'Alt+Home',tabSearch:'Ctrl+Shift+A',
  newAfter:'Alt+T',duplicate:'Ctrl+Shift+K',pin:'Alt+X',mute:'Ctrl+M',group:'Alt+G',moveTabLeft:'Ctrl+Shift+PageUp',moveTabRight:'Ctrl+Shift+PageDown',
  verticalTabs:'Ctrl+Shift+Comma',quickPeek:'Alt+Q',detachAccount:'Ctrl+F8'},
 page:{find:'Ctrl+F',bookmark:'Ctrl+D',save:'Ctrl+S',print:'Ctrl+P',printNative:'Ctrl+Shift+P',zoomIn:'Ctrl+Plus',zoomOut:'Ctrl+Minus',zoomReset:'Ctrl+0',
  fullscreen:'F11',reader:'F9',readerHighlight:'Ctrl+F9',translate:'Ctrl+Q',siteStyles:'Ctrl+Shift+Y',pageBehavior:'Alt+O',siteNote:'Alt+J',
  pictureInPicture:'Alt+P',viewSource:'Ctrl+U',devTools:'F12'},
 tools:{captureVisible:'Ctrl+Shift+1',captureRegion:'Ctrl+Shift+2',captureFull:'Ctrl+Shift+3',captureHistory:'Ctrl+Shift+4',captureVideo:'Ctrl+Shift+5',commandBar:'Ctrl+E',splitView:'F8',screenshot:'Ctrl+Shift+S',pdfEditor:'Ctrl+Shift+F',clipboard:'Alt+C',mediaPanel:'Alt+I',canvas:'Ctrl+Shift+6',
  notes:'Alt+N',stickyNote:'Alt+M',sessions:'Alt+S',floatingBrowser:'Alt+W',snapLayouts:'Alt+L',bookmarkMenu:'Alt+B',bookmarks:'Ctrl+Shift+O',
  bookmarkBar:'Ctrl+Shift+B',history:'Ctrl+H',downloads:'Ctrl+J'},
 extensions:{adblockSite:'Alt+A',privateNetwork:'Alt+U',videoSkip:'Alt+Y',videoTranslate:'Ctrl+F11',priceWatch:'Alt+H',coupons:'Alt+K',extensions:'Ctrl+Shift+E'},
 windows:{newWindow:'Ctrl+N',privateWindow:'Ctrl+Shift+N',closeWindow:'Ctrl+Shift+W',settings:'Ctrl+Comma',passwords:'Alt+V',privacy:'Ctrl+Shift+Delete',
  siteAppsInstall:'Ctrl+F2',homeColor:'Ctrl+F7'}
};
const defaults=S.defaults(),byId=id=>S.commands.find(c=>c.id===id);
const expected=Object.assign({},...Object.values(MAP));
eq(Object.keys(defaults).sort(),Object.keys(expected).sort(),'the registry has exactly the commands on the sheet');
for(const [section,list] of Object.entries(MAP))for(const [id,key] of Object.entries(list)){
 eq(defaults[id],key,id+' defaults to '+key);eq(byId(id).section,section,id+' is listed under '+section);
}
eq([...S.sections],Object.keys(MAP),'the five sections in the sheet\'s order');
eq([...new Set(S.commands.map(c=>c.section))],Object.keys(MAP),'the settings list runs section by section');

// 2. No duplicate, nothing reserved, every key written the one normalized way.
{const keys=Object.values(defaults).filter(Boolean);eq(new Set(keys).size,keys.length,'no two commands share a default')}
for(const c of S.commands){ok(!!c.defaultKey,c.id+' has a key');ok(!S.reserved(c.defaultKey),c.id+' default is not reserved');eq(S.normalize(c.defaultKey),c.defaultKey,c.id+' is normalized')}
// Hark (Ctrl+Shift+H) and developer tools (Ctrl+Shift+I) stay fixed, outside the commands.
for(const key of ['Ctrl+Shift+H','Ctrl+Shift+I'])ok(S.reserved(key)&&!Object.values(defaults).includes(key),key+' stays fixed');
// No default with Ctrl+Alt: AltGr types with it on many layouts.
ok(!Object.values(defaults).some(k=>/^Ctrl\+Alt\+/.test(k)),'no default uses Ctrl+Alt (AltGr)');

// 3. Comma: the name, the typed key and the physical key, on any layout.
eq(S.normalize('Ctrl+,'),'Ctrl+Comma');eq(S.normalize('Shift+Ctrl+Comma'),'Ctrl+Shift+Comma');
const ev=(code,key,m={})=>({code,key,ctrlKey:!!m.ctrl,altKey:!!m.alt,shiftKey:!!m.shift});
eq(S.match(null,ev('Comma',',',{ctrl:true})),'settings','Ctrl+, opens settings');
eq(S.match(null,ev('Comma','<',{ctrl:true,shift:true})),'verticalTabs','Ctrl+Shift+, switches the tab layout');
eq(S.match(null,ev('Comma','و',{ctrl:true})),'settings','Ctrl+, on the Arabic layout (the key types و)');
eq(S.match(null,{code:'Comma',key:',',control:true}),'settings','the main process input (before-input-event) too');

// 4. Every default fires from the keyboard, in the shell (KeyboardEvent) and in the page (Electron input).
const CODE={Left:['ArrowLeft','ArrowLeft'],Right:['ArrowRight','ArrowRight'],Home:['Home','Home'],Tab:['Tab','Tab'],PageUp:['PageUp','PageUp'],PageDown:['PageDown','PageDown'],
 Plus:['Equal','='],Minus:['Minus','-'],Space:['Space',' '],Delete:['Delete','Delete'],Comma:['Comma',',']};
for(const [id,key] of Object.entries(expected)){
 const parts=key.split('+'),k=parts.pop(),mods={ctrl:parts.includes('Ctrl'),alt:parts.includes('Alt'),shift:parts.includes('Shift')};
 const [code,typed]=CODE[k]||(/^[A-Z]$/.test(k)?['Key'+k,k.toLowerCase()]:/^[0-9]$/.test(k)?['Digit'+k,k]:[k,k]);
 eq(S.match(null,ev(code,typed,mods)),id,key+' runs '+id+' in the shell');
 eq(S.match(null,{code,key:typed,control:mods.ctrl,alt:mods.alt,shift:mods.shift}),id,key+' runs '+id+' from a page');
}
// AltGr keeps typing: the renderer's AltGraph state and Electron's «altgraph» modifier both leave the key to the page.
eq(S.match(null,{...ev('KeyQ','@',{ctrl:true,alt:true}),getModifierState:m=>m==='AltGraph'}),null,'AltGr+Q types @');
eq(S.match(null,{...ev('KeyA','a',{alt:true}),getModifierState:m=>m==='AltGraph'}),null,'Alt with AltGraph stays the page\'s');
eq(S.match(null,{code:'KeyE',key:'€',control:true,alt:true,modifiers:['control','alt','altgraph']}),null,'AltGr from before-input-event stays the page\'s');
eq(S.match(null,{...ev('KeyA','a',{alt:true}),isComposing:true}),null,'an IME composition is never a shortcut');

// 5. Ctrl+9 is the last tab; Ctrl+1…8 the tab at that place.
eq(byId('tab9').label,'shortcutTab9');eq([I.translations.ar.shortcutTab9,I.translations.en.shortcutTab9],['التبويب الأخير','Last tab']);
{const menus=read('electron/context-menus.js');
 ok(menus.includes("if(/^tab[1-9]$/.test(id)){const number=Number(id.slice(3));const target=p.tabs[number===9?p.tabs.length-1:number-1];"),'tab9 activates the last tab')}

// 6. The fixed extra keys: they work, are not editable, and no command can take them.
eq(S.alternates.map(a=>[a.key,a.command]),[['Alt+D','address'],['F5','reload'],['F3','find']],'Alt+D, F5 and F3 as on the sheet');
eq(S.alternateFor('address'),['Alt+D']);eq(S.alternateFor('reload'),['F5']);eq(S.alternateFor('find'),['F3']);eq(S.alternateFor('newTab'),[]);
eq(S.match(null,ev('KeyD','d',{alt:true})),'address','Alt+D focuses the address bar');
eq(S.match(null,{code:'KeyD',key:'ي',alt:true}),'address','Alt+D on the Arabic layout, from a page');
eq(S.match(null,ev('F5','F5')),'reload','F5 reloads');
eq(S.match(null,ev('F3','F3')),'findNext','F3 finds the next match');
ok(S.runnable('findNext')&&S.runnable('hardReload')&&!S.runnable('nothing'),'the main process runs the extra keys\' ids, nothing else');
ok(!S.commands.some(c=>c.id==='findNext'),'F3 is not a listed, editable command');
for(const [key,label] of [['Alt+D','shortcutAddress'],['F5','reload'],['F3','kxFind']]){
 const r=S.change(null,'history',key);eq([r.ok,r.error,r.command],[false,'shortcutConflict',label],key+' cannot be given to another command');
}
eq(S.match(S.change(null,'address','Ctrl+Shift+L').bindings,ev('KeyD','d',{alt:true})),'address','Alt+D still works when the address key is changed');
eq(S.match(S.change(null,'reload','').bindings,ev('F5','F5')),'reload','F5 still reloads when Ctrl+R is switched off');
eq(S.match({history:'F5'},ev('F5','F5')),'reload','fixed reload');
eq(S.match({history:'F3'},ev('F3','F3')),'findNext','fixed find next');
// 7. Saved keys: explicit wins, a new default on a taken key is dropped, an old full map loads as it is.
// What 0.9.x saved: the whole map (every change stores every key), with the old defaults written out.
const OLD={newTab:'Ctrl+T',newAfter:'Ctrl+Alt+T',newWindow:'Ctrl+N',splitView:'Ctrl+Alt+D',privateWindow:'Ctrl+Shift+N',floatingBrowser:'Ctrl+Alt+F',
 closeTab:'Ctrl+W',restoreTab:'Ctrl+Shift+T',nextTab:'Ctrl+Tab',previousTab:'Ctrl+Shift+Tab',address:'Ctrl+L',reload:'Ctrl+R',back:'Alt+Left',forward:'Alt+Right',
 home:'Alt+Home',bookmark:'Ctrl+D',bookmarks:'Ctrl+Shift+O',bookmarkMenu:'Ctrl+K',history:'Ctrl+H',downloads:'Ctrl+J',tabSearch:'Ctrl+Shift+A',commandBar:'Ctrl+E',
 find:'Ctrl+F',save:'Ctrl+S',print:'Ctrl+P',printNative:'Ctrl+Shift+P',fullscreen:'F11',reader:'Ctrl+Alt+R',viewSource:'Ctrl+U',devTools:'F12',settings:'Ctrl+Alt+S',
 duplicate:'Ctrl+Shift+K',pin:'Ctrl+Alt+P',mute:'Ctrl+Shift+M',group:'Ctrl+Shift+G',screenshot:'Ctrl+Shift+S',canvas:'Ctrl+Shift+Space',closeWindow:'Ctrl+Shift+W',
 snapLayouts:'Ctrl+Alt+Z',zoomIn:'Ctrl+Plus',zoomOut:'Ctrl+Minus',zoomReset:'Ctrl+0',moveTabLeft:'Ctrl+Shift+PageUp',moveTabRight:'Ctrl+Shift+PageDown',
 extensions:'Ctrl+Shift+E',passwords:'Ctrl+Alt+V',notes:'Ctrl+Alt+N',stickyNote:'Ctrl+Alt+M',sessions:'Ctrl+Alt+E',pdfEditor:'Ctrl+Shift+F',translate:'Ctrl+Alt+U',
 bookmarkBar:'Ctrl+Shift+B',privacy:'Ctrl+Shift+Delete',siteStyles:'Ctrl+Shift+Y',clipboard:'Ctrl+Alt+C',quickPeek:'',homeColor:'',detachAccount:'',pageBehavior:'',
 verticalTabs:'',priceWatch:'',siteAppsInstall:'',mediaPanel:'',
 tab1:'Ctrl+1',tab2:'Ctrl+2',tab3:'Ctrl+3',tab4:'Ctrl+4',tab5:'Ctrl+5',tab6:'Ctrl+6',tab7:'Ctrl+7',tab8:'Ctrl+8',tab9:'Ctrl+9'};
{const loaded=S.bindings(JSON.parse(JSON.stringify(OLD)));
 ok(JSON.stringify(loaded)!==JSON.stringify(S.defaults()),'an old full map is not thrown away for the defaults');
 for(const [id,key] of Object.entries(OLD))eq(loaded[id],S.reserved(key)?defaults[id]:key,'saved '+id+' kept: '+(key||'(none)'));
 // Commands new in this map take their default when it is free.
 for(const id of ['hardReload','readerHighlight','siteNote','pictureInPicture','adblockSite','privateNetwork','videoSkip','videoTranslate','coupons'])eq(loaded[id],defaults[id],id+' gets its new default');
 const used=Object.values(loaded).filter(Boolean);eq(new Set(used).size,used.length,'and the loaded map has no duplicate');
 eq(S.match(OLD,ev('KeyR','r',{ctrl:true,alt:true})),null,'AltGr is reserved');
 eq(S.match(OLD,ev('F9','F9')),'reader','reader falls back to its free shortcut');}
// A key the person gave another command wins over a new default (it starts without one).
{const mine=S.bindings({history:'Alt+A',translate:'Ctrl+Shift+R'});
 eq([mine.history,mine.adblockSite,mine.translate,mine.hardReload],['Alt+A','','Ctrl+Shift+R',''],'own keys kept, the new commands start without one');}
// A single changed key (the rest never saved) moves to the new map for everything else.
{const mine=S.bindings({history:'F2'});eq(mine.history,'F2');eq(mine.reader,'F9');eq(mine.settings,'Ctrl+Comma')}
// Old siteDark key migration still works.
eq(S.bindings({siteDark:'Alt+Z'}).siteStyles,'Alt+Z','a key chosen for the old dark-mode command still moves to site styles');
eq(S.bindings(null),S.defaults(),'nothing saved: the new map');
// Changing a key still refuses a taken one and names its owner.
{const r=S.change(null,'history','Alt+X');eq([r.ok,r.error,r.command],[false,'shortcutConflict','tabPin'])}
eq(S.change(null,'history','Alt+F4').error,'shortcutReserved','Alt+F4 stays Windows\'');eq(S.change(null,'history','Alt+Space').error,'shortcutReserved','Alt+Space (window menu) stays Windows\'');

// 8. Both languages name every command, the sections and the keys' notices; no Latin letters in Arabic.
const TEXT=[...S.commands.map(c=>c.label),...S.sections.map(s=>'shortcutGroup_'+s),'shortcutAlsoFixed','readerSummaryNeedsReader','siteNoteUnavailable','pipNoVideo',
 'vsubShortcutOn','vsubShortcutOff','vsubShortcutUnavailable'];
for(const key of TEXT){for(const lang of ['ar','en'])ok(typeof I.translations[lang][key]==='string'&&I.translations[lang][key],'missing '+lang+'.'+key);
 ok(!/[A-Za-z]/.test(I.translations.ar[key].replace(/\{[a-z]+\}/g,'')),'Latin letters in Arabic: '+key);}
eq(I.translations.ar.shortcutGroup_tabs,'التبويبات والتنقل');eq(I.translations.ar.shortcutPageBehavior,'معلومات الموقع وسلوك الصفحة');

// 9. Wiring: each new command reaches the feature's existing entry point.
const menus=read('electron/context-menus.js'),app=read('ui/app.js'),panels=require('./ui-source.js').partSource('app-panels.js').replace(/\r\n/g,'\n'),subs=read('ui/app-video-subtitles.js'),find=read('ui/find-bar.js'),kx=read('ui/kinan-experience.js');
ok(menus.includes('if(!SHORTCUTS.runnable(id))return false;'),'the main process runs commands and the extra keys');
ok(menus.includes("if(id==='hardReload')")&&menus.includes('tab.view.webContents.reloadIgnoringCache()'),'Ctrl+Shift+R reloads without the cache');
ok(menus.includes("if(id==='pictureInPicture')")&&menus.includes('requestPictureInPicture()')&&menus.includes('exitPictureInPicture()'),'Alt+P starts and ends picture in picture');
for(const [id,call] of [['captureVisible',"runScreenshot('visible',0)"],['captureRegion',"runScreenshot('region',0)"],
 ['captureFull',"runScreenshot('full',0)"],['captureHistory','KinanCaptureToast.openHistory()'],['captureVideo',"openScreenshotPopover('video')"],['findNext','window.KINAN_FIND?.next()'],['readerHighlight','summarizeReader()'],['siteNote','openNotePanel()'],['adblockSite','toggleAdblockSite()'],
 ['privateNetwork','toggleWarpToolbar()'],['videoSkip','openVideoSkipPopover()'],['videoTranslate','KINAN_VIDEO_SUBTITLES?.toggleSite()'],['coupons','openCouponsPopover()'],
 ['priceWatch','openPriceWatchPopover()'],['mediaPanel','openMediaPanel()'],['verticalTabs','pref.verticalTabs'],['homeColor',"id:'homeGradient'"],['detachAccount',"action:'account-detach'"]]){
 const line=app.split('\n').find(l=>l.includes("if(id==='"+id+"')"));ok(line&&line.includes(call),id+' runs '+call);
}
// 2026-12-12: page behaviour sits on «إعدادات الموقع» inside «معلومات الموقع» (its back button leads to the rest).
ok(panels.includes("api.onCommand?.(id=>{if(id==='pageBehavior')void openSiteInfo('settings')});"),'Alt+O opens site info on its page behaviour');
ok(panels.includes('async function toggleAdblockSite(){')&&panels.includes('api.adblockSiteOff(off)'),'Alt+A presses the block report\'s site switch');
ok(subs.includes('async function toggleSite(){')&&subs.includes('save({site:{host,on}})')&&subs.includes('return {mountSettings,load,draw,toggleSite};'),'Ctrl+F11 uses the chip\'s site switch');
ok(find.includes('next:nextMatch')&&find.includes('run(true,true)'),'F3 finds the next match');
ok(menus.includes("if(id==='quickPeek')")&&menus.includes("if(id==='siteAppsInstall')"),'Quick Peek and site apps run in the main process');
// Settings: the sections and the fixed extra key under its command's name.
ok(kx.includes("tr('shortcutGroup_'+c.section)")&&kx.includes('window.KINAN_SHORTCUTS.alternateFor(c.id)'),'the settings page shows the sections and the fixed extra keys');
// Every place a key is matched uses the registry (shell, page, PDF editor).
ok(read('electron/tabs-controller.js').includes('const command=SHORTCUTS.match(store.shortcuts,input);'),'page keys use the registry');
ok(require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n').includes('const command=SHORTCUTS.match(browser.shortcuts,e);'),'shell keys use the registry');
// Main windows have no menu bar, so Alt+letter cannot open or flash one.
ok(read('electron/main.js').includes('Menu.setApplicationMenu(null);'),'no application menu: Alt opens no menu bar');

for(const key of ['Ctrl+Space','Ctrl+Shift+Space','Alt+Shift+X','Ctrl+Alt+Q','Alt+Shift+Tab']){
 eq(S.change(null,'history',key).error,'shortcutReserved',key);
 eq(S.bindings({history:key}).history,defaults.history,key+' is repaired on load');
}
const repaired=S.bindings({history:'Ctrl+J',downloads:'Ctrl+J',settings:'Ctrl+J',reader:''});
eq(repaired.history,'Ctrl+J');eq(repaired.downloads,'');eq(repaired.reader,'');
eq(S.bindings(repaired),repaired,'repair is stable after saving');
// 10. Registered and part of npm run check.
const pkg=JSON.parse(read('package.json'));
eq(pkg.scripts['check:shortcuts-map'],'node scripts/shortcuts-map-qa.js','npm run check:shortcuts-map');
ok(read('scripts/qa.js').includes("scripts/shortcuts-map-qa.js"),'npm run check runs it');
// History uses the shared command path; the former dedicated push had no producer.
ok(read('ui/app.js').includes("if(id==='history')return historyManager()"),'history still dispatches from the common command');
ok(!read('electron/preload.js').includes('kinan:open-history')&&!read('ui/app-boot.js').includes('onOpenHistory'),'obsolete history push is not exposed or subscribed');
// Old dedicated pushes have no producer. Keep the active shared command and direct toolbar paths.
for(const [command,call] of [['bookmarkMenu',"popupMenu('bookmarks')"],['downloads','downloadManager()'],['find','kex.openFind()'],['tabSearch','tabSearchDialog()']]){
 ok(read('ui/app.js').includes("if(id==='"+command+"')return "+call),command+' stays on the shared command route');
}
ok(read('ui/app-boot.js').includes('api.onCommand?.(receiveCommand)'),'shared command remains subscribed');
ok(read('electron/context-menus.js').includes("if(id==='bookmarks'||id==='settings'){const url=id==='bookmarks'?BOOKMARKS"),'bookmarks shortcut retains its first-party tab');
ok(read('ui/app-events.js').includes("$('bookmarksToolbar').onclick=()=>openBookmarksExplorer()"),'bookmarks toolbar retains its direct action');
for(const [suffix,channel] of [['Bookmarks','bookmarks'],['BookmarkManager','bookmark-manager'],['Downloads','downloads'],['Find','find'],['TabSearch','tab-search']]){
 ok(!read('electron/preload.js').includes('kinan:open-'+channel)&&!read('ui/app-boot.js').includes('onOpen'+suffix),'retired push not exposed or subscribed: '+channel);
}
console.log('PASS shortcuts map (owner 2026-12-12): '+checks+' checks: '+S.commands.length+' defaults in 5 sections, no duplicate or reserved key, Comma, Alt+D / F5 / F3 fixed extras, Ctrl+9 last tab, AltGr and IME left to the page, saved keys kept, both languages, wiring.');
