/* KINAN tips: a small «?» right after the words it explains, read as a translucent tip on hover, keyboard focus or a press.
 * Settings and every other KINAN surface show only what matters on screen; a sentence worth knowing sits behind
 * one of these instead of a paragraph under the control. In settings the «?» ends the label of the setting it
 * explains (never a group or fold title); tips about one setting share its «?» as bullet points. The tip is one element on <body> with
 * position:fixed, so no scrolling panel or clipped card can cut it, and it is placed above the mark (below when
 * there is no room), kept inside the window. KINAN_HINT.mark(texts) gives the mark as HTML, KINAN_HINT.node(texts)
 * as an element (texts is one sentence or a list), and KINAN_HINT.add(mark,text) adds a sentence to a mark.
 * A mark sits inside labels and fold titles, so a press on it never toggles the switch or the fold.
 * Styling lives in theme-system.css (search for "KINAN tips"). */
(function(){
  'use strict';
  const escape=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  // The sentences of one mark travel in data-k-hint, one per line.
  const listOf=texts=>(Array.isArray(texts)?texts:[texts]).map(text=>String(text||'').replace(/\s+/g,' ').trim()).filter(Boolean);
  const mark=texts=>{const list=listOf(texts);if(!list.length)return '';
   return '<span class="k-hint" role="button" tabindex="0" aria-label="'+escape(list.join(' · '))+'" data-k-hint="'+escape(list.join('\n'))+'">?</span>'};
  const node=texts=>{const html=mark(texts);if(!html)return null;const holder=document.createElement('span');holder.innerHTML=html;return holder.firstChild};
  function add(target,text){
   const list=[...listOf((target.dataset.kHint||'').split('\n')),...listOf(text)].filter((item,index,all)=>all.indexOf(item)===index);
   target.dataset.kHint=list.join('\n');target.setAttribute('aria-label',list.join(' · '));
  }
  let tip=null,owner=null,heldUntil=0,raisedAt=-1000,lowerTimer=0,leaveCheck=null;
  const timing=typeof KinanMotion==='object'?KinanMotion.tips():null;
  const put=(x,y)=>{if(timing)timing.place(tip,x,y);else{tip.style.left=x+'px';tip.style.top=y+'px'}};
  // Raising and lowering the shell reorders the window's native views, which shows as a shake. Sweeping across the icons
  // keeps it raised: it goes down only after no tip has needed it for LINGER_MS. Windows can also send the control a
  // leave just after the raise although the pointer rests on it, so within SETTLE_MS a leave toward nothing is believed
  // only once the pointer really moves off the control (as for the tab hover card, app-tab-preview.js).
  const LINGER_MS=400,SETTLE_MS=400;
  const raised=()=>tip?.dataset.beside==='1';
  const settling=()=>raised()&&performance.now()-raisedAt<SETTLE_MS;
  function raise(){clearTimeout(lowerTimer);if(raised())return;tip.dataset.beside='1';raisedAt=performance.now();if(typeof overlay==='function')overlay()}
  function lower(wait=LINGER_MS){clearTimeout(lowerTimer);if(!raised())return;const down=()=>{delete tip.dataset.beside;if(typeof overlay==='function')overlay()};if(wait)lowerTimer=setTimeout(down,wait);else down()}
  // Windows feedback 2, item 3 (owner, 0.9.167: «a flash of light and colours when the toolbar tips appear, and the
  // shaking»): a tip that leaves the bars (a toolbar tip opens below its button; the list's tips open beside it) no longer
  // raises the shell above the page. Main draws it in the window's one tip view (electron/hint-view.js), made once and
  // kept, opaque in this tip's colours; the shell's own tip stays laid out (it gives the size and place) but unseen. The
  // shell's view is never reordered for a tip. Only when the shell is already up for something else (a popup, a panel)
  // is the tip drawn by the shell itself, as before.
  let remoteOn=false,remoteHideTimer=0,remoteAsk=0;
  const canFloat=()=>{
   if(typeof api==='undefined'||typeof api?.hintView!=='function')return false;
   if(typeof hasOpenOverlay!=='function')return true;
   if(!raised())return !hasOpenOverlay();
   delete tip.dataset.beside;const others=hasOpenOverlay();tip.dataset.beside='1';return !others;
  };
  // Any computed colour (rgb(), color(srgb …), oklab() from color-mix) read back as sRGB bytes through a 1px canvas.
  let paint=null;
  const rgba=value=>{
   if(!value)return null;
   try{paint=paint||document.createElement('canvas').getContext('2d',{willReadFrequently:true});paint.clearRect(0,0,1,1);paint.fillStyle='rgba(0, 0, 0, 0)';paint.fillStyle=String(value);paint.fillRect(0,0,1,1);
    const d=paint.getImageData(0,0,1,1).data;return {r:d[0],g:d[1],b:d[2],a:d[3]/255}}catch{return null}
  };
  // Opaque: a see-through colour is laid on the theme's own surface (or white / black), so the view never shows through.
  const solid=(value,under)=>{const c=rgba(value)||{r:255,g:255,b:255,a:1},u=under||{r:255,g:255,b:255};const a=Math.max(0,Math.min(1,c.a));
   return 'rgb('+[c.r*a+u.r*(1-a),c.g*a+u.g*(1-a),c.b*a+u.b*(1-a)].map(n=>Math.round(n)).join(', ')+')'};
  function floatTip(x,y,w,h,list){
   const cs=getComputedStyle(tip),dark=!!document.body?.classList?.contains('dark');
   const base=(()=>{const c=rgba(getComputedStyle(document.body).backgroundColor);return c&&c.a>=1?c:dark?{r:0,g:0,b:0}:{r:255,g:255,b:255}})();
   const bg=solid(cs.backgroundColor,base),bgc=rgba(bg);
   const size=parseFloat(cs.fontSize)||12,lh=/px$/.test(cs.lineHeight)?cs.lineHeight:(parseFloat(cs.lineHeight)?Math.round(parseFloat(cs.lineHeight)*size*100)/100+'px':'normal');
   const pad=[cs.paddingTop,cs.paddingRight,cs.paddingBottom,cs.paddingLeft].join(' ');
   clearTimeout(remoteHideTimer);remoteOn=true;tip.classList.add('k-hint-tip-remote');
   const ask=++remoteAsk; // only the newest tip's answer counts: a late answer for an older one drew a second tip (audit 2026-12-06)
   api.hintView({lines:list,dir:tip.dir==='ltr'?'ltr':'rtl',rect:{x,y,width:w,height:h},
    style:{fg:solid(cs.color,bgc),bg,border:solid(cs.borderTopColor,bgc),borderWidth:cs.borderTopWidth,radius:cs.borderTopLeftRadius,padding:pad,
     fontFamily:cs.fontFamily,fontSize:cs.fontSize,lineHeight:lh,fontWeight:cs.fontWeight,nowrap:cs.whiteSpace==='nowrap'},
    // Agreed motion 3f: straight to the next button, the tip view glides there on the one spring curve (ms 0 under
    // reduced motion: no glide).
    glide:typeof KinanMotion==='object'?{ms:KinanMotion.ms('--t-med'),curve:KinanMotion.spring()}:null})
    // Refused (not a browser window, or the view could not draw): this tip is drawn by the raised shell as before.
    .then(ok=>ok,()=>false).then(ok=>{if(ask!==remoteAsk)return;if(ok===false&&remoteOn&&owner&&!tip.hidden){if(isAddress(owner))return hide(0);remoteOn=false;tip.classList.remove('k-hint-tip-remote');raise()}});
  }
  function sinkRemote(wait=0){
   if(!remoteOn)return;clearTimeout(remoteHideTimer);
   const drop=()=>{remoteOn=false;remoteAsk++;tip?.classList.remove('k-hint-tip-remote');if(typeof api!=='undefined')api.hintView?.(null).catch(()=>{})};
   // Between two icons of a sweep the next tip replaces this one in place: no hide in between.
   if(wait)remoteHideTimer=setTimeout(drop,wait);else drop();
  }
  // A tip that leaves the bars: drawn by the tip view, or by the raised shell when it is up anyway.
  function away(x,y,w,h,list){if(canFloat()){floatTip(x,y,w,h,list);lower(0)}else{sinkRemote();raise()}}
  function dropLeaveCheck(){if(leaveCheck){document.removeEventListener('pointermove',leaveCheck,true);leaveCheck=null}}
  // A layer that is on its way out holds the tips: what lies under the pointer must not raise the shell again before the
  // page has its focus back.
  const hold=ms=>{hide(0);heldUntil=performance.now()+ms};
  let pressed=null; // UI audit B9: the control last pressed while its tip showed
  // A tab's own hover card replaces the name tip while previews are on.
  const cardInstead=target=>target.matches?.('#verticalTabs [data-activate]')&&typeof tabPreviewOn==='function'&&tabPreviewOn();
  const isAddress=target=>target?.id==='address'&&typeof clippedAddressHost==='function';
  function show(target){
    if(performance.now()<heldUntil)return;
    // UI audit B9: no tip on the control just pressed or on one whose menu or panel is open.
    if(target===pressed)return;if(target?.getAttribute?.('aria-expanded')==='true')return;
    // Settings > Appearance > «التلميحات»: off hides every tip and the «?» marks; native Windows tooltips stay suppressed.
    if(document.body?.classList?.contains('kx-no-hints'))return;
    const text=isAddress(target)?clippedAddressHost(target):textOf(target||{});if(!text||cardInstead(target))return;
    if(!tip){tip=document.createElement('div');tip.className='k-hint-tip';tip.setAttribute('role','tooltip');tip.id='kHintTip';document.body.append(tip)}
    dropLeaveCheck();clearTimeout(remoteHideTimer);owner=target;const list=text.split('\n');
    if(list.length>1){const ul=document.createElement('ul');for(const item of list){const li=document.createElement('li');li.textContent=item;ul.append(li)}tip.replaceChildren(ul)}else tip.textContent=text;tip.dir=isAddress(target)?'ltr':document.documentElement.dir||'rtl';tip.hidden=false;
    target.setAttribute('aria-describedby','kHintTip');
    const box=target.getBoundingClientRect(),gap=8,edge=8;
    // A tip on the vertical tab list opens beside the rail, toward the page: one line, whole text, never clipped by the rail. The shell is raised above the page (passive) while it shows.
    const railBox=target.closest('#verticalTabs')?.getBoundingClientRect();
    tip.style.whiteSpace='';
    tip.style.left='0px';tip.style.top='0px';tip.style.maxWidth=railBox?'none':Math.min(320,window.innerWidth-2*edge)+'px';
    if(railBox)tip.style.whiteSpace='nowrap';
    // Rounded up: offsetWidth rounds a 87.4px tip down to 87, and the tip view then cut its last letters (owner O2).
    const size=tip.getBoundingClientRect(),w=Math.ceil(size.width),h=Math.ceil(size.height);
    if(railBox){
      const ltr=document.documentElement.dir==='ltr',left=Math.max(edge,Math.min(ltr?railBox.right+6:railBox.left-w-6,window.innerWidth-w-edge)),top=Math.max(edge,Math.min(box.top+box.height/2-h/2,window.innerHeight-h-edge));
      put(Math.round(left),Math.round(top));tip.dataset.side='beside';
      tip.classList.add('k-hint-tip-on');away(Math.round(left),Math.round(top),w,h,list);return;
    }
    let left=box.left+box.width/2-w/2;left=Math.max(edge,Math.min(left,window.innerWidth-edge-w));
    // On the capture and site-style surfaces a tip never climbs over the bars: it goes under its control instead.
    const shellEdge=target.closest('#captureEditor,#screenshotPopover,#siteDarkPopover,#captureToast,#dialogRoot[data-dialog-kind="site-styles"]')?
      Math.min(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shell-height'))||0,box.top):0;
    // The canvas bar sits at the very top: its tips drop onto the board, below the bar and clear of its board tabs.
    const canvasBar=target.closest('.kinan-canvas .cv-bar');
    // The top bars (tab strip, toolbar row, favourites bar): every tip opens below its control, the same side for all of them;
    // one that fitted above (the spatial canvas button, far from the window buttons) used to open above (sami, 2026-12-05).
    const topBars=target.closest('#browserChrome');
    let top=box.top-h-gap;let below=top<Math.max(edge,shellEdge)||!!canvasBar||topBars;if(below)top=box.bottom+gap;
    // UI audit B9: a tip never covers the window buttons (minimise, maximise, close): it goes under its control.
    {const wc=document.querySelector?.('.window-controls')?.getBoundingClientRect?.();if(!below&&wc&&wc.width&&left<wc.right&&left+w>wc.left&&top<wc.bottom&&top+h>wc.top){below=true;top=box.bottom+gap}}
    if(canvasBar)top=Math.max(top,canvasBar.getBoundingClientRect().bottom+gap);
    if(isAddress(target)&&topBars)top=topBars.getBoundingClientRect().bottom+gap;
    put(Math.round(left),Math.round(top));tip.dataset.side=below?'below':'above';
    tip.classList.add('k-hint-tip-on');
    // A tip that leaves its bar would be drawn under the website's view: the shell is raised above the page (passive)
    // while it shows, as for the list's tips.
    const bar=target.closest('#browserChrome,#quickSidebar')?.getBoundingClientRect(),x=Math.round(left),y=Math.round(top);
    // Never raise the shell over a page for the address hint.
    if(isAddress(target)&&!canFloat())return hide(0);
    if(bar&&(x<bar.left||x+w>bar.right||y<bar.top||y+h>bar.bottom))away(x,y,w,h,list);else{sinkRemote();lower()}
  }
  function hide(wait){if(!tip)return;timing?.gone();dropLeaveCheck();sinkRemote(wait===0?0:60);tip.classList.remove('k-hint-tip-on');tip.hidden=true;owner?.removeAttribute('aria-describedby');owner=null;lower(typeof wait==='number'?wait:LINGER_MS)}
  const markOf=target=>target instanceof Element?target.closest('.k-hint'):null;
  // A control may carry its own tip instead of a native title (data-k-tip, set from data-i18n-tip in app.js): the same
  // tip element, so the white OS tooltip never shows on a dark card.
  const tipped=target=>{
    if(!(target instanceof Element))return null;
    const host=target.closest('[data-k-tip]');
    return host&&host.dataset.kTip?host:null;
  };
  const ownerOf=target=>{if(isAddress(target))return target;const m=markOf(target);if(m)return m;const h=tipped(target);return h&&!h.dataset.kHint?h:null};
  const textOf=target=>target.dataset.kHint||target.dataset.kTip||'';
  // No native title box anywhere in KINAN's own windows (it is the white Windows tooltip, off-theme and unstyled): the first time
  // the pointer or focus reaches a control that carries a title, its words move to data-k-tip and the title is dropped, so the
  // browser has nothing to show and the tip above takes over. A title set again later (a label that changes) is adopted again.
  const adopt=target=>{
    if(!(target instanceof Element))return;
    const host=target.closest('[title]');if(!host)return;
    const text=String(host.getAttribute('title')||'').replace(/\s*\n\s*/g,' · ').trim();
    host.removeAttribute('title');
    if(text&&!host.classList.contains('k-hint'))host.dataset.kTip=text;
    // The title was this control's only name for a screen reader: keep it as the label.
    if(text&&!host.hasAttribute('aria-label')&&!host.hasAttribute('aria-labelledby')&&!host.textContent.trim())host.setAttribute('aria-label',text);
  };
  // Motion system (KinanMotion.tips, shared with the tab hover card and the floating bar): the first tip waits
  // --t-tip-delay so a pass over the toolbar shows nothing; within --t-tip-warm of the last tip the next one opens at once
  // and glides from where the last one stood (3f; over a website the tip view glides the same way).
  const tipLater=m=>{if(timing)timing.later(()=>show(m),()=>m.isConnected&&m.matches(':hover'));else show(m)};
  document.addEventListener('pointerover',event=>{adopt(event.target);const m=ownerOf(event.target);if(m&&m!==owner)tipLater(m)},true);
  document.addEventListener('pointerout',event=>{
    const m=ownerOf(event.target);if(!m||m.contains(event.relatedTarget))return;
    timing?.cancel();
    if(m===pressed)pressed=null;
    if(isAddress(m)){if(owner===m)hide(0);return}
    const nowhere=!event.relatedTarget||event.relatedTarget===document.body||event.relatedTarget===document.documentElement;
    if(nowhere&&owner===m&&settling()){
      dropLeaveCheck();leaveCheck=move=>{if(m.contains(move.target))dropLeaveCheck();else hide()};
      document.addEventListener('pointermove',leaveCheck,true);return;
    }
    hide();
  },true);
  // A press goes to what is under it: the shell goes down at once.
  // UI audit B9: any press drops the tip at once, and the pressed control shows none again until the pointer leaves it
  // (☰'s tip stayed over the window buttons while its menu was open).
  document.addEventListener('pointerdown',()=>{if(tip&&!tip.hidden){pressed=owner;hide(0)}else if(raised())hide(0)},true);
  // A text field that takes the focus shows no tip: it would cover what sits under the field (the group's colours).
  // Owner 2026-12-09 (Windows): a click on a toolbar icon that opens a popup (Downloads) moves the focus into it (UI audit
  // B6), and that focus alone showed the tip of the first button inside («مسح التنزيلات المنتهية») with no pointer near it.
  // A tip shows on focus only for keyboard focus: the last input was a key (Tab, arrows) and the control is :focus-visible.
  // Focus moved by script after a press (a popup opening, focus returning to its button) shows nothing; hover is unchanged.
  // scripts/tip-focus-runtime.js.
  let keyed=false;
  document.addEventListener('keydown',event=>{if(!['Shift','Control','Alt','Meta'].includes(event.key))keyed=true},true);
  document.addEventListener('pointerdown',()=>{keyed=false},true);
  const keyboardFocus=target=>{if(!keyed)return false;try{return target.matches(':focus-visible')}catch{return true}};
  document.addEventListener('focusin',event=>{if(isAddress(event.target)){if(owner===event.target)hide(0);return}adopt(event.target);const m=ownerOf(event.target);if(m&&!event.target.matches?.('input,textarea')&&keyboardFocus(event.target))show(m)},true);
  document.addEventListener('focusout',event=>{if(!isAddress(event.target)&&ownerOf(event.target))hide()},true);
  // A press shows the tip (touch, pen) and does nothing else: no switch flips, no fold opens or closes.
  const swallow=event=>{const m=markOf(event.target);if(!m)return;event.preventDefault();event.stopPropagation();if(event.type==='click')show(m)};
  document.addEventListener('click',swallow,true);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&owner){hide();return}
    const m=markOf(event.target);if(m&&(event.key==='Enter'||event.key===' ')){event.preventDefault();event.stopPropagation();show(m)}
  },true);
  window.addEventListener('scroll',hide,true);window.addEventListener('blur',()=>{if(!settling())hide()});window.addEventListener('resize',hide);
  window.KINAN_HINT=Object.freeze({mark,node,add,hide,hold});
})();
