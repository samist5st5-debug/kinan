/* «My clubs» card logic shared by the Home card (renderer) and the league service (main): the competition catalog,
   followed-team preferences and their migration, the live/upcoming/results tabs, paging and live hints.
   Pure functions only: no DOM, no network. */
(function(root){'use strict';
// Competitions the provider (ESPN public site API) answers for, checked 2026-11-12. logo is the provider's league
// logo id (a.espncdn.com/i/leaguelogos/soccer/500/<id>.png) or null when the provider has none. teams: the
// provider lists this competition's teams, so the customize page can browse it. group: the customize page group.
const COMPETITIONS=Object.freeze([
 ['ksa.1','saudi',2488,'league',true],['ksa.kings.cup','saudi',null,'cup',true],
 ['eng.1','europe',23,'league',true],['esp.1','europe',15,'league',true],['ita.1','europe',12,'league',true],
 ['ger.1','europe',10,'league',true],['fra.1','europe',9,'league',true],['por.1','europe',14,'league',true],
 ['ned.1','europe',11,'league',true],['tur.1','europe',18,'league',true],
 ['uefa.champions','europe',2,'cup',true],['uefa.europa','europe',2310,'cup',true],['uefa.europa.conf','europe',20296,'cup',true],
 ['eng.fa','europe',40,'cup',false],['esp.copa_del_rey','europe',80,'cup',false],
 ['afc.champions','arab',2200,'cup',true],['afc.cup','arab',2243,'cup',true],['caf.champions','arab',2391,'cup',true],
 ['fifa.cwc','arab',1932,'cup',false],['fifa.intercontinental_cup','arab',null,'cup',false],
 ['fifa.worldq.afc','national',62,'cup',true],['fifa.worldq.uefa','national',67,'cup',true],['fifa.worldq.caf','national',63,'cup',true],
 ['fifa.worldq.conmebol','national',65,'cup',true],['fifa.world','national',4,'cup',true],['afc.asian.cup','national',null,'cup',true],
 ['uefa.euro','national',74,'cup',false],['uefa.nations','national',2395,'cup',false],['conmebol.america','national',83,'cup',false],
 ['caf.nations','national',76,'cup',false],['global.gulf_cup','national',null,'cup',false],['fifa.friendly','national',53,'cup',false]
].map(([slug,group,logo,kind,teams])=>Object.freeze({slug,group,logo,kind,teams})));
const GROUPS=Object.freeze(['saudi','europe','arab','national']);
const SLUG=/^[a-z0-9][a-z0-9._-]{0,63}$/,TEAM_ID=/^\d{1,8}$/;
const competition=slug=>COMPETITIONS.find(c=>c.slug===slug)||null;
// Arabic names for the clubs and national teams people here follow most. Anything else keeps the provider's name.
const ARABIC_NAMES=Object.freeze({'Abha':'أبها','Al Ahli':'الأهلي','Al Diriyah':'الدرعية','Al Ettifaq':'الاتفاق','Al Faisaly':'الفيصلي',
 'Al Fateh':'الفتح','Al Fayha':'الفيحاء','Al Hazem':'الحزم','Al Hilal':'الهلال','Al Ittihad':'الاتحاد','Al Khaleej':'الخليج',
 'Al Kholood':'الخلود','Al Nassr':'النصر','Al Qadsiah':'القادسية','Al Riyadh':'الرياض','Al Shabab':'الشباب','Al Taawoun':'التعاون',
 'Neom SC':'نيوم','Al Akhdoud':'الأخدود','Al Okhdood':'الأخدود','Al Orobah':'العروبة','Al Raed':'الرائد','Al Wehda':'الوحدة',
 'Damac':'ضمك','Al Najma':'النجمة','Al Ain':'العين','Al Sadd':'السد','Al Wasl':'الوصل','Al-Gharafa':'الغرافة','Shabab Al Ahli':'شباب الأهلي',
 'Al-Shamal':'الشمال','Al-Rayyan SC':'الريان','Al Wahda FC':'الوحدة الإماراتي','Al Jazira Club':'الجزيرة','Esteghlal FC':'استقلال طهران',
 'Al-Quwa Al-Jawiya':'القوة الجوية','Tractor':'تراكتور','Kuwait SC':'الكويت','Al-Shorta SC':'الشرطة','Al-Muharraq SC':'المحرق',
 'Liverpool':'ليفربول','Arsenal':'آرسنال','Chelsea':'تشيلسي','Manchester City':'مانشستر سيتي','Manchester United':'مانشستر يونايتد',
 'Tottenham Hotspur':'توتنهام','Newcastle United':'نيوكاسل','Aston Villa':'أستون فيلا','Real Madrid':'ريال مدريد','Barcelona':'برشلونة',
 'Atlético Madrid':'أتلتيكو مدريد','Sevilla':'إشبيلية','Valencia':'فالنسيا','Villarreal':'فياريال','Real Sociedad':'ريال سوسيداد','Athletic Club':'أتلتيك بلباو','Celta Vigo':'سيلتا فيغو','Real Betis':'ريال بيتيس','Girona':'جيرونا','Juventus':'يوفنتوس','Internazionale':'إنتر ميلان','AC Milan':'ميلان',
 'Napoli':'نابولي','AS Roma':'روما','Bayern Munich':'بايرن ميونخ','Borussia Dortmund':'بوروسيا دورتموند','Bayer Leverkusen':'باير ليفركوزن',
 'Paris Saint-Germain':'باريس سان جيرمان','Marseille':'مارسيليا','Benfica':'بنفيكا','Porto':'بورتو','Sporting CP':'سبورتنغ لشبونة',
 'Galatasaray':'غلطة سراي','Fenerbahce':'فنربخشة','Ajax':'أياكس','Al Ahly':'الأهلي المصري','Zamalek':'الزمالك','Wydad AC':'الوداد',
 'Raja Casablanca':'الرجاء','Esperance Sportive de Tunis':'الترجي','MC Alger':'مولودية الجزائر','Al Hilal Omdurman':'الهلال السوداني','Al-Merrikh':'المريخ',
 'Saudi Arabia':'السعودية','Qatar':'قطر','United Arab Emirates':'الإمارات','Kuwait':'الكويت','Bahrain':'البحرين','Oman':'عُمان',
 'Iraq':'العراق','Jordan':'الأردن','Syria':'سوريا','Lebanon':'لبنان','Palestine':'فلسطين','Yemen':'اليمن','Egypt':'مصر','Morocco':'المغرب',
 'Algeria':'الجزائر','Tunisia':'تونس','Libya':'ليبيا','Sudan':'السودان','Japan':'اليابان','South Korea':'كوريا الجنوبية','Australia':'أستراليا',
 'Iran':'إيران','Uzbekistan':'أوزبكستان','China PR':'الصين','Brazil':'البرازيل','Argentina':'الأرجنتين','France':'فرنسا','Spain':'إسبانيا',
 'England':'إنجلترا','Germany':'ألمانيا','Italy':'إيطاليا','Portugal':'البرتغال','Netherlands':'هولندا','Belgium':'بلجيكا','Croatia':'كرواتيا',
 'United States':'الولايات المتحدة','Mexico':'المكسيك','Senegal':'السنغال','Nigeria':'نيجيريا'});
function teamName(name,locale){return locale==='ar'&&ARABIC_NAMES[name]?ARABIC_NAMES[name]:String(name||'')}
// Arabic search: provider names whose Arabic name contains the query, so «برشلونة» finds Barcelona.
function arabicMatches(query){const q=String(query||'').trim();if(!q||!/[\u0600-\u06ff]/.test(q))return [];return Object.keys(ARABIC_NAMES).filter(k=>ARABIC_NAMES[k].includes(q)).slice(0,8)}

// Saved preference: pref.league. follows are {id,league}, in the user's order, unlimited.
const DEFAULTS=Object.freeze({follows:[],defaultTab:'auto',resultDays:2,hideEmptyTabs:true,hints:{goals:true,penalties:true,red:true,yellow:false},drawerExtra:[]});
const TABS=Object.freeze(['live','upcoming','results']),DEFAULT_TABS=Object.freeze(['auto',...TABS]),RESULT_DAYS=Object.freeze([1,2,3,7]);
// Before v2 the card kept up to three Roshn club ids (league.clubs) or, earlier still, catalog keys / Arabic names.
const LEGACY_IDS=Object.freeze({clubHilal:'929','الهلال':'929',clubNassr:'817','النصر':'817',clubIttihad:'2276','الاتحاد':'2276',clubAhli:'8346','الأهلي':'8346',
 clubShabab:'793','الشباب':'793',clubQadsiah:'22022','القادسية':'22022',clubTaawoun:'18459','التعاون':'18459',clubEttifaq:'8363','الاتفاق':'8363'});
function normalizeFollows(list){
 const seen=new Set(),out=[];
 for(const item of Array.isArray(list)?list:[]){
  const raw=item&&typeof item==='object'?item:{id:item};let id=String(raw.id??'');if(LEGACY_IDS[id])id=LEGACY_IDS[id];
  if(!TEAM_ID.test(id)||seen.has(id))continue;seen.add(id);out.push({id,league:SLUG.test(String(raw.league||''))?String(raw.league):'ksa.1'});
 }
 return out;
}
function migratePrefs(saved,topLevelClubs){
 const s=saved&&typeof saved==='object'?saved:{};
 const follows=Array.isArray(s.follows)?s.follows:[...(Array.isArray(s.clubs)?s.clubs:Array.isArray(topLevelClubs)?topLevelClubs:[]),...(Array.isArray(s.legacyClubs)?s.legacyClubs:[])];
 const hints=s.hints&&typeof s.hints==='object'?s.hints:{};
 return {follows:normalizeFollows(follows),defaultTab:DEFAULT_TABS.includes(s.defaultTab)?s.defaultTab:'auto',
  resultDays:RESULT_DAYS.includes(Number(s.resultDays))?Number(s.resultDays):2,hideEmptyTabs:s.hideEmptyTabs!==false,
  hints:Object.fromEntries(Object.entries(DEFAULTS.hints).map(([k,v])=>[k,typeof hints[k]==='boolean'?hints[k]:v])),
  drawerExtra:[...new Set((Array.isArray(s.drawerExtra)?s.drawerExtra:[]).map(String).filter(x=>SLUG.test(x)))].slice(0,40)};
}

function riyadhDay(value){const date=new Date(value);if(!Number.isFinite(+date))return '';const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);const get=k=>parts.find(x=>x.type===k)?.value||'';return get('year')+'-'+get('month')+'-'+get('day')}
const has=(e,id)=>e&&Array.isArray(e.teams)&&e.teams.some(t=>String(t.id)===String(id))&&Number.isFinite(Date.parse(e.date));
const isLive=e=>e.state==='in'&&!e.completed&&!e.exception;
const finishTime=e=>Date.parse(e.finishedAt||e.date);
// One entry per followed team in each tab: its live game, its next game and its last result (kept resultDays).
// Two followed teams playing each other share one entry. Upcoming is soonest first, results newest first.
function tabEntries(follows,events,now=Date.now(),options={}){
 const days=RESULT_DAYS.includes(Number(options.resultDays))?Number(options.resultDays):2,ids=normalizeFollows(follows).map(f=>f.id);
 const list=(Array.isArray(events)?events:[]).filter(e=>e&&Array.isArray(e.teams)),out={live:[],upcoming:[],results:[]},seen={live:new Set(),upcoming:new Set(),results:new Set()};
 const add=(tab,e,id)=>{if(!e)return;if(seen[tab].has(e.id)){out[tab].find(x=>x.event.id===e.id).teams.push(id);return}seen[tab].add(e.id);out[tab].push({event:e,teams:[id]})};
 for(const id of ids){
  const mine=list.filter(e=>has(e,id));
  add('live',mine.filter(isLive).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))[0],id);
  // A kickoff the provider has not marked live yet stays "upcoming" for a few hours rather than vanishing.
  add('upcoming',mine.filter(e=>e.state==='pre'&&!e.completed&&e.exception!=='canceled'&&Date.parse(e.date)>=now-4*3600000).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date))[0],id);
  add('results',mine.filter(e=>!e.exception&&(e.completed||e.state==='post')&&finishTime(e)<=now+3600000&&finishTime(e)>=now-days*86400000).sort((a,b)=>finishTime(b)-finishTime(a))[0],id);
 }
 out.upcoming.sort((a,b)=>Date.parse(a.event.date)-Date.parse(b.event.date));
 out.results.sort((a,b)=>finishTime(b.event)-finishTime(a.event));
 return out;
}
// Which tab opens: a live game always wins; otherwise the saved default (auto: upcoming, then results).
function autoTab(entries,defaultTab='auto'){
 if(entries.live.length)return 'live';
 if(TABS.includes(defaultTab)&&entries[defaultTab].length)return defaultTab;
 return entries.upcoming.length?'upcoming':entries.results.length?'results':'upcoming';
}
// The shown tab: the user's pick holds until the page closes, except a game that just went live takes over.
function chooseTab({entries,defaultTab='auto',manual=null,previousLive=0}){
 if(entries.live.length&&entries.live.length>previousLive)return 'live';
 if(manual&&TABS.includes(manual)&&(entries[manual].length||manual!=='live'))return manual;
 return autoTab(entries,defaultTab);
}
function visibleTabs(entries,hideEmpty=true,current=''){return TABS.filter(t=>t==='live'?entries.live.length>0:!hideEmpty||entries[t].length>0||t===current)}
// One or two followed teams: one large tile per page. Three or more: two compact rows per page.
function pages(items,followCount,rows=2){const size=followCount<=2?1:Math.max(1,Math.floor(Number(rows))||2),list=Array.isArray(items)?items:[],out=[];for(let i=0;i<list.length;i+=size)out.push(list.slice(i,i+size));return {layout:size===1?'large':'compact',pages:out}}
function clampPage(page,count){return count?Math.max(0,Math.min(count-1,Number(page)||0)):0}
// Latest live event the user asked to see (goals, penalties, red and yellow cards are separate switches).
function liveHint(event,hints=DEFAULTS.hints){
 const list=(event?.incidents||[]).filter(x=>x.kind==='penalty'?hints.penalties:x.kind==='goal'?hints.goals:x.kind==='red'?hints.red:x.kind==='yellow'?hints.yellow:false);
 return list.length?list[list.length-1]:null;
}
// How soon the card asks again: live 30 s, around a kickoff (15 min before until it goes live) 1 min, a game within
// 48 h 5 min, otherwise 3 h, but never later than the moment the next game comes within 48 h.
function refreshAfter(events,ids,now=Date.now()){
 const mine=(Array.isArray(events)?events:[]).filter(e=>(ids||[]).some(id=>has(e,id)));
 if(mine.some(isLive))return 30000;
 if(mine.some(e=>e.state==='pre'&&!e.exception&&Date.parse(e.date)-now<15*60000&&now-Date.parse(e.date)<3*3600000))return 60000;
 if(mine.some(e=>Math.abs(Date.parse(e.date)-now)<48*3600000&&!e.exception))return 300000;
 const next=mine.filter(e=>e.state==='pre'&&!e.exception).map(e=>Date.parse(e.date)-48*3600000-now).filter(x=>x>0).sort((a,b)=>a-b)[0];
 return Math.max(300000,Math.min(3*3600000,next??Infinity));
}
// Competitions the standings drawer offers: every one a followed team plays in (from its schedule), then the user's extras.
function drawerCompetitions(follows,events,extra=[]){
 const ids=normalizeFollows(follows).map(f=>f.id),seen=new Set(),out=[];
 const push=slug=>{if(slug&&SLUG.test(slug)&&!seen.has(slug)){seen.add(slug);out.push(slug)}};
 for(const f of normalizeFollows(follows))if(competition(f.league)?.kind==='league')push(f.league);
 const now=Date.now();
 for(const e of [...(Array.isArray(events)?events:[])].sort((a,b)=>Math.abs(Date.parse(a.date)-now)-Math.abs(Date.parse(b.date)-now)))if(ids.some(id=>has(e,id))&&e.competition?.slug&&e.competition.slug!=='club.friendly')push(e.competition.slug);
 for(const slug of extra||[])push(slug);
 return out;
}
// Standings zone notes come from the provider in English; the common ones have an interface string.
function noteKey(text){
 const v=String(text||'');
 for(const [re,key] of [[/relegation play-?off/i,'kcNoteRelegationPlayoff'],[/relegat/i,'kcNoteRelegation'],[/round of 16/i,'kcNoteRound16'],[/play-?off/i,'kcNotePlayoff'],
  [/champions league qualif/i,'kcNoteUclQual'],[/champions league elite|afc champions/i,'kcNoteAcl'],[/champions league/i,'kcNoteUcl'],[/europa league/i,'kcNoteUel'],[/conference league/i,'kcNoteUecl'],
  [/promot/i,'kcNotePromotion'],[/next round|qualif|advance/i,'kcNoteAdvance']])if(re.test(v))return key;
 return '';
}
function moveFollow(follows,id,delta){const list=normalizeFollows(follows),i=list.findIndex(f=>f.id===String(id)),j=i+delta;if(i<0||j<0||j>=list.length)return list;const [x]=list.splice(i,1);list.splice(j,0,x);return list}
function toggleFollow(follows,team){const list=normalizeFollows(follows),id=String(team?.id||'');if(!TEAM_ID.test(id))return list;return list.some(f=>f.id===id)?list.filter(f=>f.id!==id):[...list,{id,league:SLUG.test(String(team.league||''))?team.league:'ksa.1'}]}
const api=Object.freeze({COMPETITIONS,GROUPS,TABS,DEFAULT_TABS,RESULT_DAYS,DEFAULTS,competition,teamName,arabicMatches,normalizeFollows,migratePrefs,riyadhDay,
 tabEntries,autoTab,chooseTab,visibleTabs,pages,clampPage,liveHint,refreshAfter,drawerCompetitions,noteKey,moveFollow,toggleFollow});
root.KINAN_LEAGUE=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
