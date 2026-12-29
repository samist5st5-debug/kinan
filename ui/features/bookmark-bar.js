// The bookmarks bar (moved verbatim from ui/app-toolbar.js; same global scope, loads right after it; sloppy mode like its source, whose 'use strict' is not a directive).
function bookmarkFolderName(folder){return String(folder?.name||t('bookmarkFolderFallback'))}
function bookmarkFolderMenu(folderId,level=0,seen=new Set()){
  if(level>12||seen.has(String(folderId)))return '';
  seen=new Set(seen);seen.add(String(folderId));
  const folders=(browser.bookmarkFolders||[]).filter(folder=>String(folder.parentId||'')===String(folderId||''));
  const links=(browser.bookmarks||[]).filter(item=>String(item.folderId||'')===String(folderId||''));
  return folders.map(folder=>'<div class="bookmark-menu-heading" style="--bookmark-depth:'+Math.min(level,5)+("\"><span aria-hidden=\"true\">"+KinanIcons.svg("folder")+"</span>")+'<bdi>'+esc(bookmarkFolderName(folder))+'</bdi></div>'+bookmarkFolderMenu(folder.id,level+1,seen)).join('')+
   links.map(item=>'<button type="button" data-bookmark-menu-url="'+esc(item.url)+'" style="--bookmark-depth:'+Math.min(level,5)+("\"><span aria-hidden=\"true\">"+KinanIcons.svg("star-filled")+"</span><span>")+'<bdi>'+esc(localText(item.title,'siteFallback'))+'</bdi></span></button>').join('');
}
function bookmarkEntryMarkup(entry){
  if(entry.kind==='folder')return '<div class="bookmark-bar-entry"><button type="button" class="bookmark-bar-item bookmark-bar-folder" data-bookmark-folder="'+esc(entry.id)+'" title="'+esc(bookmarkFolderName(entry.folder))+("\"><span aria-hidden=\"true\">"+KinanIcons.svg("folder")+"</span><span>")+'<bdi>'+esc(bookmarkFolderName(entry.folder))+'</bdi>'+("</span><span aria-hidden=\"true\">"+KinanIcons.svg("chevron-down")+"</span></button></div>");
  return '<div class="bookmark-bar-entry"><button type="button" class="bookmark-bar-item" data-bookmark-url="'+esc(entry.item.url)+'" title="'+esc(localText(entry.item.title,'siteFallback'))+'\n'+esc(entry.item.url)+("\"><span aria-hidden=\"true\">"+KinanIcons.svg("star-filled")+"</span><span>")+'<bdi>'+esc(localText(entry.item.title,'siteFallback'))+'</bdi></span></button></div>';
}
function fitBookmarkBar(){
  const bar=$('bookmarkBar'),items=bar?.querySelector('.bookmark-bar-items'),manage=bar?.querySelector('.bookmark-bar-manage'),more=bar?.querySelector('.bookmark-bar-more');
  if(!bar||!items||!manage||!more||bar.hidden)return;
  const entries=[...items.children];entries.forEach(entry=>{entry.hidden=false});more.hidden=false;
  const available=Math.max(0,items.clientWidth);bookmarkBarWidth=available;
  const widths=entries.map(entry=>entry.getBoundingClientRect().width);
  let used=0,overflow=false;
  for(const [index,entry] of entries.entries()){
    if(overflow){entry.hidden=true;continue}
    const width=widths[index];
    if(used+width>available){entry.hidden=true;overflow=true}else used+=width+4;
  }
  more.hidden=!overflow;
  // A folder shows its arrow only when its name is cut short.
  for(const entry of entries){const b=entry.querySelector('.bookmark-bar-folder'),label=b&&b.children[1];if(b&&label)b.classList.toggle('is-clipped',label.scrollWidth>label.clientWidth)}
}
function closeBookmarkBarMenu(){
  const menu=$('bookmarkBarMenu');if(menu&&!menu.hidden){menu.hidden=true;delete menu.dataset.folder;delete menu.dataset.more;overlay(!!activeModal||!$('menu').hidden||!$('tabContext').hidden)}
}
function openBookmarkBarMenu(content,anchor){
  const menu=$('bookmarkBarMenu');if(!menu)return;
  menu.innerHTML=content||'<p class="bookmark-menu-empty">'+esc(t('bookmarkFolderEmpty'))+'</p>';
  menu.hidden=false;
  positionChromePopover(menu,anchor||$('bookmarkBar'));
  overlay(true);
}
let bookmarkBarSignature='',bookmarkBarWidth=-1;
function renderBookmarkBar(){
  const bar=$('bookmarkBar');if(!bar)return;
  const signature=JSON.stringify([locale,browser.bookmarks,browser.bookmarkFolders]);
  // Unchanged bookmarks: measure again only when the bar's width changed (measuring forces a layout per entry).
  if(signature===bookmarkBarSignature){const items=bar.querySelector('.bookmark-bar-items');if(!bar.hidden&&items&&items.clientWidth!==bookmarkBarWidth)fitBookmarkBar();return}
  bookmarkBarSignature=signature;closeBookmarkBarMenu();
  const folders=(browser.bookmarkFolders||[]).filter(folder=>!folder.parentId);
  const folderIds=new Set((browser.bookmarkFolders||[]).map(folder=>folder.id));
  const links=(browser.bookmarks||[]).filter(item=>!item.folderId||!folderIds.has(item.folderId));
  const entries=[...folders.map(folder=>({kind:'folder',id:folder.id,folder})),...links.map(item=>({kind:'bookmark',item}))];
  bar.innerHTML='<button type="button" class="bookmark-bar-manage" data-bookmark-manage title="'+esc(t('bookmarkManager'))+("\">"+KinanIcons.svg("star")+" <span>")+esc(t('bookmarks'))+'</span></button>'+
   '<div class="bookmark-bar-items">'+entries.map(bookmarkEntryMarkup).join('')+'</div>'+
   '<button type="button" class="bookmark-bar-more" data-bookmark-more title="'+esc(t('bookmarkBarMore'))+("\" hidden>"+KinanIcons.svg("more")+"</button>")+
   '<div id="bookmarkBarMenu" class="bookmark-bar-menu" hidden></div>';
  fitBookmarkBar();
}
