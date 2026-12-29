/* KINAN PDF editor: its own colour chooser (owner 2026-12-08: a full choice for text, marks, shapes, highlight and
 * pen; never <input type=color> and never the browser's colour picker component, which stays untouched).
 * A popover: ready colours (greys and ten hues in five tones), the colours used lately (kept in this page's storage),
 * a hue strip and a saturation/brightness field drawn on canvas, and a hex box. Colours are 0..1 RGB, as the file
 * writes them. Theme variables only (pdf-editor.css .kpdf-color).
 *   open(anchor, {value:[r,g,b], title, onPick(rgb)}) — a ready or recent colour picks at once and closes; the field,
 *   the strip and the hex box preview the colour and «Apply» (or Enter) picks it. */
(function(){
'use strict';
const HUES=[0,24,45,75,120,165,190,210,235,275];
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
function hsvToRgb(h,s,v){const f=n=>{const k=(n+h/60)%6;return v-v*s*Math.max(0,Math.min(k,4-k,1))};return [f(5),f(3),f(1)]}
function rgbToHsv([r,g,b]){const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0;
 if(d){if(max===r)h=((g-b)/d)%6;else if(max===g)h=(b-r)/d+2;else h=(r-g)/d+4;h*=60;if(h<0)h+=360}
 return {h,s:max?d/max:0,v:max}}
function hslToRgb(h,s,l){const a=s*Math.min(l,1-l),f=n=>{const k=(n+h/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1))};return [f(0),f(8),f(4)]}
const toHex=c=>'#'+c.map(v=>Math.round(clamp(v,0,1)*255).toString(16).padStart(2,'0')).join('');
function fromHex(s){const m=/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(s||'').trim());if(!m)return null;let x=m[1];if(x.length===3)x=[...x].map(c=>c+c).join('');
 return [0,2,4].map(i=>Math.round(parseInt(x.slice(i,i+2),16)/255*1000)/1000)}
const round=c=>c.map(v=>Math.round(clamp(v,0,1)*1000)/1000);
function presets(){
 const rows=[['#000000','#1d2330','#434343','#666666','#999999','#b7b7b7','#cccccc','#e0e0e0','#f3f3f3','#ffffff']];
 for(const [s,l] of [[.85,.88],[.8,.72],[.78,.5],[.85,.36],[.9,.24]])rows.push(HUES.map(h=>toHex(hslToRgb(h,s,l))));
 return rows;
}
const RECENT_KEY='kpdf-recent-colours';
function recent(){try{const v=JSON.parse(localStorage.getItem(RECENT_KEY)||'[]');return Array.isArray(v)?v.filter(x=>fromHex(x)).slice(0,10):[]}catch{return []}}
function remember(hex){try{const list=[hex,...recent().filter(x=>x.toLowerCase()!==hex.toLowerCase())].slice(0,10);localStorage.setItem(RECENT_KEY,JSON.stringify(list))}catch{}}
window.KinanPdfColor={toHex,fromHex,hsvToRgb,rgbToHsv,presets,recent,create({h,t,icon}){
 let box=null;
 function close(){if(!box)return;document.removeEventListener('pointerdown',box._outside,true);document.removeEventListener('keydown',box._keys,true);box.remove();box=null}
 function open(anchor,{value=[0.11,0.14,0.19],title='',onPick}={}){
  close();
  let hsv=rgbToHsv(value);
  const pick=rgb=>{const c=round(rgb);remember(toHex(c));close();onPick?.(c)};
  const swatch=(hex,group)=>h('button',{type:'button',class:'kpdf-cswatch',role:'option','data-colour':hex,'data-group':group,'aria-label':hex,title:hex,style:{'--sw':hex},
   'aria-selected':String(toHex(value)===hex.toLowerCase()),onclick:()=>pick(fromHex(hex))});
  const grid=h('div',{class:'kpdf-cgrid',role:'listbox','aria-label':t('pdfColorPresets')});
  for(const row of presets())for(const hex of row)grid.append(swatch(hex,'preset'));
  const rec=recent();
  const recentRow=h('div',{class:'kpdf-crecent',role:'listbox','aria-label':t('pdfColorRecent')},...rec.map(x=>swatch(x,'recent')));
  // the field (saturation across, brightness up) and the hue strip
  const field=h('canvas',{class:'kpdf-cfield',width:232,height:128,tabindex:'0',role:'slider','aria-label':t('pdfColorShade')});
  const hue=h('canvas',{class:'kpdf-chue',width:232,height:14,tabindex:'0',role:'slider','aria-label':t('pdfColorHue'),'aria-valuemin':'0','aria-valuemax':'360'});
  const preview=h('span',{class:'kpdf-cpreview','aria-hidden':'true'});
  const hex=h('input',{type:'text',class:'kpdf-chex',dir:'ltr',spellcheck:'false',maxlength:'7','aria-label':t('pdfColorHex'),value:toHex(value)});
  const apply=h('button',{type:'button',class:'kpdf-btn primary','data-act':'colour-apply',text:t('pdfColorApply'),onclick:()=>pick(hsvToRgb(hsv.h,hsv.s,hsv.v))});
  const draw=()=>{
   const g=field.getContext('2d'),W=field.width,H=field.height;
   g.fillStyle=toHex(hsvToRgb(hsv.h,1,1));g.fillRect(0,0,W,H);
   let gr=g.createLinearGradient(0,0,W,0);gr.addColorStop(0,'#fff');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,W,H);
   gr=g.createLinearGradient(0,0,0,H);gr.addColorStop(0,'rgba(0,0,0,0)');gr.addColorStop(1,'#000');g.fillStyle=gr;g.fillRect(0,0,W,H);
   const x=hsv.s*W,y=(1-hsv.v)*H;g.lineWidth=2;g.strokeStyle=hsv.v>.5?'#000':'#fff';g.beginPath();g.arc(x,y,6,0,Math.PI*2);g.stroke();
   const k=hue.getContext('2d'),hw=hue.width,hh=hue.height,hg=k.createLinearGradient(0,0,hw,0);
   for(let d=0;d<=360;d+=30)hg.addColorStop(d/360,toHex(hsvToRgb(d%360,1,1)));
   k.fillStyle=hg;k.fillRect(0,0,hw,hh);const hx=hsv.h/360*hw;k.fillStyle='#fff';k.strokeStyle='#000';k.lineWidth=1;k.fillRect(hx-2,0,4,hh);k.strokeRect(hx-2,.5,4,hh-1);
   const c=hsvToRgb(hsv.h,hsv.s,hsv.v);preview.style.setProperty('--sw',toHex(c));
   if(document.activeElement!==hex)hex.value=toHex(c);
   field.setAttribute('aria-valuetext',Math.round(hsv.s*100)+'% · '+Math.round(hsv.v*100)+'%');hue.setAttribute('aria-valuenow',String(Math.round(hsv.h)));
  };
  const drag=(el,fn)=>el.addEventListener('pointerdown',e=>{e.preventDefault();el.setPointerCapture(e.pointerId);el.focus();
   const at=ev=>{const r=el.getBoundingClientRect();fn(clamp((ev.clientX-r.left)/r.width,0,1),clamp((ev.clientY-r.top)/r.height,0,1));draw()};
   at(e);const move=ev=>at(ev),up=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',up)};
   el.addEventListener('pointermove',move);el.addEventListener('pointerup',up)});
  // The field reads left to right in both languages (a colour field is not text).
  drag(field,(x,y)=>{hsv.s=x;hsv.v=1-y});drag(hue,x=>{hsv.h=Math.min(359.9,x*360)});
  field.addEventListener('keydown',e=>{const d=e.shiftKey?.1:.02;const m={ArrowLeft:[-d,0],ArrowRight:[d,0],ArrowUp:[0,d],ArrowDown:[0,-d]}[e.key];if(!m)return;e.preventDefault();hsv.s=clamp(hsv.s+m[0],0,1);hsv.v=clamp(hsv.v+m[1],0,1);draw()});
  hue.addEventListener('keydown',e=>{const d=e.shiftKey?15:3;const m={ArrowLeft:-d,ArrowRight:d,ArrowDown:-d,ArrowUp:d}[e.key];if(m==null)return;e.preventDefault();hsv.h=(hsv.h+m+360)%360;draw()});
  hex.addEventListener('input',()=>{const c=fromHex(hex.value);hex.classList.toggle('is-bad',!c);if(c){hsv=rgbToHsv(c);draw()}});
  hex.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const c=fromHex(hex.value);if(c)pick(c)}});
  box=h('div',{class:'kpdf-color',role:'dialog','aria-label':title||t('pdfColorTitle')},
   h('p',{class:'kpdf-ctitle',text:title||t('pdfColorTitle')}),
   h('p',{class:'kpdf-clabel',text:t('pdfColorPresets')}),grid,
   rec.length?h('p',{class:'kpdf-clabel',text:t('pdfColorRecent')}):null,rec.length?recentRow:null,
   h('p',{class:'kpdf-clabel',text:t('pdfColorCustom')}),h('div',{class:'kpdf-cpicker',dir:'ltr'},field,hue),
   h('div',{class:'kpdf-crow'},preview,hex,apply));
  document.body.append(box);
  draw();
  const r=anchor.getBoundingClientRect(),w=box.offsetWidth,bh=box.offsetHeight,rtl=document.documentElement.dir==='rtl';
  let top=r.bottom+6;if(top+bh>innerHeight-8)top=Math.max(8,r.top-bh-6);
  box.style.top=Math.round(top)+'px';box.style.left=Math.round(clamp(rtl?r.right-w:r.left,8,innerWidth-w-8))+'px';
  box._outside=e=>{if(!box.contains(e.target)&&!anchor.contains(e.target))close()};
  box._keys=e=>{if(e.key==='Escape'&&box){e.preventDefault();e.stopPropagation();close();anchor.focus?.()}};
  setTimeout(()=>{if(box){document.addEventListener('pointerdown',box._outside,true);document.addEventListener('keydown',box._keys,true)}},0);
  (grid.querySelector('[aria-selected="true"]')||grid.querySelector('button')).focus();
  return box;
 }
 return {open,close,isOpen:()=>!!box};
}};
})();
