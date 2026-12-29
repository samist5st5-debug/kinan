'use strict';
// Menu source remains in the trusted shell. Only the two qualified panels and
// their attached cascade are mirrored. Every action stays in existing shell
// event handlers; the bounded view has no bridge or menu commands.
const KinanMenuSurface=(()=>{
 const ROOT_IDS=['menu','downloadsPopover','tabContext','toolbarMoreMenu','bookmarkBarMenu'];
 const IDS=[...ROOT_IDS,'kxSubmenu'];
 const selector=IDS.map(id=>'#'+id).join(',');
 const hasCascade=id=>id==='menu'||id==='tabContext';
 const openIds=['menu','tabContext','bookmarkBarMenu','toolbarMoreMenu','tabOverflowMenu','homeAddMenu','downloadsPopover','siteInfoPopover','adBlockPopover','videoSkipPopover','screenshotPopover','siteDarkPopover','priceWatchPopover','couponsPopover','mediaPanelPopover','readerPopover','notePopover','addressSuggest','clipboardPanel','autofillSaveBubble','popupBlockedBubble','updateBubble','zoomBubble','groupPopover','addonsLauncher','captureToast','captureEditor','translateHint','tabPreview','homeSuggest','snapLayouts','translatePopover','kinanCanvas','updateCard','kinanFindBar','mediaClipEditor'];
 let active='',blocked='',seq=0,frame=0,queued=false,last='',sending=false,refresh=false,lastSend=0,themeKey='',themeVars={},takesFocus=true,returnToPage=false,ownerTab=null;
 const shown=id=>{const el=document.getElementById(id);return el&&!el.hidden&&el.getClientRects().length>0?el:null};
 const pageActive=()=>{try{return !!current()&&validURL(current().url)&&document.documentElement.classList.contains('page-framed')}catch{return false}};
 function eligible(state){
  if(typeof api.menuSurface!=='function'||state!==true||!pageActive()||activeModal||confirmOpen()||document.getElementById('kinanSetup')||$('address')?.dataset.raised==='1'||$('query')?.dataset.raised==='1'||document.body.classList.contains('kx-sidebar-peek'))return '';
  const roots=ROOT_IDS.filter(id=>shown(id)),id=roots[0]||'';
  if(!id||roots.length!==1||openIds.some(key=>key!==id&&shown(key)))return '';
  return id;
 }
 const nodeKeys=new WeakMap(),downloadKeys=new Map();let nextNodeKey=0;
 const downloadActionsAllowed=new Set(['file','pause','resume','cancel','retry','source','folder','remove','image-edit','pdf-edit']);
 function keyOf(e){
  const action=e.getAttribute?.('data-recent-download'),id=e.getAttribute?.('data-id');
  // The source assigns an opaque stable key to exactly one download/action
  // pair, even if progress rebuilt its DOM button. Changed action or row
  // always has a different key; neither filename nor position is identity.
  if(downloadActionsAllowed.has(action)&&typeof id==='string'&&id.length>0&&id.length<256){
   const semantic=JSON.stringify([id,action]);
   if(!downloadKeys.has(semantic)){if(downloadKeys.size>=512)downloadKeys.delete(downloadKeys.keys().next().value);downloadKeys.set(semantic,String(++nextNodeKey))}
   return downloadKeys.get(semantic);
  }
  if(!nodeKeys.has(e))nodeKeys.set(e,String(++nextNodeKey));return nodeKeys.get(e);
 }
 const interactive='button,input,textarea,select,[role=menuitem],[data-drag-download],[tabindex]';
 const HTML_TAGS=new Set(['div','section','span','button','p','h3','h4','small','kbd','output','strong','b','bdi','bdo','i','em','br','hr','img','label','input']);
 const SVG_TAGS=new Set(['svg','path','circle','rect','line','polyline','polygon','g','use','ellipse','defs','clipPath']);
 function panelTree(root){
  let count=0;
  function copy(node,depth){
   if(++count>4500||depth>20)return null;
   if(node.nodeType===3)return [String(node.data).slice(0,16384)];
   if(node.nodeType!==1)return null;
   const tag=node.localName,svg=node.namespaceURI==='http://www.w3.org/2000/svg';
   if(!(svg?SVG_TAGS:HTML_TAGS).has(tag))return null;
   const attrs={};for(const a of node.attributes){
    const k=a.name,v=a.value,l=k.toLowerCase();
    if(v.length>128*1024||/^on/i.test(k)||l==='srcset'||(l==='href'||l==='xlink:href')&&!v.startsWith('#')||l==='src'&&!/^data:image\/(png|jpeg|gif|webp);base64,/i.test(v)||l==='style'&&/url\s*\(|(?:javascript|file|https?):/i.test(v))continue;
    attrs[k]=v;
   }
   // The real recent list's max-height depends on the full browser viewport,
   // not the much smaller mirror viewport. Preserve the resolved constraint
   // and scroll position, otherwise controls may be painted outside its clip.
   if(node.matches?.('.recent-download-list')){
    const s=getComputedStyle(node);attrs.style=(attrs.style||'')+';max-height:'+s.maxHeight+';max-width:'+s.maxWidth;
    attrs['data-kinan-menu-scroll']=String(node.scrollTop);
   }
   attrs['data-kinan-menu-node']=keyOf(node);
   return [tag,svg,attrs,[...node.childNodes].map(n=>copy(n,depth+1)).filter(Boolean)];
  }
  return copy(root,0);
 }
 function keyOfFocused(){
  const e=document.activeElement,panel=e?.closest?.(selector);
  return panel&&!panel.hidden&&keyOf(e)||'';
 }
 function payload(id){
  const els=[shown(id)];if(hasCascade(id)&&shown('kxSubmenu'))els.push(shown('kxSubmenu'));
  if(!els[0])return null;
  const boxes=els.map(el=>{
   const s=getComputedStyle(el),n=k=>parseFloat(s[k])||0;
   const extraX=s.boxSizing==='border-box'?0:n('paddingLeft')+n('paddingRight')+n('borderLeftWidth')+n('borderRightWidth');
   const extraY=s.boxSizing==='border-box'?0:n('paddingTop')+n('paddingBottom')+n('borderTopWidth')+n('borderBottomWidth');
   const width=n('width')+extraX||el.offsetWidth,height=n('height')+extraY||el.offsetHeight;
   const left=parseFloat(s.left),right=parseFloat(s.right),top=parseFloat(s.top),bottom=parseFloat(s.bottom);
   return{el,width,height,x:Number.isFinite(left)?left:Number.isFinite(right)?innerWidth-right-width:el.offsetLeft,y:Number.isFinite(top)?top:Number.isFinite(bottom)?innerHeight-bottom-height:el.offsetTop};
  });
  if(boxes.some(b=>b.width<1||b.height<1))return null;
  const pad=22,x=Math.max(0,Math.floor(Math.min(...boxes.map(b=>b.x))-pad)),y=Math.max(0,Math.floor(Math.min(...boxes.map(b=>b.y))-pad)),right=Math.min(innerWidth,Math.ceil(Math.max(...boxes.map(b=>b.x+b.width))+pad)),bottom=Math.min(innerHeight,Math.ceil(Math.max(...boxes.map(b=>b.y+b.height))+pad));
  const appearance=Object.fromEntries([...document.body.attributes].filter(a=>/^(data-look-[a-z-]+|data-font-weight|data-kx-side|data-vtabs-side|data-density)$/.test(a.name)).map(a=>[a.name,a.value]));
  const key=JSON.stringify([document.documentElement.lang,document.documentElement.dir,document.body.className,appearance,document.body.style.cssText,document.documentElement.style.cssText]);
  if(key!==themeKey){themeKey=key;themeVars={};const style=getComputedStyle(document.body);let n=0;
   for(const k of style){if(!k.startsWith('--')||n>=500)continue;const v=style.getPropertyValue(k);if(v.length<400&&!/url\s*\(|(?:javascript|file|https?):/i.test(v)){themeVars[k]=v;n++}}
  }
  return{takesFocus,returnToPage,focusKey:keyOfFocused(),rect:{x,y,width:right-x,height:bottom-y},lang:document.documentElement.lang,dir:document.documentElement.dir,classes:document.body.className,appearance,vars:themeVars,panels:boxes.map(b=>({id:b.el.id,tree:panelTree(b.el),x:b.x-x,y:b.y-y,width:b.width,height:b.height,scroll:b.el.scrollTop}))};
 }
 function send(){
  frame=0;if(!active)return;
  if(sending){refresh=true;return}
  const data=payload(active);if(!data)return;
  const encoded=JSON.stringify(data);if(last===encoded)return;last=encoded;
  const id=active,mine=++seq;sending=true;lastSend=performance.now();
  api.menuSurface({...data,seq:mine}).then(ok=>{
   if(mine!==seq||id!==active)return;
   if(!ok){blocked=id;active='';last='';lastOverlayOpen=null;overlay()}
  }).catch(()=>{if(mine===seq){blocked=id;active='';last='';lastOverlayOpen=null;overlay()}})
   .finally(()=>{sending=false;if(refresh){refresh=false;schedule()}});
 }
 function schedule(){if(!active||frame)return;const wait=Math.max(0,33-(performance.now()-lastSend));frame=setTimeout(send,wait)}
 function hide(){
  if(!active)return;if(wheelExpected)cancelWheel(wheelExpected.ticket);if(expected)expected.cancelled=true;if(keyboardExpected)keyboardExpected.cancelled=true;active='';ownerTab=null;downloadKeys.clear();last='';seq++;if(frame)clearTimeout(frame);frame=0;refresh=false;
  void api.menuSurface(null).catch(()=>{});
 }
 function sync(state){
  const id=eligible(state);
  if(active&&ownerTab!==browser.activeId){invalidate();return false}
  if(!id){hide();blocked='';return false}
  if(blocked===id)return false;
  if(active!==id){
   hide();active=id;ownerTab=browser.activeId;last='';takesFocus=!(id==='downloadsPopover'&&typeof downloadsPopoverOnly!=='undefined'&&downloadsPopoverOnly);returnToPage=!document.hasFocus();lastOverlayOpen='menu-surface';
   // Lower any earlier modal before showing the bounded menu. The original
   // shell backing stays opaque underneath the native website throughout.
   const wasRaised=!document.documentElement.classList.contains('kx-shell-under');
   if(wasRaised){void api.uiOverlay(false).then(()=>{if(active===id){shellUnder(true);schedule()}}).catch(()=>{blocked=id;active='';lastOverlayOpen=null;overlay()})}
   else{shellUnder(true);schedule()}
  }else schedule();
  return true;
 }
 // Observe only menu mutations, including the independently attached cascade.
 const observer=new MutationObserver(records=>{
  if(!active||queued)return;
  const related=n=>n?.nodeType===1&&(IDS.includes(n.id)||!!n.closest?.(selector));
  if(!records.some(r=>related(r.target.nodeType===3?r.target.parentElement:r.target)||[...r.addedNodes,...r.removedNodes].some(related)))return;
  queued=true;queueMicrotask(()=>{queued=false;if(active&&!eligible(true)){overlay();return}schedule()});
 });
 observer.observe(document.body,{childList:true,subtree:true,attributes:true,characterData:true});
 addEventListener('resize',schedule);
 document.addEventListener('focusin',e=>{if(active&&e.target?.closest?.(selector))schedule()},true);
 document.addEventListener('scroll',e=>{if(active&&e.target?.closest?.(selector))schedule()},true);
 function invalidate(){
  const id=active;hide();blocked='';
  if(id==='menu'&&shown('menu'))hideMenu();
  else if(id==='downloadsPopover'&&shown('downloadsPopover'))closeDownloadsPopover();
  else if(id==='tabContext'&&shown(id))closeTabContext();
  else if(id==='toolbarMoreMenu'&&shown(id))closeToolbarMore();
  else if(id==='bookmarkBarMenu'&&shown(id))closeBookmarkBarMenu();
 }
 function hit(x,y,id){
  if(active!==id||!eligible(true)||!Number.isFinite(x)||!Number.isFinite(y))return null;
  const node=document.elementFromPoint(x,y),panel=node?.closest?.(selector);
  if(!panel||panel.hidden||panel.id!==id&&!(hasCascade(id)&&panel.id==='kxSubmenu'))return null;
  const e=node.closest(interactive)||panel;
  if(!panel.contains(e)||e.disabled||e.getAttribute('aria-disabled')==='true')return null;
  const key=keyOf(e);return key?{key,drag:!!e.closest('[data-drag-download]')&&!e.matches('button')} :null;
 }
 function wheelTarget(x,y,id,panelId){
  if(active!==id||!eligible(true)||!Number.isFinite(x)||!Number.isFinite(y))return false;
  const panel=document.elementFromPoint(x,y)?.closest?.(selector);
  return !!panel&&!panel.hidden&&panel.id===panelId&&(panel.id===id||hasCascade(id)&&panel.id==='kxSubmenu');
 }
 // The main process rechecks the source before sending wheel, then waits for
 // this capture-phase receipt. A delayed native wheel must not scroll another
 // shell control after the menu closed or a different panel took its place.
 let wheelExpected=null,wheelLast=null,wheelSerial=0;
 function finishWheel(w,ok){if(w.timer)clearTimeout(w.timer);if(w.expiryTimer)clearTimeout(w.expiryTimer);if(wheelExpected===w)wheelExpected=null;wheelLast={ticket:w.ticket,ok};w.resolve?.(ok)}
 function cancelWheel(ticket,undispatched=false){
  const w=wheelExpected;if(!w||w.ticket!==ticket)return;
  w.cancelled=true;if(w.timer)clearTimeout(w.timer);w.resolve?.(false);if(undispatched)finishWheel(w,false);
 }
 function armWheel(x,y,id,panel,dx,dy){
  if(!wheelTarget(x,y,id,panel)||!Number.isFinite(dx)||!Number.isFinite(dy))return 0;
  if(wheelExpected){if(performance.now()<=wheelExpected.tombstoneUntil)return 0;finishWheel(wheelExpected,false)}
  const ticket=++wheelSerial;
  const now=performance.now(),w={ticket,x,y,id,panel,dx,dy,until:now+300,tombstoneUntil:now+500};wheelExpected=w;
  w.expiryTimer=setTimeout(()=>{if(wheelExpected===w)finishWheel(w,false)},500);return ticket;
 }
 function waitWheel(ticket){
  if(wheelLast?.ticket===ticket)return Promise.resolve(wheelLast.ok);
  const w=wheelExpected;if(!w||w.ticket!==ticket||w.cancelled)return Promise.resolve(false);
  return new Promise(resolve=>{w.resolve=resolve;w.timer=setTimeout(()=>{if(wheelExpected===w){w.cancelled=true;resolve(false)}},Math.max(1,w.until-performance.now()))});
 }
 function rejectWrongWheel(e){
  let w=wheelExpected;
  if(w&&performance.now()>w.tombstoneUntil){finishWheel(w,false);w=null}
  const near=!!w&&Math.hypot(e.clientX-w.x,e.clientY-w.y)<=3,inPanel=withinActive(e.target);
  const sameDelta=(a,b)=>Math.abs(a-b)<=Math.max(2,Math.abs(b)*.02);
  if(!inPanel&&(!near||!sameDelta(e.deltaX,w.dx)||!sameDelta(e.deltaY,w.dy)))return;
  const ok=!!w&&!w.cancelled&&performance.now()<=w.until&&near&&inPanel&&e.isTrusted&&wheelTarget(e.clientX,e.clientY,w.id,w.panel)&&sameDelta(e.deltaX,w.dx)&&sameDelta(e.deltaY,w.dy);
  if(!ok)reject(e);
  if(w)finishWheel(w,ok);
 }
 window.addEventListener('wheel',rejectWrongWheel,{capture:true,passive:false});
 let expected=null,keyboardExpected=null,approvedCascade=null,nestedClick=null;
 function armClick(key,x,y,id){if(hit(x,y,id)?.key!==key)return false;expected={key,x,y,id,until:performance.now()+350,drag:false};return true}
 function armDrag(key,x,y,id){const h=hit(x,y,id);if(h?.key!==key||!h.drag)return false;expected={key,x,y,id,until:performance.now()+1400,drag:true};return true}
 function armKey(key){if(!active||!key||keyOfFocused()!==key)return false;keyboardExpected={key,until:performance.now()+500};return true}
 function withinActive(node){const panel=node?.closest?.(selector);return !!active&&!!panel&&!panel.hidden&&(panel.id===active||hasCascade(active)&&panel.id==='kxSubmenu')}
 function reject(e){e.preventDefault();e.stopImmediatePropagation()}
 function rejectWrongSource(e){
  // Only source panels with a detached mirror require an arm. Genuine toolbar
  // and page/outside events are unchanged. An expired, displaced or missing
  // arm NEVER falls open and runs an action from a stale row.
  if(e.type==='click'&&nestedClick&&e.target===nestedClick){nestedClick=null;return}
  const drag=e.type==='dragstart',keyboard=e.type==='click'&&e.detail===0,guard=keyboard?keyboardExpected:expected;
  const closeToArm=!!guard&&(keyboard||drag||Math.hypot(e.clientX-guard.x,e.clientY-guard.y)<=3);
  const inPanel=withinActive(e.target);
  if(!inPanel&&!closeToArm)return; // genuine unrelated outside input remains untouched
  const node=e.target.closest?.(drag?'[data-drag-download]':interactive);
  const wrong=!inPanel||!guard||guard.cancelled||performance.now()>guard.until||!node||keyOf(node)!==guard.key||
     !keyboard&&!drag&&!closeToArm||drag&&!guard.drag;
  if(wrong)reject(e);
  else if(e.type==='click'&&node.closest?.('#kxSubmenu')&&node.hasAttribute?.('data-kx-sub-index')){
   // A document capture listener handles main-menu data-kx-menu before
   // the submenu's bubble listener. Never let the copied row reach it:
   // authorize precisely the live original and dispatch that once instead.
   approvedCascade=node;expected=null;keyboardExpected=null;reject(e);
   const submenu=window.KINAN_SUBMENU;
   forwardCascade(node,submenu?.originalFor(node),()=>submenu?.close());return;
  }
  if(e.type==='click'||drag){expected=null;keyboardExpected=null}
 }
 function forwardCascade(copy,original,close){
  if(!active||approvedCascade!==copy){return false}
  approvedCascade=null;
  if(!original||window.KINAN_SUBMENU?.originalFor(copy)!==original||!withinActive(original)||!original.closest('.kx-cascade-items[hidden]'))return false;
  nestedClick=original;
  try{close();original.click();return true}finally{nestedClick=null}
 }
 function takeEnterChar(key){
  const g=keyboardExpected;
  if(!g||g.key!==key)return Promise.resolve(false);
  const claim=()=>{
   if(keyboardExpected!==g||g.cancelled||performance.now()>g.until||keyOfFocused()!==key||!g.enterReady||g.enterTaken)return false;
   g.enterTaken=true;return true;
  };
  if(g.enterSeen)return Promise.resolve(claim());
  return new Promise(resolve=>{g.enterWait=()=>resolve(claim());setTimeout(()=>resolve(false),150)});
 }
 function noteEnterKeydown(e,g){
  // Enter on a cascade trigger (or a custom handler) already has its
  // own native keydown semantics. Only a still-focused enabled button
  // whose trusted keydown remained unhandled needs Electron's char event.
  const target=e.target;
  setTimeout(()=>{
   g.enterSeen=true;
   g.enterReady=e.isTrusted&&!e.defaultPrevented&&keyboardExpected===g&&!g.cancelled&&performance.now()<=g.until&&keyOfFocused()===g.key&&
    target?.matches?.('button:not(.kx-cascade-trigger)')&&!target.disabled&&target.getAttribute('aria-disabled')!=='true';
   g.enterWait?.();
  },0);
 }
 function rejectWrongKey(e){
  if(!['Enter',' ','Spacebar'].includes(e.key)||!withinActive(e.target)&&!keyboardExpected)return;
  if(!withinActive(e.target)||!keyboardExpected||keyboardExpected.cancelled||performance.now()>keyboardExpected.until||keyOfFocused()!==keyboardExpected.key){reject(e);if(e.type==='keyup')keyboardExpected=null}
  else if(e.type==='keydown'&&e.key==='Enter')noteEnterKeydown(e,keyboardExpected);
 }
 for(const type of ['pointerdown','pointerup','click','dragstart'])window.addEventListener(type,rejectWrongSource,true);
 for(const type of ['keydown','keyup'])window.addEventListener(type,rejectWrongKey,true);
 return{sync,hit,wheelTarget,armWheel,waitWheel,cancelWheel,armClick,armDrag,armKey,takeEnterChar,forwardCascade,invalidate,clearGuard:()=>{expected=null;keyboardExpected=null},focusKey:keyOfFocused,isActive:()=>!!active,onWindowBlur:()=>{if(wheelExpected)cancelWheel(wheelExpected.ticket);if(expected)expected.cancelled=true;if(keyboardExpected)keyboardExpected.cancelled=true;approvedCascade=null;window.KINAN_SUBMENU?.close()}};
})();
