'use strict';
// The shell page has a Content Security Policy: only KINAN's own script files run, so a page title, file name or
// bookmark that slipped past esc() can never execute (checked in Chromium: an injected onerror handler, a
// javascript: link and an inline <script> do not run). Forms never submit natively. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const html=read('ui/index.html'),m=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
assert(m,'CSP meta present');assert(html.indexOf(m[0])<html.indexOf('<link rel="stylesheet"'),'before any stylesheet or script');
const csp=Object.fromEntries(m[1].split(';').map(x=>x.trim().split(/\s+/)).map(([k,...v])=>[k,v]));
assert.deepEqual(csp['default-src'],["'none'"]);assert.deepEqual(csp['script-src'],["'self'",'file:'],'no inline or eval scripts');
for(const k of ['object-src','base-uri','form-action','frame-src','worker-src'])assert.deepEqual(csp[k],["'none'"],k);
assert(!csp['connect-src'].some(x=>/^https?:/.test(x)),'the shell itself never connects to the network');
assert(!/<script>(?!<\/script>)/.test(html)&&!/\son[a-z]+="/.test(html),'no inline scripts or handlers in the page');
for(const f of [...fs.readdirSync(path.join(__dirname,'..','ui')),...fs.readdirSync(path.join(path.join(__dirname,'..','ui'),'features')).map(f=>'features/'+f)] /* + split plan phase 3 parts */.filter(f=>f.endsWith('.js'))){
 const s=read('ui/'+f);assert(!/['" ]on(?:click|load|error|change|input|submit|mouse\w+|key\w+)=\\?["']/.test(s),'no inline handler markup built in '+f);
 assert(!/\beval\(|new Function\(/.test(s),'no eval in '+f);
}
console.log('OK shell CSP: own scripts only, no network from the page, no native form submits, no inline handlers.');
