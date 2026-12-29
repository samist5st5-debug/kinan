'use strict';
/* KINAN shell UI, part of app.js: the «My clubs» standings drawer, a side panel opened from the card.
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html. */
// Standings drawer: a side panel with the followed teams' competitions; tables load only when it opens.
function leagueDrawerSlugs(){return KL.drawerCompetitions(leagueFollows(),leagueData?.events||[],pref.league.drawerExtra)}
function leagueNoteLabel(text){const key=KL.noteKey(text);return key?t(key):text}
function leagueTable(entries,slug){
 const labels=['#',t('leagueTeam'),t('leaguePlayed'),t('leagueWins'),t('leagueDraws'),t('leagueLosses'),'+/-',t('leaguePoints')];
 return '<table class="kc-table"><thead><tr>'+labels.map((x,i)=>'<th scope="col"'+(i===1?' class="kc-team-col"':'')+'>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+entries.map(team=>
  '<tr'+(leagueFollowed(team.id)?' class="is-mine"':'')+'><td class="kc-rank"'+(team.note?' style="--kc-note:'+esc(team.note.color)+'" title="'+esc(leagueNoteLabel(team.note.description))+'"':'')+'>'+esc(String(team.rank||'—'))+'</td>'+
  '<th scope="row"><span class="kc-table-team">'+leagueCrest('t',team.id,'xs',team)+'<span>'+esc(leagueTeamName(team))+'</span></span></th>'+
  ['played','wins','draws','losses','difference','points'].map(k=>'<td><bdi dir="ltr">'+esc(k==='difference'&&team[k]>0?'+'+team[k]:String(team[k]??'—'))+'</bdi></td>').join('')+'</tr>').join('')+'</tbody></table>';
}
function leagueRound(data){
 const days=new Map();for(const e of data.events){const d=KL.riyadhDay(e.date);if(!days.has(d))days.set(d,[]);days.get(d).push(e)}
 return (data.stage?'<h3>'+esc(leagueStageName(data.stage))+'</h3>':'')+'<p class="kc-note">'+esc(t('leagueRoundKnownOnly'))+'</p>'+[...days].map(([,list])=>'<section class="kc-round-day"><h4>'+esc(leagueDay(list[0].date))+'</h4>'+list.map(e=>{
  const [h,a]=[e.teams.find(x=>x.home)||e.teams[0],e.teams.find(x=>!x.home)||e.teams[1]],mid=e.state==='pre'?'<bdi>'+esc(e.timeValid===false?t('leagueTimeTbc'):leagueTime(e.date))+'</bdi>':leagueScore(e);
  return '<div class="kc-round-match'+(e.teams.some(x=>leagueFollowed(x.id))?' is-mine':'')+'">'+leagueSide(h,'xs',true)+'<b class="kc-round-mid'+(e.state==='in'?' is-live':'')+'">'+mid+'</b>'+leagueSide(a,'xs',false)+'</div>'}).join('')+'</section>').join('');
}
function leagueStageName(value){
 const names={'League Stage':'leagueStageLeague','League Phase':'leagueStageLeague','Group Stage':'leagueStageGroups','Final':'leagueStageFinal','Semi-finals':'leagueStageSemi','Quarter-finals':'leagueStageQuarter','Round of 16':'leagueStage16','Round of 32':'leagueStage32','East Region':'leagueRegionEast','West Region':'leagueRegionWest'};
 return String(value||'').split(' · ').map(x=>names[x]?t(names[x]):x.replace(/^Group\s+([A-Z0-9]+)$/,(_,g)=>t('kcGroup').replace('{g}',g))).join(' · ');
}
function leagueDrawerBody(){
 const slug=leagueDrawer.slug,data=leagueDrawer.standings.get(slug);
 if(!slug)return '<p class="kc-note">'+esc(t('kcNoCompetitions'))+'</p>';
 if(!data)return '<p class="kc-note" role="status">'+esc(t('kcLoadingStandings'))+'</p>';
 if(!data.ok)return '<p class="kc-note">'+esc(t('leagueNoStandings'))+'</p>';
 const stale=data.stale?'<p class="kc-note kc-warn">'+esc(t('leagueStale'))+'</p>':'';
 if(data.kind==='round')return stale+leagueRound(data);
 const notes=[...new Map(data.groups.flatMap(g=>g.entries).filter(e=>e.note).map(e=>[e.note.color+'|'+e.note.description,e.note])).values()];
 const legend='<div class="kc-legend">'+notes.map(n=>'<span><i style="background:'+esc(n.color)+'"></i>'+esc(leagueNoteLabel(n.description))+'</span>').join('')+(leagueFollows().length?'<span><i class="kc-legend-mine"></i>'+esc(t('kcYourTeams'))+'</span>':'')+'</div>';
 // One table needs no heading (the chip names it); groups and regions are titled.
 return stale+data.groups.map(g=>'<section class="kc-group">'+(data.groups.length>1&&g.name?'<h3>'+esc(leagueStageName(g.name))+'</h3>':'')+leagueTable(g.entries,slug)+'</section>').join('')+legend;
}
function leagueDrawerMarkup(){
 const slugs=leagueDrawerSlugs();
 const chips='<div class="kc-chips" role="tablist" aria-label="'+esc(t('kcCompetitions'))+'">'+slugs.map(slug=>'<button type="button" role="tab" data-kc-comp="'+esc(slug)+'" aria-selected="'+(slug===leagueDrawer.slug)+'" tabindex="'+(slug===leagueDrawer.slug?0:-1)+'" aria-controls="kcDrawerBody">'+leagueCrest('c',slug,'sm')+'<span>'+esc(leagueCompName(slug,(leagueData?.events||[]).find(e=>e.competition?.slug===slug)?.competition?.name))+'</span></button>').join('')+'</div>';
 return '<div class="kc-drawer"><div class="kc-drawer-head"><h2>'+esc(t('kcStandings'))+'</h2><button type="button" class="kc-icon" data-kc-customize title="'+esc(t('kcCustomize'))+'" aria-label="'+esc(t('kcCustomize'))+'">'+KinanIcons.svg('settings')+'</button></div>'+chips+
  '<div class="kc-drawer-body" id="kcDrawerBody" role="tabpanel" tabindex="0" aria-label="'+esc(leagueCompName(leagueDrawer.slug))+'">'+leagueDrawerBody()+'</div></div>';
}
function leagueDrawerPaint(){
 const node=$('dialogRoot').querySelector('.kc-drawer');if(!node)return;
 const body=node.querySelector('.kc-drawer-body'),scroll=body?.scrollTop||0,focus=document.activeElement?.dataset?.kcComp;
 const markup=leagueDrawerMarkup();if(node.outerHTML===markup)return;node.outerHTML=markup;
 const fresh=$('dialogRoot').querySelector('.kc-drawer-body');if(fresh)fresh.scrollTop=scroll;if(focus)$('dialogRoot').querySelector('[data-kc-comp="'+focus+'"]')?.focus({preventScroll:true});
 void hydrateLeagueCrests();
}
async function leagueDrawerLoad(slug){
 if(!slug||leagueDrawer.pending.has(slug)||!api.leagueStandings)return;
 const old=leagueDrawer.standings.get(slug);if(old&&Date.now()-old.at<120000)return;
 leagueDrawer.pending.add(slug);
 try{const data=await api.leagueStandings(slug);leagueDrawer.standings.set(slug,{...(data||{ok:false}),at:Date.now()})}catch{if(!old)leagueDrawer.standings.set(slug,{ok:false,at:Date.now()})}
 finally{leagueDrawer.pending.delete(slug);if(activeModal==='league-drawer'&&leagueDrawer.slug===slug)leagueDrawerPaint()}
}
function leagueDrawerOpen(slug,from){
 const slugs=leagueDrawerSlugs();leagueDrawer.slug=slugs.includes(slug)?slug:slugs[0]||'';
 showDialog(leagueDrawerMarkup(),'league-drawer');returnFocusTo=from||$('homeLeague').querySelector('[data-kc-expand]');
 $('dialogRoot').querySelector('[data-kc-comp][aria-selected="true"]')?.focus();void hydrateLeagueCrests();void leagueDrawerLoad(leagueDrawer.slug);
}

$('dialogRoot').addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||activeModal!=='league-drawer')return;
 if(b.dataset.kcComp){leagueDrawer.slug=b.dataset.kcComp;leagueDrawerPaint();$('dialogRoot').querySelector('[data-kc-comp="'+b.dataset.kcComp+'"]')?.focus();void leagueDrawerLoad(b.dataset.kcComp);return}
 if(b.hasAttribute('data-kc-customize'))return leagueCustomizeOpen();
});
// The competition chips are a tab list: arrow keys (in reading direction), Home and End.
$('dialogRoot').addEventListener('keydown',e=>{
 if(activeModal!=='league-drawer'||!e.target.dataset?.kcComp||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
 const chips=[...$('dialogRoot').querySelectorAll('[data-kc-comp]')],i=chips.indexOf(e.target),fwd=locale==='ar'?'ArrowLeft':'ArrowRight';
 const next=e.key==='Home'?0:e.key==='End'?chips.length-1:(i+(e.key===fwd?1:-1)+chips.length)%chips.length;e.preventDefault();chips[next].click();
});
