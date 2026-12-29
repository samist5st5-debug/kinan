 // Appearance & customization: the Customize window (#customizeModal, showDialog(...,'kinan-customize')), opened by
 // openCustomize from Home's customize button, the commands and Settings → Appearance (never a tab of its own and never
 // inside Settings). Design v2: the sections are split by what they change, in this order: Modes (brightness and
 // dark tone), Colors, Wallpaper, Fonts, then Tabs and Bars & side panel, then Home and Cards, and My themes and
 // Reset under «Advanced». [id, title, icon, group]. Old page ids (themes, presets…) stay as aliases.
 const CUSTOM_GROUPS=[['look','kxCustomGroupLook'],['shell','kxCustomGroupShell'],['home','kxCustomGroupHome']];
 // sami, 2026-11-29: two layers only (the list, then a page). «Appearance», «Tabs and bars» (and the snap layouts switch
 // right in the list), «Home page», then My themes (reset at its end). Every setting has one place.
 const CUSTOM_PAGES=[['modes','kxStudioModes','appearance','look'],['colors','kxStudioColors','customize','look'],
  ['background','kxBackgroundTitle','home-layout','look'],['layout','kxStudioType','edit','look'],
  ['corners','kxStudioCorners','crop','look'],['motion','kxStudioMotion','eye','look'],
  ['tabs','kxTabsTitle','tab-search','shell'],['sidebar','kxStudioToolbar','extensions','shell'],
  ['bookmarkbar','kxBookmarkBarName','bookmarks','shell'],['sidepanel','kxSidePanelTitle','sidebar','shell'],
  ['homesearch','kxStudioHomeSearch','search','home'],['home','hbVisible','grid','home'],['cards','hbCardStyle','appearance','home'],
  ['studio','kxThemeStudio','save','footer']];
 // A Home card's old page id opens the Cards page with that card's settings open.
 const CUSTOM_CARDS=new Set(HOME_CARDS.map(card=>card[3]).filter(Boolean));
 const CUSTOM_ALIAS={looks:'modes',appearance:'modes',theme:'modes',themes:'modes',presets:'modes','my-themes':'studio',reset:'studio',font:'layout',fonts:'layout',
  radius:'corners',density:'corners',hints:'motion',customize:'home',quick:'home',widgets:'home',daily:'day',clock:'day',search:'homesearch',shortcuts:'homesearch',
  bars:'list',interface:'list',shell:'list',toolbar:'sidebar','side-panel':'sidepanel',quicksidebar:'sidepanel'};
 // What «Default» puts back for each section, and nothing else: the look keys, the brightness, the wallpaper.
 const SECTION_RESET={modes:{theme:true,look:['darkTone']},colors:{look:['accent','customColor','customAccent','customGradient','gradientHarmony','tint','accentGradient','loadingGradient','homeGradient']},
  background:{wallpaper:true,look:['homeGradient']},layout:{look:['font','fontLocal','fontWeight','iconStroke'],prefs:{fontScale:'normal'}},
  corners:{look:['radius','density']},motion:{prefs:{reducedMotion:false,showHints:true}},
  tabs:{prefs:{tabSearchButton:true,tabHoverPreview:false,tabPreviewImages:true,verticalTabs:false,verticalTabsIcons:false,verticalTabsHoverExpand:false,verticalTabsSavedButton:true}},
  bookmarkbar:{prefs:{bookmarkBarVisible:true}},sidepanel:{prefs:{sidebarVisible:false,sidebarAutoHide:false,sidebarSide:'auto'}},
  // Toolbar: the extension icons (undefined lets ensure() put back the default icons and sides).
  sidebar:{prefs:{toolbarItems:undefined,toolbarSides:undefined}},
  // UX audit 2026-12-11 (item 7): Search and shortcuts had no «الافتراضي». It puts back the Home search box, Google and the two
  // shortcut rows (shown); the user's own sites stay.
  homesearch:{homeSearch:true}};
 const STUDIO_PREF_KEYS=[...new Set(Object.values(SECTION_RESET).flatMap(rule=>Object.keys(rule.prefs||{})))];
 let studioUndo=null;
 const studioRoot=()=>document.querySelector('#customizeModal .kx-studio');
 const studioScroll=()=>document.querySelector('#customizeModal .kx-studio-body');
 function studioSnapshot(){
  const x=ensure();
  return JSON.parse(JSON.stringify({theme:p().theme,look:x.look,wallpaper:p().wallpaper,
   prefs:Object.fromEntries(STUDIO_PREF_KEYS.map(key=>[key,x[key]]))}));
 }
 function studioRestore(snap){
  const x=ensure();
  x.look=window.KINAN_THEME.normalizeLook(snap.look);
  p().wallpaper=window.KINAN_HOME_APPEARANCE.normalize(snap.wallpaper);
  Object.assign(x,snap.prefs||{});ensure();
  if(snap.homeSearch){const home=p().home;home.searchVisible=snap.homeSearch.searchVisible;home.sections.sites=snap.homeSearch.sites;home.sections.apps=snap.homeSearch.apps;setSearchEngine(snap.homeSearch.engine)}
  setTheme(snap.theme);save();appearance();refresh();h.refreshBrowser();
  if(typeof updateInterfaceDirection==='function')updateInterfaceDirection();
 }
 // The Home search engine lives in the browser state (main process), like the engine buttons' own handler.
 function setSearchEngine(id){
  if((getBrowser().searchEngine||'google')===id)return;
  getBrowser().searchEngine=id;
  api.browserPreference('searchEngine',id).then(ok=>{if(!ok)h.notify('kxOperationFailed');h.refreshBrowser();render();if(studioRoot())openCustomize('homesearch')}).catch(()=>h.notify('kxOperationFailed'));
 }
 function resetStudioSection(id){
  const rule=SECTION_RESET[id];if(!rule)return;
  const before=studioSnapshot(),x=ensure(),fresh=window.KINAN_THEME.normalizeLook({});
  if(rule.homeSearch){
   const home=p().home;before.homeSearch={searchVisible:home.searchVisible,sites:home.sections.sites,apps:home.sections.apps,engine:getBrowser().searchEngine||'google'};
   home.searchVisible=true;home.sections.sites=true;home.sections.apps=true;setSearchEngine('google');
  }
  for(const key of rule.look||[])x.look[key]=fresh[key];
  x.look=window.KINAN_THEME.normalizeLook(x.look);
  if(rule.wallpaper)p().wallpaper=window.KINAN_HOME_APPEARANCE.normalize({});
  Object.assign(x,rule.prefs||{});ensure();
  studioUndo={section:id,snap:before};
  if(rule.theme)setTheme('soft');
  save();appearance();refresh();h.refreshBrowser();
  if(rule.prefs&&typeof updateInterfaceDirection==='function')updateInterfaceDirection();
  openCustomize(id);h.notify('kxStudioSectionResetDone');
  document.querySelector('#customizeModal [data-kx-studio-undo]')?.focus({preventScroll:true});
 }
 // Zen-style drill-down: the panel opens on the list of sections (each with an arrow); a section opens in the same panel
 // and its back arrow returns to the list. zen-sheet.css shows one of the two by [data-kx-view].
 let studioView='page';
 // Back returns to the list of pages.
 function studioBack(){
  studioView='list';drawStudio();
  document.querySelector('#customizeModal .kx-studio-nav [aria-current="page"]')?.focus({preventScroll:true});
 }
 document.addEventListener('click',e=>{
  if(!e.target.closest?.('[data-kx-studio-back]'))return;
  e.preventDefault();e.stopPropagation();studioBack();
 },true);
 // A card row (or its arrow) opens that card's settings under the list, and a second press closes them; its switch stays a switch.
 document.addEventListener('click',e=>{
  const x=e.target.closest?.('#customizeModal [data-kx-sub]');if(!x)return;
  e.preventDefault();e.stopPropagation();const card=x.dataset.kxSub;
  if(openCard===card){openCard='';openCustomize('home')}else openCustomize(card);
  const row=document.querySelector('#customizeModal button.kx-home-open[data-kx-sub="'+card+'"]');row?.focus({preventScroll:true});
  if(openCard)row?.scrollIntoView({block:'nearest'});
 },true);
 document.addEventListener('click',e=>{
  const reset=e.target.closest?.('[data-kx-studio-default]'),undo=e.target.closest?.('[data-kx-studio-undo]');
  if(!reset&&!undo)return;
  e.preventDefault();e.stopPropagation();
  if(reset)return resetStudioSection(reset.dataset.kxStudioDefault);
  if(!studioUndo)return;
  const {section:id,snap}=studioUndo;studioUndo=null;studioRestore(snap);openCustomize(id);h.notify('kxStudioUndone');
  document.querySelector('#customizeModal [data-kx-studio-default]')?.focus({preventScroll:true});
 },true);
 // The section list moves with the arrow keys (up/down, Home/End), the same in Arabic and English.
 document.addEventListener('keydown',e=>{
  const item=e.target instanceof Element?e.target.closest('#customizeModal .kx-studio-nav [data-kx-custom]'):null;
  if(!item||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  e.preventDefault();
  const items=[...document.querySelectorAll('#customizeModal .kx-studio-nav [data-kx-custom]')],at=items.indexOf(item);
  const next=e.key==='Home'?0:e.key==='End'?items.length-1:(at+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;
  // In the list view the arrows only move focus (Enter or a click drills in); every row is tabbable there.
  items[next].focus({preventScroll:true});
 });
 // Escape inside an open section goes back to the list before it closes the sheet.
 document.addEventListener('keydown',e=>{
  // Focus may have fallen to the body (a choice redraws its card and the pressed control leaves the DOM): the open
  // Customize window still owns this Esc (Windows feedback bug 8).
  if(e.key!=='Escape'||studioView!=='page')return;
  // Only while the window is really open (owner 2026-12-06): #customizeModal is an always-present portal (it has client
  // rects when empty) and studioView keeps 'page' after the window closes, so this test used to pass on Home or under any
  // popup, and studioBack() then DREW the window: Escape opened Customize. A layer above the window (a confirm question,
  // the open font list) closes first through its own handler.
  const modal=document.getElementById('customizeModal');
  if(!studioRoot()||(typeof activeModal!=='undefined'&&activeModal!=='kinan-customize'))return;
  if(document.getElementById('confirmRoot')?.firstChild||modal.querySelector('[data-kx-font-pick] [data-kx-font-panel]:not([hidden])'))return;
  const t=e.target;if(!(modal.contains(t)||t===document.body||t===document.documentElement))return;
  e.preventDefault();e.stopImmediatePropagation();studioBack();
 },true);
 // Each section's cards: the essentials open, the rest folded under their own heading («more»).
 function studioCards(id){
  return {modes:modesSection,colors:colorsSection,background:wallpaperGroups,layout:layoutSection,corners:cornersSection,motion:motionSection,
   tabs:tabSettings,sidebar:sidebarSettings,bookmarkbar:bookmarkBarSection,sidepanel:sidePanelSettings,
   homesearch:homeSearchAndShortcuts,home:homeCards,cards:cardLook,studio:()=>studioSection()+resetSection()}[id]();
 }
 // The cards with titles and controls only (no subtitle, note or tip; see studioDraw).
 // A card named like its page has no heading of its own (the page title names it, as on an add-on's page).
 function studioCardsBare(id,titleKey){studioDraw=true;studioTitleKey=titleKey||'';try{return studioCards(id)}finally{studioDraw=false;studioTitleKey=''}}
 // Redrawing the open window patches the nodes that changed instead of replacing the whole window: pictures, switches and
 // the scroll stay where they are, so a choice never flickers (sami, 2026-11-25). Nodes are matched by position and tag;
 // the Flow indicator placeFlow adds is not in the markup and is kept, and so is the highlight pill of the motion system (a
 // .km-hl child): counted as a row, it shifted every row onto its neighbour's node. The window's highlight hosts are marked
 // again after each patch (KinanMotion.adopt): the patch strips the marks the markup does not carry, and a node it reuses
 // for another card must not keep the old card's mark (2026-12-22: lists lost their hover glide and choice cards their
 // kept chosen look after the first pick or page change).
 function morphNode(from,to){
  for(const a of [...from.attributes])if(!to.hasAttribute(a.name))from.removeAttribute(a.name);
  for(const a of [...to.attributes])if(from.getAttribute(a.name)!==a.value)from.setAttribute(a.name,a.value);
  morphChildren(from,to);
  if(from.tagName==='INPUT'){
   if(from.type==='checkbox'||from.type==='radio')from.checked=to.hasAttribute('checked');
   else if(from!==document.activeElement)from.value=to.getAttribute('value')??'';
  }else if(from.tagName==='SELECT'){const at=[...to.options].findIndex(o=>o.hasAttribute('selected'));from.selectedIndex=Math.max(0,at)}
 }
 function morphChildren(from,to){
  const old=[...from.childNodes].filter(n=>!n.classList?.contains('kx-flow')&&!n.classList?.contains('km-hl')),next=[...to.childNodes];
  next.forEach((n,i)=>{
   const o=old[i];
   if(!o)return from.appendChild(n);
   if(o.nodeType!==n.nodeType||o.nodeName!==n.nodeName)return from.replaceChild(n,o);
   if(o.nodeType===1)morphNode(o,n);else if(o.nodeValue!==n.nodeValue)o.nodeValue=n.nodeValue;
  });
  for(const o of old.slice(next.length))o.remove();
 }
 // The list rows say what each section holds now (sami, 2026-11-25, after the appearance mockup): a line with the current
 // value, and a small picture where one helps (the wallpaper, the colour, the font, the card look).
 function studioSummary(id){
  const x=ensure(),l=x.look,home=p().home,d=home.sections,of=(a,b)=>esc(t('kxShownOf').replace('{a}',a).replace('{b}',b));
  if(id==='modes')return tr((THEME_CHOICES.find(([key])=>key===p().theme)||THEME_CHOICES[0])[1]);
  if(id==='colors')return tr('kxLookAccent_'+l.accent)+' · '+tr({none:'kxTintNone',soft:'kxTintSoft',medium:'kxTintMedium',strong:'kxTintStrong'}[l.tint]||'kxTintNone');
  if(id==='background'){const w=p().wallpaper;return tr({gradient:'kxWallGradient',color:'kxWallMute',folder:'kxWallFolder',gallery:'hxOnlineGallery',online:'hxOnlineGallery',image:'hxYourImage'}[w.mode]||'kxWallAuto')}
  if(id==='layout')return l.font==='local'&&l.fontLocal?esc(l.fontLocal):tr('kxLookFont'+(l.font==='plex'?'Plex':l.font.charAt(0).toUpperCase()+l.font.slice(1)));
  if(id==='corners')return tr({sharp:'kxLookSharp',soft:'kxLookSoft',round:'kxLookRound'}[l.radius]||'kxLookSoft')+' · '+tr({compact:'kxLookCompact',normal:'kxLookNormal',comfortable:'kxLookComfortable'}[l.density]||'kxLookNormal');
  if(id==='motion')return tr(x.reducedMotion?'kxMotionReduced':'kxMotionFull')+' · '+tr(x.showHints===false?'kxHintsOff':'kxHintsOn');
  if(id==='tabs')return tr(x.verticalTabs===true?'kxTabPositionSide':'kxTabPositionTop');
  if(id==='sidebar')return esc(t('kxIconsOnBar').replace('{n}',x.toolbarItems.filter(item=>x.toolbarSides[item]!=='pack').length));
  if(id==='bookmarkbar')return tr(x.bookmarkBarVisible?'kxStateShown':'kxStateHidden');
  if(id==='sidepanel')return tr(!x.sidebarVisible?'kxSidePanelHidden':x.sidebarAutoHide?'kxSidePanelHover':'kxSidePanelAlways');
  if(id==='snap')return tr(x.snapLayoutsHover?'kxStateOn':'kxStateOff');
  if(id==='homesearch'){const engine={google:'Google',brave:'Brave Search',duckduckgo:'DuckDuckGo',bing:'Bing',startpage:'Startpage',qwant:'Qwant'}[getBrowser().searchEngine||'google']||'Google';
   return '<bdi>'+esc(engine)+'</bdi> · '+tr(d.sites||d.apps?'kxShortcutsShown':'kxShortcutsHidden')}
  if(id==='home')return of(HOME_CARDS.filter(card=>cardShownOnHome(card[0])).length,HOME_CARDS.length);
  if(id==='cards')return tr({dark:'hbCardDark',light:'hbCardLight',solid:'hbCardSolid',solidDark:'hbCardSolidDark'}[home.cards.style]||'hbCardDark');
  if(id==='studio')return x.savedThemes.length?esc(t('kxSavedThemesCount').replace('{n}',x.savedThemes.length)):tr('kxNoThemesYet');
  return '';
 }
 function studioThumb(id){
  const l=ensure().look;
  if(id==='colors'){const c=window.KINAN_THEME.colorsOf(l);return '<span class="kx-thumb-dot" style="background:linear-gradient(135deg,'+esc(c.seed)+','+esc(c.accent)+')"></span>'}
  // The picture Home shows: its background layer, whose ::before paints the wallpaper (the element itself only when an image is set).
  if(id==='background'){const bg=document.querySelector('#homeView .background');let cs=bg?getComputedStyle(bg):null;
   if(bg&&(!cs||cs.backgroundImage==='none'))cs=getComputedStyle(bg,'::before');
   return '<span class="kx-thumb-wall" style="background-color:'+esc(cs?.backgroundColor||'transparent')+';background-image:'+esc(cs?.backgroundImage||'none').replace(/&quot;/g,"'")+'"></span>'}
  if(id==='layout')return '<span class="kx-thumb-font" aria-hidden="true">أب Aa</span>';
  if(id==='cards'){const fill={dark:'rgba(9,12,16,.6)',light:'rgba(255,255,255,.75)',solid:'var(--surface)',solidDark:'#14181c'}[p().home.cards.style]||'rgba(9,12,16,.6)';
   return '<span class="kx-thumb-cards"><i style="background:'+fill+'"></i></span>'}
  return '';
 }
 // Words each section answers to in the list search (labels drawn on its page and its pages under it).
 const STUDIO_WORDS={modes:['kxThemeTitle','kxThemeLight','kxThemeDark','kxThemeSystem','kxDarkTone'],colors:['kxColorsSuggested','kxColorTint','kxGradientsTitle','kxGradAccent','kxGradLoading','kxGradPicker','kxLookAccent_custom'],
  background:['kxHomeColor','kxWallpapers','kxWallGradient','kxWallMute','kxWallFolder','hxOnlineGallery','hxYourImage','hxDimming','wallBlur'],layout:['kxLookFont','kxFontWeight','kxIconStroke','kxAccessibilityScale','kxLookFontLocal'],
  corners:['kxLookRadius','kxLookDensity'],motion:['kxReducedMotion','kxShowHints'],
  tabs:['kxTabBehavior','kxVerticalTabs','kxTabPosition','kxTabSearchButton','kxTabHoverPreview'],sidebar:['kxIconsTitle','kxToolbarBookmarksOpen','kxIconsPack'],bookmarkbar:['kxBookmarkBarShow'],sidepanel:['kxSidePanelShow','kxSidePanelPosition'],snap:['snapLayoutsTitle'],
  homesearch:['kxSearch','kxSearchOnHome','hbShortcuts','sites','apps'],home:['hbDailyCard','weather','kxPlaceMode','knTitle','hbSportsCard','hbWallCardName','kxPrayerShort'],cards:['hbCardStyle','hbCardVeil'],
  studio:['kxStudioSaveTitle','kxStudioPacks','kxThemeImport','kxThemeExport','kxResetTitle','kxResetAppearance']};
 let studioQuery='';
 function filterStudioList(){
  const nav=document.querySelector('#customizeModal .kx-studio-nav');if(!nav)return;
  const q=normalizeSettingsSearch(studioQuery);let shown=0;
  for(const row of nav.querySelectorAll('[data-kx-custom],[data-kx-custom-switch]')){
   const words=[row.textContent,...(STUDIO_WORDS[row.dataset.kxCustom||row.dataset.kxCustomSwitch]||[]).map(k=>t(k))].map(normalizeSettingsSearch).join(' ');
   row.hidden=!!q&&!words.includes(q);if(!row.hidden)shown++;
  }
  for(const block of nav.querySelectorAll('.kx-custom-group,.kx-custom-footer'))block.hidden=!block.querySelector('[data-kx-custom]:not([hidden]),[data-kx-custom-switch]:not([hidden])');
  const empty=nav.querySelector('.kx-custom-empty');if(empty)empty.hidden=!q||shown>0;
 }
 document.addEventListener('input',e=>{if(!e.target.matches?.('#customizeModal [data-kx-studio-search]'))return;studioQuery=e.target.value;filterStudioList()});
 document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||!e.target.matches?.('#customizeModal [data-kx-studio-search]'))return;
  e.preventDefault();document.querySelector('#customizeModal .kx-studio-nav [data-kx-custom]:not([hidden])')?.click();
 });
 function drawStudio(){
  const page=CUSTOM_PAGES.find(x=>x[0]===custom)||CUSTOM_PAGES[0],current=custom;
  const item=([id,label,icon])=>{const summary=studioSummary(id),thumb=studioThumb(id);
   return '<button type="button" data-kx-custom="'+id+'" aria-current="'+(id===current?'page':'false')+'" class="'+(id===current?'selected':'')+'"'+'>'+
   '<span class="kx-custom-nav-icon">'+KinanIcons.svg(icon)+'</span><span class="kx-custom-row-text"><span>'+tr(label)+'</span>'+(summary?'<small>'+summary+'</small>':'')+'</span>'+
   (thumb?'<span class="kx-custom-thumb" aria-hidden="true">'+thumb+'</span>':'')+'</button>'};
  // Snap layouts is one choice: its switch sits in the list itself, with no page to open.
  const snapRow='<label class="kx-custom-switch-row" data-kx-custom-switch="snap"><span class="kx-custom-nav-icon">'+KinanIcons.svg('grid')+'</span><span class="kx-custom-row-text"><span>'+tr('snapLayoutsTitle')+'</span><small>'+studioSummary('snap')+'</small></span><span class="kx-toggle"><input type="checkbox" role="switch" data-kx-pref="snapLayoutsHover"'+(ensure().snapLayoutsHover?' checked':'')+' aria-label="'+tr('snapLayoutsTitle')+'"></span></label>';
  const nav=CUSTOM_GROUPS.map(([gid,label])=>'<div class="kx-custom-group" role="group" aria-labelledby="kxStudioGroup_'+gid+'"><div class="kx-custom-heading" id="kxStudioGroup_'+gid+'">'+tr(label)+'</div><div class="kx-custom-card">'+
   CUSTOM_PAGES.filter(x=>x[3]===gid).map(item).join('')+(gid==='shell'?snapRow:'')+'</div></div>').join('')+
   '<div class="kx-custom-footer" role="group" aria-label="'+tr('kxThemeStudio')+'"><div class="kx-custom-card">'+CUSTOM_PAGES.filter(x=>x[3]==='footer').map(item).join('')+'</div></div>';
  const undo=studioUndo&&studioUndo.section===custom;
  const action=SECTION_RESET[custom]?(undo?'<button type="button" class="kx-action kx-studio-reset" data-kx-studio-undo><span class="kx-action-icon" aria-hidden="true">'+(getLocale()==='en'?KinanIcons.svg('arrow-left'):KinanIcons.svg('arrow-right'))+'</span><span>'+tr('kxStudioSectionUndo')+'</span></button>':
   '<button type="button" class="kx-action kx-studio-reset" data-kx-studio-default="'+custom+'" title="'+tr('kxStudioSectionDefaultTip')+'"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('reset')+'</span><span>'+tr('kxStudioSectionDefault')+'</span></button>'):'';
  const html='<div class="kx-customizer kx-studio" data-kx-view="'+studioView+'" data-kx-studio-page="'+custom+'">'+
   '<nav class="kx-studio-nav" aria-label="'+tr('kxCustomization')+'"><div class="kx-custom-title"><span>'+tr('kxCustomization')+'</span><button data-close-dialog type="button" class="kx-custom-close" aria-label="'+tr('close')+'">'+KinanIcons.svg('close')+'</button></div>'+
   '<label class="kx-custom-search">'+KinanIcons.svg('search')+'<input type="search" data-kx-studio-search value="'+esc(studioQuery)+'" placeholder="'+tr('kxCustomSearch')+'" aria-label="'+tr('kxCustomSearch')+'" autocomplete="off" spellcheck="false"></label>'+
   nav+'<p class="kx-custom-empty" hidden>'+tr('kxCustomNoResults')+'</p></nav>'+
   '<section class="kx-custom-content kx-studio-main"><header class="kx-studio-head"><button type="button" class="kx-studio-back" data-kx-studio-back aria-label="'+tr('back')+'">'+KinanIcons.svg('chevron-right')+'</button><h2><small class="kx-crumb">'+tr('kxCustomization')+'</small>'+tr(page[1])+'</h2>'+action+
   '<button data-close-dialog type="button" class="kx-custom-close" aria-label="'+tr('close')+'">'+KinanIcons.svg('close')+'</button></header>'+
   '<div class="kx-studio-body"><div class="kx-custom-scroll kx-studio-cards">'+studioCardsBare(custom,page[1])+'</div></div></section></div>';
  const root=studioRoot();
  if(root){morphNode(root,document.createRange().createContextualFragment(html).firstElementChild);window.KinanMotion?.adopt?.(root)}
  else showDialog(html,'kinan-customize');
  const cards=document.querySelector('#customizeModal .kx-studio-cards');
  attachHints(cards);
  // Only the cards marked collapsible fold («more»); their state is kept per card.
  foldGroups('custom-'+custom,cards,false,true);
  queueDependents();
  placeFlow(document.querySelector('#customizeModal .kx-studio-nav'),'custom');
  filterStudioList();
 }
 function openCustomize(...args){
  let which=args[0]||'modes';
  // «list» is the window's main page: the list of sections, none of them opened.
  const toList=which==='list';
  which=CUSTOM_ALIAS[which]||which;
  // A card's id means the Cards page with that card open. Moving to another page closes it.
  const card=CUSTOM_CARDS.has(which)?which:'';
  const next=card?'home':CUSTOM_PAGES.some(([id])=>id===which)?which:'modes';
  const open=!!studioRoot();
  const same=open&&custom===next;
  if(card)openCard=card;else if(!same)openCard='';
  studioView=toList||args[0]&&CUSTOM_ALIAS[args[0]]==='list'?'list':'page'; // otherwise it opens on a section (Modes by default); the back arrow reaches the list
  // Choosing an option redraws this window. Redrawing the section already shown keeps the scroll position and the
  // focused control; another section starts at its top.
  const top=same?studioScroll()?.scrollTop||0:0;
  const focus=same&&document.activeElement instanceof HTMLElement&&studioRoot().contains(document.activeElement)?Array.from(document.activeElement.attributes).find(a=>/^data-(kx|home|wall|hb)/.test(a.name)&&!/^data-kx-fold/.test(a.name)):null;
  if(!same&&studioUndo&&studioUndo.section!==next)studioUndo=null;
  if(next==='background'&&!same)void loadFolderInfo(true);
  if(!open&&localFontState==='idle'&&typeof window.queryLocalFonts==='function')setTimeout(()=>{if(localFontState==='idle')void loadLocalFonts(true)},400);
  custom=next;
  // Redrawing the open window is not opening it: no fade or scale replays, so a choice never makes it jump or flash.
  // Another section is not a redraw: its content slide and the indicator's glide play now, never 300ms later.
  if(same){document.body.classList.add('kx-theme-switching');clearTimeout(openCustomize.timer);openCustomize.timer=setTimeout(()=>document.body.classList.remove('kx-theme-switching'),300)}
  drawStudio();
  const scroll=studioScroll();
  if(scroll&&!same){scroll.scrollTop=0;flowEnter(scroll);if(card)scroll.querySelector('button.kx-home-open[aria-expanded="true"]')?.scrollIntoView({block:'start'})}
  if(scroll&&same){scroll.scrollTop=top;requestAnimationFrame(()=>{if(scroll.isConnected&&Math.abs(scroll.scrollTop-top)>1)scroll.scrollTop=top})}
  // UI audit B6: opening the window puts focus on its first control (focus-return.js); a redraw keeps the section's place.
  if(toList)(open?studioRoot().querySelector('.kx-studio-nav [aria-current="page"]'):KinanFocus.first(studioRoot().closest('.modal')||studioRoot()))?.focus({preventScroll:true});
  if(focus){const again=[...studioRoot().querySelectorAll('button,input,select,[data-kx-grad-field]')].find(el=>el.getAttribute(focus.name)===focus.value);again?.focus({preventScroll:true})}
 }
