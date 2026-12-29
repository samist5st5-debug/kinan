'use strict';
// Live check of the held gap after a site tab folds (ui/app-account-tabs.js acctHold + acctSettle*), as 0.9.167 ships it
// (owner 2026-12-06: the test follows ACCT_SETTLE as it is; the timings are read from the source, not changed). A fold
// anchors only the tile left under the pointer: it keeps its edge for ACCT_SETTLE_MS, then its margin eases to 0 in
// ACCT_SETTLE_DUR (no jump, never back up). A fold with the pointer off the strip holds nothing; a tab that opened under
// the pointer (a switch between two site tabs) holds its edge while open and drops the hold when it folds. Horizontal
// strip, vertical list and icon rail, Arabic and English; reduced motion clears at once. Hover-expand itself is
// unchanged: the same 220 / 420 / 320 ms triggers and the open sizes are checked by check:tab-anatomy.
// Run: npm run check:acct-gap
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-acct-gap-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(`<!doctype html><title>Page ${req.url.slice(1)}</title><body style="background:#fff">${req.url}</body>`)}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(40)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const at=p=>({x:Math.round(p.x),y:Math.round(p.y)});
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',...at(p)});
const rest=()=>({x:600,y:520});
// The watched tile: a site tile by data-site, a plain tab by its id. edge = its leading edge (top in a list, reading
// start in the strip), hold = the margin the held gap puts before it.
const pick=w=>w.site?`#tabs .tab[data-site="${w.site}"]`:`#tabs .tab[data-activate="${w.id}"]:not([data-site])`;
const probe=w=>`(()=>{const e=document.querySelector(${JSON.stringify(pick(w))});if(!e)return null;const r=e.getBoundingClientRect(),cs=getComputedStyle(e);
 const rtl=document.documentElement.dir==='rtl',vertical=document.body.classList.contains('kx-vertical-tabs');
 return{edge:Math.round((vertical?r.top:rtl?r.right:r.left)*10)/10,hold:Math.round((vertical?parseFloat(cs.marginBlockStart)||0:parseFloat(cs.marginInlineStart)||0)*10)/10,x:r.left+r.width/2,y:r.top+r.height/2}})()`;
const watch=async w=>js(probe(w));
async function hover(site,label){
 const p=await js(`(()=>{const e=document.querySelector('#tabs .tab[data-site="${site}"] .site-symbol,#tabs .tab[data-site="${site}"]');if(!e)return null;const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`);
 assert(p,'site tile is on screen');
 move({x:p.x+1,y:p.y});await pause(40);move(p);
 await until(label+': opens',async()=>!!(await js(`!!document.querySelector('#tabs .tab[data-site="${site}"].accounts-open')`)),2500);await pause(350);
}
const deadline=setTimeout(()=>{console.error('FAIL acct gap settle deadline');app.exit(1)},420000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kinan.accountMenu==="function"')},30000);
 win.unmaximize();win.setBounds({x:process.platform==='linux'?0:-4000,y:40,width:1280,height:820});await pause(600);
 const port=server.address().port,url=n=>`http://127.0.0.1:${port}/${n}`;
 const menus=require('./account-menu-driver.js')(require('electron').Menu,js,pause);
 for(const name of ['Work','Home'])assert((await js('kinan.accountCreate('+JSON.stringify(name)+')')).ok);
 let failures=0;const check=(ok,msg)=>{console.log((ok?'ok   ':'FAIL ')+msg);if(!ok)failures++};
 async function build(){
  const old=(await js('({t:browser.tabs.map(t=>t.id)})')).t;
  // Two site tabs (a: three accounts, b: two), so the switch case has a second site tile to move to.
  for(const n of ['t1','a','b','t4','t5'])await js(`kinan.newTab(${JSON.stringify(url(n))})`);
  for(const id of old)await js(`kinan.closeTab(${id})`);
  await until('tabs built',async()=>(await js('browser.tabs.length'))===5);await pause(400);
  const tabsNow=await js('browser.tabs.map(t=>({id:t.id,u:t.url}))'),a=tabsNow.find(t=>t.u.endsWith('/a')).id,b=tabsNow.find(t=>t.u.endsWith('/b')).id;
  assert(await menus.add(a,'Work'));await pause(400);assert(await menus.add(a,'Home'));await pause(500);
  assert(await menus.add(b,'Work'));await pause(500);
  await js(`kinan.activate(${(await js('browser.tabs.map(t=>({id:t.id,u:t.url}))')).find(t=>t.u.endsWith('/t5')).id})`);await pause(500);
  move(rest());await pause(400);
 }
 // The held gap follows ui/app-account-tabs.js as 0.9.167 ships it (owner 2026-12-06: ACCT_SETTLE_MS, ACCT_SETTLE_DUR and
 // the fold timer are read from the source, not pinned here). A fold anchors only the tile left under the pointer: that
 // tile keeps its edge for ACCT_SETTLE_MS, then its margin eases to 0 in ACCT_SETTLE_DUR. A fold with the pointer off
 // the strip holds nothing, and the open tab's own hold (a switch) is dropped when it folds.
 const acctSrc=fs.readFileSync(path.join(__dirname,'..','ui','app-account-tabs.js'),'utf8');
 const num=n=>{const m=new RegExp('\\b'+n+'=(\\d+)').exec(acctSrc);assert(m,n+' in app-account-tabs.js');return +m[1]};
 const SETTLE_MS=num('ACCT_SETTLE_MS'),SETTLE_DUR=num('ACCT_SETTLE_DUR'),SETTLE_BY=SETTLE_MS+SETTLE_DUR+300;
 // The sampler: every 16ms, for 3s, the watched tile's edge and hold, and whether a tab is open.
 async function sample(w){
  await js(`window.__gapLog=[];window.__gapT0=performance.now();
   (function tick(){const p=${probe(w)};
    window.__gapLog.push({t:Math.round(performance.now()-window.__gapT0),open:!!document.querySelector('#tabs .accounts-open'),edge:p?p.edge:null,hold:p?p.hold:null});
    if(performance.now()-window.__gapT0<3000)setTimeout(tick,16)})();0`);
 }
 const readLog=async()=>(await js('window.__gapLog')).filter(s=>typeof s==='object');
 const overlapsNow=()=>js(`(()=>{const t=[...document.querySelectorAll('#tabs .tab')].map(e=>e.getBoundingClientRect()).filter(r=>r.width>0);
   let bad=0;for(let i=0;i<t.length;i++)for(let j=i+1;j<t.length;j++){const o=Math.max(0,Math.min(t[i].right,t[j].right)-Math.max(t[i].left,t[j].left))*Math.max(0,Math.min(t[i].bottom,t[j].bottom)-Math.max(t[i].top,t[j].top));if(o>4)bad++}return bad})()`);
 async function scenario(lang,mode,kind){
  const vertical=mode!=='horizontal',icons=mode==='vicons';
  await js(`pref.verticalTabs=${vertical};pref.verticalTabsIcons=${icons};pref.verticalTabsHoverExpand=false;pref.look.density='normal';save();kex.appearance();refresh()`);
  await until('mode',()=>js(`document.body.classList.contains('kx-vertical-tabs')===${vertical}&&document.body.classList.contains('kx-vertical-icons')===${icons}`));await pause(500);
  await build();
  const tag=`[${lang} ${mode} ${kind}]`;
  const sites=await js('[...document.querySelectorAll("#tabs .tab[data-site]")].map(e=>e.dataset.site)');
  const A=sites[0],B=sites[1];
  assert(A&&B&&A!==B,tag+': two site tabs');
  const plain=(await js('browser.tabs.map(t=>({id:t.id,u:t.url}))')).find(t=>t.u.endsWith('/t4')).id;
  const w=kind==='switch'?{site:B}:kind==='onto'?{id:plain}:{site:A};
  const rest0=await watch(w);assert(rest0,tag+': watched tile on screen');
  if(kind==='switch'){await hover(A,tag);move(rest());await pause(60)}
  await hover(kind==='switch'?B:A,tag);
  const open0=await watch(w);
  await sample(w);
  // Fold: off the strip (fold, switch), or onto the plain tab t4 after the site tabs (onto: it stays under the pointer).
  if(kind==='onto'){const q=await watch(w);move({x:q.x+1,y:q.y});await pause(30);move({x:q.x,y:q.y})}else move(rest());
  await until(tag+' folds',async()=>!(await js(`!!document.querySelector('#tabs .accounts-open')`)),2500);
  const foldT=Date.now();
  await until(tag+' hold closed',async()=>{const g=await watch(w);return g&&g.hold<=.5},SETTLE_BY+500).catch(()=>{});
  const closed=Date.now()-foldT;
  await pause(Math.max(0,SETTLE_BY-closed)+100);
  const log=await readLog(),foldAt=log.findIndex(s=>!s.open);
  if(foldAt<0){check(false,tag+': the log saw the fold');return}
  const atFold=log[foldAt],after=log.slice(foldAt),done=after.find(s=>s.hold!==null&&s.hold<=.5);
  if(kind==='switch')check(open0.hold>20,tag+': the tab that opened under the pointer holds its edge while open (hold '+open0.hold+'px)');
  if(kind==='onto'){
   check(atFold.hold>20,tag+': the fold holds the tile under the pointer (hold '+atFold.hold+'px)');
   const still=after.filter(s=>s.t<=atFold.t+SETTLE_MS-24);
   check(still.every(s=>Math.abs(s.edge-atFold.edge)<=2),tag+': the tile under the pointer keeps its edge for ACCT_SETTLE_MS '+SETTLE_MS+'ms ('+still.map(s=>s.edge).join(',')+')');
   const ease=after.filter(s=>s.hold!==null);let mono=true;for(let i=1;i<ease.length;i++)if(ease[i].hold>ease[i-1].hold+.5)mono=false;
   check(mono,tag+': the margin only eases down');
  }
  if(kind==='fold')check(after.every(s=>s.hold===null||s.hold<=.5),tag+': a fold with the pointer off the strip holds nothing');
  check(closed<SETTLE_BY,tag+': the hold is 0px within ACCT_SETTLE_MS+ACCT_SETTLE_DUR ('+SETTLE_MS+'+'+SETTLE_DUR+'ms) of the fold (took '+closed+'ms)');
  check(!!done&&done.t-atFold.t<SETTLE_BY,tag+': the log closes it '+(done?done.t-atFold.t:'never')+'ms after the fold');
  const g=await watch(w);
  check(g&&g.hold<=.5&&Math.abs(g.edge-rest0.edge)<=1.5,tag+': settled with no hold, back at its resting edge ('+(g&&g.edge)+' vs '+rest0.edge+', hold '+(g&&g.hold)+'px)');
  check((await overlapsNow())===0,tag+': no overlapping tiles after the settle');
  if(kind==='switch')check(!(await js(`!!document.querySelector('#tabs .tab[data-site="${A}"].accounts-open')`)),tag+': only one tab was open');
  move(rest());await js('document.activeElement?.blur()');await pause(250);
 }
 for(const lang of ['ar','en']){
  await js(`kinan.setLanguage(${JSON.stringify(lang)})`);await until('language',()=>js(`document.documentElement.lang===${JSON.stringify(lang)}`));await pause(400);
  for(const mode of ['horizontal','vexpanded','vicons'])for(const kind of ['fold','switch','onto'])await scenario(lang,mode,kind);
  // Reduced motion: the hold closes at once, with no animation and no jump.
  await js(`pref.verticalTabs=false;pref.verticalTabsIcons=false;save();kex.appearance();refresh()`);await pause(400);await build();
  await js(`document.body.classList.add('kx-reduced-motion')`);
  const A=(await js('[...document.querySelectorAll("#tabs .tab[data-site]")].map(e=>e.dataset.site)'))[0];
  await hover(A,'[reduced motion]');await sample(A);move(rest());
  await until('[reduced motion] folds',async()=>!(await js(`!!document.querySelector('#tabs .accounts-open')`)),2500);
  const t0=Date.now();
  await until('[reduced motion] hold cleared at once',async()=>{const g=await watch({site:A});return g&&g.hold<=.5},600);
  check(Date.now()-t0<450,'[reduced motion '+lang+']: the hold clears without the animation (cleared in '+(Date.now()-t0)+'ms)');
  await js(`document.body.classList.remove('kx-reduced-motion')`);await pause(300);
 }
 console.log(failures?`FAIL acct gap settle: ${failures} failed`:'PASS acct gap settle: the held gap follows ACCT_SETTLE (the tile under the pointer keeps its edge, then eases to 0px) after every fold and switch, in all modes and languages');
 clearTimeout(deadline);server.close();app.exit(failures?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);clearTimeout(deadline);server.close();app.exit(1)}})();
