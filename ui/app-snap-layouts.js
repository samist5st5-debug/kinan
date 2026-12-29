'use strict';
// Snap layouts: Windows 11's flyout over the maximize button, drawn by KINAN because its window controls are its own
// HTML (Windows only offers the flyout over a native caption button). Hovering over the maximize button for 400 ms,
// or the snapLayouts shortcut (ui/shortcuts.js), opens it; a zone snaps the window to that part of the screen it is on.
// The layouts and the bounds come from the main process (electron/snap-layouts-ipc.js over electron/snap-layouts.js),
// which knows the display's work area and the window's minimum size. A plain click on the button still maximizes.
function closeSnapLayouts(returnFocus=false){
 const panel=$('snapLayouts');
 SNAP_FLYOUT.request++;clearTimeout(SNAP_FLYOUT.openTimer);clearTimeout(SNAP_FLYOUT.closeTimer);
 if(!panel||panel.hidden)return;
 const hadFocus=panel.contains(document.activeElement);
 panel.hidden=true;panel.innerHTML='';
 $('windowMaximize')?.removeAttribute('aria-expanded');
 overlay();
 if(returnFocus&&hadFocus)$('windowMaximize')?.focus();
}
// keyboard: opened by the shortcut, so focus goes to the first zone (the hover leaves focus where it was).
async function openSnapLayouts({keyboard=false}={}){
 const panel=$('snapLayouts'),anchor=$('windowMaximize');
 if(!panel||!anchor||!api.windowSnapLayouts)return false;
 if(document.body.classList.contains('website-fullscreen'))return false;
 if(!panel.hidden){if(keyboard)SNAP_FLYOUT.focus(0);return true}
 const request=++SNAP_FLYOUT.request;
 let answer=null;
 try{answer=await api.windowSnapLayouts({rtl:locale==='ar',hover:!keyboard})}catch{answer=null}
 if(request!==SNAP_FLYOUT.request||!answer?.ok||!Array.isArray(answer.layouts)||!answer.layouts.length)return false;
 if(!keyboard&&!SNAP_FLYOUT.hovering())return false;
 SNAP_FLYOUT.draw(panel,answer);
 panel.hidden=false;
 anchor.setAttribute('aria-expanded','true');
 SNAP_FLYOUT.place(panel,anchor);
 overlay();
 if(keyboard)SNAP_FLYOUT.focus(0);
 return true;
}
const SNAP_FLYOUT=(()=>{
 const OPEN_DELAY=400,GRACE=300;
 const state={request:0,openTimer:0,closeTimer:0,overButton:false,overPanel:false};
 const zones=()=>[...($('snapLayouts')?.querySelectorAll('.snap-zone:not([aria-disabled="true"])')||[])];
 // A preview has the display's own shape: wider for an ultrawide, taller for a portrait screen.
 function previewSize(aspect){
  const a=Number.isFinite(aspect)&&aspect>0?aspect:16/9;
  if(a<1){const h=72;return{width:Math.round(Math.max(34,Math.min(60,h*a))),height:h}}
  const w=a>=2?104:84;return{width:w,height:Math.round(Math.max(34,Math.min(60,w/a)))};
 }
 const pct=v=>(Math.round(v*1e4)/100)+'%';
 function draw(panel,answer){
  const size=previewSize(answer.aspect),n=answer.layouts.length;
  const columns=n<=3?n:n===4?2:n<=6?3:4;
  const current=answer.snapped;
  panel.innerHTML='<div class="snap-layouts-grid" style="--snap-cols:'+columns+'">'+answer.layouts.map(layout=>
   '<div class="snap-layout" role="group" aria-label="'+esc(t(layout.name))+'"><div class="snap-preview" style="width:'+size.width+'px;height:'+size.height+'px">'+
   layout.zones.map(zone=>{
    const f=zone.frame,here=current&&current.layout===layout.id&&current.zone===zone.id;
    const label=t(zone.name)+(zone.disabled?' — '+t('snapLayoutsZoneSmall'):'');
    return '<button type="button" class="snap-zone'+(here?' is-current':'')+'" tabindex="-1" data-snap-layout="'+esc(layout.id)+'" data-snap-zone="'+esc(zone.id)+'"'+
     ' aria-label="'+esc(label)+'" title="'+esc(label)+'"'+(zone.disabled?' aria-disabled="true"':'')+(here?' aria-current="true"':'')+
     ' style="left:'+pct(f.l)+';top:'+pct(f.t)+';width:'+pct(f.r-f.l)+';height:'+pct(f.b-f.t)+'"></button>';
   }).join('')+'</div></div>').join('')+'</div>';
  const first=zones()[0];if(first)first.tabIndex=0;
 }
 // Under the button: its end edge lines up with the button's end edge on the reading side, inside the window.
 function place(panel,anchor){
  const r=anchor.getBoundingClientRect(),w=panel.offsetWidth;
  const left=locale==='ar'?r.left:r.right-w;
  panel.style.left=Math.max(8,Math.min(innerWidth-w-8,left))+'px';
  panel.style.top=(r.bottom+4)+'px';
 }
 function focus(index){
  const list=zones();if(!list.length)return;
  const target=list[(index+list.length)%list.length];
  for(const zone of list)zone.tabIndex=zone===target?0:-1;
  target.focus();
 }
 // Arrow keys go to the nearest zone on that side of the screen (the previews are physical, so Right is right in
 // Arabic too): within a layout first, then to the next layout on that side or row.
 function nearest(from,key){
  const c=r=>({x:r.left+r.width/2,y:r.top+r.height/2});
  const a=c(from.getBoundingClientRect());
  const dir={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[key];
  let best=null,score=Infinity;
  for(const zone of zones()){
   if(zone===from)continue;
   const b=c(zone.getBoundingClientRect()),dx=b.x-a.x,dy=b.y-a.y;
   const along=dx*dir[0]+dy*dir[1],across=Math.abs(dir[0]?dy:dx);
   if(along<=1)continue;
   const s=along+across*3;
   if(s<score){score=s;best=zone}
  }
  return best;
 }
 function apply(zone){
  if(!zone||zone.getAttribute('aria-disabled')==='true')return;
  const request={layout:zone.dataset.snapLayout,zone:zone.dataset.snapZone};
  closeSnapLayouts();
  api.windowSnap(request).then(result=>{if(!result?.ok&&result?.error!=='fullscreen')notice('snapLayoutsFailed')}).catch(()=>notice('snapLayoutsFailed'));
 }
 const hoverOn=()=>pref.snapLayoutsHover!==false;
 const hovering=()=>state.overButton||state.overPanel;
 function laterClose(){clearTimeout(state.closeTimer);state.closeTimer=setTimeout(()=>{if(!hovering())closeSnapLayouts()},GRACE)}
 const button=$('windowMaximize'),panel=$('snapLayouts');
 if(button&&panel){
  button.setAttribute('aria-haspopup','dialog');
  button.addEventListener('pointerenter',()=>{
   state.overButton=true;clearTimeout(state.closeTimer);
   if(!hoverOn()||!panel.hidden)return;
   clearTimeout(state.openTimer);state.openTimer=setTimeout(()=>{if(state.overButton)void openSnapLayouts()},OPEN_DELAY);
  });
  button.addEventListener('pointerleave',()=>{state.overButton=false;clearTimeout(state.openTimer);if(!panel.hidden)laterClose()});
  // A press is a click on the button (maximize or restore, as before), never the flyout.
  button.addEventListener('pointerdown',()=>{clearTimeout(state.openTimer);closeSnapLayouts()});
  panel.addEventListener('pointerenter',()=>{state.overPanel=true;clearTimeout(state.closeTimer)});
  panel.addEventListener('pointerleave',()=>{state.overPanel=false;laterClose()});
  panel.addEventListener('pointerover',e=>{const zone=e.target.closest?.('.snap-zone');for(const z of panel.querySelectorAll('.snap-zone.is-focused'))if(z!==zone)z.classList.remove('is-focused')});
  panel.addEventListener('click',e=>{const zone=e.target.closest('.snap-zone');if(zone)apply(zone)});
  panel.addEventListener('keydown',e=>{
   const list=zones(),here=document.activeElement?.closest?.('.snap-zone'),index=list.indexOf(here);
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeSnapLayouts(true);return}
   if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();apply(here);return}
   if(e.key==='Home'||e.key==='End'){e.preventDefault();e.stopPropagation();focus(e.key==='Home'?0:-1);return}
   if(e.key==='Tab'){e.preventDefault();e.stopPropagation();focus(index<0?0:index+(e.shiftKey?-1:1));return}
   if(/^Arrow(?:Left|Right|Up|Down)$/.test(e.key)){
    e.preventDefault();e.stopPropagation();
    if(index<0){focus(0);return}
    const next=nearest(here,e.key);if(next)focus(list.indexOf(next));
   }
  });
  // Closes with the window: main sends it when the window loses focus, moves, resizes, minimizes or goes fullscreen.
  // (Not the page's own blur: lifting the shell above the page re-attaches its view, which blurs it for a moment.)
  addEventListener('resize',()=>closeSnapLayouts());
  api.onSnapLayoutsClose?.(()=>closeSnapLayouts());
  api.onWebsiteFullscreen?.(active=>{if(active)closeSnapLayouts()});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();closeSnapLayouts(true)}},true);
 }
 return{get request(){return state.request},set request(v){state.request=v},get openTimer(){return state.openTimer},get closeTimer(){return state.closeTimer},
  draw,place,focus,hovering};
})();
