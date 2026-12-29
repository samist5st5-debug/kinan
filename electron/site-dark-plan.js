'use strict';
// Site dark mode, decided without Electron: whether a page should be darkened, with which settings, and how the
// saved profile is read (an old store with no siteDark must simply work).
// The rules:
//   - a site the person switched on is darkened; a site they switched off never is (their choice beats everything)
//   - otherwise 'auto' follows the KINAN theme, 'always' darkens in any theme, 'never' darkens nothing
//   - a site that is already dark in its own CSS is left alone: darkening it again makes it grey and washes out photos
//   - only http(s) addresses; KINAN's own pages, PDFs, view-source and media are not websites with a theme
const MODES=Object.freeze(['auto','always','never']);
const DEFAULT=Object.freeze({brightness:100,contrast:100,sepia:0});
const LIMITS=Object.freeze({brightness:[50,150],contrast:[50,150],sepia:[0,100]});
// Below this background brightness (0 black .. 1 white) a page is dark on its own. 0.2 keeps a deep-grey page dark
// while a dark-blue header on a white page (body stays light) is darkened normally.
const DARK_PAGE=0.2;
// A short built-in list of second-level suffixes: enough to compare two addresses of the same site. It mirrors
// electron/popup-policy.js siteOf so a site key means the same thing everywhere in KINAN.
const SECOND_LEVEL=new Set(['com','net','org','gov','edu','co','ac','sch','med','ne','or','go','gob','nic','mil']);
function siteKeyOf(value){
 try{
  const url=new URL(String(value||''));
  if(url.protocol!=='http:'&&url.protocol!=='https:')return '';
  const host=url.hostname.toLowerCase().replace(/\.$/,'');
  if(!host)return '';
  if(/^[\d.]+$/.test(host)||host.startsWith('[')||!host.includes('.'))return host;
  const parts=host.split('.'),take=parts.length>2&&parts.at(-1).length===2&&SECOND_LEVEL.has(parts.at(-2))?3:2;
  return parts.slice(-take).join('.');
 }catch{return ''}
}
const clamp=(value,[min,max],fallback)=>{
 const n=Number(value);
 if(!Number.isFinite(n))return fallback;
 return Math.min(max,Math.max(min,Math.round(n)));
};
function normalizeSite(raw){
 if(!raw||typeof raw!=='object')return null;
 const site={};
 if(typeof raw.on==='boolean')site.on=raw.on;
 for(const key of Object.keys(DEFAULT)){
  if(raw[key]===undefined)continue;
  const value=clamp(raw[key],LIMITS[key],DEFAULT[key]);
  if(value!==DEFAULT[key])site[key]=value;
 }
 return Object.keys(site).length?site:null;
}
// Never throws on a hand-edited or older store: unknown keys are dropped, numbers are bounded, keys are site keys.
function normalizePrefs(raw){
 const out={mode:'auto',sites:{}};
 const source=raw&&typeof raw==='object'?raw:null;
 if(!source)return out;
 if(MODES.includes(source.mode))out.mode=source.mode;
 const sites=source.sites&&typeof source.sites==='object'?source.sites:null;
 if(!sites)return out;
 for(const [key,value] of Object.entries(sites)){
  if(!key||key.length>253)continue;
  const site=normalizeSite(value);
  if(site)out.sites[key]=site;
 }
 return out;
}
function siteSettings(prefs,key){
 const saved=(prefs&&prefs.sites&&prefs.sites[key])||{};
 return {on:typeof saved.on==='boolean'?saved.on:null,
  brightness:clamp(saved.brightness,LIMITS.brightness,DEFAULT.brightness),
  contrast:clamp(saved.contrast,LIMITS.contrast,DEFAULT.contrast),
  sepia:clamp(saved.sepia,LIMITS.sepia,DEFAULT.sepia)};
}
// The one decision, as a table of inputs (site-dark-qa.js walks every combination).
//   prefs.mode 'auto'|'always'|'never', prefs.sites[key].on true/false/absent,
//   themeDark: KINAN's theme resolved to dark, detectedDark: the page's own background is dark.
function decide({prefs,url,themeDark=false,detectedDark=false,startPage=false}){
 const normalized=normalizePrefs(prefs),key=siteKeyOf(url);
 if(!key)return {darken:false,reason:'not-a-site',key:'',settings:siteSettings(normalized,'')};
 if(startPage)return {darken:false,reason:'start-page',key,settings:siteSettings(normalized,key)};
 const settings=siteSettings(normalized,key);
 if(settings.on===false)return {darken:false,reason:'site-off',key,settings};
 if(settings.on===true)return {darken:true,reason:'site-on',key,settings};
 if(normalized.mode==='never')return {darken:false,reason:'mode-never',key,settings};
 if(detectedDark)return {darken:false,reason:'site-already-dark',key,settings};
 if(normalized.mode==='always')return {darken:true,reason:'mode-always',key,settings};
 if(themeDark)return {darken:true,reason:'theme-dark',key,settings};
 return {darken:false,reason:'theme-light',key,settings};
}
// The values handed to the dark-mode library. A page's own brightness is never lifted above neutral by accident:
// the sliders only exist once the person has touched them, and the defaults mean "leave it as designed".
function libraryOptions(settings){
 return {brightness:settings.brightness,contrast:settings.contrast,sepia:settings.sepia,
  darkScheme:'dynamic',styleSystemControls:false,immediateModify:false};
}
module.exports={MODES,DEFAULT,LIMITS,DARK_PAGE,siteKeyOf,normalizePrefs,normalizeSite,siteSettings,decide,libraryOptions,clamp};
