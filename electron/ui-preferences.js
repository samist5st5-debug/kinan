'use strict';
// Visual metadata only, plus the version the first-run setup was last shown for and the automatic-update switch. Images, URLs, tasks and app paths stay out of IPC.
const HOME=require('../ui/home-preferences.js');
const KINAN_WIDGETS=require('../ui/widget-preferences.js');
const THEME=require('../ui/theme-preferences.js');
// The side names a profile may hold.
const TOOLBAR_SIDES={nav:'nav',menu:'menu',pack:'pack',right:'nav',left:'menu'};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
// A value this version does not know (a toolbar icon, a side, a theme, a look option saved by a newer or older KINAN)
// is kept as it was when it is a short plain name, so going back and forth between versions never resets it; every
// reader (THEME.saved, the shell's ensure()) still renders only what it knows.
const SLUG=/^[A-Za-z][\w-]{0,39}$/;
// The fields the shell mirrors here (its own names), each with a time of last change so the newest edit wins field
// by field: two windows, or a fast close before the debounced copy arrived, can no longer overwrite newer values.
const LAYOUT_FIELDS=['home','widgets','cardMode','sidebarVisible','sidebarAutoHide','sidebarSide','reducedMotion','showHints','highContrast','floatingBrowserEnabled',
 'fontScale','bookmarkBarVisible','toolbarItems','toolbarSides','look','wallpaper','savedThemes','settingsVersion','tabSearchButton','tabHoverPreview','tabPreviewImages','verticalTabs','verticalTabsIcons','verticalTabsHoverExpand','verticalTabsSavedButton'];
const STAMPED=['theme',...LAYOUT_FIELDS];
// Data only, no images: strings that are data:/blob: URLs or long are dropped, depth and size are bounded.
function plain(value,depth=0){
 if(typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)))return value;
 if(typeof value==='string')return value.length<=300&&!/^\s*(data|blob|javascript):/i.test(value)?value:undefined;
 if(depth>4)return undefined;
 if(Array.isArray(value))return value.slice(0,40).map(v=>plain(v,depth+1)).filter(v=>v!==undefined);
 if(object(value)){const out={};for(const [k,v] of Object.entries(value).slice(0,60)){if(!SLUG.test(k))continue;const c=plain(v,depth+1);if(c!==undefined)out[k]=c}return out}
 return undefined;
}
function sanitizeUiPreferences(value){
 if(!object(value))return null;
 const result={};
 if(THEME.themes.includes(value.theme)||SLUG.test(value.theme||''))result.theme=value.theme;
 if(typeof value.setupSeenVersion==='string'&&/^\d[\w.-]{0,30}$/.test(value.setupSeenVersion))result.setupSeenVersion=value.setupSeenVersion;
 if(value.upgradeNoticeSeen===true)result.upgradeNoticeSeen=true;
 if(typeof value.autoUpdate==='boolean')result.autoUpdate=value.autoUpdate;
 if(typeof value.fastDownloadEnabled==='boolean')result.fastDownloadEnabled=value.fastDownloadEnabled;
 if(typeof value.linkPrefetchEnabled==='boolean')result.linkPrefetchEnabled=value.linkPrefetchEnabled;
 const layout=value.dashboardLayout;
 if(object(layout)){
  const approved={};
  // A version-1 widgets object still names the day and weather shapes its «auto» cards had (widget-preferences.js).
  const legacyShape=object(layout.widgets)&&layout.widgets.version!==2?id=>KINAN_WIDGETS.legacyShape(layout.widgets,id):null;
  if(object(layout.home))approved.home=HOME.normalize(layout.home,legacyShape);
  else if(object(layout.daily)||typeof layout.dailyVisible==='boolean'||Array.isArray(layout.hidden))approved.home=HOME.migrate(layout).home;
  if(object(layout.widgets))approved.widgets=KINAN_WIDGETS.normalize(layout.widgets);
  // The clock and date designs (styles) are gone since 0.9.151: one design each.
  if(['floating','solid'].includes(layout.cardMode))approved.cardMode=layout.cardMode;
  if(['small','normal','large','xl'].includes(layout.fontScale))approved.fontScale=layout.fontScale;
  for(const key of ['sidebarVisible','sidebarAutoHide','reducedMotion','highContrast','floatingBrowserEnabled','tabSearchButton','tabHoverPreview','tabPreviewImages','verticalTabs','verticalTabsIcons','verticalTabsHoverExpand','verticalTabsSavedButton','showHints'])if(typeof layout[key]==='boolean')approved[key]=layout[key];
  if(typeof layout.bookmarkBarVisible==='boolean')approved.bookmarkBarVisible=layout.bookmarkBarVisible;
  // The quick sidebar's side (Customize → Side panel): 'auto' follows the language's mirror.
  if(['auto','left','right'].includes(layout.sidebarSide))approved.sidebarSide=layout.sidebarSide;
  if(object(layout.look)){
   // Known options are normalized (old colors move to the nearest new one); an option value this version does
   // not know is kept as saved instead of being reset to the default.
   const look=THEME.normalizeLook(layout.look);
   for(const [key,[values]] of Object.entries(THEME.LOOK)){const raw=layout.look[key];if(!values.includes(raw)&&!Object.hasOwn(THEME.LEGACY_ACCENT,raw)&&typeof raw==='string'&&SLUG.test(raw))look[key]=raw}
   for(const [key,raw] of Object.entries(layout.look))if(!Object.hasOwn(look,key)&&SLUG.test(key)){const c=plain(raw,3);if(c!==undefined)look[key]=c}
   approved.look=look;
  }
  if(object(layout.wallpaper)){const w=plain(layout.wallpaper,1);if(w&&Object.keys(w).length)approved.wallpaper=w}
  if(Array.isArray(layout.savedThemes))approved.savedThemes=layout.savedThemes.slice(0,12).map(t=>plain(t,1)).filter(t=>object(t));
  if(Number.isInteger(layout.settingsVersion)&&layout.settingsVersion>0&&layout.settingsVersion<1000)approved.settingsVersion=layout.settingsVersion;
  // Sides are logical since the mirror change (unreleased after 0.9.78): 'nav' (next to back/forward) and 'menu'. The physical names saved before that
  // were the Arabic layout, so 'right' is read as 'nav' and 'left' as 'menu'.
  if(layout.toolbarSides&&typeof layout.toolbarSides==='object'){const sides={};for(const [id,value] of Object.entries(layout.toolbarSides).slice(0,40)){if(!SLUG.test(id)||typeof value!=='string')continue;if(Object.hasOwn(TOOLBAR_SIDES,value))sides[id]=TOOLBAR_SIDES[value];else if(SLUG.test(value))sides[id]=value}approved.toolbarSides=sides}
  if(Array.isArray(layout.toolbarItems))approved.toolbarItems=[...new Set(layout.toolbarItems.filter(id=>typeof id==='string'&&SLUG.test(id)))].slice(0,40);
  if(Object.keys(approved).length)result.dashboardLayout=approved;
 }
 if(object(value.stamps)){const stamps={};for(const key of STAMPED){const t=value.stamps[key];if(Number.isFinite(t)&&t>0&&t<=Date.now()+60000)stamps[key]=t}if(Object.keys(stamps).length)result.stamps=stamps}
 return Object.keys(result).length?result:null;
}
// Merges an approved copy into the saved one field by field: a field is taken unless the saved field changed later.
// A field without a time (an older shell, or a field the sending window never changed) counts as time 0: it still
// replaces a saved field without a time (as before), but never one a window changed later.
function mergeUiPreferences(saved,next){
 const out={...(object(saved)?saved:{})},layout={...(object(out.dashboardLayout)?out.dashboardLayout:{})},stamps={...(object(out.stamps)?out.stamps:{})};
 const incoming=next.stamps||{};
 for(const key in stamps)if(!Number.isFinite(stamps[key])||stamps[key]>Date.now()+60000)delete stamps[key];
 const take=key=>{const t=incoming[key]||0;if((stamps[key]||0)>t)return false;if(t)stamps[key]=t;return true};
 for(const [key,value] of Object.entries(next)){
  if(key==='stamps'||key==='dashboardLayout')continue;
  if(key==='theme'){if(take('theme'))out.theme=value}else out[key]=value;
 }
 for(const [key,value] of Object.entries(next.dashboardLayout||{})){
  if(STAMPED.includes(key)){if(take(key))layout[key]=value}else layout[key]=value;
 }
 out.dashboardLayout=layout;out.stamps=stamps;
 return out;
}
function projectUiPreferences(pref){
 return sanitizeUiPreferences({theme:pref.theme,stamps:pref.fieldStamps,dashboardLayout:{...Object.fromEntries(LAYOUT_FIELDS.map(k=>[k,pref[k]])),styles:pref.styles}});

}
// Whether the first-run setup is due at this start (electron/main.js SETUP_SHOWS): never in safe mode; always with
// --kinan-setup; otherwise only in an installed build, for a new profile, and with 'every-version' also for the first
// start of a version the profile has not seen it for.
function setupDue({packaged,safeMode,preview,newProfile,mode,seen,version}){
 if(safeMode)return false;
 if(preview)return true;
 if(!packaged)return false;
 if(newProfile)return true;
 return mode==='every-version'&&String(seen||'')!==String(version||'');
}
module.exports={setupDue,sanitizeUiPreferences,mergeUiPreferences,projectUiPreferences,LAYOUT_FIELDS,STAMPED};
