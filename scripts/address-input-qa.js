'use strict';
// Audit 2026-12-06: the address bar opened «3.14» and «file.pdf» as web sites. Typed text without a scheme is a web
// address only when it is localhost, an IP, or a host whose last label is a real top-level domain (IANA list) or a
// local special-use name; anything else is searched. Run: node scripts/address-input-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {addressTarget,isRealTld}=require('../ui/address-input.js');
const search=['3.14','file.pdf','report.docx','notes.txt','setup.exe','image.jpeg','1.5','10.5.3','v1.2.3','e.g','i.e.','hello world','what is 3.14',
 'a..b','-bad.com','foo.','.com','foo.123','12345','node.js'];
for(const value of search)assert.equal(addressTarget(value),null,'searched, not opened: '+value);
const open={
 'example.com':'https://example.com/','www.google.com/search?q=x':'https://www.google.com/search?q=x','my-site.co.uk/path':'https://my-site.co.uk/path',
 'kinan.sa':'https://kinan.sa/','sub.domain.io':'https://sub.domain.io/','nic.bayern':'https://nic.bayern/','github.dev:8080':'https://github.dev:8080/',
 'localhost':'http://localhost/','localhost:3000':'http://localhost:3000/','localhost:3000/app':'http://localhost:3000/app','app.localhost:5173':'http://app.localhost:5173/',
 '127.0.0.1:8080':'http://127.0.0.1:8080/','192.168.1.1':'https://192.168.1.1/','[::1]:3000':'http://[::1]:3000/',
 'printer.local':'https://printer.local/','router.lan':'https://router.lan/','intranet.corp:8443':'https://intranet.corp:8443/',
 'موقع.السعودية':'https://xn--4gbrim.xn--mgberp4a5d4ar/','EXAMPLE.COM':'https://example.com/'};
for(const [value,want] of Object.entries(open))assert.equal(addressTarget(value),want,'opened as a site: '+value);
assert.ok(isRealTld('com')&&isRealTld('sa')&&isRealTld('xn--mgberp4a5d4ar')&&!isRealTld('pdf')&&!isRealTld('14'),'TLD list');
const main=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
assert.ok(/require\('\.\.\/ui\/address-input\.js'\)/.test(main),'the address bar (parseTarget) uses the shared rule');
assert.ok(!/\[\\w-\]\+\(\\\.\[\\w-\]\+\)\+\(:\\d\+\)\?/.test(main),'the old «any dotted word is a site» rule is gone');
console.log('PASS address input: «3.14» and «file.pdf» are searched; localhost, IPs, real and local domains still open.');
