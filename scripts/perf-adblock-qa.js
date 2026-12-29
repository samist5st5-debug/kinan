'use strict';
// Performance: a warm start of the filter engine loads the cached engine WITHOUT reading, sanitizing, joining or hashing
// the ~6 MB of list texts (that was the +100–130 MB spike for ~30 s after every start, RAM audits 0.9.78/0.9.165).
// Blocking must stay exactly as strong: same rules, YouTube exceptions, popup rules, badware hosts, cookie lists on demand,
// and any changed list file still triggers a real compile.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createFilterEngine,LISTS}=require('../electron/adblock/adblock-engine.js');
const bundled=path.join(__dirname,'..','assets','adblock');
const listNames=new Set(LISTS.map(([n])=>n));
let reads=[],cacheReads=[];const realRead=fs.promises.readFile;
fs.promises.readFile=function(file,...rest){const b=path.basename(String(file));if(listNames.has(b))reads.push(b);if(b.startsWith('engine-cache'))cacheReads.push(b);return realRead.call(this,file,...rest)};
const req=(url,type,initiator)=>({url,resourceType:type,initiator});
function sameBlocking(e,label){
 assert.equal(e.match(req('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js','script','https://example.com')).match,true,label+': ads blocked');
 const yt=e.match(req('https://static.doubleclick.net/instream/ad_status.js','script','https://www.youtube.com'));
 assert.ok(!yt.match||yt.exception,label+': YouTube ad_status.js exception kept');
 const g=e.match(req('https://www.youtube.com/generate_204','xhr','https://www.youtube.com'));
 assert.ok(!g.match||g.exception,label+': YouTube generate_204 exception kept');
 const qoe=e.match(req('https://www.youtube.com/api/stats/qoe?x=1','xhr','https://www.youtube.com'));
 assert.ok(!qoe.match||qoe.exception,label+': YouTube qoe exception kept');
 const other=e.match(req('https://static.doubleclick.net/instream/ad_status.js','script','https://example.com'));
 assert.ok(other.match&&!other.exception,label+': ad_status.js still blocked/redirected elsewhere');
 assert.equal(e.popup('https://balesi.com/x','https://example.com'),true,label+': KINAN popup rule');
 assert.ok(e.scripts('https://www.youtube.com/watch?v=x').length>0,label+': YouTube scriptlets');
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-perf-ab-'));
 try{
  const cold=createFilterEngine({directory:dir});await cold.initialize();
  const coldRules=cold.status().rules;sameBlocking(cold,'cold');
  // a badware host from the bundled list (whole-site rule)
  const bad=fs.readFileSync(path.join(bundled,'ubo-badware.txt'),'utf8').split(/\r?\n/).map(l=>l.trim().match(/^\|\|([a-z0-9.-]+\.[a-z]{2,})\^$/i)).find(Boolean)[1];
  assert.equal(cold.badware('https://'+bad+'/'),bad.toLowerCase());
  assert.equal(cold.status().textsHeld,false,'cold start drops the list texts after the compile (-12 MB steady)');
  // warm start: no list file is read at all
  reads=[];const warm=createFilterEngine({directory:dir});await warm.initialize();
  assert.deepEqual(reads,[],'warm start reads no list text: '+reads.join(','));
  assert.equal(warm.status().compiledBy,'cache');assert.equal(warm.status().rules,coldRules,'same rule count');
  assert.deepEqual(warm.status().lists,cold.status().lists,'same list names reported');
  sameBlocking(warm,'warm');
  assert.equal(warm.badware('https://'+bad+'/'),bad.toLowerCase(),'badware hosts from the cache');
  // cookie lists still switch on (texts read then, lazily) and add rules
  warm.setCookieBlocking(true);await warm.whenCompiled();
  assert.ok(warm.status().rules>coldRules,'cookie lists add rules on a warm engine');
  assert.equal(warm.status().cookies,true);
  // a refresh on a warm engine keeps every list it could not download (texts reloaded first)
  const onlyAr=async url=>/Liste_AR/.test(url)?new Response('[Adblock Plus 2.0]\n! test\n||perf-qa-new-rule.example^\n'+'!\n'.repeat(400)):new Response('',{status:503});
  const warm2=createFilterEngine({directory:dir,fetchImpl:onlyAr});await warm2.initialize();const before=warm2.status().rules;
  const writeStarted=Promise.withResolvers(),allowWrite=Promise.withResolvers(),writeFile=fs.promises.writeFile;
  fs.promises.writeFile=async function(file,...args){
   if(path.basename(String(file))==='liste-ar.txt.tmp'){
    writeStarted.resolve();await allowWrite.promise;
   }
   return writeFile.call(this,file,...args);
  };
  const refresh=warm2.refresh(true);
  let cookieReadsDuringWrite=[];
  try{
   await Promise.race([writeStarted.promise,refresh.then(()=>{throw Error('refresh did not stage the fixture list')})]);
   cacheReads=[];
   warm2.setCookieBlocking(true);
   cookieReadsDuringWrite=[...cacheReads];
  }finally{allowWrite.resolve();fs.promises.writeFile=writeFile}
  const r=await refresh;assert.equal(r.ok,true,'refresh with one list');
  await warm2.whenCompiled();
  assert.deepEqual(cookieReadsDuringWrite,[],'a cookie toggle must wait until the list snapshot is committed');
  assert.equal(warm2.status().cookies,true);
  assert.ok(warm2.status().rules>before,'the newer cookie preference is compiled against the refreshed lists');
  reads=[];
  const warmCookies=createFilterEngine({directory:dir});
  await warmCookies.initialize({cookies:true});
  assert.deepEqual(reads,[],'the cookie cache sidecar exactly matches the refreshed list snapshot');
  assert.equal(warmCookies.status().rules,warm2.status().rules);
  assert.equal(warmCookies.match(req('https://perf-qa-new-rule.example/a.js','script','https://example.com')).match,true);
  assert.ok(warm2.status().rules>before*0.9,'other lists kept after a partial refresh ('+warm2.status().rules+' vs '+before+')');
  assert.equal(warm2.match(req('https://perf-qa-new-rule.example/a.js','script','https://example.com')).match,true,'new rule active');
  sameBlocking(warm2,'after refresh');
  // the next start sees the changed list file and does not reuse the old engine
  reads=[];const after=createFilterEngine({directory:dir});await after.initialize();
  assert.equal(after.match(req('https://perf-qa-new-rule.example/a.js','script','https://example.com')).match,true,'changed list is in the next start');
  reads=[];const again=createFilterEngine({directory:dir});await again.initialize();
  assert.deepEqual(reads,[],'and the start after that is warm again');
  // a list changed behind the cache's back (same name, new size/mtime) forces a real compile
  fs.appendFileSync(path.join(dir,'liste-ar.txt'),'\n||perf-qa-second.example^\n');
  const changed=createFilterEngine({directory:dir});await changed.initialize();
  assert.equal(changed.match(req('https://perf-qa-second.example/a.js','script','https://example.com')).match,true,'stale fast cache never used');
  console.log('PASS perf adblock: warm start reads no list text (no startup spike), same rules + YouTube exceptions + popup/badware, lazy cookie lists, refresh keeps lists, changed files recompile');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
