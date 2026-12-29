/* KINAN Theme Pack (v2, reads v1) — a professional, data-only theme document.
   Shared by the renderer (import/export UI) and the main process (file validation), like theme-preferences.js.
   A pack never contains CSS, JavaScript, HTML or remote images: it names an existing KINAN theme, a seed/accent
   pair and the look options the engine already understands. Chrome theme manifests are adapted here instead of
   injecting their per-control colours, so every imported document still passes KINAN's contrast engine. */
(function(root){
 'use strict';
 const THEME=root.KINAN_THEME||(typeof require==='function'?require('./theme-preferences.js'):null);
 if(!THEME)throw Error('theme-preferences.js must load before theme-packs.js');
 // v2 adds what a ready-made theme sets beyond brightness and colour: the card style and the look options. A wallpaper
 // key in an older pack is ignored. Every v1 pack still loads unchanged.
 const SCHEMA_VERSION=2;
 const SCHEMA_VERSIONS=Object.freeze([1,2]);
 const CARDS=Object.freeze(['floating','solid']);
 const MAX_BYTES=262144;
 const SOURCE_IDS=Object.freeze(['kinan','chrome']);
 // Only existing look switches can travel in a pack; accent and theme stay top-level so one source of truth remains.
 const LOOK_KEYS=Object.freeze(['font','iconStroke','darkTone','density','radius','tint','fontScale','fontWeight','accentGradient','loadingGradient','homeGradient','gradientHarmony']);
 // A genuine v1 input stays v1, but a valid v2 look option promotes it, including an explicit false switch.
 const V2_LOOK_KEYS=Object.freeze(['tint','fontScale','fontWeight','homeGradient','gradientHarmony']);
 const HEX=/^#[0-9a-f]{6}$/;
 const ID=/^[a-z0-9][a-z0-9._-]{2,63}$/;
 const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

 function byteLength(text){
  try{return new TextEncoder().encode(text).length}catch{return text.length*2}
 }
 function hex(value){
  if(Array.isArray(value)&&value.length>=3){
   const parts=value.slice(0,3).map(Number);
   if(parts.every(part=>Number.isFinite(part)&&part>=0&&part<=255))
    return '#'+parts.map(part=>Math.round(part).toString(16).padStart(2,'0')).join('');
  }
  if(typeof value!=='string')return null;
  let text=value.trim().toLowerCase();
  if(/^#[0-9a-f]{3}$/.test(text))text='#'+[...text.slice(1)].map(char=>char+char).join('');
  return HEX.test(text)?text:null;
 }
 function luminance(color){
  const n=parseInt(color.slice(1),16),channels=[n>>16&255,n>>8&255,n&255].map(v=>{
   const c=v/255;return c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4);
  });
  return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
 }
 function saturation(color){
  const n=parseInt(color.slice(1),16),parts=[n>>16&255,n>>8&255,n&255];
  const max=Math.max(...parts),min=Math.min(...parts);
  return max?((max-min)/max):0;
 }
 // Arabic and other non-Latin names produce no ASCII slug; a short deterministic hash keeps ids and file names unique.
 function slug(text){
  const base=String(text||'').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,32)||'theme';
  let hash=0;for(const char of String(text||''))hash=(hash*31+char.codePointAt(0))>>>0;
  return (base+'-'+hash.toString(36)).slice(0,64);
 }
 function nameOf(value){
  const clean=THEME.cleanLabel;
  if(typeof value==='string'){
   const text=clean(value);return text?{ar:text,en:text}:null;
  }
  if(!object(value))return null;
  const ar=clean(value.ar),en=clean(value.en);
  if(!ar&&!en)return null;
  return{ar:ar||en,en:en||ar};
 }

 // Older KINAN exports did not carry a preset ID. Match only the exact retired seed/accent pair
 // from KINAN without custom stops; named IDs take precedence and third-party packs keep their own colours.
 const RETIRED_PRESETS=Object.freeze({'#8fa6cf/#3e5a9a':'blueHour','#8fb8e0/#3479bc':'morningHaze','#734236/#a34d4a':'deepClay'});
 function normalize(value){
  if(!object(value)||!SCHEMA_VERSIONS.includes(value.schemaVersion))return null;
  const name=nameOf(value.name);
  if(!name||!THEME.themes.includes(value.theme))return null;
  if(!object(value.colors))return null;
  const seed=hex(value.colors.seed);
  if(!seed)return null;
  const accent=hex(value.colors.accent)||seed;
  const look={};
  if(object(value.look))for(const key of LOOK_KEYS){
   if(THEME.LOOK[key][0].includes(value.look[key]))look[key]=value.look[key];
  }

  const rawPreset=value.look?.accent, legacy=rawPreset===undefined&&value.source==='kinan'&&!value.look?.customGradient?.length
   ?RETIRED_PRESETS[seed+'/'+accent]:null;
  const preset=legacy||rawPreset;
  if(THEME.colors.includes(preset)||Object.hasOwn(THEME.LEGACY_ACCENT,preset))
   look.accent=THEME.normalizeLook({accent:preset}).accent;
  if(look.font==='local'){
   const fontLocal=typeof value.look.fontLocal==='string'?value.look.fontLocal:'';
   const local=THEME.normalizeLook({fontLocal}).fontLocal;
   if(local)look.fontLocal=local;else delete look.font;
  }
  if(Array.isArray(value.look?.customGradient)&&value.look.customGradient.length){
   // Top-level colors.seed is authoritative. Use it for invalid stops, never a stale
   // look.customColor or the generic custom-picker default. Non-string values are not colors.
   const customGradient=value.look.customGradient.filter(stop=>typeof stop==='string');
   look.customGradient=THEME.normalizeLook({customColor:seed,customGradient}).customGradient;
  }

  const id=ID.test(String(value.id||''))?value.id:slug(name.en||name.ar);
  const source=SOURCE_IDS.includes(value.source)?value.source:'kinan';
  // v2 extra: a card style.
  const cards=value.schemaVersion>=2&&CARDS.includes(value.cards)?value.cards:null;
  return{schemaVersion:value.schemaVersion===SCHEMA_VERSION||V2_LOOK_KEYS.some(key=>Object.hasOwn(look,key))?SCHEMA_VERSION:value.schemaVersion,id,name,theme:value.theme,colors:{seed,accent},
   ...(Object.keys(look).length?{look}:{}),...(cards?{cards}:{}),source};
 }
 function chromeName(manifest){
  const text=nameOf(manifest?.name);
  return text||{ar:'سمة من كروم',en:'Chrome theme'};
 }
 function chromeAccent(candidates,seed){
  let best=seed,bestSaturation=-1;
  for(const color of candidates){
   if(!color)continue;
   const amount=saturation(color);
   if(amount>bestSaturation){bestSaturation=amount;best=color}
  }
  return bestSaturation>=.18?best:seed;
 }
 // Chrome stores colours as [r,g,b] arrays or hex strings. Only the frame/toolbar hues are adapted: text colours and
 // per-control colours are ignored so KINAN keeps deriving readable tokens from its own OKLCH engine.
 function fromChrome(manifest){
  if(!object(manifest)||!object(manifest.theme))return null;
  const colors=object(manifest.theme.colors)?manifest.theme.colors:{};
  const frame=hex(colors.frame)||hex(colors.toolbar)||hex(colors.ntp_background);
  if(!frame)return null;
  const toolbar=hex(colors.toolbar)||frame;
  // Only a clearly dark frame selects Dark. The old threshold (.44) sat above mid grey, so ordinary light
  // Chrome themes were imported as Dark; a light pack must stay light.
  const dark=(luminance(frame)+luminance(toolbar))/2<.16;
  const accent=chromeAccent([toolbar,frame,hex(colors.ntp_link)],frame);
  const name=chromeName(manifest);
  return normalize({schemaVersion:1,id:slug(name.en||name.ar),name,
   theme:dark?'midnight':'soft',colors:{seed:frame,accent},source:'chrome'});
 }
 // An accent has to carry enough colour and sit away from both ends of the range to hold white or black text.
function usableAccent(color){
 const light=luminance(color);
 return saturation(color)>=.18&&light>=.02&&light<=.7;
}
// Current state becomes a portable pack. The look is copied through normalizeLook, so only valid values leave the app.
 function fromState(state){
  const look=THEME.normalizeLook(state?.look),exported={};
  for(const key of LOOK_KEYS)exported[key]=look[key];
  if(look.accent!=='custom')exported.accent=look.accent;
  if(look.font==='local')exported.fontLocal=look.fontLocal;
  if(look.accent==='custom')exported.customGradient=look.customGradient;
  const colors=THEME.colorsOf(look);
  return normalize({schemaVersion:SCHEMA_VERSION,
   name:state?.name||{ar:'سمة كنّان',en:'KINAN theme'},
   theme:THEME.normalizeTheme(state?.theme),colors,look:exported,
   ...(CARDS.includes(state?.cards)?{cards:state.cards}:{}),source:'kinan'});
 }
 // Apply a pack to a saved look without mutating it. The renderer sets pref.theme to the returned theme.
 function apply(pack,currentLook,label){
  const value=normalize(pack);
  if(!value)return null;
  const look=THEME.normalizeLook(currentLook);
  // The seed tints the window and the accent marks tabs, selections and primary buttons, exactly as a built-in
  // colour does, so an imported pack recolours the whole shell. It cannot darken a light theme: theme-system.css
  // fixes the lightness of every surface per brightness, and the pack's own theme id carries the brightness.
  // A near-white, near-black or washed-out accent is no accent: the seed stands in so buttons stay readable.
  const fallback=THEME.palette[look.accent]?.[1]||THEME.palette[THEME.LOOK.accent[1]][1];
  look.customAccent=usableAccent(value.colors.accent)?value.colors.accent:
   usableAccent(value.colors.seed)?value.colors.seed:fallback;
  look.accent='custom';
  look.customColor=value.colors.seed;
  // The pack's seed replaces a custom gradient picked before, or the shell would keep that gradient's middle stop.
  look.customGradient=[value.colors.seed];
  if(value.look)Object.assign(look,value.look);
  look.themeName=THEME.cleanLabel(label||value.name.en||value.name.ar);
  return{theme:value.theme,look,...(value.cards?{cards:value.cards}:{})};
 }
 function parse(text){
  if(typeof text!=='string')return{ok:false,error:'invalid'};
  text=text.replace(/^\uFEFF/,'').trim();
  if(!text)return{ok:false,error:'empty'};
  if(byteLength(text)>MAX_BYTES)return{ok:false,error:'too-large'};
  let value;
  try{value=JSON.parse(text)}catch{return{ok:false,error:'invalid-json'}}
  if(object(value)&&value.schemaVersion!==undefined){
   const pack=normalize(value);
   return pack?{ok:true,format:'kinan',pack}:{ok:false,error:'invalid-pack'};
  }
  if(object(value)&&object(value.theme)&&(value.manifest_version!==undefined||value.theme.colors)){
   const pack=fromChrome(value);
   return pack?{ok:true,format:'chrome',pack}:{ok:false,error:'invalid-chrome-theme'};
  }
  return{ok:false,error:'unknown-format'};
 }
 function toJson(pack){
  const value=normalize(pack);
  return value?JSON.stringify(value,null,2)+'\n':null;
 }
 function fileName(pack){
  const value=normalize(pack);
  const id=value&&ID.test(value.id)?value.id:'kinan-theme';
  return id+'.kinantheme.json';
 }
 const api=Object.freeze({SCHEMA_VERSION,SCHEMA_VERSIONS,MAX_BYTES,LOOK_KEYS,normalize,parse,fromChrome,fromState,apply,toJson,fileName,
  hex,luminance,saturation,slug});
 root.KINAN_THEME_PACKS=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
