'use strict';
// Audit 2026-12-06: the print preview bar (electron/print-preview.html) had no Content-Security-Policy. It now carries a
// strict one fitting what it uses: no scripts in the page (its code is the isolated preload, which CSP does not
// govern), its one inline <style> allowed by hash only, no network, no frames, no plugins, no forms, no base.
// Run: node scripts/print-preview-csp-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const html=fs.readFileSync(path.join(__dirname,'..','electron','print-preview.html'),'utf8').replace(/\r\n/g,'\n');
const meta=/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html);
assert.ok(meta,'the bar declares a Content-Security-Policy');
assert.ok(html.indexOf(meta[0])<html.indexOf('<style>'),'the policy comes before any resource');
const policy=Object.fromEntries(meta[1].split(';').map(x=>x.trim()).filter(Boolean).map(x=>{const [k,...v]=x.split(/\s+/);return [k,v]}));
for(const [k,v] of Object.entries({'default-src':["'none'"],'script-src':["'none'"],'connect-src':["'none'"],'img-src':["'none'"],'object-src':["'none'"],'frame-src':["'none'"],'base-uri':["'none'"],'form-action':["'none'"]}))
 assert.deepEqual(policy[k],v,k+' must be '+v.join(' '));
const styles=[...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m=>m[1]);
assert.equal(styles.length,1,'one inline stylesheet');
const hash="'sha256-"+crypto.createHash('sha256').update(styles[0],'utf8').digest('base64')+"'";
assert.deepEqual(policy['style-src'],[hash],'style-src allows exactly the bar\'s own stylesheet by hash (update the hash when the CSS changes)');
assert.ok(!/\sstyle="|<script|\son[a-z]+=|<iframe|<object|<embed|<img|url\(/i.test(html),'nothing in the page needs more than the policy allows');
assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(meta[1]),'no unsafe-inline, unsafe-eval or wildcard');
console.log('PASS print preview CSP: strict policy, the inline stylesheet by hash, no scripts, network, frames or forms.');
