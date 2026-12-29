'use strict';
/* Trusted, first-party bookmark management. Folder drops reorder siblings only. */
// View-only sorting and duplicate detection. Never changes the saved order.
window.KINAN_BOOKMARK_TOOLS=(function(){
 const SORTS=['manual','name','site','newest'];
 const collators={};
 // Names in the interface language come first (Arabic before Latin in Arabic, the reverse in English).
 const compareText=(a,b,language)=>{try{const key=language==='en'?'en':'ar';collators[key]=collators[key]||new Intl.Collator(key==='en'?['en','ar']:['ar','en'],{sensitivity:'base',numeric:true});return collators[key].compare(a,b)}catch{return a<b?-1:a>b?1:0}};
 const host=url=>{try{return new URL(url).hostname.toLowerCase().replace(/^www\./,'')}catch{return String(url||'')}};
 const label=b=>String(b?.title||'').trim()||host(b?.url);
 function sortBookmarks(list,mode,language='ar'){
  const items=Array.isArray(list)?list.slice():[];
  if(!SORTS.includes(mode)||mode==='manual')return items;
  // Stable: equal keys keep the saved (manual) order.
  const indexed=items.map((item,index)=>({item,index}));
  const by={
   name:(a,b)=>compareText(label(a.item),label(b.item),language),
   site:(a,b)=>compareText(host(a.item.url),host(b.item.url),language)||compareText(label(a.item),label(b.item),language),
   // Bookmarks saved before dates were recorded have none; they follow the dated ones in saved order.
   newest:(a,b)=>{const x=Number.isFinite(a.item.addedAt)?a.item.addedAt:-1,y=Number.isFinite(b.item.addedAt)?b.item.addedAt:-1;return y-x}
  }[mode];
  return indexed.sort((a,b)=>by(a,b)||a.index-b.index).map(x=>x.item);
 }
 // Two addresses are the same page when they differ only by http/https, "www.", a trailing slash,
 // the #fragment, query order or tracking parameters.
 const TRACKING=/^(?:utm_[a-z]+|fbclid|gclid|dclid|msclkid|yclid|mc_cid|mc_eid|igshid|_ga|_gl|ref_src)$/i;
 function duplicateKey(url){
  let u;try{u=new URL(String(url||''))}catch{return ''}
  if(u.protocol!=='http:'&&u.protocol!=='https:')return '';
  const params=[...u.searchParams].filter(([k])=>!TRACKING.test(k)).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]<b[1]?-1:a[1]>b[1]?1:0);
  const path=u.pathname.replace(/\/+$/,'')||'';
  const port=u.port&&!((u.protocol==='http:'&&u.port==='80')||(u.protocol==='https:'&&u.port==='443'))?':'+u.port:'';
  return u.hostname.toLowerCase().replace(/^www\./,'')+port+path+(params.length?'?'+new URLSearchParams(params).toString():'');
 }
 function duplicateGroups(bookmarks){
  const groups=new Map();
  for(const b of Array.isArray(bookmarks)?bookmarks:[]){
   const key=duplicateKey(b?.url);if(!key)continue;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(b);
  }
  return [...groups].filter(([,items])=>items.length>1).map(([key,items])=>({key,items}));
 }
 // How many items, in words (UX audit 2026-12-11, item 5): Arabic has a form for none, one, two, 3 to 10 and 11 and more
 // («لا عناصر», «عنصر واحد», «عنصران», «3 عناصر», «11 عنصراً»); it said «0 العناصر». tr is the interface's t().
 function countText(n,tr){
  n=Math.max(0,Math.floor(Number(n)||0));
  const key=n===0?'bmItemsNone':n===1?'bmItemsOne':n===2?'bmItemsTwo':n<=10?'bmItemsFew':'bmItemsMany';
  return tr(key).replace('{count}',String(n)).replace('{العدد}',String(n));
 }
 return{SORTS,sortBookmarks,duplicateKey,duplicateGroups,countText};
})();
window.KINAN_BOOKMARKS_EXPLORER=(function(){
 const tools=window.KINAN_BOOKMARK_TOOLS;
 return function create({root,api,t,notify,flow=()=>{}}){
  const escape=window.KINAN_TEXT.esc;
  let data={bookmarks:[],bookmarkFolders:[],private:false},language='ar',folder='all',query='',view='grid',chosen=null;
  let editor=null,menu=null,dragged=null,stamp='',active=false,lastClickedURL='',lastClickedTime=0,busy=false,clip=null,searchTimer=null,pendingDraw=false,iconRevision;
  const selection=new Set(),collapsedFolders=new Set(),iconCache=new Map();
  // Icons unless the person chose the list; the choice is kept.
  try{if(localStorage.getItem('kinan-bookmark-view-v1')==='details')view='details'}catch{}
  // The folder list wears Settings' navigation: the same shared indicator glides to the shown folder.
  const placeIndicator=()=>{const nav=root.querySelector('.bm-sidebar');if(nav)flow(nav)};
  const bookmarks=()=>Array.isArray(data.bookmarks)?data.bookmarks:[];
  const folders=()=>Array.isArray(data.bookmarkFolders)?data.bookmarkFolders:[];
  // The chosen sort only changes what is shown; the saved order stays as the user arranged it.
  let sort='manual';try{const saved=localStorage.getItem('kinan-bookmark-sort-v1');if(tools.SORTS.includes(saved))sort=saved}catch{}
  const filtered=()=>{const q=query.toLocaleLowerCase();return bookmarks().filter(b=>(folder==='all'||(b.folderId||'')===folder)&&(!q||String(b.title||'').toLocaleLowerCase().includes(q)||String(b.url||'').toLocaleLowerCase().includes(q)))};
  // Duplicate review: groups of bookmarks that point to the same page under different addresses.
  let dupes=false;
  const dupeGroups=()=>tools.duplicateGroups(bookmarks());
  const list=()=>dupes?dupeGroups().flatMap(g=>g.items):tools.sortBookmarks(filtered(),sort,language);
  const folderLabel=id=>id?folders().find(f=>f.id===id)?.name||t('bookmarkExplorerUnfiled'):t('bookmarkExplorerUnfiled');
  const current=()=>bookmarks().find(b=>b.url===chosen)||null;
  const button=(action,label,disabled=false,extra='')=>'<button type="button" data-bm-action="'+action+'" '+extra+' '+(disabled?'disabled':'')+'>'+escape(t(label))+'</button>';
  // A known icon is drawn straight into the markup, so a redraw never shows the initial letter first.
  const tileIcon=(url,title)=>{const src=iconCache.get(url)?.src;return '<span class="bm-icon" data-bm-icon="'+escape(url)+'">'+(src?'<img alt="" src="'+escape(src)+'">':'<span class="bm-initial">'+escape(Array.from(String(title||'?'))[0]?.toUpperCase()||'?')+'</span>')+'</span>'};
  const siblings=id=>{const item=folders().find(f=>f.id===id);return item?folders().filter(f=>f.id!==id&&(f.parentId||null)===(item.parentId||null)):[]};
  function treeIds(id){
   const ids=new Set([id]);let changed=true;
   while(changed){changed=false;for(const f of folders())if(ids.has(f.parentId)&&!ids.has(f.id)){ids.add(f.id);changed=true}}
   return ids;
  }
  function draw(){
   if(!active)return;
   if(dragged){pendingDraw=true;return}
   pendingDraw=false;
   const oldList=root.querySelector('.bm-list')?.scrollTop||0,oldTree=root.querySelector('.bm-sidebar')?.scrollTop||0;
   const focus=document.activeElement,searchFocus=root.contains(focus)&&focus?.id==='bmSearch',caret=searchFocus?focus.selectionStart:null;
   const arranged=[],seen=new Set();
   function visit(parent,depth){
    for(const item of folders().filter(f=>(f.parentId||null)===parent)){
     if(seen.has(item.id))continue;seen.add(item.id);
     const children=folders().some(f=>f.parentId===item.id);
     arranged.push({...item,depth,children});
     if(!collapsedFolders.has(item.id))visit(item.id,depth+1);
    }
   }
   visit(null,0);
   // Collapsed descendants remain collapsed; only orphan/cyclic trees need a fallback.
   for(const item of folders())if(!seen.has(item.id)&&item.parentId&&!folders().some(f=>f.id===item.parentId))arranged.push({...item,depth:0,children:false});
   const rows=list();
   root.dir=language==='ar'?'rtl':'ltr';
   root.innerHTML=("<header class=\"bm-toolbar\"><div class=\"bm-page-title\"><span aria-hidden=\"true\">"+KinanIcons.svg("star-filled")+"</span><strong>")+escape(t('bookmarkExplorer'))+'</strong><small>'+bookmarks().length+'</small></div>'+
    '<div class="bm-toolbar-actions">'+button('new-folder','bookmarkExplorerAddFolder',data.private)+
    '<button type="button" data-bm-action="page-menu" class="bm-menu-trigger" aria-haspopup="menu" aria-expanded="'+(menu?.kind==='page')+'" title="'+escape(t('bmMore'))+'" aria-label="'+escape(t('bmMore'))+("\">"+KinanIcons.svg("more")+"</button></div></header>")+
    '<div class="bm-workspace"><nav class="bm-sidebar" aria-label="'+escape(t('bookmarkExplorerFolders'))+'">'+
    [{id:'all',name:t('bookmarkExplorerAll'),symbol:(KinanIcons.svg("star-filled"))},{id:'',name:t('bookmarkExplorerUnfiled'),symbol:(KinanIcons.svg("file"))}].map(p=>'<button type="button" class="bm-folder '+(folder===p.id?'selected':'')+'" data-bm-folder="'+p.id+'" '+(p.id==='all'?'':'data-bm-drop-folder=""')+'><span>'+p.symbol+'</span><span class="bm-folder-name">'+escape(p.name)+'</span></button>').join('')+
    arranged.map(f=>'<div class="bm-folder-wrap" data-bm-folder-row="'+escape(f.id)+'" style="--bm-level:'+Math.min(f.depth,12)+'" draggable="'+!data.private+'">'+
    '<button type="button" class="bm-tree-toggle" data-bm-action="toggle-folder" data-folder-id="'+escape(f.id)+'" title="'+escape(t('bookmarkExplorerShowFolder'))+'">'+(f.children?(collapsedFolders.has(f.id)?(KinanIcons.svg("chevron-right")):(KinanIcons.svg("chevron-down"))):'')+'</button>'+
    '<button type="button" class="bm-folder '+(folder===f.id?'selected':'')+'" data-bm-folder="'+escape(f.id)+'" data-bm-drop-folder="'+escape(f.id)+("\"><span class=\"bm-folder-symbol\">"+KinanIcons.svg("folder")+"</span><span class=\"bm-folder-name\" title=\"")+escape(f.name)+'">'+escape(f.name)+'</span><small>'+bookmarks().filter(b=>b.folderId===f.id).length+'</small></button>'+
    '<button type="button" class="bm-folder-edit-btn" data-bm-action="folder-menu" data-folder-id="'+escape(f.id)+'" aria-haspopup="menu" title="'+escape(t('bmFolderOptions'))+'" aria-label="'+escape(t('bmFolderOptions'))+("\">"+KinanIcons.svg("more")+"</button></div>")).join('')+
    '</nav><section class="bm-pane" aria-label="'+escape(t('bookmarkExplorerItems'))+("\"><div class=\"bm-pane-tools\"><label class=\"bm-search\"><span aria-hidden=\"true\">"+KinanIcons.svg("search")+"</span><input id=\"bmSearch\" type=\"search\" value=\"")+escape(query)+'" placeholder="'+escape(t('bookmarkExplorerSearch'))+'" aria-label="'+escape(t('bookmarkExplorerSearch'))+'"></label>'+
    '<label class="bm-sort"><span>'+escape(t('bmSortLabel'))+'</span><select id="bmSort" aria-label="'+escape(t('bmSortLabel'))+'">'+
    tools.SORTS.map(mode=>'<option value="'+mode+'" '+(sort===mode?'selected':'')+'>'+escape(t('bmSort_'+mode))+'</option>').join('')+'</select></label>'+
    '<div class="bm-view-switch"><button type="button" data-bm-action="details" title="'+escape(t('bookmarkExplorerDetails'))+'" aria-pressed="'+(view==='details')+("\">"+KinanIcons.svg("list")+"</button><button type=\"button\" data-bm-action=\"grid\" title=\"")+escape(t('bookmarkExplorerGrid'))+'" aria-pressed="'+(view==='grid')+("\">"+KinanIcons.svg("grid")+"</button></div></div>")+
    '<div class="bm-pane-body">'+paneBodyHTML(rows)+'</div></section></div>'+
    '<div class="bm-layer">'+layerHTML()+'</div>';
   root.querySelector('.bm-list').scrollTop=oldList;root.querySelector('.bm-sidebar').scrollTop=oldTree;
   if(searchFocus){const input=root.querySelector('#bmSearch');input.focus();try{input.setSelectionRange(caret,caret)}catch{}}
   placeIndicator();if(menu)positionMenu();hydrateIcons();
  }
  // The page is redrawn in parts: the search box, toolbar and folder tree stay in place while the list,
  // the selection bar and the menu layer change, so typing, hovering and focus are never interrupted.
  const locationName=()=>folder==='all'?t('bookmarkExplorerAll'):folders().find(f=>f.id===folder)?.name||t('bookmarkExplorerUnfiled');
  function headHTML(){
   if(dupes&&!selection.size){
    const groups=dupeGroups();
    return '<div class="bm-dupe-tools"><span class="bm-location">'+escape(t('bmDuplicatesTitle'))+' ('+groups.length+')</span>'+
     (groups.length?button('dupe-clean-all','bmDuplicatesCleanAll',data.private):'')+button('close-duplicates','bmDuplicatesClose')+'</div>';
   }
   return selection.size?'<div class="bm-selection-tools"><span>'+selection.size+' '+escape(t('bookmarkMultiSelected'))+'</span>'+button('open','bookmarkExplorerOpen')+button('move','bookmarkExplorerMove',data.private)+button('remove','bookmarkExplorerDelete',data.private)+button('clear-selection','bmClearSelection')+'</div>':
    '<div class="bm-location">'+escape(locationName())+'</div>';
  }
  const rowHTML=(b,detail='')=>'<div class="bm-item '+(selection.has(b.url)?'selected':'')+'" data-bm-url="'+escape(b.url)+'" tabindex="0" role="listitem" draggable="'+!data.private+'">'+
    '<span class="bm-name">'+tileIcon(b.url,b.title)+'<span class="bm-site-label" dir="auto" title="'+escape(b.title||t('siteFallback'))+'">'+escape(b.title||t('siteFallback'))+'</span></span>'+detail+
    '<span class="km-actions bm-item-actions">'+KinanMotion.action({cls:'bm-item-menu',attrs:'data-bm-action="item-menu" data-url="'+escape(b.url)+'" aria-haspopup="menu"',label:t('bmMore'),name:'more'})+'</span></div>';
  function dupesBodyHTML(){
   const groups=dupeGroups();
   return '<div class="bm-head-slot">'+headHTML()+'</div><div class="bm-list bm-details bm-dupes" role="list">'+
    (groups.length?groups.map(g=>'<div class="bm-dupe-group" role="group" aria-label="'+escape(g.key)+'"><div class="bm-dupe-head"><span dir="ltr">'+escape(g.key)+'</span><span>'+g.items.length+'</span>'+
     button('dupe-clean-group','bmDuplicatesKeepFirst',data.private,'data-key="'+escape(g.key)+'"')+'</div>'+
     g.items.map((b,i)=>rowHTML(b,'<span class="bm-dupe-detail"><span dir="ltr">'+escape(b.url)+'</span><span>'+escape(folderLabel(b.folderId))+(i===0?' · '+escape(t('bmDuplicatesKept')):'')+'</span></span>')).join('')+'</div>').join(''):
     '<div class="bm-no-results">'+escape(t('bmDuplicatesNone'))+'</div>')+
    '</div><div class="bm-status" role="status">'+groups.reduce((n,g)=>n+g.items.length-1,0)+' '+escape(t('bmDuplicatesExtra'))+'</div>';
  }
  function paneBodyHTML(rows=list()){
   if(dupes)return dupesBodyHTML();
   return '<div class="bm-head-slot">'+headHTML()+'</div>'+
    '<div class="bm-list '+(view==='grid'?'bm-grid':'bm-details')+'" role="list">'+
    (rows.length?rows.map(b=>rowHTML(b)).join(''):
    // UX audit 2026-12-11 (item 6): the same empty card as the other lists (.pw-empty: icon, title, one helper line).
    '<div class="bm-no-results pw-empty" role="status"><span class="pw-empty-icon" aria-hidden="true">'+KinanIcons.svg(query?'search':'bookmarks')+'</span><strong>'+escape(t(query?'bookmarkExplorerNoResults':'bookmarkExplorerFolderEmpty'))+'</strong>'+(query?'':'<p>'+escape(t('bookmarkFolderEmptyHint'))+'</p>')+'</div>')+
    '</div><div class="bm-status" role="status">'+escape(tools.countText(rows.length,t))+(sort!=='manual'?' · '+escape(t('bmSortViewOnly')):'')+'</div>';
  }
  const layerHTML=()=>(menu?menuHTML():'')+(editor?editorHTML():'');
  function drawPane(resetScroll=false){
   if(!active||dragged)return;
   const body=root.querySelector('.bm-pane-body');if(!body){draw();return}
   const oldList=resetScroll?0:root.querySelector('.bm-list')?.scrollTop||0;
   body.innerHTML=paneBodyHTML();
   root.querySelector('.bm-list').scrollTop=oldList;hydrateIcons();
  }
  function paintSelection(){
   if(!active)return;
   for(const node of root.querySelectorAll('.bm-item'))node.classList.toggle('selected',selection.has(node.dataset.bmUrl));
   const slot=root.querySelector('.bm-head-slot');if(slot)slot.innerHTML=headHTML();
  }
  function drawLayer(){
   if(!active)return;
   const layer=root.querySelector('.bm-layer');if(!layer){draw();return}
   layer.innerHTML=layerHTML();
   root.querySelector('.bm-menu-trigger')?.setAttribute('aria-expanded',String(menu?.kind==='page'));
   if(menu)positionMenu();
  }
  const soft=()=>{drawLayer();drawPane()};
  const paintView=()=>{for(const node of root.querySelectorAll('[data-bm-action="details"],[data-bm-action="grid"]'))node.setAttribute('aria-pressed',String(node.dataset.bmAction===view))};
  const paintFolders=()=>{for(const node of root.querySelectorAll('.bm-sidebar [data-bm-folder]'))node.classList.toggle('selected',node.dataset.bmFolder===folder);placeIndicator()};
  function menuHTML(){
   const disabled=data.private,kind=menu.kind;
   let html='';
   if(kind==='folder')html=button('rename-folder','bookmarkRename',disabled)+button('move-folder','bookmarkMove',disabled||!siblings(menu.id).length)+button('new-child','bmNewChild',disabled)+button('remove-folder','bookmarkDeleteFolder',disabled);
   else if(kind==='item')html=button('open','bookmarkExplorerOpen')+button('rename','bookmarkExplorerEdit',disabled)+button('move','bookmarkExplorerMove',disabled)+button('copy','bookmarkCopy')+button('cut','bookmarkCut',disabled)+button('remove','bookmarkExplorerDelete',disabled);
   else html=button('select-all','bookmarkSelectAll')+button('find-duplicates','bmFindDuplicates')+button('paste','bookmarkPaste',disabled||!clip)+button('undo','bookmarkUndo',disabled)+button('import','bookmarkImport',disabled)+button('import-chrome','bookmarkImportChrome',disabled)+button('export','bookmarkExport',disabled);
   return '<div class="bm-context-menu" role="menu">'+html+'</div>';
  }
  function positionMenu(){
   const node=root.querySelector('.bm-context-menu');if(!node)return;
   // The toolbar spans the Explorer content after the side rail and vertical tabs take their space.
   const bounds=root.getBoundingClientRect(),content=(root.querySelector('.bm-toolbar')||root).getBoundingClientRect();
   const l=Math.max(0,bounds.left,content.left)+8,r=Math.min(innerWidth,bounds.right,content.right)-8;
   const t=Math.max(0,bounds.top)+8,b=Math.min(innerHeight,bounds.bottom)-8,zoom=node.currentCSSZoom||1;
   node.style.maxWidth=Math.max(1,(r-l)/zoom)+'px';node.style.maxHeight=Math.max(1,(b-t)/zoom)+'px';
   // Anchors use viewport coordinates; CSS positioning uses zoomed units. Ignore the opening animation's scale.
   const w=node.offsetWidth*zoom,h=node.offsetHeight*zoom;
   node.style.left=Math.max(l,Math.min(r-w,menu.x-w))/zoom+'px';
   node.style.top=Math.max(t,Math.min(b-h,menu.y))/zoom+'px';
  }
  function editorHTML(){
   const item=editor,kind=item.type;
   const title=kind==='remove'||kind==='remove-folder'?t('bookmarkExplorerConfirmDelete'):kind==='move-folder'||kind==='move'?t('bookmarkExplorerMove'):kind==='rename'||kind==='rename-folder'?t('bookmarkExplorerEdit'):t('bookmarkExplorerAddFolder');
   let content='';
   if(['rename','rename-folder','new-folder'].includes(kind)){
    content='<label>'+escape(t('bookmarkExplorerTitle'))+'<input id="bmEditorName" name="name" required maxlength="120" value="'+escape(item.name||'')+'"></label>';
    if(kind==='rename')content+='<label>'+escape(t('bookmarkExplorerAddress'))+'<input name="url" type="url" required dir="ltr" value="'+escape(item.url)+'"></label>';
   }
   if(kind==='move')content='<label>'+escape(t('bookmarkExplorerSelectFolder'))+'<select id="bmDestination" name="destination">'+[{id:'',name:t('bookmarkExplorerUnfiled')},...folders()].map(f=>'<option value="'+escape(f.id)+'" '+(folder===f.id?'selected':'')+'>'+escape(f.name)+'</option>').join('')+'</select></label>';
   if(kind==='move-folder')content='<label>'+escape(t('bmMoveWithinLevel'))+'<select id="bmSibling" name="sibling">'+siblings(item.id).map(f=>'<option value="'+escape(f.id)+'">'+escape(f.name)+'</option>').join('')+'</select></label><label>'+escape(t('bmPosition'))+'<select name="placement"><option value="before">'+escape(t('bmBefore'))+'</option><option value="after">'+escape(t('bmAfter'))+'</option></select></label>';
   if(kind==='remove')content='<p>'+escape(t('bmDeleteSelected'))+' ('+item.urls.length+')</p>';
   if(kind==='remove-folder'){
    const ids=treeIds(item.id),count=bookmarks().filter(b=>ids.has(b.folderId)).length;
    content='<p>'+escape(item.name)+'</p><p>'+escape(t('bmDeleteFolderContents'))+' — '+ids.size+' '+escape(t('bookmarkFolders'))+' / '+escape(tools.countText(count,t))+'</p>';
   }
   return '<div class="bm-editor-overlay"><form id="bmEditor" class="bm-editor" role="dialog" aria-modal="true" aria-label="'+escape(title)+'"><button type="button" class="dialog-close bm-editor-close" data-bm-action="cancel" aria-label="'+escape(t('close'))+'" '+(busy?'disabled':'')+'>'+KinanIcons.svg('close')+'</button><h3>'+escape(title)+'</h3>'+content+
    '<div class="bm-editor-actions"><button type="submit" class="bm-primary '+(kind.startsWith('remove')?'bm-danger':'')+'" '+(busy?'disabled':'')+'>'+escape(t(kind.startsWith('remove')?'bookmarkExplorerDelete':'bookmarkExplorerConfirm'))+'</button>'+button('cancel','bookmarkExplorerCancel',busy)+'</div><p class="bm-editor-error" role="status"></p></form></div>';
  }
  async function perform(task){
   if(busy)return false;busy=true;
   try{const result=await task();if(result===false||result?.ok===false)throw Error('operation failed');return true}
   catch{notify('tabActionError');return false}
   finally{busy=false}
  }
  function edit(value){menu=null;editor=value;drawLayer();root.querySelector('#bmEditor input,#bmEditor select,#bmEditor button')?.focus()}
  function dismissEditor(){if(busy)return;editor=null;drawLayer();root.querySelector('.bm-menu-trigger')?.focus({preventScroll:true})}
  function openMenu(kind,id,anchor){
   editor=null;const r=anchor.getBoundingClientRect();menu={kind,id,x:r.right,y:r.bottom+4};paintSelection();drawLayer();
  }
  async function action(name,buttonNode){
   const context=menu;menu=null;
   const folderId=buttonNode?.dataset.folderId||context?.id;
   if(name==='cancel'){dismissEditor();return}
   if(name==='folder-menu'){openMenu('folder',buttonNode.dataset.folderId,buttonNode);return}
   if(name==='item-menu'){
    chosen=buttonNode.dataset.url;if(!selection.has(chosen)){selection.clear();selection.add(chosen)}
    openMenu('item',chosen,buttonNode);return;
   }
   if(name==='page-menu'){openMenu('page',null,buttonNode);return}
   if(name==='toggle-folder'){const id=buttonNode.dataset.folderId;if(collapsedFolders.has(id))collapsedFolders.delete(id);else collapsedFolders.add(id);draw();return}
   if(name==='details'||name==='grid'){view=name;try{localStorage.setItem('kinan-bookmark-view-v1',view)}catch{}paintView();soft();return}
   if(name==='find-duplicates'){dupes=true;selection.clear();chosen=null;drawLayer();drawPane(true);return}
   if(name==='close-duplicates'){dupes=false;selection.clear();chosen=null;drawLayer();drawPane(true);return}
   if(name==='dupe-clean-group'||name==='dupe-clean-all'){
    if(data.private){notify('bookmarkExplorerDisabledPrivate');return}
    // The first bookmark of each group (saved order) is kept; the rest go through the normal delete
    // confirmation, so the existing Undo brings them back.
    const groups=dupeGroups().filter(g=>name==='dupe-clean-all'||g.key===buttonNode?.dataset.key);
    const urls=groups.flatMap(g=>g.items.slice(1).map(b=>b.url)).slice(0,500);
    if(urls.length)edit({type:'remove',urls});return;
   }
   if(name==='select-all'){selection.clear();for(const b of list())selection.add(b.url);paintSelection();drawLayer();return}
   if(name==='clear-selection'){selection.clear();chosen=null;paintSelection();drawLayer();return}
   if(name==='open'){for(const url of selection.size?[...selection]:chosen?[chosen]:[])await api.newTab(url);soft();return}
   if(name==='copy'){const ok=await api.bookmarkCopyLinks([...selection]).then(r=>r!==false&&r?.ok!==false,()=>false);notify(ok?'noticeLinksCopied':'tabActionError');clip=null;soft();return}
   if(data.private){notify('bookmarkExplorerDisabledPrivate');soft();return}
   if(name==='cut'){clip={mode:'cut',urls:[...selection]};soft();return}
   if(name==='paste'){
    if(!clip?.urls.length){notify('bookmarkClipboardEmpty');return}
    if(clip.mode==='copy'){notify('bookmarkAlreadySaved');soft();return}
    if(await perform(()=>api.bookmarkBulk('move',clip.urls,folder==='all'?null:folder||null))){clip=null;selection.clear()}draw();return;
   }
   if(name==='undo'){if(await perform(()=>api.bookmarkUndo())){selection.clear();editor=null}draw();return}
   if(name==='import-chrome'&&typeof kex!=='undefined'&&kex.openImport){await kex.openImport();draw();return}
   if(name==='import'||name==='import-chrome'||name==='export'){
    const result=await (name==='import'?api.bookmarkImport():name==='export'?api.bookmarkExport():api.chromeImportBookmarks()).catch(()=>({status:'failed'}));
    if(['saved','imported'].includes(result?.status))notify(name==='export'?'bookmarkExported':'bookmarkImported');
    else if(!['canceled','cancelled'].includes(result?.status))notify('bookmarkImportFailed');draw();return;
   }
   const f=folders().find(x=>x.id===folderId);
   if(name==='new-folder'||name==='new-child'){edit({type:'new-folder',name:'',parentId:name==='new-child'?f?.id||null:folder==='all'?null:folder||null});return}
   if(name==='rename-folder'&&f){edit({type:'rename-folder',id:f.id,name:f.name});return}
   if(name==='move-folder'&&f){edit({type:'move-folder',id:f.id});return}
   if(name==='remove-folder'&&f){edit({type:'remove-folder',id:f.id,name:f.name});return}
   if(name==='rename'&&current()){edit({type:'rename',name:current().title,url:current().url});return}
   if(name==='move'&&selection.size){edit({type:'move',urls:[...selection]});return}
   if(name==='remove'&&selection.size){edit({type:'remove',urls:[...selection]});return}
   soft();
  }
  root.addEventListener('click',e=>{
   const btn=e.target.closest('[data-bm-action]');if(btn){e.preventDefault();void action(btn.dataset.bmAction,btn);return}
   if(editor)return;
   const place=e.target.closest('[data-bm-folder]');
   if(place){folder=place.dataset.bmFolder;dupes=false;selection.clear();chosen=null;menu=null;paintFolders();drawLayer();drawPane(true);return}
   const row=e.target.closest('[data-bm-url]');
   if(row){
    const url=row.dataset.bmUrl,now=Date.now();
    if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&url===lastClickedURL&&now-lastClickedTime<430){lastClickedURL='';api.newTab(url);return}
    if(e.shiftKey&&lastClickedURL){
     const visible=list(),a=visible.findIndex(b=>b.url===lastClickedURL),b=visible.findIndex(b=>b.url===url);
     if(a>=0&&b>=0)for(const item of visible.slice(Math.min(a,b),Math.max(a,b)+1))selection.add(item.url);
    }else if(e.ctrlKey||e.metaKey){if(selection.has(url))selection.delete(url);else selection.add(url)}
    else{selection.clear();selection.add(url)}
    chosen=url;lastClickedURL=url;lastClickedTime=now;menu=null;paintSelection();drawLayer();row.focus({preventScroll:true});
    return;
   }
   if(menu){menu=null;drawLayer()}
  });
  root.addEventListener('contextmenu',e=>{
   const f=e.target.closest('[data-bm-folder-row]'),row=e.target.closest('[data-bm-url]');
   if(!f&&!row)return;e.preventDefault();e.stopPropagation();
   if(row){chosen=row.dataset.bmUrl;if(!selection.has(chosen)){selection.clear();selection.add(chosen)}}
   menu={kind:f?'folder':'item',id:f?f.dataset.bmFolderRow:row.dataset.bmUrl,x:e.clientX,y:e.clientY};paintSelection();drawLayer();
  });
  root.addEventListener('submit',async e=>{
   if(e.target.id!=='bmEditor')return;e.preventDefault();if(busy||!editor)return;
   const next={...editor},form=e.target;
   const value=name=>String(form.querySelector('[name="'+name+'"]')?.value||'').trim();
   const name=value('name'),url=value('url'),destination=value('destination')||null,sibling=value('sibling'),after=value('placement')==='after';
   let task;
   if(next.type==='new-folder')task=()=>api.bookmarkFolderCreate(name,next.parentId);
   if(next.type==='rename-folder')task=()=>api.bookmarkFolderRename(next.id,name);
   if(next.type==='move-folder')task=()=>api.bookmarkFolderReorder(next.id,sibling,after);
   if(next.type==='remove-folder')task=()=>api.bookmarkFolderDeleteTree(next.id);
   if(next.type==='rename')task=()=>api.bookmarkUpdate(next.url,{title:name,url});
   if(next.type==='move')task=()=>api.bookmarkBulk('move',next.urls,destination);
   if(next.type==='remove')task=()=>api.bookmarkBulk('delete',next.urls);
   if(!task)return;
   form.querySelector('[type=submit]').disabled=true;
   if(await perform(task)){
    editor=null;selection.clear();chosen=null;
    if(!['all',''].includes(folder)&&!folders().some(f=>f.id===folder))folder='all';
    draw();root.querySelector('#bmSearch')?.focus();
   }else{form.querySelector('[type=submit]').disabled=false;form.querySelector('.bm-editor-error').textContent=t('tabActionError')}
  });
  root.addEventListener('change',e=>{
   if(e.target.id!=='bmSort'||!tools.SORTS.includes(e.target.value))return;
   sort=e.target.value;try{localStorage.setItem('kinan-bookmark-sort-v1',sort)}catch{}
   drawPane(true);
  });
  root.addEventListener('input',e=>{if(e.target.id!=='bmSearch')return;query=e.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{searchTimer=null;drawPane(true)},90)});
  root.addEventListener('keydown',e=>{
   if(editor){if(e.key==='Escape'&&!busy){e.preventDefault();e.stopPropagation();dismissEditor()}if(e.key==='Tab'){
    const nodes=[...root.querySelectorAll('#bmEditor input,#bmEditor select,#bmEditor button:not(:disabled)')];
    const a=nodes[0],b=nodes.at(-1);if(e.shiftKey&&e.target===a){e.preventDefault();b?.focus()}else if(!e.shiftKey&&e.target===b){e.preventDefault();a?.focus()}
   }return}
   if(e.target.closest('input,textarea,select'))return;
   const place=e.target.closest('.bm-sidebar [data-bm-folder]');
   if(place&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
    e.preventDefault();
    const places=[...root.querySelectorAll('.bm-sidebar [data-bm-folder]')],at=places.indexOf(place);
    places[e.key==='Home'?0:e.key==='End'?places.length-1:(at+(e.key==='ArrowDown'?1:-1)+places.length)%places.length]?.focus();return;
   }
   const item=e.target.closest('[data-bm-url]');
   if((e.ctrlKey||e.metaKey)&&['a','c','x','v','z'].includes(e.key.toLowerCase())){
    e.preventDefault();void action({a:'select-all',c:'copy',x:'cut',v:'paste',z:'undo'}[e.key.toLowerCase()]);return;
   }
   if(item&&['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault();
    const nodes=[...root.querySelectorAll('.bm-item')],index=nodes.indexOf(item);if(index<0)return;
    const grid=view==='grid',columns=grid?Math.max(1,nodes.filter(n=>n.offsetTop===nodes[0].offsetTop).length):1;
    let next=index;
    if(e.key==='Home')next=0;else if(e.key==='End')next=nodes.length-1;
    else if(e.key==='ArrowDown')next=index+columns;else if(e.key==='ArrowUp')next=index-columns;
    else if(grid)next=index+((e.key==='ArrowRight')===(language==='ar')?-1:1);
    const target=nodes[Math.max(0,Math.min(nodes.length-1,next))];if(!target)return;
    selection.clear();selection.add(target.dataset.bmUrl);chosen=target.dataset.bmUrl;lastClickedURL=chosen;
    paintSelection();target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});return;
   }
   if(item&&e.key==='F2'){e.preventDefault();chosen=item.dataset.bmUrl;void action('rename')}
   if(item&&e.key==='Delete'){e.preventDefault();if(!selection.size)selection.add(item.dataset.bmUrl);void action('remove')}
   if(item&&e.key==='Enter'){e.preventDefault();api.newTab(item.dataset.bmUrl)}
   if(e.key==='Escape'){menu=null;selection.clear();paintSelection();drawLayer()}
  });
  root.addEventListener('dragstart',e=>{
   if(band||data.private||editor||e.target.closest('input,.bm-folder-edit-btn,.bm-tree-toggle,.bm-item-menu')){e.preventDefault();return}
   const f=e.target.closest('[data-bm-folder-row]'),row=e.target.closest('[data-bm-url]');
   if(f)dragged={kind:'folder',id:f.dataset.bmFolderRow};
   else if(row)dragged={kind:'bookmark',id:row.dataset.bmUrl,urls:selection.has(row.dataset.bmUrl)?bookmarks().filter(b=>selection.has(b.url)).map(b=>b.url):[row.dataset.bmUrl]};
   if(!dragged)return;e.dataTransfer.setData('text/plain','kinan-'+dragged.kind);e.dataTransfer.effectAllowed='move';menu=null;
  });
  function dropTarget(e){
   if(!dragged)return null;
   const f=e.target.closest('[data-bm-folder-row]'),row=e.target.closest('[data-bm-url]'),place=e.target.closest('[data-bm-drop-folder]');
   if(dragged.kind==='folder'){
    if(!f||!siblings(dragged.id).some(x=>x.id===f.dataset.bmFolderRow))return null;
    return{kind:'folder',id:f.dataset.bmFolderRow,node:f,after:e.clientY>f.getBoundingClientRect().top+f.getBoundingClientRect().height/2};
   }
   if(place)return{kind:'destination',id:place.dataset.bmDropFolder||null,node:place};
   if(row&&sort==='manual'&&!dupes&&!dragged.urls.includes(row.dataset.bmUrl))return{kind:'bookmark',id:row.dataset.bmUrl,node:row,after:view==='grid'?(language==='ar'?e.clientX<row.getBoundingClientRect().left+row.getBoundingClientRect().width/2:e.clientX>row.getBoundingClientRect().left+row.getBoundingClientRect().width/2):e.clientY>row.getBoundingClientRect().top+row.getBoundingClientRect().height/2};
   return null;
  }
  const clearDrop=()=>root.querySelectorAll('.bm-drop-before,.bm-drop-after,.bm-drop-inside').forEach(n=>n.classList.remove('bm-drop-before','bm-drop-after','bm-drop-inside'));
  // Rubber-band selection: dragging on empty space in the list selects every bookmark the rectangle
  // touches (Ctrl/Cmd adds to the current selection). Dragging a bookmark itself still moves it.
  let band=null,suppressClick=false;
  // The click that ends a rubber band must not turn the selection back into a single row.
  root.addEventListener('click',e=>{if(suppressClick){suppressClick=false;e.stopImmediatePropagation();e.preventDefault()}},true);
  function paintBand(){
   if(!band)return;band.frame=0;
   if(!band.list.isConnected){band.node?.remove();root.classList.remove('bm-banding');band=null;return}
   const box=band.list.getBoundingClientRect();
   // Near the top or bottom edge the list scrolls, and the rectangle grows with it.
   const edge=band.cy>box.bottom-28?14:band.cy<box.top+28?-14:0;
   if(edge){const before=band.list.scrollTop;band.list.scrollTop+=edge;if(band.list.scrollTop!==before)band.frame=requestAnimationFrame(paintBand)}
   const startY=band.y0-band.list.scrollTop;
   const left=Math.max(box.left,Math.min(band.x,band.cx)),right=Math.min(box.right,Math.max(band.x,band.cx));
   const top=Math.max(box.top,Math.min(startY,band.cy)),bottom=Math.min(box.bottom,Math.max(startY,band.cy));
   Object.assign(band.node.style,{left:left+'px',top:top+'px',width:Math.max(0,right-left)+'px',height:Math.max(0,bottom-top)+'px'});
   const upper=Math.min(startY,band.cy),lower=Math.max(startY,band.cy);
   selection.clear();for(const url of band.base)selection.add(url);
   for(const node of band.list.querySelectorAll('.bm-item')){
    const r=node.getBoundingClientRect();
    if(r.right>=left&&r.left<=right&&r.bottom>=upper&&r.top<=lower)selection.add(node.dataset.bmUrl);
   }
   paintSelection();
  }
  root.addEventListener('pointerdown',e=>{
   // Starts on empty list space or on the blank part of a row (details view), never on a name or icon.
   if(e.button!==0||editor||band||e.target.closest('.bm-name,button,input,select,a,.bm-context-menu,.bm-dupe-head'))return;
   if(view==='grid'&&e.target.closest('.bm-item'))return;
   const listNode=e.target.closest('.bm-list');if(!listNode)return;
   band={id:e.pointerId,x:e.clientX,y0:e.clientY+listNode.scrollTop,cx:e.clientX,cy:e.clientY,list:listNode,
    base:new Set(e.ctrlKey||e.metaKey?selection:[]),node:null,frame:0,moved:false};
  });
  document.addEventListener('pointermove',e=>{
   if(!band||e.pointerId!==band.id)return;
   band.cx=e.clientX;band.cy=e.clientY;
   if(!band.moved){
    if(Math.hypot(e.clientX-band.x,e.clientY-(band.y0-band.list.scrollTop))<5)return;
    if(!band.list.isConnected){band=null;return}
    band.moved=true;if(menu){menu=null;drawLayer()}
    band.node=document.createElement('div');band.node.className='bm-marquee';band.node.setAttribute('aria-hidden','true');root.append(band.node);
    root.classList.add('bm-banding');
   }
   e.preventDefault();
   if(!band.frame)band.frame=requestAnimationFrame(paintBand);
  });
  const endBand=e=>{
   if(!band||e.pointerId!==band.id)return;
   if(band.frame)cancelAnimationFrame(band.frame);
   if(band.moved){paintBand();if(band.frame)cancelAnimationFrame(band.frame);band.node?.remove();root.classList.remove('bm-banding');
    const last=[...selection].at(-1);if(last){chosen=last;lastClickedURL=last}
    suppressClick=true;setTimeout(()=>{suppressClick=false},0)}
   band=null;
  };
  document.addEventListener('pointerup',endBand);document.addEventListener('pointercancel',endBand);
  root.addEventListener('dragover',e=>{
   clearDrop();const target=dropTarget(e);if(!target)return;
   e.preventDefault();e.dataTransfer.dropEffect='move';target.node.classList.add(target.kind==='destination'?'bm-drop-inside':target.after?'bm-drop-after':'bm-drop-before');
  });
  root.addEventListener('drop',async e=>{
   const target=dropTarget(e),source=dragged;dragged=null;clearDrop();if(!target||!source)return;
   e.preventDefault();
   if(target.kind==='folder')await perform(()=>api.bookmarkFolderReorder(source.id,target.id,target.after));
   else if(target.kind==='destination')await perform(()=>api.bookmarkBulk('move',source.urls,target.id));
   else await perform(()=>api.bookmarkReorderSelected(source.urls,target.id,target.after));
   draw();
  });
  root.addEventListener('dragend',()=>{dragged=null;clearDrop();if(pendingDraw)draw()});
  function hydrateIcons(){
   const urls=[...new Set([...root.querySelectorAll('[data-bm-icon]')].map(el=>el.dataset.bmIcon))];
   for(const url of urls){
    const previous=iconCache.get(url);if(previous?.src){paintIcon(url,previous.src);continue}
    if(previous?.pending||previous&&Date.now()-previous.at<30000)continue;
    const entry={at:Date.now(),pending:true,src:'',tries:(previous?.tries||0)+1};iconCache.set(url,entry);
    Promise.resolve(api.siteIcon(url)).then(src=>{
     if(typeof src==='string'&&src.startsWith('data:image/png;base64,')){entry.src=src;paintIcon(url,src)}
    }).catch(()=>{}).finally(()=>{entry.pending=false});
   }
  }
  function paintIcon(url,src){
   for(const node of root.querySelectorAll('[data-bm-icon]')){
    if(node.dataset.bmIcon!==url||node.querySelector('img')||node.dataset.bmLoading)continue;
    const img=new Image();img.alt='';img.className='bm-late';node.dataset.bmLoading='1';
    img.onload=()=>{delete node.dataset.bmLoading;if(!node.isConnected||node.querySelector('img'))return;node.querySelector('.bm-initial')?.remove();node.append(img)};
    img.onerror=()=>{delete node.dataset.bmLoading};img.src=src;
   }
  }
  document.addEventListener('pointerdown',e=>{
   if(editor&&!busy&&!root.querySelector('#bmEditor')?.contains(e.target)){dismissEditor();return}
   if(menu&&!root.contains(e.target)){menu=null;drawLayer()}
  });
  return{
   setActive(flag){const changed=active!==!!flag;active=!!flag;if(!active){menu=null;editor=null;dragged=null}if(changed&&active)draw()},
   update(next,locale){
    const signature=JSON.stringify([next?.bookmarks,next?.bookmarkFolders,!!next?.private,locale]);
    // A finished site icon never redraws the page: only icons that failed before get another try.
    const revision=next?.siteIconRevision,retry=revision!==iconRevision;iconRevision=revision;
    const retryIcons=()=>{if(!retry||!active)return;for(const entry of iconCache.values())if(!entry.src&&!entry.pending&&entry.tries<4)entry.at=0;hydrateIcons()};
    if(signature===stamp){retryIcons();return}
    stamp=signature;data=next||data;language=locale;
    for(const url of selection)if(!bookmarks().some(b=>b.url===url))selection.delete(url);
    if(!['all',''].includes(folder)&&!folders().some(f=>f.id===folder))folder='all';
    if(active&&!busy)draw();
    retryIcons();
   },
   refresh(){draw()}
  };
 };
})();
