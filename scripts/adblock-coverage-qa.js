'use strict';
// Ad blocking coverage: uBlock lists + bundled scriptlets (YouTube video ads),
// Arabic sites (Liste AR), neutered $redirect resources, optional cookie
// banners, independent list updates and the compiled-engine cache.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createFilterEngine,LISTS}=require('../electron/adblock/adblock-engine.js');
const bundled=path.join(__dirname,'../assets/adblock');

(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-adblock-'));
 try{
  for(const [name] of LISTS)assert(fs.existsSync(path.join(bundled,name)),'Bundled list present: '+name);
  const resources=JSON.parse(fs.readFileSync(path.join(bundled,'ubo-resources.json'),'utf8'));
  assert(resources.scriptlets.length>=100&&resources.redirects.length>=40,'Bundled uBlock scriptlet library');

  const started=Date.now();
  const e=createFilterEngine({directory:path.join(dir,'filters'),bundled});await e.initialize();
  const firstMs=Date.now()-started,base=e.status();
  assert(base.scriptlets,'Scriptlet library loaded');assert(base.rules>150000,'uBlock + EasyList rules ('+base.rules+')');
  assert(base.lists.includes('liste-ar.txt')&&base.lists.includes('ubo-filters.txt'));

  // YouTube: video ads are removed from the player response by a scriptlet.
  const yt=e.scripts('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert(yt.length>0,'YouTube receives scriptlets');
  assert(yt.some(s=>s.includes('adPlacements')),'json-prune of adPlacements is injected on YouTube');
  assert.deepEqual(e.scripts('file:///C:/x.html'),[]);

  // Arabic sites: a Liste AR network rule is enforced.
  const ar=fs.readFileSync(path.join(bundled,'liste-ar.txt'),'utf8').split('\n').find(l=>/^\|\|[a-z0-9.-]+\.[a-z]{2,}\^$/.test(l.trim()));
  assert(ar,'Liste AR has a domain rule');const host=ar.trim().slice(2,-1);
  assert(e.match({url:'https://'+host+'/banner.js',resourceType:'script',referrer:'https://news.example.sa/'}).match,'Liste AR rule blocks '+host);

  // $redirect: the ad script is replaced by a harmless stand-in, not just cut.
  const redirect=e.match({url:'https://acdn.adnxs.com/as/1h/pages/sport1_mediathek.js',resourceType:'script',referrer:'https://www.sport1.de/'});
  assert(redirect.match&&/^data:/.test(redirect.redirect?.dataUrl||''),'Neutered redirect resource is served');

  // Cookie banners are optional and add rules only when enabled.
  e.setCookieBlocking(true);await e.whenCompiled();const withCookies=e.status().rules;
  assert(withCookies>base.rules,'Cookie lists add rules ('+withCookies+' > '+base.rules+')');
  e.setCookieBlocking(false);await e.whenCompiled();assert.equal(e.status().rules,base.rules);
  assert(fs.existsSync(path.join(dir,'filters','engine-cache-cookies.bin')),'the cookie variant has its own cache');
  // Starting with cookie blocking on builds once, straight from that cache.
  {const t=Date.now(),on=createFilterEngine({directory:path.join(dir,'filters'),bundled});await on.initialize({cookies:true});
   assert.equal(on.status().rules,withCookies);assert.equal(on.status().cookies,true);console.log('  start with cookie lists from cache: '+(Date.now()-t)+' ms');}

  // A second start reuses the compiled engine.
  assert(fs.existsSync(path.join(dir,'filters','engine-cache.bin')),'Compiled engine cached');
  const again=Date.now();const cachedEngine=createFilterEngine({directory:path.join(dir,'filters'),bundled});await cachedEngine.initialize();
  const secondMs=Date.now()-again;
  assert.equal(cachedEngine.status().rules,base.rules);assert(cachedEngine.scripts('https://www.youtube.com/').length>0,'Cached engine keeps scriptlets');
  console.log('  engine start: '+firstMs+' ms compiled, '+secondMs+' ms from cache');
  assert(secondMs<firstMs,'Cache makes startup faster');

  // Updates: one unreachable list keeps its copy; the rest still update.
  const calls=[];
  const fetchImpl=async url=>{
   calls.push(url);
   if(url.endsWith('metadata.json'))return new Response(JSON.stringify({revisions:['r1','r2']}));
   if(url.includes('ublock-badware'))return new Response('down',{status:503});
   const name=LISTS.find(([,src])=>url===src||url.includes('/'+String(src).replace('ghostery:','')+'/'))?.[0]||'x';
   return new Response(fs.readFileSync(path.join(bundled,name)));
  };
  const u=createFilterEngine({directory:path.join(dir,'updates'),bundled,fetchImpl});await u.initialize();
  const result=await u.refresh(true);
  assert.equal(result.ok,true);assert.equal(result.failed,1);assert.equal(result.updated,LISTS.length-1);
  assert(calls.some(c=>/cdn\.ghostery\.com\/adblocker\/resources\/ublock-filters\/r2\/list\.txt$/.test(c)),'Latest Ghostery revision is used');
  assert(!fs.existsSync(path.join(dir,'updates','ubo-badware.txt')),'A failed list is not overwritten');
  assert(u.scripts('https://www.youtube.com/').length>0);

  const evilCalls=[];
  const evil=createFilterEngine({directory:path.join(dir,'evil'),bundled,fetchImpl:async url=>{evilCalls.push(url);return url.endsWith('metadata.json')?new Response(JSON.stringify({revisions:['../../x']})):new Response('x')}});
  await evil.initialize();const evilResult=await evil.refresh(true);
  assert.equal(evilResult.ok,false,'Nothing valid was downloaded');
  assert(!evilCalls.some(c=>c.includes('..')),'Revision names cannot walk the CDN path');
  assert(evil.scripts('https://www.youtube.com/').length>0,'Bundled rules stay active after a failed update');
  console.log('PASS ad blocking coverage: uBlock + EasyList + Liste AR, bundled scriptlets for YouTube video ads, neutered redirects, optional cookie lists, independent updates, compiled-engine cache.');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
