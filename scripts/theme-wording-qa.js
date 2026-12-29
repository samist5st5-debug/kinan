'use strict';
// Wording: the interface says سمة/سمات, never ثيم/ثيمات (Sami, 2026-11-11). The old words survive only as search
// aliases (command-actions.js, command-parser.js and the settings search words), so they still find the page.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const I18N=require('../ui/i18n.js');
const bad=[];
for(const [locale,table] of Object.entries(I18N.translations))
 for(const [key,value] of Object.entries(table))if(/ثيم/.test(String(value)))bad.push(locale+'.'+key+': '+value);
const html=fs.readFileSync(path.join(root,'ui','index.html'),'utf8');
for(const m of html.matchAll(/[^<>"']*ثيم[^<>"']*/g))bad.push('index.html: '+m[0].trim());
assert.deepEqual(bad,[],'visible text must say سمة/سمات, not ثيم:\n'+bad.join('\n'));
console.log('PASS theme wording: no visible label says ثيم or ثيمات; the old words remain search aliases only.');
