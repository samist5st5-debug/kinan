'use strict';
// «My clubs» data from ESPN's public site API. Only the followed teams' own schedules are fetched (results and fixtures,
// every competition); standings, team lists and search are asked for only when the drawer or the customize page needs
// them. Requests share one small queue, the last good answer is kept on failure, and only provider data is persisted
// (which teams are followed belongs to Home preferences).
const fs=require('node:fs/promises');
const {saveProfileStoreAsync}=require('./profile-store.js');
const CARD=require('../ui/league-card.js');
const BASE='https://site.api.espn.com/apis/',SOCCER=BASE+'site/v2/sports/soccer/',SEARCH='https://site.web.api.espn.com/apis/common/v3/search';
const SLUG=/^[a-z0-9][a-z0-9._-]{0,63}$/,TEAM_ID=/^\d{1,8}$/;
// Logos: https on a.espncdn.com and only the provider's team, national-team and competition logo folders.
const LOGO_PATH=/^\/i\/(?:teamlogos\/(?:soccer|countries)\/500(?:-dark)?\/[a-z0-9_-]{1,40}\.png|leaguelogos\/soccer\/500(?:-dark)?\/\d{1,8}\.png)$/i;
function logo(v){try{const u=new URL(String(v||''));return u.protocol==='https:'&&u.hostname==='a.espncdn.com'&&!u.search&&!u.username&&!u.password&&LOGO_PATH.test(u.pathname)?u.href:''}catch{return ''}}
// The provider resizes on its image combiner; 128 px stays crisp at 3x for the largest (40 px) crest.
function crestURL(v){const href=logo(v);return href?'https://a.espncdn.com/combiner/i?img='+new URL(href).pathname+'&w=128&h=128':''}
const darkOf=href=>href?href.replace(/\/500\//,'/500-dark/'):'';
const color=v=>/^[0-9a-f]{6}$/i.test(String(v||''))?String(v).toLowerCase():'';
function club(t){
 const id=String(t?.id||'');if(!TEAM_ID.test(id))return null;
 const logos=Array.isArray(t.logos)?t.logos:[],light=logo(logos.find(l=>l?.rel?.includes('default'))?.href||logos[0]?.href||t.logo),dark=logo(logos.find(l=>l?.rel?.includes('dark'))?.href)||logo(darkOf(light));
 return {id,name:String(t.displayName||t.shortDisplayName||t.name||'').slice(0,100),short:String(t.shortDisplayName||'').slice(0,60),abbr:String(t.abbreviation||'').replace(/[^\p{L}\p{N}]/gu,'').slice(0,4),
  color:color(t.color),logo:light,logoDark:dark,national:t.isNational===true||/\/countries\//.test(light)};
}
function competition(raw,fallback){
 const league=raw?.league||fallback;if(!league||!SLUG.test(league.slug||''))return null;
 const year=Number(raw?.season?.year),stage=String(raw?.seasonType?.name||'').slice(0,100);
 return {slug:league.slug,name:String(league.name||league.abbreviation||league.slug).slice(0,100),isTournament:league.isTournament===true,season:Number.isInteger(year)&&year>=1900&&year<=2200?year:null,stage};
}
// Goals, penalties and cards of a live game, oldest first, from the scoreboard's competition details.
function incidents(details){
 return (Array.isArray(details)?details:[]).map(d=>{
  const kind=d?.penaltyKick?'penalty':d?.scoringPlay?'goal':d?.redCard?'red':d?.yellowCard?'yellow':'';if(!kind)return null;
  return {kind,scored:kind==='penalty'?d.scoringPlay===true:undefined,ownGoal:d.ownGoal===true||undefined,minute:String(d.clock?.displayValue||'').slice(0,10),player:String(d.athletesInvolved?.[0]?.displayName||d.athletesInvolved?.[0]?.shortName||'').slice(0,60),team:String(d.team?.id||'')};
 }).filter(Boolean).slice(-12);
}
function normalizeEvent(raw,previous,now,fallback){
 const comp=raw?.competitions?.[0],status=comp?.status||raw?.status||{},type=status.type||{},teams=(comp?.competitors||[]).map(c=>{const t=club(c.team);return t?{...t,home:c.homeAway==='home',score:c.score==null?null:String(typeof c.score==='object'?c.score.displayValue:c.score).slice(0,8),shootout:c.shootoutScore==null?null:String(c.shootoutScore).slice(0,4)}:null}).filter(Boolean);
 if(teams.length!==2||!Number.isFinite(Date.parse(raw.date))||!/^\d{1,16}$/.test(String(raw.id)))return null;
 const code=String(type.name||'').toUpperCase(),exception=code.includes('POSTPON')?'postponed':code.includes('CANCEL')?'canceled':code.includes('SUSPEND')||code.includes('DELAY')?'suspended':null;
 const state=['pre','in','post'].includes(type.state)?type.state:type.completed?'post':'pre',completed=!exception&&(type.completed===true||state==='post');
 const actual=[raw.endDate,comp.endDate,status.completedAt].find(x=>Number.isFinite(Date.parse(x))&&Date.parse(x)>=Date.parse(raw.date));
 const found=incidents(comp.details);
 return {id:String(raw.id),date:raw.date,timeValid:raw.timeValid!==false&&comp.timeValid!==false,competition:competition(raw,fallback)||previous?.competition||null,state,exception,completed,
  detail:String(status.displayClock&&state==='in'?status.displayClock:type.shortDetail||type.detail||'').slice(0,64),teams,
  incidents:found.length||!previous?.incidents?found:previous.incidents,
  finishedAt:completed?(actual||previous?.finishedAt||(previous?.state==='in'?new Date(now).toISOString():null)):null,finishObservedOnly:completed&&!actual};
}
function standingsGroups(payload){
 const groups=[];
 function visit(node,ancestors=[],depth=0){
  if(!node||typeof node!=='object')return;
  const names=[...ancestors,depth?String(node.name||'').slice(0,100):''].filter(Boolean);
  const entries=(node.standings?.entries||[]).map((e,i)=>{const c=club(e.team);if(!c)return null;const stats=Object.fromEntries((e.stats||[]).filter(s=>Number.isFinite(Number(s.value))).map(s=>[s.name,Number(s.value)]));
   const note=e.note&&/^#[0-9a-f]{6}$/i.test(e.note.color||'')?{color:e.note.color.toLowerCase(),description:String(e.note.description||'').slice(0,80)}:null;
   return {...c,rank:stats.rank||Number(e.position)||i+1,points:stats.points??0,played:stats.gamesPlayed??0,wins:stats.wins??0,draws:stats.ties??0,losses:stats.losses??0,difference:stats.pointDifferential??stats.goalDifference??0,note}}).filter(Boolean).sort((a,b)=>a.rank-b.rank);
  if(entries.length)groups.push({id:String(node.id||groups.length),name:names.join(' · '),entries});
  for(const child of node.children||[])visit(child,names,depth+1);
 }
 visit(payload);return groups;
}
// This provider cache is optional, unlike the user's profile. Read it without blocking Electron's main thread.
const MAX_CACHE_BYTES=64*1024*1024;
async function readLeagueCache(file){
 for(const candidate of [file,file+'.bak']){
  let fd;
  try{
   fd=await fs.open(candidate,'r');
   const st=await fd.stat();
   if(!st.isFile()||st.size<2||st.size>MAX_CACHE_BYTES)continue;
   const bytes=Buffer.alloc(st.size+1);let count=0;
   while(count<bytes.length){
    const {bytesRead}=await fd.read(bytes,count,bytes.length-count,count);
    if(!bytesRead)break;
    count+=bytesRead;
   }
   if(count!==st.size)continue;
   const value=JSON.parse(bytes.toString('utf8',0,count).replace(/^\uFEFF/,''));
   if(value&&typeof value==='object'&&!Array.isArray(value))return value;
  }catch{}finally{await fd?.close().catch(()=>{})}
 }
 return {};
}
function createLeagueService({cacheFile,fetcher=global.fetch,clock=Date.now,concurrency=4,saveCache=saveProfileStoreAsync}={}){
 let persisted={};
 const resources=new Map(),resourcePending=new Map(),teams=new Map(),compLogos=new Map(),waiters=[];let active=0,lastSnapshot=null;
 const eventsById=new Map();
 const ready=cacheFile?readLeagueCache(cacheFile).then(value=>{
  persisted=value;
  for(const e of Array.isArray(value.events)?value.events:[])if(e?.id)eventsById.set(e.id,e);
  for(const t of Array.isArray(value.teams)?value.teams:[])if(t&&TEAM_ID.test(t.id))teams.set(t.id,t);
  for(const [slug,v] of Object.entries(value.compLogos||{}))if(SLUG.test(slug)&&logo(v?.logo))compLogos.set(slug,{logo:logo(v.logo),logoDark:logo(v.logoDark)});
 }):Promise.resolve();
 const acquire=()=>active<concurrency?(active++,Promise.resolve()):new Promise(r=>waiters.push(r));
 const release=()=>{const next=waiters.shift();if(next)next();else active--};
 const learn=t=>{if(t?.id)teams.set(t.id,{...teams.get(t.id),...Object.fromEntries(Object.entries(t).filter(([k,v])=>v!==''&&v!=null&&!['home','score','shootout','rank','points','played','wins','draws','losses','difference','note'].includes(k)))})};
 const learnLeague=l=>{if(!l||!SLUG.test(l.slug||''))return;const logos=l.logos||[],light=logo(logos.find(x=>x?.rel?.includes('default'))?.href||logos[0]?.href),dark=logo(logos.find(x=>x?.rel?.includes('dark'))?.href);if(light)compLogos.set(l.slug,{logo:light,logoDark:dark||light})};
 async function resource(url,ttl){
  const prev=resources.get(url),now=clock();if(prev?.expires>now)return {...prev,stale:false};if(resourcePending.has(url))return resourcePending.get(url);
  const request=(async()=>{await acquire();try{const r=await fetcher(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('league-http-'+r.status);const value=await r.json();if(!value||typeof value!=='object')throw Error('league-json');const entry={value,expires:clock()+ttl,fetchedAt:clock()};resources.set(url,entry);return {...entry,stale:false}}
   catch{if(prev)prev.expires=Math.min(prev.expires,clock()+60000);return {value:prev?.value||null,fetchedAt:prev?.fetchedAt||0,stale:true}}finally{release()}})();
  resourcePending.set(url,request);try{return await request}finally{resourcePending.delete(url)}
 }
 let saveLoop=null,dirty=false;
 function persist(){
  if(!cacheFile)return;
  dirty=true;
  if(!saveLoop)saveLoop=Promise.resolve().then(async()=>{
   try{
    while(dirty){
     dirty=false;
     const value={events:[...eventsById.values()],teams:[...teams.values()].slice(-600),compLogos:Object.fromEntries(compLogos),updatedAt:lastSnapshot?.updatedAt||null};
     try{if(await saveCache(cacheFile,value))persisted=value}catch{} // the in-memory provider data stays available
    }
   }finally{saveLoop=null}
  });
  return saveLoop;
 }
 function ingest(payload,ids,fetchedAt,now){
  if(payload?.team)learn(club(payload.team));
  for(const raw of payload?.events||[]){const old=eventsById.get(String(raw.id));if(old?.observedAt>fetchedAt)continue;const e=normalizeEvent(raw,old,now,null);if(!e||!e.teams.some(t=>ids.includes(t.id)))continue;e.teams.forEach(learn);eventsById.set(e.id,{...e,observedAt:fetchedAt})}
 }
 async function get(follows=[]){
  await ready;
  const list=CARD.normalizeFollows(follows),ids=list.map(f=>f.id),now=clock();
  // A team with nothing cached yet is asked at once; afterwards each feed lives as long as the card's rhythm.
  const ttl=CARD.refreshAfter([...eventsById.values()],ids,now);
  // Results and fixtures of every competition; if the all-competitions feed fails, the team's own league still answers.
  const parts=await Promise.all(list.flatMap(f=>[false,true].map(async fixture=>{
   const suffix='/schedule'+(fixture?'?fixture=true':'');let url=SOCCER+'all/teams/'+f.id+suffix,p=await resource(url,ttl);
   if(p.stale&&!p.value&&f.league!=='all'){url=SOCCER+f.league+'/teams/'+f.id+suffix;p=await resource(url,ttl)}return {...p,url}})));
  parts.forEach(p=>ingest(p.value,ids,p.fetchedAt,now));
  // What just arrived can call for a faster rhythm (a game tomorrow, a kickoff now): shorten the feeds' lifetimes.
  const rhythm=CARD.refreshAfter([...eventsById.values()],ids,now);
  for(const p of parts){const r=resources.get(p.url);if(r&&!p.stale)r.expires=Math.min(r.expires,r.fetchedAt+rhythm)}
  // Live games: the competition scoreboard carries the minute, score and incidents sooner than a team schedule.
  const live=[...eventsById.values()].filter(e=>e.state==='in'&&!e.completed&&e.teams.some(t=>ids.includes(t.id))&&e.competition?.slug);
  const boards=await Promise.all([...new Set(live.map(e=>e.competition.slug))].map(slug=>resource(SOCCER+slug+'/scoreboard',30000)));
  for(const b of boards){learnLeague(b.value?.leagues?.[0]);for(const raw of b.value?.events||[]){const old=eventsById.get(String(raw.id));if(!old)continue;const e=normalizeEvent(raw,old,now,old.competition);if(e)eventsById.set(e.id,{...e,competition:old.competition||e.competition,observedAt:b.fetchedAt})}}
  for(const [id,e] of eventsById)if(!e.teams?.some(t=>ids.includes(t.id))||Date.parse(e.date)<=now-30*86400000||Date.parse(e.date)>=now+200*86400000)eventsById.delete(id);
  const events=[...eventsById.values()].sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  const stale=parts.some(p=>p.stale)||boards.some(p=>p.stale),anyFresh=[...parts,...boards].some(p=>p.value&&!p.stale);
  const shown=new Set([...ids,...events.flatMap(e=>e.teams.map(t=>t.id))]);
  const value={ok:!!(events.length||anyFresh||!ids.length),follows:list,teams:Object.fromEntries([...teams].filter(([id])=>shown.has(id))),events,
   updatedAt:anyFresh?new Date(now).toISOString():lastSnapshot?.updatedAt||persisted.updatedAt||null,refreshAfterMs:CARD.refreshAfter(events,ids,now),stale};
  lastSnapshot=value;if(anyFresh)await persist();return value;
 }
 // A competition's table (groups when it has them) or, for a knockout competition, its current round's fixtures.
 async function standings(slug){
  await ready;
  slug=String(slug||'');if(!SLUG.test(slug))return {ok:false,slug};
  const table=await resource(BASE+'v2/sports/soccer/'+slug+'/standings',600000),groups=standingsGroups(table.value);
  groups.forEach(g=>g.entries.forEach(learn));
  const board=await resource(SOCCER+slug+'/scoreboard',groups.length?3600000:300000);learnLeague(board.value?.leagues?.[0]);
  const league=board.value?.leagues?.[0],events=groups.length?[]:(board.value?.events||[]).map(raw=>normalizeEvent(raw,eventsById.get(String(raw.id)),clock(),league)).filter(Boolean).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  events.forEach(e=>e.teams.forEach(learn));await persist();
  return {ok:!!(groups.length||events.length),slug,name:String(league?.name||table.value?.name||slug).slice(0,100),kind:groups.length?'table':'round',groups,events,
   stage:events[0]?.competition?.stage||'',stale:table.stale||board.stale,updatedAt:table.fetchedAt?new Date(table.fetchedAt).toISOString():null};
 }
 // The teams of one competition, for the customize page.
 async function teamList(slug){
  await ready;
  slug=String(slug||'');if(!SLUG.test(slug))return {ok:false,slug,teams:[]};
  const p=await resource(SOCCER+slug+'/teams',24*3600000),list=(p.value?.sports?.[0]?.leagues?.[0]?.teams||[]).map(x=>club(x.team)).filter(x=>x?.name);
  list.forEach(learn);if(list.length)await persist();
  return {ok:list.length>0,slug,stale:p.stale,teams:list.map(t=>({...t,league:slug})).sort((a,b)=>a.name.localeCompare(b.name))};
 }
 // Team search: the provider's soccer team search (Latin names) plus Arabic names this card knows.
 async function search(query){
  await ready;
  const q=String(query||'').normalize('NFKC').trim().slice(0,40);if(q.length<2||!/^[\p{L}\p{N} .'&-]+$/u.test(q))return {ok:true,query:q,teams:[]};
  const terms=/[\u0600-\u06ff]/.test(q)?CARD.arabicMatches(q).slice(0,4):[q];
  const results=await Promise.all(terms.map(term=>resource(SEARCH+'?'+new URLSearchParams({query:term,limit:'20',type:'team',sport:'soccer'}),600000)));
  const seen=new Set(),out=[];
  for(const r of results)for(const item of r.value?.items||[]){
   if(item?.sport!=='soccer'||item.type!=='team')continue;const t=club(item);if(!t||seen.has(t.id))continue;seen.add(t.id);
   const league=SLUG.test(item.defaultLeagueSlug||'')?item.defaultLeagueSlug:SLUG.test(item.league||'')?item.league:'all';
   if(/(^|\.)w(\.|$)|wwc|nwsl|wchampions|women/.test(league))continue; // the card follows men's football, like its competitions
   learn(t);out.push({...t,league});
  }
  return {ok:!results.every(r=>r.stale),query:q,teams:out.slice(0,24)};
 }
 // Crest keys the renderer may ask for: t:<team id> and c:<competition slug>, with :d for the dark variant.
 async function crestSources(key){
  await ready;
  const m=/^(t|c):([a-z0-9._-]{1,64})(:d)?$/i.exec(String(key||''));if(!m)return [];
  const dark=!!m[3];let light='',darkHref='';
  if(m[1]==='t'){const t=teams.get(m[2]);light=t?.logo||'';darkHref=t?.logoDark||''}
  else{const known=compLogos.get(m[2]),id=CARD.competition(m[2])?.logo;light=known?.logo||(id?'https://a.espncdn.com/i/leaguelogos/soccer/500/'+id+'.png':'');darkHref=known?.logoDark||(id?darkOf(light):'')}
  const urls=(dark?[darkHref,light]:[light]).map(crestURL).filter(Boolean);
  return [...new Set(urls)].map((url,i)=>({url,variant:dark&&i===0?'dark':'light'}));
 }
 return {get,standings,teams:teamList,search,crestSources,knownTeams:()=>[...teams.values()]};
}
module.exports={createLeagueService,club,logo,crestURL,competition,incidents};
