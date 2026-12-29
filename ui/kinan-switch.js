/* KINAN switch behaviour: drag and Enter for every on/off setting.
 * The <input type="checkbox"> stays the real control: it keeps its data-attributes, a plain click and Space
 * toggle it natively, and a drag ends by setting checked and firing input + change, so every existing
 * listener keeps working. Code that sets checked or disabled itself (floatingToggle and others) is left alone:
 * a disabled switch never starts a drag, and one disabled mid-drag is not changed when the drag ends.
 * Direction follows the element's own writing direction, so Arabic drags on to the left, English to the right.
 * Styling lives in experience-v2.css (search for "KINAN switch"). */
(function(){
  'use strict';
  const SELECTOR='.kx-toggle input[type="checkbox"],.browser-switch input[type="checkbox"],.site-info-permission input[role="switch"]';
  const TRAVEL=18;  // px the knob travels between off and on
  const SLOP=4;     // px of movement before a press becomes a drag
  let drag=null,swallow=null;

  const isSwitch=el=>el instanceof HTMLInputElement&&el.matches(SELECTOR);
  const progress=(d,x)=>Math.min(1,Math.max(0,(d.start?1:0)+(x-d.x0)*(d.rtl?-1:1)/TRAVEL));
  const clear=d=>{d.el.classList.remove('kx-sw-drag');d.el.style.removeProperty('--kx-sw-p')};

  document.addEventListener('pointerdown',event=>{
    if(event.button!==0||drag)return;
    const el=event.target;
    if(!isSwitch(el)||el.disabled)return;
    drag={el,id:event.pointerId,x0:event.clientX,start:el.checked,rtl:getComputedStyle(el).direction==='rtl',moved:false,p:el.checked?1:0};
  },true);

  document.addEventListener('pointermove',event=>{
    const d=drag;
    if(!d||event.pointerId!==d.id)return;
    if(d.el.disabled||!d.el.isConnected){clear(d);drag=null;return}
    if(!d.moved){
      if(Math.abs(event.clientX-d.x0)<SLOP)return;
      d.moved=true;
      try{d.el.setPointerCapture(event.pointerId)}catch{}
      d.el.classList.add('kx-sw-drag');
    }
    d.p=progress(d,event.clientX);
    d.el.style.setProperty('--kx-sw-p',d.p.toFixed(3));
    event.preventDefault();
  },true);

  function finish(event,cancelled){
    const d=drag;
    if(!d||event.pointerId!==d.id)return;
    drag=null;
    if(!d.moved)return;  // a plain press: the native click toggles it
    clear(d);
    // The click that follows this pointerup must not toggle the switch a second time.
    swallow=d.el;setTimeout(()=>{if(swallow===d.el)swallow=null},0);
    if(cancelled||d.el.disabled||!d.el.isConnected)return;
    const next=d.p>=.5;
    if(next===d.el.checked)return;
    d.el.checked=next;
    d.el.dispatchEvent(new Event('input',{bubbles:true}));
    d.el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  document.addEventListener('pointerup',event=>finish(event,false),true);
  document.addEventListener('pointercancel',event=>finish(event,true),true);

  document.addEventListener('click',event=>{
    if(!swallow)return;
    const el=swallow,target=event.target;
    if(target===el||(target instanceof Element&&target.closest('label')?.contains(el))){
      swallow=null;event.preventDefault();event.stopImmediatePropagation();
    }
  },true);

  // Space toggles a checkbox natively; Enter does the same for a switch.
  document.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.repeat||event.isComposing)return;
    const el=event.target;
    if(!isSwitch(el)||el.disabled)return;
    event.preventDefault();
    el.click();
  },true);

  window.KinanSwitch=Object.freeze({selector:SELECTOR});
})();
