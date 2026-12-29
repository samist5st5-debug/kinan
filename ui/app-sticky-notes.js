'use strict';
// Sticky notes on Home, beside «مهامي» (which stays as it is). Each note is a small paper card on its own layer over
// the Home page: dragged by its top bar anywhere on the page, one of five light colours (dots on the bar), free text
// and optional checklist items. Data rules and placement maths are in ui/sticky-notes-core.js.
//  - Saved in the profile file by the main process (sticky-notes-get / sticky-notes-set, electron/sticky-notes-ipc.js).
//    A private window starts with no notes and keeps its own in memory only: it never calls sticky-notes-set.
//  - The position is a fraction of the page size from the inline-start edge, so a note mirrors with the language and
//    is pulled back inside the page when the window gets smaller.
//  - Preferences in pref.stickyNotes (KINAN_STICKY_NOTES.normalizePrefs): shown, add button, remove a task once checked
//    (off), ask before deleting (on), default colour, font size. Settings → شخصي → الملاحظات اللاصقة, and the same
//    «shown» switch under «مهامي» in the appearance window's Home elements.
//  - Every question is kinanConfirm(); every result is notice(), with «تراجع» where a change can be undone.
const KINAN_NOTES_UI=(()=>{
 const KN=window.KINAN_STICKY_NOTES;
 const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
 const REMOVE_AFTER=2000,SAVE_DELAY=400;
 let notes=[],loaded=false,loading=null,saveTimer=0,layer=null,menu=null,drag=null;
 const removeTimers=new Map();
 const isPrivate=()=>!!browser?.private;
 const prefs=()=>{pref.stickyNotes=KN.normalizePrefs(pref.stickyNotes);return pref.stickyNotes};
 const findNote=id=>notes.find(n=>n.id===id)||null;
 const rtl=()=>document.documentElement.dir!=='ltr';

 // ---- storage ----
 let writes=Promise.resolve(),pending=0,revision=0,dirty=false;
 function load(force=false){
  if(isPrivate()){loaded=true;return Promise.resolve()}
  if(loading)return loading;
  if(loaded&&!force)return Promise.resolve();
  if(pending||dirty)return Promise.resolve();
  const start=revision;
  loading=Promise.resolve().then(()=>api.stickyNotesGet()).then(result=>{
   if(start!==revision||!KN.validNotes(result?.notes))throw Error('notes-unavailable');
   // A window still holding unsaved edits, or a note being typed in, keeps what it has.
   if(saveTimer||removeTimers.size||document.querySelector('#confirmRoot .kx-confirm')||(loaded&&layer?.contains(document.activeElement)))return;
   notes=KN.normalizeNotes(result?.notes);loaded=true;draw();
  }).catch(()=>{if(start===revision)notice('kxOperationFailed')}).finally(()=>{loading=null});
  return loading;
 }
 function persist(){
  return writeNotes(new Set());
 }
 function writeNotes(removed){
  clearTimeout(saveTimer);saveTimer=0;
  function commit(){
   for(const note of removed)for(const item of note.items)cancelRemoval(item.id);
   if(removed.size){notes=notes.filter(n=>!removed.has(n));draw()}
  }
  if(isPrivate()){commit();return Promise.resolve(true);}
  if(!loaded)return Promise.resolve(false);
  // The list is sent as saved (normalized copies); the notes held here stay the same objects, so a pending
  // «تراجع» or removal still acts on the note on screen.
  revision++;pending++;
  writes=writes.then(async()=>{
   const result=await api.stickyNotesSet(KN.normalizeNotes(notes.filter(n=>!removed.has(n))));
   if(!result?.ok)throw Error('save-failed');
   dirty=false;commit();return true;
  }).catch(()=>{dirty=true;notice('knSaveFailed');return false}).finally(()=>{pending--});
  return writes;
 }
 function scheduleSave(){
  if(isPrivate())return;
  clearTimeout(saveTimer);saveTimer=setTimeout(persist,SAVE_DELAY);
 }
 // A window that closes with an edit still waiting sends it on its way.
 window.addEventListener('pagehide',()=>{if(saveTimer||dirty)void persist()});
 // Another window may have changed the notes: read them again when this one comes back to the front.
 window.addEventListener('focus',()=>{if(loaded&&!isPrivate()&&homeActive())void load(true)});

 // ---- drawing ----
 function ensureLayer(){
  if(layer&&layer.isConnected)return layer;
  layer=document.createElement('div');layer.id='stickyNotesLayer';layer.className='kn-layer';
  $('homeView').append(layer);
  layer.addEventListener('input',onInput);
  layer.addEventListener('change',onChange);
  layer.addEventListener('click',onClick);
  layer.addEventListener('keydown',onKeyDown);
  layer.addEventListener('pointerdown',onPointerDown);
  return layer;
 }
 function pageSize(){const root=ensureLayer();return{width:root.clientWidth,height:root.clientHeight}}
 const colorLabel=c=>t('knColor_'+c);
 function itemHtml(item){
  return '<li class="kn-item'+(item.done?' done':'')+'" data-kn-item="'+esc(item.id)+'">'+
   '<input type="checkbox" class="kn-check" '+(item.done?'checked ':'')+'aria-label="'+esc(item.text||t('knItem'))+'">'+
   '<span class="kn-txt" dir="auto" contenteditable="plaintext-only" role="textbox" spellcheck="false" aria-label="'+esc(t('knItem'))+'">'+esc(item.text)+'</span></li>';
 }
 function noteHtml(note){
  const dots=KN.COLORS.map(c=>'<button type="button" class="kn-dot" data-kn-color-pick="'+c+'" style="--d:'+KN.SWATCH[c]+'" aria-pressed="'+(note.color===c)+'" title="'+esc(colorLabel(c))+'" aria-label="'+esc(colorLabel(c))+'"></button>').join('');
  return '<div class="kn-bar" data-kn-drag title="'+esc(t('knDrag'))+'"><div class="kn-dots" role="group" aria-label="'+esc(t('knColor'))+'">'+dots+'</div>'+
   '<span class="kn-grip" aria-hidden="true"></span>'+
   '<button type="button" class="kn-x" data-kn-delete title="'+esc(t('knDelete'))+'" aria-label="'+esc(t('knDelete'))+'">'+KinanIcons.svg('close')+'</button></div>'+
   '<div class="kn-body">'+(note.items.length?'<div class="kn-head-row"><input type="checkbox" class="kn-check" data-kn-head-check '+(note.textDone?'checked ':'')+'aria-label="'+esc(t('knTitle'))+'">':'')+
   '<textarea class="kn-text'+(note.items.length?' kn-heading':'')+(note.items.length&&note.textDone?' kn-heading-done':'')+'" data-kn-text dir="'+textDir(note.text)+'" rows="1" spellcheck="false" placeholder="'+esc(t('knTextPlaceholder'))+'" aria-label="'+esc(t('knTitle'))+'">'+esc(note.text)+'</textarea>'+(note.items.length?'</div>':'')+
   '<ul class="kn-items">'+note.items.map(itemHtml).join('')+'</ul>'+
   '<button type="button" class="kn-add" data-kn-add-item>'+KinanIcons.svg('plus')+'<span>'+esc(t('knAddItem'))+'</span></button></div>';
 }
 // The whole text block takes the direction of its first strong letter (Arabic or Latin), so a Latin line under
 // Arabic text stays aligned with it; an empty note follows the interface.
 function textDir(text){const m=/[A-Za-z\u00C0-\u024F]|[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.exec(text||'');return m?(/[A-Za-z\u00C0-\u024F]/.test(m[0])?'ltr':'rtl'):(rtl()?'rtl':'ltr')}
 function autosize(area){if(!area)return;area.style.height='auto';area.style.height=area.scrollHeight+'px'}
 function position(el,note){
  const p=KN.place(note,pageSize(),{width:el.offsetWidth,height:el.offsetHeight});
  el.style.insetInlineStart=p.start+'px';el.style.top=p.top+'px';
 }
 function drawNote(note){
  const root=ensureLayer();
  let el=root.querySelector('[data-kn-id="'+note.id+'"]');
  if(!el){el=document.createElement('article');el.className='kn-note';el.dataset.knId=note.id;root.append(el)}
  el.setAttribute('aria-label',t('knTitle'));
  el.style.setProperty('--kn-c',KN.SWATCH[note.color]);
  el.classList.toggle('kn-has-items',note.items.length>0);
  el.innerHTML=noteHtml(note);
  autosize(el.querySelector('.kn-text'));
  position(el,note);
  return el;
 }
 function draw(){
  const root=ensureLayer(),p=prefs();
  root.hidden=!p.visible;
  root.dataset.knSize=p.fontSize;
  root.classList.toggle('kn-private',isPrivate());
  if(!p.visible)return;
  const keep=new Set(notes.map(n=>n.id));
  for(const el of [...root.querySelectorAll('.kn-note')])if(!keep.has(el.dataset.knId))el.remove();
  for(const note of notes){
   const el=root.querySelector('[data-kn-id="'+note.id+'"]');
   // A note being typed in is not drawn again under the caret; it is only kept in place.
   if(el&&el.contains(document.activeElement)){position(el,note);continue}
   drawNote(note);
  }
  // Stacking follows the list order (the last note dragged is on top).
  for(const note of notes){const el=root.querySelector('[data-kn-id="'+note.id+'"]');if(el)root.append(el)}
 }
 function layoutAll(){
  if(!layer||layer.hidden)return;
  for(const note of notes){const el=layer.querySelector('[data-kn-id="'+note.id+'"]');if(el)position(el,note)}
 }
 window.addEventListener('resize',layoutAll);
 function render(){
  ensureLayer();
  if(!loaded)void load();
  draw();
 }

 // ---- notes ----
 // A new note sits under «مهامي» in the same column (cascading while that spot is taken), or near the start edge.
 function newSpot(){
  // A new note starts beside the sports card, whose rail holds the note button: above it when the card sits in the
  // lower half of Home, below it otherwise. Without the card (hidden or not drawn) it falls back to the old spot.
  const page=pageSize(),root=layer.getBoundingClientRect(),card=$('homeSports'),size={width:KN.NOTE_WIDTH,height:120};
  let start=Math.round(page.width*0.04),top=Math.round(page.height*0.55);
  const r=card&&!card.hidden&&card.offsetParent?card.getBoundingClientRect():null;
  if(r&&r.width&&r.height){
   start=Math.round(rtl()?root.right-r.right:r.left-root.left);
   top=Math.round((r.top+r.height/2-root.top>page.height/2)?r.top-root.top-size.height-18:r.bottom-root.top+18);
   start=Math.max(8,Math.min(start,page.width-size.width-8));top=Math.max(8,Math.min(top,page.height-size.height-8));
  }
  const taken=(s,t2)=>notes.some(n=>{const p=KN.place(n,page,size);return Math.abs(p.start-s)<12&&Math.abs(p.top-t2)<12});
  for(let i=0;i<12&&taken(start,top);i++){start+=26;top+=26}
  return KN.toFraction(start,top,page,size);
 }
 async function add(){
  closeMenu();
  if(!homeActive()){await Promise.resolve(api.home?.()).catch(()=>{});await Promise.resolve(typeof refresh==='function'?refresh():null).catch(()=>{})}
  if(!loaded)await load();
  if(!loaded)return null;
  if(notes.length>=KN.LIMITS.notes){notice('knLimit');return null}
  const p=prefs();
  if(!p.visible){p.visible=true;save()}
  ensureLayer();layer.hidden=false;
  const note=KN.createNote({...newSpot(),color:p.color});
  notes.push(note);draw();
  void persist();
  layer.querySelector('[data-kn-id="'+note.id+'"] .kn-text')?.focus();
  return note.id;
 }
 async function removeNote(note){
  const index=notes.indexOf(note);if(index<0)return;
  if(!await writeNotes(new Set([note])))return;
  const restore=()=>{if(findNote(note.id))return;notes.splice(Math.min(index,notes.length),0,note);draw();void persist()};
  notice('knDeleted',{label:'knUndo',run:restore});
 }
 async function askDelete(note){
  if(prefs().askDelete){
   const yes=await kinanConfirm(t('knDeleteAsk'),{detail:t('knDeleteAskDetail'),confirmLabel:'knDelete'});
   if(!yes)return;
  }
  removeNote(note);
 }
 function cancelRemoval(itemId){clearTimeout(removeTimers.get(itemId));removeTimers.delete(itemId)}
 // Checking a task strikes it through; with «remove a task once checked» on it leaves the note two seconds later.
 // «تراجع» un-checks it (and puts it back when it already left). The last open task asks what to do with the note.
 async function setDone(note,item,done){
  item.done=done;cancelRemoval(item.id);
  const el=layer.querySelector('[data-kn-item="'+item.id+'"]');
  if(el){el.classList.toggle('done',done);const box=el.querySelector('.kn-check');if(box)box.checked=done}
  void persist();
  if(!done)return;
  if(note.items.length&&KN.openItems(note)===0){await allDone(note);return}
  const index=note.items.indexOf(item);
  if(prefs().removeChecked)removeTimers.set(item.id,setTimeout(()=>{
   removeTimers.delete(item.id);
   const i=note.items.indexOf(item);if(i<0||!item.done)return;
   note.items.splice(i,1);redrawNote(note);void persist();
  },REMOVE_AFTER));
  notice('knTaskDone',{label:'knUndo',run:()=>{
   cancelRemoval(item.id);item.done=false;
   if(!note.items.includes(item))note.items.splice(Math.min(index,note.items.length),0,item);
   if(findNote(note.id))redrawNote(note);void persist();
  }});
 }
 // The first paragraph's own tick (shown once the note has tasks): it strikes the paragraph through and, like the last task, asks what to do when nothing is left open.
 async function setHeadDone(note,done){
  note.textDone=done;
  layer.querySelector('[data-kn-id="'+note.id+'"] .kn-text')?.classList.toggle('kn-heading-done',done);
  void persist();
  if(done&&note.items.length&&KN.openItems(note)===0)await allDone(note,true);
 }
 async function allDone(note,viaHead=false){
  const keep=!(await kinanConfirm(t('knAllDone'),{detail:t('knAllDoneDetail'),confirmLabel:'knDelete',cancelLabel:'knKeepEmpty'}));
  if(!findNote(note.id))return;
  if(!keep){removeNote(note);return}
  // Kept: the finished tasks leave and the note stays, empty of tasks, to be written in later.
  const before=note.items.slice(),headDone=note.textDone;
  for(const item of before)cancelRemoval(item.id);
  note.items=note.items.filter(item=>!item.done);
  if(!note.items.length)note.textDone=false;
  redrawNote(note);void persist();
  notice('knTaskDone',{label:'knUndo',run:()=>{
   if(!findNote(note.id))return;
   note.items=before.map((item,i)=>i===before.length-1&&!viaHead?{...item,done:false}:item);
   note.textDone=viaHead?false:headDone;
   redrawNote(note);void persist();
  }});
 }
 function redrawNote(note){if(layer&&!layer.hidden)drawNote(note)}
 function addItem(note,after=null){
  if(note.items.length>=KN.LIMITS.items)return;
  const item={id:KN.newId(),text:'',done:false};
  const at=after?note.items.indexOf(after)+1:note.items.length;
  note.items.splice(at,0,item);
  const el=drawNote(note);scheduleSave();
  focusEnd(el.querySelector('[data-kn-item="'+item.id+'"] .kn-txt'));
 }
 function focusEnd(node){
  if(!node)return;node.focus();
  const range=document.createRange();range.selectNodeContents(node);range.collapse(false);
  const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
 }
 const noteOf=target=>findNote(target.closest?.('[data-kn-id]')?.dataset.knId);
 const itemOf=(note,target)=>note?.items.find(i=>i.id===target.closest?.('[data-kn-item]')?.dataset.knItem)||null;

 // ---- events ----
 function onInput(e){
  const note=noteOf(e.target);if(!note)return;
  if(e.target.matches('[data-kn-text]')){note.text=KN.cleanText(e.target.value,KN.LIMITS.text);e.target.dir=textDir(note.text);autosize(e.target);scheduleSave();return}
  if(e.target.matches('.kn-txt')){const item=itemOf(note,e.target);if(item){item.text=KN.cleanText(e.target.textContent.replace(/\n/g,' '),KN.LIMITS.item);scheduleSave()}}
 }
 function onChange(e){
  if(!e.target.matches('.kn-check'))return;
  const note=noteOf(e.target);
  if(e.target.matches('[data-kn-head-check]')){if(note)void setHeadDone(note,e.target.checked);return}
  const item=itemOf(note,e.target);if(item)void setDone(note,item,e.target.checked);
 }
 function onClick(e){
  const note=noteOf(e.target);if(!note)return;
  const pick=e.target.closest('[data-kn-color-pick]');
  if(pick){note.color=pick.dataset.knColorPick;const el=pick.closest('.kn-note');el.style.setProperty('--kn-c',KN.SWATCH[note.color]);
   el.querySelectorAll('.kn-dot').forEach(d=>d.setAttribute('aria-pressed',String(d===pick)));void persist();return}
  if(e.target.closest('[data-kn-delete]')){void askDelete(note);return}
  if(e.target.closest('[data-kn-add-item]')){addItem(note);return}
 }
 function onKeyDown(e){
  if(!e.target.matches?.('.kn-txt'))return;
  const note=noteOf(e.target),item=itemOf(note,e.target);if(!item)return;
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();addItem(note,item);return}
  if(e.key==='Backspace'&&!e.target.textContent){
   e.preventDefault();
   const i=note.items.indexOf(item);note.items.splice(i,1);cancelRemoval(item.id);
   const el=drawNote(note);scheduleSave();
   const prev=note.items[i-1];
   if(prev)focusEnd(el.querySelector('[data-kn-item="'+prev.id+'"] .kn-txt'));else el.querySelector('.kn-text')?.focus();
  }
 }
 // Dragging by the top bar (not its buttons). The note follows the pointer inside the page, comes to the front,
 // and its place is saved as fractions when it is let go.
 function onPointerDown(e){
  if(e.button!==0)return;
  const bar=e.target.closest('[data-kn-drag]');if(!bar||e.target.closest('button'))return;
  const el=bar.closest('.kn-note'),note=findNote(el?.dataset.knId);if(!note)return;
  e.preventDefault();
  const root=layer.getBoundingClientRect(),r=el.getBoundingClientRect();
  drag={note,el,pointer:e.pointerId,x:e.clientX,y:e.clientY,start:rtl()?root.right-r.right:r.left-root.left,top:r.top-root.top,moved:false};
  el.classList.add('kn-dragging');layer.append(el);
  notes.splice(notes.indexOf(note),1);notes.push(note);
  bar.setPointerCapture?.(e.pointerId);
  bar.addEventListener('pointermove',onPointerMove);
  bar.addEventListener('pointerup',onPointerUp,{once:true});
  bar.addEventListener('pointercancel',onPointerUp,{once:true});
 }
 function dragPlace(d,e){
  const page=pageSize(),w=d.el.offsetWidth,h=d.el.offsetHeight;
  const dx=(e.clientX-d.x)*(rtl()?-1:1),dy=e.clientY-d.y;
  return{start:Math.min(Math.max(0,page.width-w),Math.max(0,d.start+dx)),top:Math.min(Math.max(0,page.height-h),Math.max(0,d.top+dy)),page,w,h};
 }
 function onPointerMove(e){
  if(!drag||e.pointerId!==drag.pointer)return;
  const p=dragPlace(drag,e);drag.moved=true;
  drag.el.style.insetInlineStart=p.start+'px';drag.el.style.top=p.top+'px';
 }
 function onPointerUp(e){
  const bar=e.currentTarget;bar.removeEventListener('pointermove',onPointerMove);
  if(!drag)return;
  const d=drag;drag=null;d.el.classList.remove('kn-dragging');
  const p=dragPlace(d,e);
  Object.assign(d.note,KN.toFraction(p.start,p.top,p.page,{width:p.w,height:p.h}));
  position(d.el,d.note);void persist();
 }

 // ---- the floating button and its menu ----
 function closeMenu(){if(menu&&!menu.hidden){menu.hidden=true;$('homeNotesFloating')?.classList.remove('kn-active')}}
 function openMenu(anchor){
  if(!menu){
   menu=document.createElement('div');menu.id='stickyNotesMenu';menu.className='kn-menu';menu.setAttribute('role','menu');menu.hidden=true;
   document.body.append(menu);
   menu.addEventListener('click',e=>{const b=e.target.closest('[data-kn-menu]');if(!b)return;e.stopPropagation();const which=b.dataset.knMenu;closeMenu();
    if(which==='new')void add();else if(which==='settings')kex.openSettings('stickyNotes')});
  }
  hideMenu();
  const key=shortcutText('stickyNote');
  menu.innerHTML='<div class="kx-menu-section">'+
   '<button type="button" role="menuitem" data-kn-menu="new"><span class="kx-menu-icon">'+KinanIcons.svg('sticky-note')+'</span><span class="kx-menu-label">'+esc(t('knNew'))+'</span><kbd dir="ltr">'+esc(key||'')+'</kbd></button>'+
   '<button type="button" role="menuitem" data-kn-menu="settings"><span class="kx-menu-icon">'+KinanIcons.svg('settings')+'</span><span class="kx-menu-label">'+esc(t('knSettings'))+'</span><kbd></kbd></button></div>';
  menu.hidden=false;anchor?.classList.add('kn-active');
  const r=anchor.getBoundingClientRect(),m=menu.getBoundingClientRect();
  // Beside the rail button, opening toward the end side (left in Arabic, right in English), top-aligned with it and
  // kept inside the window.
  menu.style.top=Math.max(8,Math.min(r.top,innerHeight-m.height-8))+'px';
  // It flips to the other side of the button when the preferred side has no room. The old clamp pushed it back over
  // its own button (down to x=8), covering the button and the Hark and Customize buttons beside it.
  if(rtl()){
   const left=r.left-8-m.width;
   menu.style.left=(left>=8?left:Math.min(innerWidth-m.width-8,r.right+8))+'px';
  }else{
   const left=r.right+8;
   menu.style.left=(left+m.width<=innerWidth-8?left:Math.max(8,r.left-8-m.width))+'px';
  }
  menu.style.right='auto';
  menu.querySelector('button')?.focus({preventScroll:true});
 }
 document.addEventListener('pointerdown',e=>{if(menu&&!menu.hidden&&!e.target.closest('#stickyNotesMenu,#homeNotesFloating'))closeMenu()},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu&&!menu.hidden){e.preventDefault();closeMenu();$('homeNotesFloating')?.focus()}});
 {
  const button=$('homeNotesFloating');
  if(button){
   button.addEventListener('click',()=>{closeMenu();void add()});
   button.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();menu&&!menu.hidden?closeMenu():openMenu(button)});
  }
 }

 // ---- settings (Settings → الملاحظات اللاصقة, and «shown» in the appearance window's Home elements) ----
 document.addEventListener('change',e=>{
  const key=e.target.dataset?.knPref;if(!key)return;
  e.stopPropagation();
  const p=prefs();p[key]=e.target.checked===true;save();
  document.querySelectorAll('[data-kn-pref="'+key+'"]').forEach(x=>{if(x!==e.target)x.checked=p[key]});
  // «Shown» is one preference for the Add-ons card, Home elements and the notes page of the appearance window.
  if(key==='visible'&&p.visible&&!loaded)void load();
  if(homeActive())draw();
 },true);
 document.addEventListener('click',async e=>{
  const color=e.target.closest('[data-kn-default-color]'),size=e.target.closest('[data-kn-font]'),action=e.target.closest('[data-kn-action]');
  if(!color&&!size&&!action)return;
  e.preventDefault();e.stopPropagation();
  const p=prefs();
  if(color){
   p.color=KN.COLORS.includes(color.dataset.knDefaultColor)?color.dataset.knDefaultColor:p.color;save();
   color.parentElement.querySelectorAll('[data-kn-default-color]').forEach(b=>{const on=b===color;b.setAttribute('aria-pressed',String(on));b.innerHTML=on?CHECK:''});
   return;
  }
  if(size){
   p.fontSize=KN.FONT_SIZES.includes(size.dataset.knFont)?size.dataset.knFont:p.fontSize;save();
   size.parentElement.querySelectorAll('[data-kn-font]').forEach(b=>{b.classList.toggle('selected',b===size);b.setAttribute('aria-checked',String(b===size))});
   if(layer)layer.dataset.knSize=p.fontSize;
   return;
  }
  if(action.dataset.knAction==='delete-all'){
   if(!loaded)await load();
   if(!loaded)return;
   if(!notes.length){notice('knNoNotes');return}
   const yes=await kinanConfirm(t('knDeleteAllAsk'),{detail:t('knDeleteAllNote'),confirmLabel:'knDeleteAll'});
   if(!yes)return;
   const ok=await writeNotes(new Set(notes));
   if(ok)notice('knDeleteAllDone');
  }
 },true);

 return Object.freeze({render,add,openMenu,closeMenu,load,
  // For checks and screenshots: the notes this window holds, as saved.
  snapshot:()=>KN.normalizeNotes(notes)});
})();
window.KINAN_NOTES_UI=KINAN_NOTES_UI;
if(homeActive())KINAN_NOTES_UI.render();
