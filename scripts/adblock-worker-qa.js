'use strict';
// Filter lists compile in a worker thread: the main event loop must not stall for the parse (stress 0.9.119 P2).
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createFilterEngine}=require('../electron/adblock/adblock-engine.js');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-adw-'));
 try{
  const measure=async fn=>{let last=performance.now(),worst=0;const t=setInterval(()=>{const n=performance.now();worst=Math.max(worst,n-last);last=n},5);
   const t0=performance.now();await fn();clearInterval(t);return{worst:Math.round(worst),total:Math.round(performance.now()-t0)}};
  const sdir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-ads-'));const sync=createFilterEngine({directory:sdir});
  const before=await measure(()=>sync.initialize({sync:true}));fs.rmSync(sdir,{recursive:true,force:true});
  const e=createFilterEngine({directory:dir});
  // Counting the entire cold rule set used to materialize every rule again in the main isolate.
  const {FiltersEngine}=require('@ghostery/adblocker');
  const getFilters=FiltersEngine.prototype.getFilters;let enumerations=0,after;
  FiltersEngine.prototype.getFilters=function(...args){enumerations++;return getFilters.apply(this,args)};
  try{after=await measure(()=>e.initialize())}finally{FiltersEngine.prototype.getFilters=getFilters}
  assert.equal(enumerations,0,'cold validation must stay in the compile worker');
  assert.equal(e.status().rules,sync.status().rules,'worker counts exactly the same rules as synchronous validation');
  assert.equal(e.status().compiledBy,'worker','compiled in worker');
  assert.ok(e.status().rules>1000);
  assert.equal(e.match({url:'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',resourceType:'script',initiator:'https://example.com'}).match,true,'worker engine blocks');
  assert.ok(after.worst<Math.max(400,before.worst/2),'main stall '+after.worst+'ms (sync '+before.worst+'ms)');
  const again=createFilterEngine({directory:dir});await again.initialize();
  assert.equal(again.status().compiledBy,'cache','worker result cached on disk');
  console.log('adblock-worker-qa ok: main stall sync '+before.worst+'ms -> worker '+after.worst+'ms (total '+after.total+'ms)');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
