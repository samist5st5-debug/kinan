'use strict';
// Home cards must not blink on refresh, and the new fonts (Cairo, Rubik, Almarai, Tahoma, a font from this computer) must be wired.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const {appSource}=require('./ui-source.js'),src=appSource();
assert(/function paintOnce\(node,html\)\{if\(!node\|\|paintedHtml\.get\(node\)===html\)return false/.test(src),'paintOnce skips identical markup');
for(const id of ['homeClock','homeDate'])assert(src.includes("paintOnce($('"+id+"'),"),id+' is painted only when it changed');
assert(src.includes("paintOnce($('quickSites'),")&&src.includes('paintOnce(node,HW.weatherHtml('),'shortcut tiles and the weather card are painted only when they changed');
assert(!/\$\('homeWeather'\)\.innerHTML=''/.test(src),'render() must not blank the weather card before redrawing it');
assert(/if\(!weatherData\?\.ok\)\{weatherStatus='loading';renderWeather\(\)\}/.test(src),'a refresh keeps the forecast; loading is only for an empty card');
assert(!read('ui/experience-v2.css').includes('kc-in'),'the clubs page must not fade in on every rebuild');
// A picked device font must survive a second pick and a restart: keepUnknown() once copied fontLocal into
// preservedUnknown.look, and outgoingPreferences() wrote that stale name over the newer one on every save.
assert(/\[[^\]]*'fontLocal'[^\]]*\]\.includes\(key\)/.test(src)&&/delete kept\.look\.fontLocal/.test(src),'fontLocal is never kept aside as an unknown look option');
{
 // Run the real keepUnknown/outgoingPreferences: a font picked now must be what is written out, never an older name.
 const segment=src.slice(src.indexOf('const KNOWN_TOOLBAR_ITEMS'),src.indexOf('let localPrefsFound'));
 const T=require('../ui/theme-preferences.js');
 let pref={};
 const fns=new Function('window','getPref',segment.replace(/\bpref\b/g,'getPref()')+';return{keepUnknown,outgoingPreferences}')({KINAN_THEME:T},()=>pref);
 const saved={theme:'soft',look:{...T.normalizeLook({font:'local',fontLocal:'Alpha Font'}),fontLocal:'Alpha Font'},preservedUnknown:{look:{fontLocal:'Stale Font'}}};
 pref=fns.keepUnknown(saved,{theme:'soft',look:{...saved.look}});
 assert.equal(pref.preservedUnknown?.look?.fontLocal,undefined,'fontLocal is not kept aside (not even from an older profile)');
 pref.look={...pref.look,fontLocal:'Beta Font'};
 assert.equal(fns.outgoingPreferences().look.fontLocal,'Beta Font','the newer pick is what is written out');
}
const THEME=require('../ui/theme-preferences.js'),i18n=require('../ui/i18n.js');
assert.deepEqual(THEME.LOOK.font[0],['plex','system','cairo','tahoma','rubik','almarai','local']);
assert.equal(THEME.normalizeLook({font:'local'}).font,'plex','"local" without a family name falls back');
assert.equal(THEME.normalizeLook({font:'local',fontLocal:'Sakkal Majalla'}).font,'local');
assert.equal(THEME.normalizeLook({font:'local',fontLocal:'A";}body{x:y'}).fontLocal,'Abodyxy','a family name cannot carry CSS');
const css=read('ui/experience-v2.css');
for(const f of ['cairo','rubik','almarai','tahoma','local'])assert(css.includes('body[data-look-font="'+f+'"]'),f+' rule');
for(const m of css.matchAll(/url\("\.\.\/(assets\/fonts\/[^"]+)"\)/g))assert(fs.existsSync(path.join(root,m[1])),'missing font file '+m[1]);
for(const k of ['kxLookFontCairo','kxLookFontRubik','kxLookFontAlmarai','kxLookFontTahoma','kxLookFontLocal','kxLookFontLocalPick','kxLookFontLocalDenied','kxLookFontSearch','kxLookFontLoading','kxLookFontNone'])for(const l of ['ar','en'])assert(i18n.translations[l][k],k+' in '+l);
// The local font picker is a searchable panel, not a native select: the select closed itself whenever the window was
// redrawn (so the fonts only showed on a second try) and drew the accent ring around the control and the list.
const look=read('ui/kinan-experience.js');
assert(!look.includes('data-kx-local-font'),'the local font list is not a native select');
assert(look.includes('data-kx-font-search')&&look.includes('data-kx-font-row')&&look.includes("[data-kx-font-option]"),'the local font picker has a search field and rows');
assert(!/FONT_ROWS|slice\(0,\s*\d+\)/.test(look.slice(look.indexOf('function fontList'),look.indexOf('function localFontPicker'))),'the picker lists every installed family, not a capped page');
assert(!/loadLocalFonts\(\)\.then\(\(\)=>redrawLook/.test(look),'fonts arriving never rebuild the window');
for(const c of ['.kx-font-trigger','.kx-font-panel','.kx-font-search','.kx-font-row','.kx-font-note'])assert(css.includes(c),c+' styles');
assert(read('electron/downloads-controller.js').includes("permission==='local-fonts')return isChromeUi(wc)"),'local fonts are for KINAN\'s own window only');
for(const d of ['cairo','rubik','almarai'])assert(fs.existsSync(path.join(root,'assets/fonts',d,'OFL.txt')),d+' licence file');
console.log('PASS home flicker and fonts: cards repaint only on change, no fade on rebuild, 4 new fonts + local font picker (own window only).');assert(/function startSetup\(result\)\{[^}]*readyState==="loading"/.test(src),'the setup waits for its script (they load after app.js)');

assert(src.includes("const isOpen=hasOpenOverlay()||!!document.getElementById('kinanSetup')")&&src.includes("confirmOpen()||document.getElementById('kinanSetup')"),'the setup window raises the shell above the page view (not passive)');
