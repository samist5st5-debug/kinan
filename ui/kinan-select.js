/* KINAN select lists (owner 2026-12-22: «the sort list in Bookmarks is an old popup with its own frame, a tick and two
 * highlights»). Every <select> keeps its element, its value, its keys for screen readers and the input/change events the
 * pages listen to, but its list is the browser's one menu: the shared popover shell (design-v2.css §5, the menus' surface,
 * edge, corner and shadow), the shared open motion (zen-sheet.css: grows from the field on the spring, closes at once),
 * the shared gliding highlight (kinan-motion.js, data-km-hl list host) and the menus' rows. The chosen option is written
 * in the legal-switch ink (accent, 600) with no tick and no fill, so only one thing is ever filled: the pill. The field
 * shows no ring or frame while its list is open, only the shared hover tone.
 * Not taken: <select multiple> and <select size> (lists drawn in place), and any select marked data-km-native.
 * The list opens below the field (the page scrolls to make room first, kinan-experience.js), at most 320px tall, and
 * above it only when there is no room below at all. Lives in the top layer (popover), so a dialog or a clipped card
 * never cuts it. scripts/select-menu-runtime.js, motion-system-qa §10. */
(function(){
  'use strict';
  if(window.KinanSelect)return;
  const LIST_MAX=320,GAP=4,EDGE=8;
  let open=null; // {select,menu,rows,active,typed,typedAt,watch}
  const eligible=s=>s instanceof HTMLSelectElement&&!s.multiple&&!(s.size>1)&&!s.disabled&&!s.closest('[data-km-native]');
  document.documentElement.classList.add('km-select');
  let seq=0;
  function rowsOf(select){
    const out=[];
    for(const node of select.children){
      if(node instanceof HTMLOptGroupElement){
        out.push({group:node.label||''});
        for(const o of node.children)if(o instanceof HTMLOptionElement&&!o.hidden)out.push({option:o,disabled:o.disabled||node.disabled});
      }else if(node instanceof HTMLOptionElement&&!node.hidden)out.push({option:node,disabled:node.disabled});
    }
    return out;
  }
  function build(select){
    const menu=document.createElement('div');
    const id='kmSelect'+(++seq);
    menu.id=id;menu.className='km-select-menu';menu.setAttribute('role','listbox');menu.tabIndex=-1;
    menu.setAttribute('popover','manual');menu.dataset.kmHl='[role="option"]';menu.setAttribute('data-km-hl-list','');
    const label=select.getAttribute('aria-label')||select.labels?.[0]?.textContent?.trim()||'';
    if(label)menu.setAttribute('aria-label',label);
    menu.dir=getComputedStyle(select).direction;
    const rows=[];
    for(const r of rowsOf(select)){
      if('group' in r){const g=document.createElement('div');g.className='km-select-group';g.setAttribute('role','presentation');g.textContent=r.group;menu.append(g);continue}
      const row=document.createElement('div');
      row.id=id+'-'+rows.length;row.setAttribute('role','option');row.className='km-select-row';
      const text=document.createElement('span');text.dir='auto';text.textContent=r.option.label||r.option.textContent;row.append(text);
      if(r.disabled)row.setAttribute('aria-disabled','true');
      if(r.option.selected)row.classList.add('km-chosen');
      row.setAttribute('aria-selected','false');
      row._kmOption=r.option;menu.append(row);rows.push(row);
    }
    return {menu,rows};
  }
  // The list hangs from the field: its start edge on the field's start edge, at least as wide as the field.
  function place(){
    if(!open)return;
    const {select,menu}=open;const r=select.getBoundingClientRect();
    const rtl=getComputedStyle(select).direction==='rtl';
    menu.style.minWidth=Math.round(r.width)+'px';menu.style.maxHeight='';
    const w=menu.offsetWidth,h=menu.scrollHeight+(menu.offsetHeight-menu.clientHeight);
    const below=innerHeight-r.bottom-GAP-EDGE,above=r.top-GAP-EDGE;
    const up=below<Math.min(h,120)&&above>below;
    const room=Math.max(80,Math.min(LIST_MAX,up?above:below));
    menu.style.maxHeight=room+'px';
    const hh=Math.min(h,room);
    let left=rtl?r.right-w:r.left;left=Math.max(EDGE,Math.min(innerWidth-w-EDGE,left));
    menu.style.left=Math.round(left)+'px';
    menu.style.top=Math.round(up?r.top-GAP-hh:r.bottom+GAP)+'px';
    menu.style.transformOrigin=(rtl?'right':'left')+' '+(up?'bottom':'top');
    menu.classList.toggle('km-select-up',up);
  }
  function setActive(row,scroll=true){
    if(!open||!row)return;
    for(const x of open.rows){const on=x===row;x.setAttribute('aria-selected',on?'true':'false');x.classList.toggle('selected',on)}
    open.active=row;open.menu.setAttribute('aria-activedescendant',row.id);
    if(scroll)row.scrollIntoView({block:'nearest'});
  }
  const usable=()=>open?open.rows.filter(r=>r.getAttribute('aria-disabled')!=='true'):[];
  function show(select){
    if(open?.select===select){hide(true);return}
    if(open)hide(false);
    const {menu,rows}=build(select);
    // The list lives beside its field (a press in it belongs to the same dialog or popover), drawn in the top layer.
    const home=select.closest('label')?.parentElement||select.parentElement||document.body;
    home.append(menu);
    open={select,menu,rows,active:null,typed:'',typedAt:0};
    select.setAttribute('aria-expanded','true');select.setAttribute('aria-controls',menu.id);select.dataset.kmOpen='';
    document.body.classList.add('kx-native-select-open');
    try{menu.showPopover()}catch{}
    menu.hidden=false;
    place();
    const chosen=rows.find(r=>r.classList.contains('km-chosen'))||usable()[0];
    setActive(chosen,false);
    if(chosen){const top=chosen.offsetTop-menu.clientHeight/2+chosen.offsetHeight/2;menu.scrollTop=Math.max(0,top)}
    menu.focus({preventScroll:true});
    // The page redraws (the field goes away) or the window changes: the list goes with it.
    open.watch=new MutationObserver(()=>{if(open&&(!open.select.isConnected||!open.menu.isConnected||open.select.disabled))hide(false)});
    open.watch.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','hidden']});
    menu.addEventListener('pointermove',e=>{const row=e.target.closest?.('[role="option"]');if(row&&row!==open?.active&&row.getAttribute('aria-disabled')!=='true')setActive(row,false)});
    menu.addEventListener('click',e=>{const row=e.target.closest?.('[role="option"]');if(row&&row.getAttribute('aria-disabled')!=='true')choose(row)});
  }
  // Closing is at once (the agreed popup motion: popups grow in and close without an exit).
  function hide(refocus){
    if(!open)return;
    const {select,menu,watch}=open;open=null;
    watch?.disconnect();
    try{menu.hidePopover()}catch{}
    menu.remove();
    select.setAttribute('aria-expanded','false');select.removeAttribute('aria-controls');delete select.dataset.kmOpen;
    document.body.classList.remove('kx-native-select-open');
    if(refocus&&select.isConnected)select.focus({preventScroll:true});
  }
  function choose(row){
    if(!open)return;
    const {select}=open;const option=row._kmOption;
    hide(true);
    if(!option||option.selected||!select.isConnected)return;
    option.selected=true;
    select.dispatchEvent(new Event('input',{bubbles:true}));
    select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function step(dir){
    const list=usable();if(!list.length)return;
    const i=list.indexOf(open.active);
    setActive(list[Math.max(0,Math.min(list.length-1,(i<0?(dir>0?-1:list.length):i)+dir))]);
  }
  function typeAhead(ch){
    const now=performance.now();open.typed=(now-open.typedAt<700?open.typed:'')+ch.toLowerCase();open.typedAt=now;
    const list=usable(),start=list.indexOf(open.active),q=open.typed;
    const order=[...list.slice(start+(q.length===1?1:0)),...list.slice(0,start+(q.length===1?1:0))];
    const hit=order.find(r=>r.textContent.trim().toLowerCase().startsWith(q));if(hit)setActive(hit);
  }
  // A press on a field opens its list instead of the browser's own one (the field still takes focus).
  document.addEventListener('mousedown',e=>{
    const s=e.target;
    if(open&&!open.menu.contains(s)&&s!==open.select){hide(false)}
    if(e.button!==0||!eligible(s))return;
    e.preventDefault();
    if(document.activeElement!==s)s.focus({preventScroll:true});
    // Let the other press listeners make room before measuring. Opening must not depend on a paint frame.
    queueMicrotask(()=>{if(s.isConnected&&eligible(s))show(s)});
  },true);
  document.addEventListener('click',e=>{if(eligible(e.target))e.preventDefault()},true);
  // Keys: on the field, Enter, Space, F4, Alt+arrows and the arrows open the list; in the list they move, choose, close.
  window.addEventListener('keydown',e=>{
    if(open&&(document.activeElement===open.menu||open.menu.contains(document.activeElement))){
      const k=e.key;let used=true;
      if(k==='ArrowDown')step(1);else if(k==='ArrowUp')e.altKey?(open.active&&choose(open.active)):step(-1);
      else if(k==='Home'){setActive(usable()[0])}else if(k==='End'){setActive(usable().at(-1))}
      else if(k==='PageDown'){for(let i=0;i<8;i++)step(1)}else if(k==='PageUp'){for(let i=0;i<8;i++)step(-1)}
      else if(k==='Enter'||k===' '&&!open.typed){if(open.active)choose(open.active)}
      else if(k==='Tab'){hide(true);return} // Advance from the restored select with the browser's native Tab direction.
       else if(k==='Escape'||k==='F4'){hide(true)}
      else if(k.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey)typeAhead(k);
      else used=false;
      if(used){e.preventDefault();e.stopImmediatePropagation()}
      return;
    }
    const s=e.target;if(!eligible(s))return;
    const opens=e.key==='Enter'||e.key===' '||e.key==='F4'||e.key==='ArrowDown'||e.key==='ArrowUp';
    if(!opens||e.ctrlKey||e.metaKey)return;
    e.preventDefault();e.stopImmediatePropagation();
    show(s);
  },true);
  // A surrounding scroll (including the press's own layout adjustment) must not dismiss the anchored list.
  document.addEventListener('scroll',e=>{
    if(!open||open.menu.contains(e.target))return;
    const {select}=open,r=select.getBoundingClientRect();
    if(!select.checkVisibility()||r.bottom<=0||r.top>=innerHeight){hide(false);return}
    place();
  },true);
  window.addEventListener('resize',()=>hide(false));
  window.addEventListener('blur',()=>hide(false));
  document.addEventListener('focusout',e=>{if(open&&e.target===open.menu&&e.relatedTarget!==open.select&&!open.menu.contains(e.relatedTarget))setTimeout(()=>{if(open&&document.activeElement!==open.menu)hide(false)},0)});
  window.KinanSelect=Object.freeze({isOpen:()=>!!open,close:()=>hide(false),menu:()=>open?.menu||null});
})();
