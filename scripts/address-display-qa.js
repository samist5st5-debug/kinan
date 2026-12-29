'use strict';
// The address field shows Arabic host names and paths readably; the real address is untouched.
const assert=require('assert');const fs=require('fs');const path=require('path');
const root=path.join(__dirname,'..');
const {displayAddress}=require('../ui/address-display.js');
const cases=[
 ['https://xn--mgbh0fb.xn--kgbechtv/','https://مثال.إختبار/','Arabic IDN host shown in Arabic'],
 ['https://ar.wikipedia.org/wiki/%D9%85%D9%83%D8%A9','https://ar.wikipedia.org/wiki/مكة','Arabic path decoded'],
 ['https://xn--80ak6aa92e.com/','https://xn--80ak6aa92e.com/','non-Arabic IDN stays punycode (no homograph)'],
 ['https://xn--mgbh0fb-ehz.com/','https://xn--mgbh0fb-ehz.com/','mixed-script label stays punycode'],
 ['https://a.com/%20x%2F%3F','https://a.com/%20x%2F%3F','ASCII escapes keep their meaning'],
 ['https://a.com/%E2%80%AEevil','https://a.com/%E2%80%AEevil','direction override stays encoded'],
 ['https://a.com/%D8','https://a.com/%D8','broken UTF-8 stays encoded'],
 ['kinan://home','kinan://home','internal pages untouched'],
 ['https://user@xn--mgbh0fb.com:8080/x','https://user@مثال.com:8080/x','userinfo and port kept'],
];
for(const [input,expected,label] of cases)assert.strictEqual(displayAddress(input),expected,label);
const events=require('./ui-source.js').partSource('app-events.js'),toolbar=require('./ui-source.js').partSource('app-toolbar.js');
assert(events.includes('navigate(addressTarget());'),'Enter navigates to the real address');
assert(/addEventListener\('copy'/.test(events)&&/addEventListener\('dragstart'/.test(events),'copy and drag give the real address');
// tabAddress() is the tab's url, or for a PDF editor tab the file it edits (its path or address), never its token.
assert(toolbar.includes("showAddress(home?'':tabAddress(current()))")&&toolbar.includes("function tabAddress(tab){return tab?.pdfEditor?String(tab.pdfSource||''):String(tab?.url||'')}"),'toolbar shows the display form');
assert(fs.readFileSync(path.join(root,'ui/index.html'),'utf8').indexOf('address-display.js')<fs.readFileSync(path.join(root,'ui/index.html'),'utf8').indexOf('src="app.js"'),'loaded before app.js');
console.log('PASS address display: Arabic hosts/paths readable, homographs and ASCII escapes kept, Enter/copy/drag use the real address.');
