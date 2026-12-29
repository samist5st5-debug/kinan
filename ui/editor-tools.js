/* Unified editor picture tools: pure logic shared by the shell editor and its Node QA.
 * Background removal is deliberately honest: KINAN ships no segmentation model (vendor/ holds Dark Reader, the PDF
 * libraries and the VPN bridge only), so this removes a solid-colour background (its colour read from the picture
 * edges) everywhere in the picture, on the device, with no download. A busy or gradient background is left alone
 * rather than guessed at;
 * a future local model can replace this one function behind the same button. */
(function(root){
'use strict';
const FORMATS={png:{mime:'image/png',ext:'png'},jpeg:{mime:'image/jpeg',ext:'jpg'},webp:{mime:'image/webp',ext:'webp'},bmp:{mime:'image/bmp',ext:'bmp'},tiff:{mime:'image/tiff',ext:'tiff'},gif:{mime:'image/gif',ext:'gif'}};
function formatOf(name){return FORMATS[String(name||'').toLowerCase()]||FORMATS.png}
function clampQuality(q){const n=Number(q);return Number.isFinite(n)?Math.max(.1,Math.min(1,n)):.85}
// In Arabic the units are words (no Latin in an Arabic line, and «KB ← KB» read out of order in a right-to-left line).
function formatBytes(n,lang){
 const bytes=Math.max(0,Number(n)||0),u=lang==='ar'?['بايت','كيلوبايت','ميجابايت']:['B','KB','MB'];
 if(bytes<1024)return Math.round(bytes)+' '+u[0];
 if(bytes<1024*1024)return (bytes/1024).toFixed(bytes<10240?1:0)+' '+u[1];
 return (bytes/(1024*1024)).toFixed(bytes<10*1024*1024?2:1)+' '+u[2];
}
// One background cut for both editors (owner 2026-12-14: the PDF editor's signature removed a background better than the
// picture editor): the signature's «clear the white» (ui/pdf-editor/pdf-editor.js clearWhite) and the picture editor's
// «بلون الخلفية الموحد» are this one function, on the CPU, one pass over the pixels.
// A pixel's closeness to the backdrop colour is v=255-(its largest channel difference from it); for white that is
// min(r,g,b), exactly the signature's measure. threshold 1..100 sets cut=255-round(threshold*1.6): v>=cut+24 becomes
// transparent, cut<v<cut+24 fades linearly (the soft edge that keeps ink and outlines smooth), the rest is untouched.
// data: Uint8ClampedArray RGBA, mutated in place. colour: the backdrop [r,g,b], white by default.
// Every pixel close to the colour is cut, wherever it is (owner 2026-12-14: the picture editor once cut only what was
// connected to the border, so the white inside a logo's closed loops stayed; the signature cleared it all). With
// white this is the signature's loop byte for byte. Returns how many pixels lost opacity.
function clearBackdrop(data,width,height,threshold,{colour=[255,255,255]}={}){
 const w=Math.floor(width),h=Math.floor(height);
 if(!data||w<1||h<1||data.length<w*h*4)return 0;
 const cut=255-Math.round(Math.min(100,Math.max(1,threshold))*1.6),soft=24;
 const R=colour[0],G=colour[1],B=colour[2];
 let changed=0;
 for(let i=0;i<data.length;i+=4){
  const v=255-Math.max(Math.abs(data[i]-R),Math.abs(data[i+1]-G),Math.abs(data[i+2]-B)),a=data[i+3];
  if(v>=cut+soft)data[i+3]=0;else if(v>cut)data[i+3]=Math.round(a*(cut+soft-v)/soft);
  if(data[i+3]<a)changed++;
 }
 return changed;
}
// The backdrop colour of a picture: the median of its border pixels, channel by channel, so a subject touching one
// edge or a few noisy pixels do not move it. null when the border is wholly transparent.
function borderColour(data,width,height){
 const w=Math.floor(width),h=Math.floor(height);
 if(!data||w<1||h<1||data.length<w*h*4)return null;
 const hist=[new Uint32Array(256),new Uint32Array(256),new Uint32Array(256)];let count=0;
 const sample=p=>{const i=p*4;if(data[i+3]>0){hist[0][data[i]]++;hist[1][data[i+1]]++;hist[2][data[i+2]]++;count++}};
 for(let x=0;x<w;x++){sample(x);if(h>1)sample((h-1)*w+x)}
 for(let y=1;y<h-1;y++){sample(y*w);if(w>1)sample(y*w+w-1)}
 if(!count)return null;
 return hist.map(hc=>{let seen=0;for(let v=0;v<256;v++){seen+=hc[v];if(seen*2>=count)return v}return 255});
}
// «إزالة الخلفية» in the picture editor, «بلون الخلفية الموحد»: the signature's cut with the backdrop colour read from
// the border, over the whole picture (enclosed pockets too). tolerance is the panel's slider (0..100, the signature's threshold; 0 counts as 1).
function removeSolidBackground(data,width,height,tolerance){
 const colour=borderColour(data,width,height);if(!colour)return 0;
 return clearBackdrop(data,width,height,Math.max(0,Math.min(100,Number(tolerance)||0)),{colour});
}

// ------------------------------------------------------------------------------------------------ shared tool system
// One set of rules for the picture editor (ui/editor.js) and the PDF editor (ui/pdf-editor/pdf-editor.js), review
// 2026-12-12 (Sami: «no integration between them»). Design reference: work notes editor-design-reference.md, part B.
// Modifier keys (B§3, tldraw/Excalidraw/PDF.js): Shift = square/circle, a line at 45°, a locked ratio on a corner
// handle (pictures lock by default and Shift frees them), one axis while moving; Alt = from the centre; arrows nudge
// 1px, Shift+arrow 10px. The modifier applies live, on the next pointer move after the key changes (Xournal++).
const NUDGE=1,NUDGE_BIG=10;
function dragBox(x0,y0,x1,y1,{square=false,center=false}={}){
 let dx=x1-x0,dy=y1-y0;
 if(square){const m=Math.max(Math.abs(dx),Math.abs(dy));dx=(dx<0?-1:1)*m;dy=(dy<0?-1:1)*m}
 if(center)return {x:x0-Math.abs(dx),y:y0-Math.abs(dy),w:2*Math.abs(dx),h:2*Math.abs(dy)};
 return {x:Math.min(x0,x0+dx),y:Math.min(y0,y0+dy),w:Math.abs(dx),h:Math.abs(dy)};
}
// The end of a line from (x0,y0) toward (x1,y1), turned to the nearest «step» degrees and kept as long.
function snapLine(x0,y0,x1,y1,step=45){
 const dx=x1-x0,dy=y1-y0,len=Math.hypot(dx,dy);if(!len)return [x1,y1];
 const q=step*Math.PI/180,a=Math.round(Math.atan2(dy,dx)/q)*q;
 const r=v=>Math.abs(v)<1e-9?0:v;
 return [x0+r(len*Math.cos(a)),y0+r(len*Math.sin(a))];
}
// A move kept to one axis: the one the pointer went further along.
function lockAxis(dx,dy){return Math.abs(dx)>=Math.abs(dy)?[dx,0]:[0,dy]}
// A box resized by one of its eight handles ('n','ne','e','se','s','sw','w','nw'), dx/dy in the box's own axes.
// ratio keeps width:height on a corner handle; center grows the box about its middle (both sides move).
function resizeBox(box,handle,dx,dy,{ratio=false,center=false,min=4}={}){
 const sx=/w/.test(handle)?-1:/e/.test(handle)?1:0,sy=/n/.test(handle)?-1:/s/.test(handle)?1:0,k=center?2:1;
 const w0=Math.max(1e-6,box.w),h0=Math.max(1e-6,box.h);
 let w=w0+sx*dx*k,h=h0+sy*dy*k;
 if(ratio&&sx&&sy){const r=w0/h0;if(Math.abs(w/w0-1)>=Math.abs(h/h0-1))h=w/r;else w=h*r}
 if(w<min){if(ratio&&sx&&sy)h*=min/Math.max(w,1e-6);w=min}
 if(h<min){if(ratio&&sx&&sy)w*=min/Math.max(h,1e-6);h=min}
 let x=box.x,y=box.y;
 if(center){x=box.x+(w0-w)/2;y=box.y+(h0-h)/2}
 else{if(sx<0)x=box.x+w0-w;if(sy<0)y=box.y+h0-h}
 if(!sx){w=w0;if(!center)x=box.x}
 if(!sy){h=h0;if(!center)y=box.y}
 return {x,y,w,h};
}
// The arrow keys move what is selected on the screen as drawn, also in Arabic (they are not mirrored).
function nudgeOf(e){
 const k=e&&e.key,step=e&&e.shiftKey?NUDGE_BIG:NUDGE;
 return k==='ArrowLeft'?[-step,0]:k==='ArrowRight'?[step,0]:k==='ArrowUp'?[0,-step]:k==='ArrowDown'?[0,step]:null;
}
// Ctrl snaps (B§3 as the owner set it, 2026-12-12): to the guides given (page edges and centre, other items' edges
// and centres) when within tol, else to the grid.
function snapTo(v,guides,{grid=10,tol=6}={}){let best=null,d=tol+1;for(const g of guides||[]){const e=Math.abs(g-v);if(e<d){d=e;best=g}}return best!=null&&d<=tol?best:Math.round(v/grid)*grid}
// The guides of a page w×h and its other boxes ({x,y,w,h}): edges and centres on each axis.
function guidesOf(w,h,boxes=[]){const xs=[0,w/2,w],ys=[0,h/2,h];for(const b of boxes){xs.push(b.x,b.x+b.w/2,b.x+b.w);ys.push(b.y,b.y+b.h/2,b.y+b.h)}return {xs,ys}}
// The modifier state of an event as one object, so a key pressed or let go mid-drag can repaint at once.
function modsOf(e){return {shift:!!(e&&e.shiftKey),alt:!!(e&&e.altKey),ctrl:!!(e&&(e.ctrlKey||e.metaKey))}}
// Pictures keep their shape on a corner handle unless Shift is held; shapes the other way round.
function keepRatio(kind,e){const pic=kind==='image'||kind==='picture';return pic?!(e&&e.shiftKey):!!(e&&e.shiftKey)}
// The keys as the help and the tooltips list them: [key text, i18n key of the key's name or null, i18n key of what
// they do]; the arrow keys are named in words (editorKeyArrows), so the list reads in both languages.
const MODIFIER_HELP=[['Shift',null,'editorModShape'],['Shift',null,'editorModLine'],['Shift',null,'editorModRatio'],['Alt',null,'editorModCenter'],
 ['Ctrl',null,'editorModSnap'],['Ctrl',null,'editorModDuplicate'],['Shift',null,'editorModAxis'],['','editorKeyArrows','editorModNudge'],['Shift + ','editorKeyArrows','editorModNudgeBig']];
// One row's keys as text: «Shift + » and the arrows' name in the interface language.
const modifierKeys=(row,t)=>row[0]+(row[1]?t(row[1]):'');

// The properties panel (B§2): one component for both editors. Sections in a fixed order (style, text, geometry,
// arrange, actions), each row a visible label, its current value and its own control right beside it; the destructive
// action last. kit(h,t,icon) adapts it to an editor's own element helper, strings and icons.
function propsKit(h,t,icon){
 const ico=(name,size)=>h('span',{class:'kx-props-ico','aria-hidden':'true',html:icon(name,size||16)});
 const row=(label,value,...controls)=>h('div',{class:'kx-props-row'},h('div',{class:'kx-props-line'},h('span',{class:'kx-props-label',text:label}),
  value==null?null:h('output',{class:'kx-props-value',text:String(value)})),controls.length?h('div',{class:'kx-props-ctl'},...controls):null);
 const section=(title,...rows)=>h('section',{class:'kx-props-sec'},title?h('h3',{class:'kx-props-head',text:title}):null,...rows.filter(Boolean));
 // Buttons for a short fixed list (widths, sizes): each says its number, the current one is pressed.
 const chips=(values,current,fmt,pick,act)=>h('div',{class:'kx-props-chips',role:'radiogroup'},...values.map(v=>h('button',{type:'button',class:'kx-props-chip',role:'radio',
  'aria-checked':String(v===current),'aria-pressed':String(v===current),'data-act':act+'-'+v,title:fmt(v),'aria-label':fmt(v),text:String(v),onclick:()=>pick(v)})));
 // Two to four choices drawn as icons (line style, fill): the current one pressed, each named.
 const segmented=(items,current,pick)=>h('div',{class:'kx-props-seg',role:'radiogroup'},...items.map(it=>{const on=it.value===current;
  return h('button',{type:'button',class:'kx-props-segbtn k-ib',role:'radio','aria-checked':String(on),'aria-pressed':String(on),'data-act':it.act,'aria-label':it.label,title:it.label,'data-k-tip':it.label,
   html:icon(it.icon,18),onclick:()=>pick(it.value)})}));
 // A slider with its value beside it; input previews, change commits (one undo step per drag).
 const slider=({min,max,step,value,fmt,act,label,input,change})=>{const out=h('output',{class:'kx-props-value',text:fmt(value)});
  const r=h('input',{type:'range',class:'kx-props-range',min:String(min),max:String(max),step:String(step),value:String(value),'data-act':act,'aria-label':label});
  r.addEventListener('input',()=>{out.textContent=fmt(Number(r.value));input?.(Number(r.value))});r.addEventListener('change',()=>change?.(Number(r.value)));
  return {el:h('div',{class:'kx-props-slider'},r),out}};
 const sliderRow=(label,opts)=>{const s=slider({...opts,label});const el=row(label,null,s.el);el.querySelector('.kx-props-line').append(s.out);return el};
 const divider=()=>h('div',{class:'kx-props-div',role:'separator'});
 const danger=(label,run,act='delete')=>h('button',{type:'button',class:'kx-props-danger','data-act':act,onclick:run},ico('trash',16),h('span',{text:label}));
 return {row,section,chips,segmented,slider,sliderRow,divider,danger,ico};
}
// ------------------------------------------------------------------------------------------------ floating rail and pill
// The tool rail and the options pill both editors share (Sami 2026-12-13, PDF24's layout; the PDF editor first, the
// picture editor since item 5 step 3): small cards that float in the editor's work area (.kx-float), each moved only by
// its own grip (.kx-grip) with the mouse or the arrow keys, kept inside the area, and remembered in localStorage under
// prefix+key. A place the user chose is kept by its nearer side (r: from the right edge), so a pill that grows or
// shrinks with its options keeps that edge where it was. The rail is one narrow card of tool groups split by thin
// lines (.kx-rail, .kx-rail-group, .kx-rail-sep); editor-props.css draws both, the same in both editors.
// floatKit({area:()=>element, prefix:'kpdf.', keyOf:el=>'railPos'|'propsPos'}).
function floatKit({area,prefix,keyOf}){
 const cache={};
 const clamp=(el,pos)=>{const box=area();if(!box)return pos;const pad=6;
  return {x:Math.round(Math.max(pad,Math.min(pos.x,box.clientWidth-el.offsetWidth-pad))),y:Math.round(Math.max(pad,Math.min(pos.y,box.clientHeight-el.offsetHeight-pad)))}};
 const put=(el,pos,keep)=>{
  const p=clamp(el,pos),key=keyOf(el);el.style.left=p.x+'px';el.style.top=p.y+'px';el.style.right='auto';
  if(keep){const bw=area()?.clientWidth||0,w=el.offsetWidth,v={x:p.x,y:p.y,...(p.x+w/2>bw/2?{r:Math.round(bw-p.x-w)}:{})};
   cache[key]=v;try{localStorage.setItem(prefix+key,JSON.stringify(v))}catch{}}
  return p;
 };
 const saved=key=>{let v=cache[key];if(!v)try{v=JSON.parse(localStorage.getItem(prefix+key)||'null')}catch{v=null}
  return v&&Number.isFinite(v.x)&&Number.isFinite(v.y)?v:null};
 // where a kept place puts el now (its kept side held)
 const at=(el,v)=>{const bw=area()?.clientWidth||0;return {x:Number.isFinite(v.r)?bw-v.r-el.offsetWidth:v.x,y:v.y}};
 // el at its kept place, else at fallback() ({x,y} in the area)
 const place=(el,fallback)=>{if(!el||!area())return null;const v=saved(keyOf(el));return put(el,v?at(el,v):fallback(),false)};
 const dragStart=(e,grip)=>{
  if(e.button!==0)return;const el=grip.closest('.kx-float'),box=area();if(!el||!box)return;
  e.preventDefault();e.stopPropagation();
  const b=box.getBoundingClientRect(),r=el.getBoundingClientRect(),dx=e.clientX-r.left,dy=e.clientY-r.top;
  try{grip.setPointerCapture(e.pointerId)}catch{}el.classList.add('is-moving');
  const move=ev=>put(el,{x:ev.clientX-b.left-dx,y:ev.clientY-b.top-dy},false);
  const up=ev=>{grip.removeEventListener('pointermove',move);grip.removeEventListener('pointerup',up);grip.removeEventListener('pointercancel',up);el.classList.remove('is-moving');
   put(el,{x:ev.clientX-b.left-dx,y:ev.clientY-b.top-dy},true)};
  grip.addEventListener('pointermove',move);grip.addEventListener('pointerup',up);grip.addEventListener('pointercancel',up);
 };
 // a grip button (made by the editor, or found in its markup) wired to move its card
 const wire=g=>{
  if(!g||g.dataset.kxWired)return g;g.dataset.kxWired='1';
  g.addEventListener('pointerdown',e=>dragStart(e,g));
  g.addEventListener('keydown',e=>{const d={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]}[e.key];if(!d)return;e.preventDefault();e.stopPropagation();
   const el=g.closest('.kx-float');if(el&&area())put(el,{x:el.offsetLeft+d[0],y:el.offsetTop+d[1]},true)});
  return g;
 };
 return {clamp,put,saved,at,place,dragStart,wire,cache};
}
const api=Object.freeze({FORMATS,formatOf,clampQuality,formatBytes,clearBackdrop,borderColour,removeSolidBackground,
 NUDGE,NUDGE_BIG,dragBox,snapLine,lockAxis,resizeBox,nudgeOf,keepRatio,MODIFIER_HELP,modifierKeys,propsKit,snapTo,guidesOf,modsOf,floatKit});
root.KinanEditorTools=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='object'?window:globalThis);
