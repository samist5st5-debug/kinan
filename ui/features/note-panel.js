'use strict';
// Site notes panel (moved verbatim from ui/app-panels.js; same global scope, loads right after it).
// Site notes: the pencil in the address bar opens a note for this site or this page. It saves itself
// while you type; "All notes" lists, searches, opens, deletes and exports them.
let noteScope='site',noteData=null,noteSaveTimer=null,notePending=null,notesQuery='',notesGeneration=0,notePanelGeneration=0,noteDraftRevision=0;
let noteSaveQueue=Promise.resolve(true);
function flushNote(){
 if(noteSaveTimer){clearTimeout(noteSaveTimer);noteSaveTimer=null}
 if(!notePending)return noteSaveQueue;
 const draft=notePending;notePending=null;
 const save=async()=>{
  let ok=false;try{ok=await api.noteSet(draft.scope,draft.text,draft.destination)}catch{}
  if(!ok&&!notePending&&draft.revision===noteDraftRevision)notePending=draft;
  if(noteData?.destination===draft.destination&&draft.revision===noteDraftRevision){
   const status=$('notePopover')?.querySelector('[data-note-status]');if(status)status.textContent=t(ok?'noteSaved':'tabActionError');
  }
  if(!ok)notice('tabActionError');
  return ok;
 };
 noteSaveQueue=noteSaveQueue.then(save,save);return noteSaveQueue;
}
function closeNotePanel(){
 notePanelGeneration++;
 const panel=$('notePopover');if(!panel||panel.hidden)return;
 void flushNote();panel.hidden=true;$('siteNoteButton')?.setAttribute('aria-expanded','false');overlay();
}
function notePanelMarkup(){
 const d=noteData||{},note=d[noteScope],other=d[noteScope==='site'?'page':'site'];
 const scope=(id,key,extra='')=>'<button type="button" class="reader-choice'+(noteScope===id?' selected':'')+(d[id]?' has-note':'')+'" data-note-scope="'+id+'" aria-pressed="'+(noteScope===id)+'">'+esc(t(key))+extra+'</button>';
 return '<div class="chrome-popover-heading"><strong>'+esc(t('noteTitle'))+'</strong><button type="button" data-note-close title="'+esc(t('close'))+'" aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button></div>'+
  '<div class="site-info-body note-body"><div class="kx-choices kx-seg reader-seg note-scopes">'+scope('site','noteScopeSite',' <bdi dir="ltr">'+esc(d.site_name||'')+'</bdi>')+scope('page','noteScopePage')+'</div>'+
  '<textarea id="siteNoteText" dir="auto" maxlength="5000" rows="7" placeholder="'+esc(t('notePlaceholder'))+'" aria-label="'+esc(t('noteTitle'))+'">'+esc(note?.text||'')+'</textarea>'+
  '<div class="note-foot"><small data-note-status role="status">'+(other?esc(t(noteScope==='site'?'noteAlsoPage':'noteAlsoSite')):'')+'</small>'+
  '<span><button type="button" data-note-delete'+(note?'':' disabled')+'>'+esc(t('bookmarkExplorerDelete'))+'</button><button type="button" data-note-all>'+esc(t('notesAllTitle'))+'</button></span></div></div>';
}
async function openNotePanel(){
 const panel=$('notePopover');if(!panel)return;
 if(!panel.hidden)return closeNotePanel();
 closeSiteInfo();closeBlockReport();closeReaderSettings();closeDownloadsPopover();hideMenu(true);closeToolbarMore();closeTabContext();
 const generation=++notePanelGeneration,page=current(),pageKey=page?.id+'|'+page?.url;
 // Owner O1: the panel shows at once, saying it is loading (nothing to type into yet), and the note fills it on arrival.
 panel.innerHTML='<p class="kx-note" role="status">'+esc(t('loading'))+'</p>';panel.hidden=false;panel.setAttribute('aria-label',t('noteTitle'));
 $('siteNoteButton').setAttribute('aria-expanded','true');positionChromePopover(panel,$('siteNoteButton'),340);overlay(true);
 const fail=()=>{if(generation===notePanelGeneration&&!panel.hidden){panel.hidden=true;$('siteNoteButton')?.setAttribute('aria-expanded','false');overlay()}};
 if(!await flushNote())return fail();
 let loaded;try{loaded=await api.noteGet()}catch{loaded=null}
 if(generation!==notePanelGeneration||panel.hidden)return;
 if(pageKey!==current()?.id+'|'+current()?.url)return fail();
 noteData=loaded;
 if(!noteData?.available){fail();notice('tabActionError');return}
 noteScope=noteData.page&&!noteData.site?'page':'site';
 panel.innerHTML=notePanelMarkup();positionChromePopover(panel,$('siteNoteButton'),340);
 $('siteNoteText')?.focus();
}
$('siteNoteButton').onclick=()=>void openNotePanel();
$('notePopover').addEventListener('input',e=>{
 if(e.target.id!=='siteNoteText')return;
 notePending={scope:noteScope,text:e.target.value,destination:noteData?.destination,revision:++noteDraftRevision};
 const status=$('notePopover').querySelector('[data-note-status]');if(status)status.textContent=t('noteSaving');
 if(noteSaveTimer)clearTimeout(noteSaveTimer);
 noteSaveTimer=setTimeout(()=>{noteSaveTimer=null;void flushNote()},600);
 const del=$('notePopover').querySelector('[data-note-delete]');if(del)del.disabled=!e.target.value.trim();
});
$('notePopover').addEventListener('click',async e=>{
 const panel=$('notePopover');
 if(e.target.closest('[data-note-close]'))return closeNotePanel();
 const scope=e.target.closest('[data-note-scope]');
 if(scope){const generation=notePanelGeneration;if(!await flushNote()||generation!==notePanelGeneration)return;try{noteData=await api.noteGet()}catch{}if(generation!==notePanelGeneration)return;noteScope=scope.dataset.noteScope;panel.innerHTML=notePanelMarkup();$('siteNoteText')?.focus();return}
 if(e.target.closest('[data-note-delete]')){
  if(!await kinanConfirm(t('noteDeleteAsk'),{confirmLabel:'kxConfirmDelete'}))return;
  notePending={scope:noteScope,text:'',destination:noteData?.destination,revision:++noteDraftRevision};
  const generation=notePanelGeneration;
  const ok=await flushNote();notice(ok?'noteDeleted':'tabActionError');
  if(generation!==notePanelGeneration)return;
  try{noteData=await api.noteGet()}catch{}if(generation!==notePanelGeneration)return;panel.innerHTML=notePanelMarkup();return;
 }
 if(e.target.closest('[data-note-all]')){if(!await flushNote())return;closeNotePanel();void notesManager();}
});
async function notesManager(){
 const generation=++notesGeneration;
 let list=[];try{list=await api.notesList(notesQuery)||[]}catch{notice('tabActionError')}
 if(generation!==notesGeneration)return;
 const date=at=>{try{return at?new Date(at).toLocaleString(locale==='ar'?'ar-SA-u-ca-gregory-nu-latn':'en-GB',{dateStyle:'medium',timeStyle:'short'}):''}catch{return ''}};
 const rows=list.length?list.map(n=>'<div class="notes-row" data-note-key="'+esc(n.key)+'"><div class="notes-info"><small>'+esc(t(n.scope==='page'?'noteScopePage':'noteScopeSite'))+' · <bdi dir="ltr">'+esc(n.target)+'</bdi>'+(n.updatedAt?' · '+esc(date(n.updatedAt)):'')+'</small>'+
   '<p dir="auto">'+esc(n.text.slice(0,600))+'</p></div><div class="sessions-actions">'+
   (n.url?'<button type="button" data-notes-open="'+esc(n.url)+'">'+esc(t('sessionsOpen'))+'</button>':'')+'<button type="button" data-notes-delete>'+esc(t('bookmarkExplorerDelete'))+'</button></div></div>').join(''):
   (notesQuery?emptyStateHTML('search','bookmarkExplorerNoResults',''):emptyStateHTML('sticky-note','notesEmpty','notesEmptyHint'));
 // UX audit 2026-12-11 (item 6): «تصدير» only when there is a note to export.
 const exportHidden=!list.length&&!notesQuery;
 if(activeModal==='notes'){const box=$('dialogRoot').querySelector('.notes-list');if(box){box.innerHTML=rows;const ex=$('dialogRoot').querySelector('[data-notes-export]');if(ex&&!notesQuery)ex.hidden=exportHidden;return}}
 showDialog('<h2>'+esc(t('notesAllTitle'))+'</h2><div class="sessions-save"><input id="notesSearch" type="search" value="'+esc(notesQuery)+'" placeholder="'+esc(t('notesSearch'))+'" aria-label="'+esc(t('notesSearch'))+'">'+
  '<button type="button" data-notes-export'+(exportHidden?' hidden':'')+'>'+esc(t('notesExport'))+'</button></div><div class="sessions-list notes-list" role="list">'+rows+'</div>','notes');
 $('notesSearch')?.focus();
}
$('dialogRoot').addEventListener('input',e=>{if(activeModal==='notes'&&e.target.id==='notesSearch'){notesQuery=e.target.value.slice(0,200);void notesManager()}});
$('dialogRoot').addEventListener('click',async e=>{
 if(activeModal!=='notes')return;
 const open=e.target.closest('[data-notes-open]');if(open){closeDialog();api.newTab(open.dataset.notesOpen).catch(()=>{});return}
 if(e.target.closest('[data-notes-delete]')){
  const key=e.target.closest('[data-note-key]')?.dataset.noteKey;if(!key||!await kinanConfirm(t('noteDeleteAsk'),{confirmLabel:'kxConfirmDelete'}))return;
  const ok=await api.noteDelete(key).catch(()=>false);notice(ok?'noteDeleted':'tabActionError');void notesManager();return;
 }
 if(e.target.closest('[data-notes-export]')){
  const result=await api.notesExport().catch(()=>({status:'failed'}));
  if(result?.status==='saved')notice('notesExported');else if(result?.status==='empty')notice('notesEmpty');else if(result?.status!=='cancelled')notice('tabActionError');
 }
});
