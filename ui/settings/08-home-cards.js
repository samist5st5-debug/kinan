 // «صفحة بحث جوجل» follows the chosen engine: the choice opens that engine's page (owner 2026-12-12).
 function engineHomeLabel(engine){const id=['google','bing','duckduckgo','brave','qwant','startpage'].includes(engine)?engine:'google';
  return tr('kxEngineHome').replace('{0}',()=>tr('kxEngineName_'+id))}
 function searchSettings(){
  return homeSearch(true);
 }
 // The search engine. Settings → Search also shows the Home search box switch; in the appearance window that switch
 // lives with the other «shown on Home» switches (Home elements), so Card settings only picks the engine.
 function homeSearch(withSwitch){
  const engines=[['google','Google'],['brave','Brave Search'],['duckduckgo','DuckDuckGo'],['bing','Bing'],['startpage','Startpage'],['qwant','Qwant']];
  return group('kxSearch',(withSwitch?'<label class="kx-toggle"><span>'+tr('kxSearchOnHome')+'</span><input data-home-search type="checkbox" '+(p().home.searchVisible?'checked':'')+'></label>':'')+
   '<div class="search-engine-grid">'+engines.map(([id,name])=>'<button type="button" data-home-engine="'+id+'" class="engine-option '+((getBrowser().searchEngine||'google')===id?'selected':'')+'" aria-pressed="'+((getBrowser().searchEngine||'google')===id)+'" title="'+esc(name)+'" aria-label="'+esc(name)+'"><img src="../assets/search/'+id+'.ico" alt=""><span>'+esc(name)+'</span></button>').join('')+'</div>');
 }
 // segmented() over a widget value: data-kx-widget names the value, data-kx-value the choice (the shared click handler).
 const widgetSeg=(label,path,current,values)=>segmented(label,'data-kx-widget="'+path+'" data-kx-value',current,values);
 // Day card (0.9.151): shown on Home, what it holds (four chips), its shape, 12/24-hour time, and which date leads.
 // One design; the seconds always show; the time and date follow the device's time zone.
 function dayCardGroup(){
  const w=p().widgets,d=p().home.sections,shape=p().home.cards.size.daily==='full'?'full':'compact';
  const chip=(id,label,icon)=>'<button type="button" data-home-chip="'+id+'" aria-pressed="'+(!!d[id])+'">'+KinanIcons.svg(icon)+'<span>'+tr(label)+'</span></button>';
  const both=d.gregorianDate&&d.hijriDate;
  return group('hbDailyCard',
    '<div class="kx-select kx-chip-row"><span>'+tr('kxCardContent')+'</span><div class="kx-chips" role="group" aria-label="'+tr('kxCardContent')+'">'+
     chip('clock','kxClockShort','clock')+chip('gregorianDate','kxGregorian','calendar')+chip('hijriDate','kxHijri','calendar')+chip('prayer','kxPrayerShort','prayer')+'</div></div>'+
    segmented('kxCardShape','data-hb-card-size="daily" data-hb-size',shape,[['compact','wxCompact'],['full','kxCardExpanded']])+
    widgetSeg('kxTimeFormat','clock.hour12',String(w.clock.hour12),[['true','kxTime12'],['false','kxTime24']])+
    (both?widgetSeg('kxDateOrder','date.hijriFirst',String(w.date.hijriFirst),[['false','kxGregorian'],['true','kxHijri']]):''));
 }
 // Weather card: shown on Home, its shape, and its place: automatic (this computer, device-location.js) or a city the
 // person chose, which leads for the weather, the prayer times and the price watcher. Units are Celsius and km/h.
 let cityMode=null; // the choice on screen before a city is saved
 function placeRows(place){
  const mode=cityMode||(place?.source==='manual'?'city':'auto');
  return segmented('kxPlaceMode','data-kx-place-mode',mode,[['auto','kxPlaceAuto'],['city','kxPlaceCity']])+
   (mode==='city'?'<div class="kx-select kx-city-row"><input type="search" data-kx-city-query maxlength="60" dir="auto" placeholder="'+tr('kxPlaceSearch')+'" aria-label="'+tr('kxPlaceSearch')+'">'+
    '<button type="button" class="k-ib" data-kx-city-find data-k-tip="'+tr('kxPlaceFind')+'" aria-label="'+tr('kxPlaceFind')+'">'+KinanIcons.svg('search')+'</button></div>'+
    '<div class="kx-city-results" data-kx-city-results role="list" aria-live="polite"></div>':'');
 }
 // Suggestions follow the typing; an older answer never replaces a newer one.
 let cityAsk=0,cityTimer=0;
 async function findCity(group){
  const field=group.querySelector('[data-kx-city-query]'),box=group.querySelector('[data-kx-city-results]');if(!field||!box||!field.value.trim())return;
  const say=key=>{const p=document.createElement('p');p.className='kx-city-note';p.textContent=t(key);box.replaceChildren(p)};
  if(!box.childElementCount)say('kxPlaceSearching');
  const ask=++cityAsk;
  const found=await api.weatherCitySearch(field.value.trim()).catch(()=>null);
  if(ask!==cityAsk||!box.isConnected)return;
  if(!found?.ok){say('kxPlaceFailed');return}
  if(!found.results.length){say('kxPlaceNone');return}
  // The list takes the search row's own edges, whatever the card around it pads or indents.
  const own=box.getBoundingClientRect();
  const ends=[field,group.querySelector('[data-kx-city-find]')].map(e=>e.getBoundingClientRect());
  box.style.paddingLeft=Math.max(0,Math.min(...ends.map(r=>r.left))-own.left)+'px';box.style.paddingRight=Math.max(0,own.right-Math.max(...ends.map(r=>r.right)))+'px';
  box.replaceChildren(...found.results.map(city=>{
   const row=document.createElement('button');row.type='button';row.className='kx-city-result';row.setAttribute('role','listitem');
   row.appendChild(KinanIcons.el('location'));
   const name=document.createElement('b');name.dir='auto';name.textContent=city.city;
   const more=document.createElement('small');more.dir='auto';more.textContent=[city.region,city.country].filter(Boolean).join(' · ');
   // The field keeps the focus while the row is pressed, so nothing it triggers can redraw the list under the pointer.
   row.append(name,more);row.addEventListener('mousedown',event=>event.preventDefault());row.addEventListener('click',()=>{void chooseCity(city)});return row;
  }));
 }
 // The group lives in the appearance window: it is redrawn there the way the other card settings are.
 function redrawPlace(){refresh();if(studioRoot())openCustomize('weather')}
 async function chooseCity(city){
  const result=await api.weatherCitySet(city).catch(()=>null);
  if(!result?.ok){notice(result?.error==='private'?'kxPlacePrivate':'kxOperationFailed');return}
  cityMode=null;
  window.KINAN_WEATHER_PLACE=result.city?{source:'manual',city:result.city.city}:null;
  await Promise.allSettled([loadWeather(true),loadJeddahPrayers(true)]);
  redrawPlace();
 }
 document.addEventListener('click',event=>{
  const mode=event.target.closest?.('[data-kx-place-mode]');
  if(mode){cityMode=mode.dataset.kxPlaceMode;if(cityMode==='auto'&&window.KINAN_WEATHER_PLACE?.source==='manual')void chooseCity(null);else redrawPlace();return}
  const find=event.target.closest?.('[data-kx-city-find]');if(find)void findCity(find.closest('section')||document);
 });
 document.addEventListener('input',event=>{
  if(!event.target.matches?.('[data-kx-city-query]'))return;
  const field=event.target;clearTimeout(cityTimer);
  if(field.value.trim().length<2){cityAsk++;field.closest('section')?.querySelector('[data-kx-city-results]')?.replaceChildren();return}
  cityTimer=setTimeout(()=>{void findCity(field.closest('section')||document)},300);
 });
 // The city (or «your location») on the Home weather card opens the card's own settings.
 const openPlace=event=>{if(!event.target.closest?.('#homeWeather .wx-city'))return false;event.preventDefault();event.stopPropagation();cityMode=null;openCustomize('weather');return true};
 document.addEventListener('click',openPlace,true);
 document.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' ')openPlace(event)},true);
 document.addEventListener('keydown',event=>{
  if(event.key!=='Enter'||!event.target.matches?.('[data-kx-city-query]'))return;
  event.preventDefault();void findCity(event.target.closest('section')||document);
 });
 function weatherCardGroup(){
  const shape=p().home.cards.size.weather==='full'?'full':'compact',place=window.KINAN_WEATHER_PLACE;
  const source={manual:'kxSourceManual',windows:'kxSourceWindows',ip:'kxSourceIp',zone:'kxSourceZone'}[place?.source];
  return group('weather',
    segmented('kxCardShape','data-hb-card-size="weather" data-hb-size',shape,[['compact','wxCompact'],['full','kxCardExpanded']])+
    placeRows(place)+
    '<div class="kx-select kx-source-row"><span>'+tr('kxWeatherSource')+'</span><span class="kx-source">'+KinanIcons.svg('location')+
     (source?'<b>'+tr(source)+'</b>'+(place.city?'<small>'+esc(place.city)+'</small>':''):'<b>'+tr('kxSourcePending')+'</b>')+'</span></div>');
 }
 // My shortcuts: the editors for the favourite websites and the Windows apps (their switches are in Home elements).
 // My shortcuts page (sami, 2026-11-25): shown on Home, then the sites and the apps edited in this panel: rename and
 // re-address in place, drag to reorder, remove, add. No second window, so the Customize window stays open.
 function shortcutsGroup(){
  const d=p().home.sections,on=d.sites||d.apps;
  const sw=(id,label,value,owns)=>'<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-hb-visible="'+id+'" '+(value?'checked':'')+(owns?controls(owns):'')+'></label>';
  const site=(s,i)=>'<div class="kx-site-row" draggable="true" data-kx-site="'+i+'"><span class="kx-site-grip" aria-hidden="true">'+KinanIcons.svg('menu')+'</span>'+
   '<input data-kx-hsite-name="'+i+'" value="'+esc(s.key?t(s.key):s.name)+'" maxlength="40" aria-label="'+tr('siteName')+'">'+
   '<input data-kx-hsite-url="'+i+'" value="'+esc(s.url)+'" dir="ltr" aria-label="'+tr('siteAddress')+'">'+
   '<span class="km-actions km-still">'+KinanMotion.action({attrs:'data-kx-site-remove="'+i+'" data-k-tip="'+tr('remove')+'"',label:tr('remove'),name:'trash',danger:true})+'</span></div>';
  const app=a=>'<div class="kx-site-row"><span class="kx-site-name">'+esc(a.name)+'</span><span class="km-actions">'+KinanMotion.action({attrs:'data-home-remove-app="'+esc(a.id)+'"',label:tr('remove'),name:'trash',danger:true})+'</span></div>';
  return group('hbShortcuts',sw('shortcuts','kxCardShowOnHome',on,'homeShortcuts')+dependents('homeShortcuts',on,sw('sites','hbShowSites',d.sites)+sw('apps','hbShowApps',d.apps)))+
   group('sites','<div class="kx-site-list">'+p().sites.map(site).join('')+'</div>'+
    '<div class="kx-site-add"><input id="kxNewSiteName" maxlength="40" placeholder="'+tr('siteName')+'" aria-label="'+tr('siteName')+'">'+
    '<input id="kxNewSiteUrl" dir="ltr" placeholder="https://example.com" aria-label="'+tr('siteAddress')+'">'+
    '<button type="button" class="kx-action" data-kx-site-add><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('plus')+'</span><span>'+tr('add')+'</span></button></div>')+
   group('apps','<div class="kx-site-list">'+getBrowser().apps.map(app).join('')+'</div>'+link('add-app','appAdd')+link('refresh-app-icons','refreshAppIcons'));
 }
 // A site address as the Home tile opens it: http(s) only, https:// added when no scheme was typed.
 function siteUrl(value){
  const text=String(value||'').trim();if(!text)return '';
  try{const url=new URL(/^[a-z][a-z0-9+.-]*:/i.test(text)?text:'https://'+text);return /^https?:$/.test(url.protocol)&&url.hostname?url.href:''}catch{return ''}
 }
 function sitesChanged(){save();refresh();openCustomize('shortcuts')}
 document.addEventListener('change',e=>{
  const x=e.target;if(!x.closest?.('#customizeModal'))return;
  const i=x.dataset.kxHsiteName??x.dataset.kxHsiteUrl;if(i===undefined)return;
  const s=p().sites[+i];if(!s)return;
  if(x.dataset.kxHsiteUrl!==undefined){const url=siteUrl(x.value);if(!url){h.notify('siteInvalid');return sitesChanged()}s.url=url}
  else{const name=x.value.trim();if(!name){h.notify('siteInvalid');return sitesChanged()}
   // A built-in favourite keeps its translation key until its name is changed; then the name is the person's own.
   if(!s.key||name!==t(s.key)){s.key=null;s.name=name}}
  sitesChanged();
 },true);
 document.addEventListener('click',e=>{
  const x=e.target.closest?.('#customizeModal [data-kx-site-remove],#customizeModal [data-kx-site-add]');if(!x)return;
  e.preventDefault();e.stopPropagation();
  if(x.dataset.kxSiteRemove!==undefined){p().sites.splice(+x.dataset.kxSiteRemove,1);return sitesChanged()}
  const name=$('kxNewSiteName')?.value.trim(),url=siteUrl($('kxNewSiteUrl')?.value);
  if(!name||!url){h.notify('siteInvalid');return}
  p().sites.push({name,key:null,url,icon:''});sitesChanged();
  $('kxNewSiteName')?.focus();
 },true);
 document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||!e.target.matches?.('#kxNewSiteName,#kxNewSiteUrl'))return;
  e.preventDefault();document.querySelector('#customizeModal [data-kx-site-add]')?.click();
 });
 // Drag a site row onto another to put it there.
 let draggedSite=-1;
 document.addEventListener('dragstart',e=>{const r=e.target.closest?.('#customizeModal [data-kx-site]');if(!r||e.target.matches('input'))return;draggedSite=+r.dataset.kxSite;e.dataTransfer.setData('text/plain',String(draggedSite));e.dataTransfer.effectAllowed='move'});
 document.addEventListener('dragover',e=>{const r=draggedSite>=0&&e.target.closest?.('#customizeModal [data-kx-site]');if(!r)return;e.preventDefault();document.querySelectorAll('.kx-site-over').forEach(o=>o!==r&&o.classList.remove('kx-site-over'));r.classList.add('kx-site-over')});
 document.addEventListener('dragend',()=>{draggedSite=-1;document.querySelectorAll('.kx-site-over').forEach(o=>o.classList.remove('kx-site-over'))});
 document.addEventListener('drop',e=>{
  const r=draggedSite>=0&&e.target.closest?.('#customizeModal [data-kx-site]');if(!r)return;
  e.preventDefault();const to=+r.dataset.kxSite,from=draggedSite;draggedSite=-1;if(from===to)return;
  const list=p().sites,[moved]=list.splice(from,1);list.splice(to,0,moved);sitesChanged();
 });
 // Sports card: «My clubs» opens its window; the display options are the same ones that window shows, saved through
 // the one shared function KINAN_LEAGUE_OPTION (app-league-customize.js).
 function sportsCardGroup(){
  const KL=window.KINAN_LEAGUE,x=p().league||KL.DEFAULTS,hints=x.hints||{};
  const sw=(path,label,on)=>'<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-kx-league-option="'+path+'"'+(on?' checked':'')+'></label>';
  const select=(path,label,values,current,name)=>'<label class="kx-select"><span>'+tr(label)+'</span><select data-kx-league-option="'+path+'">'+values.map(v=>'<option value="'+v+'"'+(String(v)===String(current)?' selected':'')+'>'+esc(name(v))+'</option>').join('')+'</select></label>';
  return group('hbSportsCard',
    linkRow('kcCustomize',null,'league-customize','kxOpenWindow')+
   select('defaultTab','kcDefaultTab',KL.DEFAULT_TABS,x.defaultTab,v=>t({auto:'kcTabAuto',live:'kcLive',upcoming:'kcUpcoming',results:'kcResults'}[v]))+
   select('resultDays','kcResultDays',KL.RESULT_DAYS,x.resultDays,v=>t(v===1?'kcOneDay':v===2?'kcTwoDays':'kcDays').replace('{n}',v))+
   sw('hideEmptyTabs','kcHideEmpty',x.hideEmptyTabs)+
   '<h4 class="kx-sub">'+tr('kcLiveHints')+'</h4>'+sw('hints.goals','kcHintGoals',hints.goals)+sw('hints.penalties','kcHintPenalties',hints.penalties)+sw('hints.red','kcHintReds',hints.red)+sw('hints.yellow','kcHintYellows',hints.yellow));
 }
 document.addEventListener('change',e=>{
  const x=e.target;if(!x.dataset?.kxLeagueOption||!x.closest('#customizeModal'))return;
  window.KINAN_LEAGUE_OPTION?.(x.dataset.kxLeagueOption,x.type==='checkbox'?x.checked:x.value);
 });
 // Day card values (widget-preferences.js checks every value before it is kept); the segmented choices carry 'true'/'false'.
 function setWidget(path,value){
  const [card,key]=path.split('.'),w=p().widgets;if(!w[card]||!(key in w[card]))return;
  w[card][key]=value==='true'?true:value==='false'?false:value;
  p().widgets=window.KINAN_WIDGETS.normalize(w);save();refresh();redrawLook('home');
 }
 document.addEventListener('click',e=>{
  const x=e.target.closest?.('[data-kx-widget],[data-home-chip]');if(!x||!x.closest('#customizeModal'))return;
  e.preventDefault();e.stopPropagation();
  if(x.dataset.kxWidget){setWidget(x.dataset.kxWidget,x.dataset.kxValue);return}
  // A chip shows or hides one part of the day card; the card itself stays (its «Show on Home» switch decides that).
  const id=x.dataset.homeChip,d=p().home.sections;if(!['clock','gregorianDate','hijriDate','prayer'].includes(id))return;
  d[id]=!d[id];save();refresh();redrawLook('home');
 },true);
 // The local font picker: open/close, type to filter, pick a row. Delegated because the picker is redrawn with the
 // appearance window, and capture so a click never reaches the card handlers behind it.
 document.addEventListener('click',e=>{
  const toggle=e.target.closest?.('[data-kx-font-toggle]');
  if(toggle){
   const wrap=toggle.closest('[data-kx-font-pick]'),panel=wrap?.querySelector('[data-kx-font-panel]');
   if(panel?.hidden)openFontPicker(wrap);else closeFontPicker(wrap);
   return;
  }
  const option=e.target.closest?.('[data-kx-font-option]');
  if(option){chooseLocalFont(option.dataset.kxFontOption);return}
  const open=document.querySelector('[data-kx-font-pick] [data-kx-font-panel]:not([hidden])');
  if(open&&!e.target.closest?.('[data-kx-font-pick]'))closeFontPicker(open.closest('[data-kx-font-pick]'));
 },true);
 document.addEventListener('input',e=>{
  const x=e.target;if(!x.matches?.('[data-kx-font-search]'))return;
  fontQuery=x.value;fontActive=-1;syncFontPicker();
 });
 document.addEventListener('keydown',e=>{
  const input=e.target.closest?.('[data-kx-font-search]');if(!input)return;
  const wrap=input.closest('[data-kx-font-pick]'),rows=[...wrap.querySelectorAll('[data-kx-font-row]')];
  const move=step=>{
   if(!rows.length)return;
   fontActive=(fontActive+step+rows.length)%rows.length;
   rows.forEach((row,index)=>row.classList.toggle('is-active',index===fontActive));
   rows[fontActive].scrollIntoView({block:'nearest'});
  };
  if(e.key==='ArrowDown'){e.preventDefault();move(1)}
  else if(e.key==='ArrowUp'){e.preventDefault();move(-1)}
  else if(e.key==='Enter'){e.preventDefault();(rows[fontActive]||rows[0])?.click()}
  else if(e.key==='Escape'){e.preventDefault();closeFontPicker(wrap);wrap.querySelector('[data-kx-font-toggle]')?.focus()}
 });
 // Home elements: only what is shown on Home, the look every card shares, the card sizes and the default order.
 // A setting that belongs to one card lives in Card settings.
 // Home elements (sami, 2026-11-25): one list, one row per thing on Home. The switch shows or hides it; the row (and its
 // arrow) opens that element's own page in the same panel, where every other option of it lives.
 // One card row: icon and name (a button when the card has settings), its switch, and the arrow that opens them.
 function elementRow(label,icon,attrs,on,sub,open){
  const more=sub?' data-kx-sub="'+sub+'" aria-expanded="'+(!!open)+'"':'';
  return '<div class="kx-home-row'+(sub?' km-tint':'')+'">'+
   (sub?'<button type="button" class="kx-home-open"'+more+'>':'<span class="kx-home-open">')+'<span class="kx-home-icon" aria-hidden="true">'+KinanIcons.svg(icon)+'</span><span>'+tr(label)+'</span>'+(sub?'</button>':'</span>')+
   (attrs?'<label class="kx-toggle kx-home-switch"><input type="checkbox" role="switch" '+attrs+(on?' checked':'')+' aria-label="'+tr(label)+'"></label>':'')+
   (sub?'<button type="button" class="kx-home-arrow"'+more+' tabindex="-1" aria-hidden="true">'+KinanIcons.svg('chevron-right')+'</button>':'<span class="kx-home-arrow"></span>')+'</div>';
 }
 // Cards (sami, 2026-11-29): one row per Home card; its switch shows or hides it and the row opens its settings in place,
 // under the list (the window has two layers only: the list of pages, then a page).
 const HOME_CARDS=[['daily','hbDailyCard','calendar','day'],['weather','weather','weather-sun','weather'],['notes','knTitle','sticky-note','notes'],['league','hbSportsCard','football','league'],['wallpaperPreview','hbWallCardName','home-layout','']];
 let openCard='';
 const cardShownOnHome=id=>id==='notes'?window.KINAN_STICKY_NOTES.normalizePrefs(p().stickyNotes).visible:!!p().home.sections[id];
 function cardSettings(id){
  if(id==='day')return dayCardGroup();
  if(id==='weather')return weatherCardGroup();
  if(id==='league')return sportsCardGroup();
  return id==='notes'?group('knTitle',stickyNotesOptions(window.KINAN_STICKY_NOTES.normalizePrefs(p().stickyNotes))):'';
 }
 function homeCards(){
  const rows=HOME_CARDS.map(([id,label,icon,sub])=>elementRow(label,icon,id==='notes'?'data-kn-pref="visible"':'data-hb-visible="'+id+'"',cardShownOnHome(id),sub,sub&&sub===openCard)).join('');
  return group('hbVisible','<div class="kx-home-list">'+rows+'</div>')+cardSettings(openCard)+
   '<div class="kx-home-reset"><button type="button" class="kx-action" data-hb-layout-reset><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('reset')+'</span><span>'+tr('hbLayoutRestore')+'</span></button></div>';
 }
 // Search and shortcuts: the Home search box (shown, engine), then the shortcuts under it.
 function homeSearchAndShortcuts(){return homeSearch(true)+shortcutsGroup()}
 function cornersSection(){
  const l=ensure().look;
  return group('kxLookRadius',segStrip('kxLookRadius','data-kx-look-radius',l.radius,[['sharp','kxLookSharp'],['soft','kxLookSoft'],['round','kxLookRound']]))+
   group('kxLookDensity',segStrip('kxLookDensity','data-kx-look-density',l.density,[['compact','kxLookCompact'],['normal','kxLookNormal'],['comfortable','kxLookComfortable']]));
 }
 function motionSection(){
  const x=ensure();
  return group('kxStudioMotion',toggle('reducedMotion','kxReducedMotion',x.reducedMotion)+toggle('showHints','kxShowHints',x.showHints!==false));
 }
 function bookmarkBarSection(){return group('kxBookmarkBarName',toggle('bookmarkBarVisible','kxBookmarkBarShow',ensure().bookmarkBarVisible))}
 // Card look: the style every Home card shares, its veil.
 function cardLook(){
  const c=p().home.cards;
  const samples={dark:'rgba(9,12,16,.55)',light:'rgba(255,255,255,.6)',solid:'var(--surface)',solidDark:'#14181c'};
  const modes='<div class="kx-card-modes">'+[['dark','hbCardDark'],['light','hbCardLight'],['solid','hbCardSolid'],['solidDark','hbCardSolidDark']].map(([id,label])=>
   '<button type="button" data-hb-card-style="'+id+'" class="kx-card-mode '+(c.style===id?'selected':'')+'" aria-pressed="'+(c.style===id)+'"><span class="kx-card-sample hb-card-sample" style="background:linear-gradient(135deg,#c9a27e,#7a8fb0)"><span style="background:'+samples[id]+'"></span></span><strong>'+tr(label)+'</strong></button>').join('')+'</div>';
  const veil='<label class="kx-range"><span>'+tr('hbCardVeil')+'</span><input data-hb-card-range="veil" type="range" min="0" max="60" value="'+c.veil+'"'+(c.style==='solid'?' disabled':'')+'><output>'+c.veil+'%</output></label>';
  return group('hbCardStyle',modes+veil);
 }
 // Home card controls: each change is saved and drawn at once.
 document.addEventListener('click',e=>{
  const x=e.target.closest?.('[data-hb-card-style],[data-hb-size],[data-hb-layout-reset]');if(!x||!x.closest('#customizeModal'))return;
  e.preventDefault();e.stopPropagation();
  if(x.dataset.hbCardStyle){p().home.cards.style=x.dataset.hbCardStyle;save();refresh();openCustomize('cards');return}
  if(x.dataset.hbSize){const id=x.dataset.hbCardSize,v=x.dataset.hbSize;if(id in p().home.cards.size&&window.KINAN_HOME.sizes.includes(v)){p().home.cards.size[id]=v;
   // A choice made now is measured afresh: the «too tall for this window» note from an earlier draw is dropped.
   for(const c of document.querySelectorAll('#homeView .hb-card[data-squeezed]'))delete c.dataset.squeezed;
   save();refresh();openCustomize(custom)}return}
  p().home.layout=window.KINAN_HOME.defaultLayout();save();refresh();h.notify('hbLayoutRestored');
 },true);
 // A card shown again goes back to its default place, wherever it was dragged before it was hidden. The other cards, the
 // search and the shortcuts keep theirs: only this card's saved place and slot are dropped.
 const CARD_OF_SECTION={league:'sports',weather:'weather',daily:'daily',wallpaperPreview:'wallpaper'};
 function restoreCardPlace(section,on){
  const card=CARD_OF_SECTION[section],home=p().home;if(!on||!card)return;
  const positions={...home.positions};delete positions[card];home.positions=positions;
  const layout=window.KINAN_HOME.slots.reduce((out,slot)=>({...out,[slot]:(home.layout[slot]||[]).filter(id=>id!==card)}),{});
  home.layout=window.KINAN_HOME.normalizeLayout(layout);
 }
 document.addEventListener('change',e=>{
  const x=e.target;if(!x.closest?.('#customizeModal'))return;
  if(!x.dataset.hbVisible)return;
  const id=x.dataset.hbVisible,on=x.checked,home=p().home;
  if(id==='search')home.searchVisible=on;
  else if(id==='shortcuts'){home.sections.sites=on;home.sections.apps=on}
  else if(id in home.sections){if(!home.sections[id])restoreCardPlace(id,on);home.sections[id]=on}
  save();refresh();
  // My shortcuts and its two switches follow each other: draw the page again (it keeps its scroll and focus).
  if(['shortcuts','sites','apps'].includes(id))openCustomize(custom);
 },true);
 document.addEventListener('input',e=>{
  const x=e.target;if(x.dataset?.hbCardRange!=='veil')return;
  const v=Number(x.value);p().home.cards.veil=v;
  const output=x.parentElement.querySelector('output');if(output)output.textContent=v+'%';
  save();window.KINAN_HOME_BOARD_LIVE?.applyLook();
 },true);
