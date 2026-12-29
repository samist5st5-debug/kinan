'use strict';
/* KINAN shell UI, part of app.js: password save offer, clearing browsing data and dialogs.
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html. */
// Save / update offer for what was typed into a form. It stays until answered: Save (or Update),
// Not now, or Never for this site. Leaving the site, Escape, a click elsewhere or another tab only
// tuck it behind the key in the address bar, which brings it back (Chrome's behaviour).
function AUTOFILL_ORIGIN(url){try{const u=new URL(url);return /^https?:$/.test(u.protocol)?u.origin:''}catch{return ''}}
function autofillOfferExpired(c){return Date.now()-(c.receivedAt||0)>600000} // the browser forgets an unanswered offer after 10 minutes
function showAutofillCandidate(candidate){
 if(browser.private||!candidate?.token||candidate.tabId!==browser.activeId)return;
 candidate.receivedAt=candidate.receivedAt||Date.now();
 if(pendingAutofillCandidate){autofillCandidateQueue.push(candidate);return}
 pendingAutofillCandidate=candidate;
 renderAutofillBubble();
}
function renderAutofillBubble(){
 const candidate=pendingAutofillCandidate;if(!candidate)return;
 const category=candidate.category,choices=Array.isArray(candidate.choices)?candidate.choices:[];
 const labels={password:'vaultSavePrompt',payment:'vaultSavePromptPayment',contact:'vaultSavePromptContact',address:'vaultSavePromptAddress',travel:'vaultSavePromptTravel'};
 const update=!!candidate.existingId,title=update?(category==='password'?'vaultUpdatePasswordPrompt':'vaultSavePromptUpdate'):choices.length?'vaultSavePromptWhich':labels[category];
 const panel=$('autofillSaveBubble');
 // Dialog v3 card (app-toolbar.js kd3Head): the site as the chip, the account in a detail well, settings and × at the
 // end of the head, the main action last («Never for this site» a quiet text button).
 const tool=(response,label,icon)=>'<button type="button" class="dialog-close kd3-x" data-vault-response="'+response+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+KinanIcons.svg(icon)+'</button>';
 panel.classList.add('kd3');
 panel.innerHTML=kd3Head({icon:category==='payment'?'coupon':category==='password'?'key':'profile',title:t(title),site:new URL(candidate.origin).hostname,
   close:'<span class="kd3-tools">'+tool('settings',t('settings'),'settings')+tool('dismiss',t('close'),'close')+'</span>'})+
 (choices.length?'<label class="vault-choice kd3-field"><span>'+esc(t('vaultChooseAccount'))+'</span><select data-vault-choice>'+
   choices.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.label)+'</option>').join('')+'<option value="">'+esc(t('vaultNewAccount'))+'</option></select></label>':
   kd3Well({icon:category==='password'?'user-plus':'file',title:candidate.label,meta:candidate.masked||''}))+
 (choices.length&&candidate.masked?'<p class="kd3-body">'+esc(candidate.masked)+'</p>':'')+'<div class="chrome-popover-actions">'+
 (category==='password'?'<button type="button" class="kd3-quiet" data-vault-response="never">'+esc(t('vaultNeverSite'))+'</button>':'')+
 '<button type="button" data-vault-response="dismiss">'+esc(t('vaultDismiss'))+'</button>'+
 '<button type="button" data-vault-response="save" class="primary">'+esc(t(update||choices.length?'vaultUpdateNow':'vaultSaveNow'))+'</button></div>';
 closeDownloadsPopover();panel.hidden=false;
 positionChromePopover(panel,$('address'),360);overlay(true);syncPasswordKey();kd3FitActions(panel);
}
// Tucks the offer away without answering it; the key in the address bar brings it back.
function hideAutofillBubble(){
 const panel=$('autofillSaveBubble');if(!panel||panel.hidden)return;
 panel.hidden=true;overlay();syncPasswordKey();
}
function syncPasswordKey(){
 const key=$('passwordKey');if(!key)return;
 let c=pendingAutofillCandidate;
 if(c&&(autofillOfferExpired(c)||!browser.tabs.some(tab=>tab.id===c.tabId))){
  // Expired, or its tab was closed: the browser has already let it go; move on to the next one.
  pendingAutofillCandidate=null;$('autofillSaveBubble').hidden=true;
  autofillCandidateQueue=autofillCandidateQueue.filter(x=>!autofillOfferExpired(x)&&browser.tabs.some(tab=>tab.id===x.tabId));
  c=null;if(autofillCandidateQueue.length&&autofillCandidateQueue[0].tabId===browser.activeId){showAutofillCandidate(autofillCandidateQueue.shift());return}
 }
 const show=!!c&&c.tabId===browser.activeId&&$('autofillSaveBubble').hidden;
 key.hidden=!show;
 if(show){const label=t(c.existingId&&c.category==='password'?'vaultUpdatePasswordPrompt':c.existingId||c.choices?.length?'vaultSavePromptUpdate':'vaultSavePrompt');key.title=label;key.setAttribute('aria-label',label)}
}
setInterval(()=>{if(pendingAutofillCandidate)syncPasswordKey()},30000);
$('passwordKey').onclick=()=>{if(pendingAutofillCandidate&&pendingAutofillCandidate.tabId===browser.activeId)renderAutofillBubble()};
// Ends the current offer with "Not now" (and any waiting ones when discardQueue).
function closeAutofillBubble(discardQueue=false){
 if($('autofillSaveBubble').hidden&&!pendingAutofillCandidate&&!autofillCandidateQueue.length)return;
 const candidate=pendingAutofillCandidate;pendingAutofillCandidate=null;
 $('autofillSaveBubble').hidden=true;
 if(candidate)api.autofillSaveResponse(candidate.token,false).catch(()=>{});
 if(discardQueue){
  for(const item of autofillCandidateQueue)api.autofillSaveResponse(item.token,false).catch(()=>{});
  autofillCandidateQueue=[];
 }
 overlay(!!activeModal||!$('menu').hidden);syncPasswordKey();
 if(!discardQueue&&autofillCandidateQueue.length&&autofillCandidateQueue[0].tabId===browser.activeId)showAutofillCandidate(autofillCandidateQueue.shift());
}
$('autofillSaveBubble').onclick=async event=>{
 const action=event.target.closest('[data-vault-response]')?.dataset.vaultResponse;
 if(!action||!pendingAutofillCandidate)return;
 const candidate=pendingAutofillCandidate;
 if(action==='settings'){hideAutofillBubble();settingsPanel('autofill');return}
 pendingAutofillCandidate=null;
 const choice=$('autofillSaveBubble').querySelector('[data-vault-choice]')?.value;
 const answer=action==='save'?true:action==='never'?'never':false;
 const ok=await api.autofillSaveResponse(candidate.token,answer,typeof choice==='string'?choice:undefined).catch(()=>false);
 if(action==='never')autofillCandidateQueue=autofillCandidateQueue.filter(x=>x.origin!==candidate.origin);
 closeAutofillBubble(false);
 if(action==='save'){notice(ok?'vaultSaved':'vaultSaveFailed');refresh()}
 if(action==='never')notice(ok?'vaultNeverSaved':'vaultSaveFailed');
};
// "Clear browsing data", as in Brave and Chrome: two tabs. "Clear now" is a time range and what to clear; "Clear on exit"
// is what is cleared every time KINAN closes (always for all time). Cookies and cached files have no time in Electron,
// so "Clear now" offers them only with "All time" (KINAN never clears more than asked).
const CLEAR_RANGES=['quarter','hour','day','week','month','all'],CLEAR_TYPES=['history','downloads','cookies','cache','permissions'];
const CLEAR_KEYS={history:'clearDataHistory',downloads:'clearDataDownloads',cookies:'clearDataCookies',cache:'clearDataCache',permissions:'clearDataPermissions'};
function clearDataDialog(preset='history'){
  if(browser.private){notice('clearDataPrivate');return}
  const range=['all','cookies','cache'].includes(preset)?'all':'hour';
  const row=(name,id,checked,extra='')=>'<label class="clear-data-type"><input type="checkbox" name="'+name+'" value="'+id+'"'+(checked?' checked':'')+'><span><strong>'+esc(t(CLEAR_KEYS[id]))+'</strong>'
    +'<small data-cd-note="'+id+'">'+esc(t('clearNote_'+id))+'</small>'
    +(id==='history'?'<small>'+esc(t('clearHistoryCopiesNote'))+'</small>':'')+extra+'</span></label>';
  const onlyAll=id=>['cookies','cache'].includes(id)?'<small class="cd-all-only" data-all-only="'+id+'" hidden>'+esc(t('clearDataAllOnly'))+'</small>':'';
  showDialog('<form id="clearDataForm" class="clear-data-form" data-tab="now"><h2 class="cd-title">'+esc(t('clearDataTitle'))+'</h2>'
    +'<div class="cd-tabs" role="tablist"><button type="button" role="tab" class="cd-tab" data-cd-tab="now" aria-selected="true">'+esc(t('clearTabNow'))+'</button>'
    +'<button type="button" role="tab" class="cd-tab" data-cd-tab="exit" aria-selected="false">'+esc(t('clearTabExit'))+'</button></div>'
    +'<div class="cd-pane" data-cd-pane="now"><div class="cd-chips" role="radiogroup" aria-label="'+esc(t('clearDataRange'))+'">'
    +CLEAR_RANGES.map(r=>'<button type="button" role="radio" class="cd-chip" data-cd-range="'+r+'" aria-checked="'+(r===range)+'">'+esc(t('clearRange_'+r))+'</button>').join('')+'</div>'
    +'<input type="hidden" name="range" value="'+range+'">'
    +'<div class="clear-data-types">'+CLEAR_TYPES.map(id=>row('types',id,id===preset||preset==='all',onlyAll(id))).join('')+'</div>'
    +'<label class="clear-data-type"><input type="checkbox" name="renewRecovery"><span><strong>'+esc(t('historyRecoveryOption'))+'</strong><small>'+esc(t('historyRecoveryScope'))+'</small></span></label>'
    +'<p class="cd-hint" data-clear-result role="alert" hidden></p></div>'
    +'<div class="cd-pane" data-cd-pane="exit" hidden><p class="cd-hint">'+esc(t('clearExitNote'))+'</p>'
    +'<p class="cd-hint" role="status" data-exit-status></p><button type="button" data-exit-retry hidden>'+esc(t('clearExitRetry'))+'</button>'
    +'<div class="clear-data-types">'+CLEAR_TYPES.map(id=>row('exitTypes',id,false)).join('')+'</div></div>'
    +'<div class="modalactions" data-cd-actions="now"><button type="submit" class="primary danger">'+KinanIcons.svg('trash')+' '+esc(t('clearDataNow'))+'</button><button type="button" data-close-dialog>'+esc(t('cancel'))+'</button></div>'
    +'<div class="modalactions" data-cd-actions="exit" hidden><button type="submit" class="primary">'+esc(t('clearExitSave'))+'</button><button type="button" data-close-dialog>'+esc(t('cancel'))+'</button></div></form>','clear-data');
  const form=$('clearDataForm');
  form.querySelector('input[name="types"][value="history"]').addEventListener('change',()=>syncRecoveryOption(form));
  syncClearDataForm();
  void loadClearOnExit($('clearDataForm'));
}
function setExitState(form,state){
  form.dataset.exitState=state;
  for(const control of form.querySelectorAll('input[name="exitTypes"],[data-cd-actions="exit"] button[type="submit"]'))control.disabled=state!=='ready';
}
async function loadClearOnExit(form){
  if(!form||form.dataset.exitState==='loading')return;
  const status=form.querySelector('[data-exit-status]'),retry=form.querySelector('[data-exit-retry]');
  setExitState(form,'loading');
  retry.hidden=true;status.hidden=false;status.textContent=t('loading');
  let saved;
  try{saved=await api.clearOnExitGet()}catch{}
  if(!form.isConnected||form!==$('clearDataForm'))return;
  if(!CLEAR_TYPES.every(id=>typeof saved?.[id]==='boolean')){
    setExitState(form,'failed');status.textContent=t('clearExitReadFailed');retry.hidden=false;return;
  }
  for(const box of form.querySelectorAll('input[name="exitTypes"]'))box.checked=saved[box.value];
  status.hidden=true;setExitState(form,'ready');
}
let clearCountRequest=0;
async function updateClearCounts(form){
  const request=++clearCountRequest,range=form.elements.range.value;
  const notes=['history','downloads'].map(id=>[id,form.querySelector('[data-cd-pane="now"] [data-cd-note="'+id+'"]')]);
  for(const [id,note] of notes)note.textContent=t('clearNote_'+id);
  const info=await api.privacySummary?.(range).catch(()=>null);
  if(!info||request!==clearCountRequest||!form.isConnected||form.elements.range.value!==range)return;
  for(const [id,note] of notes){
    if(Number.isFinite(info[id]))note.textContent=t('clearCount_'+id).replace('{n}',info[id]);
  }
}
function syncRecoveryOption(form){
  const box=form.elements.renewRecovery;
  box.disabled=form.elements.range.value!=='all'||!form.querySelector('input[name="types"][value="history"]').checked;
  if(box.disabled)box.checked=false;
}
function syncClearDataForm(){
  const form=$('clearDataForm');if(!form)return;
  syncRecoveryOption(form);
  void updateClearCounts(form);
  const allTime=form.elements.range.value==='all';
  for(const box of form.querySelectorAll('input[name="types"]')){
    const only=box.value==='cookies'||box.value==='cache';
    box.disabled=only&&!allTime;if(box.disabled)box.checked=false;
    const note=form.querySelector('[data-all-only="'+box.value+'"]');if(note)note.hidden=!(only&&!allTime);
    const plain=form.querySelector('[data-cd-note="'+box.value+'"]');if(plain&&only)plain.hidden=only&&!allTime;
  }
}
function showClearDataTab(form,tab){
  form.dataset.tab=tab;
  for(const button of form.querySelectorAll('[data-cd-tab]'))button.setAttribute('aria-selected',String(button.dataset.cdTab===tab));
  for(const pane of form.querySelectorAll('[data-cd-pane]'))pane.hidden=pane.dataset.cdPane!==tab;
  for(const bar of form.querySelectorAll('[data-cd-actions]'))bar.hidden=bar.dataset.cdActions!==tab;
}
$('dialogRoot').addEventListener('click',e=>{
  const form=e.target.closest('#clearDataForm');if(!form)return;
  if(e.target.closest('[data-exit-retry]')){void loadClearOnExit(form);return}
  const tab=e.target.closest('[data-cd-tab]');if(tab){showClearDataTab(form,tab.dataset.cdTab);return}
  const chip=e.target.closest('[data-cd-range]');
  if(chip){
    form.elements.range.value=chip.dataset.cdRange;
    for(const other of form.querySelectorAll('[data-cd-range]'))other.setAttribute('aria-checked',String(other===chip));
    syncClearDataForm();
  }
});
$('dialogRoot').addEventListener('submit',e=>{
  if(e.target.id!=='clearDataForm')return;
  e.preventDefault();
  const form=e.target,button=form.querySelector('[data-cd-actions]:not([hidden]) button[type="submit"]');
  const failed=()=>{notice('kxOperationFailed');if(button)button.disabled=false};
  if(button)button.disabled=true;
  if(form.dataset.tab==='exit'){
    if(form.dataset.exitState!=='ready')return;
    setExitState(form,'saving');
    const settings=Object.fromEntries(CLEAR_TYPES.map(id=>[id,!!form.querySelector('input[name="exitTypes"][value="'+id+'"]')?.checked]));
    api.clearOnExitSet(settings).catch(()=>null).then(result=>{
      if(!form.isConnected)return;
      setExitState(form,'ready');
      if(!result?.ok){failed();return}
      if(form.dataset.tab==='exit')closeDialog();
      notice('clearExitSaved');
    });
    return;
  }
  const types=[...form.querySelectorAll('input[name="types"]:checked')].map(x=>x.value);
  if(!types.length){notice('clearDataNothing');if(button)button.disabled=false;return}
  const report=form.querySelector('[data-clear-result]');
  const controls=form.querySelectorAll('[data-cd-tab],[data-cd-range],input[name="types"]');
  if(form.dataset.clearing)return;
  form.dataset.clearing='true';report.hidden=true;
  for(const control of controls)control.disabled=true;
  const recovery=form.elements.renewRecovery;
  const renewRecovery=recovery.checked&&!recovery.disabled;
  recovery.disabled=true;recovery.checked=false;
  api.clearBrowsingData({range:form.elements.range.value,types,...(renewRecovery?{renewRecovery}: {})}).then(result=>{
    const outcome={done:'historyRecoveryDone',partial:'historyRecoveryPartial',failed:'historyRecoveryFailed',cancelled:'historyRecoveryCancelled'}[result?.recovery];
    if(result?.ok&&!result.skipped?.length){
      if(form.isConnected)closeDialog();
      refresh();notice(outcome||'clearDataDone');return;
    }
    const lines=outcome?[t(outcome)]:[];
    if(result?.error==='read-only')lines.push(t('clearReadOnly'));
    for(const [field,key] of [['cleared','clearCompleted'],['pending','clearNotSaved'],['failed','clearIncomplete'],['skipped','clearSkipped']]){
      const labels=result?.[field]?.map(id=>t(CLEAR_KEYS[id]));
      if(labels?.length)lines.push(t(key).replace('{items}',labels.join(locale==='ar'?'، ':', ')));
    }
    if(!lines.length)lines.push(t('kxOperationFailed'));
    if(!form.isConnected){notice(lines.join(' '));return}
    // Leave only unconfirmed choices ticked for an explicit retry.
    for(const box of form.querySelectorAll('input[name="types"]'))if(result?.cleared?.includes(box.value))box.checked=false;
    if(result?.error!=='read-only')lines.push(t('clearRetryHint'));
    report.textContent=lines.join(' ');report.hidden=false;
  }).catch(failed).finally(()=>{
    delete form.dataset.clearing;
    if(!form.isConnected)return;
    for(const control of controls)control.disabled=false;
    syncClearDataForm();if(button)button.disabled=false;
  });
});
function closeDialog(){
  kex.flushGradient?.(); // a colour still being dragged or nudged in the picker is saved as its window closes
  if(activeModal==='kinan-box'&&kinanBox)answerKinanBox(kinanBox.cancelId,false);
  if(activeModal==='download-manager')downloadUndo.flush();
  if(activeModal==='history-search'){historyUndo.flush();historyQueryVersion++;historyIconObserver?.disconnect();historyIconObserver=null}
  closeHistoryRowMenu(); // the ⋮ menu of a history row floats on <body>, not in the dialog
  activeModal=null;
  for(const id of ['browserChrome','homeView','settingsView','bookmarkExplorerView','quickSidebar'])$(id).inert=false;
  $('dialogRoot').replaceChildren();$('customizeModal').replaceChildren();
  overlay(!$('menu').hidden);
  // UI audit B6 (focus-return.js): back to the control that opened the sheet, also after a press on the shade outside it.
  KinanFocus.closed(null,{opener:returnFocusTo});
  returnFocusTo=null;
}
function library(){return kex.openCustomize('customize')}

function bookmarksManager(){
  const folders=browser.bookmarkFolders||[],bookmarks=browser.bookmarks||[];
  const selectChoices=[{id:'',name:t('bookmarkUnfiled')},...folders];
  const opts=selected=>selectChoices.map(folder=>
    '<option value="'+esc(folder.id)+'" '+((selected||'')===folder.id?'selected':'')+'>'+esc(folder.name)+'</option>').join('');
  let html='<h2>'+esc(t('bookmarkManager'))+'</h2>'+
    '<section class="bookmarks-folders"><h3>'+esc(t('bookmarkFolders'))+'</h3>'+
    '<form id="newBookmarkFolder" class="bookmark-folder-form"><input maxlength="50" name="name" required aria-label="'+esc(t('bookmarkFolderName'))+'" placeholder="'+esc(t('bookmarkFolderName'))+'">'+
    '<button type="submit">'+esc(t('bookmarkNewFolder'))+'</button></form>';
  html+=folders.map(folder=>
    '<div class="bookmark-folder-row"><form data-bookmark-rename="'+esc(folder.id)+'" class="bookmark-rename-form">'+
      '<input required maxlength="50" name="name" aria-label="'+esc(t('bookmarkFolderName'))+'" value="'+esc(folder.name)+'">'+
      '<button type="submit">'+esc(t('bookmarkRename'))+'</button></form>'+
      '<button data-folder-delete="'+esc(folder.id)+'" type="button" title="'+esc(t('bookmarkDeleteFolder'))+("\">"+KinanIcons.svg("close")+"</button></div>")).join('');
  html+='</section><section class="bookmarks-manage-list"><h3>'+esc(t('bookmarks'))+'</h3>';
  html+=bookmarks.length?bookmarks.map((b,i)=>
    '<div class="bookmark-manage-row"><div class="bookmark-manage-details"><strong>'+esc(localText(b.title,'siteFallback'))+'</strong>'+
      '<small dir="ltr">'+esc(b.url)+'</small></div>'+
      '<select data-bookmark-move="'+i+'" aria-label="'+esc(t('bookmarkMove'))+'">'+opts(b.folderId)+'</select>'+
      '<button data-remove-bookmark="'+i+'" type="button" title="'+esc(t('bookmarkRemove'))+("\">"+KinanIcons.svg("close")+"</button></div>")).join(''):
    '<p class="bookmark-empty">'+esc(t('bookmarkEmpty'))+'</p>';
  html+='</section><div class="modalactions">'+
    '<button data-bookmark-import type="button">'+esc(t('bookmarkImport'))+'</button>'+
    '<button data-bookmark-export type="button">'+esc(t('bookmarkExport'))+'</button>'+
    '<button data-close-dialog type="button" class="primary">'+esc(t('done'))+'</button></div>';
  showDialog(html,'bookmarks-manager');
}
async function reloadBookmarkManager(){
  browser=await api.state();
  if(activeModal==='bookmarks-manager')bookmarksManager();
}
function addSiteDialog(){
  const body='<form id="singleSiteForm" class="single-site-form">'+
    '<label>'+esc(t('siteName'))+'<input id="newSiteName" name="name" maxlength="60" autocomplete="off" required placeholder="'+esc(t('siteName'))+'"></label>'+
    '<label>'+esc(t('siteAddress'))+'<input id="newSiteUrl" name="url" type="url" dir="ltr" required autocomplete="url" placeholder="https://example.com"></label>'+
    '<label>'+esc(t('selectCustomIcon'))+'<input id="newSiteIcon" name="icon" type="file" accept="image/png,image/jpeg,image/webp,image/x-icon"></label>'+
    '<div class="modalactions"><button type="submit" class="primary">'+esc(t('add'))+'</button>'+
    '<button type="button" data-close-dialog>'+esc(t('cancel'))+'</button></div></form>';
  showDialog('<h2>'+esc(t('siteNew'))+'</h2>'+body,'add-site');
  $('newSiteName')?.focus();
}
function readCustomIcon(input){
  const file=input?.files?.[0];
  if(!file)return Promise.resolve('');
  if(!/^image\/(png|jpeg|webp|x-icon|vnd.microsoft.icon)$/.test(file.type)||file.size>2*1024*1024)return Promise.resolve('');
  return new Promise(resolve=>{
    const reader=new FileReader();
    reader.onerror=()=>resolve('');
    reader.onload=()=>{
      const image=new Image();image.onload=()=>{
        const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;
        const ctx=canvas.getContext('2d');ctx.clearRect(0,0,64,64);
        const scale=Math.min(64/image.width,64/image.height),w=image.width*scale,h=image.height*scale;
        ctx.drawImage(image,(64-w)/2,(64-h)/2,w,h);
        const output=canvas.toDataURL('image/png');resolve(output.length<650000?output:'');
      };image.onerror=()=>resolve('');image.src=String(reader.result||'');
    };reader.readAsDataURL(file);
  });
}
function wallpaperSettings(){return kex.openCustomize('background')}
function settingsPanel(section='profile'){return kex.openSettings(section)}

function menuSection(label,actions){return '<div class="flyout-group"><h4>'+esc(t(label))+'</h4>'+actions.map(([key,title])=>'<button data-menu-action="'+esc(key)+'">'+esc(t(title))+'</button>').join('')+'</div>'}

function closeTabContext(keepOverlay=false){
  const el=$('tabContext');
  el?.classList.remove('kx-themed-menu'); // even when something else hid the menu (audit 2026-12-06)
  if(!el||el.hidden)return;
  el.hidden=true;el.innerHTML='';tabContextId=null;delete el.dataset.anchorOwner;
  // A themed page/address-bar menu closed with no pick (UI audit B3): main gives the page back its keyboard.
  if(themedMenuSeq){const seq=themedMenuSeq,back=themedMenuFocus;themedMenuSeq=0;themedMenuFocus=null;if(!keepOverlay)themedFieldBack(back);else themedMenuField=null;void api.themedMenuPick(seq,null).catch(()=>{})}
  if(!keepOverlay)overlay(!!activeModal||!$('menu').hidden);
}
// A row action: the motion system's expanding button (ui/kinan-motion.js action): icon at rest, a short visible word when
// pointed at or focused, the full words as its description; delete is the danger action.
const ROW_SHORT={downloadRemove:'kmRemove',downloadCancel:'kmCancel',downloadShowFolder:'kmFolder',downloadOpenSite:'kmSource',pdfHomeEditPicture:'pdfEditAction'};
const rowIcon=(attrs,key,kind)=>{
  const icons={folder:'folder',open:'open-external',delete:'trash',file:'file',pause:'pause',resume:'play',cancel:'close',pdf:'pdf-editor',reload:'reload'};
  return KinanMotion.action({attrs,label:t(ROW_SHORT[key]||key),desc:t(key),name:icons[kind]||kind,danger:kind==='delete'});
};
let historyRows=[],historySelection=new Set(),historyQueryVersion=0,historyIconObserver=null;
