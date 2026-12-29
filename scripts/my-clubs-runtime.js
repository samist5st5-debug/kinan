'use strict';
// «My clubs» in the real KINAN window and IPC with a deterministic fixture provider (no public requests): migration of a
// three-club save, live-first tabs with manual hold, paging by dots/keys/swipe, the standings drawer loading lazily,
// the customize page (search, select, Alt+arrow reorder, remove, options), crest fallback, Arabic/English, light/dark.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-my-clubs-runtime-'));
app.setPath('userData',temp);app.commandLine.appendSwitch('disable-gpu');
const H=3600000,D=24*H,now=Date.now();let phase='live';const requests=[],errors=[];
const team=(id,name,national=false)=>({id,displayName:name,abbreviation:name.slice(0,3).toUpperCase(),color:'1c31ce',isNational:national,logo:'https://a.espncdn.com/i/teamlogos/'+(national?'countries':'soccer')+'/500/'+id+'.png'});
const T={hilal:team('929','Al Hilal'),nassr:team('817','Al Nassr'),ittihad:team('2276','Al Ittihad'),ahli:team('8346','Al Ahli'),liverpool:team('364','Liverpool'),madrid:team('86','Real Madrid'),barca:team('83','Barcelona'),saudi:team('655','Saudi Arabia',true),japan:team('627','Japan',true)};
const L={'ksa.1':{slug:'ksa.1',name:'Saudi Pro League'},'esp.1':{slug:'esp.1',name:'LaLiga'},'eng.1':{slug:'eng.1',name:'Premier League'},'ksa.kings.cup':{slug:'ksa.kings.cup',name:"King's Cup",isTournament:true},'fifa.friendly':{slug:'fifa.friendly',name:'Friendly'}};
let n=7000;
const ev=(h,a,league,offset,state,details=[])=>({id:String(n++),date:new Date(now+offset).toISOString(),league:L[league],season:{year:2026},seasonType:{name:'Regular Season'},
 competitions:[{status:{displayClock:state==='in'?"67'":'',type:{state,completed:state==='post',shortDetail:state==='post'?'FT':''}},details,competitors:[{team:h,homeAway:'home',score:state==='pre'?null:'2'},{team:a,homeAway:'away',score:state==='pre'?null:'1'}]}]});
const goal={scoringPlay:true,clock:{displayValue:"58'"},athletesInvolved:[{displayName:'Aleksandar Mitrović'}],team:{id:'929'}};
const derbyLive=ev(T.hilal,T.ahli,'ksa.1',-67*60000,'in',[goal]),liveClasico=ev(T.madrid,T.barca,'esp.1',-12*60000,'in'),derbyNext=ev(T.hilal,T.nassr,'ksa.1',2*D,'pre');
const events=()=>[...(phase==='live'?[derbyLive,liveClasico]:[]),derbyNext,ev(T.ittihad,T.ahli,'ksa.1',D,'pre'),ev(T.liverpool,T.barca,'eng.1',3*D,'pre'),ev(T.saudi,T.japan,'fifa.friendly',4*D,'pre'),ev(T.madrid,T.liverpool,'esp.1',5*D,'pre'),
 ev(T.liverpool,T.ahli,'eng.1',-20*H,'post'),ev(T.nassr,T.ittihad,'ksa.1',-26*H,'post'),ev(T.hilal,T.ittihad,'ksa.kings.cup',-30*H,'post')];
const json=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
const fetcher=async url=>{
 const u=String(url);requests.push(u);
 const sched=/soccer\/all\/teams\/(\d+)\/schedule(\?fixture=true)?$/.exec(u);
 if(sched){const id=sched[1],fixture=!!sched[2];return json({team:Object.values(T).find(t=>t.id===id),events:events().filter(e=>e.competitions[0].competitors.some(c=>c.team.id===id)&&(fixture?e.competitions[0].status.type.state!=='post':e.competitions[0].status.type.state!=='pre'))})}
 if(/ksa\.1\/scoreboard$|esp\.1\/scoreboard$/.test(u))return json({leagues:[L[/(ksa\.1|esp\.1)/.exec(u)[1]]],events:events().filter(e=>e.competitions[0].status.type.state==='in'&&u.includes(e.league.slug))});
 if(/ksa\.1\/standings$/.test(u))return json({children:[{name:'Saudi Pro League',standings:{entries:[T.hilal,T.nassr,T.ittihad,T.ahli].map((t,i)=>({team:t,note:i===3?{color:'#e5484d',description:'Relegation'}:null,stats:[{name:'rank',value:i+1},{name:'points',value:30-i*3},{name:'gamesPlayed',value:11},{name:'pointDifferential',value:10-i*7}]}))}}]});
 if(/ksa\.kings\.cup\/standings$/.test(u))return json({});
 if(/ksa\.kings\.cup\/scoreboard$/.test(u))return json({leagues:[L['ksa.kings.cup']],events:[ev(T.hilal,T.ittihad,'ksa.kings.cup',2*D,'pre')]});
 if(/\/standings$|\/scoreboard$/.test(u))return json({events:[]});
 if(/ksa\.1\/teams$/.test(u))return json({sports:[{leagues:[{teams:[T.hilal,T.nassr,T.ittihad,T.ahli].map(team=>({team}))}]}]});
 if(/\/teams$/.test(u))return json({sports:[{leagues:[{teams:[]}]}]});
 if(u.startsWith('https://site.web.api.espn.com/apis/common/v3/search?'))return json({items:[{...T.madrid,type:'team',sport:'soccer',defaultLeagueSlug:'esp.1'},{...T.barca,type:'team',sport:'soccer',defaultLeagueSlug:'esp.1'}]});
 return new Response('',{status:404,headers:{'content-type':'text/html'}}); // crests: none, so initials show
};
require('../electron/service-fetch.js').createServiceFetch=()=>fetcher;
const fromPartition=session.fromPartition.bind(session);session.fromPartition=(...args)=>{const s=fromPartition(...args);s.webRequest.onBeforeRequest((d,cb)=>cb({cancel:/^https?:/i.test(d.url)}));return s};
app.on('web-contents-created',(_e,wc)=>wc.on('console-message',event=>{if(event.level==='error'&&!/Content Security Policy|Failed to load resource|ERR_|CSP/.test(event.message))errors.push(event.message)}));
require('../electron/main.js');
let win;const wait=ms=>new Promise(r=>setTimeout(r,ms)),js=src=>win.webContents.executeJavaScript(src,true);
async function until(src,label){for(let i=0;i<200;i++){try{if(await js(src))return}catch{}await wait(50)}throw Error('Timed out: '+label)}
const click=selector=>js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});e.click()})()`);
const key=(selector,k,extra={})=>js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)},bubbles:true,...${JSON.stringify(extra)}}))})()`);
const tab=()=>js('document.querySelector("#homeLeague [role=tab][aria-selected=true]")?.dataset.kcTab');
(async()=>{try{
 await app.whenReady();session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:/^https?:/i.test(d.url)}));
 for(let i=0;i<300;i++){win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));if(win)break;await wait(50)}assert(win);win.setBounds({x:0,y:0,width:1440,height:1000});
 await until('typeof renderLeague==="function"&&typeof pref!=="undefined"','shell ready');
 // A save from the three-club card becomes followed teams with their league, nothing else carried over.
 assert.deepEqual(await js('migrate({...pref,league:{clubs:["929","86","817"],showMatches:true,showStandings:false}}).league.follows'),[{id:'929',league:'ksa.1'},{id:'86',league:'ksa.1'},{id:'817',league:'ksa.1'}]);
 assert.equal(await js('"showStandings" in migrate({...pref,league:{clubs:["929"],showStandings:true}}).league'),false);
 // No teams: the card asks the user to choose and opens the customize page.
 await js('pref.league.follows=[];pref.home.sections.league=true;save();render()');await until('!!document.querySelector("#homeLeague [data-kc-customize]")','empty prompt');
 // Two teams, one live: the live tab opens with one large tile per page and the latest goal as hint.
 await js('pref.league.follows=[{id:"929",league:"ksa.1"},{id:"86",league:"esp.1"}];save();loadLeague(true)');await until('leagueStatus==="ready"&&!leagueBusy&&!!document.querySelector(".kc-large")','two teams');
 assert.equal(await tab(),'live');assert.equal(await js('document.querySelectorAll(".kc-large").length'),1);assert.equal(await js('document.querySelectorAll("[data-kc-page]").length'),2);
 assert.equal(await js('document.querySelector(".kc-count").textContent'),'2');assert(await js('document.querySelector(".kc-caption").textContent.includes("Mitrović")'),'goal hint with the scorer');
 assert(requests.some(u=>/ksa\.1\/scoreboard$/.test(u)),'live scoreboard read for incidents');assert(!requests.some(u=>/standings/.test(u)),'no standings before the drawer opens');
 assert.equal(await js('document.querySelector("#homeLeague [role=tablist]").getAttribute("aria-label")'),await js('t("kcTabsLabel")'));
 // Paging: the dots, the arrow keys on the panel (reading direction), and a horizontal drag.
 await click('[data-kc-page="1"]');assert.equal(await js('leagueView.page'),1);await key('#kcPanel','ArrowRight');assert.equal(await js('leagueView.page'),0,'in Arabic → goes back');
 await js(`(()=>{const p=document.getElementById('kcPanel'),r=p.getBoundingClientRect(),o={bubbles:true,pointerId:1,button:0,clientY:r.top+10};p.dispatchEvent(new PointerEvent('pointerdown',{...o,clientX:r.left+20}));p.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:r.left+120}))})()`);assert.equal(await js('leagueView.page'),1,'a rightward swipe brings the next page in Arabic');
 // Manual tab holds; the arrow keys move between tabs.
 await click('[data-kc-tab="upcoming"]');assert.equal(await tab(),'upcoming');await js('renderLeague()');assert.equal(await tab(),'upcoming','the choice holds across redraws');
 await key('[data-kc-tab="upcoming"]','ArrowLeft');assert.equal(await tab(),'results');
 // Five teams: compact rows, four per page inside the sports card; a derby between two followed teams appears once.
 await js('pref.league.follows=[{id:"929",league:"ksa.1"},{id:"817",league:"ksa.1"},{id:"2276",league:"ksa.1"},{id:"364",league:"eng.1"},{id:"655",league:"fifa.worldq.afc"}];save();loadLeague(true)');
 await until('!leagueBusy&&leagueData.follows.length===5&&!!document.querySelector(".kc-row")','five teams');
 await click('[data-kc-tab="upcoming"]');assert.equal(await js('document.querySelectorAll(".kc-row").length'),4);
 const upcomingIds=await js('KINAN_LEAGUE.tabEntries(pref.league.follows,leagueData.events,Date.now()).upcoming.map(x=>x.event.id)');assert.equal(new Set(upcomingIds).size,upcomingIds.length);assert(upcomingIds.includes(derbyNext.id));
 assert.equal(upcomingIds.length,4,'Hilal and Nassr share the derby: four entries for five teams');assert(await js('document.querySelectorAll("[data-kc-page]").length<=1'),'four entries fit one page');
 const fills='(()=>{const n=document.getElementById("homeLeague"),r=n.getBoundingClientRect(),s=document.getElementById("homeSports").getBoundingClientRect(),rows=[...n.querySelectorAll(".kc-row")].map(x=>x.getBoundingClientRect());return JSON.stringify({h:r.height,card:s.height,over:n.scrollHeight-n.clientHeight,rowsInside:rows.every(x=>x.top>=r.top&&x.bottom<=r.bottom),bg:getComputedStyle(n).backgroundColor})})()';
 const card=JSON.parse(await js(fills));assert(Math.abs(card.h-card.card)<=1&&card.card<=224&&card.over<=0&&card.rowsInside&&card.bg==='rgba(0, 0, 0, 0)','fills the sports card (about 220 px) with no box of its own, nothing clipped: '+JSON.stringify(card));
 // A game going live jumps to the live tab even after a manual pick.
 assert.equal(await tab(),'upcoming');await js('leagueView.previousLive=0;renderLeague()');assert.equal(await tab(),'live','a live game takes over from a manual pick');
 // Drawer: opens on the tapped row's competition, loads standings lazily, highlights followed teams, knockout shows fixtures.
 const before=requests.filter(u=>/standings/.test(u)).length;assert.equal(before,0);
 await click('#homeLeague .kc-match');await until('activeModal==="league-drawer"&&document.querySelectorAll(".kc-table tbody tr").length===4','drawer table');
 assert.equal(await js('document.querySelector("[data-kc-comp][aria-selected=true]").dataset.kcComp'),'ksa.1');assert.equal(await js('document.querySelectorAll(".kc-table tr.is-mine").length'),3);
 assert(await js('document.querySelector(".kc-legend").textContent.includes(t("kcNoteRelegation"))'),'zone legend');assert.equal(await js('document.querySelector("#dialogRoot .kc-chips").getAttribute("role")'),'tablist');
 assert(await js('[...document.querySelectorAll("[data-kc-comp]")].map(b=>b.dataset.kcComp).includes("ksa.kings.cup")'),'every competition a followed team plays in');
 await click('[data-kc-comp="ksa.kings.cup"]');await until('document.querySelectorAll(".kc-round-match").length===1','knockout round');
 const box=await js('(()=>{const m=document.querySelector("#dialogRoot .modal").getBoundingClientRect();return {left:m.left,right:m.right,w:innerWidth}})()');assert(box.left<40,'the drawer sits at the inline end (left in Arabic): '+JSON.stringify(box));
 await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');await until('!activeModal','drawer closes');
 // Customize: browse, select (no cap), search, Alt+arrow reorder, remove, options.
 await js('leagueCustomizeOpen()');await until('document.querySelectorAll("[data-kc-team]").length===4','ksa.1 teams');
 assert.equal(await js('document.querySelector("[data-kc-browse=\\"ksa.1\\"] .kc-count-badge").textContent'),'3');
 // The window is a narrow sheet: its parts stack inside that width, the sheet scrolls, and the search box has one border.
 {await wait(500);const f=await js(`(()=>{const q=s=>document.querySelector('#dialogRoot '+s),w=s=>q(s).getBoundingClientRect().width,side=s=>q(s).scrollWidth-q(s).clientWidth,i=getComputedStyle(q('.kc-search input'));
  return {modal:w('.modal'),main:w('.kc-settings-main'),options:w('.kc-settings-options'),pick:w('.kc-pick'),grid:w('.kc-grid'),over:['.kc-settings','.kc-mine','.kc-grid'].map(side),below:q('.kc-settings-options').getBoundingClientRect().top-q('.kc-settings-main').getBoundingClientRect().bottom,input:i.borderTopStyle==='none'?0:parseFloat(i.borderTopWidth),reach:(()=>{const s=q('.kc-settings'),over=getComputedStyle(s).overflowY,more=s.scrollHeight-s.clientHeight;s.scrollTop=more;const box=s.getBoundingClientRect(),last=q('.kc-settings-options .kc-box:last-of-type').getBoundingClientRect(),done=q('.kc-settings-options .modalactions').getBoundingClientRect();s.scrollTop=0;return over==='auto'&&more>0&&box.bottom<=q('.modal').getBoundingClientRect().bottom&&last.bottom<=done.top+1&&done.bottom<=box.bottom+1})()}})()`);
  assert(f.modal<=461&&f.main>=380&&f.options>=380&&f.grid>=200&&f.pick<=f.grid&&f.over.every(v=>v<=1)&&f.below>=0&&f.input===0&&f.reach,'customize sheet layout: '+JSON.stringify(f))}
 await click('[data-kc-team="8346"]');await until('pref.league.follows.length===6','sixth team');
 await js('(()=>{const i=document.querySelector("[data-kc-search]");i.value="real";i.dispatchEvent(new Event("input",{bubbles:true}))})()');await until('document.querySelectorAll("[data-kc-team=\\"86\\"]").length===1','search result');
 await click('[data-kc-team="86"]');await until('pref.league.follows.length===7','seventh team');assert.deepEqual(await js('pref.league.follows.at(-1)'),{id:'86',league:'esp.1'});
 await key('[data-kc-follow="86"]','ArrowRight',{altKey:true});assert.equal(await js('pref.league.follows.at(-2).id'),'86','Alt+→ moves earlier in Arabic');
 await click('[data-kc-unfollow="8346"]');assert(!(await js('pref.league.follows.some(f=>f.id==="8346")')));
 await js('(()=>{const s=document.querySelector("[data-kc-option=resultDays]");s.value="7";s.dispatchEvent(new Event("change",{bubbles:true}))})()');assert.equal(await js('pref.league.resultDays'),7);
 await click('[data-kc-option="hints.yellow"]');assert.equal(await js('pref.league.hints.yellow'),true);
 assert(await js('[...document.querySelectorAll("#dialogRoot .kc-crest")].every(c=>c.querySelector(".kc-mono").textContent.trim().length>0)'),'every crest without a source logo shows initials, never a broken image');
 assert.equal(await js('document.querySelectorAll("#dialogRoot img:not([src^=\\"data:image/png\\"])").length'),0);
 await click('[data-close-dialog]');
 // English and dark: mirrored, still filling the sports card.
 for(const [lang,theme] of [['en','midnight'],['ar','soft']]){await js(`setLanguage(${JSON.stringify(lang)});setTheme(${JSON.stringify(theme)});renderLeague()`);assert.equal(await js('document.documentElement.dir'),lang==='ar'?'rtl':'ltr');
  const c=JSON.parse(await js(fills));assert(Math.abs(c.h-c.card)<=1&&c.card<=224&&c.over<=0&&c.bg==='rgba(0, 0, 0, 0)',lang+': '+JSON.stringify(c))}
 const saved=JSON.parse(fs.readFileSync(path.join(temp,'kinan-league-cache.json'),'utf8'));assert(JSON.stringify(saved).includes('"events"'),'provider data persisted');assert(!JSON.stringify(saved).includes('"follows"'),'followed teams stay in Home preferences');
 assert.deepEqual(errors,[]);
 console.log('OK real Electron/KINAN My clubs: three-club save migrated, empty prompt, live-first tab with hint, dots/keys/swipe paging, manual tab hold and live jump, compact rows (four a page) with derby shown once, filling the sports card, lazy standings drawer at the inline end with zones and knockout round, customize (no cap, search, Alt+arrow reorder, remove, options), initials fallback, Arabic/English and light/dark.');app.exit(0);
}catch(e){console.error(e.stack);try{fs.writeFileSync('/tmp/my-clubs-failure.png',(await win.webContents.capturePage()).toPNG())}catch{}app.exit(1)}})();
