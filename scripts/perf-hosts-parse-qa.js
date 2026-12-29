'use strict';
// Performance: the hosts list (4.8 MB, ~235k domains) is parsed line by line without text.split() — the same domains
// as before, less startup garbage and main-thread time. Compared against the old split-based parse.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const AB=require('../electron/adblock/ad-blocker.js');
const src=fs.readFileSync(path.join(__dirname,'..','electron','adblock','ad-blocker.js'),'utf8');
const body=src.slice(src.indexOf('function parseHosts('),src.indexOf('function hostBlocked('));
assert.ok(!/text\.split\(/.test(body),'parseHosts does not split the whole list');
const old=text=>{const out=new Set(AB.FALLBACK);for(const raw of text.split(/\r?\n/)){if(out.size>=260000)break;const d=AB.domainFromRule(raw);
 if(!d||d==='localhost'||d==='localhost.localdomain'||d==='broadcasthost')continue;out.add(d)}return out};
const text=fs.readFileSync(path.join(__dirname,'..','assets','adblock','hosts.txt'),'utf8');
for(const sample of [text,text.replace(/\n/g,'\r\n'),'0.0.0.0 a.example\r\n\r\n||b.example^\n# c\nc.example','x.example']){
 const a=AB.parseHosts(sample),b=old(sample);assert.equal(a.size,b.size);for(const d of b)assert.ok(a.has(d),d);}
console.log('PASS perf hosts parse: same domains as the split parse (LF, CRLF, mixed), no whole-list split');

// Production storage must not retain the full Set, and a hash match alone is
// never proof of a rule. Check the exact list plus misses and suffix matches.
const index=AB.parseRuntimeHosts(text),reference=AB.parseHosts(text);
assert.ok(!(index instanceof Set),'large live lists must not retain a Set of all host strings');
assert(reference instanceof Set);
assert(index.slots.byteLength+index.bytes.byteLength<text.length+3*1024*1024);
assert(AB.parseRuntimeHosts('small.test') instanceof Set,'a small list needs no fixed-size table');
assert.equal(index.size,reference.size);
function same(name){
 assert.equal(AB.hostBlocked(index,name),AB.hostBlocked(reference,name),String(name));
}
for(const name of reference){
 assert(index.has(name),name);
 same(name);same('sub.'+name);same(name+'.missing.invalid');
}
for(const name of [null,0,false,42,['A.Example'],{},new URL('https://example.test'),Symbol('host'),
 'A..example','bad_label.example','prefixdoubleclick.net','CDN.DOUBLECLICK.NET.','doubleclick.net..',
 'a'.repeat(64)+'.example','a.'.repeat(126)+'z','a.'.repeat(127)+'z','K.example'])same(name);
// Equal length names with the same initial slot (172557). A miss must
// stay a miss even when its slot already contains the other name.
const prefix='#'.repeat(2*1024*1024)+'\nh00486.test\n';
const first=AB.parseRuntimeHosts(prefix);
assert.equal(first.has('h00486.test'),true);
assert.equal(first.has('h00950.test'),false);
assert.equal(AB.hostBlocked(first,'sub.h00950.test'),false);
const both=AB.parseRuntimeHosts(prefix+'h00950.test');
assert.equal(both.has('h00486.test'),true);
assert.equal(AB.hostBlocked(both,'sub.h00950.test'),true);
// Simulate a saturated probe range in a throwaway fixture. The fallback
// must still compare exact strings, count distinct names and match suffixes.
first.slots.fill(first.slots.find(Boolean));
const before=first.size;
first.add('overflow.test');first.add('overflow.test');
assert.equal(first.size,before+1);
assert(AB.hostBlocked(first,'a.overflow.test'));
assert(!AB.hostBlocked(first,'a.overfl0w.test'));
console.log('PASS compact hosts: '+reference.size+' exact, suffix and miss comparisons; mixed inputs');
