'use strict';
// One name per concept in the visible text (phase 4): «سمة/سمات» (Theme/Themes) replaced «ثيم/ثيمات», and the window is
// «المظهر والتخصيص» (Appearance & customization). Keys and code identifiers (theme, kxTheme…) keep their names; only text
// people read is checked. Search still finds the old word: the command bar and Settings search keep it as a search word.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const {translations:T}=require('../ui/i18n.js');
const OLD_AR=/ثيم/;
const bad=Object.entries(T.ar).filter(([,v])=>OLD_AR.test(v)).map(([k])=>k);
assert.deepEqual(bad,[],'Arabic labels still say ثيم/ثيمات: '+bad.join(', '));
// Visible names a theme pack gets when it carries none.
const packs=read('ui/theme-packs.js');
for(const m of packs.matchAll(/\{ar:'([^']*)',en:'([^']*)'\}/g))assert(!OLD_AR.test(m[1]),'Theme pack default name says ثيم: '+m[1]);
// The glossary: each concept keeps one Arabic and one English name across the window, Settings and the tour.
// The tour's stop 9 named the same window and went with it (ui/first-run.js replaced the tour).
const glossary={kxCustomization:['المظهر والتخصيص','Appearance & customization'],kxThemesTitle:['السمات','Themes'],kxThemeStudio:['سماتي','My themes'],
 kxStudioModes:['السمة','Theme'],kxLookAccent:['لون التمييز','Accent color'],
 kxBackgroundTitle:['الخلفية','Wallpaper'],kxThemeTitle:['السطوع','Brightness'],kxAppearance:['المظهر','Appearance'],theme:['المظهر','Appearance']};
for(const [key,[ar,en]] of Object.entries(glossary)){assert.equal(T.ar[key],ar,'ar.'+key);assert.equal(T.en[key],en,'en.'+key)}
// English: "theme" is the packaged look, never the brightness, and the window is never "Customize Home".
assert(!Object.values(T.en).some(v=>/Customize Home|customizer/.test(v)),'English still names the old customizer');
assert(!Object.values(T.en).some(v=>/\btheme packs?\b/i.test(v)),'English still says theme pack');
// Search keeps both words.
const kx=read('ui/kinan-experience.js'),actions=read('ui/command-actions.js'),parser=read('ui/command-parser.js');
assert(kx.includes("'=ثيم'")&&kx.includes("'=سمة'"),'Settings search finds both ثيم and سمة');
assert(actions.includes("'السمه'")&&actions.includes("'الثيم'"),'The command bar finds both words');
assert(parser.includes("cut(s,['السمه','سمه','الثيم','ثيم','theme'])"),'"change the theme to dark" works with both words');
console.log('OK naming: no visible ثيم in Arabic, one name per concept in both languages, search finds both words.');
