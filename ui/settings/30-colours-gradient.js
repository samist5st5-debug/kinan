 // The gradient picker: press a dot to select it and drag it to move it (the main one moves its harmony with it); a press
 // alone moves nothing. The remove button, Delete or a right-click removes a dot; arrows move the selected dot (left/right the
 // hue, up/down the saturation) and the colour is saved once the presses stop; + and - add or remove a dot.
 function fieldPoint(field,ev){const r=field.getBoundingClientRect(),x=(ev.clientX-r.left)/r.width*2-1,y=(ev.clientY-r.top)/r.height*2-1;
  return{h:(Math.atan2(y,x)*180/Math.PI+360)%360,s:Math.min(1,Math.hypot(x,y))}}
 document.addEventListener('pointerdown',e=>{
  const field=e.target.closest?.('[data-kx-grad-field]');if(!field||e.button!==0)return;
  e.preventDefault();field.focus();
  const el=field.closest('[data-kx-grad]'),dotEl=e.target.closest('.kx-grad-dot');if(!dotEl)return;
  field.setPointerCapture?.(e.pointerId);
  const st=gradState(el),i=Number(dotEl.dataset.i),box=dotEl.getBoundingClientRect();
  // The dot keeps the place under the hand: the pointer's distance from its centre travels with the drag.
  const off={x:box.left+box.width/2-e.clientX,y:box.top+box.height/2-e.clientY};
  st.sel=i;el.dataset.sel=String(i);paintGrad(el);dotEl.focus({preventScroll:true});
  let moved=false;
  const move=ev=>{
   if(!moved&&Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<4)return; // a hand's tremor on a click is not a drag
   moved=true;field.classList.add('kx-grad-drag');
   if(i>0)st.harmony='free'; // moving a follower by hand frees it
   st.dots[i]={...st.dots[i],...fieldPoint(field,{clientX:ev.clientX+off.x,clientY:ev.clientY+off.y})};
   if(i===0)applyHarmony(st);gradCommit(el,st,false);
  };
  // The release is heard on the window: the circle may be gone by then (the window closed or redrew under the hand).
  const up=()=>{field.removeEventListener('pointermove',move);for(const type of ['pointerup','pointercancel'])window.removeEventListener(type,up,true);
   field.classList.remove('kx-grad-drag');gradFlush()};
  field.addEventListener('pointermove',move);for(const type of ['pointerup','pointercancel'])window.addEventListener(type,up,true);
 });
 document.addEventListener('contextmenu',e=>{
  const dotEl=e.target.closest?.('[data-kx-grad] .kx-grad-dot');if(!dotEl)return;
  e.preventDefault();gradRemove(dotEl.closest('[data-kx-grad]'),Number(dotEl.dataset.i));
 });
 function gradAdd(el){
  const st=gradState(el);if(st.dots.length>=3)return;
  // «free», once there are two points, stays free: a new point must not move the others.
  const rules=HARMONY[st.dots.length+1],rule=st.dots.length>1&&st.harmony==='free'?rules[0]:rules[1]||rules[0];st.dots.push({...st.dots[0],h:(st.dots[0].h+60)%360});st.sel=st.dots.length-1;
  st.harmony=rule[0];applyHarmony(st);gradCommit(el,st,true);
 }
 // Removes one dot (the selected one unless told which) and moves no other.
 function gradRemove(el,at){
  const st=gradState(el);if(st.dots.length<2)return;
  const i=at??st.sel;st.dots.splice(i,1);st.sel=Math.min(i,st.dots.length-1);st.harmony=(HARMONY[st.dots.length]||HARMONY[1])[0][0];gradCommit(el,st,true);
 }
 // Reaching a dot with the keyboard selects it.
 document.addEventListener('focusin',e=>{
  const dotEl=e.target.closest?.('[data-kx-grad] .kx-grad-dot');if(!dotEl)return;
  const el=dotEl.closest('[data-kx-grad]');el.dataset.sel=dotEl.dataset.i;paintGrad(el);
 });
 document.addEventListener('keydown',e=>{
  const field=e.target.closest?.('[data-kx-grad-field]');if(!field)return;
  const el=field.closest('[data-kx-grad]');
  if(e.key==='+'||e.key==='='){e.preventDefault();return gradKeepFocus(el,()=>gradAdd(el))}
  if(e.key==='-'||e.key==='Delete'){e.preventDefault();return gradKeepFocus(el,()=>gradRemove(el))}
  const big=e.shiftKey?5:1,d={ArrowRight:[3*big,0],ArrowLeft:[-3*big,0],ArrowUp:[0,.02*big],ArrowDown:[0,-.02*big]}[e.key];if(!d)return;
  e.preventDefault();const st=gradState(el),i=st.sel,dot=st.dots[i];
  if(i>0)st.harmony='free'; // moving a follower by hand frees it
  st.dots[i]={...dot,h:(dot.h+d[0]+360)%360,s:Math.min(1,Math.max(0,dot.s+d[1]))};if(i===0)applyHarmony(st);
  gradCommit(el,st,false);clearTimeout(gradIdle);gradIdle=setTimeout(gradFlush,500);
 });
 document.addEventListener('change',e=>{
  const key=e.target.dataset?.kxHomeColour!==undefined?'homeGradient':e.target.dataset?.kxLookSwitch;if(key!=='homeGradient'&&!window.KINAN_THEME.GRADIENTS.includes(key))return;
  ensure().look[key]=e.target.checked;save();appearance();
 });
 document.addEventListener('input',e=>{
  const r=e.target.closest?.('[data-kx-grad-v]');if(!r)return;
  const el=r.closest('[data-kx-grad]'),st=gradState(el);st.dots[st.sel].v=r.value/100;gradCommit(el,st,false);
 });
 document.addEventListener('change',e=>{
  const r=e.target.closest?.('[data-kx-grad-v]');if(!r)return;
  const el=r.closest('[data-kx-grad]'),st=gradState(el);
  // A released slider that stands where the point already is leaves its exact colour (the slider counts whole percents).
  if(Math.round(st.dots[st.sel].v*100)!==Number(r.value))st.dots[st.sel].v=r.value/100;
  gradCommit(el,st,true);
 });
 document.addEventListener('click',e=>{
  const op=e.target.closest?.('[data-kx-grad-op]'),saved=e.target.closest?.('[data-kx-grad-saved]'),unsave=e.target.closest?.('[data-kx-grad-unsave]');
  if(!op&&!saved&&!unsave)return;
  e.preventDefault();const look=ensure().look;
  if(saved){look.gradientHarmony='free';setCustomGradient(look.savedGradients[Number(saved.dataset.kxGradSaved)],true);redrawLook(custom);return}
  if(unsave)return gradUnsave(Number(unsave.dataset.kxGradUnsave));
  const el=op.closest('[data-kx-grad]'),kind=op.dataset.kxGradOp;
  if(kind==='add')return gradAdd(el);
  if(kind==='remove')return gradRemove(el);
  if(kind==='harmony'){const st=gradState(el),rules=HARMONY[st.dots.length]||HARMONY[1],at=rules.findIndex(([k])=>k===st.harmony);
   st.harmony=rules[(at+1)%rules.length][0];applyHarmony(st);return gradCommit(el,st,true)}
  if(kind==='save'){const stops=gradStops(gradState(el)),others=(look.savedGradients||[]).filter(g=>g.join()!==stops.join());
   // A full list says so: the oldest is never dropped to make room.
   if(others.length>=SAVED_GRADIENTS_MAX)return h.notify('kxGradSavedFull');
   look.savedGradients=[stops,...others];setCustomGradient(stops,true);redrawLook(custom);h.notify('kxGradSavedDone')}
 });
 const SAVED_GRADIENTS_MAX=8; // the same cap normalizeLook applies
 function gradUnsave(at){
  const [removed]=ensure().look.savedGradients.splice(at,1);if(!removed)return;
  save();redrawLook(custom);
  h.notify('kxGradDeleted',{label:'kxStudioSectionUndo',run:()=>{
   const list=ensure().look.savedGradients;if(list.some(g=>g.join()===removed.join()))return;
   if(list.length>=SAVED_GRADIENTS_MAX)return h.notify('kxGradSavedFull');
   list.splice(at,0,removed);save();redrawLook(custom);
  }});
  document.querySelector('#notice .notice-action')?.focus({preventScroll:true});
 }
