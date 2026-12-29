'use strict';
// Every keyword in the settings search index must exist in both language catalogs; a missing one
// made the search throw (autofillTitle and chromeImport were missing before this test existed).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const I=require('../ui/i18n.js'),src=fs.readFileSync(path.join(__dirname,'..','ui/kinan-experience.js'),'utf8');
const a=src.indexOf('const settingSearchTerms={'),b=src.indexOf('};',a);assert(a>0&&b>a);
const keys=[...src.slice(a,b).matchAll(/'([A-Za-z]\w*)'/g)].map(m=>m[1]);
assert(keys.length>40);
for(const key of keys)for(const lang of ['ar','en'])assert(Object.hasOwn(I.translations[lang],key),'settings search key missing: '+lang+'.'+key);
console.log('OK settings search index: '+keys.length+' keywords exist in Arabic and English.');
