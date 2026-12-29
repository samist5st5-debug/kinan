'use strict';
// Readable text (0.9.118): the smallest text in Settings, the bookmarks pages and the bookmark manager was 10-11px.
// These spots flow freely (no fixed height), so they now use 12px. The compact Home cards (clubs, price watch, dates)
// keep their sizes until they are checked on screen (fixed heights there).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const css=f=>fs.readFileSync(path.join(__dirname,'..','ui',f),'utf8');
const spots=[
 ['bookmarks-explorer.css','.bm-folder small'],['bookmarks-explorer.css','.bm-status'],
 ['experience-v2.css','.kx-toggle,.kx-select,.kx-permission'],['experience-v2.css','.kx-choices button'],
 ['experience-v2.css','.kx-privacy-actions .kx-action'],['experience-v2.css','.kx-metric span'],['experience-v2.css','.kx-vpn-row'],
 ['experience-v2.css','.kx-range output'],['experience-v2.css','.kx-subgroup>strong'],['experience-v2.css','.kx-cookie-row small'],
 ['tab-management.css','.bookmark-manage-details small'],
];
for(const [file,selector] of spots){
 // The last rule for this selector that sets a font size is the one that applies (cascade order).
 const text=css(file),rules=[];let at=-1;while((at=text.indexOf(selector+'{',at+1))>=0)if(at===0||/[}\n ]/.test(text[at-1]))rules.push(text.slice(at,text.indexOf('}',at)));
 const rule=rules.filter(r=>/font-size:/.test(r)).at(-1)||'';assert(rule,file+': '+selector+' found');
 const size=Number((rule.match(/font-size:(\d+(?:\.\d+)?)px/)||[])[1]);
 assert(size>=12,selector+' is at least 12px (is '+size+'px)');
}
console.log('PASS font minimum: '+spots.length+' Settings / bookmarks text spots at 12px or more.');
