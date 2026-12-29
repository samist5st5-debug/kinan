'use strict';
// Warm start parses the hosts list once (cache wins); cold start parses the bundled list once (stress 0.9.119 P2).
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createAdBlocker,CACHE_HEADER,MAX_HELD_REQUESTS}=require('../electron/adblock/ad-blocker.js');
const {createFilterEngine}=require('../electron/adblock/adblock-engine.js');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hosts-'));
 try{
  const cold=createAdBlocker({cachePath:path.join(dir,'cold.txt'),fetchImpl:async()=>({ok:false})});
  let t=performance.now();await cold.initialize();const coldMs=Math.round(performance.now()-t);
  assert.equal(cold.status().hostsParses,1,'cold start: bundled parsed once');
  const bundled=fs.readFileSync(path.join(__dirname,'../assets/adblock/hosts.txt'),'utf8');
  const cachePath=path.join(dir,'warm.txt');
  fs.writeFileSync(cachePath,[CACHE_HEADER,bundled,
   '0.0.0.0 warm-only-cache.example # hosts comment',
   '||unconditional.fixture.test^','plain.fixture.test',
   '||scoped.fixture.test^$script,domain=another.fixture.test',
   '||path.fixture.test/assets^','||resource.fixture.test^$image',
   'single-anchor.fixture.test^$script','|one-sided.fixture.test^',
   'cosmetic.fixture.test##.banner','spaced-cosmetic.fixture.test ##.banner',
   '||not-comment.fixture.test^#unparsed','@@||exception.fixture.test^'].join('\n'));
  const warm=createAdBlocker({cachePath,fetchImpl:async()=>({ok:false})});
  t=performance.now();await warm.initialize();const warmMs=Math.round(performance.now()-t);
  assert.equal(warm.status().hostsParses,1,'warm start: cache parsed once, bundled skipped');
  assert.equal(warm.isBlocked('https://warm-only-cache.example/x.js'),true,'cache list is the one in use');
  for(const host of ['sub.unconditional','plain']){
   assert.equal(warm.isBlocked('https://'+host+'.fixture.test/x.css'),true,host);
  }
  let request;
  warm.attach({webRequest:{onBeforeRequest(_options,fn){request=fn}}});
  for(const host of ['scoped','path','resource','single-anchor','one-sided','cosmetic','spaced-cosmetic','not-comment','exception']){
   const url='https://'+host+'.fixture.test/x.css';
   assert.equal(warm.isBlocked(url),false,host);
   assert.deepEqual(await new Promise(resolve=>request({url,resourceType:'stylesheet'},resolve)),{},host);
  }
  const legacyPath=path.join(dir,'legacy.txt');
  fs.writeFileSync(legacyPath,'# KINAN_ADBLOCK_V3\nlegacy-only.fixture.test\n');
  const legacy=createAdBlocker({cachePath:legacyPath,fetchImpl:async()=>({ok:false})});
  await legacy.initialize();
  assert.equal(legacy.isBlocked('https://legacy-only.fixture.test/'),false,'old flattened cache cannot be revalidated');
  legacy.setEnabled(false);
  console.log('adblock-hosts-once-qa ok: hosts parses per start 2 -> 1 (cold '+coldMs+'ms, warm '+warmMs+'ms incl. filters)');
  cold.dispose?.();warm.dispose?.();
  // A browser left open keeps its lists current: the lists are looked at again on a timer, not only after start-up.
  let asked=0;
  const long=createAdBlocker({cachePath:path.join(dir,'long.txt'),fetchImpl:async()=>{asked++;return{ok:false}},repeatMs:50});
  await long.initialize();assert.equal(asked,0,'nothing is downloaded at start');
  await new Promise(r=>setTimeout(r,400));assert(asked>0,'the repeating check downloads stale lists');
  console.log('adblock periodic refresh ok');
  long.setEnabled(false);

  // The queue holds only a bounded number; overflow uses the loaded/fallback rules rather than bypassing blocking.
  const startup=createAdBlocker({cachePath:path.join(dir,'bounded','hosts.txt'),holdMs:60000});
  let listener,allowed=0,denied=0;
  startup.attach({webRequest:{onBeforeRequest(_options,fn){listener=fn}}});
  assert.equal(startup.hold(),true);
  for(let i=0;i<MAX_HELD_REQUESTS;i++)listener({resourceType:'script',url:'https://site.example/a.js'},()=>allowed++);
  listener({resourceType:'script',url:'https://ad.doubleclick.net/a.js'},v=>{if(v.cancel)denied++});
  assert.equal(allowed,0,'within-cap work was held');assert.equal(denied,1,'overflow is decided immediately with fallback blocking');
  startup.setEnabled(false);
  assert.equal(allowed,MAX_HELD_REQUESTS,'disable releases every pending callback exactly once');

  const activeSignals=[];
  const stopping=createAdBlocker({cachePath:path.join(dir,'stopping','hosts.txt'),fetchImpl:async(_url,{signal})=>{
   activeSignals.push(signal);
   if(signal.aborted)return {ok:false};
   return await new Promise(resolve=>signal.addEventListener('abort',()=>resolve({ok:false}),{once:true}));
  }});
  const pending=stopping.refresh(true);
  assert(activeSignals.length>0);
  stopping.setEnabled(false);
  assert.equal((await pending).error,'disabled');
  assert(activeSignals.every(signal=>signal.aborted),'both host and filter download signals are cancelled');
  assert.equal((await stopping.refresh()).error,'disabled');
  await new Promise(resolve=>setImmediate(resolve));

  // Reusable synthetic lists: no enabled test points at a remote server.
  const partialDir=path.join(dir,'partial'),fixture='[Adblock Plus 2.0]\n'+Array.from({length:1100},(_,i)=>'||ad-'+i+'.fixture.test^').join('\n');
  let partial=true,attempts=0;
  const fetchFixture=async url=>{
   attempts++;
   if(partial&&!url.includes('easylist.to'))return {ok:false};
   if(url.endsWith('metadata.json'))return new Response(JSON.stringify({revisions:['fixture']}));
   return new Response(fixture);
  };
  const filters=createFilterEngine({directory:partialDir,fetchImpl:fetchFixture});
  await filters.initialize();
  const update=await filters.refresh(true);
  assert.equal(update.ok,true);assert.equal(update.partial,true);assert.equal(update.updated,1);assert(update.failed>0);
  assert.equal(filters.status().updatedAt,0,'a partial refresh never advances the freshness clock');
  const partialAttempts=attempts;
  partial=false;
  const resumed=createFilterEngine({directory:partialDir,fetchImpl:fetchFixture});
  await resumed.initialize();
  const completed=await resumed.refresh();
  assert(attempts>partialAttempts,'a partial refresh is retried even after reload');
  assert.equal(completed.partial,false);assert.equal(completed.failed,0);
  assert(resumed.status().updatedAt>0,'all successful lists advance freshness');
  const beforeCached=attempts;
  assert((await resumed.refresh()).cached);assert.equal(attempts,beforeCached,'a complete refresh is throttled');
  console.log('PASS adblock bounded holds, disable cancellation and partial freshness/retry');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
