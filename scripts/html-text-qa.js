'use strict';
// Pure rendering: no Electron, screen enumeration, or shared desktop.
const assert=require('node:assert/strict');
const {escapeHtml}=require('../electron/html-text');
const {pickerHtml}=require('../electron/screen-share');
const {renderDocument}=require('../electron/reader-mode');
const label="Planning & QA <draft> \"today\" 'local' \u0627\u062e\u062a\u0628\u0627\u0631";
const escaped='Planning &amp; QA &lt;draft&gt; &quot;today&quot; &#39;local&#39; \u0627\u062e\u062a\u0628\u0627\u0631';
assert.equal(escapeHtml(label),escaped);
assert.equal(escapeHtml(null),'');
assert.equal(escapeHtml(0),'0');
for(const rtl of [false,true]){
 const html=pickerHtml({title:label,groups:[{label,items:[{name:label}]}],audio:true,rtl,text:{cancel:label,share:label,audio:label},look:{}});
 assert(html.includes('<title>'+escaped+'</title>'));
 assert(html.includes('<h2>'+escaped+'</h2>'));
 assert(html.includes('<span dir="auto">'+escaped+'</span>'));
 assert(html.includes('aria-label="'+escaped+'"'));
 assert(!html.includes(label));
 assert(html.includes('<html dir="'+(rtl?'rtl':'ltr')+'">'));
}
const reader=renderDocument({article:{title:label,lang:'ar',html:'<p>Article</p>'},url:'https://fixture.example/reader'});
assert(reader.includes('<title>'+escaped+'</title>'));
assert(!reader.includes(label));
console.log('PASS shared HTML text: ordinary punctuation, RTL, quoted attributes and empty values');
