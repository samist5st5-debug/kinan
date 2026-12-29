/* One theme model for the shell, the main process and the Hark card.
   The theme id is only 'soft' (light, the default for a new profile), 'midnight' (dark) or 'system' (follows
   Windows). */
(function(root){
 'use strict';
 // The three choices the user sees; any other id reads as the light theme.
 const choices=Object.freeze(['soft','midnight','system']);
 const themes=choices;
 // Colours preview (2026-12-21): Morning Haze, Blue Hour and Deep Clay folded into High Noon, Dusk Sky and Golden Tan; Afternoon
 // Gold, Golden Hour, Astro Dawn (now a night sea), Olive, Plum, Steel Sky and Graphite Mist re-tuned; First Light and Cotton
 // Candy take an accent of their own.
 // The ready colours: eleven sky gradients (sami, 2026-12-04), replacing the fifteen of 2026-11-24/25, and six more the same
 // day (Ember Rose, Violet Night, Cotton Candy, Meadow, Lagoon, then Graphite Mist), and six on 2026-12-06 (Golden Tan, Deep Clay,
 // Plum, Fair Rosy, Olive, Periwinkle). Each set keeps its stops in the designer's order, 0% at the top
 // of the window to 100% at the bottom (180deg): four stops each, five for Steel Sky, seven for the 2026-12-04 additions, five for the 2026-12-06 ones. Each color: [surface seed, deep tone]: the seed tints the surfaces (the middle stop, or the
 // most colourful one when the middle is near grey), the deep tone is the darkest stop.
 const palette=Object.freeze({
  firstLight:['#f2a7a0','#4b5e9c'],
  astroDawn:['#145a6b','#05161f'],
  sunsetFire:['#e8554a','#2b1b4a'],
  afternoonGold:['#ecbd5c','#d49327'],
  goldenHour:['#f8995a','#e8703f'],
  midnight:['#14213f','#04060f'],
  duskViolet:['#8c4f8e','#141b3d'],
  highNoon:['#a9cff3','#2d7fd3'],
  steelSky:['#a4acb6','#1c2128'],
  // Five more (sami, 2026-12-04, sampled from the user's pictures): seven stops each, every stop used.
  emberRose:['#a62d2d','#241c26'],
  violetNight:['#863eb9','#16102f'],
  cottonCandy:['#c9aeed','#c9aeed'],
  meadow:['#9cba74','#496c44'],
  lagoon:['#83c4b2','#4c8282'],
  graphiteMist:['#a29e97','#77736e'],
  // Six more (sami, 2026-12-06, from the designer): five stops each, darkest at the top of the window as given; seed the middle
  // stop, deep tone the darkest.
  goldenTan:['#ae7c4b','#4e3a2c'],
  plum:['#77386c','#2a1628'],
  fairRosy:['#dca7ab','#89687e'],
  olive:['#828a4a','#3b3d28'],
  periwinkle:['#5e6ad2','#111047'],
  // Dusk Sky (2026-12-21): seed the lavender middle, deep tone the dusk blue. The seed stays the first version's lavender
  // (owner 2026-12-22: the windows keep their tint exactly) while the stops below spread wider.
  duskSky:['#a4afc4','#6a80ad'],
  // «ذهب الأصيل» / Asil Gold (owner 2026-12-23): Afternoon Gold («ذهب العصر») as it was shipped since 2026-12-03 (d80ff933),
  // kept as its own colour with the very same values, so it stays when Afternoon Gold itself is retuned.
  asilGold:['#ebd7b1','#6fa3d8']
 });
 // The gradient behind each colour: its stops (top to bottom), its accent (the stop with the most colour in OKLCH; for Steel Sky its slate rather than its near-black, so a set that
 // opens on near-black or near-white still marks tabs and selections in its own hue), its calm solid wallpaper and the
 // shape of its abstract wallpaper (home-appearance.js draws it). The shell (bars, side panel, vertical list) is washed
 // with these stops.
 const SETS=Object.freeze({
  firstLight:{stops:['#4b5e9c','#a58cb8','#f2a7a0','#ffd3a5'],accent:'#784f90',mute:'#f9d3d0',shape:'folds'},
  astroDawn:{stops:['#05161f','#0b2e3d','#145a6b','#3d8f9c'],accent:'#15687c',mute:'#a9c6cc',shape:'rings'},
  sunsetFire:{stops:['#2b1b4a','#8a2f5e','#e8554a','#ffb45e'],accent:'#e8554a',mute:'#f4aaa5',shape:'petals'},
  afternoonGold:{stops:['#fbf1d6','#f6dc9c','#ecbd5c','#d49327'],accent:'#8d6300',mute:'#f0e1c6',shape:'dunes'},
  goldenHour:{stops:['#ffe0a3','#ffc07a','#f8995a','#e8703f'],accent:'#c94e0c',mute:'#fbd9bd',shape:'orbs'},
  midnight:{stops:['#04060f','#0a1024','#14213f','#22355e'],accent:'#22355e',mute:'#8a909f',shape:'rings'},
  duskViolet:{stops:['#141b3d','#3d2c6b','#8c4f8e','#e58a86'],accent:'#8c4f8e',mute:'#c6a7c7',shape:'prism'},
  highNoon:{stops:['#2d7fd3','#5fa4e8','#a9cff3','#e9f4fd'],accent:'#2d7fd3',mute:'#c7e0f7',shape:'arcs'},
  steelSky:{stops:['#f3f5f7','#d3d8de','#a4acb6','#5d6670','#1c2128'],accent:'#434f58',mute:'#d6dadf',shape:'prism'},
  emberRose:{stops:['#241c26','#3e1014','#701a1a','#a62d2d','#bb4847','#c56e6b','#e29c9c'],accent:'#a62d2d',mute:'#f6dcdc'},
  violetNight:{stops:['#16102f','#241348','#522684','#863eb9','#b43fa6','#e765a3','#df8fbc'],accent:'#7928c2',mute:'#efdcf3'},
  cottonCandy:{stops:['#fbc9e5','#ffb9e2','#e6afe4','#c9aeed','#bbc0ff','#acceff','#c2def9'],accent:'#725cb8',mute:'#ecd8f3'},
  meadow:{stops:['#ecead4','#e0e9be','#c0d499','#9cba74','#80aa60','#538244','#496c44'],accent:'#538244',mute:'#dfe8c6'},
  lagoon:{stops:['#e3f8ef','#cef5e7','#a8dfce','#83c4b2','#73bfb1','#529a94','#4c8282'],accent:'#2f7471',mute:'#d0ebe2'},
  graphiteMist:{stops:['#dcdad6','#cbc8c3','#b6b2ac','#a29e97','#8f8b85','#86827c','#77736e'],accent:'#625d56',mute:'#e6e4e0'}
,
  // 2026-12-06: the accent is the most colourful in OKLCH of the stops and the designer's blush (Periwinkle: its primary),
  // darkened by fixContrast to 4.5:1 on white where needed - except Golden Tan and Olive, whose accent comes from their own
  // gradient stops only (owner, 2026-12-06 10:48: they read gold and olive, not rust); the calm solid is the seed's hue at OKLCH L 0.915, chroma
  // 0.45 of the seed's (at most 0.04), like the 2026-12-04 solids.
  goldenTan:{stops:['#4e3a2c','#7a5535','#ae7c4b','#d6a468','#f3c98f'],accent:'#a6682d',mute:'#f8ddc9'},
  plum:{stops:['#2a1628','#4b2245','#77386c','#a65c93','#d7a0c6'],accent:'#863359',mute:'#efdbe8'},
  fairRosy:{stops:['#89687e','#bc8792','#dca7ab','#f0c6c2','#fbe6dc'],accent:'#c8485e',mute:'#f5dcdd'},
  olive:{stops:['#3b3d28','#5a6034','#828a4a','#aeb478','#dfe1b6'],accent:'#626921',mute:'#e4e5cc'},
  periwinkle:{stops:['#111047','#363c8e','#5e6ad2','#b3c0ff','#e9eeff'],accent:'#5e6ad2',mute:'#dbe1fe'},
  // Dusk Sky (2026-12-21): a dusk sky. A straight stop list cannot draw its peach glow left of centre, so the set also
  // carries the sky itself (backdrop: CSS gradient layers; owner 2026-12-21: the warmth also glows high up, under the search
  // box and as a hint at the top edge, not only at the bottom), shown where a background shows (Home, behind the setup
  // window); the bars are the same soft gradient as every set's (fabricStops; owner 2026-12-21: no glass). The dark one is the same sky after nightfall.
  // stops (dusk blue, lavender, rose, peach glow; owner 2026-12-22: the two ends clearly apart, so the gradient reads) keep the wash rule, the buttons and the picker in the same colours.
  duskSky:{stops:['#6a80ad','#8194c1','#a7adc9','#d3bcbd','#e6c6b0'],accent:'#4f5d86',mute:'#dcdfe8',
   backdrop:{light:'radial-gradient(60% 36% at 50% 30%,rgb(255 214 190 / 0.42),rgb(255 214 190 / 0.17) 55%,rgb(255 214 190 / 0)),linear-gradient(rgb(240 212 204 / 0.22) 10%,rgb(240 212 204 / 0) 36%),radial-gradient(40.2% 66.6% at 42.4% 51.6%,rgb(255 208 178 / 0.52),rgb(255 208 178 / 0.22) 50%,rgb(255 208 178 / 0)),radial-gradient(31% 17.3% at 3.1% 100%,rgb(232 222 214 / 0.9),rgb(232 222 214 / 0)),linear-gradient(90deg,rgb(112 130 178 / 0.16),rgb(112 130 178 / 0) 17.9%,rgb(20 28 60 / 0) 76.9%,rgb(20 28 60 / 0.12)),linear-gradient(in oklab,#6a80ad,#8194c1,#a7adc9,#c9b8c2,#e2c6b3)',
    dark:'radial-gradient(60% 36% at 50% 30%,rgb(190 132 118 / 0.28),rgb(190 132 118 / 0.11) 55%,rgb(190 132 118 / 0)),linear-gradient(rgb(150 112 110 / 0.14) 10%,rgb(150 112 110 / 0) 36%),radial-gradient(40.2% 66.6% at 42.4% 51.6%,rgb(192 128 112 / 0.36),rgb(192 128 112 / 0.14) 50%,rgb(192 128 112 / 0)),radial-gradient(31% 17.3% at 3.1% 100%,rgb(64 66 74 / 0.6),rgb(64 66 74 / 0)),linear-gradient(90deg,rgb(44 58 104 / 0.24),rgb(44 58 104 / 0) 17.9%,rgb(0 0 0 / 0) 76.9%,rgb(0 0 0 / 0.22)),linear-gradient(in oklab,#121a33,#1a2443,#27304d,#362f46,#3b2f35)'}},
  asilGold:{stops:['#6fa3d8','#b9c9d9','#ebd7b1','#f6c58a'],accent:'#6fa3d8',mute:'#eddbb9',shape:'dunes'}
 });
 // Older ids, mapped onto the nearest sky gradient: the fifteen of 2026-11 and the six before them.
 const LEGACY_ACCENT=Object.freeze({violet:'duskViolet',blue:'duskSky',teal:'highNoon',green:'afternoonGold',amber:'goldenHour',
  rose:'firstLight',cocoa:'sunsetFire',graphite:'steelSky',lavender:'firstLight',mint:'highNoon',blush:'firstLight',
  pearl:'highNoon',silver:'steelSky',ash:'steelSky',black:'midnight',
  indigo:'astroDawn',slate:'steelSky',sage:'afternoonGold',gold:'goldenHour',mauve:'duskViolet',orchid:'duskViolet',
  // Colours preview 2026-12-21: three look-alike sets fold into the one they doubled.
  morningHaze:'highNoon',blueHour:'duskSky',deepClay:'goldenTan'});
 const colors=Object.freeze(Object.keys(palette));
 const LOOK=Object.freeze({accent:[[...colors,'custom'],'firstLight'],font:[['plex','system','cairo','tahoma','rubik','almarai','local'],'plex'],
  density:[['compact','normal','comfortable'],'normal'],radius:[['sharp','soft','round'],'soft'],
  // Text size as a percentage of the base size, and the weight of body text (design v2).
  fontScale:[['90','100','110','120'],'100'],fontWeight:[['regular','medium'],'regular'],iconStroke:[['thin','light','regular'],'light'],
  // How deep the dark theme is: the default near-black, Chrome's dim grey, or a softer charcoal grey.
  darkTone:[['standard','dim','gray'],'standard'],
  // How much of the chosen colour shows, four levels (owner 2026-12-22): «none» (the default for a new profile) keeps the
  // windows and surfaces neutral while the bars wear the set's own soft gradient; «soft», «medium» and «strong» tint the
  // windows as before (TINT_K, unchanged) and give the bars a step more of the colour each (equal steps to the eye).
  tint:[['none','soft','medium','strong'],'none'],
  // The two gradient switches: buttons, switches and selection checks; the loading line and progress bars. The current
  // tab has one look (an accent rim), so the old tabGradient key is dropped from a saved look.
  accentGradient:[[true,false],true],loadingGradient:[[true,false],true],
  // «My colour on Home»: the picker's gradient painted over the saved wallpaper, which stays saved (home-appearance.js).
  homeGradient:[[true,false],false],
  // The rule the gradient picker keeps between its dots (kinan-experience.js HARMONY).
  gradientHarmony:[['single','free','complementary','analogous1','analogous','split','triadic'],'free']});
 // The look keys that are gradients, in the order the Colors page draws their switches.
 const GRADIENTS=Object.freeze(['accentGradient','loadingGradient']);
 const HEX=/^#[0-9a-f]{6}$/i;
 // Theme pack labels are display text only: no controls, bidi overrides or markup, and a short fixed limit.
 const LABEL_STRIP=/[\u0000-\u001f\u007f‪-‮⁦-⁩<>]/g;
 const cleanLabel=value=>String(value==null?'':value).replace(LABEL_STRIP,'').replace(/\s+/g,' ').trim().slice(0,64);
 const normalizeTheme=value=>themes.includes(value)?value:'soft';
 function normalizeLook(value){
  const v=value&&typeof value==='object'?{...value}:{},out={};
  if(Object.hasOwn(LEGACY_ACCENT,v.accent))v.accent=LEGACY_ACCENT[v.accent];
  for(const [key,[values,fallback]] of Object.entries(LOOK))out[key]=values.includes(v[key])?v[key]:fallback;
  out.customColor=HEX.test(v.customColor||'')?v.customColor.toLowerCase():'#5848e8';
  // A theme pack may keep a second hue for the accent while customs stay one hue unless it is set.
  out.customAccent=HEX.test(v.customAccent||'')?v.customAccent.toLowerCase():'';
  out.themeName=cleanLabel(v.themeName);
  // The custom gradient from the gradient picker: one to three colours, light to deep; its first colour is customColor.
  const stops=list=>(Array.isArray(list)?list:[]).filter(c=>HEX.test(c||'')).map(c=>c.toLowerCase()).slice(0,3);
  out.customGradient=stops(v.customGradient);if(!out.customGradient.length)out.customGradient=[out.customColor];
  // Gradients the person saved from the picker, newest first (up to eight), each one to three colours.
  out.savedGradients=[];for(const g of Array.isArray(v.savedGradients)?v.savedGradients:[]){const x=stops(g);if(x.length&&!out.savedGradients.some(y=>y.join()===x.join()))out.savedGradients.push(x);if(out.savedGradients.length>=8)break}
  // A font the user picked from this computer: a family name only (letters, digits, spaces, dots, dashes, brackets),
  // quoted when applied. Without a name the "local" choice has nothing to show and falls back to the default.
  out.fontLocal=String(v.fontLocal==null?'':v.fontLocal).replace(/[^\p{L}\p{N} _.\-()]/gu,'').replace(/\s+/g,' ').trim().slice(0,64);
  if(out.font==='local'&&!out.fontLocal)out.font=LOOK.font[1];
  return out;
 }
 function migrate(pref){
  const out={...pref};
  out.theme=normalizeTheme(out.theme);
  out.look=normalizeLook(out.look);
  return out;
 }
 function resolve(theme,systemDark){
  const t=normalizeTheme(theme);
  return{dark:t==='midnight'||(t==='system'&&!!systemDark)};
 }
 // The main process keeps the shell's choice in store.uiPreferences: the theme at its top level and the look
 // (accent, tint, ...) under dashboardLayout. Every main-process reader goes through here.
 function saved(uiPreferences){
  return migrate({theme:uiPreferences?.theme,look:uiPreferences?.dashboardLayout?.look});
 }
 function savedMode(uiPreferences,systemDark){
  const s=saved(uiPreferences);return resolve(s.theme,systemDark);
 }
 // The one source of the interface colours, from the chosen points: one to three picked ones, or the three stops of a
 // ready colour. theme-system.css fixes the lightness of every surface per brightness and clamps the chroma hard, so the
 // seed (the middle point) only tints: it can never darken a light theme.
 // The accent (icons, borders, selection, the current tab) is the FIRST point's hue; only its brightness moves, for
 // contrast (here for a ready colour, per surface in apply() for a picked one). A theme pack may keep a second accent of
 // its own; a saved customAccent that repeats one of the points is the old picker's «deepest colour» and is not one.
 function uiColors(look){
  const l=normalizeLook(look),custom=l.accent==='custom',points=custom?l.customGradient:SETS[l.accent].stops;
  return{points,seed:custom?points[Math.floor(points.length/2)]:palette[l.accent][0],
   accent:!custom?fixContrast(SETS[l.accent].accent||points[0]):l.customAccent&&!points.includes(l.customAccent)?l.customAccent:points[0]};
 }
 function colorsOf(look){const c=uiColors(look);return{seed:c.seed,accent:c.accent}}
 // The stops, calm solid and abstract shape of the chosen colour; a custom gradient makes its own solid from its middle.
 function gradientOf(look){
  const l=normalizeLook(look);
  if(l.accent!=='custom')return SETS[l.accent];
  const stops=uiColors(l).points,mid=stops[Math.floor(stops.length/2)];
  return{stops,mute:mixHex(mid,'#ffffff',.45),shape:'folds'};
 }
 // How much of the colour reaches the surfaces, per level (theme-system.css --tint-k scales every surface token by it).
 const TINT_K=Object.freeze({none:0,soft:1,medium:2.4,strong:5.5});
 // The windows and surfaces keep the surface tint of TINT_K exactly as before (owner 2026-12-22; theme-system.css and
 // pageColor). The bars always wear the set's colour, «none» included, one equal step more per level (BAR_STEP, CIEDE2000,
 // tuned on all sets). tintOf gives the set's hue (its accent: the stop with the most colour), the level's step times how
 // coloured the set is (--tint-c, --tint-s: the address row and the current tab, --bar-2) and the bars' step (--tint-c-bar).
 const TINT_STEP=Object.freeze({none:0,soft:1,medium:2,strong:3}),TINT_CAP=Object.freeze({light:.042,dark:.034});
 const BAR_STEP=Object.freeze({none:.4,soft:.58,medium:.78,strong:1});
 function tintOf(look){
  const l=normalizeLook(look),[,a,b]=toOklab(colorsOf(l).accent),C=Math.hypot(a,b),own=Math.min(1,Math.max(0,(C-.015)/.05));
  const r=v=>Math.round(v*1000)/1000;
  return{h:Math.round(((Math.atan2(b,a)*180/Math.PI)+360)%360*10)/10,s:TINT_STEP[l.tint],c:r(TINT_STEP[l.tint]*own),bar:r(BAR_STEP[l.tint]*own),soft:r(own*TINT_STEP.soft),barSoft:r(own*BAR_STEP.soft)};
 }
 // The bars (tab row, toolbar, bookmarks row, vertical rail, side panel) are never one flat colour: a soft gradient from the
 // top of the window down, through the set's own stops (KINAN's blend between them), drawn in window coordinates so the
 // tab row, the toolbar and the rail run on with no seam. The top 132px (the bars) show the first 60% of the set's run, so the
 // gradient reads in the bars themselves. Each point's hue is at least half-way to the accent's (all the way for a weakly
 // coloured stop), so a dark brown top stop does not turn the bars pink and two sets with a similar dark top keep their own
 // hue. Each point keeps ONE lightness per place for every set (the top
 // a little deeper, lighter going down), so every set reads equally light and the icon ink keeps >= 5.2:1; the hue is the
 // stop's own (the accent's where a stop is near grey); the chroma is the level's step of one cap, scaled by how coloured
 // the stop is (a near-black or near-white stop of a coloured set keeps 0.6 of the cap in its accent hue, so the bars never read grey) and kept inside sRGB. «none» keeps 0.4 of «strong» (BAR_STEP), so the bars always wear the set.
 const BAR_AT=Object.freeze([0,.3,.6,.8,1]),BAR_POS=Object.freeze(['0px','46px','132px','55%','100%']),BAR_FADE=Object.freeze([1,1,.95,.85,.8]);
 const BAR_L=Object.freeze({light:[.872,.886,.902,.915,.928],dark:[.285,.272,.258,.246,.236]}),BAR_CAP=Object.freeze({light:.05,dark:.058});
 const DARK_LIFT=Object.freeze({standard:0,dim:.065,gray:.13});
 const rawOklab=(L,A,B)=>{const p=[L+.3963377774*A+.2158037573*B,L-.1055613458*A-.0638541728*B,L-.0894841775*A-1.2914855480*B].map(v=>v**3);
  return[4.0767416621*p[0]-3.3077115913*p[1]+.2309699292*p[2],-1.2684380046*p[0]+2.6097574011*p[1]-.3413193965*p[2],-.0041960863*p[0]-.7034186147*p[1]+1.7076147010*p[2]]};
 function gamutC(L,h){let lo=0,hi=.3;for(let i=0;i<22;i++){const m=(lo+hi)/2,r=rawOklab(L,m*Math.cos(h),m*Math.sin(h));if(r.every(v=>v>=0&&v<=1))lo=m;else hi=m}return lo}
 function rampAt(points,t){
  const r=ramp(points);let j=r.findIndex(x=>x[1]>=t);if(j<=0)return r[Math.max(j,0)][0];
  const a=r[j-1],b=r[j];return blend(a[0],b[0],(t-a[1])/(b[1]-a[1]||1));
 }
 function fabricStops(look,dark){
  const l=normalizeLook(look),tone=dark?'dark':'light',lift=dark?DARK_LIFT[l.darkTone]||0:0,step=BAR_STEP[l.tint]||0;
  const [,aa,ab]=toOklab(colorsOf(l).accent),accH=Math.atan2(ab,aa),points=gradientOf(l).stops,floor=.6*Math.min(1,Math.max(0,(Math.hypot(aa,ab)-.015)/.05));
  const Ls=BAR_L[tone];
  return BAR_AT.map((t,i)=>{
   const [,a,b]=toOklab(rampAt(points,t)),c=Math.hypot(a,b),own=Math.atan2(b,a),pull=Math.max(.5,1-Math.min(1,c/.12)),h=c<.02?accH:own+Math.atan2(Math.sin(accH-own),Math.cos(accH-own))*pull,L=Ls[i]+lift;
   // The level scales the point's full colour after the sRGB clip, so the three levels stay equal steps at every point.
   const C=step*Math.min(BAR_CAP[tone]*BAR_FADE[i]*Math.min(1,Math.max(floor,c/.06)),gamutC(L,h)*.9);
   return fromOklab(L,C*Math.cos(h),C*Math.sin(h));
  });
 }
 const fabricCss=list=>list.map((hex,i)=>hex+' '+BAR_POS[i]).join(',');
 const mixHex=(a,b,t)=>'#'+[0,8,16].map(k=>{const x=parseInt(a.slice(1),16)>>(16-k)&255,y=parseInt(b.slice(1),16)>>(16-k)&255;return Math.round(x+(y-x)*t).toString(16).padStart(2,'0')}).join('');
 // UI audit C8: an accent whose hue is within 25° of the danger red (#c33c52, experience-v2.css --danger-fill) and
 // clearly coloured reads as failure, so status marks (download badge, progress) go neutral (zen-sheet.css).
 const DANGER_HUE=351;
 function hueOf(hex){
  const m=/^#?([0-9a-f]{6})$/i.exec(String(hex||'').trim());if(!m)return null;
  const n=parseInt(m[1],16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255,max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
  if(!d)return {h:0,s:0};
  const l=(max+min)/2,sat=d/(1-Math.abs(2*l-1));
  let h=max===r?((g-b)/d)%6:max===g?(b-r)/d+2:(r-g)/d+4;h*=60;if(h<0)h+=360;
  return {h,s:sat};
 }
 function nearDanger(hex){const c=hueOf(hex);if(!c||c.s<.35)return false;const d=Math.abs(c.h-DANGER_HUE)%360;return Math.min(d,360-d)<=25}
 function apply(element,look,dark){
  if(!element?.style)return;
  const c=uiColors(look),st=c.points;
  // --hue-a/m/b: the colour's own gradient for the shell wash and the wallpapers (the controls keep --grad-a/b of the accent).
  element.style.setProperty('--hue-a',st[0]);element.style.setProperty('--hue-m',st[Math.floor(st.length/2)]);element.style.setProperty('--hue-b',st[st.length-1]);
  // Buttons, switches and checks carry every chosen point (--grad-btn), with one ink that reads on all of it.
  element.style.setProperty('--wash-stops',washColors(look,!!dark).join(','));
  // The selected Home wallpaper still shows colour when window surfaces have no tint.
  element.style.setProperty('--home-wash-stops',normalizeLook(look).tint==='none'?washColors(look,!!dark,{home:true}).join(','):'var(--wash-stops)');
  const bg=buttonGradient(st);
  element.style.setProperty('--grad-btn',bg.ramp);element.style.setProperty('--grad-a',bg.a);element.style.setProperty('--grad-b',bg.b);element.style.setProperty('--grad-ink',bg.ink);if(bg.ink===INK_DARK)element.style.setProperty('--grad-tick','#ffffff');else element.style.removeProperty('--grad-tick');
  element.style.setProperty('--seed',c.seed);element.style.setProperty('--accent-base',c.accent);
  const l=normalizeLook(look);
  element.style.setProperty('--kx-local-font',JSON.stringify(l.fontLocal));
  element.dataset.darkTone=l.darkTone;element.dataset.lookTint=l.tint;
  const bar=fabricStops(l,!!dark);element.style.setProperty('--bar-stops',fabricCss(bar));element.style.setProperty('--bar-low',bar[2]);
  const tint=tintOf(l);element.style.setProperty('--tint-h',String(tint.h));element.style.setProperty('--tint-c',String(tint.c));element.style.setProperty('--tint-c-soft',String(tint.soft));element.style.setProperty('--tint-s',String(tint.s));
  element.style.setProperty('--tint-c-bar',String(tint.bar));element.style.setProperty('--tint-c-bar-soft',String(tint.barSoft));
  element.dataset.fontScale=l.fontScale;element.dataset.fontWeight=l.fontWeight;element.dataset.iconStroke=l.iconStroke;
  // data-look-accent-gradient / data-look-loading-gradient = "true"|"false" (design-settings.css).
  for(const key of GRADIENTS)element.dataset['look'+key[0].toUpperCase()+key.slice(1)]=String(l[key]);
  element.dataset.lookAccent=l.accent;
  // A set that carries its own sky (Dusk Sky): the sky for theme-backdrop.css, per brightness.
  const sky=l.accent!=='custom'&&SETS[l.accent].backdrop;
  if(sky){element.style.setProperty('--backdrop',sky[dark?'dark':'light']);element.dataset.lookBackdrop='true'}
  else{element.style.removeProperty?.('--backdrop');delete element.dataset.lookBackdrop}
  element.dataset.accentNearDanger=String(nearDanger(c.accent));
  // A custom color shows as picked (theme-system.css clamps the palette accents' lightness, which made every custom
  // color look alike): the fill moves only as far as WCAG needs for a control on the surface (3:1), the ink used as
  // text and icons as far as 4.5:1, each for light and for dark surfaces, keeping the hue and saturation.
  // design-settings.css maps them onto --accent / --accent-text while body[data-look-accent="custom"].
  const custom=l.accent==='custom'?c.accent:'';
  const tokens={'--accent-custom':[LIGHT_SURFACE,3],'--accent-custom-dark':[DARK_SURFACE,3],
   '--accent-text-custom':[LIGHT_SURFACE,4.5],'--accent-text-custom-dark':[DARK_SURFACE,4.5]};
  for(const [name,[against,target]] of Object.entries(tokens))
   if(custom)element.style.setProperty(name,fixContrast(custom,target,against));else element.style.removeProperty?.(name);
 }
 // WCAG contrast for the custom color: the accent is text and icons on light surfaces, so it should reach 4.5:1
 // on white. fixContrast keeps the hue and the saturation (HSL) and moves only the lightness, in 1% steps, until it
 // does: darker against a light surface, lighter against a dark one. DARK_SURFACE is a lifted dark surface, so the
 // result also reads on the dim and gray dark tones.
 const LIGHT_SURFACE='#ffffff',DARK_SURFACE='#404040';
 function toHsl(hex){
  const n=parseInt(hex.slice(1),16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255,max=Math.max(r,g,b),min=Math.min(r,g,b),l=(max+min)/2,d=max-min;
  if(!d)return[0,0,l];
  return[(max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4)*60,d/(1-Math.abs(2*l-1)),l];
 }
 function fromHsl(h,s,l){
  const a=s*Math.min(l,1-l),f=n=>{const k=(n+h/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1))};
  return '#'+[f(0),f(8),f(4)].map(x=>Math.round(Math.min(1,Math.max(0,x))*255).toString(16).padStart(2,'0')).join('');
 }
 const channel=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};
 const luminance=hex=>{const n=parseInt(hex.slice(1),16);return .2126*channel(n>>16&255)+.7152*channel(n>>8&255)+.0722*channel(n&255)};
 function contrast(a,b='#ffffff'){
  if(!HEX.test(a||'')||!HEX.test(b||''))return 0;
  const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);
 }
 function fixContrast(hex,target=4.5,against=LIGHT_SURFACE){
  if(!HEX.test(hex||''))return '#5848e8';
  if(!HEX.test(against||''))against=LIGHT_SURFACE;
  const [h,s,l]=toHsl(hex),up=luminance(against)<.18;let out=hex.toLowerCase();
  for(let i=1;i<=100&&contrast(out,against)<target;i++)out=fromHsl(h,s,Math.min(1,Math.max(0,l+(up?i:-i)/100)));
  return out;
 }
 // KINAN's blend of two colours. A straight line in OKLab turns opposite colours (blue and amber) into grey in the
 // middle, and going all the way round the hue circle shows colours nobody chose. So the hue takes the short way, the
 // lightness runs straight, and the chroma follows the straight line but never drops under half of the two ends' own.
 // A grey end has no hue, so the other end's is kept.
 function toOklab(hex){
  const n=parseInt(hex.slice(1),16),[r,g,b]=[n>>16&255,n>>8&255,n&255].map(channel);
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  return[.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.4285922050*m+.4505937099*s,.0259040371*l+.7827717662*m-.8086757660*s];
 }
 function fromOklab(L,A,B){
  const p=[L+.3963377774*A+.2158037573*B,L-.1055613458*A-.0638541728*B,L-.0894841775*A-1.2914855480*B].map(v=>v**3);
  const rgb=[4.0767416621*p[0]-3.3077115913*p[1]+.2309699292*p[2],-1.2684380046*p[0]+2.6097574011*p[1]-.3413193965*p[2],-.0041960863*p[0]-.7034186147*p[1]+1.7076147010*p[2]];
  return'#'+rgb.map(v=>{v=Math.min(1,Math.max(0,v));v=v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;return Math.round(v*255).toString(16).padStart(2,'0')}).join('');
 }
 function blend(a,b,t){
  const x=toOklab(a),y=toOklab(b),run=(p,q)=>p+(q-p)*t,cx=Math.hypot(x[1],x[2]),cy=Math.hypot(y[1],y[2]);
  const hx=Math.atan2(x[2],x[1]),hy=Math.atan2(y[2],y[1]),turn=Math.atan2(Math.sin(hy-hx),Math.cos(hy-hx));
  const h=cx<.02?hy:cy<.02?hx:hx+turn*t,C=Math.max(Math.hypot(run(x[1],y[1]),run(x[2],y[2])),.5*run(cx,cy));
  return fromOklab(run(x[0],y[0]),C*Math.cos(h),C*Math.sin(h));
 }
 // The points as the list a CSS gradient draws: every point at its even place, three blended steps between two of them.
 function ramp(points){
  if(points.length<2)return[[points[0],0],[points[0],1]];
  const out=[];
  for(let i=0;i+1<points.length;i++)for(let k=0;k<4;k++)out.push([k?blend(points[i],points[i+1],k/4):points[i],(i+k/4)/(points.length-1)]);
  out.push([points[points.length-1],1]);return out;
 }
 // Text on a gradient button: white or near-black, one ink for the WHOLE gradient (every point and what lies between,
 // as CSS draws it, in sRGB). Where an ink cannot read, only the brightness of the points moves (HSL lightness: hue and
 // saturation stay), and the ink that moves them least wins. One point gives two shades of itself.
 const INK_DARK='#14181c',INK_LIGHT='#ffffff',BTN_MIN=4.6;
 function buttonGradient(points){
  let list=(points||[]).filter(c=>HEX.test(c||'')).slice(0,7);if(!list.length)list=['#5848e8'];
  const single=list.length===1;
  if(single){const [h,s,l]=toHsl(list[0]),low=Math.min(.84,Math.max(0,l-.08));list=[fromHsl(h,s,low+.16),fromHsl(h,s,low)]}
  const fit=ink=>{
   const way=ink===INK_DARK?.01:-.01,moves=list.map(()=>0);
   const at=i=>{if(!moves[i])return list[i].toLowerCase();const [h,s,l]=toHsl(list[i]);return fromHsl(h,s,Math.min(1,Math.max(0,l+way*moves[i])))};
   let stops;
   for(let i=0;i<list.length;i++)while(moves[i]<100&&contrast(at(i),ink)<BTN_MIN)moves[i]++;
   for(let pass=0;pass<100;pass++){
    stops=list.map((_,i)=>at(i));const drawn=ramp(stops),weak=new Set();
    for(let j=0;j+1<drawn.length;j++)for(const t of[.25,.5,.75,1])if(contrast(mixHex(drawn[j][0],drawn[j+1][0],t),ink)<BTN_MIN){
     const segment=Math.min(list.length-2,Math.floor(drawn[j][1]*(list.length-1)));weak.add(segment);weak.add(segment+1)}
    // The two shades of one point stay apart: the one further from the ink moves on.
    if(single&&contrast(stops[0],stops[1])<1.2)weak.add(ink===INK_DARK?0:1);
    if(!weak.size)break;
    for(const i of weak)moves[i]++;
   }
   return{stops,ink,moved:list.reduce((sum,hex,i)=>sum+Math.abs(luminance(hex)-luminance(stops[i])),0)};
  };
  const white=fit(INK_LIGHT),dark=fit(INK_DARK),{stops,ink}=white.moved<=dark.moved?white:dark;
  return{stops,a:stops[0],b:stops[stops.length-1],ink,ramp:ramp(stops).map(([hex,at])=>hex+' '+Math.round(at*10000)/100+'%').join(', ')};
 }
 // The shell wash (zen-sheet.css --wash): ONE gradient in window coordinates behind the bars, the vertical list, the side
 // panel, Settings and Bookmarks, from the top of the window down. It paints the chosen points themselves, starting with the
 // first, and KINAN's own blend between them (ramp), so no colour nobody chose appears on the way (docs/project/team-rules.md ي4; it replaces
 // the 2026-11-26 rule that dressed every stop in the first colour's hue). A pale stop on a dark theme (or a deep one on a
 // light theme) would take the bar's lightness away from the icon ink resting on it (measured on real pixels:
 // teal/green/amber/mint/pearl in dark fell to 2.3:1), so each stop gets the strongest opacity (up to .62 light, .5 dark)
 // that keeps the ink >= 5.2:1 on the result. CSS blends premultiplied, so between two stops the screen runs straight from
 // one result to the next. The ink is the rest icon ink of theme-system.css (--icon-ink), as a conservative hex per
 // brightness; the base is --page with the tinted veil.
 const WASH_INK={light:'#4d4a5e',dark:'#c5cbd2'},WASH_MIN=5.2;
 const cssStop=(hex,a,at)=>{const n=parseInt(hex.slice(1),16);return 'rgb('+(n>>16&255)+' '+(n>>8&255)+' '+(n&255)+' / '+a+') '+Math.round(at*10000)/100+'%'};
 function washColors(look,dark,{home=false}={}){
  // Surface tint «none» (TINT_K 0) clears the surface wash, not the separate bars gradient: the
  // fabric is the grey page and veil alone, for every set (the other levels keep the wash as it was).
  const l=normalizeLook(look),ink=dark?WASH_INK.dark:WASH_INK.light,base=mixHex(pageColor(l,dark),'#ffffff',dark?.08:.66),top=(home||TINT_K[l.tint])?(dark?.5:.62):0;
  return ramp(gradientOf(l).stops).map(([hex,at])=>{
   let a=top;
   while(a>0&&contrast(mixHex(base,hex,a),ink)<WASH_MIN)a=Math.round((a-.02)*100)/100;
   // at*at: the change starts at the top edge. Spread evenly, the bars (the top tenth of the window) looked flat.
   return cssStop(hex,Math.max(a,0),at*at);
  });
 }
 // The bars' fabric (top bar, vertical rail, side panel) as hex, at a height of the window (0 top, 1 bottom): the point
 // of fabricStops nearest to it. The window's own background (electron/window-controller.js) shows it wherever the
 // transparent shell draws nothing yet.
 function fabricColor(look,dark,at=0){const s=fabricStops(look,dark);return s[Math.min(s.length-1,Math.max(0,Math.round(at*(s.length-1))))]}
 const highContrast=uiPreferences=>uiPreferences?.dashboardLayout?.highContrast===true;
 // The shell's --page colour (theme-system.css) as hex, for windows that paint before any CSS exists (first paint,
 // Hark card). Same OKLCH recipe: the seed's hue, lightness per brightness, chroma scaled by the tint.
 function pageColor(look,dark){
  const l=normalizeLook(look),n=parseInt(colorsOf(l).seed.slice(1),16),lin=[n>>16&255,n>>8&255,n&255].map(channel);
  const q=[.4122214708*lin[0]+.5363325363*lin[1]+.0514459929*lin[2],.2119034982*lin[0]+.6806995451*lin[1]+.1073969566*lin[2],.0883024619*lin[0]+.2817188376*lin[1]+.6299787005*lin[2]].map(Math.cbrt);
  const a=1.9779984951*q[0]-2.4285922050*q[1]+.4505937099*q[2],b=.0259040371*q[0]+.7827717662*q[1]-.8086757660*q[2],h=Math.atan2(b,a);
  const k=TINT_K[l.tint],L=dark?.165+({standard:0,dim:.065,gray:.13}[l.darkTone]||0):.972-.006*k,C=Math.min(Math.hypot(a,b)*.08*k,.012*k,dark?.04:.05);
  const A=C*Math.cos(h),B=C*Math.sin(h),p=[L+.3963377774*A+.2158037573*B,L-.1055613458*A-.0638541728*B,L-.0894841775*A-1.2914855480*B].map(v=>v**3);
  const rgb=[4.0767416621*p[0]-3.3077115913*p[1]+.2309699292*p[2],-1.2684380046*p[0]+2.6097574011*p[1]-.3413193965*p[2],-.0041960863*p[0]-.7034186147*p[1]+1.7076147010*p[2]];
  return'#'+rgb.map(v=>{v=Math.min(1,Math.max(0,v));v=v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;return Math.round(v*255).toString(16).padStart(2,'0')}).join('');
 }
 // The swatch of a ready colour: its own sky when it has one, else its stops at 135deg.
 function swatchCss(id){const set=SETS[id];if(!set)return '';return set.backdrop?set.backdrop.light:'linear-gradient(135deg,'+set.stops.join(',')+')'}
 const api=Object.freeze({swatchCss,pageColor,fabricColor,themes,choices,palette,colors,SETS,uiColors,gradientOf,blend,ramp,LOOK,GRADIENTS,cleanLabel,normalizeTheme,
  normalizeLook,migrate,resolve,saved,savedMode,colorsOf,apply,LEGACY_ACCENT,contrast,fixContrast,buttonGradient,washColors,highContrast,TINT_K,TINT_STEP,BAR_STEP,BAR_CAP,TINT_CAP,tintOf,fabricStops,BAR_AT,BAR_POS});
 root.KINAN_THEME=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
