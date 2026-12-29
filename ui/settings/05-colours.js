 // ---------- Colours (sami, 2026-11-25) ----------
 // The eight gradient colours as chips (each its own family, theme-preferences.js SETS), then KINAN's gradient picker for
 // colours that are not in the eight, then «My gradients» saved from the picker.
 // The picker is our own (Zen Browser's gradient generator was the reference for how it works, none of its code is used):
 // a colour circle where the angle is the hue and the distance from the centre the saturation, one to three dots (the
 // first is the main one), harmony rules that keep the other dots at fixed hue offsets from the main one, and a
 // brightness slider for the selected dot (each dot keeps its own). Every move recolours the window live; letting go saves.
 const hexToHsv=hex=>{
  const n=parseInt(hex.slice(1),16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255,max=Math.max(r,g,b),d=max-Math.min(r,g,b);
  const h=d?(max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4)*60:0;
  return{h,s:max?d/max:0,v:max};
 };
 const hsvToHex=(h,s,v)=>{const f=n=>{const k=(n+h/60)%6;return v-v*s*Math.max(0,Math.min(k,4-k,1))};
  return '#'+[f(5),f(3),f(1)].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('')};
 // Harmony rules: hue offsets of the other dots from the main dot, by number of dots. «free» lets every dot move alone.
 const HARMONY={1:[['single',[]]],2:[['free',null],['complementary',[180]],['analogous1',[330]]],3:[['free',null],['analogous',[35,325]],['split',[150,210]],['triadic',[120,240]]]};
 const HARMONY_LABEL={single:'kxHarmonySingle',free:'kxHarmonyFree',complementary:'kxHarmonyComplementary',analogous1:'kxHarmonyAnalogous',analogous:'kxHarmonyAnalogous',split:'kxHarmonySplit',triadic:'kxHarmonyTriadic'};
 const gradCss=stops=>stops.length>1?'linear-gradient(135deg,'+stops.join(',')+')':stops[0];
 function colorChips(){
  const l=ensure().look,T=window.KINAN_THEME;
  const chip=(id,stops,on)=>'<button type="button" class="kx-gchip'+(on?' selected':'')+'" data-kx-look-accent="'+id+'" aria-pressed="'+on+'"><span class="kx-gchip-dot" style="background:'+(id!=='custom'&&T.SETS[id]?.backdrop?T.swatchCss(id):gradCss(stops))+'"></span><span>'+tr('kxLookAccent_'+id)+'</span></button>';
  return '<div class="kx-gchips" role="group" aria-label="'+tr('kxStudioColors')+'">'+wallChip()+T.colors.map(id=>chip(id,T.SETS[id].stops,l.accent===id)).join('')+chip('custom',l.customGradient,l.accent==='custom')+'</div>';
 }
 // A wallpaper with a colour of its own offered it as the first suggestion (sami, 2026-11-27); none has one any more.
 function wallColors(){
  // Since 2026-12-04 Home's gradient is the theme's own (it has no colour of its own to offer), so there is no such chip.
  return null;
 }
 function wallChip(){
  const c=wallColors();
  return c?'<button type="button" class="kx-gchip" data-kx-wall-colors="'+c.id+'" data-stops="'+c.stops.join()+'"><span class="kx-gchip-dot" style="background:'+gradCss(c.stops)+'"></span><span>'+tr('kxLookAccent_background')+'</span></button>':'';
 }
 // The wallpaper changed while the chips are on screen (here or in another window): redraw this one chip, only if it differs.
 function syncWallChip(){
  const c=wallColors();
  for(const box of document.querySelectorAll('.kx-gchips')){
   const old=box.querySelector('[data-kx-wall-colors]');
   if((old?old.dataset.kxWallColors+old.dataset.stops:'')===(c?c.id+c.stops.join():''))continue;
   old?.remove();box.insertAdjacentHTML('afterbegin',wallChip());
  }
 }
 // The interface takes the wallpaper's colour; the wallpaper and the saved custom gradient stay as they are.
 function useWallColors(){const c=wallColors();if(!c)return;ensure().look.accent=c.id;save();appearance();redrawLook(custom)}
 document.addEventListener('click',e=>{if(!e.target.closest?.('[data-kx-wall-colors]'))return;e.preventDefault();useWallColors()});
 function gradientPicker(){
  // The points of the gradient in use: the custom one, or the ready one chosen above (editing it makes it custom).
  const l=ensure().look,dots=window.KINAN_THEME.uiColors(l).points.map(hexToHsv);
  // The remembered rule, when it fits this number of points; a ready colour's own points always open free.
  const rules=HARMONY[dots.length]||HARMONY[1],harmony=(rules.find(([key])=>l.accent==='custom'&&key===l.gradientHarmony)||rules[0])[0];
  return '<div class="kx-grad" data-kx-grad data-sel="0" data-harmony="'+harmony+'" data-dots="'+esc(JSON.stringify(dots))+'">'+
   '<div class="kx-grad-field" data-kx-grad-field tabindex="0" role="application" aria-label="'+tr('kxGradField')+'" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Plus Minus Delete"></div>'+
   '<div class="kx-grad-tools">'+
    '<button type="button" class="kx-grad-btn" data-kx-grad-op="remove" aria-label="'+tr('kxGradRemove')+'">'+KinanIcons.svg('minus')+'</button>'+
    '<button type="button" class="kx-grad-harmony" data-kx-grad-op="harmony"></button>'+
    '<button type="button" class="kx-grad-btn" data-kx-grad-op="add" aria-label="'+tr('kxGradAdd')+'">'+KinanIcons.svg('plus')+'</button></div>'+
   '<label class="kx-grad-light"><span>'+tr('kxColorBrightness')+'</span><input type="range" data-kx-grad-v min="0" max="100" value="'+Math.round(dots[0].v*100)+'"></label>'+
   '<div class="kx-grad-result"><span class="kx-grad-preview" data-kx-grad-preview></span><span class="kx-grad-codes" dir="ltr" data-kx-grad-codes></span>'+
   '<button type="button" class="kx-action" data-kx-grad-op="save"><span>'+tr('kxGradSave')+'</span></button></div></div>';
 }
 function savedGradients(){
  const list=ensure().look.savedGradients||[];
  return '<div class="kx-saved-grads" data-kx-saved-grads'+(list.length?'':' hidden')+'><span>'+tr('kxGradSaved')+'</span><div>'+
   list.map((g,i)=>'<span class="kx-saved-grad"><button type="button" data-kx-grad-saved="'+i+'" style="background:'+gradCss(g)+'" aria-label="'+esc(g.join(' '))+'"></button>'+
    '<button type="button" class="kx-saved-grad-x" data-kx-grad-unsave="'+i+'" aria-label="'+tr('kxGradUnsave')+'">'+KinanIcons.svg('close')+'</button></span>').join('')+'</div></div>';
 }
 function colorsSection(){
  setTimeout(()=>document.querySelectorAll('[data-kx-grad]').forEach(paintGrad),0);
  // Tint (look.tint → data-look-tint): the windows and surfaces follow --tint-k in theme-system.css as before (none is
  // neutral); the bars always wear the set's soft gradient and each level adds an equal step (theme-preferences.js BAR_STEP).
  const tint=group('kxColorTint',segmented('kxTintAmount','data-kx-look-tint',ensure().look.tint,[['none','kxTintNone'],['soft','kxTintSoft'],['medium','kxTintMedium'],['strong','kxTintStrong']]));
  const l=ensure().look,gradients=group('kxGradientsTitle',[['accentGradient','kxGradAccent'],['loadingGradient','kxGradLoading']].map(([key,label])=>
   '<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-kx-look-switch="'+key+'" '+(l[key]?'checked':'')+'></label>').join(''));
  return group('kxColorsSuggested',colorChips())+tint+gradients+group('kxGradPicker',gradientPicker()+savedGradients());
 }
 // «My colour on Home» (look.homeGradient): one switch, in Wallpaper (it decides what Home shows).
 function homeColourToggle(){
  return '<label class="kx-toggle"><span>'+tr('kxHomeColor')+'</span><input type="checkbox" role="switch" data-kx-home-colour '+(ensure().look.homeGradient?'checked':'')+'></label>';
 }
 // Draws the dots, the harmony label, the preview and the codes from the picker's state (no redraw of the page).
 function gradState(el){const dots=JSON.parse(el.dataset.dots||'[]');return{dots,sel:Math.min(dots.length-1,Number(el.dataset.sel)||0),harmony:el.dataset.harmony||'free'}}
 function gradStops(st){return st.dots.map(d=>hsvToHex(d.h,d.s,d.v))}
 function paintGrad(el){
  const st=gradState(el),field=el.querySelector('[data-kx-grad-field]'),stops=gradStops(st);
  let dots=[...field.querySelectorAll('.kx-grad-dot')];
  while(dots.length<st.dots.length){const d=document.createElement('span');d.className='kx-grad-dot';d.tabIndex=0;d.setAttribute('role','button');field.append(d);dots.push(d)}
  dots.slice(st.dots.length).forEach(d=>d.remove());dots=dots.slice(0,st.dots.length);
  st.dots.forEach((d,i)=>{const a=d.h*Math.PI/180,node=dots[i];node.dataset.i=i;node.classList.toggle('is-main',i===0);node.classList.toggle('is-selected',i===st.sel);
   node.setAttribute('aria-pressed',String(i===st.sel));node.setAttribute('aria-label',t('kxGradDot').replace('{n}',i+1)+' '+stops[i]);
   node.style.left=(50+Math.cos(a)*d.s*50)+'%';node.style.top=(50+Math.sin(a)*d.s*50)+'%';node.style.setProperty('--dot',stops[i])});
  // The circle is dimmed, and the slider set, by the selected dot's own brightness.
  field.style.setProperty('--grad-v',st.dots[st.sel].v);
  el.querySelector('[data-kx-grad-v]').value=Math.round(st.dots[st.sel].v*100);
  el.querySelector('.kx-grad-harmony').textContent=t(HARMONY_LABEL[st.harmony]||'kxHarmonyFree');
  el.querySelector('.kx-grad-harmony').disabled=st.dots.length<2;
  el.querySelector('[data-kx-grad-op="add"]').disabled=st.dots.length>=3;
  el.querySelector('[data-kx-grad-op="remove"]').disabled=st.dots.length<=1;
  el.querySelector('[data-kx-grad-preview]').style.background=gradCss(stops);
  el.querySelector('[data-kx-grad-codes]').textContent=stops.join('  ');
 }
 // The other dots follow the main one when a harmony rule is on.
 function applyHarmony(st){
  const rule=(HARMONY[st.dots.length]||[]).find(([k])=>k===st.harmony);
  if(rule&&rule[1])rule[1].forEach((off,i)=>{st.dots[i+1]={...st.dots[i+1],h:(st.dots[0].h+off)%360,s:st.dots[0].s}});
  return st;
 }
 function gradCommit(el,st,commit){
  el.dataset.dots=JSON.stringify(st.dots);el.dataset.sel=String(st.sel);el.dataset.harmony=st.harmony;
  if(st.dots.length>1)ensure().look.gradientHarmony=st.harmony;
  paintGrad(el);
  // A colour shown but not yet saved is remembered here, so whatever ends the change can still save it (gradFlush).
  const stops=gradStops(st);gradPending=commit?null:stops;setCustomGradient(stops,commit);
 }
 let gradPending=null,gradIdle=0;
 function gradFlush(){clearTimeout(gradIdle);const stops=gradPending;gradPending=null;if(stops)setCustomGradient(stops,true)}
 // The window itself closing: save, then hand the profile copy over at once (app.js already ran its own flush).
 for(const type of ['pagehide','beforeunload'])window.addEventListener(type,()=>{if(gradPending){gradFlush();flushUiPreferences()}});
 // Adding or removing a dot from the keyboard leaves the focus on the selected dot.
 function gradKeepFocus(el,change){
  const field=el.querySelector('[data-kx-grad-field]'),had=field.contains(document.activeElement);change();
  if(had)field.querySelector('.kx-grad-dot.is-selected')?.focus({preventScroll:true});
 }
 const range=(id,label,value,max=100)=>'<label class="kx-range"><span>'+tr(label)+'</span><input data-kx-wall="'+id+'" type="range" min="0" max="'+max+'" value="'+value+'"><output>'+(id==='blur'?unit('unitPx',value):value+'%')+'</output></label>';
