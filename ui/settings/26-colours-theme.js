 // A custom color recolors the window while the picker moves; it is saved and the page redrawn when the choice is made.
 // A custom gradient recolours the window while the picker moves; it is saved (and the chips redrawn) when the choice is made.
 // The points are the whole choice: KINAN_THEME.uiColors takes the accent from the first and the buttons from all.
 // A new colour makes a generated wallpaper follow it, except under «my colour on Home»: the saved wallpaper stays as it was.
 // Since 2026-12-04 Home's theme gradient and calm colour follow a new colour by themselves (home-appearance.js): nothing to reset.
 function followPickedColour(){}
 function setCustomGradient(stops,commit){
  stops=(stops||[]).filter(x=>/^#[0-9a-f]{6}$/i.test(x)).map(x=>x.toLowerCase()).slice(0,3);if(!stops.length)return;
  const look=ensure().look,T=window.KINAN_THEME;
  look.accent='custom';
  look.customGradient=stops;look.customColor=stops[0];look.customAccent='';
  T.apply(document.body,look,document.body.classList.contains('dark'));document.body.dataset.lookAccent='custom';
  if(look.homeGradient)window.KINAN_HOME_APPEARANCE.apply(p()); // Home follows the picker while it moves
  if(!commit)return;
  followPickedColour();
  save();appearance();
  for(const chip of document.querySelectorAll('.kx-gchip[data-kx-look-accent]')){const on=chip.dataset.kxLookAccent==='custom';chip.classList.toggle('selected',on);chip.setAttribute('aria-pressed',String(on))}
  const dot=document.querySelector('.kx-gchip[data-kx-look-accent="custom"] .kx-gchip-dot');if(dot)dot.style.background=gradCss(stops);
 }
 // One application path for imports and runtime checks: validate through KINAN_THEME_PACKS, then use the same
 // setTheme/save/appearance pipeline as a hand-picked theme. Returns false instead of applying a partial document.
 function applyThemePack(pack,options={}){
  const x=ensure(),label=getLocale()==='ar'?(pack?.name?.ar||pack?.name?.en):(pack?.name?.en||pack?.name?.ar);
  const applied=window.KINAN_THEME_PACKS?.apply(pack,x.look,label);
  if(!applied){
   if(options.notify!==false)h.notify('kxThemeImportFailed');
   return false;
  }
  Object.assign(x.look,applied.look);
  // v2 packs also carry the card style.
  if(applied.cards)x.cardMode=applied.cards;
  setTheme(applied.theme);
  appearance();
  if(studioRoot())openCustomize(custom);
  else if($('settingsView')&&!$('settingsView').hidden)drawSettings();
  if(options.notify!==false)h.notify(options.format==='chrome'?'kxThemeImportedChrome':'kxThemeImported');
  return true;
 }
