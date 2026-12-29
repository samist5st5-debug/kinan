(function(root){
'use strict';
// One registry for native pages, browser chrome and every displayed shortcut.
// The owner's map (2026-12-12, «اختصارات كنان»), in its five sections and in the order the settings page lists them.
// Free of Windows, the IME and AltGr: no default uses Ctrl+Alt (AltGr types with it), and Alt+letter keys are ones
// Chrome and Edge leave free (Chrome keeps Alt+D, Alt+F and Alt+E; KINAN has no menu bar for Alt to open).
const commands=[
 // Tabs and navigation
 ['newTab','newTab','Ctrl+T','tabs'],['closeTab','closeTab','Ctrl+W','tabs'],['restoreTab','tabRestoreClosed','Ctrl+Shift+T','tabs'],
 ['nextTab','shortcutNextTab','Ctrl+Tab','tabs'],['previousTab','shortcutPreviousTab','Ctrl+Shift+Tab','tabs'],
 // Ctrl+1…8 the tab at that place, Ctrl+9 the last tab (as in Chrome).
 ...Array.from({length:9},(_,i)=>['tab'+(i+1),'shortcutTab'+(i+1),'Ctrl+'+(i+1),'tabs']),
 ['address','shortcutAddress','Ctrl+L','tabs'],['reload','reload','Ctrl+R','tabs'],
 ['hardReload','shortcutHardReload','Ctrl+Shift+R','tabs'],
 ['back','back','Alt+Left','tabs'],['forward','forward','Alt+Right','tabs'],['home','home','Alt+Home','tabs'],
 ['tabSearch','tabSearchTitle','Ctrl+Shift+A','tabs'],['newAfter','tabNewBeside','Alt+T','tabs'],['duplicate','tabDuplicate','Ctrl+Shift+K','tabs'],
 ['pin','tabPin','Alt+X','tabs'],['mute','tabMute','Ctrl+M','tabs'],['group','tabGroupNew','Alt+G','tabs'],
 ['moveTabLeft','shortcutMoveTabLeft','Ctrl+Shift+PageUp','tabs'],['moveTabRight','shortcutMoveTabRight','Ctrl+Shift+PageDown','tabs'],
 ['verticalTabs','shortcutVerticalTabs','Ctrl+Shift+Comma','tabs'],['quickPeek','shortcutQuickPeek','Alt+Q','tabs'],
 ['detachAccount','commandDetachAccount','Ctrl+F8','tabs'],
 // The page
 ['find','kxFind','Ctrl+F','page'],['bookmark','bookmark','Ctrl+D','page'],['save','kxSavePage','Ctrl+S','page'],['print','kxPrint','Ctrl+P','page'],
 ['printNative','kxPrintNative','Ctrl+Shift+P','page'],
 ['zoomIn','shortcutZoomIn','Ctrl+Plus','page'],['zoomOut','shortcutZoomOut','Ctrl+Minus','page'],['zoomReset','shortcutZoomReset','Ctrl+0','page'],
 ['fullscreen','kxFullScreen','F11','page'],['reader','readerEnter','F9','page'],['readerHighlight','shortcutReaderHighlight','Ctrl+F9','page'],
 ['translate','ctxTranslatePage','Ctrl+Q','page'],
 // «مظهر الموقع»: one window for the site's dark mode and its saved look.
 ['siteStyles','siteStyles','Ctrl+Shift+Y','page'],
 ['pageBehavior','shortcutPageBehavior','Alt+O','page'],['siteNote','shortcutSiteNote','Alt+J','page'],
 ['pictureInPicture','shortcutPictureInPicture','Alt+P','page'],
 ['viewSource','ctxViewSource','Ctrl+U','page'],['devTools','shortcutDevTools','F12','page'],
 // Tools
 ['commandBar','commandBarTitle','Ctrl+E','tools'],['splitView','shortcutSplitView','F8','tools'],['captureVisible','screenshotModeVisible','Ctrl+Shift+1','tools'],
 ['captureRegion','screenshotModeRegion','Ctrl+Shift+2','tools'],
 ['captureFull','screenshotModeFull','Ctrl+Shift+3','tools'],
 ['captureHistory','screenshotHistory','Ctrl+Shift+4','tools'],
 ['captureVideo','screenshotModeVideo','Ctrl+Shift+5','tools'],
 ['screenshot','screenshotTitle','Ctrl+Shift+S','tools'],
 // PDF editor (owner 2026-12-08): free in KINAN, Chrome, Edge and Windows' common keys (PROPOSAL.ar.md §5.3).
 ['pdfEditor','pdfEditorTitle','Ctrl+Shift+F','tools'],
 // Clipboard manager (owner 2026-12-11): also reachable when a narrow address field hides its icon.
 ['clipboard','clipboardTitle','Alt+C','tools'],['mediaPanel','mediaPanelTitle','Alt+I','tools'],
 ['canvas','canvasTitle','Ctrl+Shift+6','tools'],['notes','shortcutNotes','Alt+N','tools'],['stickyNote','shortcutStickyNote','Alt+M','tools'],
 ['sessions','sessionsTitle','Alt+S','tools'],['floatingBrowser','kxFloatingBrowser','Alt+W','tools'],['snapLayouts','snapLayoutsTitle','Alt+L','tools'],
 ['bookmarkMenu','bookmarks','Alt+B','tools'],['bookmarks','bookmarkManager','Ctrl+Shift+O','tools'],['bookmarkBar','shortcutBookmarkBar','Ctrl+Shift+B','tools'],
 ['history','history','Ctrl+H','tools'],['downloads','downloads','Ctrl+J','tools'],
 // Add-ons
 ['adblockSite','shortcutAdblockSite','Alt+A','extensions'],['privateNetwork','shortcutPrivateNetwork','Alt+U','extensions'],
 ['videoSkip','shortcutVideoSkip','Alt+Y','extensions'],['videoTranslate','shortcutVideoTranslate','Ctrl+F11','extensions'],
 ['priceWatch','priceWatchTitle','Alt+H','extensions'],['coupons','shortcutCoupons','Alt+K','extensions'],['extensions','kxExtensions','Ctrl+Shift+E','extensions'],
 // Windows and settings
 ['newWindow','kxNewWindow','Ctrl+N','windows'],['privateWindow','privateWindow','Ctrl+Shift+N','windows'],['closeWindow','shortcutCloseWindow','Ctrl+Shift+W','windows'],
 ['settings','settings','Ctrl+Comma','windows'],['passwords','vaultTitle','Alt+V','windows'],['privacy','kxPrivacy','Ctrl+Shift+Delete','windows'],
 ['siteAppsInstall','siteAppsInstallCurrent','Ctrl+F2','windows'],['homeColor','shortcutHomeColor','Ctrl+F7','windows']
].map(([id,label,defaultKey,section])=>Object.freeze({id,label,defaultKey,section}));
const sections=Object.freeze(['tabs','page','tools','extensions','windows']);
// Extra fixed keys, as in Chrome: they always work beside the command's own key, are not edited, and no command can take
// them. F3 finds the next match (it opens the find bar when it is closed).
const alternates=Object.freeze([['Alt+D','address','address'],['F5','reload','reload'],['F3','findNext','find']]
 .map(([key,id,command])=>Object.freeze({key,id,command})));
const alternateFor=command=>alternates.filter(a=>a.command===command).map(a=>a.key);
const aliases={ArrowLeft:'Left',ArrowRight:'Right',ArrowUp:'Up',ArrowDown:'Down',' ':'Space',Esc:'Escape',
 '+':'Plus','=':'Plus','-':'Minus','_':'Minus',Add:'Plus',Subtract:'Minus',Del:'Delete',',':'Comma','<':'Comma'};
// Codes, so the same physical key reads the same on every layout and on the numeric pad.
const codes={Equal:'Plus',NumpadAdd:'Plus',Minus:'Minus',NumpadSubtract:'Minus',Delete:'Delete',Insert:'Insert',Comma:'Comma'};
function normalize(raw){
 if(typeof raw!=='string'||raw.length>60)return '';
 const parts=raw.split('+'),key=parts.pop();
 if(!key||!parts.every(k=>['Ctrl','Alt','Shift'].includes(k))||new Set(parts).size!==parts.length)return '';
 const k=aliases[key]||key;
 if(!/^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Tab|Left|Right|Up|Down|Home|End|PageUp|PageDown|Space|Plus|Minus|Comma|Delete|Insert)$/.test(k))return '';
 const mods=['Ctrl','Alt','Shift'].filter(k=>parts.includes(k));
 return [...mods,k].join('+');
}
function reserved(key){
 if(!key)return false;
 const parts=key.split('+'),k=parts.at(-1);
 // Leave input-language switching, AltGr, window commands and text editing to Windows.
 if(k==='Space'||(parts.includes('Alt')&&(parts.length>2||k==='Tab'||k==='F4')))return true;
 if(parts.length===1&&!/^F(?:[1-9]|1[0-2])$/.test(k))return true;
 if(parts.length===2&&parts[0]==='Shift')return true;
 return /^(Ctrl\+(?:[ACVXYZ]|Insert)|F1|F10|Ctrl\+Shift\+[HIZ])$/.test(key);
}
function defaults(){return Object.fromEntries(commands.map(c=>[c.id,c.defaultKey]))}
function bindings(raw){
 const result=defaults();
 // 0.9.164 had a second command, siteDark, for the same window. A key the person chose for it moves here unless they
 // also chose one for this command. Its old default (Ctrl+Alt+G, held system-wide by Google Drive) is dropped.
 if(raw&&typeof raw==='object'&&raw.siteDark&&normalize(raw.siteDark)!=='Ctrl+Alt+G'&&(raw.siteStyles===undefined||raw.siteStyles===result.siteStyles)
  &&!commands.some(c=>c.id!=='siteStyles'&&normalize(raw[c.id])===normalize(raw.siteDark)))raw={...raw,siteStyles:raw.siteDark};
 const used=new Set(alternates.map(a=>a.key)),assigned=new Set();
 // Keep valid explicit choices, including an intentional empty binding.
 for(const {id} of commands){
  const saved=raw?.[id],key=normalize(saved);
  if(saved!==''&&(!key||reserved(key)||used.has(key)||key===result[id]))continue;
  result[id]=key;assigned.add(id);if(key)used.add(key);
 }
 for(const {id,defaultKey} of commands)if(!assigned.has(id)){
  result[id]=used.has(defaultKey)?'':defaultKey;
  if(result[id])used.add(result[id]);
 }
 return result;
}
function change(current,id,raw){
 if(!commands.some(c=>c.id===id))return {ok:false,error:'shortcutInvalid'};
 const key=raw===''?'':normalize(raw);
 if(raw!==''&&!key)return{ok:false,error:'shortcutInvalid'};
 if(reserved(key))return{ok:false,error:'shortcutReserved'};
 // A fixed extra key (Alt+D, F5, F3) belongs to its command for good.
 const fixed=key&&alternates.find(a=>a.key===key);
 if(fixed)return{ok:false,error:'shortcutConflict',command:commands.find(c=>c.id===fixed.command).label};
 const next=bindings(current),conflict=key&&commands.find(c=>c.id!==id&&next[c.id]===key);
 if(conflict)return{ok:false,error:'shortcutConflict',command:conflict.label};
 next[id]=key;return{ok:true,bindings:next};
}
function fromEvent(e){
 // AltGr (and Ctrl+Alt on layouts that type with it) stays the page's: the renderer says so through getModifierState,
 // Electron's before-input-event through its modifiers list.
 if(e.isComposing||e.metaKey||e.meta||e.getModifierState?.('AltGraph')||(Array.isArray(e.modifiers)&&e.modifiers.includes('altgraph')))return '';
 const code=e.code||'',raw=e.key||'';
 const key=/^Key[A-Z]$/.test(code)?code.slice(3):/^Digit[0-9]$/.test(code)?code.slice(5):codes[code]||aliases[raw]||(/^.$/.test(raw)?raw.toUpperCase():raw);
 return normalize([e.ctrlKey||e.control?'Ctrl':'',e.altKey||e.alt?'Alt':'',e.shiftKey||e.shift?'Shift':'',key].filter(Boolean).join('+'));
}
function match(raw,e){
 const key=fromEvent(e);if(!key||reserved(key))return null;const b=bindings(raw);
 return commands.find(c=>b[c.id]===key)?.id||alternates.find(a=>a.key===key)?.id||null;
}
// What a key runs: a command's id, or a fixed extra key's own id (findNext).
const runnable=id=>commands.some(c=>c.id===id)||alternates.some(a=>a.id===id);
const api=Object.freeze({commands,sections,alternates,alternateFor,runnable,defaults,bindings,change,normalize,reserved,fromEvent,match});
if(typeof module==='object'&&module.exports)module.exports=api;else root.KINAN_SHORTCUTS=api;
})(typeof window==='object'?window:globalThis);
