// KINAN Design v2 "settle" (docs/design-v2-spec.md §4): one shared indicator (.tab-flow) is the current tab's
// fill. It glides to the newly current tab with a short stretch along the travel axis, tabs that change place
// slide there, and a new tab reveals itself. app-toolbar.js rewrites #tabs on every repaint, so this only
// watches #tabs (the same element in the top strip and in the vertical list) and never calls the shell.
(function(){
'use strict';
const tabs=document.getElementById('tabs');
if(!tabs||typeof tabs.animate!=='function'||typeof MutationObserver!=='function')return;
const flow=document.createElement('span');
flow.className='tab-flow';flow.setAttribute('aria-hidden','true');
// The holder is 0x0: app-toolbar.js sums the widths of #tabs' children to size the strip, so only its child is drawn.
const fill=flow.appendChild(document.createElement('span'));fill.className='tab-flow-fill';
// Timing, curves and reduced motion are the motion system's (ui/kinan-motion.js, tokens in ui/kinan-motion.css).
const M=KinanMotion,still=M.reduced,time=()=>M.ms('--t-med');
const keyOf=node=>node.dataset.activate?'t'+node.dataset.activate:node.dataset.groupId?'g'+node.dataset.groupId:'';
let last=null;

function measure(){
  const rail=tabs.closest('#verticalTabs'),vertical=!!rail,positions=new Map();let current=null;
  // The tiles live in two parts of #tabs: the fixed pinned block and the scrolling rest.
  for(const node of tabs.querySelectorAll(':scope > .tabs-pins > *, :scope > .tabs-scroll > *')){
    if(node===flow)continue;const key=keyOf(node);if(!key)continue;
    positions.set(key,{node,x:node.offsetLeft,y:node.offsetTop,w:node.offsetWidth});
    if(node.classList.contains('current'))current=node;
  }
  let box=null,tile=false;
  if(current){
    box={x:current.offsetLeft,y:current.offsetTop,w:current.offsetWidth,h:current.offsetHeight};
    // A full-width list row runs on to the page edge of the list (#tabs' padding there belongs to the flow).
    tile=vertical&&current.classList.contains('pinned')&&!document.body.classList.contains('kx-vertical-icons');
    if(vertical&&!tile){
      if(rail.dataset.side==='left')box.w=tabs.clientWidth-box.x;
      else{box.w+=box.x;box.x=0}
    }
  }
  return{vertical,container:tabs.parentElement,order:[...positions.keys()].join(),active:current?keyOf(current):'',positions,box,tile};
}
const same=(a,b)=>!!a&&!!b&&a.x===b.x&&a.y===b.y&&a.w===b.w&&a.h===b.h;
const px=box=>({left:box.x+'px',top:box.y+'px',width:box.w+'px',height:box.h+'px'});
function place(box){const s=px(box);for(const k in s)fill.style[k]=s[k]}

// Agreed motion 3b (owner 2026-12-09): in the top strip the current tab is a wide pill and every other tab a circle
// (design-tabs.css «Islands»). Picking a tab used to animate width / max-width / flex-basis for .38s: every tab re-laid out
// on every frame. Now the layout takes its final widths at once and the change is played FLIP style: each tab slides from
// where it was drawn to its new place (transform only) and the new pill opens from where its circle was (clip-path, so its
// name is never squeezed by a scale). A pick in the middle of a glide starts from where each tab is drawn at that moment
// (flights below), never from its old resting place: quick clicks are interruptible. Spring curve (KinanMotion), still
// under reduced motion. scripts/tab-flip-runtime.js.
const flights=new Map(); // key -> the glide on screen: {t0,dur,from:{x,w},to:{x,w}} in the strip's layout coordinates
function drawnBox(key,box){
  const f=flights.get(key);if(!f||f.to.x!==box.x||f.to.w!==box.w)return box;
  const k=(performance.now()-f.t0)/f.dur;if(k>=1){flights.delete(key);return box}
  const e=M.ease(Math.max(0,k));
  return{x:f.from.x+(f.to.x-f.from.x)*e,w:f.from.w+(f.to.w-f.from.w)*e};
}
function flipStrip(before,now){
  const dur=time(),easing=M.spring(),t0=performance.now(),rtl=getComputedStyle(tabs).direction==='rtl';
  const next=new Map();
  for(const [key,pos] of now.positions){
    const old=before.positions.get(key);if(!old)continue;
    const to={x:pos.x,w:pos.w},from=drawnBox(key,{x:old.x,w:old.w});
    for(const a of pos.node.getAnimations())if(a.id==='kx-tab-flip')a.cancel();
    if(Math.abs(from.x-to.x)<.5&&Math.abs(from.w-to.w)<.5)continue;
    let run;
    if(from.w<to.w-.5){
      // Wider now (the new pill): it opens from the part of its box its circle covered, clipped, not scaled.
      const l=Math.max(0,from.x-to.x),r=Math.max(0,to.x+to.w-(from.x+from.w));
      // Clipped with the tab's own corners (owner 2026-12-10): a 999px capsule cut the corners of the open tab's gradient rim
      // for the whole glide, so the rim looked broken until the clip ended. The closing frame clips nothing.
      const corner=getComputedStyle(pos.node).borderRadius||'0px';
      run=pos.node.animate([{clipPath:'inset(0 '+r+'px 0 '+l+'px round '+corner+')'},{clipPath:'inset(0 0 0 0 round '+corner+')'}],{duration:dur,easing});
    }else{
      // Same width or narrower (a circle, the old pill): it slides, its reading start edge from where it was drawn.
      const dx=rtl?from.x+from.w-(to.x+to.w):from.x-to.x;
      run=pos.node.animate([{transform:'translateX('+dx+'px)'},{transform:'none'}],{duration:dur,easing});
    }
    run.id='kx-tab-flip';next.set(key,{t0,dur,from,to});
  }
  flights.clear();for(const [k,v] of next)flights.set(k,v);
}

function update(structural){
  if(flow.parentNode!==tabs){tabs.prepend(flow);observer.takeRecords()}
  const now=measure(),before=last;last=now;
  flow.hidden=!now.box;flow.classList.toggle('is-tile',now.tile);
  const moved=before&&structural&&before.container===now.container&&before.vertical===now.vertical;
  // The top strip (no shared indicator there): a new current tab or a new order is played by flipStrip.
  if(moved&&!now.vertical&&(before.active!==now.active||before.order!==now.order)){
    if(still()){flights.clear();return}
    flipStrip(before,now);
    for(const [key,pos] of now.positions)if(!before.positions.has(key))reveal(pos.node,false);
    return;
  }
  if(!now.box)return;
  const glide=moved&&before.box&&before.active!==now.active&&!still();
  if(glide){
    // Start from where the indicator is drawn right now, so a glide that is still running is retargeted, not restarted.
    const from=getComputedStyle(fill),start={left:from.left,top:from.top,width:from.width,height:from.height};
    for(const a of fill.getAnimations())a.cancel();
    place(now.box);
    fill.animate([{...start,transform:'none'},{offset:.45,transform:now.vertical?'scaleY(1.06)':'scaleX(1.06)'},{...px(now.box),transform:'none'}],
      {duration:time(),easing:M.spring()});
  }else if(!same(before?.box,now.box)||fill.style.width===''){
    for(const a of fill.getAnimations())a.cancel();
    place(now.box);
  }
  if(!moved||before.order===now.order||still())return;
  const easing=M.token('--ease-settle'),duration=time();
  for(const [key,pos] of now.positions){
    const old=before.positions.get(key);
    if(old){
      const dx=old.x-pos.x,dy=old.y-pos.y;
      if(Math.abs(dx)>1||Math.abs(dy)>1)pos.node.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{duration,easing});
    }else reveal(pos.node,now.vertical);
  }
}
// A new tab opens from its start edge (the right in Arabic), or from its top in the list.
function reveal(node,vertical){
  const rtl=document.documentElement.dir==='rtl',hidden=vertical?'inset(0 0 100% 0)':rtl?'inset(0 0 0 100%)':'inset(0 100% 0 0)';
  node.animate([{opacity:0,clipPath:hidden},{opacity:1,clipPath:'inset(0)'}],{duration:time(),easing:M.token('--ease-settle')});
}

const observer=new MutationObserver(records=>update(records.some(r=>r.type==='childList')));
tabs.classList.add('has-flow');
observer.observe(tabs,{childList:true,attributes:true,attributeFilter:['style','class','data-density','aria-orientation']});
for(const part of tabs.querySelectorAll(':scope > .tabs-pins, :scope > .tabs-scroll'))observer.observe(part,{childList:true});
// Window, density, icons-mode and peek changes resize the tabs without a repaint: follow them without a glide.
const relayout=()=>requestAnimationFrame(()=>update(false));
if(typeof ResizeObserver==='function')new ResizeObserver(relayout).observe(tabs);
new MutationObserver(relayout).observe(document.body,{attributes:true,attributeFilter:['class','data-look-density','data-look-radius']});
update(false);
})();
