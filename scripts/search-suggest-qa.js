'use strict';
// Search box suggestions (Sami, batch 3): recent searches and pages from KINAN's own history only (no network), filtered
// while typing, removable one by one (history-forget), and nothing in a private window.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const S=require('../ui/suggest-core.js');
const {appSource}=require('./ui-source.js');
assert.equal(S.searchQuery('https://www.google.com/search?q=kinan+browser&hl=ar'),'kinan browser');
assert.equal(S.searchQuery('https://www.google.com.sa/search?q=%D9%83%D9%86%D8%A7%D9%86'),'كنان');
assert.equal(S.searchQuery('https://duckduckgo.com/?q=x'),'x');assert.equal(S.searchQuery('https://www.startpage.com/sp/search?query=y'),'y');
assert.equal(S.searchQuery('https://search.brave.com/search?q=z'),'z');assert.equal(S.searchQuery('https://www.bing.com/search?q=w'),'w');assert.equal(S.searchQuery('https://www.qwant.com/?q=v'),'v');
assert.equal(S.searchQuery('https://www.google.com/maps?q=x'),'','not a results page');assert.equal(S.searchQuery('javascript:alert(1)'),'');
const history=[{url:'https://www.google.com/search?q=Weather+Riyadh',title:'Weather Riyadh - Google',at:9},{url:'https://news.example/a',title:'Riyadh news',at:8},
 {url:'https://www.bing.com/search?q=weather%20riyadh',title:'b',at:7},{url:'https://news.example/a',title:'Riyadh news',at:6},{url:'file:///c:/x',title:'local',at:5}];
assert.deepEqual(S.recent(history).map(x=>x.kind+':'+(x.query||x.url)),['search:Weather Riyadh','history:https://news.example/a'],'newest first, one row per search words and per page, web only');
assert.deepEqual(S.matching(history,'riy').map(x=>x.kind),['search','history']);assert.deepEqual(S.matching(history,'news riyadh').map(x=>x.kind),['history'],'every typed word');
assert.deepEqual(S.matching(history,'   '),[]);
assert(S.forgets({kind:'search',query:'weather riyadh'},history[2])&&!S.forgets({kind:'search',query:'weather'},history[0]));
assert(S.forgets({kind:'history',url:'https://news.example/a'},history[3])&&!S.forgets({kind:'history',url:'https://news.example/b'},history[3]));
const ui=appSource(),html=fs.readFileSync(path.join(__dirname,'../ui/index.html'),'utf8');
assert(html.indexOf('suggest-core.js')>0&&html.indexOf('suggest-core.js')<html.indexOf('src="app.js"'),'the core loads before the shell');
assert(html.includes('id="homeSuggest"'),'the Home box has its list');
assert(ui.includes("const suggestHistory=()=>browser.private?[]:browser.history||[];"),'a private window has no zero-input history');
assert(!/fetch\(|XMLHttpRequest|api\.(?!privateSuggest\(typed\))[a-zA-Z]*[Ss]uggest/.test(['address-suggest.js','clipboard-panel.js'].map(f=>fs.readFileSync(path.join(__dirname,'../ui/features',f),'utf8')).join('\n')+ui.slice(ui.indexOf('// The Home search box:'),ui.indexOf('function closeDownloadsPopover')) /* split plan phase 3: the same code, now in ui/features */),'no network while suggesting');
assert(ui.includes("api.historyForget(item)")&&ui.includes("e.key==='Delete'&&e.shiftKey&&addressSuggestIndex>=0")&&ui.includes("e.key==='Delete'&&e.shiftKey&&homeSuggestIndex>=0"),'× and Shift+Delete remove a row');
assert(ui.includes("$('query').dataset.raised='1';overlay()}refreshHomeSuggest();paintHomeSuggest()});")&&ui.includes("||$('query')?.dataset.raised==='1'")&&ui.includes("refreshAddressSuggest()},0));"),'focus lifts the shell first (0.9.84: lifting after the third letter cut the typing) and offers the recent list');
const policy=require('../electron/channel-policy.js');const pol=policy.POLICY||policy.policy||policy;
assert.equal((pol['history-forget']||{}).private,'deny','history-forget is refused in a private window');
// Focus styling: no ring on text fields, none on the address bar.
const css=fs.readFileSync(path.join(__dirname,'../ui/theme-system.css'),'utf8');
assert(css.includes('body:not(.kx-high-contrast) .address:focus-within{border-color:transparent;box-shadow:none}'),'the address bar takes no outline');
assert(/body:not\(\.kx-high-contrast\) :is\(input:not\([^)]*\)[^{]*\):is\(:focus,:focus-visible\)\{outline:0\}/.test(css),'text fields: no outline on focus');
// Typing direction (batch 3 item 6): first strong letter decides, an empty field follows the interface.
{
 const start=ui.indexOf('const RTL_LETTER='),end=ui.indexOf('function syncTypingDir');assert(start>0&&end>start);
 const make=dir=>new Function('document',ui.slice(start,end)+';return typingDir;')({documentElement:{dir}});
 const ar=make('rtl'),en=make('ltr');
 assert.equal(ar(''),'rtl');assert.equal(en(''),'ltr');assert.equal(ar('hello'),'ltr');assert.equal(en('مرحبا'),'rtl');
 assert.equal(en('  123 مرحبا hi'),'rtl','digits and spaces are not strong');assert.equal(ar('123 kinan طقس'),'ltr');
 assert(ui.includes("const typing=document.activeElement===input&&(input.value===''||addressTyped()!=='');"),'the address keeps its centred LTR address until typing');
}
// Batch 4: hovering never moves a row (the × keeps its room, hidden by visibility, never by display), and the open list
// and its field are one card (outline laid from the field's top edge, the field keeps only its top corners).
{
 const v2=fs.readFileSync(path.join(__dirname,'../ui/experience-v2.css'),'utf8');
 assert(/\.address-suggest-remove\{position:absolute;[^}]*visibility:hidden\}/.test(v2)&&v2.includes('.address-suggest-row:is(:hover,.selected) .address-suggest-remove{visibility:visible}'),'the × shows without changing the row');
 assert(!/\.address-suggest-row:[^{]*\{[^}]*display:none/.test(v2)&&!/address-suggest-remove\{display:none/.test(v2),'nothing in a row is added or removed on hover');
 assert(/\.address-suggest-row\{[^}]*min-height:40px/.test(v2)&&v2.includes('.address-suggest-row:has(.address-suggest-remove){padding-inline-end:42px}'));
 assert(ui.includes("box.innerHTML='<div class=\"address-suggest-list'+unfold+'\" data-km-hl=\".address-suggest-row\" data-km-hl-list>'+rows+'</div>';field.classList.add('suggest-open');")&&ui.includes("top:r.top+'px'")&&ui.includes("paddingTop:Math.max(0,r.height-1)+'px'"),'one card from the field top');
 assert(ui.includes("function hideSuggestCard(box,field){box.hidden=true;box.innerHTML='';field?.classList.remove('suggest-open')}"),'closing gives the field its own look back');
 assert(/\.address-suggest\{[^}]*background:transparent;[^}]*pointer-events:none\}/.test(v2)&&/\.address-suggest-list\{pointer-events:auto;/.test(v2),'the field under the outline still takes the mouse');
 const ts=fs.readFileSync(path.join(__dirname,'../ui/theme-system.css'),'utf8');
 assert(!/[,(]\.address-suggest[,)]/.test(ts),'no surface or opaque fill on the outline itself (it lies over the field)');
}
console.log('PASS search suggestions: local history only, recent on focus, filtered while typing, × / Shift+Delete forget, private offered nothing; focus without rings.');
