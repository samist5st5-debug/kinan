'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs');
const HOME=require('../ui/home-preferences.js');
const {normalize}=require('../ui/home-appearance.js');
const read=f=>fs.readFileSync(require('node:path').join(__dirname,'..',f),'utf8');
const original={sites:[{name:'Private site',url:'https://example.com'}],tasks:[{text:'Keep me',done:true}],theme:'midnight',wallpaper:{blur:7},hidden:['league'],daily:{clock:false,date:false,hijri:true,prayer:true},homeSearchVisible:false};
const migrated=HOME.migrate(original);
assert.deepEqual(migrated.sites,original.sites);assert.deepEqual(migrated.tasks,original.tasks);
assert.deepEqual(migrated.wallpaper,original.wallpaper);assert.equal(migrated.theme,'midnight');
assert.equal(migrated.home.sections.hijriDate,true);assert.equal(migrated.home.sections.gregorianDate,false);
assert.equal(migrated.home.sections.league,false);assert.equal(migrated.home.searchVisible,false);
for(const k of ['daily','hidden','dailyVisible','homeSearchVisible'])assert(!Object.hasOwn(migrated,k));
assert.deepEqual(HOME.migrate(migrated),migrated,'Migration is idempotent');
assert(!Object.hasOwn(HOME.normalize({contentTone:'dark',contentClarity:30}),'contentClarity'),'Adaptive content is gone');
// Card layout: every card once, unknown ids dropped, missing cards back in their default place; sizes and looks bounded.
const lay=HOME.normalize({layout:{topStart:['sports','sports','evil'],bottomEnd:['daily']}}).layout;
assert.deepEqual(lay,{topStart:['sports'],topEnd:['weather'],bottomStart:[],bottomEnd:['daily','wallpaper']});
assert.deepEqual(HOME.normalize({}).layout,HOME.defaultLayout());
const cardsLook=HOME.normalize({cards:{style:'neon',veil:500,radius:'x',size:{daily:'huge',weather:'full'}}}).cards;
assert.ok(!('radius' in cardsLook));
assert.deepEqual([cardsLook.style,cardsLook.veil,cardsLook.size.daily,cardsLook.size.weather],['dark',60,'compact','full'],'the day and weather cards are compact or full (no auto since 0.9.151)');
// One scrim replaced «opacity» and «blur» (v4): the old pair is read once, then the keys are gone from the model.
assert(!Object.hasOwn(cardsLook,'opacity')&&!Object.hasOwn(cardsLook,'blur'),'Home cards carry one veil, not opacity and blur');
assert.equal(HOME.normalize({cards:{opacity:100,blur:40}}).cards.veil,60,'A saved opacity+blur pair becomes one veil');
assert.equal(HOME.normalize({cards:{opacity:40}}).cards.veil,33,'A saved opacity alone still lands on a veil');
assert.equal(HOME.defaults().cards.veil,52);
assert.equal(HOME.sizeIn(HOME.defaults(),'daily','topEnd'),'compact');assert.equal(HOME.sizeIn(HOME.defaults(),'daily','bottomStart'),'compact','the day card keeps its own shape in a wide place');assert.equal(HOME.sizeIn(HOME.defaults(),'sports','bottomStart'),'full');
assert.equal(normalize({dim:99,blur:-1,color:'url(evil)',position:'bad'}).dim,.8);
assert.equal(normalize({dim:99,blur:-1,color:'url(evil)',position:'bad'}).blur,0);
const html=read('ui/index.html'),css=read('ui/experience-v2.css'),app=appSource(),kx=read('ui/kinan-experience.js');
assert(!html.includes('home-protection-panel'),'Only requested Home elements are permitted');
for(const id of ['homeWeather','homeLeague','homeSports','homeDailyCard','homeWallCard','homeRail','quickSites','quickSearch','homeCustomizeFloating'])assert(html.includes('id="'+id+'"'));
// The native runtime fixture verifies the 15-program Home cap against 32
// retained entries, their full manager and the absence of a fourth grid row.
assert(!app.includes('slice(0,6)'),'Sites must not be truncated');
// My shortcuts: one wrapping row, no remove buttons on Home.
assert(read('ui/home-brave.css').includes('.hb-shortcut-row{display:flex;flex-wrap:wrap;')&&!app.includes('data-remove-app'),'Shortcuts wrap and are removed only in Customize');
// «+» offers a site or a program and opens the matching add flow directly, not the Home customization page.
assert(html.includes('id="homeAddMenu"')&&html.includes('data-home-add="site"')&&html.includes('data-home-add="program"')&&app.includes('aria-haspopup="menu"'),'«+» offers site and program choices');
assert(app.includes('function openHomeAddMenu()')&&app.includes("if(kind==='site')return addSiteDialog()")&&app.includes("if(kind==='program')return api.addApp()"),'«+» opens the site form or the program picker directly');
assert(!app.includes("data-home-shortcuts-manage')){e.preventDefault();return kex.openCustomize('customize')"),'The old «+» customization path is gone');
// Settings has an Appearance page of its own, but it mounts the customizer's themeSection rather than repeating
// its controls (see settings-completeness-qa.js). Home controls still have exactly one owner.
assert(!kx.includes("if(key==='home')"),'General Settings must not repeat Home controls');
assert(kx.includes("if(key==='appearance')return appearanceSettings()"),'Settings > Appearance reuses one theme section');
assert(!app.includes("e.target.classList.contains('shade')"),'Backdrop clicks never dismiss dialogs');
assert(app.includes('class="dialog-close"')&&app.includes("e.key==='Tab'"),'All dialogs have X and keyboard containment');
assert(css.includes('--layer-modal:210')&&css.includes('--layer-nested:220'));
for(const id of ['google','brave','duckduckgo','bing','startpage','qwant'])assert(fs.statSync(require('node:path').join(__dirname,'../assets/search',id+'.ico')).size>0);
// A narrow window stacks the places in one column instead of laying the search over a card.
const homeCss=read('ui/home-brave.css'),homeBoard=read('ui/home-board.js');
assert(!/backdrop-filter:[^;}]*blur/.test(homeCss)&&!/--hb-blur/.test(homeCss)&&!homeBoard.includes('hb-blur'),'Home cards never blur the wallpaper');
assert(homeBoard.includes("s.setProperty('--hb-bg',look.fill)")&&homeBoard.includes("s.setProperty('--hb-rim','inset 0 0 0 1px rgb(255 255 255 / .1)')")&&homeBoard.includes("var(--elev-2,"),'Home cards are drawn from the theme tokens, with a faint 10% white edge (sami: soft, not the old frame)');
assert(homeCss.includes('.hb-main.hb-narrow')&&homeBoard.includes('hb-narrow')&&homeBoard.includes('.hbFit=')&&homeCss.includes('data-hb-fit'),'The narrow window stacks the cards in one column, by measured room');
assert(homeBoard.includes("if(m&&m.classList.contains('hb-narrow'))return"),'A narrow column reorders by drag instead of placing by saved centre');
assert(/#homeView \.hb-rail\{/.test(homeCss)&&homeCss.includes('.hb-sports.hb-sports-off')&&homeCss.includes('.hb-main.hb-narrow .hb-sports.hb-sports-off'),'The tool rail stays when the sports card is off, in both layouts');
assert(homeCss.includes('body.kx-high-contrast #homeView :is(.hb-card,.hb-tile)'),'High contrast covers the Home cards');
assert(kx.includes('data-hb-card-range="veil"')&&!kx.includes('hbCardRadius')&&!kx.includes("slider('blur'")&&!kx.includes("slider('opacity'"),'Home settings offer one scrim, no blur and no second opacity');
// The rail of tools: KINAN's hark icon (never a white PNG that vanishes on a light card), one themed tip per
// button in place of the white native tooltip, and the sticky-note settings on a page of their own in Settings.
assert.equal(HOME.cardStyles.length,4,'Four card looks, solid dark included');
assert(HOME.cardStyles.includes('solidDark')&&homeBoard.includes("solidDark:{fill:'#14181c'"),'Solid dark is a real look of its own');
assert(kx.includes("['solidDark','hbCardSolidDark']")&&kx.includes("solidDark:'#14181c'"),'Card settings offer solid dark');
const harkTag=html.slice(html.indexOf('id="harkHome"')-40,html.indexOf('id="harkHome"')+300);
assert(harkTag.includes('data-icon="hark"')&&!harkTag.includes('<img')&&!html.includes('hark-logo'),'The rail carries the hark icon, not a picture');
assert(!homeCss.includes('hark-logo'),'No hark picture rules are left');
// Home's customize button opens the window's main list, not one of its sections (sami, 2026-11-26).
{
 const events=require('./ui-source.js').partSource('app-events.js'),kex=require('node:fs').readFileSync(require('node:path').join(__dirname,'../ui/kinan-experience.js'),'utf8');
 assert(/if\(customize\)\{e\.preventDefault\(\);return kex\.openCustomize\('list'\)\}/.test(events),'the Home button asks for the list');
 assert(kex.includes("const toList=which==='list';")&&kex.includes("studioView=toList||args[0]&&CUSTOM_ALIAS[args[0]]==='list'?'list':'page';"),'«list» opens the list view');
}
for(const id of ['homeCustomizeFloating','harkHome','homeNotesFloating','homeSportsSettings']){
 const tag=html.slice(html.indexOf('id="'+id+'"')-40,html.indexOf('id="'+id+'"')+420);
 assert(tag.includes('data-i18n-tip="')&&!tag.includes('title="'),'The rail tip replaces the native title: '+id);
}
assert(app.includes("querySelectorAll('[data-i18n-tip]')")&&read('ui/kinan-hint.js').includes('[data-k-tip]'),'Tips are drawn by KINAN in the theme colours');
assert(kx.includes("'extensions','stickyNotes'")&&!kx.includes("stickyNotes:'extensions'"),'Sticky notes have their own settings page again');
assert(kx.includes("if(key==='stickyNotes')return stickyNotesSettings()"),'The notes page is wired to its content');
assert(!kx.includes('      return stickyNotesSettings()+'),'Add-ons no longer repeats the notes card');
console.log('OK wallpaper-first Home: migration, independent sections, local logos, app grid, overflow, dialogs and ownership.');
