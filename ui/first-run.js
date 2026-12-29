/* KINAN first-run setup (Zen-style): ONE centred window in the shell (#kinanSetup, its own layer, not showDialog).
   Page 0 is the welcome («حيّاك في» over the full KINAN logo), then eight steps in this order: import, light/dark/device,
   colour + wallpaper (+ surface tint, corners, button and loading gradients), tab position, search engine, protection, Home cards, default browser + finish.
   Every choice writes the real preference at once through the shell's own functions and channels (pref/save/setTheme/
   kex.appearance, api.browserPreference, api.adblockSetEnabled, api.videoSkipSet, api.browserImportRun, ...).
   Attributes are private (data-ks-*): kex listens to data-kx-* and data-home-* on the whole document.
   When it shows is decided in the main process (electron/main.js SETUP_SHOWS, uiPreferences.setupSeenVersion, one claim
   per session, --kinan-setup); this file shows it when the ui-preferences answer says setup:true. Finish and Skip both
   save the version as seen. Motion follows Zen's welcome (springs, the step text slides toward the reading end, mirrored
   in English); reduced motion keeps opacity fades only. scripts/first-run-qa.js checks it. */
(function(root){
'use strict';
const STEPS=Object.freeze(['import','mode','look','tabs','search','protect','home','default']);
const ENGINES=Object.freeze([['google','Google'],['brave','Brave Search'],['duckduckgo','DuckDuckGo'],['bing','Bing'],['startpage','Startpage'],['qwant','Qwant']]);
const CARDS=Object.freeze([['prayer','setupCardPrayer',''],['weather','setupCardWeather',''],['league','setupCardClubs','setupCardClubsSub']]);
const DEFAULT_BAR_DISMISSED='kinan-default-bar-dismissed-v1';
// Zen's springs as CSS linear() curves (ZenWelcome: text bounce .4 / .3 s, title bounce .3 / .45 s, button stiffness 300).
// Motion tokens (ui/kinan-motion.css): the welcome's springs and every duration are read from the motion system, never written here.
const M=()=>root.KinanMotion;const T=(name,fb)=>M()?.hold?M().hold(name,fb):fb;const E=(name,fb)=>M()?.token?M().token(name,fb):fb;
const SPRING_TEXT='var(--ease-intro)';
const SPRING_WORD='var(--ease-intro-word)';
const SPRING_BUTTON='var(--ease-intro-pop)';
let el=null,idx=-1,token=0,returnFocus=null,version='',st={},sources=null,defaultState=null;
// busy: an import (or any Next) is running; lockUntil: a step just changed, so a second click of a double-click is ignored.
// imported: source id -> its result line, so Next moves on after an import instead of running it again.
let busy=false,lockUntil=0,imported={},impStatus=null;
let settle;const settled=new Promise(r=>{settle=r});
const {esc,msg}=root.KINAN_TEXT;
const t=(key,values)=>msg(key,values);
const P=()=>typeof pref!=='undefined'?pref:null;
const B=()=>typeof browser!=='undefined'?browser:{};
const A=()=>typeof api!=='undefined'?api:null;
const icon=(name,cls)=>root.KinanIcons?root.KinanIcons.svg(name,cls?{className:cls}:undefined):'';
const rtl=()=>document.documentElement.dir!=='ltr';
function reduced(){return !!P()?.reducedMotion||!!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches}
function remember(key){try{localStorage.setItem(key,'1')}catch{}}
function quiet(fn){try{const r=fn();if(r&&typeof r.catch==='function')r.catch(()=>{})}catch{}}
function animate(node,frames,options){
 if(!node?.animate)return Promise.resolve();
 if(reduced()){const opacity=frames.map(f=>({opacity:f.opacity??1}));return node.animate(opacity,{duration:Math.min(options.duration||200,200),fill:'both',delay:0}).finished.catch(()=>{})}
 const o={fill:'both',...options};if(typeof o.easing==='string'&&o.easing.startsWith('var('))o.easing=E(o.easing.slice(4,-1),'ease');
 return node.animate(frames,o).finished.catch(()=>{});
}

// ---------- gate ----------
function shouldOffer(result){
 const b=B();
 return result?.setup===true&&!b.private&&!b.safeMode;
}
function run(result){
 version=String(result?.version||'');
 try{if(shouldOffer(result)){open();return}}catch{}
 settle(); // nothing to wait for: the first-run bars may follow at once
}

// ---------- current values ----------
function readState(){
 const p=P()||{},b=B(),look=p.look||{},w=p.wallpaper||{};
 st={imp:st.imp||'none',mode:['soft','midnight','system'].includes(p.theme)?p.theme:'soft',accent:look.accent&&look.accent!=='custom'?look.accent:(root.KINAN_THEME?.LOOK?.accent?.[1]||'firstLight'),
  tint:['none','soft','medium','strong'].includes(look.tint)?look.tint:'none',
  // Corners and the two gradients: the same look keys as Customize (look.radius, look.accentGradient, look.loadingGradient).
  radius:['sharp','soft','round'].includes(look.radius)?look.radius:'soft',gradBtn:look.accentGradient!==false,gradBar:look.loadingGradient!==false,
  wall:w.mode==='color'?'color':'gradient',tabs:p.verticalTabs===true?'side':'top',
  engine:b.searchEngine||'google',ads:st.ads??true,skip:st.skip??true,https:b.httpsFirst!==false,clean:b.stripTracking!==false,
  def:st.def??true};
}
async function loadAsync(){
 const a=A();if(!a)return;
 const jobs=[];
 // Nothing is preselected: «لا، أبدأ من جديد» stays chosen until the user picks a browser, so Next never imports silently.
 if(sources===null)jobs.push(Promise.resolve(a.browserImportSources?.()).then(list=>{sources=Array.isArray(list)?list:[]}).catch(()=>{sources=[]}));
 jobs.push(Promise.resolve(a.adblockStatus?.()).then(s=>{if(s&&typeof s.enabled==='boolean')st.ads=s.enabled}).catch(()=>{}));
 jobs.push(Promise.resolve(a.videoSkipSettings?.()).then(s=>{if(s&&typeof s.enabled==='boolean')st.skip=s.enabled}).catch(()=>{}));
 jobs.push(Promise.resolve(a.defaultBrowserState?.()).then(s=>{defaultState=s||null}).catch(()=>{defaultState=null}));
 await Promise.all(jobs);
 if(el&&idx>=0)paintContent(); // the import list and the switches arrive after the first paint
}

// ---------- apply (the real preferences) ----------
function lookChanged(){quiet(()=>save());quiet(()=>kex.appearance())}
const APPLY={
 mode(v){if(typeof setTheme==='function')setTheme(v)},
 accent(v){const p=P();if(!p)return;p.look.accent=v;lookChanged();if(st.wall==='color')APPLY.wall('color')},
 tint(v){const p=P();if(!p)return;p.look.tint=v;lookChanged()},
 // Same writes as Customize → Corners / Colors → Gradients: the whole shell (and pages, through shell-look) changes at once.
 radius(v){const p=P();if(!p)return;p.look.radius=v;lookChanged()},
 gradBtn(v){const p=P();if(!p)return;p.look.accentGradient=!!v;lookChanged()},
 gradBar(v){const p=P();if(!p)return;p.look.loadingGradient=!!v;lookChanged()},
 wall(v){const p=P();if(!p)return;const w=p.wallpaper||(p.wallpaper={});
  // The theme gradient (the bars' own fabric) or the theme's calm colour, which follows the colour chosen above (colorSource mute).
  if(v==='color'){w.mode='color';w.colorSource='mute';w.color=root.KINAN_THEME.gradientOf(p.look).mute}else{w.mode='gradient';w.off=false}
  quiet(()=>root.KINAN_HOME_APPEARANCE.setFolderImage(''));lookChanged()},
 tabs(v){const p=P();if(!p)return;p.verticalTabs=v==='side';lookChanged();quiet(()=>kex.refresh());quiet(()=>refresh())},
 engine(v){const a=A();if(!a)return;quiet(()=>a.browserPreference('searchEngine',v).then(ok=>{if(ok!==false){B().searchEngine=v;quiet(()=>render())}}))},
 ads(v){quiet(()=>A()?.adblockSetEnabled(!!v))},
 skip(v){quiet(()=>A()?.videoSkipSet({enabled:!!v}))},
 https(v){quiet(()=>A()?.browserPreference('httpsFirst',!!v).then(ok=>{if(ok!==false)B().httpsFirst=!!v}))},
 clean(v){quiet(()=>A()?.browserPreference('stripTracking',!!v).then(ok=>{if(ok!==false)B().stripTracking=!!v}))},
 card(id,on){const p=P();if(!p?.home?.sections)return;p.home.sections[id]=!!on;quiet(()=>save());quiet(()=>kex.refresh())},
 def(v){st.def=v}
};

// ---------- markup ----------
const choice=(key,value,label,sub,lead,cls)=>'<button type="button" class="ks-opt engine-option'+(cls?' '+cls:'')+(String(st[key])===String(value)?' selected':'')+'" data-ks-k="'+key+'" data-ks-v="'+esc(value)+'" aria-pressed="'+(String(st[key])===String(value))+'">'+
 (lead?'<span class="ks-lead" aria-hidden="true">'+lead+'</span>':'')+'<span class="ks-opt-text"><span>'+label+'</span>'+(sub?'<small>'+sub+'</small>':'')+'</span><span class="ks-radio" aria-hidden="true"></span></button>';
const toggle=(attr,on,label,sub)=>'<label class="ks-switch kx-toggle"><span class="ks-opt-text"><span>'+esc(label)+'</span>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>'+
 '<input type="checkbox" role="switch" '+attr+(on?' checked':'')+'></label>';
const mini=(cls,label,key,value)=>'<button type="button" class="ks-tile kx-mode-tile'+(st[key]===value?' selected':'')+'" data-ks-k="'+key+'" data-ks-v="'+value+'" aria-pressed="'+(st[key]===value)+'"><span class="ks-mini '+cls+'" aria-hidden="true"><b></b><u></u></span><span class="kx-mode-name">'+esc(label)+'</span></button>';
const BROWSER_KEY={chrome:'browserChrome',edge:'browserEdge',brave:'browserBrave',vivaldi:'browserVivaldi',opera:'browserOpera',operaGx:'browserOperaGx',chromium:'browserChromium',firefox:'browserFirefox'};
// The browser's logo: on Windows its own icon (a PNG data URL read from its executable by browser-import-sources), else
// the small mark in assets/browsers/ for its id; the globe only for a browser KINAN does not know.
function browserMark(s){
 if(typeof s.icon==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s.icon))return '<img class="ks-logo-mark" src="'+s.icon+'" width="20" height="20" alt="">';
 if(BROWSER_KEY[s.browser])return '<img class="ks-logo-mark" src="../assets/browsers/'+s.browser+'.svg" width="20" height="20" alt="">';
 return icon('globe');
}
// Counts in the setup's numerals (the same as «١ من ٨») and the language's plural form (Arabic: مفضلة واحدة، مفضلتان،
// ٣–١٠ مفضلات، ١١ وأكثر مفضلة). Keys: <base>_zero/_one/_two/_few/_many/_other in both languages.
const IMPORT_COUNT=cat=>'setupImportCount_'+cat,IMPORT_DONE=cat=>'setupImportDone_'+cat;
function plural(keyOf,n){
 const lang=document.documentElement.lang==='en'?'en':'ar';let cat='other';
 try{cat=n===0?'zero':new Intl.PluralRules(lang).select(n)}catch{}
 return t(keyOf(cat),{n:digits(n)});
}
// The import's result, inside the setup panel (a toast would sit under the setup's dim).
function statusLine(){
 if(!impStatus)return '';
 return '<p class="ks-imp-status'+(impStatus.ok?' ok':'')+'" role="status">'+icon(impStatus.ok?'check-circle':'info')+'<span>'+esc(impStatus.text)+'</span></p>';
}
function content(id){
 if(id==='import'){
  if(sources===null)return '<p class="ks-wait" role="status">…</p>';
  const list=sources.map(s=>choice('imp',s.id,esc(t(BROWSER_KEY[s.browser]||'browserChromium')),esc([s.profile&&!/^(Default|Person|Profile)\b/i.test(s.profile)?s.profile:'',plural(IMPORT_COUNT,s.count)].filter(Boolean).join(' · ')),browserMark(s))).join('');
  return (sources.length?'':'<p class="ks-note">'+esc(t('setupImportEmpty'))+'</p>')+
   '<div class="ks-imp-list" role="group" aria-label="'+esc(t('setupImportTitle'))+'">'+list+
   choice('imp','file',esc(t('setupImportFile')),esc(t('setupImportFileSub')),icon('upload'))+choice('imp','none',esc(t('setupImportNone')),'',icon('forward'))+'</div>'+statusLine();
 }
 if(id==='mode')return kex.modeTiles(st.mode,true);
 if(id==='look'){
  const T=root.KINAN_THEME,look=P()?.look||{};
  const colors=T.colors.map(c=>{const s=T.SETS?.[c]?.stops||T.gradientOf({accent:c}).stops;
   // Evenly sized swatches in the colour's own gradient; the name is the tooltip and the accessible name, and only the
   // chosen colour's name shows, once, under the grid. The chosen swatch carries a check inside it (no ring around it).
   const name=esc(t('kxLookAccent_'+c));
   return '<button type="button" class="ks-color kx-gchip'+(st.accent===c?' selected':'')+'" data-ks-k="accent" data-ks-v="'+c+'" aria-pressed="'+(st.accent===c)+'" title="'+name+'" aria-label="'+name+'"><i class="kx-gchip-dot" style="background:'+(T.swatchCss?.(c)||'linear-gradient(135deg,'+s.join(',')+')')+'">'+icon('check','ks-color-check')+'</i></button>'}).join('');
  const g=T.gradientOf(look);
  const wall=(value,label,style)=>'<button type="button" class="ks-wall kx-mode-tile'+(st.wall===value?' selected':'')+'" data-ks-k="wall" data-ks-v="'+value+'" aria-pressed="'+(st.wall===value)+'"><span class="ks-wall-art" style="'+esc(style)+'"></span><span class="kx-mode-name">'+esc(label)+'</span></button>';
  const tint=['none','soft','medium','strong'].map(v=>'<button type="button" data-ks-k="tint" data-ks-v="'+v+'" class="'+(st.tint===v?'selected':'')+'" aria-pressed="'+(st.tint===v)+'">'+esc(t({none:'kxTintNone',soft:'kxTintSoft',medium:'kxTintMedium',strong:'kxTintStrong'}[v]))+'</button>').join('');
  const seg=(key,label,items)=>'<div class="ks-tint ks-row"><span class="ks-label">'+esc(t(label))+'</span><span class="ks-seg-choice kx-choices kx-seg" role="group" aria-label="'+esc(t(label))+'">'+
   items.map(([v,text,lead])=>'<button type="button" data-ks-k="'+key+'" data-ks-v="'+v+'" class="'+(st[key]===v?'selected':'')+'" aria-pressed="'+(st[key]===v)+'">'+(lead||'')+esc(t(text))+'</button>').join('')+'</span></div>';
  const corners=seg('radius','kxLookRadius',[['sharp','kxLookSharp'],['soft','kxLookSoft'],['round','kxLookRound']].map(([v,k])=>[v,k,'<i class="ks-corner ks-corner-'+v+'" aria-hidden="true"></i>']));
  const grads='<div class="ks-grid ks-two ks-grads">'+toggle('data-ks-pref="gradBtn"',st.gradBtn,t('setupGradButtons'),'')+toggle('data-ks-pref="gradBar"',st.gradBar,t('setupGradLoading'),'')+'</div>';
  return '<div class="ks-colors">'+colors+'</div><p class="ks-color-name" aria-hidden="true">'+esc(t('kxLookAccent_'+st.accent))+'</p>'+
   '<div class="ks-label">'+esc(t('setupWallLabel'))+'</div><div class="ks-grid ks-two">'+
   wall('gradient',t('setupWallTheme'),'background:var(--home-sky,var(--wash,linear-gradient(transparent,transparent))),var(--sheet-fill),var(--page,var(--surface))')+
   wall('color',t('setupWallCalm'),'background:'+g.mute)+'</div>'+
   '<div class="ks-tint"><span class="ks-label">'+esc(t('kxColorTint'))+'</span><span class="ks-seg-choice kx-choices kx-seg" role="group" aria-label="'+esc(t('kxColorTint'))+'">'+tint+'</span></div>'+
   corners+grads;
 }
 if(id==='tabs')return '<div class="ks-grid ks-two">'+mini('ks-mini-top',t('setupTabsTop'),'tabs','top')+mini('ks-mini-side',t('setupTabsSide'),'tabs','side')+'</div>';
 if(id==='search')return '<div class="ks-grid ks-two ks-engines">'+ENGINES.map(([k,name])=>choice('engine',k,'<bdi>'+esc(name)+'</bdi>','','<img src="../assets/search/'+k+'.ico" width="22" height="22" alt="">')).join('')+'</div>';
 if(id==='protect')return toggle('data-ks-pref="ads"',st.ads,t('setupProtectAds'),t('setupProtectAdsSub'))+toggle('data-ks-pref="skip"',st.skip,t('setupProtectSkip'),t('setupProtectSkipSub'))+
  toggle('data-ks-pref="https"',st.https,t('setupProtectSecure'),t('setupProtectSecureSub'))+toggle('data-ks-pref="clean"',st.clean,t('setupProtectClean'),t('setupProtectCleanSub'));
 if(id==='home'){
  const sec=P()?.home?.sections||{},notes=P()?.stickyNotes?.visible!==false;
  // Sticky notes reuse their own document-wide switch (data-kn-pref="visible", app-sticky-notes.js), which also loads them.
  return '<div class="ks-grid ks-two">'+CARDS.map(([cid,label,sub])=>toggle('data-ks-card="'+cid+'"',sec[cid]!==false,t(label),sub?t(sub):'')).join('')+toggle('data-kn-pref="visible"',notes,t('setupCardNotes'),'')+'</div>';
 }
 if(id==='default'){
  if(defaultState?.isDefault)return '<p class="ks-done">'+icon('check-circle')+esc(t('setupDefaultIs'))+'</p><p class="ks-done">'+icon('check-circle')+esc(t('setupAllSet'))+'</p>';
  return choice('def',true,esc(t('setupDefaultYes')),esc(t('setupDefaultYesSub')),icon('globe'))+choice('def',false,esc(t('setupDefaultNo')),'',icon('close'))+
   '<p class="ks-done">'+icon('check-circle')+esc(t('setupAllSet'))+'</p>';
 }
 return '';
}
const STEP_TEXT={import:'setupImport',mode:'setupMode',look:'setupLook',tabs:'setupTabs',search:'setupSearch',protect:'setupProtect',home:'setupHome',default:'setupDefault'};
const digits=n=>document.documentElement.lang==='ar'?Number(n).toLocaleString('ar-SA'):String(n);

function frame(){
 const other=document.documentElement.lang==='ar'?'English':'العربية'; // the other language in its own name (no i18n key: brand-like label)
 const logo=root.KINAN_THEME&&document.body.classList.contains('dark')?'../assets/brand/wordmark-white.png':'../assets/brand/wordmark.png';
 const words=t('setupWelcome').split(/\s+/).filter(Boolean).map(w=>'<span class="ks-w">'+esc(w)+'</span>').join(' ');
 return '<div class="ks-dim" aria-hidden="true"></div><div class="ks-win" data-ks-win>'+
  '<button type="button" class="ks-skip kx-action" data-ks-skip hidden>'+esc(t('setupSkipAll'))+'</button>'+
  '<section class="ks-welcome" data-ks-welcome>'+
   '<button type="button" class="ks-lang kx-action" data-ks-lang aria-label="'+esc(t('setupLanguage'))+'" lang="'+(document.documentElement.lang==='ar'?'en':'ar')+'">'+other+'</button>'+
   '<p class="ks-hello" id="ksTitle">'+words+'</p>'+
   '<img class="ks-logo" src="'+logo+'" alt="'+esc(t('setupLogoAlt'))+'" draggable="false">'+
   '<button type="button" class="ks-go primary" data-ks-start aria-label="'+esc(t('setupStart'))+'">'+icon('chevron-right')+'</button>'+
  '</section>'+
  '<section class="ks-pages" data-ks-pages hidden><aside class="ks-side">'+
   '<button type="button" class="ks-back kx-action" data-ks-back>'+icon('chevron-left')+'<span>'+esc(t('setupBack'))+'</span></button>'+
   '<div class="ks-prog"><span class="ks-n" data-ks-n></span><span class="ks-seg" aria-hidden="true">'+STEPS.map(()=>'<i></i>').join('')+'</span></div>'+
   '<div class="ks-txt" data-ks-txt aria-live="polite"></div>'+
   '<div class="ks-btns"><button type="button" class="ks-next primary" data-ks-next></button></div>'+
  '</aside><div class="ks-main" data-ks-main></div></section></div>';
}
const q=sel=>el?.querySelector(sel);

// ---------- open / close ----------
function open({replay=false}={}){
 if(el){return}
 returnFocus=document.activeElement;sources=null;st={};imported={};impStatus=null;busy=false;lockUntil=0;readState();
 el=document.createElement('div');el.id='kinanSetup';el.className='ks';
 el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-labelledby','ksTitle');
 el.innerHTML=frame();document.body.appendChild(el);
 el.tabIndex=-1;el.style.outline="none";el.focus({preventScroll:true});
 quiet(()=>overlay()); // the page view sits above the shell: raise it, or the window hides behind a site tab
 void loadAsync();
 if(replay){enterPages(true);show(0,1,true)}else intro();
}
function close(saveSeen=true){
 if(!el)return;
 const node=el;el=null;idx=-1;token++;
 if(saveSeen&&version)quiet(()=>A()?.uiPreferencesSet({setupSeenVersion:version}));
 animate(node,[{opacity:1},{opacity:0}],{duration:T('--t-slow',320),easing:'var(--ease-settle)'}).then(()=>{node.remove();quiet(()=>overlay())});
 try{if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true})}catch{}
 setTimeout(settle,T('--t-slow',320));
}
async function finish(){
 // Step 8 decided the default-browser offer, so its bar never follows the setup.
 remember(DEFAULT_BAR_DISMISSED);
 if(st.def===true&&!defaultState?.isDefault)quiet(()=>A()?.systemDefaultApps()); // the press is the consent; Windows asks again
 close(true);
}

// ---------- motion ----------
function intro(){
 const words=[...el.querySelectorAll('.ks-w')],logo=q('.ks-logo'),go=q('[data-ks-start]'),my=token;
 for(const w of [...words,logo,go])w.style.opacity='0';
 Promise.all([...words,logo].map((w,k)=>animate(w,[{opacity:0,translate:'0 50px'},{opacity:1,translate:'0 0'}],{duration:T('--t-intro',640),delay:T('--t-slow',320)+k*T('--t-instant',90),easing:SPRING_WORD})))
  .then(()=>{if(my===token)animate(go,[{opacity:0,translate:'0 20px',filter:'blur(2px)'},{opacity:1,translate:'0 0',filter:'blur(0)'}],{duration:T('--t-intro',640),delay:T('--t-instant',90),easing:SPRING_BUTTON})});
}
async function leaveWelcome(){
 const parts=[...el.querySelectorAll('.ks-w'),q('.ks-logo'),q('[data-ks-start]')],my=++token;
 await Promise.all(parts.map((p,k)=>animate(p,[{opacity:1,translate:'0 0'},{opacity:0,translate:'0 -14px'}],{duration:T('--t-slow',320),delay:k*T('--t-stagger',30),easing:'var(--ease-exit)'})));
 if(my!==token||!el)return;
 enterPages(false);show(0,1,false);
}
// Same window, no new surface: the welcome layer fades while the text column grows in from the reading start.
function enterPages(instant){
 const welcome=q('[data-ks-welcome]'),pages=q('[data-ks-pages]'),side=q('.ks-side'),skip=q('[data-ks-skip]');
 pages.hidden=false;skip.hidden=false;
 if(instant){welcome.remove();return}
 animate(welcome,[{opacity:1},{opacity:0}],{duration:T('--t-slower',480),easing:'var(--ease-settle)'}).then(()=>welcome.remove());
 animate(pages,[{opacity:0},{opacity:1}],{duration:T('--t-slower',480),easing:'var(--ease-settle)'});
 animate(side,[{translate:(rtl()?100:-100)+'% 0'},{translate:'0 0'}],{duration:T('--t-intro',640),easing:SPRING_TEXT});
 animate(skip,[{opacity:0},{opacity:1}],{duration:T('--t-med',220),delay:T('--t-slow',320),easing:'var(--ease-settle)'});
}
function show(i,dir,instant){
 const id=STEPS[i];if(!id||!el)return;idx=i;const my=++token;
 const readingEnd=rtl()?-1:1; // forward motion travels toward the reading end (left in Arabic, right in English)
 q('[data-ks-back]').style.visibility=i===0?'hidden':'';q('[data-ks-back]').disabled=i===0;
 q('[data-ks-n]').textContent=t('setupProgress',{n:digits(i+1),m:digits(STEPS.length)});
 el.querySelectorAll('.ks-seg i').forEach((s,k)=>s.classList.toggle('on',k<=i));
 const txt=q('[data-ks-txt]'),main=q('[data-ks-main]');
 for(const old of [...txt.children]){old.style.pointerEvents='none';animate(old,[{opacity:1,translate:'0 0'},{opacity:0,translate:(-80*dir*readingEnd)+'px 0'}],{duration:T('--t-fast',120),easing:'var(--ease-exit)'}).then(()=>old.remove())}
 for(const old of [...main.children]){old.style.pointerEvents='none';animate(old,[{opacity:1},{opacity:0}],{duration:T('--t-fast',120),easing:'var(--ease-exit)'}).then(()=>old.remove())}
 const text=document.createElement('div');text.className='ks-text';
 text.innerHTML='<h1>'+esc(t(STEP_TEXT[id]+'Title'))+'</h1><p>'+esc(t(STEP_TEXT[id]+'Body'))+'</p>';txt.append(text);
 [...text.children].forEach((node,k)=>{if(!instant)animate(node,[{opacity:0,translate:(120*dir*readingEnd)+'px 0'},{opacity:1,translate:'0 0'}],{duration:T('--t-intro',640),delay:k*T('--t-stagger',30),easing:SPRING_TEXT})});
 const page=document.createElement('div');page.className='ks-page';page.dataset.ksPage=id;page.innerHTML=content(id);main.append(page);
 if(!instant)animate(page,[{opacity:0},{opacity:1}],{duration:T('--t-med',220),easing:'var(--ease-settle)'});
 const next=q('[data-ks-next]');nextLabel();lockUntil=instant?0:Date.now()+400;
 if(my===token&&!instant)setTimeout(()=>{if(my===token&&el&&!el.contains(document.activeElement))next.focus({preventScroll:true})},50);
}
function paintContent(){const page=q('[data-ks-page]');if(page)page.innerHTML=content(page.dataset.ksPage)}
// Next says what it will do: on the import step with a browser chosen it reads «استورد من كروم» (a file: «اختر الملف»).
function needsImport(){return STEPS[idx]==='import'&&st.imp&&st.imp!=='none'&&!imported[st.imp]}
function nextLabel(){
 const next=q('[data-ks-next]');if(!next||busy)return;let label=t(idx===STEPS.length-1?'setupFinish':'setupNext');
 if(needsImport()){const s=(sources||[]).find(x=>x.id===st.imp);label=st.imp==='file'?t('setupImportPickFile'):s?t('setupImportFrom',{b:t(BROWSER_KEY[s.browser]||'browserChromium')}):label}
 next.textContent=label;
}
// While an import runs: Next is disabled with a spinner and «جارٍ الاستيراد…», the choices and Back wait.
function setBusy(on){
 busy=on;if(!el)return;
 const next=q('[data-ks-next]'),back=q('[data-ks-back]');
 if(next){next.disabled=on;if(on)next.setAttribute('aria-busy','true');else next.removeAttribute('aria-busy');if(on)next.innerHTML='<span class="ks-spin" aria-hidden="true"></span><span>'+esc(t('setupImporting'))+'</span>';else nextLabel()}
 if(back&&idx>0)back.disabled=on;
 el.querySelectorAll('[data-ks-page] [data-ks-k]').forEach(b=>{b.disabled=on});
}

async function next(){
 // One step per press: a double-click, a held Enter or a press during an import does nothing more.
 if(!el||busy||Date.now()<lockUntil)return;
 const id=STEPS[idx];
 if(id==='import'&&needsImport()){
  setBusy(true);let shown=false;
  try{shown=await importChosen()}finally{setBusy(false)}
  if(el&&shown){paintContent();nextLabel();q('[data-ks-next]')?.focus({preventScroll:true})}
  return; // stay on the step to show the result; the next press moves on
 }
 if(idx>=STEPS.length-1)return finish();
 show(idx+1,1,false);
}
// Runs the chosen import once and keeps its result for the status line. Returns false when the file picker was cancelled.
async function importChosen(){
 const a=A(),v=st.imp;if(!a||!v||v==='none')return false;
 let r;
 try{
  if(v==='file')r=await a.bookmarkImport();
  else{const s=(sources||[]).find(x=>x.id===v);const folders={};if(s)folders[s.id]=t(BROWSER_KEY[s.browser]||'browserChromium');r=await a.browserImportRun([v],folders)}
 }catch{r={status:'failed'}}
 if(!r||r.status==='cancelled'||r.status==='canceled')return false;
 if(['imported','saved'].includes(r.status))impStatus={ok:true,text:r.added?plural(IMPORT_DONE,r.added):r.status==='saved'?t('bookmarkImported'):t('setupImportNothing')};
 else impStatus={ok:false,text:t('setupImportFailed')};
 imported[v]=true;
 return true;
}

// ---------- events (inside the window only) ----------
document.addEventListener('click',event=>{
 if(!el||!el.contains(event.target))return;
 const target=event.target.closest('[data-ks-start],[data-ks-back],[data-ks-next],[data-ks-skip],[data-ks-lang],[data-ks-k]');if(!target)return;
 event.preventDefault();event.stopPropagation();
 if(target.matches('[data-ks-start]'))return void leaveWelcome();
 if(busy&&!target.matches('[data-ks-skip]'))return; // an import is running
 if(target.matches('[data-ks-back]')){if(idx>0&&Date.now()>=lockUntil)show(idx-1,-1,false);return}
 if(target.matches('[data-ks-next]'))return void next();
 if(target.matches('[data-ks-skip]'))return close(true);
 if(target.matches('[data-ks-lang]')){
  const lang=document.documentElement.lang==='ar'?'en':'ar';quiet(()=>setLanguage(lang));
  const html=frame();
  // Repaint the welcome in the new language and direction, keeping the window itself.
  el.innerHTML=html;for(const w of el.querySelectorAll('.ks-w,.ks-logo,[data-ks-start]'))w.style.opacity='1';q('[data-ks-lang]')?.focus({preventScroll:true});return;
 }
 const key=target.dataset.ksK;let value=target.dataset.ksV;if(value==='true')value=true;else if(value==='false')value=false;
 st[key]=value;
 for(const peer of target.parentElement.querySelectorAll('[data-ks-k="'+key+'"]')){const on=peer===target;peer.classList.toggle('selected',on);peer.setAttribute(key==='mode'?'aria-checked':'aria-pressed',String(on))}
 if(key==='mode'){
  const check=target.parentElement.querySelector('.kx-mode-check');
  if(check)target.querySelector('.kx-mode-glyph').after(check);
 }
 if(APPLY[key])APPLY[key](value);
 if(key==='imp')nextLabel();
 if(key==='accent'){const focused=target===document.activeElement;paintContent();if(focused)q('.ks-color.selected')?.focus({preventScroll:true})} // the wallpaper tiles take the new colour
},true);
document.addEventListener('change',event=>{
 if(!el||!el.contains(event.target))return;
 const box=event.target;
 if(box.dataset.ksPref){st[box.dataset.ksPref]=box.checked;APPLY[box.dataset.ksPref]?.(box.checked);event.stopPropagation()}
 else if(box.dataset.ksCard)APPLY.card(box.dataset.ksCard,box.checked),event.stopPropagation();
 // data-kn-pref="visible" bubbles on to app-sticky-notes.js, which saves it and loads the notes.
});
document.addEventListener('keydown',event=>{
 if(!el)return;
 if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();close(true);return}
 if(event.key==='Tab'){ // keep the keyboard inside the window
  const items=[...el.querySelectorAll('button:not([disabled]),input,[tabindex="0"]')].filter(x=>x.offsetParent!==null&&x.style.visibility!=='hidden');
  if(!items.length)return;const first=items[0],last=items.at(-1);
  if(!el.contains(document.activeElement)){event.preventDefault();first.focus();return}
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
 }
},true);

root.KINAN_SETUP=Object.freeze({run,open,close,finish,isOpen:()=>!!el,settled,shouldOffer,STEPS,step:()=>idx});
})(window);
