'use strict';
// «My clubs» card logic (ui/league-card.js), no DOM: saved-data migration, unlimited followed teams, one entry per team
// per tab with head-to-head deduplication, tab priority, paging, live hints, refresh rhythm and the drawer's competitions.
const assert=require('node:assert/strict');
const K=require('../ui/league-card.js');
const now=Date.parse('2026-11-12T15:00:00Z'),H=3600000,D=24*H;
const team=(id,extra={})=>({id,name:'Team '+id,...extra});
let n=1;
const ev=(a,b,offset,state,extra={})=>({id:String(n++),date:new Date(now+offset).toISOString(),state,completed:state==='post',exception:null,teams:[team(a,{home:true,score:state==='pre'?null:'1'}),team(b,{score:state==='pre'?null:'0'})],competition:{slug:extra.slug||'ksa.1',name:'League'},...extra});

// Migration: the old card kept up to three Roshn ids, older ones catalog keys or Arabic names; v2 keeps {id,league}.
assert.deepEqual(K.migratePrefs({clubs:['929','817','2276'],showMatches:true,showStandings:false}).follows,[{id:'929',league:'ksa.1'},{id:'817',league:'ksa.1'},{id:'2276',league:'ksa.1'}]);
assert.deepEqual(K.migratePrefs({clubs:['929'],legacyClubs:['clubNassr','clubHilal']}).follows.map(f=>f.id),['929','817'],'legacy keys map to Roshn ids, duplicates dropped');
assert.deepEqual(K.migratePrefs(undefined,['الهلال','الاتحاد']).follows.map(f=>f.id),['929','2276'],'pre-league Arabic names');
assert.deepEqual(K.migratePrefs(undefined).follows,[],'a new profile follows nobody');
const migrated=K.migratePrefs({clubs:['929']});
assert.deepEqual(Object.keys(migrated).sort(),['defaultTab','drawerExtra','follows','hideEmptyTabs','hints','resultDays'],'old showMatches/showStandings are gone');
assert.deepEqual(migrated.hints,{goals:true,penalties:true,red:true,yellow:false});assert.equal(migrated.resultDays,2);assert.equal(migrated.defaultTab,'auto');
const many=Array.from({length:40},(_,i)=>({id:String(1000+i),league:i%2?'eng.1':'fifa.worldq.afc'}));
const v2=K.migratePrefs({follows:[...many,{id:'bad'},{id:'1000',league:'x'},{id:'7',league:'../evil'}],defaultTab:'nope',resultDays:9,hideEmptyTabs:false,hints:{yellow:true,goals:'yes'},drawerExtra:['eng.1','eng.1','<x>']});
assert.equal(v2.follows.length,41,'no cap on followed teams (40 + one more valid id)');assert.deepEqual(v2.follows.at(-1),{id:'7',league:'ksa.1'},'an invalid league falls back to Roshn');
assert.equal(v2.defaultTab,'auto');assert.equal(v2.resultDays,2);assert.equal(v2.hideEmptyTabs,false);assert.deepEqual(v2.hints,{goals:true,penalties:true,red:true,yellow:true});assert.deepEqual(v2.drawerExtra,['eng.1']);
assert.deepEqual(K.migratePrefs(v2),v2,'migration is idempotent');

// Tabs: one entry per team; two followed teams meeting share one entry; upcoming soonest first; results newest first.
const follows=[{id:'1'},{id:'2'},{id:'3'},{id:'4'},{id:'5'}];
const derby=ev('1','2',2*D,'pre'),next3=ev('3','9',1*D,'pre'),later3=ev('3','8',5*D,'pre'),next4=ev('4','9',3*D,'pre'),canceled=ev('5','9',H,'pre',{exception:'canceled'});
const r1=ev('1','8',-20*H,'post'),r2=ev('2','8',-30*H,'post'),old=ev('3','8',-3*D,'post'),r4=ev('4','9',-2*H,'post',{finishedAt:new Date(now-H).toISOString()});
const live5=ev('5','6',-60*60000,'in');
let tabs=K.tabEntries(follows,[derby,next3,later3,next4,canceled,r1,r2,old,r4,live5],now,{resultDays:2});
assert.deepEqual(tabs.live.map(x=>x.event.id),[live5.id]);
assert.deepEqual(tabs.upcoming.map(x=>x.event.id),[next3.id,derby.id,next4.id],'soonest first; canceled hidden; derby once');
assert.deepEqual(tabs.upcoming.find(x=>x.event.id===derby.id).teams,['1','2'],'head-to-head names both followed teams');
assert.deepEqual(tabs.results.map(x=>x.event.id),[r4.id,r1.id,r2.id],'newest first, the 3-day-old result has expired');
assert.deepEqual(K.tabEntries(follows,[old],now,{resultDays:7}).results.map(x=>x.event.id),[old.id],'retention is configurable');
const h2hResult=ev('1','2',-H,'post');assert.equal(K.tabEntries(follows,[h2hResult],now).results.length,1,'a finished derby shows once');
assert.equal(K.tabEntries(follows,[ev('1','9',-2*H,'pre')],now).upcoming.length,1,'a kickoff not yet marked live stays upcoming for a while');
assert.equal(K.tabEntries(follows,[ev('1','9',-30*60000,'in',{exception:'suspended'})],now).live.length,0,'a suspended game is not live');

// Priority: live first; then the saved default; a user's pick holds; a game going live takes over.
assert.equal(K.autoTab(tabs),'live');
const quiet=K.tabEntries(follows,[next3,r1],now);
assert.equal(K.autoTab(quiet),'upcoming');assert.equal(K.autoTab(quiet,'results'),'results');assert.equal(K.autoTab(K.tabEntries(follows,[r1],now)),'results');
assert.equal(K.chooseTab({entries:quiet,manual:'results'}),'results','manual choice respected');
assert.equal(K.chooseTab({entries:tabs,manual:'results',previousLive:0}),'live','a game that starts jumps to live');
assert.equal(K.chooseTab({entries:tabs,manual:'results',previousLive:1}),'results','but the pick holds while the same game stays live');
assert.equal(K.chooseTab({entries:quiet,manual:'live'}),'upcoming','an empty live tab is never kept');
assert.deepEqual(K.visibleTabs(quiet,true),['upcoming','results']);assert.deepEqual(K.visibleTabs(K.tabEntries(follows,[next3],now),true),['upcoming'],'empty tabs hide');
assert.deepEqual(K.visibleTabs(K.tabEntries(follows,[next3],now),false),['upcoming','results'],'unless the user keeps them; live hides when empty');

// Paging: 1-2 teams one large tile per page; 3+ two compact rows per page, no page limit.
assert.deepEqual(K.pages([1,2],2),{layout:'large',pages:[[1],[2]]});
assert.deepEqual(K.pages([1,2,3,4,5],5),{layout:'compact',pages:[[1,2],[3,4],[5]]});
assert.equal(K.pages(Array.from({length:41},(_,i)=>i),41).pages.length,21,'unlimited pages');
assert.deepEqual(K.pages([1,2,3,4,5],5,4),{layout:'compact',pages:[[1,2,3,4],[5]]},'rows per page follow the card height');
assert.deepEqual(K.pages([1,2],2,4),{layout:'large',pages:[[1],[2]]},'one or two teams stay one large match per page');
assert.equal(K.clampPage(9,3),2);assert.equal(K.clampPage(-1,3),0);assert.equal(K.clampPage(4,0),0);

// Live hints: latest enabled event; yellow cards off by default.
const incidents=[{kind:'goal',player:'A',minute:"10'"},{kind:'red',player:'B',minute:"30'"},{kind:'yellow',player:'C',minute:"40'"}];
assert.equal(K.liveHint({incidents}).kind,'red');assert.equal(K.liveHint({incidents},{...K.DEFAULTS.hints,yellow:true}).kind,'yellow');
assert.equal(K.liveHint({incidents},{goals:true,penalties:true,red:false,yellow:false}).kind,'goal');assert.equal(K.liveHint({incidents:[]}),null);
assert.equal(K.liveHint({incidents:[{kind:'penalty',scored:false}]},{penalties:false,goals:true}),null,'penalties have their own switch');

// Refresh rhythm: 30 s live, 5 min within 48 h, otherwise hours.
assert.equal(K.refreshAfter([live5],['5'],now),30000);assert.equal(K.refreshAfter([next3],['3'],now),300000);assert.equal(K.refreshAfter([later3],['3'],now),3*H);
assert.equal(K.refreshAfter([ev('3','9',10*60000,'pre')],['3'],now),60000,'around kickoff: one minute');assert.equal(K.refreshAfter([ev('3','9',50*H,'pre')],['3'],now),2*H,'wakes when the game comes within 48 h');assert.equal(K.refreshAfter([live5],['1'],now),3*H,'only followed teams count');

// Drawer competitions: followed teams' home leagues, then every competition in their schedules, then the user's extras.
assert.deepEqual(K.drawerCompetitions([{id:'1',league:'ksa.1'},{id:'655',league:'fifa.worldq.afc'}],[ev('1','9',D,'pre',{competition:{slug:'afc.champions'}}),ev('655','9',D,'pre',{competition:{slug:'fifa.friendly'}}),ev('8','9',D,'pre',{competition:{slug:'eng.1'}})],['uefa.champions','ksa.1']),['ksa.1','afc.champions','fifa.friendly','uefa.champions']);

// Equal-distance competitions keep schedule order even if the clock advances during sorting.
const realClock=Date.now;let clockReads=0;
try{
 Date.now=()=>now+2*D+(clockReads++);
 const tied=[ev('1','9',D,'pre',{competition:{slug:'afc.champions'}}),ev('1','8',D,'pre',{competition:{slug:'fifa.friendly'}})];
 assert.deepEqual(K.drawerCompetitions([{id:'1',league:'ksa.1'}],tied),['ksa.1','afc.champions','fifa.friendly'],'equal kickoff competitions preserve schedule order');
 assert.equal(clockReads,1,'one time snapshot is used for every comparison');
}finally{Date.now=realClock}

// A jumping clock must not flip which match is nearest within the same sort.
let jumpReads=0;
try{
 Date.now=()=>jumpReads++%2?now+3*H:now;
 const nearPast=ev('1','9',-H,'pre',{competition:{slug:'afc.champions'}});
 const nearFuture=ev('655','9',2*H,'pre',{competition:{slug:'fifa.friendly'}});
 assert.deepEqual(K.drawerCompetitions([{id:'1',league:'ksa.1'},{id:'655',league:'fifa.worldq.afc'}],[nearFuture,nearPast]),['ksa.1','afc.champions','fifa.friendly'],'one snapshot decides which match is nearest despite a wall-clock jump');
 assert.equal(jumpReads,1);
}finally{Date.now=realClock}

// Order and selection.
const list=[{id:'1',league:'ksa.1'},{id:'2',league:'eng.1'},{id:'3',league:'esp.1'}];
assert.deepEqual(K.moveFollow(list,'3',-1).map(f=>f.id),['1','3','2']);assert.deepEqual(K.moveFollow(list,'1',-1).map(f=>f.id),['1','2','3']);
assert.deepEqual(K.toggleFollow(list,{id:'655',league:'fifa.worldq.afc'}).at(-1),{id:'655',league:'fifa.worldq.afc'});assert.deepEqual(K.toggleFollow(list,{id:'2'}).map(f=>f.id),['1','3']);
assert.equal(K.noteKey('Relegation'),'kcNoteRelegation');assert.equal(K.noteKey('Qualifies for round of 16'),'kcNoteRound16');assert.equal(K.noteKey('Something new'),'');
assert.equal(K.teamName('Al Hilal','ar'),'الهلال');assert.equal(K.teamName('Al Hilal','en'),'Al Hilal');assert.deepEqual(K.arabicMatches('برشلونة'),['Barcelona']);
assert(K.COMPETITIONS.every(c=>K.GROUPS.includes(c.group)),'every competition has a customize group');
console.log('PASS My clubs card logic: migration of 3-club and older saves, unlimited follows, one entry per team per tab with derby dedupe, retention, live-first priority with manual hold and live jump, hidden empty tabs, large/compact paging without a page cap, hint switches, refresh rhythm, drawer competitions, reorder and toggle.');
