// Spatial canvas «اللوح المكاني».
// Every open tab is a card on an endless board: pan, zoom, fit, a minimap; cards move, resize, snap and multi-select;
// frames are the window's tab groups (both ways); several boards, saved in the profile (electron/canvas-ipc.js);
// undo/redo; menus; full keyboard. The board covers the window while it is open (the shell is raised above the page
// through overlay() in app.js). x is kept from the reading start, so the board mirrors between Arabic and English.
(function(){
'use strict';
if(typeof api==='undefined'||typeof api.canvasState!=='function')return;
const tr=(key,vars)=>{let s=typeof t==='function'?t(key):key;if(vars)for(const [k,v] of Object.entries(vars))s=s.split('{'+k+'}').join(String(v));return s};
const reduced=()=>(typeof pref!=='undefined'&&!!pref?.reducedMotion)||!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const rtl=()=>document.documentElement.dir!=='ltr';
const GRID=20,SNAP=8,CARD={w:280,h:200},GAP=40,PRESET_KEY={work:'cvBoardWork',study:'cvBoardStudy',shop:'cvBoardShop'};
const COLORS=['grey','blue','red','yellow','green','pink','purple','cyan','orange'];
const make=(tag,cls,attrs={})=>{const el=document.createElement(tag);if(cls)el.className=cls;for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);return el};
const icon=name=>typeof KinanIcons!=='undefined'&&KinanIcons.has?.(name)?KinanIcons.el(name):document.createTextNode('');
const clone=v=>JSON.parse(JSON.stringify(v));
const tabsNow=()=>(typeof browser!=='undefined'&&Array.isArray(browser.tabs)?browser.tabs:[]);
// Free items besides cards and frames: kind letter → board list (refs n:, l:, t:, i:).
const FREE={n:'notes',l:'links',t:'texts',i:'images'};
const freeItems=b=>Object.values(FREE).flatMap(k=>b[k]||[]);
const groupsNow=()=>(typeof browser!=='undefined'&&Array.isArray(browser.groups)?browser.groups:[]);

let root=null,world=null,viewport=null,band=null,mini=null,menu=null,status=null,opener=null,findWrap=null,findInput=null,findCount=null,live=null;
let data=null,priv=false,pics={},open=false,undo=[],redo=[],sel=new Set(),saveTimer=0,keyOf=new Map(),rev=0;
let findText='',findHits=[],findAt=-1,picBusy=false,picTimer=0,paintFrame=0;
// Tab groups this window has had while the board was drawn, and every window's groups when the board was last opened.
const seenGroups=new Set();let otherGroups=null;
const views=new Map(); // board id → {x,y,z}
const board=()=>data.boards.find(b=>b.id===data.active)||data.boards[0];
const view=()=>{const b=board();if(!views.has(b.id))views.set(b.id,{x:0,y:0,z:1});return views.get(b.id)};
const boardName=b=>b.name||(b.preset?tr(PRESET_KEY[b.preset]):tr('cvBoardUntitled',{n:data.boards.indexOf(b)+1}));

// Card keys: the tab's stable canvasKey (kept across restarts). A tab without one (an older session) falls back to
// its address, with #2, #3 … for a second tab on one address. Each card also remembers its address (u), so a tab
// that comes back with a new key (reopened by address, a restore that lost the key) picks its old card up again.
function keyTabs(){
  keyOf=new Map();const used=new Map();
  for(const tab of tabsNow()){
    if(/^k[0-9a-f]{12}$/.test(tab.canvasKey||'')){keyOf.set(tab.canvasKey,tab);continue}
    const base=String(tab.url||'').slice(0,2000)||'tab:'+tab.id;const n=(used.get(base)||0)+1;used.set(base,n);keyOf.set(n>1?base+'#'+n:base,tab);
  }
}
const addrOf=(key,r)=>r?.u||(/^k[0-9a-f]{12}$/.test(key)?'':key.replace(/#\d+$/,''));
// Cards of tabs that are not open right now stay saved (hidden), so a tab restored later finds its place; a tab
// with no card takes over the first such card on its address. The hidden ones are dropped oldest-first past MAX.
function adopt(b){
  const MAX=300,orphans=Object.keys(b.cards).filter(k=>!keyOf.has(k));
  for(const [k,tab] of keyOf){
    if(b.cards[k]){if(tab.url)b.cards[k].u=String(tab.url).slice(0,2000);continue}
    const i=orphans.findIndex(o=>addrOf(o,b.cards[o])===tab.url);if(i<0)continue;
    b.cards[k]={...b.cards[orphans[i]],u:String(tab.url).slice(0,2000)};delete b.cards[orphans[i]];renameRef(b,'c:'+orphans[i],'c:'+k);orphans.splice(i,1);
  }
  const extra=Object.keys(b.cards).length-MAX;for(const k of orphans.slice(0,Math.max(0,extra))){delete b.cards[k];dropArrows(b,'c:'+k)}
}
const tabOf=key=>keyOf.get(key)||null;
// The cards of open tabs only (hidden cards of closed tabs never count for layout, fit, the minimap or snapping).
const liveCards=b=>Object.fromEntries(Object.entries(b.cards).filter(([k])=>keyOf.has(k)));
function placeNew(){
  const b=board(),placed=new Set(data.boards.flatMap(x=>Object.keys(x.cards)));
  const free=[...keyOf.keys()].filter(k=>!placed.has(k));if(!free.length)return;
  const rects=Object.values(liveCards(b));let y=rects.length?Math.max(...rects.map(r=>r.y+r.h))+GAP:0;
  const cols=Math.max(1,Math.min(5,Math.ceil(Math.sqrt(free.length))));
  free.forEach((k,i)=>{b.cards[k]={x:(i%cols)*(CARD.w+GAP),y:y+Math.floor(i/cols)*(CARD.h+GAP+20),w:CARD.w,h:CARD.h}});
}
// Groups ↔ frames: a tab group with cards on this board gets a frame around them. Deleting a group removes its frame
// completely (it used to stay behind as an empty frame titled «مجموعة جديدة» / "New group"). A group is gone when this
// window had it and no longer does, or when no window has it (otherGroups: every window's groups, from canvas-state).
// A frame of a group that lives in another window is left alone (the boards are shared, the groups are per window).
// A frame without a group is kept only while it holds an open tab's card, which also drops the empty frames older
// versions left behind. Returns true when a frame was removed, so the board is saved without it.
function syncFrames(){
  const b=board(),groups=groupsNow(),here=new Set(groups.map(g=>g.id)),live=Object.values(liveCards(b)),before=b.frames.length;
  for(const id of here)seenGroups.add(id);
  b.frames=b.frames.filter(f=>{
    if(f.groupId&&here.has(f.groupId)){const g=groups.find(x=>x.id===f.groupId);f.name=g.name||'';f.color=g.color||f.color;return true}
    if(!f.groupId)return live.some(r=>inside(r,f));
    return !(seenGroups.has(f.groupId)||(otherGroups&&!otherGroups.has(f.groupId)));
  });
  for(const s of [...sel])if(s.startsWith('f:')&&!b.frames.some(f=>'f:'+f.id===s))sel.delete(s);
  // An ungrouped frame stays gone until its group has left both the tabs and the group list (the two can update
  // in separate state pushes, which briefly showed the frame again).
  for(const id of [...gone])if(!tabsNow().some(x=>x.groupId===id)&&!groups.some(g=>g.id===id))gone.delete(id);
  for(const g of groups){
    if(gone.has(g.id)||b.frames.some(f=>f.groupId===g.id))continue;
    const keys=Object.keys(b.cards).filter(k=>tabOf(k)?.groupId===g.id);if(!keys.length)continue;
    b.frames.push({id:'f'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),groupId:g.id,name:g.name||'',color:g.color||'blue',...around(keys.map(k=>b.cards[k]))});
  }
  return b.frames.length<before;
}
function around(rects,pad=30){
  const x=Math.min(...rects.map(r=>r.x))-pad,y=Math.min(...rects.map(r=>r.y))-pad-30;
  return{x,y,w:Math.max(...rects.map(r=>r.x+r.w))+pad-x,h:Math.max(...rects.map(r=>r.y+r.h))+pad-y};
}
const inside=(r,f)=>{const cx=r.x+r.w/2,cy=r.y+r.h/2;return cx>f.x&&cx<f.x+f.w&&cy>f.y&&cy<f.y+f.h};

// Board ↔ screen. Logical x runs from the reading start; on screen it runs left to right.
const physX=(x,w)=>rtl()?-x-w:x;
function toWorld(cx,cy){const v=view(),r=viewport.getBoundingClientRect(),px=(cx-r.left-v.x)/v.z,py=(cy-r.top-v.y)/v.z;return{x:rtl()?-px:px,y:py}}
function applyView(animate=false){
  const v=view();world.style.transition=animate&&!reduced()?'':'none';
  // On whole device pixels, so the pictures and words on the cards are not drawn across half pixels.
  const dp=window.devicePixelRatio||1,snap=n=>Math.round(n*dp)/dp;
  world.style.transform='translate('+snap(v.x)+'px,'+snap(v.y)+'px) scale('+v.z+')';
  root.querySelector('.cv-zoom-level').textContent=Math.round(v.z*100)+'%';drawMini();
  if(open)schedulePics();
}
function bounds(){
  const b=board(),rects=[...Object.values(liveCards(b)),...b.frames,...freeItems(b)];
  if(!rects.length)return{x:0,y:0,w:CARD.w,h:CARD.h};
  const px=rects.map(r=>physX(r.x,r.w)),x=Math.min(...px),y=Math.min(...rects.map(r=>r.y));
  return{x,y,w:Math.max(...rects.map((r,i)=>px[i]+r.w))-x,h:Math.max(...rects.map(r=>r.y+r.h))-y};
}
function fit(animate=true){
  const r=viewport.getBoundingClientRect(),bb=bounds(),pad=60,v=view();
  v.z=Math.max(.15,Math.min(1.2,Math.min((r.width-pad*2)/bb.w,(r.height-pad*2)/bb.h)));
  v.x=(r.width-bb.w*v.z)/2-bb.x*v.z;v.y=(r.height-bb.h*v.z)/2-bb.y*v.z;applyView(animate);
}
function zoomAt(factor,cx,cy){
  const v=view(),r=viewport.getBoundingClientRect(),z=Math.max(.1,Math.min(3,v.z*factor));
  const ox=(cx??r.left+r.width/2)-r.left,oy=(cy??r.top+r.height/2)-r.top;
  v.x=ox-(ox-v.x)*(z/v.z);v.y=oy-(oy-v.y)*(z/v.z);v.z=z;applyView();
}
// History: every board edit pushes the boards as they were. Picture data is kept once in a pool and the snapshots
// hold only its id, so sixty steps of boards with image clips stay small instead of copying every data URL again.
const mediaPool=new Map(),mediaIds=new Map();
let mediaSeq=0;
function pooled(v){
  const out=clone(v);
  for(const b of out.boards||[])for(const m of b.images||[]){const src=m.src;if(!src)continue;
    let id=mediaIds.get(src);if(!id){id='p'+(++mediaSeq);mediaIds.set(src,id);mediaPool.set(id,src)}m.src=id}
  return out;
}
function unpooled(v){
  for(const b of v.boards||[])for(const m of b.images||[]){if(typeof m.src==='string'&&mediaPool.has(m.src))m.src=mediaPool.get(m.src)}
  return v;
}
function remember(){undo.push(pooled(data));if(undo.length>60)undo.shift();redo=[];if(!undo.length&&!redo.length){mediaPool.clear();mediaIds.clear()}}
function step(back){
  const from=back?undo:redo,to=back?redo:undo;
  if(!from.length){if(typeof notice==='function')notice('cvNothingUndo');return}
  to.push(pooled(data));data=unpooled(from.pop());sel.clear();render();save();
}
// `rev` grows on every save; a window that saves over a newer board is told instead of replacing it silently.
function save(){
  clearTimeout(saveTimer);status.textContent=priv?tr('cvPrivate'):'';
  if(priv)return;
  const mine=rev;
  saveTimer=setTimeout(()=>{api.canvasSave(data,mine).catch(()=>null).then(r=>{
    if(r?.ok){if(Number.isInteger(r.rev))rev=r.rev;status.textContent=tr('cvSaved')}
    else if(r?.error==='conflict'){if(Number.isInteger(r.rev))rev=r.rev;status.textContent=tr('cvConflict')}
    else status.textContent=tr('cvSaveFailed');
  })},400);
}
const groupTabs=(payload)=>api.canvasGroup(payload).catch(()=>({ok:false}));

// ---- drawing -------------------------------------------------------------------------------------------------
function build(){
  root=make('div','kinan-canvas',{id:'kinanCanvas',role:'dialog','aria-modal':'true'});root.hidden=true;
  const bar=make('header','cv-bar');
  const exit=make('button','cv-btn cv-exit',{type:'button','data-cv':'exit'});
  const boards=make('div','cv-boards',{role:'tablist'});
  const tools=make('div','cv-tools');
  // Find on the board: a small bar beside the boards that dims what does not match and flies to the hits.
  findWrap=make('div','cv-find');findWrap.hidden=true;
  findInput=make('input','cv-find-input',{type:'search',autocomplete:'off',spellcheck:'false'});
  findCount=make('span','cv-find-count',{'aria-live':'polite'});
  const findClose=make('button','cv-btn cv-find-close',{type:'button','data-cv':'findClose'});findClose.append(icon('close'));
  findWrap.append(findInput,findCount,findClose);
  for(const [name,ico] of [['find','search'],['export','download'],['image','screenshot'],['text','edit'],['note','sticky-note'],['undo','reset'],['redo','repeat'],['zoomOut','minus'],['zoomLevel',''],['zoomIn','plus'],['fit','fullscreen']]){
    if(name==='zoomLevel'){tools.append(make('span','cv-zoom-level',{'aria-live':'polite'}));continue}
    const b=make('button','cv-btn',{type:'button','data-cv':name});b.append(icon(ico));tools.append(b);
  }
  status=make('span','cv-status',{'aria-live':'polite'});
  live=make('span','cv-live',{'aria-live':'polite','aria-atomic':'true'});
  bar.append(exit,boards,findWrap,status,tools,live);
  viewport=make('div','cv-viewport',{tabindex:'-1'});world=make('div','cv-world');band=make('div','cv-band');band.hidden=true;
  viewport.append(world,band);
  mini=make('div','cv-minimap',{role:'img'});
  menu=make('div','cv-menu',{role:'menu','data-km-hl':'.cv-menu-item'});menu.hidden=true;
  // UI audit B6: the board covers the toolbar, so the canvas button is drawn again in the board's bar (same icon and
  // name, pressed): a second press there closes the canvas, as the button promises (placeOpener, on open and resize).
  opener=make('button','cv-opener',{type:'button','aria-pressed':'true'});opener.hidden=true;opener.addEventListener('click',()=>leave());
  tools.append(opener);root.append(bar,viewport,mini,menu);document.body.append(root);
  bar.addEventListener('click',onBar);
  viewport.addEventListener('pointerdown',onDown);
  viewport.addEventListener('wheel',onWheel,{passive:false});
  viewport.addEventListener('dblclick',onDouble);
  // A frame's fold button works by click, so the keyboard (Enter on the button) reaches it too.
  viewport.addEventListener('click',e=>{const fold=e.target.closest?.('[data-fold]');if(fold){e.preventDefault();e.stopPropagation();toggleFold(fold.dataset.fold)}});
  viewport.addEventListener('dragover',onDragOver);viewport.addEventListener('dragleave',()=>viewport.classList.remove('cv-drop'));viewport.addEventListener('drop',onDrop);
  root.addEventListener('contextmenu',onMenu);
  root.addEventListener('keydown',onKey);
  // Ctrl+V with a picture on the clipboard adds it as an image clip (text being edited pastes as usual).
  root.addEventListener('paste',e=>{if(e.target.isContentEditable)return;const files=[...(e.clipboardData?.items||[])].filter(i=>i.kind==='file').map(i=>i.getAsFile()).filter(Boolean);
    const list=imageFiles({files});if(!list.length)return;e.preventDefault();void addImageFiles(list,null)});
  mini.addEventListener('pointerdown',onMini);
  findInput.addEventListener('input',()=>applyFind(false));
  findInput.addEventListener('keydown',e=>{
    if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(findHits.length){findAt=(findAt+(e.shiftKey?-1:1)+findHits.length)%findHits.length;showHit()}}
    else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeFind()}
  });
  document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target))menu.hidden=true},true);
}
function labels(){
  const set=(el,key)=>{el.dataset.kTip=tr(key);el.setAttribute('aria-label',tr(key))};
  const exit=root.querySelector('[data-cv="exit"]');set(exit,'cvExit');exit.replaceChildren(icon(rtl()?'arrow-right':'arrow-left'));
  for(const [name,key] of [['find','cvFind'],['findClose','cvFindClose'],['export','cvExport'],['image','cvImage'],['text','cvText'],['note','cvNote'],['undo','cvUndo'],['redo','cvRedo'],['zoomOut','cvZoomOut'],['zoomIn','cvZoomIn'],['fit','cvFit']])set(root.querySelector('[data-cv="'+name+'"]'),key);
  findInput.placeholder=tr('cvFindPlaceholder');findInput.setAttribute('aria-label',tr('cvFind'));
  root.setAttribute('aria-label',tr('canvasTitle'));mini.setAttribute('aria-label',tr('cvMinimap'));
}
function renderBoards(){
  const list=root.querySelector('.cv-boards');list.replaceChildren();
  for(const b of data.boards){
    const chip=make('button','cv-board'+(b.id===data.active?' current':''),{type:'button',role:'tab','data-board':b.id,'aria-selected':String(b.id===data.active)});
    chip.textContent=boardName(b);list.append(chip);
  }
  const add=make('button','cv-btn cv-board-add',{type:'button','data-cv':'addBoard','data-k-tip':tr('cvBoardNew'),'aria-label':tr('cvBoardNew')});add.append(icon('plus'));list.append(add);
}
function render(){
  if(!root)return;
  // A redraw replaces the focused element; without it back, Esc and Ctrl+Z stop reaching the board.
  const held=root.contains(document.activeElement)?document.activeElement:null,heldItem=held?.closest('[data-item]')?.dataset.item,heldBoard=held?.dataset.board;
  keyTabs();for(const x of data.boards)adopt(x);const b=board();
  placeNew();const dropped=syncFrames();labels();renderBoards();
  world.replaceChildren();
  for(const f of b.frames){
    const el=make('div','cv-frame tab-group-'+(COLORS.includes(f.color)?f.color:'blue')+(sel.has('f:'+f.id)?' selected':'')+(f.collapsed?' collapsed':''),{'data-frame':f.id,'data-item':'f:'+f.id,tabindex:'0',role:'group','aria-label':f.name||tr('cvNewGroup')});
    place(el,f);const title=make('span','cv-frame-title',{dir:'auto'});
    // A folded frame is a pile: its name and how many cards it holds, nothing drawn, nothing lost.
    const held=Object.values(liveCards(b)).filter(r=>inside(r,f)).length;
    title.textContent=(f.name||tr('cvNewGroup'))+(f.collapsed?' · '+tr('cvFoldCount',{n:held}):'');
    const fold=make('button','cv-fold'+(f.collapsed?'':' cv-fold-up'),{type:'button','data-fold':f.id,'aria-label':tr(f.collapsed?'cvUnfold':'cvFold'),'data-k-tip':tr(f.collapsed?'cvUnfold':'cvFold')});fold.append(icon('chevron-down'));
    el.append(fold,title,make('span','cv-resize',{'aria-hidden':'true'}));world.append(el);
  }
  for(const [k,r] of Object.entries(b.cards)){
    const tab=tabOf(k);if(!tab)continue;
    if(b.frames.some(f=>f.collapsed&&inside(r,f)))continue;
    const el=make('div','cv-card'+(sel.has('c:'+k)?' selected':'')+(tab.id===browser.activeId?' current':'')+(tab.sleeping?' asleep':''),{'data-card':k,'data-item':'c:'+k,tabindex:'0',role:'button'});
    el.setAttribute('aria-label',tr('cvCardLabel',{t:tab.title||tab.url||''}));place(el,r);
    const head=make('div','cv-card-head'),fav=make('span','cv-fav',{'aria-hidden':'true'});
    if(/^data:image\//i.test(tab.favicon||'')){const img=make('img','',{alt:''});img.src=tab.favicon;fav.append(img)}else fav.append(icon('globe'));
    const title=make('span','cv-card-title',{dir:'auto'});title.textContent=tab.title||tab.url||'';head.append(fav,title);
    const body=make('div','cv-card-body');
    // The picture is attached later only for the cards near the viewport (paintPictures): a board with a hundred
    // cards does not decode a hundred screenshots at once.
    const img=make('img','cv-pic',{alt:'',draggable:'false'});body.append(img);
    if(!pics[tab.id])img.dataset.waiting='1';
    if(tab.sleeping){const badge=make('span','cv-badge');badge.append(icon('snooze'),make('span'));badge.lastChild.textContent=tr('cvAsleep');body.append(badge)}
    el.append(head,body,make('span','cv-resize',{'aria-hidden':'true'}),dot());world.append(el);
  }
  for(const n of b.notes||[]){
    const el=make('div','cv-note tab-group-'+(COLORS.includes(n.color)?n.color:'yellow')+(sel.has('n:'+n.id)?' selected':''),{'data-item':'n:'+n.id,tabindex:'0',role:'note'});
    el.setAttribute('aria-label',tr('cvNoteLabel',{t:n.text||''}));place(el,n);
    const text=make('div','cv-note-text',{dir:'auto','data-ph':tr('cvNotePlaceholder')});text.textContent=n.text||'';
    el.append(text,make('span','cv-resize',{'aria-hidden':'true'}),dot());world.append(el);
  }
  for(const l of b.links||[]){
    const el=make('div','cv-linkcard'+(sel.has('l:'+l.id)?' selected':''),{'data-item':'l:'+l.id,tabindex:'0',role:'button'});
    el.setAttribute('aria-label',tr('cvLinkLabel',{t:l.title||l.url}));place(el,l);
    const head=make('div','cv-card-head'),fav=make('span','cv-fav',{'aria-hidden':'true'});fav.append(icon('link'));
    const title=make('span','cv-card-title',{dir:'auto'});title.textContent=l.title||hostOf(l.url);head.append(fav,title);
    const body=make('div','cv-link-body'),host=make('span','cv-link-host',{dir:'ltr'}),url=make('span','cv-link-url',{dir:'ltr'});
    host.textContent=hostOf(l.url);url.textContent=l.url;body.append(host,url);
    el.append(head,body,make('span','cv-resize',{'aria-hidden':'true'}),dot());world.append(el);
  }
  for(const t of b.texts||[]){
    const el=make('div','cv-text'+(sel.has('t:'+t.id)?' selected':''),{'data-item':'t:'+t.id,tabindex:'0',role:'heading','aria-level':'2'});
    el.setAttribute('aria-label',tr('cvTextLabel',{t:t.text||''}));place(el,t);
    const text=make('div','cv-text-body',{dir:'auto','data-ph':tr('cvTextPlaceholder')});text.textContent=t.text||'';
    el.append(text,make('span','cv-resize',{'aria-hidden':'true'}),dot());world.append(el);
  }
  for(const m of b.images||[]){
    const el=make('figure','cv-clip'+(sel.has('i:'+m.id)?' selected':''),{'data-item':'i:'+m.id,tabindex:'0',role:'img'});
    el.setAttribute('aria-label',tr('cvImageLabel',{t:m.from||''}));place(el,m);
    const img=make('img','cv-clip-img',{alt:'',draggable:'false'});img.src=m.src;
    const cap=make('figcaption','cv-clip-cap');cap.append(icon('screenshot'),make('span','',{dir:'auto'}));cap.lastChild.textContent=tr('cvImageFrom',{s:m.from||''});
    el.append(img,cap,make('span','cv-resize',{'aria-hidden':'true'}),dot());world.append(el);
  }
  renderArrows();applyView();applyFind(true);
  if(dropped)save(); // a deleted group's frame is gone from the saved board too, not only from the screen
  if(held&&!held.isConnected)((heldItem&&elOf(heldItem))||(heldBoard&&root.querySelector('[data-board="'+CSS.escape(heldBoard)+'"]'))||viewport).focus({preventScroll:true});
  schedulePics();
}
// ---- pictures near the viewport -------------------------------------------------------------------------------
function visibleCards(){
  if(!world||!viewport||!data)return[];
  const v=view(),r=viewport.getBoundingClientRect(),out=[];
  const b=board();
  for(const [key,rect] of Object.entries(liveCards(b))){
    const tab=tabOf(key);if(!tab)continue;
    if(b.frames.some(f=>f.collapsed&&inside(rect,f)))continue;
    const left=physX(rect.x,rect.w)*v.z+v.x,top=rect.y*v.z+v.y,w=rect.w*v.z,h=rect.h*v.z;
    if(left<r.width+320&&left+w>-320&&top<r.height+320&&top+h>-320)out.push({key,tab,rect});
  }
  return out;
}
function paintPictures(){
  paintFrame=0;if(!open||!world)return;
  const near=new Set(visibleCards().map(x=>x.key));
  for(const el of world.querySelectorAll('.cv-card[data-card]')){
    const img=el.querySelector('.cv-pic');if(!img)continue;
    const tab=tabOf(el.dataset.card);
    if(near.has(el.dataset.card)&&tab&&pics[tab.id]){if(img.getAttribute('src')!==pics[tab.id])img.src=pics[tab.id];img.removeAttribute('data-waiting')}
    else if(img.hasAttribute('src')){img.removeAttribute('src');img.dataset.waiting='1'}
  }
}
const schedulePics=()=>{if(!paintFrame)paintFrame=requestAnimationFrame(paintPictures)};
// A card near the viewport with no picture yet asks for one; the request names those tabs only, so the capture
// does not walk every open page.
async function refreshPictures(force=false){
  if(picBusy||!open||!root||root.hidden)return;
  const list=visibleCards().filter(x=>force||!pics[x.tab.id]).slice(0,4);if(!list.length)return;
  picBusy=true;let changed=false;
  try{
    const shots=await api.canvasSnapshot({tabIds:list.map(x=>x.tab.id)}).catch(()=>null);
    if(shots)for(const {tab} of list)if(shots[tab.id]&&shots[tab.id]!==pics[tab.id]){pics[tab.id]=shots[tab.id];changed=true}
    if(changed)paintPictures();
  }finally{picBusy=false}
  // Only a real change asks for the next batch; a page that cannot be pictured is not retried in a loop.
  if(changed){clearTimeout(picTimer);picTimer=setTimeout(()=>void refreshPictures(),600)}
}
const announce=text=>{if(!live)return;live.textContent='';setTimeout(()=>{if(live)live.textContent=text},30)};
// ---- links dropped on the board -------------------------------------------------------------------------------
// board.links=[{id,x,y,w,h,url,title}]. Any link drag works: text/uri-list (a link dragged from a page, Quick Peek,
// another app), text/plain holding one web address, or text/x-kinan-link = JSON {url,title} for KINAN's own sources
// (Quick Peek can set it to carry the page title). Only http(s) addresses are kept.
const LINK={w:280,h:120};
const hostOf=u=>{try{return new URL(u).hostname.replace(/^www\./,'')}catch{return u}};
const webUrl=v=>{try{const u=new URL(String(v||'').trim());return /^https?:$/.test(u.protocol)&&u.href.length<=2000?u.href:''}catch{return ''}};
function linkFrom(dt){
  if(!dt)return null;
  try{const k=JSON.parse(dt.getData('text/x-kinan-link')||'null');const url=webUrl(k?.url);if(url)return{url,title:String(k.title||'').slice(0,300)}}catch{}
  // A tab dragged out of the browser's own strip: it lands as a link card that opens the same page.
  try{const t=JSON.parse(dt.getData('text/x-kinan-tab')||'null');const url=webUrl(t?.url);if(url)return{url,title:String(t.title||'').slice(0,300)}}catch{}
  const list=(dt.getData('text/uri-list')||'').split(/\r?\n/).map(x=>x.trim()).find(x=>x&&!x.startsWith('#'));
  const url=webUrl(list)||webUrl(dt.getData('text/plain'));if(!url)return null;
  let title='';const html=dt.getData('text/html');
  if(html){try{title=(new DOMParser().parseFromString(html,'text/html').body.textContent||'').trim().slice(0,300)}catch{}}
  return{url,title:title===url?'':title};
}
const canDrop=dt=>!!dt&&[...(dt.types||[])].some(t=>t==='text/uri-list'||t==='text/plain'||t==='text/x-kinan-link'||t==='text/x-kinan-tab'||t==='Files');
function onDragOver(e){
  if(!canDrop(e.dataTransfer))return;e.preventDefault();
  // A tab dragged from the strip allows only 'move'; a link or a file allows 'copy'.
  e.dataTransfer.dropEffect=[...(e.dataTransfer.types||[])].includes('text/x-kinan-tab')?'move':'copy';
  viewport.classList.add('cv-drop');
}
function onDrop(e){
  viewport.classList.remove('cv-drop');
  const files=imageFiles(e.dataTransfer);if(files.length){e.preventDefault();const at=toWorld(e.clientX,e.clientY);void addImageFiles(files,{x:at.x-IMAGE.w/2,y:at.y-IMAGE.h/2});return}
  const link=linkFrom(e.dataTransfer);if(!link)return;e.preventDefault();
  const at=toWorld(e.clientX,e.clientY);addLink(link,{x:at.x-LINK.w/2,y:at.y-LINK.h/2}); // centred on the drop point (x is logical, so this holds in both directions)
}
function addLink(link,at){
  const b=board();b.links=b.links||[];remember();
  const l={id:'l'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),x:Math.round(at.x/GRID)*GRID,y:Math.round(at.y/GRID)*GRID,...LINK,url:link.url,title:link.title||''};
  b.links.push(l);sel.clear();sel.add('l:'+l.id);render();save();status.textContent=tr('cvLinkAdded');return l;
}
function openLink(id){const l=(board().links||[]).find(x=>x.id===id);if(!l)return;leave();void api.newTab(l.url)}
// ---- sticky notes -------------------------------------------------------------------------------------------
// board.notes=[{id,x,y,w,h,color,text}]: text up to 2000 characters, colours from the tab group palette.
const NOTE={w:240,h:170},NOTE_COLORS=['yellow','pink','green','blue','purple'];
function addNote(at){
  const b=board();b.notes=b.notes||[];
  if(!at){const r=viewport.getBoundingClientRect();at=toWorld(r.left+r.width/2,r.top+r.height/2);at={x:at.x-NOTE.w/2,y:at.y-NOTE.h/2}}
  remember();const n={id:'n'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),x:Math.round(at.x/GRID)*GRID,y:Math.round(at.y/GRID)*GRID,...NOTE,color:NOTE_COLORS[b.notes.length%NOTE_COLORS.length],text:''};
  b.notes.push(n);sel.clear();sel.add('n:'+n.id);render();save();editNote(n.id,true);
}
function editNote(id,fresh=false){
  const n=(board().notes||[]).find(x=>x.id===id),el=elOf('n:'+id)?.querySelector('.cv-note-text');if(!n||!el)return;
  el.contentEditable='plaintext-only';el.focus();const range=document.createRange();range.selectNodeContents(el);range.collapse(false);getSelection().removeAllRanges();getSelection().addRange(range);
  const end=()=>{el.removeEventListener('keydown',key);el.removeEventListener('blur',end);el.contentEditable='false';
    // innerText keeps the line breaks the editor may store as <br>.
    const text=el.innerText.replace(/\n$/,'').replace(/[\u0000-\u0009\u000b-\u001f]/g,'').slice(0,2000);
    if(text!==n.text){if(!fresh)remember();n.text=text;save()}render();elOf('n:'+id)?.focus({preventScroll:true})};
  const key=e=>{if(e.key==='Escape'||(e.key==='Enter'&&(e.ctrlKey||e.metaKey))){e.preventDefault();e.stopPropagation();el.blur()}};
  el.addEventListener('keydown',key);el.addEventListener('blur',end);
}
function noteColor(id,color){const n=(board().notes||[]).find(x=>x.id===id);if(!n||n.color===color)return;remember();n.color=color;render();save()}
// ---- headings («نص» / Text) -----------------------------------------------------------------------------------
// board.texts=[{id,x,y,w,h,text}]: one line or a few in large type (≤300 characters); Enter or Esc ends editing.
const TEXT={w:380,h:100};
const newId=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
function centreAt(size){const r=viewport.getBoundingClientRect(),c=toWorld(r.left+r.width/2,r.top+r.height/2);return{x:c.x-size.w/2,y:c.y-size.h/2}}
function addText(at){
  const b=board();b.texts=b.texts||[];at=at||centreAt(TEXT);
  remember();const t={id:newId('t'),x:Math.round(at.x/GRID)*GRID,y:Math.round(at.y/GRID)*GRID,...TEXT,text:''};
  b.texts.push(t);sel.clear();sel.add('t:'+t.id);render();save();editText(t.id,true);
}
function editText(id,fresh=false){
  const t=(board().texts||[]).find(x=>x.id===id),el=elOf('t:'+id)?.querySelector('.cv-text-body');if(!t||!el)return;
  el.contentEditable='plaintext-only';el.focus();const range=document.createRange();range.selectNodeContents(el);range.collapse(false);getSelection().removeAllRanges();getSelection().addRange(range);
  const end=()=>{el.removeEventListener('keydown',key);el.removeEventListener('blur',end);el.contentEditable='false';
    const text=el.innerText.replace(/\n+$/,'').replace(/[\u0000-\u0009\u000b-\u001f]/g,'').slice(0,300);
    // A new heading left empty is not kept (nothing to undo either).
    if(fresh&&!text.trim()){const b=board();b.texts=(b.texts||[]).filter(x=>x.id!==id);undo.pop();sel.clear();render();save();viewport.focus({preventScroll:true});return}
    if(text!==t.text){if(!fresh)remember();t.text=text;save()}render();elOf('t:'+id)?.focus({preventScroll:true})};
  const key=e=>{if(e.key==='Escape'||(e.key==='Enter'&&!e.shiftKey)){e.preventDefault();e.stopPropagation();el.blur()}};
  el.addEventListener('keydown',key);el.addEventListener('blur',end);
}
// ---- image clips («صورة» / Image) -----------------------------------------------------------------------------
// board.images=[{id,x,y,w,h,src,from,url}]: src is a PNG/JPEG/WebP data URL made here (never an address on the
// internet), at most 1280 px on its long side and MAX_IMAGE characters; all boards share IMAGE_BUDGET
// (electron/canvas-store.js). Ways in: the toolbar button / menu clips the picture of the selected card (else the
// tab in front); an image file dropped on the board or pasted (Ctrl+V).
const IMAGE={w:300,h:220},MAX_IMAGE=700000,IMAGE_BUDGET=6000000;
const imagesUsed=()=>data.boards.reduce((n,b)=>n+(b.images||[]).reduce((m,i)=>m+i.src.length,0),0);
function loadImage(src){return new Promise(res=>{const img=new Image();img.onload=()=>res(img);img.onerror=()=>res(null);img.src=src})}
async function shrink(src){
  const img=await loadImage(src);if(!img||!img.naturalWidth)return null;
  const k=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight));
  const cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(img.naturalWidth*k));cv.height=Math.max(1,Math.round(img.naturalHeight*k));
  cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);
  let out=cv.toDataURL('image/png');
  for(const q of [.9,.8,.65,.5])if(out.length>MAX_IMAGE)out=cv.toDataURL('image/jpeg',q);
  return out.length<=MAX_IMAGE?{src:out,w:cv.width,h:cv.height}:null;
}
async function addImage(src,{from='',url='',at=null}={}){
  const pic=await shrink(src);if(!pic){status.textContent=tr('cvImageNone');return null}
  if(imagesUsed()+pic.src.length>IMAGE_BUDGET){status.textContent=tr('cvImageFull');return null}
  const w=Math.max(160,Math.min(420,pic.w)),h=Math.max(120,Math.round(w*pic.h/pic.w)+34);
  const b=board();b.images=b.images||[];at=at||centreAt({w,h});remember();
  const m={id:newId('i'),x:Math.round(at.x/GRID)*GRID,y:Math.round(at.y/GRID)*GRID,w,h,src:pic.src,from:String(from||'').slice(0,120),url:webUrl(url)};
  b.images.push(m);sel.clear();sel.add('i:'+m.id);render();save();status.textContent=tr('cvImageAdded');return m;
}
// The picture of a card's tab (or of the tab in front) as a clip next to it.
function clipCard(key){
  const k=key||[...sel].find(s=>s[0]==='c')?.slice(2)||Object.keys(board().cards).find(x=>tabOf(x)?.id===browser.activeId);
  const tab=k&&tabOf(k),r=k&&board().cards[k];
  if(!tab||!pics[tab.id]){status.textContent=tr('cvImageNone');return Promise.resolve(null)}
  const at=r?{x:r.x+r.w+GAP,y:r.y}:null;
  return addImage(pics[tab.id],{from:hostOf(tab.url)||tab.title||'',url:tab.url,at});
}
const imageFiles=dt=>[...(dt?.files||[])].filter(f=>/^image\/(png|jpeg|webp|gif)$/.test(f.type)&&f.size<=20*1024*1024).slice(0,6);
function readFile(file){return new Promise(res=>{const r=new FileReader();r.onload=()=>res(String(r.result||''));r.onerror=()=>res('');r.readAsDataURL(file)})}
async function addImageFiles(files,at){
  let n=0;for(const file of files){const src=await readFile(file);if(src&&await addImage(src,{from:file.name,at:at&&{x:at.x+n*GRID*2,y:at.y+n*GRID*2}}))n++}
  return n;
}
function openImage(id){const m=(board().images||[]).find(x=>x.id===id);if(!m?.url)return;leave();void api.newTab(m.url)}
// ---- arrows ---------------------------------------------------------------------------------------------------
// board.arrows=[{id,from,to}], from/to are item refs ('c:'+card key, 'f:'+frame id, later 'n:' notes, 'l:' links).
// Drawn in one SVG inside the world, in screen-side coordinates (physX), so they mirror with the board.
const SVG='http://www.w3.org/2000/svg';
const dot=()=>make('span','cv-dot',{'aria-hidden':'true'});
const shown=ref=>{const r=rectOf(ref[0],ref.slice(2));return r&&(ref[0]!=='c'||keyOf.has(ref.slice(2)))?{x:physX(r.x,r.w),y:r.y,w:r.w,h:r.h}:null};
function edgePoint(r,tx,ty){const cx=r.x+r.w/2,cy=r.y+r.h/2,dx=tx-cx,dy=ty-cy;if(!dx&&!dy)return{x:cx,y:cy,h:true};
  const k=Math.min((r.w/2+6)/Math.abs(dx||1e-6),(r.h/2+6)/Math.abs(dy||1e-6));return{x:cx+dx*k,y:cy+dy*k,h:Math.abs(dx)*r.h>Math.abs(dy)*r.w}}
function curve(a,b,h){const k=.45;if(h){const m=(b.x-a.x)*k;return 'M'+a.x+' '+a.y+'C'+(a.x+m)+' '+a.y+' '+(b.x-m)+' '+b.y+' '+b.x+' '+b.y}
  const m=(b.y-a.y)*k;return 'M'+a.x+' '+a.y+'C'+a.x+' '+(a.y+m)+' '+b.x+' '+(b.y-m)+' '+b.x+' '+b.y}
function arrowPath(r1,r2){const a=edgePoint(r1,r2.x+r2.w/2,r2.y+r2.h/2),b=edgePoint(r2,r1.x+r1.w/2,r1.y+r1.h/2);return curve(a,b,a.h)}
function arrowLayer(){
  let svg=world.querySelector('svg.cv-arrows');if(svg)return svg;
  svg=document.createElementNS(SVG,'svg');svg.setAttribute('class','cv-arrows');svg.setAttribute('aria-hidden','true');
  const defs=document.createElementNS(SVG,'defs');
  for(const id of ['cvHead','cvHeadSel']){const m=document.createElementNS(SVG,'marker');
    for(const [k,v] of Object.entries({id,viewBox:'0 0 10 10',refX:'8',refY:'5',markerWidth:'7',markerHeight:'7',orient:'auto-start-reverse'}))m.setAttribute(k,v);
    const tip=document.createElementNS(SVG,'path');tip.setAttribute('d','M0 0L10 5L0 10z');tip.setAttribute('class',id==='cvHead'?'cv-head':'cv-head sel');m.append(tip);defs.append(m)}
  svg.append(defs);world.prepend(svg);return svg;
}
function renderArrows(){
  if(!world)return;const svg=arrowLayer(),b=board();for(const g of [...svg.querySelectorAll('g')])g.remove();
  for(const a of b.arrows||[]){
    const r1=shown(a.from),r2=shown(a.to);if(!r1||!r2)continue;
    const d=arrowPath(r1,r2),on=sel.has('a:'+a.id),g=document.createElementNS(SVG,'g');g.setAttribute('class','cv-arrow'+(on?' selected':''));g.dataset.arrow=a.id;
    const hit=document.createElementNS(SVG,'path');hit.setAttribute('class','cv-arrow-hit');hit.setAttribute('d',d);hit.dataset.arrow=a.id;
    const line=document.createElementNS(SVG,'path');line.setAttribute('class','cv-arrow-line');line.setAttribute('d',d);line.setAttribute('marker-end','url(#'+(on?'cvHeadSel':'cvHead')+')');
    g.append(hit,line);svg.append(g);
  }
}
// The line that follows the pointer while an arrow is drawn from a dot.
function drawTemp(from,p){
  const svg=arrowLayer();let t=svg.querySelector('path.cv-arrow-temp');
  if(!t){t=document.createElementNS(SVG,'path');t.setAttribute('class','cv-arrow-temp');svg.append(t)}
  if(!from){t.remove();return}
  const a=edgePoint(from,p.x,p.y);t.setAttribute('d',curve(a,p,a.h));
}
function connect(from,to){
  const b=board();b.arrows=b.arrows||[];
  if(!from||!to||from===to||b.arrows.some(a=>(a.from===from&&a.to===to)||(a.from===to&&a.to===from)))return false;
  remember();b.arrows.push({id:'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),from,to});render();save();return true;
}
// Removing an item removes its arrows; a card key that changes (adopt) carries its arrows along.
function dropArrows(b,ref){b.arrows=(b.arrows||[]).filter(a=>a.from!==ref&&a.to!==ref)}
function renameRef(b,from,to){for(const a of b.arrows||[]){if(a.from===from)a.from=to;if(a.to===from)a.to=to}}
function deleteSelected(){
  const b=board(),arrows=[...sel].filter(s=>s[0]==='a').map(s=>s.slice(2)),notes=[...sel].filter(s=>FREE[s[0]]);if(!arrows.length&&!notes.length)return false;
  remember();b.arrows=(b.arrows||[]).filter(a=>!arrows.includes(a.id));
  for(const s of notes){const list=FREE[s[0]];b[list]=(b[list]||[]).filter(x=>s[0]+':'+x.id!==s);dropArrows(b,s)}
  sel.clear();render();save();viewport.focus({preventScroll:true});return true; // keep the keys (undo) on the board
}
function place(el,r){Object.assign(el.style,{left:physX(r.x,r.w)+'px',top:r.y+'px',width:r.w+'px',height:r.h+'px'})}
function drawMini(){
  if(!mini||!data)return;const bb=bounds(),r=viewport.getBoundingClientRect(),v=view();
  const vw={x:-v.x/v.z,y:-v.y/v.z,w:r.width/v.z,h:r.height/v.z};
  const x=Math.min(bb.x,vw.x),y=Math.min(bb.y,vw.y),w=Math.max(bb.x+bb.w,vw.x+vw.w)-x,h=Math.max(bb.y+bb.h,vw.y+vw.h)-y;
  const W=180,H=120,s=Math.min(W/w,H/h);mini.replaceChildren();mini.dataset.scale=String(s);mini.dataset.ox=String(x);mini.dataset.oy=String(y);
  const box=(cls,rr)=>{const d=make('span',cls);Object.assign(d.style,{left:(rr.x-x)*s+'px',top:(rr.y-y)*s+'px',width:Math.max(2,rr.w*s)+'px',height:Math.max(2,rr.h*s)+'px'});mini.append(d)};
  const b=board();for(const f of b.frames)box('cv-mini-frame tab-group-'+f.color,{...f,x:physX(f.x,f.w)});
  for(const c of Object.values(liveCards(b)))box('cv-mini-card',{...c,x:physX(c.x,c.w)});
  for(const n of b.notes||[])box('cv-mini-note tab-group-'+n.color,{...n,x:physX(n.x,n.w)});
  for(const l of [...(b.links||[]),...(b.texts||[]),...(b.images||[])])box('cv-mini-card',{...l,x:physX(l.x,l.w)});
  box('cv-mini-view',vw);
}

// ---- open / close --------------------------------------------------------------------------------------------
async function enter(){
  if(open)return;open=true;
  const [state,shots]=await Promise.all([api.canvasState().catch(()=>null),api.canvasSnapshot().catch(()=>({}))]);
  if(!open)return;
  // Without the saved boards, opening would save empty defaults over them.
  if(!state){open=false;if(typeof notice==='function')notice('cvLoadFailed');return}
  priv=!!state.private;rev=Number.isInteger(state.rev)?state.rev:0;otherGroups=Array.isArray(state.groupIds)?new Set(state.groupIds):null;
  if(!data||!priv)data={active:state.active||'work',boards:state.boards||[]};
  if(!data.boards.length)data={active:'work',boards:[{id:'work',name:'',preset:'work',cards:{},frames:[],notes:[]}]};
  pics=shots||{};awaitPicture();if(!root)build();
  root.hidden=false;document.body.classList.add('kinan-canvas-open');if(typeof overlay==='function')overlay();
  // A board seen for the first time this session opens fitted to its cards (render() creates the view, so ask first).
  const first=!views.has(board().id);sel.clear();render();if(first)fit(false);
  // The whole board fades in over the page (canvas.css). Added after fit(), which must measure it unscaled; the saved
  // place and zoom of the board are never part of the motion.
  root.classList.add('cv-entering');
  status.textContent=priv?tr('cvPrivate'):'';
  placeOpener();
  // The pinned sidebar runs beside the board from the top (canvas.css): its first button lines up with this bar's row.
  document.body.style.setProperty('--cv-bar-h',root.firstElementChild.offsetHeight+'px');
  // UI audit B6 (focus-return.js): focus on the board's first control; back to the control that opened it on close.
  KinanFocus.opened(root);
  setTimeout(()=>void refreshPictures(true),350);
  save();
}
function leave(tabId=null){
  if(!open||closing)return;
  if(!root||root.hidden){open=false;return} // still opening: cancel it
  closing=true;
  const done=()=>{open=false;closing=false;root.hidden=true;root.classList.remove('cv-leaving');menu.hidden=true;document.body.classList.remove('kinan-canvas-open');if(typeof overlay==='function')overlay();KinanFocus.closed(root)};
  if(tabId!==null)void api.activate(tabId);
  // The shell stays raised while the board fades, so the browser page is already behind it. A timer, not animationend:
  // it also ends in a hidden window, and the motion tokens are 0 under reduced motion.
  const time=reduced()?0:parseFloat(getComputedStyle(root).getPropertyValue('--t-fast'))||0;
  window.KINAN_HINT?.hold(time+400);
  if(!time)return done();
  root.classList.remove('cv-entering');root.classList.add('cv-leaving');setTimeout(done,time);
}
function toggle(){if(open)leave();else void enter()}
// The toolbar's canvas button, as one item at the outer end of the board bar's tools while the board is open (owner
// 2026-12-08: it floated under the bar where the toolbar button sits; before that, on Windows 0.9.166, it covered the
// bar's «image» button). Same icon, name and tooltip; hidden when the button is not on the toolbar (e.g. in the
// extensions card). Its copy keeps no id.
function placeOpener(){
  if(!opener)return;
  const b=document.getElementById('canvasToolbar'),shown=!!(b&&b.getClientRects().length);
  opener.hidden=!shown;if(!shown)return;
  const face=b.cloneNode(true);face.querySelectorAll('[id]').forEach(e=>e.removeAttribute('id'));
  opener.replaceChildren(...face.childNodes);
  const name=b.getAttribute('aria-label')||b.title||tr('canvasTitle');opener.setAttribute('aria-label',name);opener.dataset.kTip=name;
  const tools=root.querySelector('.cv-tools');
  if(tools&&(opener.parentElement!==tools||tools.lastElementChild!==opener))tools.append(opener);
}
addEventListener('resize',()=>{if(open&&root&&!root.hidden)placeOpener()});
// The board may open before the page in front is painted: ask for its picture again once it has loaded.
let picTries=0;
const front=()=>tabsNow().find(x=>x.id===browser.activeId);
function awaitPicture(){const t=front();picTries=t&&(t.loading||!pics[t.id])?5:0}
async function retryPicture(){
  const t=front();if(!picTries||picBusy||!t||t.loading||root.hidden)return;
  picBusy=true;picTries--;
  const shot=(await api.canvasSnapshot().catch(()=>null))?.[t.id];picBusy=false;
  if(!shot||shot===pics[t.id])return;
  pics[t.id]=shot;picTries=0;if(open&&idle())render();
}
const idle=()=>!drag&&menu.hidden&&!root.querySelector('[contenteditable="plaintext-only"]');

// ---- pointer -------------------------------------------------------------------------------------------------
let drag=null,space=false,pointerAt=0,closing=false;const gone=new Set();
function itemAt(target){
  const arrow=target.closest?.('[data-arrow]');if(arrow)return{kind:'a',id:arrow.dataset.arrow,el:arrow};
  const el=target.closest?.('[data-item]');if(!el||!world?.contains(el))return null;
  const ref=el.dataset.item;return{kind:ref[0],id:ref.slice(2),el};
}
const rectOf=(kind,id)=>{const b=board();return kind==='c'?b.cards[id]:kind==='f'?b.frames.find(f=>f.id===id):kind==='n'?(b.notes||[]).find(n=>n.id===id):FREE[kind]?(b[FREE[kind]]||[]).find(n=>n.id===id):null};
function onDown(e){
  if(e.button===2)return;menu.hidden=true;
  if(e.target.closest?.('[data-fold]')){e.stopPropagation();return}
  const item=itemAt(e.target),resize=e.target.classList?.contains('cv-resize');
  pointerAt=Date.now();
  if(item?.kind==='a'){if(!e.shiftKey&&!e.ctrlKey)sel.clear();sel.add('a:'+item.id);markSel();return}
  if(item&&e.target.classList?.contains('cv-dot')){e.preventDefault();drag={type:'arrow',from:item.kind+':'+item.id};return}
  if(!item||e.button===1||space){
    if(e.shiftKey&&!item){drag={type:'band',x:e.clientX,y:e.clientY,base:new Set(sel)};return}
    if(!e.shiftKey&&!e.ctrlKey)sel.clear(),markSel();
    const v=view();drag={type:'pan',x:e.clientX,y:e.clientY,vx:v.x,vy:v.y};viewport.classList.add('panning');return;
  }
  const key=item.kind+':'+item.id;
  if(e.shiftKey||e.ctrlKey){if(sel.has(key))sel.delete(key);else sel.add(key)}else if(!sel.has(key)){sel.clear();sel.add(key)}
  markSel();
  const start=toWorld(e.clientX,e.clientY);
  if(resize){drag={type:'resize',kind:item.kind,id:item.id,start,orig:{...rectOf(item.kind,item.id)},before:pooled(data),moved:false};return}
  // Moving a frame carries the cards inside it.
  const b=board(),moving=new Map();
  for(const s of sel){const [k,id]=[s[0],s.slice(2)],r=rectOf(k,id);if(!r)continue;moving.set(s,{...r});
    if(k==='f'){for(const [ck,cr] of Object.entries(liveCards(b)))if(inside(cr,r))moving.set('c:'+ck,{...cr});for(const [kk,list] of Object.entries(FREE))for(const n of b[list]||[])if(inside(n,r))moving.set(kk+':'+n.id,{...n})}}
  drag={type:'move',start,moving,before:pooled(data),moved:false};
}
document.addEventListener('pointermove',e=>{
  if(!drag||!open)return;
  if(drag.type==='pan'){const v=view();v.x=drag.vx+e.clientX-drag.x;v.y=drag.vy+e.clientY-drag.y;applyView();return}
  if(drag.type==='band'){
    const x=Math.min(e.clientX,drag.x),y=Math.min(e.clientY,drag.y),w=Math.abs(e.clientX-drag.x),h=Math.abs(e.clientY-drag.y),vr=viewport.getBoundingClientRect();
    band.hidden=false;Object.assign(band.style,{left:x-vr.left+'px',top:y-vr.top+'px',width:w+'px',height:h+'px'});
    sel=new Set(drag.base);
    for(const el of world.querySelectorAll('.cv-card,.cv-note,.cv-linkcard,.cv-text,.cv-clip')){const r=el.getBoundingClientRect();if(r.left<x+w&&r.right>x&&r.top<y+h&&r.bottom>y)sel.add(el.dataset.item)}
    markSel();return;
  }
  if(drag.type==='arrow'){const v=view(),r=viewport.getBoundingClientRect();drawTemp(shown(drag.from),{x:(e.clientX-r.left-v.x)/v.z,y:(e.clientY-r.top-v.y)/v.z});return}
  const p=toWorld(e.clientX,e.clientY),dx=Math.round(p.x-drag.start.x),dy=Math.round(p.y-drag.start.y);
  if(Math.abs(dx)+Math.abs(dy)>2)drag.moved=true;if(!drag.moved)return;
  if(drag.type==='move'){for(const [s,o] of drag.moving){const r=rectOf(s[0],s.slice(2));if(!r)continue;r.x=o.x+dx;r.y=o.y+dy;const el=elOf(s);if(el)place(el,r)}renderArrows()}
  if(drag.type==='resize'){const r=rectOf(drag.kind,drag.id),min=drag.kind==='f'?{w:200,h:160}:drag.kind==='t'?{w:140,h:100}:{w:160,h:120};
    r.w=Math.max(min.w,drag.orig.w+dx);r.h=Math.max(min.h,drag.orig.h+dy);const el=elOf(drag.kind+':'+drag.id);if(el)place(el,r);renderArrows()}
});
document.addEventListener('pointerup',e=>{
  if(!drag||!open)return;const d=drag;drag=null;viewport.classList.remove('panning');band.hidden=true;
  if(d.type==='arrow'){drawTemp(null);const t=itemAt(document.elementFromPoint(e.clientX,e.clientY)||document.body);if(t&&t.kind!=='a')connect(d.from,t.kind+':'+t.id);return}
  if(d.type==='pan'||d.type==='band'){drawMini();void refreshPictures();return}
  if(!d.moved)return;
  undo.push(d.before);if(undo.length>60)undo.shift();redo=[];
  if(d.type==='move')snapMoved([...d.moving.keys()]);else snapRect(rectOf(d.kind,d.id),true);
  void regroup(d.type==='move'?[...d.moving.keys()].filter(s=>s[0]==='c').map(s=>s.slice(2)):[]).then(()=>{render();save()});
});
const elOf=s=>world.querySelector('[data-item="'+CSS.escape(s)+'"]');
// Snapping: to the grid, or to the edges of another card when one is within SNAP pixels on screen.
function snapRect(r,size=false){
  const tol=SNAP/view().z,others=Object.values(liveCards(board())).filter(o=>o!==r);
  const near=(v,list)=>{for(const c of list)if(Math.abs(v-c)<=tol)return c;return null};
  if(size){r.w=Math.round(r.w/GRID)*GRID;r.h=Math.round(r.h/GRID)*GRID;return}
  const xs=others.flatMap(o=>[o.x,o.x+o.w+GAP/2,o.x-r.w-GAP/2]),ys=others.flatMap(o=>[o.y,o.y+o.h+GAP/2,o.y-r.h-GAP/2]);
  const sx=near(r.x,xs),sy=near(r.y,ys);
  return{dx:(sx??Math.round(r.x/GRID)*GRID)-r.x,dy:(sy??Math.round(r.y/GRID)*GRID)-r.y};
}
function snapMoved(keys){
  const lead=keys.find(s=>s[0]==='c')||keys[0];const r=rectOf(lead[0],lead.slice(2));if(!r)return;
  const {dx,dy}=snapRect(r);for(const s of keys){const o=rectOf(s[0],s.slice(2));if(o){o.x+=dx;o.y+=dy}}
}
// A card dropped into a frame joins its tab group; dropped outside every frame it leaves its group.
async function regroup(keys){
  const b=board();
  for(const k of keys){
    const tab=tabOf(k),r=b.cards[k];if(!tab||!r)continue;
    const frame=b.frames.find(f=>inside(r,f));
    if(frame){if(!frame.groupId){const res=await groupTabs({tabIds:[tab.id],groupId:'new',name:frame.name,color:frame.color});if(res?.ok)frame.groupId=res.groupId}
      else if(tab.groupId!==frame.groupId)await groupTabs({tabIds:[tab.id],groupId:frame.groupId})}
    else if(tab.groupId&&b.frames.some(f=>f.groupId===tab.groupId))await groupTabs({tabIds:[tab.id],groupId:null});
  }
}
function markSel(){for(const el of world.querySelectorAll('[data-item]'))el.classList.toggle('selected',sel.has(el.dataset.item));renderArrows()}
function onWheel(e){
  e.preventDefault();
  if(e.ctrlKey){zoomAt(Math.exp(-e.deltaY*.0015),e.clientX,e.clientY);return}
  const v=view();v.x-=e.deltaX;v.y-=e.deltaY;applyView();
}
function onMini(e){
  const s=Number(mini.dataset.scale)||1,r=mini.getBoundingClientRect(),vr=viewport.getBoundingClientRect(),v=view();
  const wx=(e.clientX-r.left)/s+Number(mini.dataset.ox),wy=(e.clientY-r.top)/s+Number(mini.dataset.oy);
  v.x=vr.width/2-wx*v.z;v.y=vr.height/2-wy*v.z;applyView(true);
}
function onDouble(e){
  const item=itemAt(e.target);if(!item)return;
  if(item.kind==='c'){const tab=tabOf(item.id);if(tab)leave(tab.id);return}
  if(item.kind==='n'){editNote(item.id);return}
  if(item.kind==='l'){openLink(item.id);return}
  if(item.kind==='t'){editText(item.id);return}
  if(item.kind==='i'){openImage(item.id);return}
  if(e.target.classList.contains('cv-frame-title'))renameFrame(item.id);
}
function onBar(e){
  const chip=e.target.closest('[data-board]');
  if(chip){if(chip.dataset.board!==data.active){data.active=chip.dataset.board;sel.clear();render();if(!views.has(data.active)||!Object.keys(board().cards).length)fit(false);void refreshPictures(true);save()}return}
  const name=e.target.closest('[data-cv]')?.dataset.cv;
  if(name==='exit')leave();else if(name==='find')openFind();else if(name==='findClose')closeFind();else if(name==='undo')step(true);else if(name==='redo')step(false);
  else if(name==='zoomIn')zoomAt(1.2);else if(name==='zoomOut')zoomAt(1/1.2);else if(name==='fit')fit();
  else if(name==='addBoard')addBoard();else if(name==='note')addNote();else if(name==='text')addText();else if(name==='image')void clipCard();else if(name==='export')void exportPng();
}
function addBoard(){
  if(data.boards.length>=20)return;remember();
  const id='b'+Date.now().toString(36);data.boards.push({id,name:'',preset:'',cards:{},frames:[],notes:[]});data.active=id;
  // A new board starts empty: the open tabs stay where they are placed.
  render();save();renameBoard(id);
}
// Inline rename (Electron has no prompt()): the chip or the frame title becomes editable; Enter keeps, Esc drops.
function editInline(el,value,commit){
  el.contentEditable='plaintext-only';el.textContent=value;el.focus();
  const range=document.createRange();range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range);
  const end=keep=>{el.removeEventListener('keydown',key);el.removeEventListener('blur',blur);el.contentEditable='false';if(keep)commit(el.textContent.trim().slice(0,80));else render()};
  const key=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();end(true)}else if(e.key==='Escape'){e.preventDefault();end(false)}};
  const blur=()=>end(true);el.addEventListener('keydown',key);el.addEventListener('blur',blur);
}
function renameBoard(id){
  const chip=root.querySelector('[data-board="'+CSS.escape(id)+'"]'),b=data.boards.find(x=>x.id===id);if(!chip||!b)return;
  editInline(chip,boardName(b),text=>{if(text!==boardName(b)){remember();b.name=text}render();save()});
}
function renameFrame(id){
  const f=board().frames.find(x=>x.id===id),el=world.querySelector('[data-frame="'+CSS.escape(id)+'"] .cv-frame-title');if(!f||!el)return;
  editInline(el,f.name,text=>{if(text!==f.name){remember();f.name=text;if(f.groupId)void groupTabs({tabIds:[],groupId:f.groupId,name:text})}render();save()});
}
async function groupSelection(){
  const b=board(),keys=[...sel].filter(s=>s[0]==='c').map(s=>s.slice(2)).filter(k=>b.cards[k]);if(!keys.length)return;
  remember();
  const res=await groupTabs({tabIds:keys.map(k=>tabOf(k)?.id).filter(Boolean),groupId:'new',name:''});
  b.frames.push({id:'f'+Date.now().toString(36),groupId:res?.ok?res.groupId:null,name:'',color:'blue',...around(keys.map(k=>b.cards[k]))});
  render();save();
}
async function openGroup(frameId){
  const b=board(),f=b.frames.find(x=>x.id===frameId);if(!f)return;
  const ids=Object.entries(b.cards).filter(([,r])=>inside(r,f)).map(([k])=>tabOf(k)?.id).filter(Boolean);
  if(!f.groupId||!ids.length){if(!ids.length)return;const res=await groupTabs({tabIds:ids,groupId:'new',name:f.name,color:f.color});if(!res?.ok)return;f.groupId=res.groupId;save()}
  else await groupTabs({tabIds:ids,groupId:f.groupId});
  await api.canvasOpenGroup(f.groupId).catch(()=>false);leave();
}
async function ungroup(frameId){
  const b=board(),f=b.frames.find(x=>x.id===frameId);if(!f)return;remember();
  // Every tab of the group leaves it (also tabs whose card sits outside the frame or on another board).
  const ids=[...new Set([...Object.entries(b.cards).filter(([,r])=>inside(r,f)).map(([k])=>tabOf(k)?.id),...tabsNow().filter(t=>f.groupId&&t.groupId===f.groupId).map(t=>t.id)].filter(Boolean))];
  if(f.groupId){gone.add(f.groupId);await groupTabs({tabIds:ids,groupId:null})}
  b.frames=b.frames.filter(x=>x!==f);sel.delete('f:'+frameId);render();save();
}
function frameColor(frameId,color){
  const f=board().frames.find(x=>x.id===frameId);if(!f||f.color===color)return;remember();f.color=color;
  if(f.groupId)void groupTabs({tabIds:[],groupId:f.groupId,color});render();save();
}
function moveToBoard(keys,id){
  const from=board(),to=data.boards.find(b=>b.id===id);if(!to||to===from)return;remember();
  for(const k of keys){const r=from.cards[k];if(!r)continue;delete from.cards[k];to.cards[k]={...r}}
  sel.clear();render();save();
}
function deleteBoard(id){
  if(data.boards.length<2)return;remember();
  data.boards=data.boards.filter(b=>b.id!==id);if(data.active===id)data.active=data.boards[0].id;views.delete(id);render();fit(false);save();
}

// ---- menus ---------------------------------------------------------------------------------------------------
let menuFrom=null;
const closeMenu=()=>{menu.hidden=true;if(menuFrom?.isConnected)menuFrom.focus({preventScroll:true});else viewport.focus({preventScroll:true})};
function showMenu(x,y,items){
  menuFrom=menu.contains(document.activeElement)?menuFrom:document.activeElement;
  menu.replaceChildren();
  for(const it of items){
    if(it==='-'){menu.append(make('div','cv-menu-sep',{role:'separator'}));continue}
    if(it.colors){const row=make('div','cv-menu-colors');for(const c of COLORS){const b=make('button','cv-swatch tab-group-'+c,{type:'button',role:'menuitemradio','aria-checked':String(it.current===c),title:tr('tabColor_'+c),'aria-label':tr('tabColor_'+c)});b.onclick=()=>{closeMenu();it.pick(c)};row.append(b)}menu.append(row);continue}
    const b=make('button','cv-menu-item',{type:'button',role:'menuitem'});b.textContent=it.label;if(it.disabled)b.disabled=true;
    b.onclick=()=>{closeMenu();it.run()};menu.append(b);
  }
  menu.hidden=false;const r=menu.getBoundingClientRect();
  Object.assign(menu.style,{left:Math.max(4,Math.min(x,innerWidth-r.width-4))+'px',top:Math.max(4,Math.min(y,innerHeight-r.height-4))+'px'});
  menu.querySelector('button:not([disabled])')?.focus();
}
function onMenu(e){
  e.preventDefault();const chip=e.target.closest('[data-board]');
  if(chip){const id=chip.dataset.board,here=id===data.active;showMenu(e.clientX,e.clientY,[
    {label:tr('cvBoardRename'),run:()=>renameBoard(id)},
    ...(here?[{label:tr('cvOpenBoard'),run:()=>void openBoardTabs()},{label:tr('cvCloseBoard'),run:()=>void closeBoardTabs()},{label:tr('cvBoardSession'),run:()=>void saveBoardSession()},{label:tr('cvTidy'),run:tidy}]:[]),
    {label:tr('cvBoardDelete'),disabled:data.boards.length<2,run:()=>deleteBoard(id)}]);return}
  if(!viewport.contains(e.target))return;
  const item=itemAt(e.target);
  if(item&&!sel.has(item.kind+':'+item.id)){sel.clear();sel.add(item.kind+':'+item.id);markSel()}
  if(item?.kind==='a'){showMenu(e.clientX,e.clientY,[{label:tr('cvArrowDelete'),run:deleteSelected}]);return}
  // Two things selected: one menu item joins them with an arrow (the keyboard way to draw one).
  const pair=[...sel].filter(s=>s[0]!=='a'),join=pair.length===2?[{label:tr('cvArrowConnect'),run:()=>connect(pair[0],pair[1])},'-']:[];
  if(item?.kind==='c'){
    const tab=tabOf(item.id),keys=[...sel].filter(s=>s[0]==='c').map(s=>s.slice(2));
    showMenu(e.clientX,e.clientY,[...join,{label:tr('cvOpen'),run:()=>tab&&leave(tab.id)},{label:tr('cvCopyLink'),run:()=>{try{navigator.clipboard.writeText(tab?.url||'')}catch{}}},
      {label:tr('cvGroupSel'),run:()=>void groupSelection()},{label:tr('cvImageClip'),disabled:!(tab&&pics[tab.id]),run:()=>void clipCard(item.id)},'-',
      ...data.boards.filter(b=>b.id!==data.active).map(b=>({label:tr('cvMoveTo',{b:boardName(b)}),run:()=>moveToBoard(keys,b.id)})),'-',
      {label:tr('cvCloseTab'),run:()=>{if(tab)void api.closeTab(tab.id).then(()=>setTimeout(render,150))}}]);
    return;
  }
  if(item?.kind==='n'){const n=(board().notes||[]).find(x=>x.id===item.id);
    showMenu(e.clientX,e.clientY,[...join,{label:tr('cvNoteEdit'),run:()=>editNote(item.id)},{colors:true,current:n?.color,pick:c=>noteColor(item.id,c)},'-',{label:tr('cvNoteDelete'),run:deleteSelected}]);return}
  if(item?.kind==='l'){const l=(board().links||[]).find(x=>x.id===item.id);
    showMenu(e.clientX,e.clientY,[...join,{label:tr('cvOpen'),run:()=>openLink(item.id)},{label:tr('cvCopyLink'),run:()=>{try{navigator.clipboard.writeText(l?.url||'')}catch{}}},'-',{label:tr('cvLinkDelete'),run:deleteSelected}]);return}
  if(item?.kind==='t'){showMenu(e.clientX,e.clientY,[...join,{label:tr('cvTextEdit'),run:()=>editText(item.id)},'-',{label:tr('cvTextDelete'),run:deleteSelected}]);return}
  if(item?.kind==='i'){const m=(board().images||[]).find(x=>x.id===item.id);
    showMenu(e.clientX,e.clientY,[...join,...(m?.url?[{label:tr('cvOpen'),run:()=>openImage(item.id)}]:[]),'-',{label:tr('cvImageDelete'),run:deleteSelected}]);return}
  if(item?.kind==='f'){const f=board().frames.find(x=>x.id===item.id);
    showMenu(e.clientX,e.clientY,[...join,{label:tr('cvOpenGroup'),run:()=>void openGroup(item.id)},{label:tr('cvBoardRename'),run:()=>renameFrame(item.id)},{colors:true,current:f?.color,pick:c=>frameColor(item.id,c)},'-',{label:tr('cvUngroup'),run:()=>void ungroup(item.id)}]);return}
  const at=toWorld(e.clientX,e.clientY);
  showMenu(e.clientX,e.clientY,[{label:tr('cvOpenBoard'),run:()=>void openBoardTabs()},{label:tr('cvCloseBoard'),run:()=>void closeBoardTabs()},{label:tr('cvBoardSession'),run:()=>void saveBoardSession()},{label:tr('cvRefreshPictures'),run:()=>{void refreshPictures(true);status.textContent=tr('cvPicturesRefreshed')}},{label:tr('cvTidy'),run:tidy},'-',{label:tr('cvExport'),run:()=>void exportPng()},'-',{label:tr('cvNoteHere'),run:()=>addNote({x:at.x-(rtl()?NOTE.w:0),y:at.y})},{label:tr('cvTextHere'),run:()=>addText({x:at.x-(rtl()?TEXT.w:0),y:at.y})},{label:tr('cvSelectAll'),run:selectAll},{label:tr('cvFit'),run:()=>fit()},{label:tr('cvBoardNew'),run:addBoard}]);
}
function selectAll(){const b=board();sel=new Set([...Object.keys(liveCards(b)).map(k=>'c:'+k),...Object.entries(FREE).flatMap(([k,list])=>(b[list]||[]).map(n=>k+':'+n.id))]);markSel()}

// ---- find on the board ---------------------------------------------------------------------------------------
function labelOf(ref){
  const b=board(),id=ref.slice(2),k=ref[0];
  if(k==='c'){const t=tabOf(id);return (t&&(t.title||t.url))||''}
  if(k==='f'){const f=b.frames.find(x=>x.id===id);return (f&&f.name)||tr('cvNewGroup')}
  if(k==='n'){const n=(b.notes||[]).find(x=>x.id===id);return (n&&n.text)||''}
  if(k==='l'){const l=(b.links||[]).find(x=>x.id===id);return (l&&(l.title||l.url))||''}
  if(k==='t'){const t=(b.texts||[]).find(x=>x.id===id);return (t&&t.text)||''}
  if(k==='i'){const m=(b.images||[]).find(x=>x.id===id);return (m&&m.from)||''}
  return '';
}
function matchesFind(ref){
  if(!findText)return true;
  const b=board(),id=ref.slice(2),k=ref[0];
  let extra='';
  if(k==='c')extra=(tabOf(id)?.url||'');
  if(k==='l')extra=((b.links||[]).find(x=>x.id===id)?.url||'');
  return (labelOf(ref)+' '+extra).toLowerCase().includes(findText);
}
function applyFind(quiet=false){
  if(!findWrap)return;
  findText=findWrap.hidden?'':String(findInput?.value||'').trim().toLowerCase();
  findHits=[];
  for(const el of world.querySelectorAll('[data-item]')){
    const ref=el.dataset.item,ok=matchesFind(ref);
    el.classList.toggle('cv-dim',!ok);
    if(ok&&findText)findHits.push(ref);
  }
  if(!findText){if(findCount)findCount.textContent='';findAt=-1;return}
  if(findAt>=findHits.length||findAt<0)findAt=findHits.length?0:-1;
  if(findCount)findCount.textContent=tr('cvFindCount',{n:findHits.length});
  if(!quiet&&findHits.length)showHit();
}
function flyTo(ref,zoom=true){
  const rect=rectOf(ref[0],ref.slice(2));if(!rect)return;
  const r=viewport.getBoundingClientRect(),v=view();
  const px=physX(rect.x,rect.w),cx=px+rect.w/2,cy=rect.y+rect.h/2;
  if(zoom)v.z=Math.max(.55,Math.min(1.2,Math.min((r.width-160)/rect.w,(r.height-160)/rect.h)));
  v.x=r.width/2-cx*v.z;v.y=r.height/2-cy*v.z;applyView(true);
}
function showHit(){
  if(!findHits.length)return;
  const ref=findHits[(findAt+findHits.length)%findHits.length];
  flyTo(ref);sel.clear();sel.add(ref);markSel();
  const el=elOf(ref);if(el)el.focus({preventScroll:true});
  if(findCount)findCount.textContent=tr('cvFindCount',{n:findHits.length});
  announce(labelOf(ref));
}
function openFind(){
  if(!findWrap)return;
  findWrap.hidden=false;
  findInput.value=findText;
  findInput.focus({preventScroll:true});findInput.select();
  applyFind(true);
}
function closeFind(){
  if(!findWrap)return;
  findWrap.hidden=true;findText='';findAt=-1;findHits=[];
  for(const el of world.querySelectorAll('.cv-dim'))el.classList.remove('cv-dim');
  if(findCount)findCount.textContent='';
  viewport.focus({preventScroll:true});
}
// Pack the cards into a neat grid from where the board starts; the frames follow their cards.
function toggleFold(id){
  const f=board().frames.find(x=>x.id===id);if(!f)return;
  remember();f.collapsed=!f.collapsed;
  if(f.collapsed){f.openH=f.h;f.h=56}
  else{const held=Object.values(liveCards(board())).filter(r=>inside(r,f));f.h=Math.max(160,held.length?around(held).h:160)}
  render();save();
}
function tidy(){
  const b=board(),entries=Object.entries(liveCards(b));if(!entries.length)return;
  remember();
  const order=entries.slice().sort((a,c)=>labelOf('c:'+a[0]).localeCompare(labelOf('c:'+c[0]),undefined,{sensitivity:'base'}));
  const left=Math.min(...entries.map(([,r])=>r.x)),top=Math.min(...entries.map(([,r])=>r.y));
  const cols=Math.max(1,Math.min(6,Math.ceil(Math.sqrt(order.length))));
  order.forEach(([,r],i)=>{r.w=CARD.w;r.h=CARD.h;r.x=left+(i%cols)*(CARD.w+GAP);r.y=top+Math.floor(i/cols)*(CARD.h+GAP)});
  for(const f of b.frames){const held=Object.entries(liveCards(b)).filter(([,r])=>inside(r,f)).map(([,r])=>r);if(held.length)Object.assign(f,around(held))}
  render();save();status.textContent=tr('cvTidied');
}
// The pages of this board that are not open as tabs: cards of closed tabs (their saved address) and link cards.
function boardUrls(){
  const b=board(),out=[];
  for(const key of Object.keys(b.cards)){if(tabOf(key))continue;const u=addrOf(key,b.cards[key]);if(webUrl(u))out.push(u)}
  for(const l of b.links||[])if(webUrl(l.url))out.push(l.url);
  return [...new Set(out)].slice(0,50);
}
function boardTabIds(){return Object.keys(liveCards(board())).map(k=>tabOf(k)?.id).filter(id=>Number.isInteger(id))}
async function openBoardTabs(){const r=await api.canvasOpenTabs({urls:boardUrls()}).catch(()=>null);status.textContent=tr(r?.ok?'cvOpenedTabs':'cvSessionFailed',{n:r?.opened||0})}
async function closeBoardTabs(){const r=await api.canvasCloseTabs({tabIds:boardTabIds()}).catch(()=>null);status.textContent=tr(r?.ok?'cvClosedTabs':'cvSessionFailed',{n:r?.closed||0});setTimeout(()=>{if(open)render()},150)}
async function saveBoardSession(){const id=await api.canvasSaveSession({name:boardName(board()),tabIds:boardTabIds(),urls:boardUrls()}).catch(()=>false);status.textContent=tr(id?'cvSessionSaved':'cvSessionFailed')}

// ---- keyboard ------------------------------------------------------------------------------------------------
function onKey(e){
  if(e.target.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName||''))return;
  const k=e.key,ctrl=e.ctrlKey||e.metaKey;
  if(!menu.hidden){
    if(k==='Escape'){e.preventDefault();e.stopPropagation();closeMenu();return}
    if(k==='ArrowDown'||k==='ArrowUp'){e.preventDefault();const items=[...menu.querySelectorAll('button:not([disabled])')],i=items.indexOf(document.activeElement);items[(i+(k==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()}
    return;
  }
  if(k==='Escape'||(ctrl&&e.shiftKey&&(k===' '||e.code==='Space'))){e.preventDefault();e.stopPropagation();leave();return}
  // Letters follow the physical key when the layout types no Latin letter (an Arabic keyboard).
  const letter=!/^[a-z]$/i.test(k)&&/^Key[A-Z]$/.test(e.code||'')?e.code.slice(3).toLowerCase():k.toLowerCase();
  if(ctrl&&letter==='z'){e.preventDefault();step(!e.shiftKey);return}
  if(ctrl&&letter==='y'){e.preventDefault();step(false);return}
  if(ctrl&&letter==='a'){e.preventDefault();selectAll();return}
  if(ctrl&&letter==='f'){e.preventDefault();openFind();return}
  if(k==='+'||k==='='){e.preventDefault();zoomAt(1.2);return}
  if(k==='-'){e.preventDefault();zoomAt(1/1.2);return}
  if(k==='0'){e.preventDefault();fit();return}
  if((k==='Delete'||k==='Backspace')&&deleteSelected()){e.preventDefault();return}
  if(letter==='n'&&!ctrl&&!e.altKey){e.preventDefault();addNote();return}
  if(letter==='t'&&!ctrl&&!e.altKey){e.preventDefault();addText();return}
  // Enter and Space on a board button (bar, board tabs) press it.
  if((k===' '||k==='Enter')&&e.target.closest?.('button'))return;
  const item=itemAt(document.activeElement||{});
  if(k===' '&&!item){space=true;viewport.classList.add('grab');e.preventDefault();return}
  // From the viewport itself an arrow enters the board at the nearest card.
  if(!item){const dirs={ArrowLeft:1,ArrowRight:1,ArrowUp:1,ArrowDown:1};if(dirs[k]&&!e.altKey){e.preventDefault();focusNeighbour(k)}return}
  if(k==='Enter'){e.preventDefault();if(item.kind==='c'){const tab=tabOf(item.id);if(tab)leave(tab.id)}else if(item.kind==='n')editNote(item.id);else if(item.kind==='t')editText(item.id);else if(item.kind==='l')openLink(item.id);else if(item.kind==='i')openImage(item.id);else void openGroup(item.id);return}
  if(k==='F2'&&item.kind==='f'){e.preventDefault();renameFrame(item.id);return}
  if(k==='ContextMenu'||(e.shiftKey&&k==='F10')){e.preventDefault();const r=item.el.getBoundingClientRect();item.el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:r.left+20,clientY:r.top+20}));return}
  const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  if(arrows[k]){
    e.preventDefault();
    // Alt (or the arrow on a selected card) moves the selection; a plain arrow without Alt moves between cards.
    if(e.altKey){
      const s=item.kind+':'+item.id;if(!sel.has(s)){sel.clear();sel.add(s)}
      const n=e.shiftKey?GRID*5:GRID,[ax,ay]=arrows[k],dx=ax*n*(rtl()?-1:1),dy=ay*n;remember();
      const moved=[];for(const x of sel){const r=rectOf(x[0],x.slice(2));if(r){r.x+=dx;r.y+=dy;moved.push(x)}}
      void regroup(moved.filter(x=>x[0]==='c').map(x=>x.slice(2))).then(()=>{render();save();elOf(s)?.focus({preventScroll:true})});
      return;
    }
    focusNeighbour(k);
  }
}
// Spatial navigation: the arrow goes to the nearest item in that direction, as the board itself is laid out.
function focusNeighbour(dir){
  const all=[...world.querySelectorAll('[data-item]')].filter(el=>el.offsetParent!==null||el.getClientRects().length);
  if(!all.length)return;
  const current=document.activeElement?.closest?.('[data-item]');
  const base=(current||viewport).getBoundingClientRect();
  const ox=base.left+base.width/2,oy=base.top+base.height/2;
  let best=null,bestScore=Infinity;
  for(const el of all){
    if(el===current)continue;
    const r=el.getBoundingClientRect();if(!r.width&&!r.height)continue;
    const dx=r.left+r.width/2-ox,dy=r.top+r.height/2-oy;
    const along=dir==='ArrowLeft'?-dx:dir==='ArrowRight'?dx:dir==='ArrowUp'?-dy:dy;
    if(along<=8)continue;
    const side=dir==='ArrowLeft'||dir==='ArrowRight'?Math.abs(dy):Math.abs(dx);
    const score=along+side*2.2;
    if(score<bestScore){bestScore=score;best=el}
  }
  if(!best)return;
  const ref=best.dataset.item;sel.clear();sel.add(ref);markSel();best.focus({preventScroll:true});
  announce(labelOf(ref));
  // Bring it into view when it was off the board's window.
  const vr=viewport.getBoundingClientRect(),br=best.getBoundingClientRect();
  if(br.left<vr.left||br.right>vr.right||br.top<vr.top||br.bottom>vr.bottom)flyTo(ref,false);
}
document.addEventListener('keyup',e=>{if(e.key===' '&&space){space=false;viewport?.classList.remove('grab')}});
document.addEventListener('focusin',e=>{if(!open)return;const item=itemAt(e.target);if(item&&!drag&&Date.now()-pointerAt>300){const s=item.kind+':'+item.id;if(!sel.has(s)){sel.clear();sel.add(s);markSel()}}});

// The tab strip changed while the board is open (a tab closed, a group renamed): redraw from it. The signature is
// made of numbers and short groups only; the old one built a JSON copy of every tab's address and title twice a
// second, which was wasted work on a board that is only looked at.
let last='';
setInterval(()=>{if(!open||!root)return;void retryPicture();void refreshPictures();
 const t=tabsNow(),g=groupsNow();
 const sig=t.length+'|'+g.length+'|'+t.map(x=>x.id+(x.groupId||'')+(x.sleeping?'s':'')+(x.title||'').length).join(',')+'|'+g.map(x=>x.id+x.name.length+x.color).join(',');
 if(sig!==last){last=sig;if(idle())render()}},1200);

// ---- export as PNG ---------------------------------------------------------------------------------------------
// The board is drawn into a canvas from what is on screen: every item's colours, radius and text come from its own
// computed style (so theme, light/dark and the group colours follow), card pictures from their images, arrows from
// their SVG paths. Main saves the PNG (canvas-export asks where).
const css=(el,prop)=>getComputedStyle(el).getPropertyValue(prop);
function wrapText(ctx,text,maxW,maxLines){
  const out=[];for(const para of String(text||'').split('\n')){let line='';
    for(const word of para.split(/(\s+)/)){const next=line+word;if(ctx.measureText(next).width>maxW&&line.trim()){out.push(line.trim());line=word.trimStart()}else line=next}
    out.push(line.trim());if(out.length>=maxLines)break}
  return out.slice(0,maxLines);
}
async function exportPng(){
  if(!open)return false;const b=board(),bb=bounds(),pad=40,scale=Math.max(.25,Math.min(2,4096/Math.max(bb.w+pad*2,bb.h+pad*2)));
  const cv=document.createElement('canvas');cv.width=Math.ceil((bb.w+pad*2)*scale);cv.height=Math.ceil((bb.h+pad*2)*scale);
  const ctx=cv.getContext('2d');ctx.scale(scale,scale);ctx.translate(pad-bb.x,pad-bb.y);
  ctx.fillStyle=css(viewport,'background-color')||css(root,'background-color');ctx.fillRect(bb.x-pad,bb.y-pad,bb.w+pad*2,bb.h+pad*2);
  const dirRtl=rtl(),font=css(root,'font-family');ctx.direction=dirRtl?'rtl':'ltr';ctx.textBaseline='top';
  const textAt=(str,x,y,w,size,color,weight='400',lines=1)=>{ctx.font=weight+' '+size+'px '+font;ctx.fillStyle=color;ctx.textAlign='start';
    wrapText(ctx,str,w,lines).forEach((l,i)=>{let t=l;while(t&&ctx.measureText(t).width>w)t=t.slice(0,-2)+'…';ctx.fillText(t,dirRtl?x+w:x,y+i*size*1.5)})};
  const box=(el,r)=>{const st=getComputedStyle(el),rad=parseFloat(st.borderTopLeftRadius)||0;ctx.beginPath();ctx.roundRect(r.x,r.y,r.w,r.h,rad);
    ctx.fillStyle=st.backgroundColor;ctx.fill();const bw=parseFloat(st.borderTopWidth)||0;if(bw){ctx.lineWidth=bw;ctx.strokeStyle=st.borderTopColor;ctx.setLineDash(st.borderTopStyle==='dashed'?[6,4]:[]);ctx.stroke();ctx.setLineDash([])}};
  const phys=r=>({x:physX(r.x,r.w),y:r.y,w:r.w,h:r.h}),textColor=css(root,'color');
  for(const f of b.frames){const el=elOf('f:'+f.id);if(!el)continue;const r=phys(f);box(el,r);const t=el.querySelector('.cv-frame-title');textAt(t?.textContent||'',r.x+14,r.y+10,r.w-28,14,t?getComputedStyle(t).color:textColor,'600')}
  for(const a of b.arrows||[]){const line=world.querySelector('[data-arrow="'+CSS.escape(a.id)+'"] .cv-arrow-line');if(!line)continue;const d=line.getAttribute('d'),st=getComputedStyle(line);
    ctx.strokeStyle=st.stroke;ctx.lineWidth=parseFloat(st.strokeWidth)||2;ctx.lineCap='round';ctx.stroke(new Path2D(d));
    const n=d.match(/-?[\d.]+/g).map(Number),[cx,cy,ex,ey]=n.slice(-4),ang=Math.atan2(ey-cy,ex-cx);ctx.fillStyle=st.stroke;ctx.beginPath();
    ctx.moveTo(ex,ey);ctx.lineTo(ex-12*Math.cos(ang-.45),ey-12*Math.sin(ang-.45));ctx.lineTo(ex-12*Math.cos(ang+.45),ey-12*Math.sin(ang+.45));ctx.closePath();ctx.fill()}
  for(const [k,c] of Object.entries(liveCards(b))){const el=elOf('c:'+k);if(!el)continue;const r=phys(c);box(el,r);
    textAt(el.querySelector('.cv-card-title')?.textContent||'',r.x+12,r.y+10,r.w-24,13,textColor,'600');
    const img=el.querySelector('img.cv-pic');if(img?.complete&&img.naturalWidth){ctx.save();ctx.beginPath();ctx.rect(r.x+1,r.y+38,r.w-2,r.h-39);ctx.clip();
      const k2=Math.max((r.w-2)/img.naturalWidth,(r.h-39)/img.naturalHeight);ctx.drawImage(img,r.x+1,r.y+38,img.naturalWidth*k2,img.naturalHeight*k2);ctx.restore()}}
  for(const n of b.notes||[]){const el=elOf('n:'+n.id);if(!el)continue;const r=phys(n);box(el,r);textAt(n.text,r.x+16,r.y+16,r.w-32,15,getComputedStyle(el).color,'400',Math.floor((r.h-30)/22.5))}
  for(const l of b.links||[]){const el=elOf('l:'+l.id);if(!el)continue;const r=phys(l);box(el,r);
    textAt(l.title||hostOf(l.url),r.x+12,r.y+10,r.w-24,13,textColor,'600');textAt(hostOf(l.url),r.x+12,r.y+44,r.w-24,13,css(root,'--accent')||textColor,'600');textAt(l.url,r.x+12,r.y+66,r.w-24,11,textColor)}
  for(const t of b.texts||[]){const el=elOf('t:'+t.id),body=el?.querySelector('.cv-text-body');if(!el||!body)continue;const r=phys(t),st=getComputedStyle(body),size=parseFloat(st.fontSize)||28;
    textAt(t.text,r.x+8,r.y+6,r.w-16,size,st.color,st.fontWeight||'700',Math.max(1,Math.floor((r.h-8)/(size*1.5))))}
  for(const m of b.images||[]){const el=elOf('i:'+m.id);if(!el)continue;const r=phys(m);box(el,r);const img=el.querySelector('img.cv-clip-img');
    if(img?.complete&&img.naturalWidth){const W=r.w-12,H=r.h-40,k3=Math.min(W/img.naturalWidth,H/img.naturalHeight),w=img.naturalWidth*k3,h=img.naturalHeight*k3;
      ctx.save();ctx.beginPath();ctx.roundRect(r.x+6,r.y+6,W,H,6);ctx.clip();ctx.drawImage(img,r.x+6+(W-w)/2,r.y+6+(H-h)/2,w,h);ctx.restore()}
    const cap=el.querySelector('.cv-clip-cap');textAt(cap?.textContent||'',r.x+12,r.y+r.h-26,r.w-24,11.5,cap?getComputedStyle(cap).color:textColor)}
  const res=await api.canvasExport({name:boardName(b),data:cv.toDataURL('image/png')}).catch(()=>({ok:false}));
  if(res?.ok)status.textContent=tr('cvExported',{b:boardName(b)});return !!res?.ok;
}
// addLink({url,title}): the non-drag way in (e.g. a Quick Peek «add to board» button): opens the board and puts a
// link card in the middle of the view.
async function addLinkPublic(link){
  const url=webUrl(link?.url);if(!url)return false;if(!open)await enter();if(!open)return false;
  const r=viewport.getBoundingClientRect(),at=toWorld(r.left+r.width/2,r.top+r.height/2);
  addLink({url,title:String(link?.title||'').slice(0,300)},{x:at.x-LINK.w/2,y:at.y-LINK.h/2});return true;
}
// addImage(dataUrl,{from,url}): a picture as an image clip (data:image/png|jpeg|webp only), e.g. from a capture.
async function addImagePublic(src,meta={}){
  if(typeof src!=='string'||!/^data:image\/(png|jpeg|webp);base64,/.test(src))return false;if(!open)await enter();if(!open)return false;
  return !!(await addImage(src,{from:meta?.from,url:meta?.url}));
}
// The browser's zoom shortcuts while the board is open (ui/app-events.js): Ctrl + / − zoom the board, Ctrl+0 fits it.
// The board has its own zoom; the browser's shared level (electron/browser-zoom.js) is never touched from here.
const zoomCommand=cmd=>{if(!open)return false;if(cmd==='zoomIn')zoomAt(1.2);else if(cmd==='zoomOut')zoomAt(1/1.2);else if(cmd==='zoomReset')fit();else return false;return true};
window.KinanCanvas=Object.freeze({toggle,enter,leave,isOpen:()=>open,zoomCommand,addLink:addLinkPublic,addImage:addImagePublic,addText:()=>open&&addText(),clipCard:()=>open?clipCard():Promise.resolve(null),exportPng,find:()=>open&&openFind(),tidy:()=>open&&tidy()});
document.getElementById('canvasToolbar')?.addEventListener('click',()=>toggle());
})();
