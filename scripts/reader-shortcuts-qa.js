'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const S=require('../ui/shortcuts.js'),I=require('../ui/i18n.js');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8').replace(/\r\n/g,'\n');
const byId=id=>S.commands.find(c=>c.id===id);
// Reader mode, page source and developer tools are ordinary commands: listed, configurable, conflict-checked.
// The owner's map (2026-12-12): reader mode on F9 (it was Ctrl+Alt+R).
assert.deepEqual([byId('reader').defaultKey,byId('viewSource').defaultKey,byId('devTools').defaultKey],['F9','Ctrl+U','F12']);
assert.deepEqual(S.bindings(null),S.defaults(),'the defaults are all valid and unique');
const ev=(code,key,mods={})=>({code,key,ctrlKey:!!mods.ctrl,altKey:!!mods.alt,shiftKey:!!mods.shift});
assert.equal(S.match(null,ev('F9','F9')),'reader');assert.equal(S.match(null,ev('KeyR','r',{ctrl:true,alt:true})),null,'the old Ctrl+Alt+R is free (AltGr types with Ctrl+Alt)');
assert.equal(S.match(null,ev('KeyU','u',{ctrl:true})),'viewSource');
assert.equal(S.match(null,ev('F12','F12')),'devTools');
assert.equal(S.match(null,ev('KeyR','r',{ctrl:true})),'reload','Ctrl+R is still reload');
assert.equal(S.change(null,'reader','Ctrl+U').error,'shortcutConflict','a taken key is refused');
assert.equal(S.change(null,'reader','Ctrl+U').command,'ctxViewSource','and the message names the command that has it');
assert.equal(S.change(null,'reader','Ctrl+F6').ok,true);assert.equal(S.change(null,'devTools','').ok,true,'any of them can be switched off');
assert.equal(S.change(null,'viewSource','Ctrl+C').error,'shortcutReserved');
const moved=S.change(null,'reader','Ctrl+F6').bindings;
assert.equal(S.match(moved,ev('F9','F9')),null,'the old key does nothing once it is changed');assert.equal(S.match(moved,ev('F6','F6',{ctrl:true})),'reader');
// Text: every label and the page's own strings exist in both languages.
for(const key of ['readerEnter','ctxViewSource','shortcutDevTools','shortcutFixedTitle','shortcutExitFullscreen','kxToolbarHark'])for(const lang of ['ar','en'])assert(I.translations[lang][key],'missing '+lang+'.'+key);
assert.equal(I.translations.en.readerEnter,'Reader mode');assert.equal(I.translations.en.shortcutDevTools,'Developer tools');
assert(!/[A-Za-z]/.test(I.translations.ar.shortcutDevTools+I.translations.ar.shortcutFixedTitle+I.translations.ar.shortcutExitFullscreen),'Arabic text has no Latin letters');
// Wiring.
const main=read('electron/main.js')+require('./ipc-modules-source.js'),app=appSource(),kx=read('ui/kinan-experience.js');
assert(main.includes("if(id==='viewSource')return !!wc&&openViewSource(p,wc);")&&main.includes("if(id==='devTools')return !!wc&&toggleDevTools(wc);"),'the commands run in the main process');
assert(main.includes("if(input.control&&input.shift&&!input.alt&&/^i$/i.test(input.key)){event.preventDefault();toggleDevTools(wc);return}")&&!main.includes("input.key==='F12'||"),'F12 and Ctrl+U are rebindable; Ctrl+Shift+I stays as a fixed extra');
assert(main.includes("accelerator:shortcutHint('viewSource')")&&main.includes("accelerator:shortcutHint('devTools')"),'the page menu shows the real keys');
assert(app.includes("if(id==='reader')return toggleReader();")&&app.includes('toggleReader:()=>toggleReader()'),'the reader command reaches the page');
assert(kx.includes("['reader','readerEnter','',\"file\"]")&&kx.includes("reader:'reader',")&&kx.includes("if(name==='reader')return h.toggleReader?.();"),'the ☰ menu has a reader item with its shortcut');
assert(kx.includes('function fixedShortcutsHTML(){')&&kx.includes("['kxToolbarHark','Ctrl+Shift+H']")&&kx.includes("['shortcutDevTools','Ctrl+Shift+I']")&&kx.includes('+fixedShortcutsHTML());'),'the shortcuts page also lists the fixed ones');
// Commands added for the newer features: a default from the owner's map (2026-12-12), runnable, named in both languages.
const added={quickPeek:'Alt+Q',homeColor:'Ctrl+F7',detachAccount:'Ctrl+F8',verticalTabs:'Ctrl+Shift+Comma',priceWatch:'Alt+H'};
for(const [id,key] of Object.entries(added)){const c=byId(id);assert(c,'command missing: '+id);assert.equal(c.defaultKey,key,id+' defaults to '+key);assert.equal(S.change(null,id,'Ctrl+F6').ok,true,id+' can be given another key')}
for(const [id,label] of [['address','shortcutAddress'],['splitView','shortcutSplitView'],['bookmarkBar','shortcutBookmarkBar']])assert.equal(byId(id).label,label,id+' says what it does');
for(const label of [...S.commands.map(c=>c.label),'quickPeekNoLink','kxHomeColor','commandFeature_homeGradient','kxSplitSeparate','kxLookAccent_background','commandDetachAccount','commandDoneDetach','commandNoAccountGroup']){
 for(const lang of ['ar','en'])assert(I.translations[lang][label],'missing '+lang+'.'+label);
 assert(!/[A-Za-z]/.test(I.translations.ar[label].replace(/\{[a-z]+\}/g,'')),'Latin letters in Arabic: '+label);
}
// Ctrl+Shift+H (Hark) and Ctrl+Shift+I (developer tools) are handled before the commands, so no command may take them.
for(const key of ['Ctrl+Shift+H','Ctrl+Shift+I'])assert.equal(S.change(null,'quickPeek',key).error,'shortcutReserved',key+' would never reach a command');
for(const line of ["if(id==='homeColor')","if(id==='detachAccount')","if(id==='quickPeekNoLink')"])assert(app.includes(line),'the shell runs it: '+line);
assert(main.includes("if(id==='quickPeek')"),'Quick Peek by keyboard runs in the main process');
assert(!app.includes("t('hbNoteNew')+' (Ctrl+Alt+M)'"),'the note tip shows the key the person set');
console.log('PASS reader menu and shortcuts: commands, defaults, matching, rebinding and conflicts, texts in both languages, wiring.');
