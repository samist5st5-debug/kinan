'use strict';
// «My clubs» data service and crest cache (electron/league-service.js, electron/league-crests.js) against a fixture
// provider: only followed teams' schedules are fetched, a derby is stored once, requests are concurrency-limited,
// the last good answer survives an outage and a restart, live games add the scoreboard's incidents, standings and team
// lists are fetched only on demand, and crests come only from the provider's logo folders, cached on disk with a cap.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createLeagueService,logo,crestURL,club,incidents}=require('../electron/league-service.js');
const {createLeagueCrests}=require('../electron/league-crests.js');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-my-clubs-'));
const H=3600000,D=24*H;let now=Date.parse('2026-11-12T15:00:00Z');
// Logos: https, a.espncdn.com and only the team, national-team and competition logo folders.
assert.equal(logo('https://a.espncdn.com/i/teamlogos/soccer/500/929.png'),'https://a.espncdn.com/i/teamlogos/soccer/500/929.png');
assert(logo('https://a.espncdn.com/i/teamlogos/countries/500-dark/ksa.png'));assert(logo('https://a.espncdn.com/i/leaguelogos/soccer/500/23.png'));
for(const bad of ['http://a.espncdn.com/i/teamlogos/soccer/500/1.png','https://evil.test/i/teamlogos/soccer/500/1.png','https://a.espncdn.com/i/teamlogos/soccer/500/../../x.png',
 'https://a.espncdn.com/i/teamlogos/nba/500/1.png','https://a.espncdn.com/i/teamlogos/soccer/500/1.png?x=1','https://user@a.espncdn.com/i/teamlogos/soccer/500/1.png','https://a.espncdn.com/i/leaguelogos/soccer/500/abc.png'])assert.equal(logo(bad),'',bad);
assert.equal(crestURL('https://a.espncdn.com/i/teamlogos/soccer/500-dark/929.png'),'https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/500-dark/929.png&w=128&h=128','128 px, below the 256 px cap');
const hilal=club({id:'929',displayName:'Al Hilal',abbreviation:'HIL',color:'1C31CE',logo:'https://a.espncdn.com/i/teamlogos/soccer/500/929.png'});
assert.equal(hilal.logoDark,'https://a.espncdn.com/i/teamlogos/soccer/500-dark/929.png','dark variant derived when the API gives one logo');assert.equal(hilal.color,'1c31ce');
assert.equal(club({id:'655',displayName:'Saudi Arabia',logos:[{href:'https://a.espncdn.com/i/teamlogos/countries/500/ksa.png',rel:['full','default']}]}).national,true);
assert.deepEqual(incidents([{penaltyKick:true,scoringPlay:true,clock:{displayValue:"42'"},athletesInvolved:[{displayName:'P'}],team:{id:'1'}},{redCard:true,clock:{displayValue:"50'"}},{type:{text:'Substitution'}}]).map(x=>x.kind),['penalty','red']);

const T=id=>({id,displayName:'Team '+id,abbreviation:'T'+id,logo:'https://a.espncdn.com/i/teamlogos/soccer/500/'+id+'.png'});
const raw=(id,a,b,offset,state,league='ksa.1',extra={})=>({id:String(id),date:new Date(now+offset).toISOString(),league:{slug:league,name:league},season:{year:2026},seasonType:{name:'Regular Season'},
 competitions:[{status:{displayClock:state==='in'?"67'":'',type:{state,completed:state==='post'}},competitors:[{team:T(a),homeAway:'home',score:state==='pre'?null:'2'},{team:T(b),homeAway:'away',score:state==='pre'?null:'1'}],...extra}]});
let phase='pre',offline=false,active=0,peak=0;const requests=[];
const fetcher=async url=>{
 requests.push(url);active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,5));active--;if(offline)throw Error('offline');
 let data;const u=String(url);
 const sched=/soccer\/(all|[a-z0-9._-]+)\/teams\/(\d+)\/schedule(\?fixture=true)?$/.exec(u);
 if(sched){const id=sched[2],fixture=!!sched[3];if(id==='77'&&sched[1]==='all')return {ok:false,status:500};
  const all=[raw(500,'1','2',phase==='pre'?D:-60*60000,phase==='pre'?'pre':'in'),raw(501,'1','9',-2*D,'post'),raw(502,'3','9',3*D,'pre','afc.champions'),raw(503,'77','9',D,'pre','fifa.friendly')];
  data={team:T(id),events:all.filter(e=>e.competitions[0].competitors.some(c=>c.team.id===id)&&(fixture?e.competitions[0].status.type.state!=='post':e.competitions[0].status.type.state!=='pre'))}}
 else if(/ksa\.1\/scoreboard$/.test(u))data={leagues:[{slug:'ksa.1',name:'Saudi Pro League',logos:[{href:'https://a.espncdn.com/i/leaguelogos/soccer/500/2488.png',rel:['full','default']}]}],events:[raw(500,'1','2',-60*60000,'in','ksa.1',{details:[{scoringPlay:true,clock:{displayValue:"58'"},athletesInvolved:[{displayName:'Aleksandar Mitrović'}],team:{id:'1'}}]})]};
 else if(/eng\.1\/standings$/.test(u))data={children:[{name:'Premier League',standings:{entries:[{team:T('5'),note:{color:'#81D6AC',description:'Champions League'},stats:[{name:'rank',value:1},{name:'points',value:30}]},{team:T('6'),stats:[{name:'rank',value:2}]}]}}]};
 else if(/ksa\.kings\.cup\/standings$/.test(u))data={};
 else if(/ksa\.kings\.cup\/scoreboard$/.test(u))data={leagues:[{slug:'ksa.kings.cup',name:"King's Cup"}],events:[raw(600,'1','9',2*D,'pre','ksa.kings.cup')]};
 else if(/scoreboard$/.test(u))data={events:[]};
 else if(/ksa\.1\/teams$/.test(u))data={sports:[{leagues:[{teams:[{team:T('1')},{team:T('2')}]}]}]};
 else if(u.startsWith('https://site.web.api.espn.com/apis/common/v3/search?'))data={items:[{id:'83',type:'team',sport:'soccer',displayName:'Barcelona',defaultLeagueSlug:'esp.1',logos:[{href:'https://a.espncdn.com/i/teamlogos/soccer/500/83.png',rel:['full','default']}]},{id:'1',type:'team',sport:'basketball',displayName:'Other'}]};
 else return {ok:false,status:404};
 return {ok:true,json:async()=>data};
};
(async()=>{
 const cacheFile=path.join(temp,'league.json');
 const svc=createLeagueService({cacheFile,fetcher,clock:()=>now,concurrency:3});
 const follows=[{id:'1',league:'ksa.1'},{id:'2',league:'ksa.1'},{id:'3',league:'ksa.1'},{id:'77',league:'fifa.worldq.afc'},{id:'4',league:'eng.1'},{id:'5',league:'esp.1'},{id:'6',league:'ita.1'}];
 const [a,b]=await Promise.all([svc.get(follows),svc.get(follows)]);
 const schedules=requests.filter(u=>u.includes('/schedule'));
 assert(schedules.every(u=>follows.some(f=>u.includes('/teams/'+f.id+'/schedule'))),'only followed teams');
 assert.equal(new Set(schedules).size,follows.length*2+2,'results + fixtures per team; the national team falls back to its own competition when all-competitions fails');
 assert.equal(schedules.length,new Set(schedules).size,'parallel callers share requests');
 assert(peak<=3,'requests are concurrency-limited ('+peak+')');
 assert(!requests.some(u=>/standings|\/teams$|search/.test(u)),'no standings, team lists or search until asked');
 assert.equal(a.events.filter(e=>e.id==='500').length,1,'a derby between two followed teams is stored once');
 assert(a.events.some(e=>e.id==='503'),'national team fixtures arrive through the fallback');
 assert.equal(a.refreshAfterMs,300000,'a game within 48 h: five minutes');assert.equal(a.teams['1'].name,'Team 1');assert.equal(a.follows.length,7,'no cap');
 assert.deepEqual(b.events.map(e=>e.id),a.events.map(e=>e.id));
 // A game goes live: the competition scoreboard is fetched for its incidents, and the rhythm becomes 30 s.
 phase='live';now+=6*60000;requests.length=0;
 const live=await svc.get(follows);
 assert(requests.some(u=>/ksa\.1\/scoreboard$/.test(u)),'live scoreboard fetched');assert(!requests.some(u=>/afc\.champions\/scoreboard/.test(u)),'only for competitions with a live followed game');
 const game=live.events.find(e=>e.id==='500');assert.equal(game.state,'in');assert.equal(game.incidents[0].player,'Aleksandar Mitrović');assert.equal(live.refreshAfterMs,30000);
 // Outage: the last answer stays, marked stale; a restart reads it back from the profile cache.
 offline=true;now+=60000;const stale=await svc.get(follows);assert(stale.ok&&stale.stale);assert.equal(stale.events.length,live.events.length);
 const restarted=createLeagueService({cacheFile,fetcher,clock:()=>now});
 assert.deepEqual(restarted.knownTeams(),[],'constructor returns before the provider cache is hydrated');
 const cold=await restarted.get(follows);assert(cold.ok&&cold.stale);assert.equal(cold.events.length,live.events.length,'persisted provider data survives a restart offline');
 assert.equal(cold.teams['2'].name,'Team 2');
 const brokenCache=path.join(temp,'broken.json');
 fs.writeFileSync(brokenCache,'not JSON');fs.copyFileSync(cacheFile,brokenCache+'.bak');
 const recoveredService=createLeagueService({cacheFile:brokenCache,fetcher,clock:()=>now});
 assert.equal((await recoveredService.get(follows)).teams['2'].name,'Team 2','restore the last readable backup when the primary is damaged');
 assert.equal((await recoveredService.crestSources('t:1')).length,1,'crest lookup waits for async cache hydration');
 offline=false;
 // On demand: standings (with zone notes), knockout rounds, team lists and search.
 const table=await svc.standings('eng.1');assert.equal(table.kind,'table');assert.equal(table.groups[0].entries[0].note.description,'Champions League');assert.equal(table.groups[0].entries[0].points,30);
 const round=await svc.standings('ksa.kings.cup');assert.equal(round.kind,'round');assert.equal(round.events[0].id,'600');
 assert.equal((await svc.standings('../x')).ok,false);
 const roster=await svc.teams('ksa.1');assert.deepEqual(roster.teams.map(t=>[t.id,t.league]),[['1','ksa.1'],['2','ksa.1']]);
 const found=await svc.search('barcelona');assert.deepEqual(found.teams.map(t=>[t.id,t.league]),[['83','esp.1']],'soccer teams only');
 requests.length=0;assert.deepEqual((await svc.search('a')).teams,[]);assert.deepEqual((await svc.search('<script>')).teams,[]);assert.equal(requests.length,0,'short or odd queries never leave the device');
 await svc.search('برشلونة');assert(requests.some(u=>u.includes('query=Barcelona')),'Arabic names search by the provider name');
 // A slow cache write cannot block the main thread, and overlapping refreshes cannot race on disk.
 const firstSave=Promise.withResolvers(),releaseSave=Promise.withResolvers(),cacheWrites=[];
 let activeSaves=0,maxSaves=0;
 const coalesced=createLeagueService({cacheFile:path.join(temp,'coalesced.json'),
  fetcher:async url=>{
   const slug=new URL(url).pathname.split('/').at(-2),id={alpha:'91',beta:'92',gamma:'93'}[slug];
   return {ok:true,json:async()=>({sports:[{leagues:[{teams:[{team:T(id)}]}]}]})};
  },
  saveCache:async(_file,value)=>{
   activeSaves++;maxSaves=Math.max(maxSaves,activeSaves);
   cacheWrites.push(value.teams.map(x=>x.id));
   if(cacheWrites.length===1){firstSave.resolve();await releaseSave.promise}
   activeSaves--;return true;
  }});
 const first=coalesced.teams('alpha');
 await firstSave.promise;
 const second=coalesced.teams('beta'),third=coalesced.teams('gamma');
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(coalesced.knownTeams().map(team=>team.id),['91','92','93'],'new data is learned while disk I/O is pending');
 assert.equal(cacheWrites.length,1,'one cache write at a time');
 releaseSave.resolve();
 assert((await Promise.all([first,second,third])).every(result=>result.ok));
 assert.equal(maxSaves,1,'coalesced writes never overlap');
 assert.deepEqual(cacheWrites,[['91'],['91','92','93']],'only the latest pending cache is persisted after the first write');
 // Crest keys: only known teams and competitions, dark first when asked.
 assert.deepEqual((await svc.crestSources('t:1:d')).map(s=>s.variant),['dark','light']);assert.deepEqual((await svc.crestSources('t:1')).length,1);
 assert.equal((await svc.crestSources('c:ksa.1'))[0].url,'https://a.espncdn.com/combiner/i?img=/i/leaguelogos/soccer/500/2488.png&w=128&h=128');
 assert.deepEqual(await svc.crestSources('t:424242'),[]);assert.deepEqual(await svc.crestSources('x:1'),[]);assert.deepEqual(await svc.crestSources('c:ksa.kings.cup'),[],'no logo at the source: initials');

 // Crest cache: PNG only, disk-backed (offline next launch), dark falls back to light, folder capped.
 const dir=path.join(temp,'crest-cache'),png=n=>Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(n,n%251)]);let calls=0,net=true;
 const sources=async key=>key==='t:1:d'?[{url:'https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/500-dark/1.png&w=128&h=128',variant:'dark'},{url:'https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/500/1.png&w=128&h=128',variant:'light'}]:
  /^t:\d+$/.test(key)?[{url:'https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/500/'+key.slice(2)+'.png&w=128&h=128',variant:'light'}]:[];
 const crestFetch=async url=>{calls++;if(!net)throw Error('offline');if(url.includes('500-dark'))return new Response('no',{status:404,headers:{'content-type':'text/html'}});if(url.includes('/666.png'))return new Response('<svg/>',{headers:{'content-type':'image/png'}});return new Response(png(100+Number(/\/(\d+)\.png/.exec(url)[1])),{headers:{'content-type':'image/png'}})};
 const crests=createLeagueCrests(sources,crestFetch,{dir,maxFiles:5,maxBytes:1e6});
 const [c1,c2]=await Promise.all([crests.get('t:1'),crests.get('t:1')]);assert(c1.src.startsWith('data:image/png;base64,'));assert.equal(c1.src,c2.src);assert.equal(calls,1);
 assert.equal((await crests.get('t:1:d')).variant,'light','no dark variant at the source: the light crest, flagged');
 assert.equal(await crests.get('t:666'),'','a non-PNG body is refused');assert.equal(await crests.get('c:none'),'');
 net=false;const again=createLeagueCrests(sources,crestFetch,{dir});
 const cachedCalls=calls;
 const offlineCrests=await Promise.all([again.get('t:1'),again.get('t:1')]);
 assert(offlineCrests.every(item=>item.src===c1.src),'next launch offline: concurrent lookups share the disk cache');
 assert.equal(calls,cachedCalls,'offline cache hit sends no request');
 const key=require('node:crypto').createHash('sha256').update((await sources('t:1'))[0].url).digest('hex').slice(0,32)+'.png';
 const slot=path.join(dir,key);fs.truncateSync(slot,1048577);
 net=true;const recovered=createLeagueCrests(sources,crestFetch,{dir});
 assert.equal((await recovered.get('t:1')).src,c1.src);
 assert.equal(calls,cachedCalls+1,'oversized cache ignored; fetched normally once');
 assert(fs.statSync(slot).size<1048576);
 net=true;for(let i=10;i<20;i++)await crests.get('t:'+i);assert(fs.readdirSync(dir).filter(f=>f.endsWith('.png')).length<=5,'cache capped');
 assert(fs.readdirSync(dir).every(f=>/^[0-9a-f]{32}\.png$/.test(f)),'only hashed PNG names in the folder');
 // Eviction is exercised through the real disk-hit and memory-hit paths, not cache internals.
 const budgetDir=path.join(temp,'crest-memory-budget');
 const warmed=createLeagueCrests(sources,crestFetch,{dir:budgetDir});
 for(const key of ['t:31','t:32','t:33'])await warmed.get(key);
 const limited=createLeagueCrests(sources,crestFetch,{dir:budgetDir,maxMemoryBytes:880});
 const budgetCalls=calls;
 for(const key of ['t:31','t:32','t:31','t:33'])assert((await limited.get(key)).src,'disk fixture available');
 assert.equal(calls,budgetCalls,'the limited cache starts by reading real local files');
 // All three files were read, but only two may fit in RAM. Recover the evicted one by fetching its now-missing disk file.
 for(const name of fs.readdirSync(budgetDir))fs.unlinkSync(path.join(budgetDir,name));
 assert((await limited.get('t:31')).src,'a recent hit retained the older key');
 assert.equal(calls,budgetCalls);
 assert((await limited.get('t:32')).src,'evicted PNG is fetched again');
 assert.equal(calls,budgetCalls+1,'disk hits obey the byte budget and recent-use ordering');
 const concurrentDir=path.join(temp,'crest-concurrent');
 const constrained=createLeagueCrests(sources,crestFetch,{dir:concurrentDir,maxFiles:3,maxBytes:330});
 const prior=calls;
 const batch=await Promise.all(['t:20','t:21','t:22','t:20','t:23','t:24'].map(key=>constrained.get(key)));
 assert(batch.every(c=>c?.src?.startsWith('data:image/png;base64,')));
 assert.equal(calls-prior,5,'parallel misses coalesce before touching disk');
 const usage=await constrained.usage();
 assert(usage.files>0&&usage.files<=2&&usage.bytes<=330,'overlapping writes honor both limits by completion');
 assert(fs.readdirSync(concurrentDir).every(f=>/^[0-9a-f]{32}[.]png$/.test(f)),'concurrent commits leave no temp files');
 fs.rmSync(temp,{recursive:true,force:true});
 console.log('PASS My clubs service: followed schedules only (all competitions, own-league fallback), derby stored once, shared and concurrency-limited requests, live scoreboard incidents and 30 s rhythm, stale data kept through an outage and a restart, standings/round/teams/search on demand, provider-only logo URLs; crests PNG-only, disk cache offline, dark→light fallback, capped folder.');
})().catch(e=>{console.error(e);process.exitCode=1});
