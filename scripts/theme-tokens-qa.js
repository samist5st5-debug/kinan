'use strict';
// Theme contract: every CSS custom property the UI reads is defined (in a stylesheet or by the script that sets it),
// and the shared theme model accepts the saved theme ids, rejects the rest and migrates the old "follow the system" switch.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ui=path.join(__dirname,'..','ui');
const read=file=>fs.readFileSync(path.join(ui,file),'utf8').replace(/\r\n/g,'\n');
const files=[...fs.readdirSync(ui),...fs.readdirSync(path.join(ui,'features')).map(f=>'features/'+f)] /* + split plan phase 3 parts */.filter(f=>/\.(css|js|html)$/.test(f));
const defined=new Set(),used=new Map();
for(const file of files){
 const source=read(file);
 for(const m of source.matchAll(/(--[\w-]+)\s*:/g))defined.add(m[1]);
 for(const m of source.matchAll(/setProperty\('(--[\w-]+)'/g))defined.add(m[1]);
 // var(--name) without a fallback must resolve; var(--name,fallback) is allowed to be optional.
 if(file.endsWith('.css'))for(const m of source.matchAll(/var\((--[\w-]+)\s*\)/g)){if(!used.has(m[1]))used.set(m[1],file)}
}
const missing=[...used].filter(([name])=>!defined.has(name)).map(([name,file])=>name+' ('+file+')');
assert.deepEqual(missing,[],'CSS custom properties read without a definition: '+missing.join(', '));
const THEME=require('../ui/theme-preferences.js');
assert.deepEqual([...THEME.themes],['soft','midnight','system']);
// The eleven sky gradients of 2026-12-04, the six added the same day and the six of 2026-12-06 (theme-preferences.js), each in the designer's order (top to bottom).
// Colours preview (2026-12-21): Morning Haze, Blue Hour and Deep Clay folded into High Noon, Dusk Sky and Golden Tan (22 with Asil Gold).
assert.deepEqual([...THEME.colors],['firstLight','astroDawn','sunsetFire','afternoonGold','goldenHour','midnight','duskViolet','highNoon','steelSky','emberRose','violetNight','cottonCandy','meadow','lagoon','graphiteMist','goldenTan','plum','fairRosy','olive','periwinkle','duskSky','asilGold'],'The palette as shipped');
// Dusk Sky (2026-12-21; ends set clearly apart 2026-12-22): its stops run dusk blue, lavender, rose, peach glow; it carries a sky of its own (backdrop, light and
// dark) for Home, a mechanism any set may use; its accent reads on white and on the mist.
{const I18N=require('../ui/i18n.js'),set=THEME.SETS.duskSky;
 assert.deepEqual(set.stops,['#6a80ad','#8194c1','#a7adc9','#d3bcbd','#e6c6b0'],'Dusk Sky stops');
 assert.deepEqual(THEME.palette.duskSky,['#a4afc4','#6a80ad'],'Dusk Sky: [the first version\'s lavender seed, so the windows keep their tint; dusk blue]');
 assert(THEME.contrast(set.accent)>=4.5&&THEME.contrast(set.accent,'#eef0f4')>=4.5,'Dusk Sky accent '+set.accent+' reads on white and on the mist');
 assert(/^#[0-9a-f]{6}$/.test(set.mute)&&THEME.contrast(set.mute)>=1.25,'Dusk Sky calm solid');
 for(const k of ['light','dark'])assert(/radial-gradient\(/.test(set.backdrop[k])&&/linear-gradient\(/.test(set.backdrop[k]),'Dusk Sky '+k+' sky: its glow and its gradient');
 assert(!('frost' in set),'no glass: the bars and panels are solid (theme-backdrop.css)');
 assert(THEME.swatchCss('duskSky')===set.backdrop.light&&/^linear-gradient\(135deg,/.test(THEME.swatchCss('plum')),'the swatch shows the sky itself');
 const el={style:{p:{},setProperty(k,v){this.p[k]=v},removeProperty(k){delete this.p[k]}},dataset:{}};
 THEME.apply(el,{accent:'duskSky'},false);assert.equal(el.dataset.lookBackdrop,'true');assert.equal(el.style.p['--backdrop'],set.backdrop.light);
 THEME.apply(el,{accent:'duskSky'},true);assert.equal(el.style.p['--backdrop'],set.backdrop.dark,'the dark sky in the dark theme');
 THEME.apply(el,{accent:'plum'},false);assert(!('lookBackdrop' in el.dataset)&&!('--backdrop' in el.style.p),'other colours carry no sky');
 assert.deepEqual(THEME.colors.filter(id=>THEME.SETS[id].backdrop),['duskSky'],'only Dusk Sky carries a sky for now');
 assert.equal(I18N.translations.ar.kxLookAccent_duskSky,'سماء الغسق');assert.equal(I18N.translations.en.kxLookAccent_duskSky,'Dusk Sky');
 for(const l of ['ar','en'])assert(I18N.translations[l].kxLookAccentAlias_duskSky,'Dusk Sky: '+l+' command-bar words');
 assert(!/[A-Za-z]/.test(I18N.translations.ar.kxLookAccent_duskSky+I18N.translations.ar.kxLookAccentAlias_duskSky),'Dusk Sky: no Latin inside the Arabic');
 // The surface tint reaches a sky set exactly as every set (owner 2026-12-21): theme-backdrop.css redefines no theme surface
 // token and writes no fixed colour; its bar colour comes from the set's top stop (--hue-a) with its chroma scaled by --tint-k.
 const css=require('node:fs').readFileSync(require('node:path').join(__dirname,'../ui/theme-backdrop.css'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
 assert(!/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i.test(css),'theme-backdrop.css writes no fixed colour');
 assert(!/--(page|chrome|chrome-2|surface|surface-2|surface-3|border|border-strong|muted|faint|text|bar-1|bar-2|bar-edge)\s*:/.test(css),'theme-backdrop.css leaves the tinted theme surfaces to theme-system.css');
 // Surface tint (OKLCH, 2026-12-21): the sky set's bars are the same «bar» role as every set's.
 const bars=[...css.matchAll(/--dusk-bar:([^;}]+)/g)].map(m=>m[1]);
 assert(bars.length===1&&bars[0]==='var(--bar-low,var(--tint-bar))','Home\'s fade under the bars starts from the bars\' lower colour: '+bars);
 assert(!/--wash:/.test(css),'the sky set\'s bars are the shared bar gradient (zen-sheet.css --wash), not a colour of its own');}
// «ذهب الأصيل» / Asil Gold (owner 2026-12-23): Afternoon Gold's values of d80ff933, exactly, under its own id and names.
{const I18N=require('../ui/i18n.js');
 assert.deepEqual(THEME.SETS.asilGold,{stops:['#6fa3d8','#b9c9d9','#ebd7b1','#f6c58a'],accent:'#6fa3d8',mute:'#eddbb9',shape:'dunes'},'Asil Gold keeps the original Afternoon Gold values');
 assert.deepEqual(THEME.palette.asilGold,['#ebd7b1','#6fa3d8'],'Asil Gold: the original Afternoon Gold seed and deep tone');
 assert(!Object.hasOwn(THEME.LEGACY_ACCENT,'asilGold'),'asilGold is not an old id');
 assert.equal(I18N.translations.ar.kxLookAccent_asilGold,'ذهب الأصيل');assert.equal(I18N.translations.en.kxLookAccent_asilGold,'Asil Gold');
 for(const l of ['ar','en'])assert(I18N.translations[l].kxLookAccentAlias_asilGold,'asilGold: '+l+' command-bar words');}
for(const id of ['emberRose','violetNight','cottonCandy','meadow','lagoon'])assert.equal(THEME.SETS[id].stops.length,7,id+' keeps its seven stops');
// The six of 2026-12-06: five stops each, darkest at the top of the window as the designer gave them; the seed is the middle stop,
// the deep tone the darkest; the accent is readable on white (4.5:1) and the calm solid is a clear colour, not a near-white.
{const I18N=require('../ui/i18n.js');
 // Colours preview: Deep Clay folded into Golden Tan (its two deep stops turned from maroon to brown, 2026-12-22, so it reads tan, not rose); Plum and Olive re-tuned to a real plum and a real olive green.
 const six={goldenTan:['#4e3a2c','#7a5535','#ae7c4b','#d6a468','#f3c98f'],
  plum:['#2a1628','#4b2245','#77386c','#a65c93','#d7a0c6'],fairRosy:['#89687e','#bc8792','#dca7ab','#f0c6c2','#fbe6dc'],
  olive:['#3b3d28','#5a6034','#828a4a','#aeb478','#dfe1b6'],periwinkle:['#111047','#363c8e','#5e6ad2','#b3c0ff','#e9eeff']};
 const names={goldenTan:['ذهبي برونزي','Golden Tan'],plum:['برقوقي','Plum'],fairRosy:['وردي ناعم','Fair Rosy'],olive:['زيتوني','Olive'],periwinkle:['خزامي مزرق','Periwinkle']};
 for(const [id,stops] of Object.entries(six)){const set=THEME.SETS[id];
  assert(set,id+' is a ready colour');assert.deepEqual(set.stops,stops,id+' keeps its five stops in the designer\'s order');
  assert.deepEqual(THEME.palette[id],[stops[2],stops[0]],id+': [middle stop, darkest stop]');
  assert(/^#[0-9a-f]{6}$/.test(set.accent)&&THEME.contrast(set.accent)>=4.5,id+': accent '+set.accent+' reads on white');
  assert(/^#[0-9a-f]{6}$/.test(set.mute)&&THEME.contrast(set.mute)>=1.25,id+': calm solid '+set.mute);
  assert(!Object.hasOwn(THEME.LEGACY_ACCENT,id),id+' is not an old id that maps elsewhere');
  assert.equal(I18N.translations.ar['kxLookAccent_'+id],names[id][0],id+': Arabic name');assert.equal(I18N.translations.en['kxLookAccent_'+id],names[id][1],id+': English name');
  for(const l of ['ar','en'])assert(I18N.translations[l]['kxLookAccentAlias_'+id],id+': '+l+' command-bar words');
  assert(!/[A-Za-z]/.test(I18N.translations.ar['kxLookAccent_'+id]+I18N.translations.ar['kxLookAccentAlias_'+id]),id+': no Latin inside the Arabic');
 }}
assert.deepEqual(THEME.SETS.midnight.stops,['#04060f','#0a1024','#14213f','#22355e'],'Midnight as designed');
assert.deepEqual(THEME.SETS.steelSky.stops,['#f3f5f7','#d3d8de','#a4acb6','#5d6670','#1c2128'],'Steel Sky keeps five stops (preview: a cooler, greyer steel)');
assert.equal(THEME.LOOK.accent[1],'firstLight','a new profile opens on First Light');
// Every removed color (the fifteen of 2026-11 and the six before them) is gone and loads as its nearest sky gradient.
for(const [old,now] of Object.entries({morningHaze:'highNoon',blueHour:'duskSky',deepClay:'goldenTan',violet:'duskViolet',blue:'duskSky',teal:'highNoon',green:'afternoonGold',amber:'goldenHour',rose:'firstLight',
 cocoa:'sunsetFire',graphite:'steelSky',lavender:'firstLight',mint:'highNoon',blush:'firstLight',pearl:'highNoon',silver:'steelSky',ash:'steelSky',black:'midnight',
 indigo:'astroDawn',slate:'steelSky',sage:'afternoonGold',gold:'goldenHour',mauve:'duskViolet',orchid:'duskViolet'})){
 assert(!Object.hasOwn(THEME.palette,old),'removed color still in the palette: '+old);
 assert.equal(THEME.normalizeLook({accent:old}).accent,now,'old color '+old+' maps to '+now);
 assert.equal(THEME.migrate({theme:'soft',look:{accent:old}}).look.accent,now);
}
// Gradient buttons and surface tint: new look keys with safe defaults that keep the old look.
const L0=THEME.normalizeLook({tabs:'pill',accentGradient:'on',tabGradient:'on',loadingGradient:'on'});
for(const gone of ['tabs'])assert(!(gone in L0),'removed look key dropped: '+gone);
// Two gradient switches (buttons, loading line). The current tab has one look, so tabGradient is retired (sami, ي3).
assert.deepEqual([...THEME.GRADIENTS],['accentGradient','loadingGradient']);
assert(!('tabGradient' in L0)&&!('tabGradient' in THEME.LOOK),'the tab gradient switch is gone');
// Old saved data with tabGradient and two-point saved gradients opens without an error and loses nothing else.
{const old={accent:'custom',customColor:'#111111',customGradient:['#111111','#eeeeee'],savedGradients:[['#3f74d1','#ffc56a'],['#9479ec','#9fd46e']],tabGradient:false,accentGradient:false,loadingGradient:true};
 const l=THEME.normalizeLook(old);
 assert.deepEqual(l.customGradient,old.customGradient);assert.deepEqual(l.savedGradients,old.savedGradients);
 assert.equal(l.accentGradient,false);assert.equal(l.loadingGradient,true);
 const {sanitizeUiPreferences}=require('../electron/ui-preferences.js');
 const kept=sanitizeUiPreferences({theme:'soft',dashboardLayout:{look:old,savedThemes:[{id:'t1',name:'Old',theme:'soft',look:old}]}});
 assert.deepEqual(kept.dashboardLayout.look.savedGradients,old.savedGradients,'the profile copy keeps the saved gradients');
 assert.deepEqual(kept.dashboardLayout.look.customGradient,old.customGradient);assert.equal(kept.dashboardLayout.savedThemes.length,1);}
for(const key of THEME.GRADIENTS){assert.equal(L0[key],true,key+' defaults on (Zen-style soft gradient)');assert.equal(THEME.normalizeLook({[key]:true})[key],true,key+' keeps true')}
// apply() writes the gradient datasets and, for a custom color only, the four custom accent tokens.
{const el={style:{p:{},setProperty(k,v){this.p[k]=v},removeProperty(k){delete this.p[k]}},dataset:{}};
 THEME.apply(el,{accent:'custom',customColor:'#fbcfe8',tabGradient:true,accentGradient:false});
 assert(!('lookTabGradient' in el.dataset),'no tab gradient dataset, even from an old look');assert.equal(el.dataset.lookAccentGradient,'false');assert.equal(el.dataset.lookAccent,'custom');
 assert(THEME.contrast(el.style.p['--accent-custom'])>=3&&THEME.contrast(el.style.p['--accent-text-custom'])>=4.5,'custom fill 3:1 and ink 4.5:1 on white');
 assert(THEME.contrast(el.style.p['--accent-text-custom-dark'],'#404040')>=4.5,'custom dark ink 4.5:1 on a lifted dark surface');
 assert.equal(el.style.p['--accent-custom-dark'],'#fbcfe8','a pale custom color stays as picked on dark surfaces');
 THEME.apply(el,{accent:'blueHour'});assert(!('--accent-custom' in el.style.p),'palette colors drop the custom tokens');}
assert.deepEqual(THEME.normalizeLook({savedGradients:[['#ABCDEF','x','#111111'],['#abcdef','#111111'],'x']}).savedGradients,[['#abcdef','#111111']],'saved gradients: valid, unique, lower case');
assert.deepEqual(THEME.normalizeLook({customGradient:['#AA0000','#00bb00','#0000cc','#ffffff']}).customGradient,['#aa0000','#00bb00','#0000cc'],'custom gradient: up to three colours');
for(const id of THEME.colors)assert(THEME.SETS[id]&&THEME.SETS[id].stops.length>=4&&THEME.SETS[id].stops.length<=7&&THEME.SETS[id].stops.every(c=>/^#[0-9a-f]{6}$/.test(c))&&(THEME.SETS[id].stops.includes(THEME.SETS[id].accent)||THEME.contrast(THEME.SETS[id].accent,'#ffffff')>=4.5)&&/^#[0-9a-f]{6}$/.test(THEME.SETS[id].mute),'every colour has its gradient and calm solid: '+id);
assert.equal(L0.tint,'none','new users start at «none» (owner 2026-12-21)');assert.equal(L0.fontScale,'100');assert.equal(L0.fontWeight,'regular');
assert.equal(THEME.normalizeLook({fontScale:'120',fontWeight:'medium'}).fontScale,'120');
assert.equal(THEME.normalizeLook({fontScale:'150',fontWeight:'bold',tint:'loud'}).fontScale,'100','unknown values fall back');
assert.equal(THEME.normalizeLook({tint:'loud'}).tint,'none');
// Custom color contrast: the fix keeps the hue, darkens only as far as 4.5:1, and leaves a passing color alone.
assert(THEME.contrast('#c27a15')<4.5);const fixed=THEME.fixContrast('#c27a15');
assert(THEME.contrast(fixed)>=4.5&&THEME.contrast(fixed)<5.2,'fix stops near 4.5:1: '+fixed);
assert.equal(THEME.fixContrast('#2563eb'),'#2563eb');
assert(THEME.contrast(THEME.fixContrast('#fbcfe8'))>=4.5,'even a pale pink is brought to 4.5:1');
assert.equal(THEME.normalizeTheme('script:x'),'soft');
assert.deepEqual(THEME.resolve('soft',true),{dark:false});
assert.deepEqual(THEME.resolve('midnight',false),{dark:true});
assert.deepEqual(THEME.resolve('system',true),{dark:true});
assert.deepEqual(THEME.resolve('system',false),{dark:false});
assert.equal(THEME.normalizeLook({accent:'custom',customColor:'#ABCDEF'}).customColor,'#abcdef');
assert.equal(THEME.normalizeLook({customColor:'red;}'}).customColor,'#5848e8','A custom color is a six-digit hex only');
assert.deepEqual(THEME.colorsOf({accent:'custom',customColor:'#123456'}),{seed:'#123456',accent:'#123456'});
assert.deepEqual(THEME.colorsOf({accent:'custom',customColor:'#123456',customAccent:'#ABCDEF'}),{seed:'#123456',accent:'#abcdef'},'A theme pack keeps a second accent hue');
// A colour tints the window and marks the accent; theme-system.css fixes the lightness per brightness, so a
// colour can never darken a light theme.
for(const id of THEME.colors){
 const c=THEME.colorsOf({accent:id});
 assert.match(c.seed,/^#[0-9a-f]{6}$/,id+' needs a surface seed');
 assert.match(c.accent,/^#[0-9a-f]{6}$/,id+' needs an accent');
}
assert.equal(THEME.cleanLabel('<b>\u202eName</b>'),'bName/b','Theme labels are plain, bidi-safe display text');
{const el={style:{setProperty(){}},dataset:{lookAccentGradient:'on',lookTabGradient:'on',lookLoadingGradient:'on'}};
 THEME.apply(el,{fontScale:'110',fontWeight:'medium'},false);
 assert.equal(el.dataset.fontScale,'110');assert.equal(el.dataset.fontWeight,'medium');
 // A stale 'on' from an old build is rewritten as the real value.
 for(const k of ['lookAccentGradient','lookLoadingGradient'])assert.equal(el.dataset[k],'true','gradient dataset rewritten: '+k);}
assert.deepEqual([...THEME.choices],['soft','midnight','system']);
assert.deepEqual(THEME.savedMode({theme:'soft',dashboardLayout:{look:{darkTone:'standard'}}},true),{dark:false});
// Main-process readers take the saved choice from one place: theme at the top, look under dashboardLayout.
assert.deepEqual(THEME.savedMode({theme:'system'},true),{dark:true});
assert.deepEqual(THEME.savedMode(undefined,true),THEME.resolve(undefined,true));
for(const file of require('./electron-files.js').electronFiles()){
 const source=fs.readFileSync(path.join(__dirname,'..','electron',file),'utf8');
 assert(!/uiPreferences\??\.(theme|look)\b|uiPreferences\??\.dashboardLayout\??\.look\b/.test(source),file+': read the saved theme with THEME.saved()/savedMode(), not from store.uiPreferences directly');
}
for(const [seed,accent] of Object.values(THEME.palette))assert(/^#[0-9a-f]{6}$/.test(seed)&&/^#[0-9a-f]{6}$/.test(accent));
console.log('PASS theme contract: '+used.size+' custom properties read are all defined, three brightness choices, twenty-two ready gradients (three look-alikes folded, 2026-12-21) with the twenty-one removed colours mapped, gradient buttons, surface tint, custom color contrast, legacy migration.');

// Hand-written colors: in the shell's own stylesheets a color is a theme token. A literal hex is allowed only where
// the color is intentional and fixed: token definitions themselves, the red close button and failure marks, account
// and tab-group colors, file-type badges, the private badge, wallpaper thumbnails, Home and clock faces, high
// contrast, the safe-mode banner and
// the red and yellow card marks of «My clubs» live hints (a referee's card is that colour in every theme).
{
 const fs=require('fs'),path=require('path');
 const allowed=/windowClose|data-acc-color|file-badge|private-badge|kx-wall-thumb|kx-wallpaper-tile|clock-style|dashboard-main|lp-clock|kx-high-contrast|safe-mode-banner|kx-vault-text\.danger|tab-group|tab-failed-symbol|kc-hint-red|kc-hint-yellow/;
 const stray=[];
 for(const file of ['experience-v2.css','first-run.css','tab-management.css']){
  const css=fs.readFileSync(path.join(__dirname,'..','ui',file),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  for(const [,selector,body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
   for(const decl of body.split(';')){
    const d=decl.trim();
    if(!/#[0-9a-f]{3,8}\b/i.test(d)||d.startsWith('--'))continue;
    if(!allowed.test(selector))stray.push(file+': '+selector.trim().slice(0,60)+' { '+d.slice(0,60)+' }');
   }
  }
 }
 assert.deepEqual(stray,[],'hand-written colors outside the theme tokens:\n'+stray.join('\n'));
 console.log('PASS hand-written colors: experience-v2.css, first-run.css and tab-management.css use theme tokens outside the intentional fixed colors.');
}
// The same rule over the zen sheet, Home, the design settings, the settings cards and design v2 (owner, 2026-12-04,
// audit S5), where rgb()/rgba() greys and whites count too. Kept as is (owner's list): ×/close/delete buttons, the
// window close, the destructive red and the primary/action buttons, shadows (box-shadow, text-shadow, drop-shadow),
// masks (alpha only, no colour on screen), the white Home search box and its suggestions, the colour swatches (tab-group
// hues) and the custom colour picker. Token definitions (--name:value) are the theme's own and stay allowed.
{
 const fs=require('fs'),path=require('path');
 const keep=/windowClose|close|-x\b|danger|\.primary|bm-primary|pw-primary|hb-search|home-search|homeSuggest|gp-color|group-hue|tab-group|kx-grad/;
 const grey=s=>{const m=s.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/);if(!m)return false;const v=[+m[1],+m[2],+m[3]];return Math.max(...v)-Math.min(...v)<=16};
 const files=['zen-sheet.css','home-brave.css','design-settings.css','settings-cards.css','design-v2.css'],stray=[];
 for(const file of files){
  const css=fs.readFileSync(path.join(__dirname,'..','ui',file),'utf8').replace(/\r\n/g,'\n').replace(/\/\*[\s\S]*?\*\//g,'');
  for(const [,selector,body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))for(const decl of body.split(';')){
   const d=decl.replace(/url\((["'])data:[\s\S]*?\1\)/g,'url()').trim(),prop=d.split(':')[0].trim();
   if(!d||d.startsWith('--')||/shadow|^(-webkit-)?mask/.test(prop)||(prop==='filter'&&/drop-shadow/.test(d)))continue;
   if(!/#[0-9a-f]{3,8}\b/i.test(d)&&!(d.match(/rgba?\([^)]*\)/gi)||[]).some(grey))continue;
   if(!keep.test(selector))stray.push(file+': '+selector.trim().replace(/\s+/g,' ').slice(0,60)+' { '+d.slice(0,70)+' }');
  }
 }
 assert.deepEqual(stray,[],'hand-written colors (hex, rgb/rgba greys) outside the theme tokens:\n'+stray.join('\n'));
 console.log('PASS hand-written colors: '+files.join(', ')+' use theme tokens (hex and rgb/rgba greys) outside close/delete, destructive red, primary buttons, shadows, masks, the white Home search box, swatches and the colour picker.');
}
