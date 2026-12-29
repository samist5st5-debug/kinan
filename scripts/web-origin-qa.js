'use strict';
// Audit 2026-12-06: the "web origin of an address" helper existed three times (autofill-policy.js, external-links.js,
// popup-policy.js). One shared helper (electron/web-origin.js) now serves all three with the same answers. Password
// matching (autofill-policy.js sameSite: exact host, www folded) is untouched. Run: node scripts/web-origin-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webOrigin}=require('../electron/web-origin.js');
const A=require('../electron/vault/autofill-policy.js'),P=require('../electron/popup-policy.js');
const cases={'https://Example.com:443/a?b#c':'https://example.com','http://x.example:8080/':'http://x.example:8080','https://www.bank.example/login':'https://www.bank.example',
 'file:///C:/x':'','javascript:alert(1)':'','about:blank':'','data:text/html,x':'','not a url':'','':'',[undefined]:'',
 'blob:https://shop.example/1234':'','ftp://x.example/':'','https://xn--4gbrim.example/':'https://xn--4gbrim.example'};
for(const [value,want] of Object.entries(cases)){
 assert.equal(webOrigin(value),want,'web origin of '+value);assert.equal(A.webOrigin(value),want,'autofill: '+value);
}
// The popup rule also accepts the page-made blob: of a web page (its creator's origin), as before.
assert.equal(webOrigin('blob:https://shop.example/1234',{blob:true}),'https://shop.example');
assert.equal(P.webOrigin('blob:https://shop.example/1234'),'https://shop.example');
assert.equal(P.webOrigin('blob:null/1234'),'');assert.equal(P.webOrigin('https://a.example/x'),'https://a.example');
assert.equal(webOrigin(null),'');assert.equal(webOrigin({toString:()=>'https://o.example/p'}),'https://o.example');
// Exact-host password matching is unchanged.
assert.equal(A.sameSite('https://www.shop.example','https://shop.example'),true);
assert.equal(A.sameSite('https://login.shop.example','https://shop.example'),false);
const read=f=>fs.readFileSync(path.join(__dirname,'..','electron',f),'utf8');
for(const f of ['vault/autofill-policy.js','external-links.js','popup-policy.js']){
 assert.ok(!/function webOrigin\(/.test(read(f)),f+' has no copy of its own');
 assert.ok(new RegExp(`require\\('${f.includes('/')?'\\.\\.':'\\.'}\\/web-origin\\.js'\\)`).test(read(f)),f+' uses the shared helper');
}
// Downloads (download-state.js siteOf: the site a download came from, a page-made blob: counting as its page) use the
// same helper with {blob:true}; the answers are the ones the old copy gave (recorded from it, 2026-12-07).
{const D=require('../electron/download-state.js');
 const site={'blob:https://web.whatsapp.com/9f2c':'https://web.whatsapp.com','https://Example.COM:443/a?b':'https://example.com',
  'http://127.0.0.1:8766/file.zip':'http://127.0.0.1:8766','https://xn--4gbrim.example/x':'https://xn--4gbrim.example','blob:null/1234':'',
  'blob:file:///x':'','file:///C:/x.zip':'','data:application/pdf;base64,AA':'','ftp://x.example/a':'','not a url':'','':'',[undefined]:''};
 for(const [value,want] of Object.entries(site)){assert.equal(D.siteOf(value),want,'download site of '+value);assert.equal(webOrigin(value,{blob:true}),want,'blob origin of '+value)}
 assert.equal(D.siteOf(undefined),'');assert.equal(D.siteOf(null),'');
 assert.ok(!/new URL\(/.test(/function siteOf[^\n]*/.exec(read('download-state.js'))?.[0]||''),'download-state.js siteOf has no URL parsing of its own');
 assert.ok(/require\('\.\/web-origin\.js'\)/.test(read('download-state.js')),'download-state.js uses the shared helper');}
console.log('PASS web origin: one shared helper for autofill, external links and popups; same answers, password matching unchanged.');
