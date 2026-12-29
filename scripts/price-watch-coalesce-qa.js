'use strict';
// Stress 0.9.119: many quick "check now" presses join the check still waiting its turn instead of queueing one
// full check (every product and store page read again) per press.
const assert=require('node:assert/strict');
const PW=require('../electron/price-watch.js');
const {makeEnv}=require('./contracts/env.js');
(async()=>{
 const env=makeEnv();let fetches=0,release;const gate=new Promise(r=>{release=r});
 const html='<script type="application/ld+json">{"@type":"Product","name":"X","offers":{"price":"10.00","priceCurrency":"USD"}}</script>';
 PW.registerPriceWatchIpc(env.deps({nativeText:k=>k,NotificationImpl:class{show(){}},comparer:null,readCompareProduct:null,readPage:async()=>null,
  fetch:async()=>{fetches++;await gate;return{ok:true,text:async()=>html}}}));
 const add=env.channels['price-watch-add'](env.normal,{url:'https://shop.test/p/1'});
 release();const added=await add;assert.equal(added.ok,true,'added');
 const before=fetches;
 // Twenty presses in a row: the first waits its turn, the rest join it.
 const runs=[];for(let i=0;i<20;i++)runs.push(env.channels['price-watch-check'](env.normal,'all'));
 const results=await Promise.all(runs);
 assert.ok(results.every(r=>r.ok),'every press answers');
 const reads=fetches-before;
 assert.ok(reads<=2,'20 presses read the page at most twice (running + one waiting), read '+reads);
 // A different product id is its own check.
 const one=await env.channels['price-watch-check'](env.normal,added.item.id);assert.equal(one.ok,true);
 console.log('PASS price watch: 20 quick "check now" presses read the product '+reads+' time(s), not 20.');
})().catch(e=>{console.error(e);process.exit(1)});
