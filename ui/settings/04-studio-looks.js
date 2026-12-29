 const MODE_CHECK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
 const THEME_CHOICES=[['soft','kxThemeLight'],['midnight','kxThemeDark'],['system','kxThemeSystem']];
 // Mode glyphs, drawn for the tiles: a sun with eight short rays, a crescent with one star, a monitor split light/dark.
 const MODE_GLYPH={
  soft:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity=".18"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/></svg>',
  midnight:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2z" fill="currentColor" fill-opacity=".18"/><path d="M17.5 3.5v3M16 5h3" stroke-width="1.4"/></svg>',
  system:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="2.5"/><path d="M8.5 20h7M12 16.5V20"/><path d="M12 4.5v12h6.5a2.5 2.5 0 0 0 2.5-2.5V7a2.5 2.5 0 0 0-2.5-2.5z" fill="currentColor" fill-opacity=".3" stroke="none"/></svg>'};
 function modeTiles(current,setup=false){
  return '<div class="kx-mode-tiles" role="radiogroup" aria-label="'+tr('kxThemeTitle')+'">'+THEME_CHOICES.map(([id,label])=>{const on=current===id;
   const binding=setup?'data-ks-k="mode" data-ks-v':'data-kx-theme';
   return '<button type="button" role="radio" '+binding+'="'+id+'" aria-checked="'+on+'" class="kx-mode-tile'+(on?' selected':'')+'">'+
    '<span class="kx-mode-art" data-mode-art="'+id+'" aria-hidden="true"><i class="ma-tabs"><b></b></i><i class="ma-bar"></i><i class="ma-page"><b></b><b></b></i></span>'+
    '<span class="kx-mode-name"><span class="kx-mode-glyph" aria-hidden="true">'+MODE_GLYPH[id]+'</span>'+(on?'<span class="kx-mode-check">'+MODE_CHECK+'</span>':'')+tr(label)+'</span></button>'}).join('')+'</div>';
 }
 function modesSection(){
  const current=p().theme,l=ensure().look;
  const tiles=modeTiles(current);
  const tone=dependents('darkTone',current!=='soft',segmented('kxDarkTone','data-kx-look-dark-tone',l.darkTone,[['standard','kxDarkToneStandard'],['dim','kxDarkToneDim'],['gray','kxDarkToneGray']]));
  return group('kxThemeTitle',tiles+tone);
 }
 // The customization panel and Settings - Appearance mount the same sections over the same preferences, so a
 // change made on either shows on both. Redraw the one that is actually open; opening the other would be a jump
 // the person did not ask for.
 // Design v2 «Flow»: one indicator per navigation (Settings, Customize) under the selected item. It takes the content
 // panel's fill and joins the panel with concave corners (design-settings.css), glides to a newly chosen item with a
 // short stretch, and starts from where it was when its navigation is drawn again (Customize redraws on every choice).
 const flowAt={};
 function placeFlow(nav,key){
  if(!nav)return;
  let bar=nav.querySelector(':scope>.kx-flow');
  const item=nav.querySelector('.selected:not([hidden])');
  if(!item||!item.offsetHeight){if(bar)bar.hidden=true;delete flowAt[key];return}
  if(!bar){bar=document.createElement('span');bar.className='kx-flow';bar.setAttribute('aria-hidden','true');nav.prepend(bar)}
  bar.hidden=false;
  // The item may sit in a positioned group: add the offsets up to the navigation (rects would carry the opening scale).
  let y=0;for(let n=item;n&&n!==nav;n=n.offsetParent)y+=n.offsetTop;
  const height=item.offsetHeight,last=flowAt[key];
  const set=(top,h)=>{bar.style.translate='0 '+top+'px';bar.style.height=h+'px'};
  if(last&&!bar.kxPlaced){bar.classList.add('kx-flow-still');set(last.y,last.h);void bar.offsetHeight;bar.classList.remove('kx-flow-still')}
  set(y,height);bar.kxPlaced=true;flowAt[key]={y,h:height};
  if(last&&last.y!==y){bar.classList.remove('kx-flow-move');void bar.offsetWidth;bar.classList.add('kx-flow-move');dropOnEnd(bar,'kx-flow-move')}
 }
 // The motion classes leave as soon as they have played: a class left behind replays its animation whenever the shell
 // lifts body.kx-theme-switching (animation:none) again, which read as the content shaking 300ms after every choice.
 function dropOnEnd(el,name){
  const done=e=>{if(e&&e.target!==el)return;el.removeEventListener('animationend',done);el.removeEventListener('animationcancel',done);el.classList.remove(name)};
  el.addEventListener('animationend',done);el.addEventListener('animationcancel',done);
 }
 // A newly opened section slides in 6px from the navigation side (design-settings.css).
 function flowEnter(el){el.classList.remove('kx-flow-enter');void el.offsetWidth;el.classList.add('kx-flow-enter');dropOnEnd(el,'kx-flow-enter')}
 function redrawLook(page){
  if(studioRoot())openCustomize(page);
  else if($('settingsView')&&!$('settingsView').hidden)drawSettings();
 }
 // Settings - Appearance carries the whole set, so the panel is a shortcut and never the only way in.
 function appearanceSettings(){
  // Settings keeps one entry for Appearance: the shortcut to the appearance window, where every control lives.
  // The card with the shortcut stays as it was (sami, 2026-11-13); the options below it are new.
  const x=ensure();
  const mode=segmented('kxModeTitle','data-kx-theme',p().theme,THEME_CHOICES);
  const shortcut=h.shortcutText('commandBar');
  // Nothing folds (sami's review, 2026-11-13): the window shortcut, the mode, Say it and KINAN does it; then every tab
  // option under it (sami, 2026-11-21): behaviour, vertical tabs, and a row to the tab look in the Appearance window.
  return group('kxAppearance',linkRow('kxCustomization','kxAppearanceNote','customize','kxOpenWindow')+
   mode+
   linkRow('kxStudioMotion','kxStudioMotionNote','customize-motion','kxOpenWindow')+
   toggle('commandBarEnabled','kxCommandBarEnabled',x.commandBarEnabled!==false,'commandBar')+
   dependents('commandBar',x.commandBarEnabled!==false,toggle('commandSuggestions','kxCommandSuggestions',x.commandSuggestions!==false)+
   '<div class="kx-folder-row"><span>'+tr('kxCommandBarShortcut')+'</span><kbd dir="ltr">'+esc(shortcut||'—')+'</kbd>'+
   '<button type="button" data-kx-action="open-shortcuts">'+tr('kxChangeShortcut')+'</button></div>')+
   // The tab options live in the appearance window's Interface › Tabs (sami, 2026-11-25); this row opens them there.
   linkRow('kxTabsTitle','kxTabsNote','customize-tabs','kxOpenWindow'));
 }
 // Tabs: behaviour, then Chrome's «Tab position» (actions tabs-top / tabs-side update the page in place) and the vertical list.
 function tabSettings(){
  const x=ensure();
  return group('kxTabBehavior',toggle('tabSearchButton','kxTabSearchButton',x.tabSearchButton!==false)+toggle('tabHoverPreview','kxTabHoverPreview',x.tabHoverPreview===true,'tabPreview')+
    dependents('tabPreview',x.tabHoverPreview===true,toggle('tabPreviewImages','kxTabPreviewImages',x.tabPreviewImages!==false)))+
   // Vertical tabs (not the sidebar): the same tabs in a list on the start side of the window. The position choice heads
   // this card (so it is never an empty card) and its options slide in below while the list is on.
   group('kxVerticalTabs',segmented('kxTabPosition','data-kx-action',x.verticalTabs===true?'tabs-side':'tabs-top',[['tabs-top','kxTabPositionTop'],['tabs-side','kxTabPositionSide']])+dependents('tabPosition',x.verticalTabs===true,toggle('verticalTabsIcons','kxVerticalTabsIcons',x.verticalTabsIcons===true,'verticalIcons')+
    dependents('verticalIcons',x.verticalTabsIcons===true,toggle('verticalTabsHoverExpand','kxVerticalTabsHoverExpand',x.verticalTabsHoverExpand===true))+
    toggle('verticalTabsSavedButton','kxVerticalTabsSavedButton',x.verticalTabsSavedButton!==false)));
 }
 // My themes: the current look saved under a name, the saved list, and theme pack import/export.
 const SAVED_THEMES_MAX=12;
 function savedThemeOf(value){
  if(!value||typeof value!=='object')return null;
  const name=window.KINAN_THEME.cleanLabel(value.name);if(!name)return null;
  const w=value.wallpaper&&typeof value.wallpaper==='object'?value.wallpaper:{},n=window.KINAN_HOME_APPEARANCE.normalize(w);
  return{id:/^[a-z0-9-]{1,40}$/.test(value.id||'')?value.id:'t'+Math.random().toString(36).slice(2,10),name,
   theme:window.KINAN_THEME.normalizeTheme(value.theme),look:window.KINAN_THEME.normalizeLook(value.look),
   cardMode:['floating','solid'].includes(value.cardMode)?value.cardMode:'solid',
   // Only the plain wallpapers travel with a theme (the default art or a colour): a personal image or a folder stays where it is.
   wallpaper:{mode:n.mode==='color'?'color':'gradient',color:n.color,colorSource:n.colorSource}};
 }
 function studioSection(){
  const list=ensure().savedThemes;
  const rows=list.length?'<div class="kx-saved-themes">'+list.map(item=>'<div class="kx-saved-theme"><span class="kx-saved-theme-dot" style="--swatch:'+esc(window.KINAN_THEME.colorsOf(item.look).accent)+'"></span><bdi>'+esc(item.name)+'</bdi>'+
   '<button type="button" class="kx-action" data-kx-action="studio-apply" data-kx-studio="'+esc(item.id)+'"><span>'+tr('kxStudioApply')+'</span></button>'+
   '<button type="button" class="kx-action" data-kx-action="studio-delete" data-kx-studio="'+esc(item.id)+'"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('trash')+'</span><span>'+tr('kxStudioDelete')+'</span></button></div>').join('')+'</div>':'<p class="kx-note">'+tr('kxStudioEmpty')+'</p>';
  return group('kxStudioSaveTitle','<div class="kx-studio-save"><label class="kx-select"><span>'+tr('kxStudioName')+'</span><input id="kxStudioName" maxlength="64" autocomplete="off" spellcheck="false"></label>'+
   '<button type="button" class="kx-action" data-kx-action="theme-save"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('save')+'</span><span>'+tr('kxStudioSave')+'</span></button></div>')+
   group('kxStudioMine',rows)+themeStudio();
 }
 // Reset: one bordered button that asks for a second press before the look returns to its defaults.
 function resetSection(){
  return dangerCard(dangerRow('kxResetAppearance',null,'data-kx-action="reset-appearance-ask"','dangerReset'));
 }
 // Theme studio: import/export use the data-only Theme Pack model. A pack is applied through the same theme and look
 // normalisation as every built-in choice, so imported documents cannot introduce CSS, images or unknown options.
 function themeStudio(){
  const name=ensure().look.themeName;
  return group('kxStudioPacks',
   '<div class="kx-theme-studio-actions">'+
   '<button type="button" class="kx-action" data-kx-action="theme-import"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('upload')+'</span><span>'+tr('kxThemeImport')+'</span></button>'+
   '<button type="button" class="kx-action" data-kx-action="theme-export"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('download')+'</span><span>'+tr('kxThemeExport')+'</span></button>'+
   '</div>'+
   (name?'<p class="kx-note kx-theme-last">'+tr('kxThemeLastImport')+' <bdi>'+esc(name)+'</bdi></p>':''));
 }
