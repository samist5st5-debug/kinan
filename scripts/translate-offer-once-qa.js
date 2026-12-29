'use strict';
// Stress 0.9.119: pressing Translate again while the language-pack offer is open must not stack a second box.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
const start=main.indexOf('const packOfferOpen=new WeakSet();'),end=main.indexOf('const offerLanguagePackNow=');
assert.ok(start>0&&end>start,'the pack offer is guarded per window in main.js');
(async()=>{
 let shown=0,answer;
 const offerLanguagePackNow=async()=>{shown++;await new Promise(r=>{answer=r});return true};
 const offerLanguagePack=new Function('offerLanguagePackNow',main.slice(start,end)+';return offerLanguagePack;')(offerLanguagePackNow);
 const win={isDestroyed:()=>false},p={win};
 const first=offerLanguagePack(p,{lang:'fr'});
 const again=await Promise.all([offerLanguagePack(p,{lang:'fr'}),offerLanguagePack(p,{lang:'fr'})]);
 assert.deepEqual(again,[true,true],'presses while open answer as offered');
 assert.equal(shown,1,'one box, not '+shown);
 answer();assert.equal(await first,true);
 const next=offerLanguagePack(p,{lang:'fr'});assert.equal(shown,2,'a later press after the answer offers again');answer();await next;
 console.log('PASS translate pack offer: one box per window while open, offered again after the answer.');
})().catch(e=>{console.error(e);process.exit(1)});
