'use strict';
// Browsing history dialog (moved verbatim from ui/app-managers.js; same global scope, loads right after it).
// Browsing history: the dialog is grouped by day (Brave's) and the «keep local history» choice sits in its header.
// The main menu's history row opens the recent items in a cascade (ui/kinan-experience.js); Ctrl+H opens this dialog.
// A private window has no history: the retention row is hidden.
const RETENTION_OPTIONS=['hour','day','week','month','3month','year','unlimited'];
const historyDayFmt=new Intl.DateTimeFormat(locale==='ar'?'ar-u-nu-latn':'en',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const historyTimeFmt=new Intl.DateTimeFormat(locale==='ar'?'ar-u-nu-latn':'en',{hour:'numeric',minute:'2-digit'});
// The shell can stay open without another navigation or state notification.
// Use the duration resolved by main and one timer per visible list. A visit
// exactly at the cutoff still qualifies, just as in history-query.
const historyExpiryTimers=new Map();
function cancelHistoryExpiry(refreshList){
  clearTimeout(historyExpiryTimers.get(refreshList)?.timer);
  historyExpiryTimers.delete(refreshList);
}
function checkHistoryExpiry(){
  // A suspended window may regain focus before a delayed timer runs.
  const now=Date.now();
  for(const [refreshList,{deadline}] of historyExpiryTimers){
    if(deadline>now)continue;
    cancelHistoryExpiry(refreshList);
    refreshList();
  }
}
window.addEventListener('focus',checkHistoryExpiry);
function visibleVisits(rows,refreshList){
  cancelHistoryExpiry(refreshList);
  if(browser.private||!Array.isArray(rows))return [];
  const duration=browser.historyRetentionMs;
  if(!duration)return rows;
  const now=Date.now(),since=now-duration;
  const kept=rows.filter(row=>Number(row.at||0)>=since);
  if(kept.length){
    const deadline=Math.min(...kept.map(row=>Number(row.at||0)))+duration+1;
    // Longer retention periods can exceed Chromium's maximum timeout.
    const arm=()=>{
      const delay=Math.min(deadline-Date.now(),2147483647);
      const timer=setTimeout(()=>{
        if(Date.now()<deadline)arm();
        else checkHistoryExpiry();
      },delay);
      historyExpiryTimers.set(refreshList,{deadline,timer});
    };
    arm();
  }
  return kept;
}
function historyDayKey(at){const d=new Date(at);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function historyDayLabel(at){
  const text=historyDayFmt.format(at),today=historyDayKey(Date.now()),day=historyDayKey(at);
  if(day===today)return t('historyToday')+' - '+text;
  if(day===historyDayKey(Date.now()-86400000))return t('historyYesterday')+' - '+text;
  return text;
}
function historyManager(){
  historySelection=new Set();closeHistoryRowMenu();
  const keepRow=browser.private?'':
    '<div class="history-keep"><div class="history-keep-text"><label for="historyRetention">'+esc(t('historyKeepTitle'))+'</label><p>'+esc(t('historyKeepNote'))+'</p></div>'+
    '<select id="historyRetention" aria-label="'+esc(t('historyKeepTitle'))+'">'+
    RETENTION_OPTIONS.map(o=>'<option value="'+o+'">'+esc(t('historyKeep_'+o))+'</option>').join('')+'</select></div>';
  const h='<h2>'+esc(t('history'))+'</h2>'+keepRow+
    '<div class="history-filters">'+
    '<input id="historySearch" type="search" placeholder="'+esc(t('historySearch'))+'">'+
    '<select id="historyPeriod"><option value="all">'+esc(t('historyAll'))+'</option>'+
      '<option value="today">'+esc(t('historyToday'))+'</option>'+
      '<option value="week">'+esc(t('historyWeek'))+'</option></select></div>'+
    '<div class="history-selection"><label><input id="historySelectAll" type="checkbox" aria-label="'+esc(t('historySelectAll'))+'">'+esc(t('historySelectAll'))+'</label>'+KinanMotion.confirmHTML('<button type="button" class="" id="historyDeleteSelected" disabled>'+esc(t('historyDeleteSelected'))+'</button>',{ask:'',no:t('cancel'),yes:t('kmDelete')})+'<span id="historySelectionCount" role="status"></span></div>'+
    '<div id="historyResultList" class="browser-management-list history-groups"></div>';
  showDialog(h,'history-search');
  const sel=$('historyRetention');if(sel)sel.value='unlimited';
  void loadHistoryRetention();
  refreshHistoryResults();
}
// The choice is denied in a private window (it is a general setting), so the row is hidden there
// and the default answer keeps the select on «دائمًا».
async function loadHistoryRetention(){
  const sel=$('historyRetention');if(!sel)return;
  try{const value=await api.historyRetentionGet?.();
    if(RETENTION_OPTIONS.includes(value))sel.value=value;
  }catch{sel.value='unlimited'}
}
document.addEventListener('click',event=>{if(event.target.closest('[data-history-retry]'))void refreshHistoryResults()});
function historyKey(item){return JSON.stringify([item.url,item.at])}
// One visit dropped from its ⋮ menu: removal with Undo (KinanMotion.undoList, like the clipboard). The row slips out at
// once and stays out of every redraw; the visit leaves the history when the toast's time runs out or the list closes.
const historyPending=new Set();
const historyUndo=KinanMotion.undoList({message:'noticeHistoryRemoved',
 commit:list=>{for(const {url,at,key} of list)api.historyRemove(url,at).then(ok=>{historyPending.delete(key);if(!ok)notice('tabActionError')}).catch(()=>{historyPending.delete(key);notice('tabActionError')})},
 restore:list=>{for(const {key} of list)historyPending.delete(key);if(activeModal==='history-search')void refreshHistoryResults()}});
async function removeHistoryVisit(index,at){
  const item=historyRows[index],row=document.querySelector('[data-history-more="'+index+'"]')?.closest('.history-day-row');
  if(!item||String(item.at)!==at)return;
  const key=historyKey(item);historyPending.add(key);
  await historyUndo.remove({url:item.url,at:item.at,key},row);
  if(activeModal==='history-search')paintHistoryRows(historyRows,++historyQueryVersion,!!($('historySearch').value.trim()||$('historyPeriod').value!=='all'));
}
function syncHistorySelection(){
  const all=$('historySelectAll');if(!all)return;
  const count=historyRows.filter(x=>historySelection.has(historyKey(x))).length;
  all.checked=historyRows.length>0&&count===historyRows.length;all.indeterminate=count>0&&!all.checked;all.disabled=!historyRows.length;
  $('historyDeleteSelected').disabled=!count;
  $('historySelectionCount').textContent=count?String(count)+' / '+historyRows.length:'';
}
// Asks in place (KinanMotion.confirm) with the count of the moment.
async function deleteHistorySelection(){
  const items=historyRows.filter(x=>historySelection.has(historyKey(x)));
  if(!items.length||!await KinanMotion.confirm($('historyDeleteSelected'),{ask:t('kmAskDeleteN').replace('{n}',new Intl.NumberFormat(locale).format(items.length))}))return;
  const ok=await api.historyRemoveSelected(items.map(({url,at})=>({url,at}))).catch(()=>false);
  if(!ok)return notice('error');historySelection.clear();await refreshHistoryResults();
}
async function refreshHistoryResults(){
  const node=$('historyResultList');if(!node)return;
  cancelHistoryExpiry(expireHistoryRows);
  closeHistoryRowMenu();
  const version=++historyQueryVersion,query=$('historySearch')?.value||'',period=$('historyPeriod')?.value||'all';
  node.setAttribute('aria-busy','true');
  node.innerHTML='<p role="status">'+esc(t('historyLoading'))+'</p>';
  let rows;
  try{rows=await api.historyQuery(query,period)}catch{
    if(version===historyQueryVersion&&node.isConnected){node.setAttribute('aria-busy','false');node.innerHTML='<p role="alert">'+esc(t('historyLoadError'))+'</p><button type="button" data-history-retry>'+esc(t('historyRetry'))+'</button>'}
    return;
  }
  if(version!==historyQueryVersion||activeModal!=='history-search'||!$('historyResultList'))return;
  node.setAttribute('aria-busy','false');
  paintHistoryRows(rows,version,!!(query.trim()||period!=='all'));
}
function expireHistoryRows(){
  const list=$('historyResultList');
  if(activeModal!=='history-search'||!list?.querySelector('[data-history-visit]'))return;
  closeHistoryRowMenu();
  paintHistoryRows(historyRows,++historyQueryVersion,!!($('historySearch').value.trim()||$('historyPeriod').value!=='all'));
}
function paintHistoryRows(rows,version,searched){
  historyRows=visibleVisits(rows,expireHistoryRows).filter(x=>!historyPending.has(historyKey(x)));rows=historyRows;
  const keys=new Set(rows.map(historyKey));historySelection=new Set([...historySelection].filter(k=>keys.has(k)));
  // Day groups (Brave's): one card per local day, and a thin line joins visits made
  // one after another on the same site. Selection keeps the flat row index.
  let html='',lastKey='',lastDomain='',open=false;
  for(let i=0;i<rows.length;i++){
    const item=rows[i],key=historyDayKey(item.at||0);
    if(!open||key!==lastKey){
      if(open)html+='</section>';
      html+='<section class="history-day"><h3 class="history-day-head">'+esc(historyDayLabel(item.at||0))+'</h3>';
      open=true;lastKey=key;lastDomain='';
    }
    let host='';try{host=new URL(item.url).hostname||''}catch{}
    const linked=!!host&&host===lastDomain;lastDomain=host;
    html+='<div class="browser-management-row history-day-row km-row'+(linked?' history-linked':'')+'" style="--km-n:1">'+
      '<input type="checkbox" data-history-select="'+i+'" aria-label="'+esc(t('historySelectItem')+' '+item.title)+'" '+(historySelection.has(historyKey(item))?'checked':'')+'>'+
      '<span class="history-row-time">'+esc(historyTimeFmt.format(item.at||0))+'</span>'+
      '<span class="history-site-icon" data-history-icon="'+i+'" aria-hidden="true">'+KinanIcons.svg('globe')+'</span>'+
      '<button type="button" class="history-row-main" data-history-visit="'+i+'" data-history-url="'+esc(item.url)+'"><b>'+esc(localText(item.title,'webPage'))+'</b><small dir="ltr">'+esc(host)+'</small></button>'+
      '<span class="km-actions km-over km-keep history-row-actions">'+KinanMotion.action({cls:'history-row-more',attrs:'data-history-more="'+i+'" data-history-url="'+esc(item.url)+'" data-history-at="'+item.at+'" aria-haspopup="menu" aria-expanded="false"',label:t('kmOptions'),desc:t('historyRowMenu'),name:'more'})+'</span></div>';
  }
  if(open)html+='</section>';
  $('historyResultList').innerHTML=html||(searched?emptyStateHTML('search','bookmarkExplorerNoResults','historyNoResultsHint'):emptyStateHTML('history','historyEmpty','historyEmptyHint'));
  const selectionRow=document.querySelector('#dialogRoot .history-selection');if(selectionRow)selectionRow.hidden=!rows.length;
  syncHistorySelection();hydrateHistoryIcons(version);
}
function hydrateHistoryIcons(version){
  historyIconObserver?.disconnect();
  const apply=async node=>{
    const row=historyRows[Number(node.dataset.historyIcon)];if(!row)return;
    const icon=await api.siteIconCached(row.url).catch(()=>'');
    if(version!==historyQueryVersion||!node.isConnected||!icon.startsWith('data:image/png;base64,'))return;
    const img=document.createElement('img');img.src=icon;img.alt='';img.width=18;img.height=18;
    img.onerror=()=>{if(node.isConnected)node.innerHTML=KinanIcons.svg('globe')};node.replaceChildren(img);
  };
  historyIconObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){historyIconObserver.unobserve(entry.target);void apply(entry.target)}},{root:$('historyResultList')?.closest('.modal'),rootMargin:'80px'});
  for(const node of document.querySelectorAll('[data-history-icon]'))historyIconObserver.observe(node);
}
// The row's ⋮ menu (Brave's): open, copy the link, or drop this visit. One popover at a
// time; a stale button (the list moved under it) refuses to act.
let historyRowMenu=null;
function closeHistoryRowMenu(){
  if(historyRowMenu){historyRowMenu.remove();historyRowMenu=null}
  document.querySelectorAll('.history-row-more[aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));
}
function openHistoryRowMenu(button){
  closeHistoryRowMenu();
  const i=button.dataset.historyMore,url=button.dataset.historyUrl,at=button.dataset.historyAt;
  const row=historyRows[Number(i)];if(!row||String(row.at)!==at)return;
  const menu=document.createElement('div');menu.id='historyRowMenu';menu.className='toolbar-more-menu history-row-menu';menu.setAttribute('role','menu');
  menu.innerHTML='<button type="button" data-history-visit="'+i+'" data-history-url="'+esc(url)+'"><span aria-hidden="true">'+KinanIcons.svg('open-external')+'</span>'+esc(t('historyRowOpen'))+'</button>'+
    '<button type="button" data-history-copy="'+esc(url)+'"><span aria-hidden="true">'+KinanIcons.svg('copy')+'</span>'+esc(t('historyRowCopy'))+'</button>'+
    '<button type="button" data-history-delete="'+i+'" data-history-url="'+esc(url)+'" data-history-at="'+at+'"><span aria-hidden="true">'+KinanIcons.svg('trash')+'</span>'+esc(t('historyRemove'))+'</button>';
  menu.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b)return;
    closeHistoryRowMenu();
    if(b.dataset.historyCopy!==undefined){try{await navigator.clipboard.writeText(b.dataset.historyCopy);notice('historyLinkCopied')}catch{notice('kxOperationFailed')}return}
    if(b.dataset.historyVisit!==undefined){const u=b.dataset.historyUrl;if(validURL(u)){closeDialog();api.newTab(u)}return}
    if(b.dataset.historyDelete!==undefined)void removeHistoryVisit(Number(b.dataset.historyDelete),b.dataset.historyAt);
  });
  document.body.append(menu);historyRowMenu=menu;
  button.setAttribute('aria-expanded','true');
  const r=button.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight,margin=8;
  let left=locale==='ar'?r.right-w:r.left;
  left=Math.max(margin,Math.min(innerWidth-w-margin,left));
  let top=r.bottom+6;if(top+h>innerHeight-margin)top=Math.max(margin,r.top-h-6);
  menu.style.left=Math.round(left)+'px';menu.style.top=Math.round(top)+'px';
  menu.querySelector('button')?.focus();
}
