'use strict';
// Spatial canvas «اللوح المكاني»: the saved boards. Kept in the
// profile file as store.canvas = {active, boards:[{id,name,preset,cards:{key:{x,y,w,h}},frames:[…],notes:[]}]}.
// A card is keyed by its tab's stable canvas key (k + 12 hex, kept in the saved session); u is the address it was
// last seen on, the fallback when a tab comes back without its key (older sessions, a tab reopened by address). x is measured from the reading start, so the
// board mirrors between Arabic and English. A board's name is '' until the person renames it: the shell then shows
// its preset's word («شغل» / Work …). Everything read from disk or from the shell goes through normalize().
const {validGroupColor}=require('./group-colors.js');
const PRESETS=['work','study','shop'];
const MAX_BOARDS=20,MAX_CARDS=400,MAX_FRAMES=80,MAX_ARROWS=400,MAX_NOTES=200,MAX_LINKS=200,MAX_TEXTS=200,MAX_IMAGES=60,LIMIT=1e6;
// Image clips are kept as data URLs in the profile file: each at most MAX_IMAGE characters, all boards together at
// most IMAGE_BUDGET (past it the newest are dropped; the shell refuses to add one before that happens). A saved
// profile may hold a sidecar reference (img: m + hex) instead of the data URL: the picture then lives in
// canvas-media.json next to the profile (electron/canvas-media.js) and is put back when the boards are read.
const MAX_IMAGE=700_000,IMAGE_BUDGET=6_000_000,IMAGE_DATA=/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const MEDIA_REF=/^m[0-9a-z]{1,24}$/;
const webUrl=v=>{try{const u=new URL(String(v||''));return /^https?:$/.test(u.protocol)&&u.href.length<=2000?u.href:''}catch{return ''}};
const num=(v,min,max,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.round(Math.min(max,Math.max(min,n))):dflt};
const str=(v,max)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,'').slice(0,max):'';
const ident=v=>typeof v==='string'&&/^[a-z0-9_-]{1,40}$/i.test(v)?v:'';
// Keys: k + 12 hex (the tab's canvasKey); older saves keyed by address (with #2, #3 …) are still read.
function cardKey(key){return typeof key==='string'&&key&&key.length<=2100&&!/[\u0000-\u001f]/.test(key)?key:''}
function ref(v){return typeof v==='string'&&/^[cfnlti]:/.test(v)&&(v[0]==='c'?!!cardKey(v.slice(2)):!!ident(v.slice(2)))?v:''}
function rect(r){return{x:num(r?.x,-LIMIT,LIMIT,0),y:num(r?.y,-LIMIT,LIMIT,0),w:num(r?.w,140,2400,280),h:num(r?.h,100,1800,200)}}
function cardRect(r){const out=rect(r),u=str(r?.u,2000);if(u)out.u=u;return out}
function board(b,i){
  const cards={};let n=0;
  if(b?.cards&&typeof b.cards==='object')for(const [k,v] of Object.entries(b.cards)){const key=cardKey(k);if(!key||n>=MAX_CARDS)continue;cards[key]=cardRect(v);n++}
  // A collapsed frame is a pile: its cards stay saved where they are but are not drawn, so it may be short (a header).
  const frames=(Array.isArray(b?.frames)?b.frames:[]).slice(0,MAX_FRAMES).map(f=>({id:ident(f?.id)||'f'+Math.random().toString(36).slice(2,8),
    groupId:ident(f?.groupId)||null,name:str(f?.name,80),color:validGroupColor(f?.color)?f.color:'blue',collapsed:!!f?.collapsed,...rect(f)}))
    .map(f=>f.collapsed?{...f,w:Math.max(f.w,200),h:56}:{...f,w:Math.max(f.w,200),h:Math.max(f.h,160)});
  // Arrows join two items by reference: c:<card key>, f:<frame id>, n:<note id>, l:<link card id>.
  const arrows=(Array.isArray(b?.arrows)?b.arrows:[]).slice(0,MAX_ARROWS).map(a=>({id:ident(a?.id),from:ref(a?.from),to:ref(a?.to)})).filter(a=>a.id&&a.from&&a.to&&a.from!==a.to);
  const notes=(Array.isArray(b?.notes)?b.notes:[]).slice(0,MAX_NOTES).map(n=>({id:ident(n?.id),...rect({w:240,h:170,...n}),color:validGroupColor(n?.color)?n.color:'yellow',
    text:typeof n?.text==='string'?n.text.replace(/[\u0000-\u0009\u000b-\u001f]/g,'').slice(0,2000):''})).filter(n=>n.id);
  // Link cards (a link dropped on the board): http(s) only.
  const links=(Array.isArray(b?.links)?b.links:[]).slice(0,MAX_LINKS).map(l=>({id:ident(l?.id),...rect({w:280,h:120,...l}),url:webUrl(l?.url),title:str(l?.title,300)})).filter(l=>l.id&&l.url);
  // Headings («نص» / Text tool): one short text in large type.
  const texts=(Array.isArray(b?.texts)?b.texts:[]).slice(0,MAX_TEXTS).map(t=>({id:ident(t?.id),...rect({w:380,h:70,...t}),text:typeof t?.text==='string'?t.text.replace(/[\u0000-\u0009\u000b-\u001f]/g,'').slice(0,300):''})).filter(t=>t.id);
  // Image clips («صورة» / Image tool): a PNG/JPEG/WebP data URL or a sidecar reference, where it came from (a site
  // name or a file name) and the page address when it was clipped from a tab (http(s) only).
  const images=(Array.isArray(b?.images)?b.images:[]).slice(0,MAX_IMAGES).map(m=>{
    const src=typeof m?.src==='string'&&m.src.length<=MAX_IMAGE&&IMAGE_DATA.test(m.src)?m.src:'';
    const img=src?'':(MEDIA_REF.test(String(m?.img||''))?m.img:'');
    if(!src&&!img)return null;
    return{id:ident(m?.id),...rect({w:300,h:220,...m}),...(src?{src}:{img}),from:str(m?.from,120),url:webUrl(m?.url)};
  }).filter(m=>m&&m.id);
  return{id:ident(b?.id)||'b'+i,name:str(b?.name,60),preset:PRESETS.includes(b?.preset)?b.preset:'',cards,frames,arrows,notes,links,texts,images};
}
function defaults(){return{active:'work',rev:0,boards:PRESETS.map(p=>({id:p,name:'',preset:p,cards:{},frames:[],notes:[]}))}}
function normalize(raw){
  if(!raw||typeof raw!=='object'||!Array.isArray(raw.boards)||!raw.boards.length)return defaults();
  const seen=new Set(),boards=[];
  let used=0;
  for(const [i,b] of raw.boards.slice(0,MAX_BOARDS).entries()){const x=board(b,i);if(seen.has(x.id))x.id+='-'+i;seen.add(x.id);
    x.images=x.images.filter(m=>(used+=(m.src||'').length)<=IMAGE_BUDGET);boards.push(x)}
  const rev=Number.isFinite(Number(raw.rev))?Math.max(0,Math.floor(Number(raw.rev))):0;
  return{active:boards.some(b=>b.id===raw.active)?raw.active:boards[0].id,rev,boards};
}
// What the shell may save: the same shape; anything else is refused rather than repaired.
function valid(raw){
  if(!raw||typeof raw!=='object'||!Array.isArray(raw.boards)||!raw.boards.length||raw.boards.length>MAX_BOARDS)return false;
  try{return JSON.stringify(raw).length<2_000_000+IMAGE_BUDGET+MAX_IMAGE}catch{return false}
}
module.exports={normalize,valid,defaults,cardKey,webUrl,PRESETS,MAX_BOARDS,MAX_IMAGE,IMAGE_BUDGET,MEDIA_REF};
