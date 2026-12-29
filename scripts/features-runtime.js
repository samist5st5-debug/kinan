'use strict';
/* Actual Electron render/IPC exercise in an isolated temporary profile.
   Provider fixtures are test-only; the production provider is checked separately. */
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-features-runtime-'));
app.setPath('userData',temp);app.commandLine.appendSwitch('disable-gpu');
const clubs=Array.from({length:18},(_,i)=>({id:String(i+1),displayName:['Al Hilal','Al Ittihad','Al Ahli'][i]||'Club '+(i+1),logos:[{href:'https://a.espncdn.com/i/teamlogos/soccer/500/'+(i+1)+'.png'}]}));
const d0=new Date(),today=d0.getFullYear()+'-'+String(d0.getMonth()+1).padStart(2,'0')+'-'+String(d0.getDate()).padStart(2,'0'),date=today+'T12:00:00Z';
const fixture=(id,a,b,state)=>({id:String(id),date,state,status:{type:{state,completed:state==='post',shortDetail:state==='in'?"67'":state}},competitions:[{competitors:[{team:clubs[a],score:'2',homeAway:'home'},{team:clubs[b],score:'1',homeAway:'away'}]}]});
const events=[fixture(101,0,3,'in'),fixture(102,1,4,'pre'),fixture(103,2,5,'post')];
global.fetch=async (url,opts)=>{
 if(String(url).includes('site.api.espn.com'))return {ok:true,json:async()=>/\/teams$/.test(String(url))?{sports:[{leagues:[{season:{year:2026},teams:clubs.map(team=>({team}))}]}]}:String(url).includes('/standings')?{children:[{standings:{entries:clubs.map((team,i)=>({team,stats:[{name:'rank',value:i+1},{name:'points',value:30-i},{name:'gamesPlayed',value:10},{name:'wins',value:7},{name:'ties',value:2},{name:'losses',value:1},{name:'pointDifferential',value:8}]}))}}]}:{events}};
 return new Response('{}',{status:503,headers:{'content-type':'application/json'}}); // No public weather/location requests in tests.
};
const logs=[];app.on('web-contents-created',(_e,contents)=>{contents.on('console-message',event=>{if(event.level==='error')logs.push(String(event.message));if(String(event.message).includes('[KinanIcons] unknown'))logs.push(String(event.message))});contents.on('render-process-gone',(_e,details)=>logs.push('RENDERER GONE '+details.reason))});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));let win;
// A failing script names itself and the renderer's last error, not only Electron's generic message.
const js=src=>win.webContents.executeJavaScript(src,true).catch(error=>{throw Error(error.message+' | script: '+String(src).slice(0,300)+' | renderer: '+(globalThis.__kinanLastRendererError||'none'))});
// A timeout names what the shell was showing, so a closed dialog reads differently from a click that never landed.
const stateOf=()=>js('JSON.stringify({activeModal,dialog:document.getElementById("dialogRoot")?.dataset.dialogKind||null,activeId:browser.activeId,url:current()?.url||null,lastActivePageKey})').catch(error=>'unreadable: '+error.message);
async function until(test,label){for(let i=0;i<200;i++){try{if(await js(test))return}catch{}await wait(50)}throw Error('Timed out: '+label+' | shell: '+await stateOf()+' | renderer: '+(globalThis.__kinanLastRendererError||'none'))}
const click=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)throw Error('Missing '+${JSON.stringify(sel)});e.click()})()`);
const shot=async name=>{await wait(180);const out=path.join(root,'docs','screenshots','fixtures');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,name+'.png'),(await win.webContents.capturePage(undefined,{stayAwake:true})).toPNG())};
(async()=>{
 try{
  await app.whenReady();for(let i=0;i<300;i++){win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));if(win)break;await wait(50)}assert(win,'Real browser window');win.webContents.on('console-message',(event,level,message)=>{const text=typeof event?.message==='string'?event.message:String(message||'');if((event?.level==='error'||level===3))globalThis.__kinanLastRendererError=text.slice(0,300)});win.setBounds({x:0,y:0,width:1440,height:1000});
  await until('typeof leagueCustomizeOpen==="function"&&!!document.getElementById("homeSports")&&typeof kinan.state==="function"','home and real IPC');
  // The first state reply can land after Home is drawn and a dialog is open (the slow Windows runner): it names
  // the first tab but is not a navigation, so the open dialog stays. Replayed here so the race is deterministic.
  const leagueDialog=()=>until('activeModal==="league-settings"&&!!document.querySelector("#dialogRoot [data-close-dialog]")','league settings open');
  await js('browser.activeId=null;renderBrowser();leagueCustomizeOpen()');await leagueDialog();await js('refresh()');await until('browser.activeId!=null','state reply');await leagueDialog();await click('[data-close-dialog]');
  // «مهامي» left Home and the Tasks feature is removed: no task card and no task channel.
  assert(await js('!document.getElementById("homeTasks")&&!document.querySelector("[data-task-add],.task-item")&&typeof kinan.tasksAction==="undefined"'),'no task card or task channel');
  await js('leagueCustomizeOpen()');await until('document.querySelectorAll("[data-kc-team]").length===18','18 clubs of the competition');for(const id of ['1','2','3','4'])await click('[data-kc-team="'+id+'"]');assert.equal(await js('document.querySelectorAll("[data-kc-team][aria-checked=true]").length'),4,'no three-club cap');assert.deepEqual(await js('pref.league.follows.map(f=>f.id)'),['1','2','3','4']);await shot('league-picker-ar-light');await click('[data-close-dialog]');
  await until('!leagueBusy&&document.querySelectorAll("#homeSports #homeLeague .kc-row").length>0','compact rows for four teams inside the sports card');assert.equal(await js('document.querySelector("#homeLeague [role=tab][aria-selected=true]").dataset.kcTab'),'live','a live game opens the live tab');
  await click('[data-kc-expand]');await until('document.querySelectorAll(".kc-table tbody tr").length===18','standings');await shot('league-standings-ar-light');await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');await until('!activeModal','Escape close');
  // The sports rail's football button opens the same club settings.
  await click('#homeSportsSettings');await leagueDialog();await click('[data-close-dialog]');
  await js('setTheme("soft");setLanguage("ar")');await shot('home-ar-light');await js('setTheme("midnight");setLanguage("en")');await shot('home-en-dark');
  await js('setTheme("midnight")');assert.equal(await js('document.querySelectorAll("[data-icon]").length'),0,'Static icon placeholders mounted');assert.equal(await js('!!document.querySelector("#back .ki-flip")'),true);
  // Sports off keeps the card as a narrow rail (notes, Hark, customize stay); only the matches go (hb-sports-off).
  await js('pref.home.sections.league=false;save();render()');assert.equal(await js('document.getElementById("homeSports").classList.contains("hb-sports-off")&&getComputedStyle(document.getElementById("homeLeague")).display'),'none');await js('pref.home.sections.league=true;save();render()');assert.equal(await js('document.getElementById("homeSports").classList.contains("hb-sports-off")'),false);
  assert.deepEqual(logs.filter(x=>!x.includes('Content Security Policy')&&!x.includes('Failed to load resource')),[],'No renderer JavaScript errors');
  console.log('OK actual Electron: no task card or task channel; sports card hide, unlimited clubs, live tab first inside the sports card, standings drawer, rail football button, Escape, Arabic/English, light/dark/surface, saved source-backed assets and screenshots.');
  fs.writeFileSync(path.join(root,'docs','runtime-results.json'),JSON.stringify({platform:process.platform,electron:process.versions.electron,provider:'deterministic test fixtures',passed:true,rendererErrors:logs,windowsStartupTested:false},null,2));
  app.exit(0);
 }catch(e){console.error(e.stack);if(win&&!win.isDestroyed())await shot('failure');app.exit(1)}
})();
