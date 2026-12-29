'use strict';
/* KINAN shell UI, part of app.js: «My clubs» customize page: followed teams, search, competitions, card options.
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html. */
// Customize page: followed teams (drag or Alt+arrows to reorder), search, competitions and their teams, card options.
function leagueCustomizeMine(){
 const list=leagueFollows();
 return '<p class="kc-sec" id="kcMineLabel">'+esc(t('kcMine').replace('{n}',list.length))+(list.length>1?' · '+esc(t('kcDragHint')):'')+'</p>'+
  (list.length?'<ul class="kc-mine" aria-labelledby="kcMineLabel">'+list.map((f,i)=>{const team=leagueTeam(f.id);return '<li draggable="true" tabindex="0" data-kc-follow="'+esc(f.id)+'" aria-label="'+esc(leagueTeamName(team)+' · '+(i+1)+'/'+list.length+' · '+t('kcMoveHint'))+'">'+
   '<span class="kc-grip" aria-hidden="true"></span>'+leagueCrest('t',f.id,'sm',team)+'<span class="kc-mine-name">'+esc(leagueTeamName(team))+'</span><small>'+esc(leagueCompName(f.league))+'</small>'+
   '<button type="button" class="kc-remove" data-kc-unfollow="'+esc(f.id)+'" aria-label="'+esc(t('kcRemove').replace('{n}',leagueTeamName(team)))+'">'+KinanIcons.svg('close')+'</button></li>'}).join('')+'</ul>':'<p class="kc-note">'+esc(t('kcChooseTeams'))+'</p>');
}
function leagueCustomizeNav(){
 const counts=new Map();for(const f of leagueFollows())counts.set(f.league,(counts.get(f.league)||0)+1);
 return KL.GROUPS.map(g=>'<p class="kc-group-label">'+esc(t('kcGroup_'+g))+'</p>'+KL.COMPETITIONS.filter(c=>c.group===g&&c.teams).map(c=>'<button type="button" data-kc-browse="'+c.slug+'" aria-pressed="'+(c.slug===leagueCustomize.slug&&!leagueCustomize.query)+'">'+leagueCrest('c',c.slug,'sm')+'<span>'+esc(leagueCompName(c.slug))+'</span>'+(counts.get(c.slug)?'<b class="kc-count-badge">'+counts.get(c.slug)+'</b>':'')+'</button>').join('')).join('');
}
function leagueCustomizeGrid(){
 const searching=!!leagueCustomize.query,data=searching?leagueCustomize.results:leagueCustomize.teams.get(leagueCustomize.slug);
 const heading=searching?t('kcSearchResults'):leagueCompName(leagueCustomize.slug);
 let inner;
 if(!data)inner='<p class="kc-note" role="status">'+esc(t('kcLoadingTeams'))+'</p>';
 else if(!data.length)inner='<p class="kc-note">'+esc(t(searching?'kcNoResults':'kcNoTeams'))+'</p>';
 else inner=data.map(team=>{const on=leagueFollowed(team.id);return '<button type="button" role="checkbox" aria-checked="'+on+'" class="kc-pick'+(on?' is-on':'')+'" data-kc-team="'+esc(team.id)+'" data-kc-league="'+esc(team.league)+'">'+leagueCrest('t',team.id,'md',team)+'<span class="kc-pick-name">'+esc(leagueTeamName(team))+(searching&&team.league?'<small>'+esc(leagueCompName(team.league))+'</small>':'')+'</span><span class="kc-check" aria-hidden="true">'+(on?KinanIcons.svg('check-circle'):'')+'</span></button>'}).join('');
 return '<p class="kc-sec">'+esc(heading)+'</p><div class="kc-grid" role="group" aria-label="'+esc(heading)+'">'+inner+'</div>';
}
function leagueCustomizeOptions(){
 const p=pref.league,sw=(path,label,on)=>'<label class="kc-switch kx-toggle"><span>'+esc(t(label))+'</span><input type="checkbox" role="switch" data-kc-option="'+path+'"'+(on?' checked':'')+'></label>';
 const select=(path,label,values,current,name)=>'<label class="kc-select"><span>'+esc(t(label))+'</span><select data-kc-option="'+path+'">'+values.map(v=>'<option value="'+v+'"'+(String(v)===String(current)?' selected':'')+'>'+esc(name(v))+'</option>').join('')+'</select></label>';
 const auto=new Set(KL.drawerCompetitions(p.follows,leagueData?.events||[],[]));
 const extra=KL.COMPETITIONS.filter(c=>!auto.has(c.slug)).map(c=>'<label class="kc-check-row"><input type="checkbox" data-kc-extra="'+c.slug+'"'+(p.drawerExtra.includes(c.slug)?' checked':'')+'><span>'+esc(leagueCompName(c.slug))+'</span></label>').join('');
 return '<section class="kc-box"><h3>'+esc(t('kcCardDisplay'))+'</h3>'+
  select('defaultTab','kcDefaultTab',KL.DEFAULT_TABS,p.defaultTab,v=>t({auto:'kcTabAuto',live:'kcLive',upcoming:'kcUpcoming',results:'kcResults'}[v]))+
  select('resultDays','kcResultDays',KL.RESULT_DAYS,p.resultDays,v=>t(v===1?'kcOneDay':v===2?'kcTwoDays':'kcDays').replace('{n}',v))+
  sw('hideEmptyTabs','kcHideEmpty',p.hideEmptyTabs)+'</section>'+
  '<section class="kc-box"><h3>'+esc(t('kcLiveHints'))+'</h3>'+sw('hints.goals','kcHintGoals',p.hints.goals)+sw('hints.penalties','kcHintPenalties',p.hints.penalties)+sw('hints.red','kcHintReds',p.hints.red)+sw('hints.yellow','kcHintYellows',p.hints.yellow)+'<p class="kc-note">'+esc(t('kcLiveHintsNote'))+'</p></section>'+
  '<section class="kc-box"><h3>'+esc(t('kcDrawerComps'))+'</h3><p class="kc-note">'+esc(t('kcDrawerCompsNote').replace('{n}',auto.size))+'</p><details data-kc-extras'+(leagueCustomize.extrasOpen?' open':'')+'><summary>'+esc(t('kcDrawerAdd').replace('{n}',p.drawerExtra.length))+'</summary><div class="kc-extra">'+extra+'</div></details></section>';
}
function leagueCustomizeMarkup(){
 return '<div class="kc-settings"><div class="kc-settings-main"><h2>'+esc(t('kcCustomize'))+'</h2><div class="kc-mine-wrap">'+leagueCustomizeMine()+'</div>'+
  '<p class="kc-sec">'+esc(t('kcAddTeam'))+'</p><label class="kc-search">'+KinanIcons.svg('search')+'<input type="search" data-kc-search maxlength="40" autocomplete="off" spellcheck="false" placeholder="'+esc(t('kcSearchPlaceholder'))+'" aria-label="'+esc(t('kcSearchPlaceholder'))+'" value="'+esc(leagueCustomize.query)+'"></label>'+
  '<div class="kc-browse"><nav class="kc-leagues" aria-label="'+esc(t('kcCompetitions'))+'">'+leagueCustomizeNav()+'</nav><div class="kc-grid-wrap">'+leagueCustomizeGrid()+'</div></div></div>'+
  '<aside class="kc-settings-options">'+leagueCustomizeOptions()+'<div class="modalactions"><button type="button" data-close-dialog class="primary">'+esc(t('done'))+'</button></div></aside></div>';
}
// Repaints one part and keeps focus and scroll where they were.
function leagueCustomizePaint(parts=['mine','nav','grid','options']){
 const root=$('dialogRoot').querySelector('.kc-settings');if(!root||activeModal!=='league-settings')return;
 const active=document.activeElement,keyOf=n=>n?.dataset&&['kcFollow','kcUnfollow','kcBrowse','kcTeam','kcOption','kcExtra'].map(k=>n.dataset[k]?'[data-'+k.replace(/[A-Z]/g,m=>'-'+m.toLowerCase())+'="'+n.dataset[k]+'"]':'').find(Boolean);
 const focus=keyOf(active),map={mine:['.kc-mine-wrap',leagueCustomizeMine],nav:['.kc-leagues',leagueCustomizeNav],grid:['.kc-grid-wrap',leagueCustomizeGrid],options:['.kc-settings-options',()=>leagueCustomizeOptions()+'<div class="modalactions"><button type="button" data-close-dialog class="primary">'+esc(t('done'))+'</button></div>']};
 for(const part of parts){const [sel,fn]=map[part],node=root.querySelector(sel);if(!node)continue;const scroll=node.scrollTop,grid=node.querySelector('.kc-grid')?.scrollTop||0,extras=node.querySelector('.kc-extra')?.scrollTop||0;const html=fn();if(node.innerHTML!==html){node.innerHTML=html;node.scrollTop=scroll;const g=node.querySelector('.kc-grid');if(g)g.scrollTop=grid;const x=node.querySelector('.kc-extra');if(x)x.scrollTop=extras}}
 if(focus&&!root.contains(active))root.querySelector(focus)?.focus({preventScroll:true});
 void hydrateLeagueCrests();
}
async function leagueCustomizeBrowse(slug){
 leagueCustomize.slug=slug;leagueCustomize.query='';leagueCustomize.results=null;const input=$('dialogRoot').querySelector('[data-kc-search]');if(input)input.value='';
 leagueCustomizePaint(['nav','grid']);
 if(!leagueCustomize.teams.has(slug)&&api.leagueTeams){const data=await api.leagueTeams(slug).catch(()=>null);if(data?.teams)leagueCustomize.teams.set(slug,data.teams);else leagueCustomize.teams.set(slug,[]);if(leagueCustomize.slug===slug)leagueCustomizePaint(['grid'])}
}
function leagueCustomizeOpen(){
 leagueCustomize.extrasOpen=false;const first=leagueFollows()[0]?.league;if(KL.competition(first)?.teams)leagueCustomize.slug=first;
 showDialog(leagueCustomizeMarkup(),'league-settings');void leagueCustomizeBrowse(leagueCustomize.slug);void hydrateLeagueCrests();
}
function leagueSetFollows(list){pref.league.follows=KL.normalizeFollows(list);save();leagueReload=true;renderLeague();void loadLeague(true);leagueCustomizePaint()}
$('dialogRoot').addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||activeModal!=='league-settings')return;
 if(b.dataset.kcBrowse)return void leagueCustomizeBrowse(b.dataset.kcBrowse);
 if(b.dataset.kcTeam){const team=[...(leagueCustomize.results||[]),...(leagueCustomize.teams.get(leagueCustomize.slug)||[])].find(x=>x.id===b.dataset.kcTeam)||{id:b.dataset.kcTeam,league:b.dataset.kcLeague};
  if(!leagueData?.teams?.[team.id]&&team.name)leagueData={...(leagueData||{}),teams:{...(leagueData?.teams||{}),[team.id]:team}};
  return leagueSetFollows(KL.toggleFollow(leagueFollows(),{id:team.id,league:b.dataset.kcLeague||team.league}))}
 if(b.dataset.kcUnfollow){const li=b.closest('li'),next=li?.nextElementSibling||li?.previousElementSibling;leagueSetFollows(leagueFollows().filter(f=>f.id!==b.dataset.kcUnfollow));$('dialogRoot').querySelector(next?'[data-kc-follow="'+next.dataset.kcFollow+'"]':'[data-kc-search]')?.focus();return}
});
$('dialogRoot').addEventListener('keydown',e=>{
 const li=e.target.closest?.('[data-kc-follow]');
 if(activeModal==='league-settings'&&li&&e.target===li&&e.altKey&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
  e.preventDefault();const earlier=e.key==='ArrowUp'||(e.key==='ArrowRight')===(locale==='ar');
  leagueSetFollows(KL.moveFollow(leagueFollows(),li.dataset.kcFollow,earlier?-1:1));$('dialogRoot').querySelector('[data-kc-follow="'+li.dataset.kcFollow+'"]')?.focus();
 }
});
let leagueDragId='';
$('dialogRoot').addEventListener('dragstart',e=>{const li=e.target.closest?.('[data-kc-follow]');if(!li||activeModal!=='league-settings')return;leagueDragId=li.dataset.kcFollow;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',leagueDragId);li.classList.add('is-dragging')});
$('dialogRoot').addEventListener('dragover',e=>{const li=e.target.closest?.('[data-kc-follow]');if(!li||!leagueDragId)return;e.preventDefault();e.dataTransfer.dropEffect='move'});
$('dialogRoot').addEventListener('drop',e=>{
 const li=e.target.closest?.('[data-kc-follow]');if(!li||!leagueDragId)return;e.preventDefault();
 const list=leagueFollows().filter(f=>f.id!==leagueDragId),moving=leagueFollows().find(f=>f.id===leagueDragId),rect=li.getBoundingClientRect();
 let at=list.findIndex(f=>f.id===li.dataset.kcFollow);if(at<0||!moving)return;
 const after=(e.clientX<rect.left+rect.width/2)===(locale==='ar');if(after)at++;list.splice(at,0,moving);leagueDragId='';leagueSetFollows(list);
});
// The «add competitions» fold remembers being open, so a repaint after each pick (or after a follow change) keeps it open.
$('dialogRoot').addEventListener('toggle',e=>{if(activeModal==='league-settings'&&e.target.matches?.('[data-kc-extras]'))leagueCustomize.extrasOpen=e.target.open},true);
$('dialogRoot').addEventListener('dragend',()=>{leagueDragId='';$('dialogRoot').querySelectorAll('.is-dragging').forEach(n=>n.classList.remove('is-dragging'))});
$('dialogRoot').addEventListener('input',e=>{
 if(activeModal!=='league-settings'||!e.target.matches('[data-kc-search]'))return;
 const q=e.target.value.trim();leagueCustomize.query=q;clearTimeout(leagueCustomize.searchTimer);
 if(!q){leagueCustomize.results=null;return leagueCustomizePaint(['nav','grid'])}
 leagueCustomize.results=null;leagueCustomizePaint(['nav','grid']);const seq=++leagueCustomize.searchSeq;
 leagueCustomize.searchTimer=setTimeout(async()=>{const data=await api.leagueSearch?.(q).catch(()=>null);if(seq!==leagueCustomize.searchSeq)return;leagueCustomize.results=data?.teams||[];leagueCustomizePaint(['grid'])},300);
});
// One way to save a «My clubs» display option, used by this window and by Customize › Card settings (kinan-experience.js
// through window.KINAN_LEAGUE_OPTION), so both always save the same values the same way. Returns whether it saved.
function leagueSetOption(option,value){
 const p=pref.league;
 if(option==='defaultTab')p.defaultTab=KL.DEFAULT_TABS.includes(value)?value:'auto';
 else if(option==='resultDays')p.resultDays=KL.RESULT_DAYS.includes(Number(value))?Number(value):2;
 else if(option==='hideEmptyTabs')p.hideEmptyTabs=value===true;
 else if(option?.startsWith('hints.')&&option.slice(6) in p.hints)p.hints[option.slice(6)]=value===true;
 else return false;
 if(option==='defaultTab')leagueView.manual=null;
 save();renderLeague();return true;
}
window.KINAN_LEAGUE_OPTION=leagueSetOption;
$('dialogRoot').addEventListener('change',e=>{
 if(activeModal!=='league-settings')return;
 const option=e.target.dataset.kcOption,extra=e.target.dataset.kcExtra,p=pref.league;
 if(option){leagueSetOption(option,e.target.type==='checkbox'?e.target.checked:e.target.value);return}
 if(!extra)return;
 p.drawerExtra=e.target.checked?[...new Set([...p.drawerExtra,extra])]:p.drawerExtra.filter(x=>x!==extra);
 save();renderLeague();leagueCustomizePaint(['options']);
});
