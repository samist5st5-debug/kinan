'use strict';
// One add-ons registry (split plan phase 5, 2026-12-14): electron/internal-addons.js is the only list of KINAN's eight
// built-in add-ons, and the add-ons launcher and the Settings › Add-ons cards read it instead of repeating it.
// Fails when:
//  1. the registry does not hold exactly the eight add-ons (ad blocker, VPN, SponsorBlock, video translation, price
//     watch, sticky notes, KINAN editor, capture/record), or an entry lacks its id, i18n name (ar and en), icon,
//     settings key or files, or a listed file is gone;
//  2. the shell does not load it (ui/index.html, before kinan-experience.js and app.js) or the web preview does not
//     serve it (scripts/build-web-preview.js);
//  3. a launcher or Settings file repeats the add-ons: an add-on mapped to the launcher side ('pack') by name, a list
//     made only of add-ons, or Settings › Add-ons building its cards by name instead of from the registry.
// The live side (the real launcher and cards, ar and en) is scripts/addons-registry-runtime.js (npm run check:live).
// Run: node scripts/addons-registry-qa.js (in npm run check)
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const failures=[];
const fail=msg=>failures.push(msg);
// 1. The registry.
const EIGHT={adblock:'ad blocker',vpn:'VPN',videoSkip:'SponsorBlock',videoSubtitles:'video translation',priceWatch:'price watch',
 stickyNotes:'sticky notes',pdfEditor:'KINAN editor',screenshot:'capture/record'};
let R=null;
try{R=require(path.join(root,'electron/internal-addons.js'))}catch(e){fail('electron/internal-addons.js does not load: '+e.message)}
const list=R&&Array.isArray(R.list)?R.list:null;
if(!list)fail('electron/internal-addons.js exports no add-ons list (list)');
else{
 const I18N=require(path.join(root,'ui/i18n.js')),icons=read('ui/kinan-icons.js');
 if(list.length!==8)fail('the registry holds '+list.length+' add-ons, not 8');
 const keys=list.map(a=>a.settingsKey);
 for(const key of Object.keys(EIGHT))if(!keys.includes(key))fail('the registry lacks the '+EIGHT[key]+' («'+key+'»)');
 for(const key of keys)if(!EIGHT[key])fail('the registry holds «'+key+'», which is not one of the eight add-ons');
 for(const field of ['id','settingsKey','card'])if(new Set(list.map(a=>a[field])).size!==list.length)fail('two add-ons share one '+field);
 for(const a of list){
  for(const field of ['id','name','icon','settingsKey','page','card'])if(typeof a[field]!=='string'||!a[field])fail('add-on «'+a.id+'» has no '+field);
  if(typeof a.toolbar!=='boolean')fail('add-on «'+a.id+'» does not say whether it has a toolbar icon');
  if(!I18N.translations.ar[a.name]||!I18N.translations.en[a.name])fail('add-on «'+a.id+'» name key '+a.name+' is missing in a language');
  else if(/[A-Za-z]/.test(I18N.translations.ar[a.name]))fail('add-on «'+a.id+'» Arabic name has Latin letters: '+I18N.translations.ar[a.name]);
  if(!icons.includes('"'+a.icon+'":'))fail('add-on «'+a.id+'» icon '+a.icon+' is not in ui/kinan-icons.js');
  if(!Array.isArray(a.files)||!a.files.length)fail('add-on «'+a.id+'» lists no files');
  else{
   if(new Set(a.files).size!==a.files.length)fail('add-on «'+a.id+'» lists a file twice');
   for(const f of a.files)if(!fs.existsSync(path.join(root,f)))fail('add-on «'+a.id+'» lists '+f+', which does not exist');
  }
 }
 for(const fn of ['get','toolbarIds','onPage'])if(typeof R[fn]!=='function')fail('the registry has no '+fn+'()');
 // Primary shipped modules must remain attributable to their add-on. This
 // intentionally is not a transitive inventory of shared browser helpers.
 const owned={
  screenshot:['electron/capture/raster-export.js'],
  vpn:['electron/vpn/browser-vpn.js','electron/vpn/browser-tunnel.js','electron/vpn/browser-vpn-setup.js',
   'electron/vpn/cloudflare-warp.js','electron/vpn/windows-vpn.js'],
  adblock:['electron/adblock/ad-blocker.js','electron/adblock/block-counts.js','electron/adblock/scriptlet-bundle.js'],
  videoSubtitles:['electron/subtitles/video-title.js']
 };
 const packaging=JSON.parse(read('package.json')).build?.files;
 if(!packaging?.includes('electron/**/*'))fail('review the add-on source inventory: the package no longer includes electron/**/*');
 for(const [key,required] of Object.entries(owned)){
  const files=list.find(a=>a.settingsKey===key)?.files;
  for(const file of required)if(!files?.includes(file))fail(key+' must attribute the shipped module '+file);
 }
 // The service manager's executable registrations are add-ons of the list.
 for(const reg of R.REGISTRY||[])if(!list.some(a=>a.id===reg.id&&a.settingsKey===reg.settingsKey))fail('service registration «'+reg.id+'» is not an add-on of the list');
}
// 2. The shell and the web preview load it.
const html=read('ui/index.html');
const at=src=>html.indexOf('<script src="'+src+'"></script>');
if(at('../electron/internal-addons.js')<0)fail('ui/index.html does not load ../electron/internal-addons.js');
else for(const later of ['kinan-experience.js','app.js'])if(at(later)<at('../electron/internal-addons.js'))fail('ui/index.html loads '+later+' before the add-ons registry');
if(!/internal-addons\.js/.test(read('scripts/build-web-preview.js')))fail('scripts/build-web-preview.js does not serve the add-ons registry');
// 3. No launcher or Settings list repeats the add-ons.
const ids=list?list.map(a=>a.settingsKey):Object.keys(EIGHT);
// The shell files and the ui/features/*.js parts split plan phase 3 moved out of them (the add-ons launcher is
// ui/features/addons-launcher.js), read through scripts/ui-source.js so a moved list is still caught.
const {partFiles}=require('./ui-source.js');
const FILES=[...new Set(['app.js','app-managers.js','app-events.js','app-toolbar.js'].flatMap(f=>partFiles(f).map(p=>path.relative(root,p).split(path.sep).join('/')))),'ui/kinan-experience.js'];
// The one-time move of 2026-11-24 (kinan-addon-pack-v1) put exactly these five icons in the launcher, once, on profiles
// saved before it. It is a fixed record of that day, not a list of the add-ons, and must not follow the registry.
const HISTORY=["for(const id of ['adblock','vpn','videoSkip','screenshot','priceWatch'])pref.toolbarSides[id]='pack';"];
const idRe='(?:'+ids.join('|')+')';
for(const file of FILES){
 const src=read(file);
 for(const m of src.matchAll(new RegExp('\\b'+idRe+"\\s*:\\s*['\"]pack['\"]",'g')))fail(file+' puts an add-on in the launcher by name («'+m[0]+'»): read the registry (KINAN_ADDONS.toolbarIds())');
 for(const m of src.matchAll(/\[\s*(['"][\w-]+['"](?:\s*,\s*['"][\w-]+['"])+)\s*\]/g)){
  const items=[...m[1].matchAll(/['"]([\w-]+)['"]/g)].map(x=>x[1]);
  if(items.length<3||!items.every(x=>ids.includes(x)))continue;
  const line=src.slice(src.lastIndexOf('\n',m.index)+1,src.indexOf('\n',m.index));
  if(HISTORY.some(h=>line.includes(h)))continue;
  fail(file+' lists the add-ons itself ('+m[0]+'): read the registry (KINAN_ADDONS)');
 }
}
const kx=read('ui/kinan-experience.js');
const ext=kx.match(/\n  if\(key==='extensions'\)\{\n([\s\S]*?)\n  \}\n/);
if(!ext)fail("ui/kinan-experience.js: the Settings › Add-ons body (if(key==='extensions')) was not found");
else{
 const body=ext[1];
 if(!/KINAN_ADDONS\.onPage\('extensions'\)/.test(body))fail('Settings › Add-ons does not draw its cards from the registry (KINAN_ADDONS.onPage(\'extensions\'))');
 const named=[...body.matchAll(/addonCard\('([\w-]+)'/g)].map(m=>m[1]);
 if(named.length)fail('Settings › Add-ons builds cards by name: '+named.join(', '));
 if(/(?:Settings\(\)|settingsBody\('\w+'\))\s*\+/.test(body))fail('Settings › Add-ons strings its cards together in a fixed order instead of the registry order');
}
if(!/defaultSides=\{[^}]*KINAN_ADDONS\.toolbarIds\(\)/.test(kx))fail('ui/kinan-experience.js: the Settings default sides do not read the launcher add-ons from the registry');
if(!/const DEFAULT_TOOLBAR_SIDES=\{[^}]*KINAN_ADDONS\.toolbarIds\(\)/.test(read('ui/app.js')))fail('ui/app.js: DEFAULT_TOOLBAR_SIDES does not read the launcher add-ons from the registry');
if(failures.length){
 for(const f of failures)console.error('FAIL add-ons registry: '+f);
 assert.fail(failures.length+' add-ons registry check(s) failed');
}
console.log('OK add-ons registry: 8 add-ons in electron/internal-addons.js ('+ids.join(', ')+'); the launcher and Settings › Add-ons read it');
