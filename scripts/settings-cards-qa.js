'use strict';
/* Settings cards (Sami, batch 4): every settings section, today's and every new one, is drawn by the card helpers in
   ui/kinan-experience.js and styled by ui/settings-cards.css:
   - group(key,html)            one card under a heading with a coloured icon tile and a one-line subtitle;
   - dependents(name,on,html)   the settings under a switch (tinted, indented, guide line and ticks);
   - segmented(label,attr,...)  a choice of two or three;
   - linkRow(label,caption,...) a row that opens another window or page;
   - dangerRow()/dangerCard()   destructive actions in their own soft red card.
   This check fails when a section has no icon or subtitle, when a section is written by hand outside the helpers, or
   when a settings surface brings back a box drawn inside a card. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const kx=read('ui/kinan-experience.js'),css=read('ui/settings-cards.css'),html=read('ui/index.html'),preview=read('scripts/build-web-preview.js');
const {translations}=require(path.join(root,'ui','i18n.js'));

// 1. Every section key has an icon tile and an Arabic and English subtitle.
const metaSrc=kx.slice(kx.indexOf('const GROUP_META={'),kx.indexOf('};',kx.indexOf('const GROUP_META={')));
assert(metaSrc.length>20,'GROUP_META (icon and tile colour per settings section) is missing');
const meta=new Map([...metaSrc.matchAll(/(\w+):\['([\w-]+)','(\w+)'\]/g)].map(m=>[m[1],{icon:m[2],tile:m[3]}]));
const TILES=new Set([...css.matchAll(/\.kx-head-icon\[data-tile="(\w+)"\]/g)].map(m=>m[1]));
const icons=read('ui/kinan-icons.js');
const keys=new Set([
 ...[...kx.matchAll(/(?<![.\w])group\('(\w+)'/g)].map(m=>m[1]),
 ...[...kx.matchAll(/(?<![.\w])dangerCard\((?:\s*dangerRow\([^()]*\)\+?)+,'(\w+)'\)/g)].map(m=>m[1])
]);
assert(keys.size>=50,'Expected the settings sections to be found ('+keys.size+')');
const studioSrc=kx.slice(kx.indexOf('const STUDIO_GROUPS=new Set(['),kx.indexOf(']);',kx.indexOf('const STUDIO_GROUPS=new Set([')));
const studioOnly=new Set([...studioSrc.matchAll(/'(\w+)'/g)].map(m=>m[1]));
assert(studioOnly.size>=20&&kx.includes("+(studioDraw||STUDIO_GROUPS.has(key)?'':'<small class=\"kx-head-sub\">'"),'Customize cards are drawn without a subtitle');
const problems=[];
for(const key of keys){
 const m=meta.get(key);
 if(!m){problems.push(key+': no GROUP_META entry (icon and tile colour)');continue}
 if(!TILES.has(m.tile))problems.push(key+': tile colour '+m.tile+' has no style in settings-cards.css');
 if(!icons.includes("'"+m.icon+"'")&&!icons.includes('"'+m.icon+'"')&&!icons.includes(m.icon+':'))problems.push(key+': icon '+m.icon+' is not in kinan-icons.js');
 // Cards only the Customize window draws (STUDIO_GROUPS) have titles only: no subtitle string at all (sami, 2026-11-18).
 for(const lang of ['ar','en']){
  const sub=translations[lang]['kxSub_'+key];
  if(studioOnly.has(key)){if(sub!==undefined)problems.push(key+': a Customize card keeps a subtitle kxSub_'+key);continue}
  if(typeof sub!=='string'||!sub.trim())problems.push(key+': no '+lang+' subtitle kxSub_'+key);
 }
}
// A group whose key is not a literal cannot be checked: every group() call names its key.
for(const m of kx.matchAll(/(?<![.\w])group\(([^'\s)][^,]{0,40}),/g))if(!/^key$/.test(m[1]))problems.push('group() with a computed key: '+m[1]);
assert.deepEqual(problems,[],'Settings sections without their card heading');
console.log('OK settings cards: '+keys.size+' sections each have an icon tile and Arabic and English subtitles');

// 2. No section written by hand: only the helpers emit <section class="kx-group"> (the legal pages keep their own
//    document cards). Same for the inner pieces the helpers own.
const helperLines=new Set(['const group=','const dangerCard=','const advPage=']);
const raw=[];
for(const file of [...fs.readdirSync(path.join(root,'ui')),...fs.readdirSync(path.join(path.join(root,'ui'),'features')).map(f=>'features/'+f)] /* + split plan phase 3 parts */.filter(f=>f.endsWith('.js'))){
 const src=read('ui/'+file);
 src.split('\n').forEach((line,i)=>{
  if(/<section class="kx-group(?![\w-])(?! legal-card)/.test(line)&&![...helperLines].some(h=>line.trimStart().startsWith(h)))raw.push(file+':'+(i+1));
  if(file!=='kinan-experience.js'&&/class="kx-(?:danger-row|danger-card|seg-row|link-row|dependents)\b/.test(line))raw.push(file+':'+(i+1)+' (helper markup outside kinan-experience.js)');
 });
}
for(const m of kx.matchAll(/class="kx-(danger-row|danger-card|seg-row|link-row)\b/g)){
 const line=kx.slice(kx.lastIndexOf('\n',m.index)+1,kx.indexOf('\n',m.index));
 if(!/^\s*const (dangerRow|dangerCard|segmented|linkRow)=/.test(line))raw.push('kinan-experience.js: '+m[1]+' written outside its helper');
}
assert.deepEqual(raw,[],'Settings sections and rows must come from group()/dependents()/segmented()/linkRow()/dangerCard()');
// The old one-off danger markup is gone.
assert(!/kn-danger|kx-privacy-clear/.test(kx),'Destructive actions use dangerRow()/dangerCard(), not one-off buttons');
assert(!/link\('reset-browser'/.test(kx)&&/dangerRow\('kxResetBrowser'/.test(kx),'Reset settings is a danger card');
console.log('OK settings cards: no section, danger row, segmented control or link row written by hand');

// 3. No ad-hoc boxes inside a card: no inline borders or shadows in settings markup, and every inner piece that used
//    to draw its own box is flattened into rows by settings-cards.css.
assert(!/style="[^"]*(?:border|box-shadow)/.test(kx),'Settings markup must not draw borders or shadows inline');
for(const piece of ['details:is(.kx-fold,.kx-vault-disclosure)','.kx-internal-addon>','.kx-metric','.kx-system-metrics']){
 assert(css.includes(piece),'settings-cards.css must flatten '+piece+' into the card');
}
assert(/section\.kx-group>details:is\(\.kx-fold,\.kx-vault-disclosure\)\{[^}]*border:0!important[^}]*background:transparent!important/.test(css),'Folds inside a card draw no box of their own');
assert(/\.kx-metric\{[^}]*border:0!important[^}]*background:transparent!important/.test(css),'Figures inside a card are rows, not tiles');
// The card is drawn once, by the section's ::before; the section itself never paints a box (a box in a box).
assert(/>section\.kx-group:not\(\.legal-card\):not\(\.legal-header\)\{[^}]*background:transparent!important;border:0!important;box-shadow:none!important/.test(css),'The section itself draws no box; ::before is the card');
// Logical properties only, so Arabic and English mirror.
assert(!/(?:margin|padding|border)-(?:left|right)\s*:|(?:^|[;{\s])(?:left|right)\s*:/m.test(css),'settings-cards.css uses logical properties only');
// Loaded after theme-system.css, in the app and in the web preview.
assert(html.indexOf('settings-cards.css')>html.indexOf('theme-system.css')&&html.indexOf('theme-system.css')>0,'settings-cards.css loads after theme-system.css');
assert(preview.includes("'settings-cards.css'"),'The web preview ships settings-cards.css');
// Segmented controls are radio groups the keyboard and screen readers understand.
assert(/const segmented=[^\n]*role="radiogroup"[\s\S]{0,300}role="radio"[\s\S]{0,200}aria-checked/.test(kx),'segmented() is a radiogroup of radios with aria-checked');
console.log('OK settings cards: no box inside a card, logical properties, loaded last, segmented controls are radio groups');
