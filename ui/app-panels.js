'use strict';
/* KINAN shell UI, part of app.js: site info, block report, saved sessions, reader mode, site notes and address suggestions.
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html. */
// Block report (the shield button): what the ad blocker stopped on this page,
// the switch for this site, the global switch and saved totals.
let blockReportRefreshTimer=null,blockReportGeneration=0,blockReportShape='';
// Everything that changes the panel's layout; when only numbers change they are
// updated in place, so a page that keeps blocking never makes the panel flicker.
const blockReportShapeOf=r=>JSON.stringify([locale,r.enabled,r.site,r.siteOff,r.private,!!r.count,(r.domains||[]).map(d=>d.domain),!!r.totals]);
function closeBlockReport(){
 const panel=$('adBlockPopover');if(!panel||panel.hidden)return;
 panel.hidden=true;$('adblock')?.setAttribute('aria-expanded','false');
 if(blockReportRefreshTimer){clearTimeout(blockReportRefreshTimer);blockReportRefreshTimer=null}
 overlay();
}
function blockReportMarkup(r){
 const sw=(attrs,checked,disabled)=>'<input type="checkbox" role="switch" '+attrs+(checked?' checked':'')+(disabled?' disabled':'')+'>';
 const num=n=>Number(n||0).toLocaleString();
 let body='<label class="block-report-switch browser-switch"><span>'+esc(t('adBlocker'))+'</span>'+sw('data-block-report-global',r.enabled,false)+'</label>';
 if(!r.enabled)body+='<p class="site-info-note">'+esc(t('blockReportGlobalOff'))+'</p>';
 else if(!r.site)body+='<p class="site-info-note">'+esc(t('blockReportNoSite'))+'</p>';
 else{
  body+=r.siteOff?'<p class="site-info-note">'+esc(t('blockReportSiteOffNote'))+'</p>':
   '<div class="block-report-count"><b data-block-report-count>'+num(r.count)+'</b><span data-block-report-label>'+esc(t(r.count?'blockReportOnPage':'blockReportNoneYet'))+'</span></div>'+
   (r.domains?.length?'<h3>'+esc(t('blockReportTopDomains'))+'</h3><ul class="block-report-domains">'+
    r.domains.map(d=>'<li><span dir="ltr">'+esc(d.domain)+'</span><b data-block-report-domain>'+num(d.count)+'</b></li>').join('')+'</ul>':'');
  body+='<label class="block-report-switch browser-switch"><span>'+esc(t('blockReportSiteToggle'))+' <bdi dir="ltr">'+esc(r.site)+'</bdi></span>'+
   sw('data-block-report-site',!r.siteOff,false)+'</label>';
  body+='<p class="site-info-note">'+esc(t(r.private?'blockReportPrivate':'blockReportReloadNote'))+'</p>';
 }
 if(r.totals)body+='<div class="block-report-totals"><span>'+esc(t('blockReportMonth'))+': <b data-block-report-month>'+num(r.totals.monthCount)+'</b></span>'+
  '<span>'+esc(t('blockReportTotal'))+': <b data-block-report-total>'+num(r.totals.total)+'</b></span></div>';
 if(!r.private)body+='<button type="button" class="site-info-clear" data-block-report-manage>'+KinanIcons.svg('settings')+'<span>'+esc(t('blockReportManage'))+'</span></button>';
 return '<div class="chrome-popover-heading"><strong>'+esc(t('blockReportTitle'))+'</strong>'+
  '<button type="button" data-block-report-close title="'+esc(t('close'))+'" aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button></div>'+
  '<div class="site-info-body">'+body+'</div>';
}
async function paintBlockReport(keepFocus){
 const panel=$('adBlockPopover'),generation=++blockReportGeneration;
 let report;try{report=await api.adblockReport()}catch{report=null}
 if(generation!==blockReportGeneration||panel.hidden)return;
 if(!report){closeBlockReport();notice('kxOperationFailed');return}
 const shape=blockReportShapeOf(report),num=n=>Number(n||0).toLocaleString();
 if(keepFocus&&shape===blockReportShape){
  const set=(sel,value)=>{const node=panel.querySelector(sel);if(node&&node.textContent!==value)node.textContent=value};
  set('[data-block-report-count]',num(report.count));
  panel.querySelectorAll('[data-block-report-domain]').forEach((node,i)=>{const v=num(report.domains[i]?.count);if(node.textContent!==v)node.textContent=v});
  if(report.totals){set('[data-block-report-month]',num(report.totals.monthCount));set('[data-block-report-total]',num(report.totals.total))}
  return;
 }
 blockReportShape=shape;
 const focused=keepFocus&&document.activeElement&&panel.contains(document.activeElement)?
  [...document.activeElement.attributes].find(a=>a.name.startsWith('data-block-report-'))?.name:null;
 panel.innerHTML=blockReportMarkup(report);
 if(focused)panel.querySelector('['+focused+']')?.focus();
}
async function openBlockReport(){
 const panel=$('adBlockPopover');if(!panel)return;
 if(!panel.hidden)return closeBlockReport();
 closeSiteInfo();closeDownloadsPopover();closeTabOverflow();hideMenu(true);closeTabContext();
 const button=$('adblock'),anchor=button&&!button.hidden&&button.getClientRects().length?button:$('toolbarMore');
 closeToolbarMore();
 blockReportShape='';
 panel.innerHTML=blockReportMarkup({enabled:browser.adBlockEnabled!==false,site:'',count:0,domains:[],private:browser.private});
 panel.hidden=false;panel.setAttribute('aria-label',t('blockReportTitle'));
 button?.setAttribute('aria-expanded','true');
 positionChromePopover(panel,anchor,320);overlay(true);
 await paintBlockReport(false);
 if(!panel.hidden)panel.querySelector('[data-block-report-close]')?.focus({focusVisible:false});
}
function queueBlockReportRefresh(){
 if($('adBlockPopover')?.hidden!==false||blockReportRefreshTimer)return;
 blockReportRefreshTimer=setTimeout(()=>{blockReportRefreshTimer=null;void paintBlockReport(true)},700);
}
$('adBlockPopover').addEventListener('click',event=>{
 if(event.target.closest('[data-block-report-close]'))return closeBlockReport();
 if(event.target.closest('[data-block-report-manage]')){closeBlockReport();settingsPanel('privacy')}
});
$('adBlockPopover').addEventListener('change',async event=>{
 const input=event.target;
 if(input.matches('[data-block-report-global]')){
  input.disabled=true;await setAdBlockEnabled(input.checked);void paintBlockReport(true);return;
 }
 if(input.matches('[data-block-report-site]')){
  input.disabled=true;
  const off=!input.checked,ok=await api.adblockSiteOff(off).catch(()=>false);
  notice(ok?(off?'blockReportSiteOffNotice':'blockReportSiteOnNotice'):'kxOperationFailed');
  if(ok)api.reload().catch(()=>{});
  void paintBlockReport(true);
 }
});
// «مانع الإعلانات في هذا الموقع» (owner's map 2026-12-12, Alt+A): the block report's «this site» switch, pressed by the
// keyboard (same channel, notice and reload). Where the switch cannot be used (private window, blocker off, a page that
// is not a site) the report itself opens, which says why.
async function toggleAdblockSite(){
 if(!validURL(current()?.url||''))return void openBlockReport();
 let report;try{report=await api.adblockReport()}catch{report=null}
 if(!report?.site||report.enabled===false)return void openBlockReport();
 const off=!report.siteOff,ok=await api.adblockSiteOff(off).catch(()=>false);
 notice(ok?(off?'blockReportSiteOffNotice':'blockReportSiteOnNotice'):'kxOperationFailed');
 if(ok)api.reload().catch(()=>{});
 void paintBlockReport(true);
}
api.onBlockCount?.(list=>{
 let activeChanged=false;
 for(const pair of list){
  if(!Array.isArray(pair)||!Number.isInteger(pair[1])||pair[1]<0)continue;
  blockCounts.set(pair[0],pair[1]);if(pair[0]===browser.activeId)activeChanged=true;
 }
 if(activeChanged){syncAdBlockButton();queueBlockReportRefresh()}
});
// Named sessions: save this window (or one tab group) under a name and open it again later in a
// new window. Lives in the main menu and in the tab menu's group section.
let sessionsRenaming=null,sessionsGeneration=0;
const sessionDate=at=>{try{return at?new Date(at).toLocaleString(locale==='ar'?'ar-SA-u-ca-gregory-nu-latn':'en-GB',{dateStyle:'medium',timeStyle:'short'}):''}catch{return ''}};
async function sessionsManager(){
  const generation=++sessionsGeneration;
  let list=[];try{list=await api.sessionsList()||[]}catch{notice('tabActionError')}
  if(generation!==sessionsGeneration)return;
  const open=activeModal==='sessions';
  const focus=open?document.activeElement?.closest?.('[data-session-id]')?.dataset.sessionId:null;
  const tabs=(browser.tabs||[]).length;
  const html='<h2>'+esc(t('sessionsTitle'))+'</h2>'+
   (browser.private?'<p class="sessions-note">'+esc(t('sessionsPrivate'))+'</p>':
   '<form id="sessionSaveForm" class="sessions-save"><input name="name" id="sessionName" maxlength="60" required placeholder="'+esc(t('sessionsNamePlaceholder'))+'" aria-label="'+esc(t('sessionsName'))+'">'+
   '<button type="submit" class="primary">'+esc(t('sessionsSaveWindow'))+' ('+tabs+')</button></form>'+
   '<p class="sessions-note">'+esc(t('sessionsHint'))+'</p>')+
   '<div class="sessions-list" role="list">'+(list.length?list.map(item=>'<div class="sessions-row" role="listitem" data-session-id="'+esc(item.id)+'">'+
    (sessionsRenaming===item.id?'<form class="sessions-rename" data-session-rename="'+esc(item.id)+'"><input name="name" maxlength="60" required value="'+esc(item.name)+'" aria-label="'+esc(t('sessionsName'))+'">'+
     '<button type="submit" class="primary">'+esc(t('save'))+'</button><button type="button" data-session-action="cancel-rename">'+esc(t('cancel'))+'</button></form>':
    '<div class="sessions-info"><strong dir="auto">'+esc(item.name)+'</strong><small>'+esc(t('sessionsTabs').replace('{count}',item.tabs).replace('{العدد}',item.tabs))+
     (item.groups?' · '+esc(t('sessionsGroups').replace('{count}',item.groups).replace('{العدد}',item.groups)):'')+(item.savedAt?' · '+esc(sessionDate(item.savedAt)):'')+'</small></div>'+
    '<div class="sessions-actions"><button type="button" class="primary" data-session-action="open">'+esc(t('sessionsOpen'))+'</button>'+
     '<button type="button" data-session-action="update" title="'+esc(t('sessionsUpdateHint'))+'">'+esc(t('sessionsUpdate'))+'</button>'+
     '<button type="button" data-session-action="rename">'+esc(t('bookmarkRename'))+'</button>'+
     '<button type="button" data-session-action="delete">'+esc(t('bookmarkExplorerDelete'))+'</button></div>')+'</div>').join(''):
    emptyStateHTML('archive','sessionsEmpty',browser.private?'':'sessionsEmptyHint'))+'</div>'; // UX audit 2026-12-11 (item 6)
  if(open){
   // Refresh in place: the dialog stays, only its content changes.
   const modal=$('dialogRoot').querySelector('.modal');if(!modal)return;
   const close=modal.querySelector('[data-close-dialog]');modal.innerHTML='';if(close)modal.append(close);modal.insertAdjacentHTML('beforeend',html);
  }else showDialog(html,'sessions');
  const target=sessionsRenaming?$('dialogRoot').querySelector('[data-session-rename] input'):focus?$('dialogRoot').querySelector('[data-session-id="'+CSS.escape(focus)+'"] button'):null;
  if(target){target.focus();if(sessionsRenaming)target.select()}
}
async function saveGroupSession(groupId){
  const group=(browser.groups||[]).find(g=>g.id===groupId);if(!group||browser.private)return;
  const ok=await api.sessionSave(group.name||t('tabDefaultGroup'),groupId).catch(()=>false);
  notice(ok?'sessionsSaved':'tabActionError');
}
$('dialogRoot').addEventListener('submit',async e=>{
  if(activeModal!=='sessions')return;
  const form=e.target;
  if(form.id==='sessionSaveForm'){
   e.preventDefault();const name=String(form.elements.namedItem('name')?.value||'').trim();if(!name)return;
   form.querySelector('button')?.setAttribute('disabled','');
   const ok=await api.sessionSave(name,null).catch(()=>false);notice(ok?'sessionsSaved':'tabActionError');void sessionsManager();return;
  }
  if(form.dataset.sessionRename){
   e.preventDefault();const name=String(form.elements.namedItem('name')?.value||'').trim();if(!name)return;
   const ok=await api.sessionRename(form.dataset.sessionRename,name).catch(()=>false);
   if(!ok)return notice('kxOperationFailed');
   notice('sessionsSaved');sessionsRenaming=null;void sessionsManager();
  }
});
$('dialogRoot').addEventListener('click',async e=>{
  if(activeModal!=='sessions')return;
  const button=e.target.closest('[data-session-action]');if(!button)return;
  const action=button.dataset.sessionAction,id=button.closest('[data-session-id]')?.dataset.sessionId;
  if(action==='cancel-rename'){sessionsRenaming=null;void sessionsManager();return}
  if(!id)return;
  if(action==='rename'){sessionsRenaming=id;void sessionsManager();return}
  if(action==='open'){const ok=await api.sessionOpen(id).catch(()=>false);if(ok)closeDialog();else notice('tabActionError');return}
  if(action==='update'){
   if(!await kinanConfirm(t('sessionsUpdateAsk'),{danger:false,confirmLabel:'kxConfirmOk'}))return;
   const ok=await api.sessionUpdate(id).catch(()=>false);notice(ok?'sessionsSaved':'tabActionError');void sessionsManager();return;
  }
  if(action==='delete'){
   if(!await kinanConfirm(t('sessionsDeleteAsk'),{confirmLabel:'kxConfirmDelete'}))return;
   const ok=await api.sessionDelete(id).catch(()=>false);notice(ok?'commandRemoved':'kxOperationFailed');void sessionsManager();
  }
});
// The Home search box: the same rows under the box (recent searches and pages on focus, filtered while typing, with
// bookmarks; open tabs are the address bar's). Enter on a highlighted row opens it; otherwise the box searches as before.
let homeSuggestions=[],homeSuggestIndex=-1,homeSuggestTimer=0;
// Windows feedback bug 16 (owner, 0.9.166): closing the list (focus leaves the box, Esc) fades it out where it stands
// (.suggest-leaving, home-brave.css) while the dim behind it fades too; it takes no press meanwhile, and typing again keeps
// it at once. Opening a row (now) closes it at once, as before.
const HOME_SUGGEST_FADE_MS=160;let homeSuggestLeave=0;
function leaveHomeSuggest(box,field,now=false){
 if(now||matchMedia('(prefers-reduced-motion: reduce)').matches){stayHomeSuggest(box);hideSuggestCard(box,field);return}
 if(box.classList.contains('suggest-leaving'))return;
 box.classList.add('suggest-leaving');box.setAttribute('aria-hidden','true');
 homeSuggestLeave=setTimeout(()=>{stayHomeSuggest(box);hideSuggestCard(box,field);overlay()},HOME_SUGGEST_FADE_MS);
}
function stayHomeSuggest(box){clearTimeout(homeSuggestLeave);box.classList.remove('suggest-leaving');box.removeAttribute('aria-hidden')}
function closeHomeSuggest(now=false){
 clearTimeout(homeSuggestTimer);homeSuggestions=[];homeSuggestIndex=-1;
 const box=$('homeSuggest');$('query')?.setAttribute('aria-expanded','false');$('query')?.removeAttribute('aria-activedescendant');
 if(!box||box.hidden)return;leaveHomeSuggest(box,$('quickSearch'),now);overlay();
}
function paintHomeSuggest(){
 const box=$('homeSuggest'),input=$('query');if(!box||!input)return;
 const field=$('quickSearch');
 if(!homeSuggestions.length||$("homeView")?.hidden){if(!box.hidden){leaveHomeSuggest(box,field,!!$("homeView")?.hidden);overlay()}input.setAttribute('aria-expanded','false');return}
 stayHomeSuggest(box);showSuggestCard(box,field,suggestRowsHtml(homeSuggestions,homeSuggestIndex,'homeSuggest'));
 const wasHidden=box.hidden;box.hidden=false;input.setAttribute('aria-expanded','true');
 if(homeSuggestIndex>=0)input.setAttribute('aria-activedescendant','homeSuggest'+homeSuggestIndex);else input.removeAttribute('aria-activedescendant');
 if(wasHidden)overlay();
}
function refreshHomeSuggest(){
 const typed=$('query').value;homeSuggestions=typed.trim()?addressMatches(typed,false):recentSuggestions();homeSuggestIndex=-1;
}
$('query').setAttribute('role','combobox');$('query').setAttribute('aria-autocomplete','list');$('query').setAttribute('aria-controls','homeSuggest');$('query').setAttribute('aria-expanded','false');
// 0.9.84: like the address bar, the shell is lifted when the box gets focus, not when the first matches arrive.
// Lifting reparents the shell's view, which on Windows moves the keyboard focus: done after the third letter (the
// first time a match showed up) it cut the typing short.
$('query').addEventListener('focus',()=>{if($('query').dataset.raised!=='1'){$('query').dataset.raised='1';overlay()}refreshHomeSuggest();paintHomeSuggest()});
$('query').addEventListener('input',()=>{clearTimeout(homeSuggestTimer);homeSuggestTimer=setTimeout(()=>{if(document.activeElement!==$('query'))return;refreshHomeSuggest();paintHomeSuggest()},70)});
$('query').addEventListener('keydown',e=>{
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeHomeSuggest();$('query').blur();return}
 if(!homeSuggestions.length||$('homeSuggest').hidden)return;
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  e.preventDefault();const n=homeSuggestions.length;
  homeSuggestIndex=e.key==='ArrowDown'?(homeSuggestIndex+1)%n:(homeSuggestIndex<=0?n-1:homeSuggestIndex-1);paintHomeSuggest();
 }else if(e.key==='Enter'&&homeSuggestIndex>=0){
  e.preventDefault();const s=homeSuggestions[homeSuggestIndex];closeHomeSuggest(true);$('query').blur();void navigateHomeSearch(s.kind==='search'?s.query:s.url);
 }
 else if(e.key==='Delete'&&e.shiftKey&&homeSuggestIndex>=0){e.preventDefault();forgetSuggestion('home',homeSuggestIndex)}
});
$('query').addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==$('query')){closeHomeSuggest();if($('query').dataset.raised==='1'){delete $('query').dataset.raised;overlay()}}},120));
$('homeSuggest').addEventListener('pointerdown',e=>{
 const remove=e.target.closest('[data-suggest-remove]');
 if(remove){e.preventDefault();e.stopPropagation();forgetSuggestion('home',Number(remove.dataset.suggestRemove));return}
 const row=e.target.closest('[data-suggest-index]');if(!row)return;
 e.preventDefault();const s=homeSuggestions[Number(row.dataset.suggestIndex)];closeHomeSuggest(true);$('query').blur();if(s)void navigateHomeSearch(s.kind==='search'?s.query:s.url);
});
function closeDownloadsPopover(){
 const panel=$('downloadsPopover');if(!panel||panel.hidden)return;
 downloadUndo.flush();panel.hidden=true;downloadsPopoverOnly='';$('downloadsToolbar').setAttribute('aria-expanded','false');recentDownloadShape='';
 overlay(!!activeModal||!$('menu').hidden||!$('tabContext').hidden);
 KinanFocus.closed(panel); // UI audit B6: focus goes back to the button that opened the list
}
// only: one download's id, when a finished download shows itself alone (as in Chrome); the button opens the whole list.
function openDownloadsPopover(only=''){
 const panel=$('downloadsPopover');if(!panel.hidden)return closeDownloadsPopover();
 downloadsPopoverOnly=only;
 closeTabOverflow();hideMenu();closeToolbarMore();closeTabContext();
 panel.hidden=false;panel.setAttribute('aria-label',t('downloadRecent'));
 $('downloadsToolbar').setAttribute('aria-expanded','true');markDownloadsSeen();
 // In a narrow window the downloads button can sit in the overflow menu: anchor to that menu's button instead.
 const button=$('downloadsToolbar'),more=$('toolbarMore'),anchor=innerWidth<NARROW_TOOLBAR_WIDTH&&!button.getClientRects().length&&more&&!more.hidden?more:button;
 drawRecentDownloads();positionChromePopover(panel,anchor);overlay(true);
 // UI audit B6: focus moves into the list; a finished download that shows itself (only) takes no focus from the page.
 KinanFocus.opened(panel,{opener:anchor,focus:!only});
}
function downloadBytes(value){
 if(!Number.isFinite(value)||value<0)return '';
 const units=locale==='ar'?['بايت','كيلوبايت','ميجابايت','جيجابايت']:['B','KB','MB','GB'];let n=value,i=0;while(n>=1024&&i<3){n/=1024;i++}
 return n.toFixed(i?1:0)+' '+units[i];
}
