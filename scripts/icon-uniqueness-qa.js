'use strict';
// One function, one icon (owner 2026-12-11). Every place a feature shows its icon — its Settings page, its settings card,
// its toolbar or address-bar button, its editor tool and cursor — uses the same icon, and two different features never
// share one (by name, or by an identical drawing under another name). The places are read from the source, so moving a
// feature to another icon is caught here. Shapes allowed to repeat: back/arrow-left, forward/arrow-right,
// star/star-filled and minus/mark-dash are the same drawing under two names; close and more may stand for several
// features. Run: node scripts/icon-uniqueness-qa.js
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const problems=[];

// The icon library: name -> line path.
const lib=read('ui/kinan-icons.js');
const DATA=Function('return '+lib.match(/var DATA = (\{[\s\S]*?\});\r?\n  function esc/)[1])();
const SAME_DRAWING=[['back','arrow-left'],['forward','arrow-right'],['star','star-filled'],['minus','mark-dash']];
const SHARED_OK=new Set(['close','more']);
const pairOk=(a,b)=>SAME_DRAWING.some(([x,y])=>(x===a&&y===b)||(x===b&&y===a));
{const byPath=new Map();
 for(const [name,icon] of Object.entries(DATA)){const key=String(icon[0]).replace(/\s+/g,' ').trim();
  const other=byPath.get(key);if(other&&!pairOk(other,name))problems.push(`icons «${other}» and «${name}» are the same drawing`);byPath.set(key,name)}}

// Where icons are named in the source.
const kx=read('ui/kinan-experience.js'),html=read('ui/index.html'),editor=read('ui/editor.js'),pdf=read('ui/pdf-editor/pdf-editor.js');
const nav=Function('return ({'+kx.match(/const navItems=\{([\s\S]*?)\n \};/)[1]+'})')();
const groups=Function('return ('+kx.match(/const GROUP_META=(\{[^\n]*\});/)[1]+')')();
const buttons={};
for(const m of html.matchAll(/<button\b([^>]*)>((?:(?!<\/button>)[\s\S])*?)<\/button>/g)){
 const id=(m[1].match(/\bid="([^"]+)"/)||[])[1],icon=(m[2].match(/data-icon="([^"]+)"/)||[])[1];if(id&&icon)buttons[id]=icon}
const shapes=Object.fromEntries([...editor.matchAll(/\{key:'([a-z]+)',icon:'([a-z0-9-]+)',label:'screenshotEditShape/g)].map(m=>[m[1],m[2]]));
const cursors=Object.fromEntries([...editor.matchAll(/if\(name==='([a-z]+)'\)return iconCursor\('([a-z0-9-]+)'/g)].map(m=>[m[1],m[2]]));
const pdfTools=Object.fromEntries([...pdf.matchAll(/\b([a-z]+):\['([a-z0-9-]+)','pdfTool[A-Za-z]+'/g)].map(m=>[m[1],m[2]]));
const where={nav:k=>nav[k]?.[1],group:k=>groups[k]?.[0],btn:k=>buttons[k],shape:k=>shapes[k],cursor:k=>cursors[k],pdfTool:k=>pdfTools[k]};

// feature -> the places it shows its icon (kind:id). Every Settings page, every settings card in GROUP_META and every
// toolbar and address-bar button belongs to one feature here, so a new one has to be placed.
const FEATURES={
 profile:['nav:profile','group:kxProfile'],accounts:['group:accountsTitle','btn:accountAdd'],
 appearance:['nav:appearance','group:kxAppearance','group:kxThemeTitle','group:kxColorTint','group:kxGradientsTitle','group:kxStudioMine','group:kxStudioPacks','group:kxWallSource','group:hbCardStyle'],
 appearanceAdjust:['group:kxLookRadius','group:kxColorsSuggested','group:kxGradPicker','group:kxWallAdjust','btn:homeCustomizeFloating'],
 font:['group:kxLookFont'],density:['group:kxLookDensity'],motion:['group:kxStudioMotion'],toolbarIcons:['group:kxIconsTitle'],homeCards:['group:kxCards'],
 shown:['group:hbVisible'],sidePanel:['group:kxSidePanelTitle'],tabs:['group:kxTabBehavior','group:kxVerticalTabs'],
 siteStyles:['nav:siteStyles','group:siteStyles','group:siteDarkTitle','btn:siteDarkButton'],textSize:['group:siteTextSizeTitle'],help:['group:siteStylesStepsTitle'],
 notes:['nav:stickyNotes','group:knTitle','btn:homeNotesFloating','btn:siteNoteButton'], // site notes and sticky notes are KINAN's notes
 siteApps:['nav:siteApps','group:siteAppsTitle'],siteAppButton:['btn:siteAppButton'],windowsApps:['group:apps'],homeSites:['group:sites','group:hbShortcuts'],
 passwords:['nav:autofill','group:vaultTitle','group:vaultNeverTitle','btn:passwordKey'],formMemory:['group:fieldMemoryTitle'],
 privacy:['nav:privacy','group:kxPrivacyForSite','group:sitePermissionsAll'],security:['group:kxSecurityTitle'],siteInfo:['btn:secure'],dns:['group:kxDnsTitle'],
 siteData:['group:kxSiteData','group:cookieManagerTitle'],
 search:['nav:search','group:kxSearch'],vpn:['nav:vpn','group:kxVpn','btn:vpn'],addons:['nav:extensions','btn:addons'],
 startup:['nav:startup','group:kxStartup'],home:['btn:home'],downloads:['nav:downloads','group:kxDownloads','btn:downloadsToolbar'],
 printing:['nav:printing','group:kxPrinting'],floating:['nav:floating','group:kxFloatingBrowser'],shortcuts:['nav:shortcuts','group:shortcutTitle'],
 language:['nav:language','group:kxLanguageTitle','group:kxTranslationTitle','btn:translateButton'],translationModels:['group:kxTrModelsTitle'],subtitles:['group:vsubTitle'],
 performance:['nav:performance','group:kxPerformance'],accessibility:['nav:accessibility','group:kxAccessibility'],defaultBrowser:['nav:default','group:kxDefaultBrowser'],
 system:['nav:system','group:kxSystem'],updates:['group:kxUpdates','group:kxUpdateFeed','btn:updateToolbar'],diagnostics:['group:diagnosticsTitle'],
 reset:['nav:reset','group:kxResetTitle','group:kxResetSettings'],backup:['nav:backup','group:backupTitle'],legal:['nav:legal'],about:['nav:about'],
 weather:['group:weather'],dailyCard:['group:hbDailyCard'],sports:['group:hbSportsCard','btn:homeSportsSettings'],saveTheme:['group:kxStudioSaveTitle'],
 bookmarksBar:['group:kxBookmarkBarName','btn:bookmarksToolbar'],bookmark:['btn:bookmark'],history:['btn:historyToolbar'],settings:['btn:settingsToolbar'],
 adBlocker:['group:adBlocker','btn:adblock'],popupBlocked:['btn:popupBlockedKey'],videoSkip:['group:videoSkipTitle','btn:videoSkip'],
 screenshot:['group:screenshotTitle','btn:screenshotToolbar'],mediaPanel:['btn:mediaPanelToolbar'],priceWatch:['group:priceWatchTitle','btn:priceWatchToolbar'],
 coupons:['btn:couponsButton'],kinanEditor:['group:pdfEditorTitle','btn:pdfEditorToolbar','btn:pdfOpenEditor'],reader:['btn:readerToggle'],
 clipboard:['btn:clipboardButton'],mainMenu:['btn:mainmenu'],privateWindow:['btn:privateToolbar'],splitView:['btn:splitToolbar'],canvas:['btn:canvasToolbar'],
 hark:['btn:harkToggle','btn:harkHome'],reload:['btn:reload'],back:['btn:back'],forward:['btn:forward'],stop:['btn:stopLoading'],more:['btn:toolbarMore'],
 // Editors: the same drawing tool keeps its icon in the picture editor, its cursor and the PDF tools.
 drawPen:['btn:captureEditorPen','cursor:pen','pdfTool:ink'],drawArrow:['btn:captureEditorArrow','shape:arrow','cursor:arrow','pdfTool:arrow'],
};
// The site app's address-bar button: the app window with «install» (app-install) or «open» (app-open, drawn by
// ui/app-site-apps.js), variants of the site-app icon kept apart from every other feature.
const VARIANTS={siteAppButton:['app-open']};

const iconOf={},placed=new Set();
for(const [feature,places] of Object.entries(FEATURES)){
 const seen=new Map();
 for(const place of places){const [kind,id]=place.split(':');const icon=where[kind]?.(id);placed.add(place);
  if(!icon){problems.push(`${feature}: ${place} not found in the source`);continue}
  if(!DATA[icon])problems.push(`${feature}: ${place} uses «${icon}», which is not in ui/kinan-icons.js`);
  seen.set(place,icon)}
 const icons=new Set(seen.values());
 if(icons.size>1)problems.push(`${feature} shows different icons: `+[...seen].map(([p,i])=>p+'='+i).join(', '));
 iconOf[feature]=[...icons][0]}
// Everything that names an icon on these surfaces is placed in a feature.
for(const id of Object.keys(nav))if(!placed.has('nav:'+id))problems.push(`Settings page «${id}» is not in FEATURES`);
for(const id of Object.keys(groups))if(!placed.has('group:'+id))problems.push(`settings card «${id}» is not in FEATURES`);
for(const m of html.matchAll(/<button\b([^>]*)>/g)){const id=(m[1].match(/\bid="([^"]+)"/)||[])[1],cls=(m[1].match(/class="([^"]+)"/)||[])[1]||'';
 if(id&&buttons[id]&&/\b(toolbar-button|connection-button)\b/.test(cls)&&!placed.has('btn:'+id))problems.push(`button #${id} is not in FEATURES`)}
// Two features, one icon (by name, or by the same drawing under another name).
const drawing=name=>String(DATA[name]?.[0]||name).replace(/\s+/g,' ').trim();
const entries=Object.entries(iconOf).flatMap(([f,i])=>[[f,i],...(VARIANTS[f]||[]).map(v=>[f,v])]).filter(([,i])=>i&&!SHARED_OK.has(i));
for(let a=0;a<entries.length;a++)for(let b=a+1;b<entries.length;b++){
 const [fa,ia]=entries[a],[fb,ib]=entries[b];if(fa===fb)continue;
 if(ia===ib||(drawing(ia)===drawing(ib)&&!pairOk(ia,ib)))problems.push(`«${fa}» and «${fb}» share the icon ${ia===ib?'«'+ia+'»':'drawing «'+ia+'»/«'+ib+'»'}`)}

if(problems.length){console.error('FAIL icon uniqueness:\n - '+problems.join('\n - '));process.exit(1)}
assert.ok(Object.keys(FEATURES).length>60);
console.log(`PASS icon uniqueness: ${Object.keys(FEATURES).length} features, each with one icon of its own across Settings, the bars and the editors`);
