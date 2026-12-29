'use strict';
// Real Electron check of the settings page: interface size zooms the whole shell without overflow, the side list
// fits the window (scrolling on its own when needed), the Search page holds the engine choice, and passwords import has no bookmark import beside it.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-settings-qa-'));
app.setPath('userData',profile);app.setPath('downloads',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-settings-dl-')));
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{try{
 await app.whenReady();let win;
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 const js=code=>win.webContents.executeJavaScript(code,true);
 const until=async(label,test,limit=200)=>{for(let i=0;i<limit;i++){if(await test())return;await wait(50)}throw Error('Timed out: '+label)};
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"&&typeof kex!=="undefined"'));i++)await wait(50);
 async function setFixtureBounds(width,height){
  // Windows ignores normal bounds while the startup window is maximized.
  if(win.isMaximized()){
   win.unmaximize();
   await until('restore from startup maximized bounds',()=>!win.isMaximized(),80);
  }
  win.setSize(width,height);
  let measured;try{await until('native and renderer fixture bounds '+width+'x'+height,async()=>{
   const actual=win.getBounds(),[cw,ch]=win.getContentSize();
   const viewport=await js('({width:innerWidth,height:innerHeight})');
   const factor=win.webContents.getZoomFactor();
   measured={actual,cw,ch,viewport,factor};
   return Math.abs(actual.width-width)<=3&&Math.abs(actual.height-height)<=3&&
    Math.abs(viewport.width*factor-cw)<=3&&Math.abs(viewport.height*factor-ch)<=3;
  },80)}catch(e){throw Error(e.message+' '+JSON.stringify(measured))}
 }
 await setFixtureBounds(1300,800);
 // The Search page offers the engines, and choosing one changes the engine.
 await js('kex.openSettings("search")');
 await until('engines in the Search page',()=>js('document.querySelectorAll("#settingsView [data-home-engine]").length>=6'));
 await js('document.querySelector("#settingsView [data-home-engine=\\"duckduckgo\\"]").click()');
 await until('engine chosen',()=>js('document.querySelector("#settingsView [data-home-engine=\\"duckduckgo\\"]")?.classList.contains("selected")'));
 assert.equal(await js('!!document.querySelector(".kx-customizer:not([hidden])")'),false,'The customizer did not open');
 // Passwords import only: no bookmark import beside it, and no word Chrome.
 await js('kex.openSettings("autofill")');
 await until('autofill page',()=>js('!!document.querySelector("[data-kx-action=\\"vault-import-passwords\\"]")'));
 assert.equal(await js('!!document.querySelector("[data-kx-action=\\"chrome-import-bookmarks\\"]")'),false);
 assert(!/chrome|\u0643\u0631\u0648\u0645/i.test(await js('document.getElementById("settingsView").innerText')),'No Chrome wording in the autofill page');
 // Legal pages carry the new sections.
 await js('kex.openSettings("legal")');
 await until('legal page',()=>js('!!document.querySelector(".legal-document")'));
 const legal=await js('document.querySelector(".legal-document").innerText');
assert(legal.includes('\u0627\u0644\u062d\u0633\u0627\u0628\u0627\u062a \u0627\u0644\u0645\u0646\u0641\u0635\u0644\u0629')&&legal.includes('\u0643\u0644\u0645\u0627\u062a \u0627\u0644\u0645\u0631\u0648\u0631 \u0648\u0627\u0644\u0645\u0644\u0621 \u0627\u0644\u062a\u0644\u0642\u0627\u0626\u064a'),'Privacy policy covers accounts and the vault');
 // Interface size zooms the whole shell; nothing overflows and the side list does not scroll.
 const factors={small:.9,normal:1,large:1.1,xl:1.2};
 for(const [scale,factor] of Object.entries(factors)){
  await js('kinan.uiPreferencesSet({dashboardLayout:{fontScale:'+JSON.stringify(scale)+'}})');
  await until('zoom '+scale,()=>Math.abs(win.webContents.getZoomFactor()-factor)<.001);
  await js('kex.openSettings("privacy")');await wait(400);
  // Nineteen sections in three groups no longer fit a 800px window at every interface size, so the side list may
  // scroll on its own (the page never does), and the open section is always shown in it.
  const m=await js('(()=>{const n=document.querySelector(".kx-settings-nav");const d=document.documentElement;const sel=n.querySelector("button.selected,[aria-selected=true]");const nb=n.getBoundingClientRect(),sb=sel?.getBoundingClientRect();return{navScroll:n.scrollHeight-n.clientHeight,overflowY:getComputedStyle(n).overflowY,selVisible:!!sb&&sb.top>=nb.top-1&&sb.bottom<=nb.bottom+1,navBottom:nb.bottom,navTop:nb.top,navH:n.clientHeight,items:n.children.length,h:innerHeight,x:d.scrollWidth-innerWidth}})()');
  assert(m.navScroll<=1||['auto','scroll'].includes(m.overflowY),'The side list scrolls on its own when it is taller than the window at '+scale+': '+JSON.stringify(m));
  assert(m.selVisible,'The open section is visible in the side list at '+scale+': '+JSON.stringify(m));
  assert(m.x<=1,'No sideways overflow at '+scale+': '+JSON.stringify(m));
  assert(m.navBottom<=m.h,'The side list fits the window at '+scale+': '+JSON.stringify(m));
 }
 await js('kinan.uiPreferencesSet({dashboardLayout:{fontScale:"normal"}})');
 await until('normal zoom',()=>Math.abs(win.webContents.getZoomFactor()-1)<.001);
 // Ctrl + wheel zooms Settings and Home (their content: the page level, never the interface, owner 2026-12-07), and
 // Ctrl + wheel the other way brings it back.
 const ZOOM=require('../electron/browser-zoom.js');
 const wheel=(deltaY)=>{win.webContents.focus();win.webContents.sendInputEvent({type:'mouseWheel',x:600,y:400,deltaX:0,deltaY,modifiers:['control'],canScroll:true})};
 for(const view of ['settings','home']){
  if(view==='settings')await js('kex.openSettings("privacy")');else await js('kinan.newTab("kinan://home")');
  await wait(500);
  wheel(120); // sendInputEvent's positive delta is a wheel turned away from the user, which the page sees as deltaY<0
  await until('wheel zoom in on '+view,()=>ZOOM.level()>1.05);
  assert(Math.abs(win.webContents.getZoomFactor()-1)<.001,'The interface keeps its size while '+view+' zooms');
  wheel(-120);wheel(-120);
  await until('wheel zoom out on '+view,()=>ZOOM.level()<1);
  win.webContents.setZoomFactor(1);await js('kinan.pageZoom(1)');
 }
 // The home clock shows hours and minutes large and the seconds smaller; the 12-hour default keeps its AM/PM marker in its own span, never inside the digits.
 await js('kex.openCustomize?.()');await js('document.dispatchEvent(new KeyboardEvent(\"keydown\",{key:\"Escape\",bubbles:true}))');
 await js('kinan.newTab(\"kinan://home\")');await until('clock drawn',()=>js('!!document.getElementById(\"digitalSeconds\")?.textContent'));
 const clock=await js('(()=>{const hm=document.getElementById(\"digitalHM\");const s=document.getElementById(\"digitalSeconds\");return{hm:hm.textContent,hmSize:parseFloat(getComputedStyle(hm).fontSize),sSize:parseFloat(getComputedStyle(s).fontSize),text:document.getElementById(\"digitalTime\").textContent,shown:s.getBoundingClientRect().width>0}})()');
 assert(/^\d\d:\d\d$/.test(clock.hm)&&clock.shown&&clock.sSize<clock.hmSize&&!/[APMapm\u0645\u0635]/.test(clock.hm),'Clock: big hours and minutes, smaller seconds, no period: '+JSON.stringify(clock));
 // Profile: no "local only" line and no shortcut to the appearance window (31ea4c5 moved that to Settings - Appearance),
 // and the cards sit centred under the search bar (equal gutters; the Zen cards are inset from it).
 await js('kex.openSettings("profile")');await wait(500);
 const profile=await js('(()=>{const s=document.querySelector(".kx-settings-search").getBoundingClientRect(),g=document.querySelector("#kxSettingsContent .kx-group").getBoundingClientRect();return{note:!!document.querySelector(".kx-profile-preview small"),shortcut:!!document.querySelector("#kxSettingsContent [data-kx-action=customize]"),dl:Math.abs(s.left-g.left),dr:Math.abs(s.right-g.right)}})()');
 assert(!profile.note&&!profile.shortcut&&Math.abs(profile.dl-profile.dr)<=1,'Profile page: '+JSON.stringify(profile));
 // Settings search finds Appearance by both words for a theme, by the surface tint, and by the new page names.
 for(const word of ['\u062b\u064a\u0645','\u0633\u0645\u0629','\u0635\u0628\u063a\u0629','theme']){
  await js('{const f=document.getElementById("kxSettingsFilter");f.value='+JSON.stringify(word)+';f.dispatchEvent(new Event("input",{bubbles:true}))}');await wait(150);
  assert(await js('!document.querySelector("#kxSettingsNav [data-kx-section=appearance]").hidden'),'Settings search finds Appearance by '+word);
 }
 await js('{const f=document.getElementById("kxSettingsFilter");f.value="";f.dispatchEvent(new Event("input",{bubbles:true}))}');
 // Opening «إعدادات متقدمة» in a 1280x720 window scrolls the side list (no bar) so System and About KINAN show at once,
 // even when the user had scrolled down to reach the heading (owner 2026-12-09).
 await setFixtureBounds(1280,720);
 await js('kex.openSettings("privacy")');await wait(500);
 if(await js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").getAttribute("aria-expanded")==="true"')){
  await js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").click()');
  await until('advanced group folded',()=>js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").getAttribute("aria-expanded")==="false"'));
 }
 await js('(()=>{const n=document.getElementById("kxSettingsNav");n.scrollTop=n.scrollHeight})()');await wait(300);
 await js('document.querySelector("#kxSettingsNav [data-kx-nav-toggle]").click()');
 const advancedShown='(()=>{const n=document.getElementById("kxSettingsNav"),nb=n.getBoundingClientRect();const vis=id=>{const e=document.getElementById("kx-tab-"+id);if(!e||e.hidden)return false;const b=e.getBoundingClientRect();return b.height>0&&b.top>=nb.top-1&&b.bottom<=nb.bottom+1};return{system:vis("system"),about:vis("about"),scrollTop:n.scrollTop,sh:n.scrollHeight,ch:n.clientHeight,navTop:nb.top,navBottom:nb.bottom,expanded:n.querySelector("[data-kx-nav-toggle]").getAttribute("aria-expanded")}})()';
 try{await until('advanced pages shown in the side list',async()=>{const v=await js(advancedShown);return v.system&&v.about},40)}
 catch{assert.fail('System and About KINAN are visible in the side list right after opening Advanced at 1280x720: '+JSON.stringify(await js(advancedShown)))}
 await setFixtureBounds(1300,800);
 // Settings - Appearance is the way into the appearance window.
 await js('kex.openSettings("appearance")');await wait(400);
 await js('document.querySelector("#kxSettingsContent [data-kx-action=customize]").click()');
 await until('appearance window opened from Settings - Appearance',()=>js('!!document.querySelector(".kx-customizer")'));
 // The window (feat/customize-studio) lists its sections in three titled groups, then My themes and Reset under Advanced.
 const navShape=await js('(()=>{const n=document.querySelector("#customizeModal .kx-studio-nav");return{groups:[...n.querySelectorAll(".kx-custom-group")].map(g=>[...g.querySelectorAll("[data-kx-custom]")].map(b=>b.dataset.kxCustom).join()),foot:[...n.querySelectorAll(".kx-custom-footer [data-kx-custom]")].map(b=>b.dataset.kxCustom).join(),headings:n.querySelectorAll(".kx-custom-heading").length,seps:n.querySelectorAll(".kx-custom-sep").length}})()');
 assert.deepEqual(navShape,{groups:['modes,colors,background,layout,corners,motion','tabs,sidebar,bookmarkbar,sidepanel','homesearch,home,cards'],foot:'studio',headings:3,seps:0},'Appearance window groups: '+JSON.stringify(navShape));
 // The look options are applied to the whole window and the preview follows them.
 const click=sel=>js('document.querySelector('+JSON.stringify(sel)+').click()');
 for(const [sel,attr,value] of [['[data-kx-look-accent="firstLight"]','lookAccent','firstLight'],['[data-kx-look-radius="round"]','lookRadius','round'],['[data-kx-look-density="compact"]','lookDensity','compact'],['[data-kx-look-font="system"]','lookFont','system']]){
  // Corners and density are set directly here and must reach the body the way a saved profile does.
  if(attr==='lookRadius'||attr==='lookDensity'){await js('pref.look.'+attr.slice(4).toLowerCase()+'='+JSON.stringify(value)+';save();applyTheme();kex.appearance()')}
  else{await js('kex.openCustomize('+JSON.stringify(attr==='lookAccent'?'colors':'layout')+')');await click(sel)}await until('look '+attr,()=>js('document.body.dataset.'+attr+'==='+JSON.stringify(value)));
 }
 await js('kex.openCustomize("modes")');
 assert(await js('!!document.querySelector("#customizeModal .kx-studio")&&!document.querySelector("#customizeModal .kx-studio-preview")'),'The window has no live preview');
 await js('kex.openCustomize("theme")');await click('[data-kx-theme="midnight"]');
 await until('dark mode tile',()=>js('document.body.classList.contains("dark")'));
 await js('kex.openCustomize("layout")');await click('[data-kx-look-font="plex"]');await js('pref.look.radius="soft";pref.look.density="normal";save();applyTheme();kex.appearance()');
 await js('kex.openCustomize("colors")');await click('[data-kx-look-accent="duskViolet"]');await js('kex.openCustomize("modes")');await click('[data-kx-theme="soft"]');
 await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
 // KINAN VPN is one add-on card, folded until opened, with its four ways as plain rows (no fold inside it).
 await js('kex.openSettings("vpn")');await wait(500);
 assert.equal(await js('document.querySelectorAll("#settingsView details.kx-fold").length'),0,'No folds inside the VPN card');
 assert.equal(await js('document.querySelectorAll("#settingsView [data-kx-addon=vpn] .kx-vpn-sub").length'),5,'four ways plus the split-tunnelling row (hark/vpn-split)');
 assert(await js('document.querySelector("#settingsView [data-kx-addon=vpn]").classList.contains("kx-folded")'),'The VPN card starts folded');
 assert(await js('[...document.querySelectorAll("#settingsView .kx-vpn-sub>.kx-sub")].every(h=>h.querySelectorAll(".k-hint").length===1)&&!document.querySelector("#settingsView [data-kx-addon=vpn]>h3 .k-hint")'),'One «?» per VPN row');
 // The customization window keeps its scroll position and focus when an option is chosen, and starts at the top on another page.
 await js('kex.openCustomize("background")');await wait(400);
 // Its «more» cards start folded; opened ones stay open when the section is drawn again.
 assert(await js('(()=>{const t=[...document.querySelectorAll("#customizeModal .kx-group-toggle")];return t.length>0&&t.every(b=>b.getAttribute("aria-expanded")==="false")})()'),'the «more» cards start folded');
 await js('document.querySelectorAll("#customizeModal .kx-group-toggle").forEach(b=>b.click())');
 await js('document.querySelector("#customizeModal .kx-studio-body").scrollTop=600');
 const scrollBefore=await js('document.querySelector("#customizeModal .kx-studio-body").scrollTop');
 assert(scrollBefore>60,'the background page is long enough to scroll: '+scrollBefore);
 // Content contrast (data-home-tone) moved to the Cards page in 0.9.61, so the background page is exercised with its own choices.
 await js('document.querySelector("[data-kx-wall-set=mute]").click()');await wait(300);
 for(const sel of ['[data-kx-wall-set="mute:#c6a7c7"]','[data-kx-wall-set="mute:#c7d3e7"]','[data-kx-wall-set="mute:#c7e0f7"]']){
  await js('{const b=document.querySelector('+JSON.stringify(sel)+');b.focus({preventScroll:true});b.click()}');await wait(300);
  const now=await js('document.querySelector("#customizeModal .kx-studio-body").scrollTop');
  assert(Math.abs(now-scrollBefore)<=2,'Scroll position kept after '+sel+': '+scrollBefore+' -> '+now);
 }
 assert(await js('document.activeElement?.hasAttribute("data-kx-wall-set")'),'Focus stays on the chosen option');
 await js('document.querySelector("[data-kx-custom=home]").click()');await wait(300);
 assert.equal(await js('document.querySelector("#customizeModal .kx-studio-body").scrollTop'),0,'Another page starts at its top');
 await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
 // My clubs card: about 120 px whatever the font (IBM Plex or the system font), never a scroll bar or a clipped row.
 const leagueHeights={};
 for(const font of ['system','plex']){
  await js('kex.openCustomize("layout")');await wait(300);
  await js('document.querySelector("[data-kx-look-font=\\"'+font+'\\"]").click()');await wait(300);
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  await js('kinan.newTab("kinan://home")');await wait(500);
  // Five followed teams with three live games (two pages of compact rows) and long names.
  await js(`(()=>{const now=Date.now(),team=(id,n)=>({id,name:n,home:id<'5'});pref.league.follows=['1','2','3','4','5'].map(id=>({id,league:'ksa.1'}));leagueStatus='ready';leagueData={ok:true,stale:false,refreshAfterMs:3600000,follows:pref.league.follows,teams:{},events:[1,2,3].map(i=>({id:'e'+i,date:new Date(now-3600000).toISOString(),state:'in',completed:false,exception:null,detail:"67'",competition:{slug:'ksa.1',name:'League'},teams:[{...team(String(i),'A long club name '+i),score:'2'},{...team('9'+i,'Another very long club name'),score:'1',home:false}],incidents:[{kind:'goal',player:'Aleksandar Mitrović',minute:"58'"}]}))};leagueBusy=true;renderLeague()})()`);
  leagueHeights[font]=await js('(()=>{const n=document.querySelector(".home-league"),c=n.getBoundingClientRect();return{overflow:n.scrollHeight-n.clientHeight,scrollable:[...n.querySelectorAll("*")].some(e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight),outside:[...n.querySelectorAll("*")].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.bottom>c.bottom+0.5||r.top<c.top-0.5)}).length,card:Math.round(c.height),rows:n.querySelectorAll(".kc-row").length}})()');
  await js('leagueBusy=false');
  assert(!leagueHeights[font].scrollable&&leagueHeights[font].overflow<=0&&!leagueHeights[font].outside,'No scroll bar or clipped row in the My clubs card with '+font+': '+JSON.stringify(leagueHeights[font]));
  // Home v3 gives a page three compact rows in a card about 220 px tall (the old 120 px card held two).
  assert(leagueHeights[font].card<=230&&leagueHeights[font].rows===3,'The card stays about 220 px with three compact rows: '+JSON.stringify(leagueHeights[font]));
 }
 assert(Math.abs(leagueHeights.plex.card-leagueHeights.system.card)<=12,'League card height is nearly the same in both fonts: '+JSON.stringify(leagueHeights));
 // High contrast: text reaches 7:1 against its real background in every theme and accent, and the option turns on from the page.
 const contrast=`(()=>{
  const lum=c=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
  const parse=s=>{let m=s.match(/rgba?\\(([^)]+)\\)/);if(m){const p=m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);return[p[0],p[1],p[2],p.length>3?p[3]:1]}
   m=s.match(/color\\(srgb ([^)]+)\\)/);if(m){const p=m[1].split(/[ \\/]+/).filter(Boolean).map(Number);return[p[0]*255,p[1]*255,p[2]*255,p.length>3?p[3]:1]}
   m=s.match(/oklch\\(([^)]+)\\)/);if(m){const p=m[1].split(/[ \\/]+/).filter(Boolean).map(Number),L=p[0],C=p[1],H=(p[2]||0)*Math.PI/180,a=C*Math.cos(H),b=C*Math.sin(H);
    const l=(L+.3963377774*a+.2158037573*b)**3,mm=(L-.1055613458*a-.0638541728*b)**3,ss=(L-.0894841775*a-1.291485548*b)**3;
    const g=v=>{v=Math.min(1,Math.max(0,v));return 255*(v<=.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055)};
    return[g(4.0767416621*l-3.3077115913*mm+.2309699292*ss),g(-1.2684380046*l+2.6097574011*mm-.3413193965*ss),g(-.0041960863*l-.7034186147*mm+1.707614701*ss),p.length>3?p[3]:1]}
   return[0,0,0,0]};
  const over=(top,under)=>[0,1,2].map(i=>top[i]*top[3]+under[i]*(1-top[3]));
  const bgOf=el=>{const layers=[];for(let e=el;e;e=e.parentElement){const c=parse(getComputedStyle(e).backgroundColor);if(c[3]>0)layers.push(c);if(c[3]>=1)break}let base=[255,255,255];for(const l of layers.reverse())base=over(l,base);return base};
  const ratio=(el)=>{const bg=bgOf(el);const fg=parse(getComputedStyle(el).color);const fc=over(fg,bg);const a=lum(fc),b=lum(bg);return(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
  const out={};for(const s of ['.kx-settings-nav button:not(.selected)','.kx-settings-nav button.selected','#kxSettingsContent .kx-group>h3','#kxSettingsContent .kx-note','#kxSettingsContent .kx-toggle span','.kx-settings-main>h2','.tabstrip .tab.current .tabname']){const e=document.querySelector(s);if(e)out[s]=Math.round(ratio(e)*10)/10}return JSON.stringify(out)})()`;
 // Check the three surface tints of the Colours page.
 for(const [theme,tint] of [['soft','none'],['midnight','soft'],['soft','medium']])for(const accent of ['duskViolet','goldenHour']){
  await js('kex.openCustomize("modes")');await wait(250);
  await js('document.querySelector("[data-kx-theme=\\"'+theme+'\\"]").click()');await wait(200);
  await js('kex.openCustomize("colors")');await wait(250);
  await js('document.querySelector("[data-kx-look-tint=\\"'+tint+'\\"]").click()');await wait(200);
  await js('document.querySelector("[data-kx-look-accent=\\"'+accent+'\\"]").click()');await wait(200);
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  await js('kex.openSettings("accessibility")');await wait(400);
  if(!(await js('document.body.classList.contains("kx-high-contrast")'))){await js('document.querySelector("[data-kx-pref=highContrast]").click()');await wait(300)}
  assert(await js('document.body.classList.contains("kx-high-contrast")'),'High contrast turns on from the accessibility page ('+theme+')');
  await js('kex.openSettings("privacy")');await wait(400);
  const ratios=JSON.parse(await js(contrast));
  for(const [selector,value] of Object.entries(ratios))assert(value>=7,'High contrast '+theme+'/'+tint+'/'+accent+': '+selector+' is only '+value+':1 ('+JSON.stringify(ratios)+')');
  await js('kex.openSettings("accessibility")');await wait(300);
  await js('document.querySelector("[data-kx-pref=highContrast]").click()');await wait(300);
  assert(!(await js('document.body.classList.contains("kx-high-contrast")')),'High contrast turns off again');
 }
 await js('kex.openCustomize("modes")');await wait(250);await js('document.querySelector("[data-kx-theme=\\"soft\\"]").click()');await js('kex.openCustomize("colors")');await wait(250);await js('document.querySelector("[data-kx-look-tint=\\"soft\\"]").click()');await wait(250);await js('document.querySelector("[data-kx-look-accent=\\"firstLight\\"]").click()');await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
 console.log('PASS settings runtime: engines in Search, passwords-only import, updated legal pages, interface size zooms the shell without overflow.');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}})();

