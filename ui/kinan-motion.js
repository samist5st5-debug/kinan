/* KINAN motion system (owner 2026-12-09 «one spring curve», 2026-12-20 «one motion system for the whole browser»).
 * Every duration, curve and distance is a token in ui/kinan-motion.css; JS never writes its own numbers: KinanMotion.ms(name)
 * reads a duration token (0 under reduced motion), KinanMotion.token(name) a curve token as a CSS easing string,
 * KinanMotion.spring() the --ease-spring curve, KinanMotion.ease(k) that curve as a function of progress 0..1 (for a
 * requestAnimationFrame loop). KinanMotion.reduced() is true under KINAN's own reduced motion (body.kx-reduced-motion) or the
 * system's prefers-reduced-motion: every motion that uses this checks it and jumps to its end.
 * Shared behaviours (one implementation each, used by every surface; scripts/motion-system-qa.js):
 *  highlight   one gliding pill under the rows of any host marked data-km-hl="<row selector>" (menus, lists, suggestions)
 *  action      expanding row-action button markup (icon + label slot that reserves the longer word) + roving arrows
 *  done        confirm in place (check + past tense + success tint) for --t-confirm, said once to a screen reader
 *  confirm     inline confirm: a destructive button widens into Ask, Cancel, Confirm (no dialog)
 *  undoList    removed rows slip aside, their gap closes, one toast with Undo and a rolling count
 *  morph       icon morph inside one cell (copy to check, play or pause, reload or stop)
 *  progress    one progress bar (accent or loading gradient, success at 100%)
 *  springValue a number that rolls to its new value on the settle curve (progress %, counts)
 *  tips        one timing and one glide for every in-UI tip and hover card (the «?» and control tips, the tab hover card,
 *              the floating bar's tips), the same as the toolbar tips drawn over a website (electron/hint-view.js)
 * scripts/motion-token-qa.js, scripts/motion-system-qa.js. */
(function(){
  'use strict';
  const FALLBACK='cubic-bezier(.34,1.32,.5,1)';
  const query=window.matchMedia?matchMedia('(prefers-reduced-motion: reduce)'):{matches:false};
  const style=()=>getComputedStyle(document.body||document.documentElement);
  const spring=()=>style().getPropertyValue('--ease-spring').trim()||FALLBACK;
  const token=(name,fallback='ease')=>style().getPropertyValue(name).trim()||fallback;
  const reduced=()=>!!query.matches||!!document.body?.classList?.contains('kx-reduced-motion');
  const ms=(name,fallback=220)=>{if(reduced())return 0;const v=style().getPropertyValue(name).trim();const n=parseFloat(v);return Number.isFinite(n)?(/ms$/.test(v)||!/s$/.test(v)?n:n*1000):fallback};
  // Durations that are not motion (how long a confirmation stays, the tooltip warm-up) keep their length under reduced motion.
  const hold=(name,fallback)=>{const v=style().getPropertyValue(name).trim();const n=parseFloat(v);return Number.isFinite(n)?(/ms$/.test(v)?n:n*1000):fallback};
  const curve=KinanCurve.bezier; // ui/motion-curve.js, shared with the main process
  const parse=text=>{const m=/cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(text);return m?m.slice(1).map(Number):null};
  // Any curve token as a function of progress (for requestAnimationFrame loops), solved once per value of the token.
  const curves=new Map();
  const easing=name=>{const text=token(name);let f=curves.get(text);if(!f){const p=parse(text);f=p?curve(p[0],p[1],p[2],p[3]):(k=>k);curves.set(text,f)}return f};
  const settle=k=>easing('--ease-settle')(k),ease=k=>easing('--ease-spring')(k);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const rtlOf=el=>getComputedStyle(el).direction==='rtl';
  const icon=name=>typeof KinanIcons==='object'&&KinanIcons.svg?KinanIcons.svg(name):'';

  /* ---- highlight: one pill per host. It appears in place when the pointer enters, glides between rows, jumps for keys,
     fades where it is when the pointer leaves. Its tone never changes mid-move (one colour token, no per-row tone). ---- */
  // BEGIN SHARED HIGHLIGHT GEOMETRY
  function makeHighlightPill(host){
    const p=document.createElement('span');p.className='km-hl';p.setAttribute('aria-hidden','true');host.prepend(p);return p;
  }
  function positionHighlightPill(p,host,item,jump,reduce){
    const hb=host.getBoundingClientRect(),ib=item.getBoundingClientRect();
    // a host inside a card that is still growing in (a popup's or a floating card's open scale): the rects are scaled, the
    // pill is laid out unscaled inside it, so measure in the host's own pixels (k = 1 at rest: the same numbers as before)
    // (back on the layout's 1/64 px grid, so a pill placed mid-open lands on exactly the numbers it has at rest)
    const k=host.offsetWidth?hb.width/host.offsetWidth:1,f=Math.abs(k-1)<1e-3||!(k>0)?1:1/k,u=v=>f===1?v:Math.round(v*f*64)/64;
    const x=u(ib.left-hb.left)-host.clientLeft+host.scrollLeft,y=u(ib.top-hb.top)-host.clientTop+host.scrollTop;
    const moveNow=jump||!p.classList.contains('km-on')||reduce;
    p.classList.toggle('km-jump',moveNow);
    if(moveNow)void p.offsetWidth;
    p.style.transform='translate('+x+'px,'+y+'px)';p.style.width=u(ib.width)+'px';p.style.height=u(ib.height)+'px';
    p.style.borderRadius=getComputedStyle(item).borderRadius;
    if(moveNow){void p.offsetWidth;p.classList.remove('km-jump')}
    p.classList.add('km-on');
  }
  // END SHARED HIGHLIGHT GEOMETRY
  const HL=new WeakMap();
  function hlState(host){
    let s=HL.get(host);
    if(!s){s={pill:null,item:null,shown:false};HL.set(host,s)}
    if(!s.pill||!s.pill.isConnected||s.pill.parentElement!==host){
      s.pill=makeHighlightPill(host);s.shown=false;s.item=null;
    }
    if(!host.classList.contains('km-hl-live'))host.classList.add('km-hl-host','km-hl-live');
    return s;
  }
  function tagItems(host){const sel=host.dataset.kmHl;if(!sel)return;for(const el of host.querySelectorAll(sel))if(!el.classList.contains('km-hl-item'))el.classList.add('km-hl-item')}
  function placePill(host,item,jump){
    const s=hlState(host);
    if(!item||!item.isConnected||!host.contains(item)||item.matches(':disabled,[aria-disabled="true"],[hidden]')){hlOff(host);return}
    positionHighlightPill(s.pill,host,item,jump,reduced());
    s.shown=true;s.item=item;
  }
  function hlOff(host){const s=HL.get(host);if(!s||!s.pill)return;s.pill.classList.remove('km-on');s.shown=false;s.item=null}
  const hostOf=el=>el?.closest?.('[data-km-hl]');
  // A list (suggestions, clipboard) marks its keyboard row .selected / aria-selected; a menu's keyboard row is the focused one.
  const listSel=host=>{if(!host.hasAttribute('data-km-hl-list'))return null;const s=host.querySelector('.selected,[aria-selected="true"]');return s&&itemOf(host,s)?s:null};
  const itemOf=(host,el)=>{const sel=host.dataset.kmHl;const it=el?.closest?.(sel);return it&&host.contains(it)?it:null};
  document.addEventListener('pointerover',e=>{
    const host=hostOf(e.target);if(!host)return;tagItems(host);
    const it=itemOf(host,e.target);if(it)placePill(host,it,false);
  },true);
  document.addEventListener('pointerout',e=>{
    const host=hostOf(e.target);if(!host)return;
    const to=e.relatedTarget;if(to&&host.contains(to)&&itemOf(host,to))return;
    if(!to||!host.contains(to)){const sel=listSel(host);if(sel)placePill(host,sel,true);else hlOff(host)}
  },true);
  // Keys: the pill jumps to the keyboard row (focused, or marked selected by the list's own arrow handling).
  function syncHighlight(host,jump=true){
    if(!host)return;tagItems(host);
    const it=[...host.querySelectorAll(host.dataset.kmHl)].find(x=>x.matches(':focus-visible'))||listSel(host);
    if(it)placePill(host,it,jump);else if(!host.matches(':hover'))hlOff(host);
  }
  document.addEventListener('focusin',e=>{const host=hostOf(e.target);if(host&&e.target.matches?.(':focus-visible'))syncHighlight(host,true)},true);
  // Hosts redraw their rows (innerHTML): the pill comes back, tagged rows again, and follows the selected row.
  const watched=new WeakSet();
  function watch(host){
    if(watched.has(host))return;watched.add(host);
    new MutationObserver(all=>{
      // a node that stopped being a host (a patched window reused it for something else) is left alone
      if(!host.isConnected||!host.dataset.kmHl)return;
      // classList writes that change nothing still queue a record; only real changes count (no feedback loop)
      const list=all.filter(m=>m.type!=='attributes'||m.oldValue!==m.target.getAttribute(m.attributeName));if(!list.length)return;
      // the pill's own changes (its class, its being put back) are not the host redrawing
      if(list.every(m=>m.target.classList?.contains('km-hl')||(m.type==='childList'&&[...m.addedNodes,...m.removedNodes].every(n=>n.classList?.contains('km-hl')))))return;
      if(list.every(m=>m.type==='attributes'&&m.target.classList?.contains('km-hl-item')&&m.attributeName==='class'&&!m.target.matches('.selected')&&m.oldValue!==null&&!/\bselected\b/.test(m.oldValue)))return;
      hlState(host);tagItems(host);
      const s=HL.get(host);const sel=listSel(host);
      if(sel)placePill(host,sel,!s.shown);else if(!host.matches(':hover'))hlOff(host);
    }).observe(host,{childList:true,subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['class','aria-selected']});
  }
  // A list drawn again (suggestions, clipboard) is a new host: its keyboard row is already marked, so the pill starts there.
  function highlight(host,selector){if(!host)return;if(selector)host.dataset.kmHl=selector;hlState(host);tagItems(host);watch(host);const sel=listSel(host);if(sel)placePill(host,sel,true)}
  new MutationObserver(list=>{for(const m of list)for(const n of m.addedNodes){if(n.nodeType!==1)continue;if(n.matches?.('[data-km-hl]'))highlight(n);for(const h of n.querySelectorAll?.('[data-km-hl]')||[])highlight(h)}})
    .observe(document.documentElement,{childList:true,subtree:true});
  // Every menu of the shell takes the highlight without its own code: the menus by class, the command bar's results as a list.
  const AUTO=[['.kinan-main-menu,.tab-context-menu,.toolbar-more-menu,.tab-overflow-menu,.bookmark-bar-menu,#kxSubmenu,.kn-menu,.bm-context-menu,.home-add-menu','button:not(:disabled,.recent-file-name),[role="menuitem"]',false],
    ['#commandResults','.command-row',true],
    // navigation lists: Settings, the Customize window's list, the bookmarks folders
    ['#kxSettingsNav','button[role="tab"],.kx-settings-nav-toggle',false],['#customizeModal .kx-studio-nav .kx-custom-card','[data-kx-custom],.kx-custom-switch-row',false],['#bookmarkExplorerView .bm-sidebar','.bm-folder',false],
    // choice cards and lists: Light / Dark / Device tiles (Settings, Customize, setup), Home's search engines and card styles,
    // setup's tab-layout tiles and import list
    // (choice: the host picks one of its cards, kinan-motion.css §15: the cards sit on the quiet track fill, the chosen one
    // keeps the legal-switch look under the pointer, and the pill shows through a pointed card's fill)
    ['.kx-mode-tiles','.kx-mode-tile',false,true],['.search-engine-grid,.ks-engines','.engine-option',false,true],['.kx-card-modes','.kx-card-mode',false,true],['#kinanSetup .ks-grid:has(>.ks-tile)','.ks-tile',false,true],['#kinanSetup .ks-grid:has(>.ks-wall)','.ks-wall',false,true],['#kinanSetup .ks-imp-list','.ks-opt',false],
    // the PDF editor's menus (rows; an icon grid's buttons keep the toolbar buttons' own hover), its form-field list and
    // the folder's file list
    // the local-font list (Customize › font) under its search field
    ['.kx-font-list','.kx-font-row',false],
    // the spatial canvas's context menu
    ['.cv-menu','.cv-menu-item:not(:disabled)',false],
    ['.kpdf-menu','button:not(:disabled):not(.k-ib)',false],['.kpdf-flist','.kpdf-frow',false],['.kpdf-folder-list','label',false]];
  function adoptHosts(root){
    for(const [sel,items,list,choice] of AUTO)for(const h of [root.matches?.(sel)?root:null,...(root.querySelectorAll?.(sel)||[])])if(h&&!h.dataset.kmHl){h.dataset.kmHl=items;if(list)h.setAttribute('data-km-hl-list','');if(choice)h.setAttribute('data-km-hl-choice','');highlight(h)}
  }
  new MutationObserver(list=>{for(const m of list)for(const n of m.addedNodes)if(n.nodeType===1)adoptHosts(n)}).observe(document.documentElement,{childList:true,subtree:true});
  const scanHosts=()=>{adoptHosts(document.documentElement);for(const h of document.querySelectorAll('[data-km-hl]'))highlight(h)};
  // A window patched in place (Customize's morph keeps nodes and rewrites their attributes) is marked again: hosts the patch
  // stripped are adopted again, and a node that is no longer a host loses the host classes and its pill.
  function adopt(root){
    if(!root)return;
    for(const el of [root,...root.querySelectorAll('.km-hl-host')])if(el.classList?.contains('km-hl-host')&&!el.dataset.kmHl){
      el.classList.remove('km-hl-host','km-hl-live');el.querySelector(':scope>.km-hl')?.remove();HL.delete(el)}
    adoptHosts(root);for(const h of [root.matches?.('[data-km-hl]')?root:null,...root.querySelectorAll('[data-km-hl]')])if(h)highlight(h);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',scanHosts);else scanHosts();

  /* ---- expanding row actions ---- */
  // One button: icon + label slot. The slot stacks the label and its done word in one cell, so it is as wide as the longer one.
  function action({attrs='',label='',done='',name='',danger=false,pressed=null,cls='',desc=''}){
    const check=done?'<span class="km-morph-off">'+icon('check')+'</span>':'';
    return '<button type="button" class="km-act'+(cls?' '+cls:'')+'" '+attrs+(danger?' data-km-danger':'')+(pressed===null?'':' aria-pressed="'+!!pressed+'"')+' aria-label="'+esc(label)+'"'+(desc&&desc!==label?' aria-description="'+esc(desc)+'"':'')+'>'+
      '<span class="km-ico km-morph" aria-hidden="true"><span>'+icon(name)+'</span>'+check+'</span>'+
      '<span class="km-lab" aria-hidden="true"><span>'+esc(label)+'</span><span class="km-lab-done">'+esc(done||label)+'</span></span></button>';
  }
  // The same action as a node, for surfaces that build their rows with the DOM; `on` runs on a press (never bubbling to
  // the row), `data` becomes data-* attributes.
  function actionEl(o={},on=null,data={}){
    const el=(tag,cls,kids=[])=>{const n=document.createElement(tag);if(cls)n.className=cls;n.append(...kids);return n};
    const ic=name=>typeof KinanIcons==='object'&&KinanIcons.el?KinanIcons.el(name):el('span');
    const ico=el('span','km-ico km-morph',[el('span','',[ic(o.name)])]);if(o.done)ico.append(el('span','km-morph-off',[ic('check')]));
    const lab=el('span','km-lab',[el('span','',[o.label||'']),el('span','km-lab-done',[o.done||o.label||''])]);
    ico.setAttribute('aria-hidden','true');lab.setAttribute('aria-hidden','true');
    const b=el('button','km-act'+(o.cls?' '+o.cls:''),[ico,lab]);b.type='button';b.setAttribute('aria-label',o.label||'');
    if(o.danger)b.dataset.kmDanger='';if(o.pressed!=null)b.setAttribute('aria-pressed',String(!!o.pressed));
    if(o.desc&&o.desc!==o.label)b.setAttribute('aria-description',o.desc);
    for(const [k,v] of Object.entries(data))b.dataset[k]=v;
    if(on)b.addEventListener('click',e=>{e.stopPropagation();on(e)});
    return b;
  }
  // One tab stop per group; arrows move along it in reading order (Arabic: ArrowLeft goes forward), Home/End to the ends.
  document.addEventListener('focusin',e=>{
    const b=e.target.closest?.('.km-actions>.km-act');if(!b)return;
    for(const x of b.parentElement.querySelectorAll(':scope>.km-act'))x.tabIndex=x===b?0:-1;
  },true);
  document.addEventListener('keydown',e=>{
    const b=e.target.closest?.('.km-actions>.km-act');if(!b||e.altKey||e.ctrlKey||e.metaKey)return;
    const items=[...b.parentElement.querySelectorAll(':scope>.km-act:not(:disabled)')],at=items.indexOf(b),rtl=rtlOf(b.parentElement);
    const step={ArrowLeft:rtl?1:-1,ArrowRight:rtl?-1:1}[e.key];
    const i=e.key==='Home'?0:e.key==='End'?items.length-1:step?(at+step+items.length)%items.length:-1;
    if(i<0)return;e.preventDefault();e.stopPropagation();
    for(const x of items)x.tabIndex=-1;items[i].tabIndex=0;items[i].focus({focusVisible:true});
  },true);
  // Groups drawn by markup start with one tab stop.
  function rove(root){for(const g of root.querySelectorAll?.('.km-actions')||[]){const items=[...g.querySelectorAll(':scope>.km-act')];if(items.length&&!items.some(x=>x.tabIndex===0&&x.dataset.kmRove)){items.forEach((x,i)=>{x.tabIndex=i?-1:0;x.dataset.kmRove='1'})}}}
  new MutationObserver(list=>{for(const m of list)for(const n of m.addedNodes)if(n.nodeType===1)rove(n.parentElement||n)}).observe(document.documentElement,{childList:true,subtree:true});

  /* ---- confirm in place ---- */
  let live=null;
  function say(text){
    if(!text)return;
    if(!live||!live.isConnected){live=document.createElement('span');live.className='visually-hidden km-live';live.setAttribute('role','status');live.setAttribute('aria-live','polite');
      Object.assign(live.style,{position:'fixed',width:'1px',height:'1px',overflow:'hidden',clipPath:'inset(50%)',whiteSpace:'nowrap'});document.body.append(live)}
    live.textContent='';requestAnimationFrame(()=>{live.textContent=text});
  }
  const doneTimers=new WeakMap();
  function done(button,{text='',ms:wait}={}){
    if(!button)return;
    clearTimeout(doneTimers.get(button));
    button.dataset.kmDone='';morphTo(button,1);
    const word=button.querySelector('.km-lab-done')?.textContent||text;say(text||word);
    doneTimers.set(button,setTimeout(()=>{delete button.dataset.kmDone;morphTo(button,0)},wait??hold('--t-confirm',1400)));
  }
  // Show icon #i of a morph cell (the others shrink and fade in the same cell).
  function morphTo(host,i){const cell=host?.matches?.('.km-morph')?host:host?.querySelector?.('.km-morph');if(!cell)return;[...cell.children].forEach((c,k)=>c.classList.toggle('km-morph-off',k!==i))}
  // Swap the icon of a button to another icon name, in place (play or pause, reload or stop).
  function morph(button,name){
    if(!button)return;
    let cell=button.querySelector(':scope>.km-morph');
    if(!cell){cell=document.createElement('span');cell.className='km-morph';cell.setAttribute('aria-hidden','true');
      const old=button.querySelector(':scope>svg');const first=document.createElement('span');if(old){old.replaceWith(cell);first.append(old)}else button.prepend(cell);cell.append(first)}
    if(cell.dataset.kmIcon===name)return;cell.dataset.kmIcon=name;
    const next=document.createElement('span');next.className='km-morph-off';next.insertAdjacentHTML('afterbegin',icon(name));cell.append(next);
    const olds=[...cell.children].filter(c=>c!==next);
    void next.offsetWidth;next.classList.remove('km-morph-off');
    for(const o of olds){o.classList.add('km-morph-off');setTimeout(()=>o.remove(),ms('--t-med',220))}
  }

  // A button that takes its twin's place (reload / stop): its icon grows in once, then the class goes so no other
  // animation of that icon (the reload spin) is ever overridden.
  function swapIn(button){
    if(!button||reduced())return;button.classList.remove('km-swap-in');void button.offsetWidth;button.classList.add('km-swap-in');
    setTimeout(()=>button.classList.remove('km-swap-in'),ms('--t-med',220)+40);
  }
  /* ---- inline confirm ---- */
  // overlay: the question floats over what sits beside the button instead of reserving its width (a tight header).
  function confirmHTML(start,{ask='',no='',yes='',overlay=false}){
    return '<span class="km-confirm'+(overlay?' km-confirm-over':'')+'">'+start.replace('<button ','<button data-km-confirm-start ').replace('class="','class="km-confirm-start ')+
      '<span class="km-confirm-ask" role="group" aria-label="'+esc(ask)+'"><span>'+esc(ask)+'</span>'+
      '<button type="button" class="km-confirm-no">'+esc(no)+'</button><button type="button" class="km-confirm-yes">'+esc(yes)+'</button></span></span>';
  }
  function confirm(start,{ask}={}){
    const box=start?.closest?.('.km-confirm');if(!box)return Promise.resolve(true);
    if(box.dataset.kmAsking!==undefined)return Promise.resolve(false);
    // A question that depends on the moment (a count) is written when it is asked.
    if(ask){const q=box.querySelector('.km-confirm-ask');q.setAttribute('aria-label',ask);q.firstElementChild.textContent=ask}
    return new Promise(resolve=>{
      box.dataset.kmAsking='';
      const yes=box.querySelector('.km-confirm-yes'),no=box.querySelector('.km-confirm-no');
      const keyboard=start.matches(':focus-visible');
      requestAnimationFrame(()=>no?.focus({preventScroll:true,focusVisible:keyboard}));
      let timer=0;
      const end=answer=>{
        clearTimeout(timer);document.removeEventListener('pointerdown',outside,true);box.removeEventListener('click',click);box.removeEventListener('keydown',key);
        delete box.dataset.kmAsking;if(!answer&&box.contains(document.activeElement))start.focus({preventScroll:true});resolve(answer);
      };
      const click=e=>{if(e.target.closest('.km-confirm-yes')){e.stopPropagation();end(true)}else if(e.target.closest('.km-confirm-no')){e.stopPropagation();end(false)}};
      const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();end(false)}};
      const outside=e=>{if(!box.contains(e.target))end(false)};
      box.addEventListener('click',click);box.addEventListener('keydown',key);document.addEventListener('pointerdown',outside,true);
      timer=setTimeout(()=>end(false),hold('--t-confirm',1400)*4);
      void yes;
    });
  }

  /* ---- list remove ---- */
  function removeRow(row){
    if(!row||!row.isConnected)return Promise.resolve();
    if(reduced()){row.remove();return Promise.resolve()}
    return new Promise(resolve=>{
      row.style.setProperty('--km-h',row.getBoundingClientRect().height+'px');
      row.style.setProperty('--km-dir',rtlOf(row)?'-1':'1');
      row.classList.add('km-leaving');
      let over=false;const fin=()=>{if(over)return;over=true;row.remove();resolve()};
      row.addEventListener('animationend',e=>{if(e.target===row)fin()});setTimeout(fin,ms('--t-med',220)+80);
    });
  }

  /* ---- progress ---- */
  // One bar for every progress in the shell (downloads, language downloads): scaleX on the settle curve from the reading
  // edge, the accent or the loading gradient, success when done; an unknown size runs the indeterminate line.
  function progress(percent,{label='',cls='',done=false}={}){
    const known=percent>=0,p=known?Math.min(100,percent):0;
    return '<span class="km-progress'+(cls?' '+cls:'')+(known?'':' km-indeterminate')+(done||p>=100?' km-done':'')+'" role="progressbar"'+(label?' aria-label="'+esc(label)+'"':'')+' aria-valuemin="0" aria-valuemax="100"'+(known?' aria-valuenow="'+p+'" style="--km-p:'+(p/100)+'"':'')+'><i></i></span>';
  }
  function setProgress(bar,percent){
    if(!bar)return;const known=percent>=0;bar.classList.toggle('km-indeterminate',!known);
    // (read from the property, not aria-valuenow: a window whose CSP refuses inline styles drops the markup's --km-p)
    if(known&&bar.style.getPropertyValue('--km-p')!==String(percent/100)){bar.setAttribute('aria-valuenow',String(percent));bar.style.setProperty('--km-p',String(percent/100));bar.classList.toggle('km-done',percent>=100)}
  }

  /* ---- remove with undo ---- */
  // A list whose rows are removed with Undo: each removal slips its row out at once and waits here; removals in a row
  // merge into one toast with a rolling count; Undo gives them back (restore) in their places; they are committed when
  // the toast's time (--t-undo) runs out or the list calls flush() (it closes, or clears all).
  function undoList({commit,restore,message,label='kmUndo'}){
    let pending=[],timer=0;
    const flush=()=>{clearTimeout(timer);const list=pending;pending=[];if(list.length)commit(list)};
    async function remove(entry,row){
      pending.push(entry);await removeRow(row);
      clearTimeout(timer);const wait=hold('--t-undo',6000);
      notice(message,{label,count:pending.length,ms:wait,run:()=>{clearTimeout(timer);const list=pending;pending=[];restore(list)}});
      timer=setTimeout(flush,wait);
    }
    return {remove,flush};
  }

  /* ---- a number that rolls to its value ---- */
  const VALUES=new WeakMap();
  function springValue(el,to,format=v=>String(Math.round(v)),jump=false){
    if(!el)return;const s=VALUES.get(el)||{v:to,raf:0};VALUES.set(el,s);
    cancelAnimationFrame(s.raf);const from=s.v,d=jump?0:ms('--t-slow',320);
    if(!d||from===to){s.v=to;el.textContent=format(to);return}
    const t0=performance.now();
    const step=now=>{const k=Math.min(1,(now-t0)/d);s.v=from+(to-from)*settle(k);el.textContent=format(s.v);if(k<1)s.raf=requestAnimationFrame(step);else s.v=to};
    s.raf=requestAnimationFrame(step);
  }

  /* ---- tips: one per tip element. The first one waits (--t-tip-delay, or the hover card's --t-card-delay); within
     --t-tip-warm of the last one the next opens at once and glides from where the last one stood to its new place
     (translate on --ease-spring for --t-med, as the tip view over a website does); under reduced motion it jumps there.
     later(show, still) runs show now or after the wait (if still() holds then); place(el, left, top) puts the tip at its
     place, gliding when it is warm; shown() for a tip another window draws (the floating tab card); gone() when it hides;
     cancel() drops a waiting show. ---- */
  function tips({wait='--t-tip-delay'}={}){
    let timer=0,on=false,last=-1e9,at=null;
    const warm=()=>on||performance.now()-last<hold('--t-tip-warm',300);
    return {
      // hold, not ms: the tip delay is 0 under reduced motion by its token (§2), the card's wait is not motion
      later(show,still){clearTimeout(timer);const w=warm()?0:hold(wait,250);if(!w){show();return}timer=setTimeout(()=>{if(!still||still())show()},w)},
      cancel(){clearTimeout(timer)},
      shown(){on=true},
      place(el,left,top){
        // From where it stands now (a glide still under way included) to the new place.
        let from=null;if(at&&warm()){const t=getComputedStyle(el).translate.split(' ').map(parseFloat);from=[at[0]+(t[0]||0)-left,at[1]+(t[1]||0)-top]}
        for(const a of el.getAnimations?.()||[])if(a.id==='km-tip')a.cancel();
        el.style.left=left+'px';el.style.top=top+'px';at=[left,top];on=true;
        const d=ms('--t-med');
        if(from&&d&&Math.hypot(from[0],from[1])>.5)el.animate([{translate:from[0]+'px '+from[1]+'px'},{translate:'0px 0px'}],{duration:d,easing:spring()}).id='km-tip';
      },
      gone(){clearTimeout(timer);if(on)last=performance.now();on=false}
    };
  }

  window.KinanMotion=Object.freeze({spring,token,ease,easing,curve,reduced,ms,hold,
    action,actionEl,done,morph,swapIn,confirmHTML,confirm,undoList,progress,setProgress,springValue,tips,adopt});
})();
