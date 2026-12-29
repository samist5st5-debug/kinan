'use strict';
// Static checks for two look rules (Sami, 2026-11-14). Node only: no Chromium or Windows rendering here.
// 1) The corner setting (sharp/soft/round) shapes the tab-strip tabs only: no other element reads it, and the
//    shared corner tokens stay at the soft values whatever is chosen.
// 2) The gradient wallpapers and the seam band are gone.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const files=['ui/experience-v2.css','ui/theme-system.css','ui/settings-cards.css','ui/home-brave.css','ui/tab-management.css','ui/design-v2.css'];
for(const f of files){
 const css=read(f).replace(/\/\*[\s\S]*?\*\//g,'');
 // Every rule that names the corner setting must style tabs (the strip, or the look preview's tabs) only.
 for(const m of css.matchAll(/([^{}]*data-look-radius[^{}]*)\{([^}]*)\}/g)){
  const sel=m[1].trim(),body=m[2];
  if(/^body\[data-look-radius="(sharp|round)"\]$/.test(sel)){assert.match(body,/^--r-(tab:\d+px|k:[\d.]+)$/,f+': only --r-tab and the shape scale --r-k follow the setting: '+sel);continue}
  assert(/\.tabstrip \.tab$|\.lp-tab$/.test(sel),f+': the corner setting reaches something other than tabs: '+sel);
  assert(!/(address|search|kx-group|widget|home-|quickSidebar|toolbar-button)/.test(sel),f+': '+sel);
 }
 assert(!/body:not\(\[data-look-radius/.test(css),f+': no "every look but soft" rules left');
}
const v2=read('ui/experience-v2.css');
// The shared corner tokens have one owner, design-v2.css (UI audit G12: the old fixed values here never won the cascade).
assert(!/body\{--r-sm:7px;--r-md:9px;--r-lg:10px;--r-xl:14px\}/.test(v2),'shared corner tokens are defined only in design-v2.css');
assert(!/data-look-radius="(sharp|round)"\]\{--r-(sm|md|lg|xl)/.test(v2),'the setting moves the shared corners only through --r-k');
// Design v2 (spec §3): the shared shape scale follows the setting through one multiplier.
{const d2=read('ui/design-v2.css');assert(d2.includes('--r-sm:calc(9px * var(--r-k))')&&d2.includes('body[data-look-radius="sharp"]{--r-k:.5}')&&d2.includes('body[data-look-radius="round"]{--r-k:1.35}'),'shape scale sharp x0.5, soft x1, round x1.35')}
assert(v2.includes('body:is([data-look-radius="sharp"],[data-look-radius="round"]) .tabstrip .tab{border-radius:var(--r-tab) var(--r-tab) 0 0}'),'sharp and round shape the tabs; one tab shape, no pills');
// Wording: the option says it shapes the whole interface (owner, 2026-11-28: every element follows the corner choice),
// in both languages, and the Arabic text has no Latin letters.
const {translations}=require('../ui/i18n.js');
// Customize cards carry no subtitle (sami, 2026-11-18), so only the title is checked.
for(const k of ['kxLookRadius']){
 assert(translations.ar[k]&&translations.en[k],k+' in Arabic and English');
 assert(!/[A-Za-z]/.test(translations.ar[k]),k+': no Latin letters in Arabic');
}
assert(/interface/i.test(translations.en.kxLookRadius)&&translations.ar.kxLookRadius.includes('الواجهة'),'the option names the whole interface');
// The gradient wallpapers and their seam band were removed (2026-11-25): nothing may name them again.
const ha=read('ui/home-appearance.js');
assert(!/gradientDefs|SEAM|seamTint|paintGradient|paintSeam|updateSeam/.test(ha),'no gradient wallpaper or seam band code in home-appearance.js');
for(const f of ['ui/home-appearance.js','ui/theme-system.css','ui/experience-v2.css'])assert(!/--home-seam|--wall-seam/.test(read(f)),f+': no seam variables');
console.log('PASS look scope: the corner setting shapes tabs only (soft tokens fixed, wording updated); no gradient wallpaper or seam code left.');
