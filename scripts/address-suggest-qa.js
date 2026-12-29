'use strict';
const {appSource}=require('./ui-source.js');
// Address bar suggestions: local only (tabs, bookmarks, history), keyboard and click wiring.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const app=appSource(),html=read('ui/index.html');
const start=app.indexOf('// Address bar suggestions:'),end=app.indexOf("$('address').addEventListener('input'",start);
const code=app.slice(start,end);
assert(start>0&&end>start);
assert(!/api\.(?!activate\(|privateSuggest\(typed\))[a-zA-Z]+\(/.test(code),'only local private matches and tab activation use IPC');
assert(code.includes("add({id:tab.id,title:tab.title,url:tab.url},3,'tab')")&&code.includes(",4,'bookmark')")&&code.includes(",4,'history')"),'tabs, bookmarks, history with limits');
assert(code.includes('words.every(w=>text.includes(w))'),'every typed word must match');
// The one addition: Enter on a PDF editor tab's own file name keeps the editor; every other Enter navigates as before.
assert(app.includes("const picked=addressSuggestions[addressSuggestIndex];closeAddressSuggest();\n  if(picked){openAddressSuggestion(picked);return}\n  // Enter on a PDF editor tab's own file name keeps the editor (and its changes) as it is.\n  if(current()?.pdfEditor&&addressTarget()===tabAddress(current())){$('address').blur();return}\n  navigate(addressTarget());"),'Enter without a highlighted suggestion behaves exactly as before (outside the PDF editor\'s own file name)');
assert(html.includes('id="addressSuggest"')&&html.includes('role="combobox" aria-autocomplete="list" aria-controls="addressSuggest"'));
assert(/function hasOpenOverlay\(\)\{[\s\S]{0,600}'addressSuggest'/.test(app),'the list raises the shell above the page');
const ipc=read('electron/window-tabs-ipc.js');
assert(/if\(p\.overlayOpen&&!p\.overlayPassive&&!p\.win\.webContents\.isDestroyed\(\)\)\{[\s\S]{0,700}p\.win\.webContents\.focus\(\);\s*\}/.test(ipc),'the lifted shell keeps the keyboard (only the passive tab hover card leaves it on the page)');
assert(app.includes("$('address').addEventListener('focus',()=>{if($('address').dataset.raised!=='1'){$('address').dataset.raised='1';overlay()}});")&&app.includes("||$('address')?.dataset.raised==='1'"),'the shell is lifted when the address gets focus, never between two letters');
assert(app.includes("if(!addressClickFocus&&c&&Date.now()-c.at<1500&&c.value===a.value&&c.start!==null)")&&app.includes('a.setSelectionRange(c.start,c.end)'),'typing keeps its caret when the shell is lifted');
assert(app.includes("if(a.selectionStart===a.selectionEnd){a.select();keepAddressCaret()}"),'the first click selects the whole address');
console.log('OK address bar suggestions: local tabs/bookmarks/history, switch to tab, keyboard, Enter unchanged without a pick, caret kept while typing, first click selects all.');
