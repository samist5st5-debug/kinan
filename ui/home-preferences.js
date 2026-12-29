/* One Home visibility model. Legacy fields are consumed only during migration. */
(function(root){
 'use strict';
 // daily: the whole day card (clock, dates, prayer); wallpaperPreview: the wallpaper preview card. The finer
 // clock/date/prayer switches still say what the day card holds. The old «shade» switch is gone: the soft wash at the
 // bottom of the wallpaper always shows, and a saved value is dropped (normalize keeps known keys only).
 const sections=Object.freeze(['weather','clock','gregorianDate','hijriDate','prayer','sites','apps','league','daily','wallpaperPreview']);
 // Home cards and the four places they sit in. Start/end are logical: start is the right in Arabic, the left in English.
 const cards=Object.freeze(['daily','weather','sports','wallpaper']);
 const slots=Object.freeze(['topStart','topEnd','bottomStart','bottomEnd']);
 // Narrow places stack cards in one column beside the search; wide places are the bottom corners.
 const wideSlots=Object.freeze(['bottomStart','bottomEnd']);
 const defaultLayout=()=>({topStart:[],topEnd:['daily','weather'],bottomStart:['sports'],bottomEnd:['wallpaper']});
 const cardStyles=Object.freeze(['dark','light','solid','solidDark']);
 const sizes=Object.freeze(['auto','full','compact']);
 // The day and weather cards have two shapes only (0.9.151): compact or expanded. «auto» stays for the other cards.
 // One scrim, not two knobs (v4): card density is the only thing to set. The old
 // «opacity» and «blur» are consumed by the migration below and never read again.
 const defaultCards=()=>({style:'dark',veil:52,size:Object.fromEntries(cards.map(id=>[id,['daily','weather'].includes(id)?'compact':'auto']))});
 // Free placement: the centre of each card as a fraction of the home area (0..1). Empty means the four places.
 const defaults=()=>({version:4,sections:Object.fromEntries(sections.map(key=>[key,true])),searchVisible:true,cards:defaultCards(),layout:defaultLayout(),positions:{}});
 const clamp=(v,min,max,fallback)=>Number.isFinite(Number(v))&&v!==null&&v!==''?Math.round(Math.max(min,Math.min(max,Number(v)))):fallback;
 // Every card sits in exactly one place: unknown ids and repeats are dropped, a missing card goes back to its default place.
 function normalizeLayout(value){
  const v=value&&typeof value==='object'?value:{},out=Object.fromEntries(slots.map(s=>[s,[]])),seen=new Set();
  for(const slot of slots)for(const id of Array.isArray(v[slot])?v[slot]:[])if(cards.includes(id)&&!seen.has(id)){seen.add(id);out[slot].push(id)}
  const base=defaultLayout();
  for(const slot of slots)for(const id of base[slot])if(!seen.has(id)){seen.add(id);out[slot].push(id)}
  return out;
 }
 // A saved «opacity»/«blur» pair becomes one veil: half of the opacity plus half the blur in percent, inside 0-60.
 // Reading them once here is the whole migration; nothing else in the app knows those two keys.
 const legacyVeil=v=>clamp(Math.round((Number.isFinite(Number(v.opacity))?Number(v.opacity):50)/2+(Number.isFinite(Number(v.blur))?Number(v.blur):26)/2),0,60,defaultCards().veil);
 const SHAPED=Object.freeze(['daily','weather']);
 const SHAPE_DEFAULT=Object.freeze({daily:'compact',weather:'compact'});
 // legacy(id) names the shape of an old save whose card was still «auto» (widget-preferences.js legacyShape).
 function normalizeCards(value,legacy){
  const v=value&&typeof value==='object'?value:{},d=defaultCards();
  const veil=v.veil===undefined||v.veil===null||v.veil===''?legacyVeil(v):clamp(v.veil,0,60,d.veil);
  return {style:cardStyles.includes(v.style)?v.style:d.style,veil,
   size:Object.fromEntries(cards.map(id=>{const s=v.size?.[id];
    if(SHAPED.includes(id))return [id,s==='full'||s==='compact'?s:typeof legacy==='function'?legacy(id):SHAPE_DEFAULT[id]];
    return [id,sizes.includes(s)?s:'auto']}))};
 }
 // Positions are namespaced by card id; unknown cards and non-numeric or out-of-range centres are dropped.
 function normalizePositions(value){
  const v=value&&typeof value==='object'?value:{},out={};
  const num=n=>Number.isFinite(Number(n))?Math.max(0,Math.min(1,Number(n))):null;
  for(const id of cards){const p=v[id];if(!p||typeof p!=='object')continue;
   const x=num(p.x),y=num(p.y);if(x===null||y===null)continue;
   out[id]={x:Math.round(x*10000)/10000,y:Math.round(y*10000)/10000};}
  return out;
 }
 function normalize(value,legacy){
  const out=defaults(),v=value&&typeof value==='object'?value:{};
  for(const key of sections)if(typeof v.sections?.[key]==='boolean')out.sections[key]=v.sections[key];
  if(typeof v.searchVisible==='boolean')out.searchVisible=v.searchVisible;
  out.cards=normalizeCards(v.cards,legacy);out.layout=normalizeLayout(v.layout);out.positions=normalizePositions(v.positions);
  return out;
 }
 // The size a card is drawn at: its own choice, or on "auto" full in a wide place and compact in a narrow one.
 const sizeIn=(home,id,slot)=>{const s=home?.cards?.size?.[id];return s==='full'||s==='compact'?s:wideSlots.includes(slot)?'full':'compact'};
 // pref.widgetsLegacy (the version-1 widgets) is read once for the day and weather shapes, then dropped.
 function migrate(pref){
  const old=pref.widgetsLegacy,legacy=root.KINAN_WIDGETS&&old?id=>root.KINAN_WIDGETS.legacyShape(old,id):null;
  const out={...pref},home=normalize(pref.home,legacy);delete out.widgetsLegacy;
  if(!pref.home||pref.home.version!==4){
   for(const id of sections){
    const legacy={gregorianDate:'date',hijriDate:'hijri'}[id]||id;
    if(typeof pref.daily?.[legacy]==='boolean')home.sections[id]=pref.daily[legacy];
    else if(['clock','gregorianDate','hijriDate','prayer'].includes(id)&&typeof pref.dailyVisible==='boolean')home.sections[id]=pref.dailyVisible;
    if(Array.isArray(pref.hidden)&&pref.hidden.includes(legacy))home.sections[id]=false;
   }
   if(typeof pref.homeSearchVisible==='boolean')home.searchVisible=pref.homeSearchVisible;
  }
  out.home=home;
  for(const key of ['hidden','daily','dailyVisible','homeSearchVisible'])delete out[key];
  return out;
 }
 const api=Object.freeze({sections,cards,slots,wideSlots,cardStyles,sizes,defaults,defaultLayout,defaultCards,normalize,normalizeLayout,normalizeCards,normalizePositions,sizeIn,migrate});
 root.KINAN_HOME=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
