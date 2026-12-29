'use strict';
// B-T4: the find bar reads the page language through text-utils.js (KINAN_TEXT.lang) instead of its own copy.
// The removed copy is kept here as the reference: both must give the same answer for every document language,
// text-utils.js must load before find-bar.js, and find-bar.js must load with it.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ui=file=>fs.readFileSync(path.join(__dirname,'../ui',file),'utf8');
const REMOVED="()=>document.documentElement.lang==='en'?'en':'ar'";

const documentWith=lang=>({documentElement:{lang},addEventListener(){},removeEventListener(){}});
const contextFor=lang=>{
 const document=documentWith(lang),window={document,KINAN_I18N:{t:(l,k)=>l+':'+k}};
 return vm.createContext({window,document,globalThis:window});
};
const langs=['en','ar','','EN','en-US','En','fr','ur','he',' en',undefined,null,0];
for(const lang of langs){
 const context=contextFor(lang);
 vm.runInContext(ui('text-utils.js'),context);
 const shared=context.window.KINAN_TEXT.lang,removed=vm.runInContext(REMOVED,context);
 assert.equal(shared(),removed(),'same result for document lang '+JSON.stringify(lang));
 assert.ok(['ar','en'].includes(shared()));
 // Read at call time: a later language switch is seen by both.
 context.document.documentElement.lang=lang==='en'?'ar':'en';
 assert.equal(shared(),removed());
}

const find=ui('find-bar.js');
assert.equal(find.includes(REMOVED),false,'find-bar.js keeps no copy of the language helper');
assert.match(find,/const \{lang\}=root\.KINAN_TEXT;/);
assert.equal((find.match(/\blang\(\)/g)||[]).length,1,'the one caller is the t() translation helper');
// 2026-12-17: the words carry their dictionary keys so applyLocale() (ui/app.js) rewrites them on a language change;
// they used to be set once (scripts/find-bar-language-runtime.js checks it live, electron scripts/find-bar-language-runtime.js).
for(const hook of ['node.dataset.i18nAria=key','node.dataset.i18nTitle=key','node.dataset.i18nPlaceholder=key'])assert.ok(find.includes(hook),'find-bar.js sets '+hook);
assert.match(find,/label\(input,'kxFind',\['aria','placeholder'\]\)/,'the input names its kxFind key');
for(const key of ['findPrevious','findNext','findClose'])assert.ok(find.includes("'"+key+"'"),'a find button names its '+key+' key');
const app=ui('app.js');
for(const attr of ['[data-i18n-placeholder]','[data-i18n-aria]','[data-i18n-title]'])assert.ok(app.includes(attr),'applyLocale() still rewrites '+attr);

const html=ui('index.html'),text=html.indexOf('<script src="text-utils.js"></script>'),bar=html.indexOf('<script src="find-bar.js"></script>');
assert.ok(text>0&&bar>text,'text-utils.js loads before find-bar.js in ui/index.html');
assert.equal(html.split('find-bar.js').length,2,'find-bar.js is loaded once');
for(const file of fs.readdirSync(path.join(__dirname,'../ui')).filter(f=>f.endsWith('.html')&&f!=='index.html'))
 assert.equal(ui(file).includes('find-bar.js'),false,file+' does not load find-bar.js without text-utils.js');

// find-bar.js loads with text-utils.js present, and refuses to load silently without it.
const context=contextFor('en');
vm.runInContext(ui('text-utils.js'),context);
vm.runInContext(find,context);
assert.equal(typeof context.window.KINAN_FIND.open,'function');
const bare=contextFor('en');
assert.throws(()=>vm.runInContext(find,bare),/KINAN_TEXT|undefined/);
console.log('PASS find bar language: shared KINAN_TEXT.lang equals the removed copy for '+langs.length+' document languages; load order checked');
