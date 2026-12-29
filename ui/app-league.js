'use strict';
/* KINAN shell UI, part of app.js: the «My clubs» Home card (its standings drawer is app-league-drawer.js, its
   customize page app-league-customize.js).
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html.
   Logic that needs no DOM (tabs, paging, migration, catalog) lives in league-card.js (window.KINAN_LEAGUE). */
const KL=window.KINAN_LEAGUE;
let leagueData=null,leagueStatus='loading',leagueBusy=false,lastLeagueAttempt=0,leagueReload=false;
// The shown tab and page live only as long as this page: a tab the user picks holds until it closes.
const leagueView={manual:null,page:0,tab:'',previousLive:0};
const leagueDrawer={slug:'',standings:new Map(),pending:new Set()};
const leagueCustomize={slug:'ksa.1',query:'',results:null,teams:new Map(),searchTimer:0,searchSeq:0,extrasOpen:false};

// Compact rows per page: the card fills the sports card on Home (about 220 px), so four rows fit, not two.
const LEAGUE_ROWS=4;
const leagueFollows=()=>pref.league.follows;
const leagueFollowed=id=>leagueFollows().some(f=>f.id===String(id));
function leagueTeam(id,fallback){return {id:String(id),name:'',...fallback,...(leagueData?.teams?.[id]||{}),...(leagueCustomize.results||[]).find(t=>t.id===id),...[...leagueCustomize.teams.values()].flat().find(t=>t.id===id)}}
function leagueTeamName(team){return KL.teamName(team?.name||'',locale)||'—'}
function leagueCompName(slug,fallback){const key='lc:'+slug;return Object.prototype.hasOwnProperty.call(I18N.translations[locale],key)?t(key):(fallback||slug||t('leagueCompetitionUnknown'))}
// Initials for a team without a crest: plain text in the team colour, no plate behind it.
function leagueInitials(team){
 const name=leagueTeamName(team);
 if(locale==='ar'&&/[\u0600-\u06ff]/.test(name)){const words=name.split(/\s+/).map(w=>w.replace(/^ال/,'')).filter(Boolean);return (words.length>1?words[0][0]+words[1][0]:words[0]?.slice(0,2))||'؟'}
 return (team?.abbr||name.replace(/[^A-Za-z0-9 ]/g,'').split(/\s+/).map(w=>w[0]).join('')||'?').slice(0,3).toUpperCase();
}
// A crest: the source PNG once it arrives (dark variant on dark surfaces), initials until then or when there is none.
// Initials take the team colour unless it is near black or near white, which vanishes on one of the two surfaces.
function leagueMonoColor(hex){
 if(!/^[0-9a-f]{6}$/i.test(hex||''))return '';
 const [r,g,b]=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255),y=0.2126*r+0.7152*g+0.0722*b;
 return y>0.08&&y<0.85?hex:'';
}
function leagueCrest(kind,id,size,team){
 const hex=leagueMonoColor(team?.color),color=hex?' style="--kc-color:#'+hex+'"':'';
 const mono=kind==='t'?leagueInitials(team):leagueCompName(id).split(/\s+/).map(w=>w.replace(/^ال(?=..)/,'')[0]).join('').slice(0,2).toUpperCase();
 return '<span class="kc-crest kc-crest-'+size+'" data-kc-crest="'+esc(kind+':'+id)+'"'+color+' aria-hidden="true"><span class="kc-mono">'+esc(mono)+'</span></span>';
}
const leagueCrestCache=new Map(),leagueCrestPending=new Map();
function leagueDarkSurface(node){
 const host=node.closest('.home-league')||(node.closest('#dialogRoot')?null:node);
 if(!host||!host.classList?.contains('home-league'))return document.body.classList.contains('dark');
 const [r,g,b]=(getComputedStyle(host).color.match(/[\d.]+/g)||[0,0,0]).map(Number);return (0.2126*r+0.7152*g+0.0722*b)/255>0.55;
}
async function hydrateLeagueCrests(){
 if(!api.leagueCrest)return;
 const nodes=[...document.querySelectorAll('[data-kc-crest]')];
 await Promise.all(nodes.map(async node=>{
  const key=node.dataset.kcCrest+(leagueDarkSurface(node)?':d':'');if(node.dataset.kcShown===key)return;
  let value=leagueCrestCache.get(key);
  if(value===undefined){if(!leagueCrestPending.has(key))leagueCrestPending.set(key,api.leagueCrest(key).catch(()=>'').finally(()=>leagueCrestPending.delete(key)));value=await leagueCrestPending.get(key);leagueCrestCache.set(key,value||'')}
  if(!value||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value.src||'')||!node.isConnected)return;
  let img=node.querySelector('img');if(!img){img=document.createElement('img');img.alt='';img.decoding='sync';img.draggable=false;node.prepend(img)}
  if(img.getAttribute('src')!==value.src)img.src=value.src;
  // A light crest on a dark surface (no dark variant at the source) gets a soft outline on the crest itself.
  node.classList.toggle('kc-crest-outline',key.endsWith(':d')&&value.variant!=='dark');node.classList.add('has-img');node.dataset.kcShown=key;
 }));
}
document.addEventListener('error',e=>{const node=e.target.closest?.('.kc-crest');if(node&&e.target.tagName==='IMG'){e.target.remove();node.classList.remove('has-img');delete node.dataset.kcShown}},true);

// Times are shown in Riyadh time, in the interface language.
function leagueTime(value){return new Intl.DateTimeFormat(locale==='ar'?'ar-SA-u-nu-latn-ca-gregory':'en-GB',{hour:'numeric',minute:'2-digit',hour12:locale==='ar',timeZone:'Asia/Riyadh'}).format(new Date(value))}
// short: the narrow column of a compact row (today, then the short weekday or date).
function leagueDay(value,short=false){
 const day=KL.riyadhDay(value),today=KL.riyadhDay(Date.now()),diff=Math.round((Date.parse(day+'T12:00:00Z')-Date.parse(today+'T12:00:00Z'))/86400000);
 if(diff===0)return t('kcToday');if(!short&&diff===1)return t('kcTomorrow');if(!short&&diff===-1)return t('kcYesterday');
 return new Intl.DateTimeFormat(locale==='ar'?'ar-SA-u-nu-latn-ca-gregory':'en-GB',Math.abs(diff)<7?{weekday:short&&locale!=='ar'?'short':'long',timeZone:'Asia/Riyadh'}:{day:'numeric',month:'short',timeZone:'Asia/Riyadh'}).format(new Date(value));
}
// The hint names the player by surname only («هدف · Mitrović · 58'»), so it fits the card's single caption line.
function leagueHintText(hint){
 if(!hint)return '';hint={...hint,player:String(hint.player||'').split(/\s+/).filter(Boolean).pop()||''};
 const label=t(hint.kind==='penalty'?(hint.scored===false?'kcHintPenaltyMissed':'kcHintPenalty'):hint.kind==='goal'?(hint.ownGoal?'kcHintOwnGoal':'kcHintGoal'):hint.kind==='red'?'kcHintRed':'kcHintYellow');
 return [label,hint.player,hint.minute].filter(Boolean).join(' · ');
}
// The same hint as markup: each part isolated, so a Latin name and the minute keep their order inside Arabic text.
function leagueHintHtml(hint){const text=leagueHintText(hint);return text?text.split(' · ').map((x,i,a)=>'<bdi'+(i===a.length-1&&/\d'/.test(x)?' dir="ltr"':'')+'>'+esc(x)+'</bdi>').join(' · '):''}
const leagueHintIcon=hint=>hint?'<span class="kc-hint-mark kc-hint-'+hint.kind+'" aria-hidden="true"></span>':'';
// The home team sits at the inline start (right in Arabic), so its goals are written on that side too.
function leagueScore(e){const [h,a]=[e.teams.find(x=>x.home)||e.teams[0],e.teams.find(x=>!x.home)||e.teams[1]],pair=[String(h.score??'0'),String(a.score??'0')];if(locale==='ar')pair.reverse();return '<bdi dir="ltr">'+esc(pair[0])+' - '+esc(pair[1])+'</bdi>'}
function leagueCenter(tab,e){
 if(tab==='upcoming'){
  const when=e.exception==='postponed'?t('kcPostponed'):e.timeValid===false?t('leagueTimeTbc'):leagueTime(e.date);
  return {main:'<bdi>'+esc(when)+'</bdi>',sub:esc(leagueDay(e.date)),title:when+' · '+leagueDay(e.date)};
 }
 if(tab==='live')return {main:leagueScore(e),sub:'<span class="kc-live-dot"></span><bdi dir="ltr">'+esc(e.detail||t('kcLive'))+'</bdi>',title:t('kcLive')+' '+(e.detail||''),live:true};
 const ft=e.detail&&/pen|aet|p$/i.test(e.detail)?' ('+e.detail+')':'';
 return {main:leagueScore(e),sub:esc(t('kcFullTime')+ft+' · '+leagueDay(e.finishedAt||e.date)),title:t('kcFullTime')+' · '+leagueDay(e.finishedAt||e.date)};
}
function leagueMatchLabel(tab,entry){
 const e=entry.event,[h,a]=[e.teams.find(x=>x.home)||e.teams[0],e.teams.find(x=>!x.home)||e.teams[1]];
 const score=tab==='upcoming'?'':' '+(h.score??0)+' - '+(a.score??0);
 return leagueTeamName(h)+score+' '+leagueTeamName(a)+' · '+leagueCenter(tab,e).title+' · '+leagueCompName(e.competition?.slug,e.competition?.name)+' · '+t('kcOpenStandings');
}
function leagueSide(team,size,end){
 const name='<span class="kc-name'+(leagueFollowed(team.id)?' is-mine':'')+'">'+esc(leagueTeamName({...leagueTeam(team.id,team),...team}))+'</span>';
 const crest=leagueCrest('t',team.id,size,{...leagueTeam(team.id),...team});
 return '<span class="kc-side'+(end?' kc-side-end':'')+'">'+(end?name+crest:crest+name)+'</span>';
}
function leagueLarge(tab,entry){
 const e=entry.event,c=leagueCenter(tab,e),[h,a]=[e.teams.find(x=>x.home)||e.teams[0],e.teams.find(x=>!x.home)||e.teams[1]];
 return '<button type="button" class="kc-match kc-large'+(c.live?' is-live':'')+'" data-kc-open="'+esc(e.id)+'" aria-label="'+esc(leagueMatchLabel(tab,entry))+'">'+
  leagueSide(h,'lg',false)+'<span class="kc-mid"><b>'+c.main+'</b><small>'+c.sub+'</small></span>'+leagueSide(a,'lg',true)+'</button>';
}
function leagueRow(tab,entry){
 const e=entry.event,c=leagueCenter(tab,e),[h,a]=[e.teams.find(x=>x.home)||e.teams[0],e.teams.find(x=>!x.home)||e.teams[1]],hint=tab==='live'?KL.liveHint(e,pref.league.hints):null;
 const when=tab==='live'?'<bdi dir="ltr">'+esc(e.detail||'')+'</bdi>'+leagueHintIcon(hint):tab==='upcoming'?esc(leagueDay(e.date,true)):esc(leagueDay(e.finishedAt||e.date,true));
 return '<button type="button" class="kc-match kc-row'+(c.live?' is-live':'')+'" data-kc-open="'+esc(e.id)+'" aria-label="'+esc(leagueMatchLabel(tab,entry)+(hint?' · '+leagueHintText(hint):''))+'"'+(hint?' title="'+esc(leagueHintText(hint))+'"':'')+'>'+
  leagueSide(h,'sm',true)+'<span class="kc-mid"><b>'+c.main+'</b></span>'+leagueSide(a,'sm',false)+'<span class="kc-when">'+when+'</span></button>';
}
function leagueEntries(){return KL.tabEntries(leagueFollows(),leagueData?.events||[],Date.now(),{resultDays:pref.league.resultDays})}
function renderLeague(){
 const node=$('homeLeague');if(!node||!pref.home.sections.league)return;
 const follows=leagueFollows(),entries=leagueEntries();
 const tab=KL.chooseTab({entries,defaultTab:pref.league.defaultTab,manual:leagueView.manual,previousLive:leagueView.previousLive});
 if(entries.live.length>leagueView.previousLive&&tab==='live')leagueView.manual=null;
 if(tab!==leagueView.tab){leagueView.tab=tab;leagueView.page=0}
 leagueView.previousLive=entries.live.length;
 const tabs=KL.visibleTabs(entries,pref.league.hideEmptyTabs,tab),label={live:'kcLive',upcoming:'kcUpcoming',results:'kcResults'};
 const tablist=follows.length&&leagueData?.ok?'<div class="kc-tabs" role="tablist" aria-label="'+esc(t('kcTabsLabel'))+'">'+tabs.map(name=>'<button type="button" role="tab" id="kcTab-'+name+'" data-kc-tab="'+name+'" aria-controls="kcPanel" aria-selected="'+(name===tab)+'" tabindex="'+(name===tab?0:-1)+'"'+(entries[name].length?'':' class="is-empty"')+'>'+
  (name==='live'?'<span class="kc-count" aria-label="'+esc(t('kcLiveCount').replace('{n}',entries.live.length))+'">'+entries.live.length+'</span>':'')+'<span>'+esc(t(label[name]))+'</span></button>').join('')+'</div>':'';
 const head='<div class="kc-head"><h2>'+esc(t('league'))+'</h2>'+tablist+
  '<button type="button" class="kc-icon" data-kc-expand title="'+esc(t('kcStandings'))+'" aria-label="'+esc(t('kcStandings'))+'">'+KinanIcons.svg('standings')+'</button></div>';
 let body,foot='';
 if(!follows.length)body='<div class="kc-empty"><span>'+esc(t('kcChooseTeams'))+'</span><button type="button" class="kc-link" data-kc-customize>'+esc(t('kcCustomize'))+'</button></div>';
 else if(leagueStatus!=='ready'||!leagueData?.ok)body='<div class="kc-empty" role="status">'+esc(t(leagueStatus==='loading'?'leagueLoading':'leagueError'))+'</div>';
 else if(!entries[tab].length)body='<div class="kc-empty">'+esc(t('kcNothing'))+'</div>';
 else{
  const {layout,pages}=KL.pages(entries[tab],follows.length,LEAGUE_ROWS),page=KL.clampPage(leagueView.page,pages.length);leagueView.page=page;
  const items=pages[page];
  body='<div class="kc-body" id="kcPanel" role="tabpanel" aria-labelledby="kcTab-'+tab+'" tabindex="0" data-layout="'+layout+'" aria-roledescription="'+esc(t('kcCarousel'))+'">'+
   '<div class="kc-page" aria-live="'+(tab==='live'?'polite':'off')+'">'+items.map(item=>layout==='large'?leagueLarge(tab,item):leagueRow(tab,item)).join('')+'</div></div>';
  const first=items[0].event,hint=tab==='live'?items.map(i=>KL.liveHint(i.event,pref.league.hints)).filter(Boolean).pop():null;
  const caption=layout==='large'?leagueCompName(first.competition?.slug,first.competition?.name)+(hint?' · '+leagueHintText(hint):''):
   tab==='live'?(hint?leagueHintText(hint):t('kcLiveNow').replace('{n}',entries.live.length)):t('kcPageOf').replace('{p}',page+1).replace('{n}',pages.length)+' · '+t(tab==='upcoming'?'kcMatchesCount':'kcResultsCount').replace('{n}',entries[tab].length);
  const dots=pages.length>1?'<div class="kc-dots" role="group" aria-label="'+esc(t('kcPages'))+'">'+pages.map((_,i)=>'<button type="button" data-kc-page="'+i+'" aria-label="'+esc(t('kcPageOf').replace('{p}',i+1).replace('{n}',pages.length))+'"'+(i===page?' aria-current="true"':'')+'></button>').join('')+'</div>':'';
  const captionHtml=hint?(layout==='large'?esc(leagueCompName(first.competition?.slug,first.competition?.name))+' · ':'')+leagueHintHtml(hint):esc(caption);
  foot='<div class="kc-foot"><span class="kc-caption'+(hint?' kc-caption-hint':'')+'" title="'+esc(caption)+'">'+(hint?leagueHintIcon(hint):'')+'<span class="kc-caption-text">'+captionHtml+'</span></span>'+dots+'</div>';
 }
 const stale=leagueData?.stale&&leagueStatus==='ready'?'<span class="kc-stale" title="'+esc(t('leagueStale'))+'" aria-label="'+esc(t('leagueStale'))+'">'+KinanIcons.svg('alert')+'</span>':'';
 const markup=head.replace('</h2>','</h2>'+stale)+body+foot;
 if(node.dataset.leagueMarkup!==markup){const focus=document.activeElement&&node.contains(document.activeElement)?(document.activeElement.dataset.kcTab?'[data-kc-tab="'+document.activeElement.dataset.kcTab+'"]':document.activeElement.id==='kcPanel'?'#kcPanel':document.activeElement.dataset.kcPage?'[data-kc-page="'+leagueView.page+'"]':null):null;
  node.dataset.leagueMarkup=markup;node.innerHTML=markup;node.dataset.kcLayout=follows.length<=2?'large':'compact';if(focus)node.querySelector(focus)?.focus({preventScroll:true})}
 void hydrateLeagueCrests();
}
function leagueTurn(delta){
 const entries=leagueEntries(),count=KL.pages(entries[leagueView.tab]||[],leagueFollows().length,LEAGUE_ROWS).pages.length;if(count<2)return;
 leagueView.page=(leagueView.page+delta+count)%count;renderLeague();
}
async function loadLeague(force=false){
 if(leagueBusy){if(force)leagueReload=true;return}
 const interval=leagueStatus==='unavailable'?60000:(leagueData?.refreshAfterMs||300000);
 if(!force&&leagueStatus==='ready'&&Date.now()-lastLeagueAttempt<interval)return;
 lastLeagueAttempt=Date.now();leagueBusy=true;
 if(!leagueData?.ok){leagueStatus='loading';renderLeague()}
 try{
  const requested=JSON.stringify(leagueFollows()),result=await api.leagueData(JSON.parse(requested));
  if(requested!==JSON.stringify(leagueFollows())){leagueReload=true;return}
  leagueData=result;leagueStatus=result?.ok?'ready':'unavailable';
  if(activeModal==='league-drawer')leagueDrawerPaint();
 }
 catch{leagueStatus=leagueData?.ok?'ready':'unavailable'}
 finally{leagueBusy=false;renderLeague();if(leagueReload){leagueReload=false;void loadLeague(true)}}
}
let leagueDisplayDay=KL.riyadhDay(Date.now());
// Driven by the single one-second clock tick in app-toolbar.js, so Home runs one timer, not two.
window.KINAN_LEAGUE_DAY=()=>{const d=KL.riyadhDay(Date.now());if(d!==leagueDisplayDay){leagueDisplayDay=d;renderLeague()}};

// Card: tabs (arrow keys move between them), pages (dots, arrow keys on the panel, horizontal swipe or drag), open.
$('homeLeague').addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.kcTab){leagueView.manual=b.dataset.kcTab;leagueView.page=0;renderLeague();$('homeLeague').querySelector('[data-kc-tab="'+b.dataset.kcTab+'"]')?.focus();return}
 if(b.dataset.kcPage){leagueView.page=Number(b.dataset.kcPage);renderLeague();return}
 if(b.hasAttribute('data-kc-expand'))return leagueDrawerOpen('');
 if(b.hasAttribute('data-kc-customize'))return leagueCustomizeOpen();
 if(b.dataset.kcOpen){if(leagueSwiped){leagueSwiped=false;return}const ev=(leagueData?.events||[]).find(x=>x.id===b.dataset.kcOpen);return leagueDrawerOpen(ev?.competition?.slug||'',b)}
});
$('homeLeague').addEventListener('keydown',e=>{
 const forward=locale==='ar'?'ArrowLeft':'ArrowRight',back=locale==='ar'?'ArrowRight':'ArrowLeft';
 if(e.target.dataset?.kcTab&&[forward,back,'Home','End'].includes(e.key)){
  const tabs=[...$('homeLeague').querySelectorAll('[data-kc-tab]')],i=tabs.indexOf(e.target),next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key===forward?1:-1)+tabs.length)%tabs.length;
  e.preventDefault();tabs[next].click();return;
 }
 if((e.target.id==='kcPanel'||e.target.closest?.('#kcPanel'))&&(e.key===forward||e.key===back)){e.preventDefault();leagueTurn(e.key===forward?1:-1);$('kcPanel')?.focus({preventScroll:true})}
});
let leagueSwipe=null,leagueSwiped=false;
// A press outside the pages panel forgets an older one (a press there that lifted the card never reached this pointerup).
$('homeLeague').addEventListener('pointerdown',e=>{leagueSwipe=e.target.closest('#kcPanel')&&e.button===0?{x:e.clientX,y:e.clientY,id:e.pointerId}:null});
$('homeLeague').addEventListener('pointerup',e=>{
 if(!leagueSwipe||leagueSwipe.id!==e.pointerId)return;const dx=e.clientX-leagueSwipe.x,dy=e.clientY-leagueSwipe.y;leagueSwipe=null;
 if(Math.abs(dx)>36&&Math.abs(dx)>Math.abs(dy)*1.4){leagueSwiped=true;setTimeout(()=>{leagueSwiped=false},0); // only the click this same gesture ends with
  // Pages run in reading direction: in Arabic the next page comes in from the left, so a rightward swipe; mirrored in English.
  leagueTurn((dx>0)===(locale==='ar')?1:-1)}
});
$('homeLeague').addEventListener('pointercancel',()=>{leagueSwipe=null});
$('homeLeague').addEventListener('wheel',e=>{if(!e.target.closest('#kcPanel')||Math.abs(e.deltaX)<Math.abs(e.deltaY)||Math.abs(e.deltaX)<20)return;e.preventDefault();leagueTurn((e.deltaX>0)===(locale!=='ar')?1:-1)},{passive:false});

