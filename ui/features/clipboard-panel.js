'use strict';
// Clipboard manager panel (moved verbatim from ui/app-panels.js; same global scope, loads right after it).
// Clipboard manager: opt in to save the last 50 copied texts locally, under the address bar in the same
// card as its suggestions (placeSuggestCard over #addressForm). The button (#clipboardButton, after #secure) is
// hidden in a private window by renderBrowser, and every clipboard channel refuses a private window, so the
// manager never opens there. A row pastes its text back to the system clipboard; pin keeps it past the 50 cap.
let clipboardFilter='clipAll';
function clipboardType(text){
 const value=text.trim();
 return /^https?:\/\/\S+$/i.test(value)&&URL.canParse(value)?'clipLinks':'clipText';
}
function positionClipboard(){
 const panel=$('clipboardPanel'),field=$('addressForm');
 if(panel.hidden)return;
 placeSuggestCard(panel,field);
 const rect=field.getBoundingClientRect();
 const width=Math.min(innerWidth-16,Math.max(rect.width,380));
 panel.style.width=width+'px';
 panel.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.left+(rect.width-width)/2))+'px';
 panel.style.maxHeight=Math.max(0,innerHeight-rect.top-8)+'px';
}
new ResizeObserver(positionClipboard).observe($('addressForm'));
window.addEventListener('resize',positionClipboard);
let clipboardItems=[],clipboardQuery='',clipboardIndex=-1,clipboardClearOnClose=false,clipboardOpen=false,clipboardGeneration=0;
function clipboardPanelOpen(){return clipboardOpen&&!!$('clipboardPanel')&&!$('clipboardPanel').hidden}
// Delete with undo (KinanMotion.undoList): the row slips out at once; the item leaves the saved list when the toast's time
// runs out or the panel closes.
const clipboardUndo=KinanMotion.undoList({message:'kmRemovedClip',
 commit:list=>{for(const {item} of list)api.clipboardRemove(item.id).then(r=>{if(!r?.ok)notice('tabActionError')}).catch(()=>notice('tabActionError'))},
 restore:list=>{for(const p of list.sort((a,b)=>a.at-b.at))clipboardItems.splice(Math.min(p.at,clipboardItems.length),0,p.item);paintClipboardPanel()}});
async function removeClipboardItem(id,row){
 const at=clipboardItems.findIndex(x=>x.id===id);if(at<0)return;
 await clipboardUndo.remove({item:clipboardItems[at],at},row);
 clipboardItems=clipboardItems.filter(x=>x.id!==id);clipboardIndex=-1;paintClipboardPanel();$('clipboardSearch')?.focus();
}
function closeClipboardPanel(){
 const panel=$('clipboardPanel');if(!panel||panel.hidden)return;
 clipboardUndo.flush();
 clipboardOpen=false;clipboardIndex=-1;clipboardGeneration++;
 hideSuggestCard(panel,$('addressForm'));
 $('clipboardButton')?.setAttribute('aria-expanded','false');
 overlay();
 KinanFocus.closed(panel,{opener:$('clipboardButton')}); // UI audit B6: focus returns to the button that opened it
}
function filteredClipboardItems(){
 const q=clipboardQuery.trim().toLocaleLowerCase();
 const list=clipboardItems.filter(i=>(clipboardFilter==='clipAll'||clipboardType(i.text)===clipboardFilter)&&(!q||i.text.toLocaleLowerCase().includes(q)));
 return [...list.filter(i=>i.pinned),...list.filter(i=>!i.pinned)];
}
function clipboardPanelMarkup(){
 return '<div class="clipboard-head"><span class="clipboard-head-icon" aria-hidden="true">'+KinanIcons.svg('clipboard')+'</span>'+
  '<strong>'+esc(t('clipboardTitle'))+'</strong><input id="clipboardSearch" type="search" role="combobox" aria-expanded="true" aria-controls="clipList" autocomplete="off" spellcheck="false" placeholder="'+esc(t('clipboardSearch'))+'" aria-label="'+esc(t('clipboardSearch'))+'">'+
  '<button type="button" class="clipboard-close" data-clipboard-close title="'+esc(t('close'))+'" aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button></div>'+
  '<div class="clip-filters">'+['clipAll','clipText','clipLinks'].map(key=>'<button type="button" data-clip-filter="'+key+'" aria-pressed="'+(key==='clipAll')+'">'+esc(t(key))+'</button>').join('')+'</div>'+
  '<div id="clipList" class="clipboard-list" role="listbox" data-km-hl=".clipboard-row" data-km-hl-list aria-label="'+esc(t('clipboardTitle'))+'"><p class="clipboard-empty" role="status">'+esc(t('loading'))+'</p></div>'+
  '<div class="clipboard-foot"><label class="clipboard-clear-on-close"><input type="checkbox" data-clipboard-recording disabled> '+esc(t('clipboardRecording'))+'</label>'+
  '<label class="clipboard-clear-on-close"><input type="checkbox" data-clipboard-clear-on-close disabled'+(clipboardClearOnClose?' checked':'')+'> '+esc(t('clipboardClearOnClose'))+'</label>'+
  '<span>'+esc(t('clipKeep'))+'</span>'+KinanMotion.confirmHTML('<button type="button" class="" data-clipboard-clear-all hidden>'+esc(t('clipboardClearAll'))+'</button>',{ask:t('clipboardClearAllAsk'),no:t('cancel'),yes:t('kmClear')})+'</div>';
}
function clipboardRowsHtml(list,index){
 if(!list.length)return clipboardQuery||clipboardFilter!=='clipAll'?emptyStateHTML('search','clipboardNoResults',''):emptyStateHTML('clipboard','clipboardEmpty','clipboardEmptyHint'); // UX audit 2026-12-11 (item 6)
 const rows=list.map((item,i)=>{
  const lines=item.text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  const first=(lines[0]||'').slice(0,200),second=(lines[1]||'').slice(0,200);
  // Motion system: the row's icon morphs to a check when it is copied (confirm in place); each line takes its own text's
  // direction and loses its logical end (km-trunc); pin and delete are the expanding row actions over the row's end.
  return '<div class="address-suggest-row clipboard-row km-row'+(item.pinned?' is-pinned':'')+(i===index?' selected':'')+'" role="option" id="clipboardRow'+i+'" aria-selected="'+(i===index)+'" data-clipboard-index="'+i+'" title="'+esc(t('clipboardPaste'))+'">'+
  '<span class="address-suggest-icon km-morph" aria-hidden="true"><span>'+KinanIcons.svg(item.pinned?'pin':'clipboard')+'</span><span class="km-morph-off">'+KinanIcons.svg('check')+'</span></span><span class="address-suggest-text"><b dir="auto">'+esc(first)+'</b>'+(second?'<small class="km-trunc" dir="auto">'+esc(second)+'</small>':'')+'</span>'+
  '<span class="clipboard-actions km-actions km-over">'+KinanMotion.action({attrs:'data-clipboard-pin="'+esc(item.id)+'"',label:t('clipboardPin'),name:'pin',pressed:!!item.pinned})+
  KinanMotion.action({attrs:'data-clipboard-delete="'+esc(item.id)+'"',label:t('clipboardDelete'),name:'trash',danger:true})+'</span></div>'});
 const split=list.findIndex(item=>!item.pinned);
 const count=split<0?rows.length:split;
 const section=(key,group)=>'<div class="clip-group" role="group" aria-label="'+esc(t(key))+'"><strong>'+esc(t(key))+' · '+group.length+'</strong>'+group.join('')+'</div>';
 return '<div class="clip-layout" role="presentation">'+section('clipPinned',rows.slice(0,count))+section('clipRecent',rows.slice(count))+'</div>';
}
function paintClipboardPanel(){
 const panel=$('clipboardPanel');if(!panel||panel.hidden)return;
 positionClipboard();
 const list=panel.querySelector('.clipboard-list');
 if(list)list.innerHTML=clipboardRowsHtml(filteredClipboardItems(),clipboardIndex);
 const clearAll=panel.querySelector('[data-clipboard-clear-all]');if(clearAll){clearAll.hidden=!clipboardItems.length;clearAll.disabled=!clipboardItems.some(i=>!i.pinned)}
 const input=$('clipboardSearch');
 if(input){if(clipboardIndex>=0)input.setAttribute('aria-activedescendant','clipboardRow'+clipboardIndex);else input.removeAttribute('aria-activedescendant')}
}
async function openClipboardPanel(){
 const panel=$('clipboardPanel'),button=$('clipboardButton');if(!panel||!button||browser.private)return;
 if(!panel.hidden)return closeClipboardPanel();
 closeAddressSuggest();closeSiteInfo();closeBlockReport();closeReaderSettings();closeDownloadsPopover();closeNotePanel();hideMenu(true);closeToolbarMore();closeTabContext();
 const generation=++clipboardGeneration,field=$('addressForm');
 panel.innerHTML=clipboardPanelMarkup();
 panel.hidden=false;panel.setAttribute('aria-label',t('clipboardTitle'));
 button.setAttribute('aria-expanded','true');
 field.classList.add('suggest-open');positionClipboard();clipboardFilter='clipAll';overlay(true);
 clipboardOpen=true;clipboardQuery='';clipboardIndex=-1;
 let data=null;try{data=await api.clipboardGet()}catch{data=null}
 if(generation!==clipboardGeneration||panel.hidden)return;
 if(!data){closeClipboardPanel();notice('tabActionError');return}
 const recording=panel.querySelector('[data-clipboard-recording]');
 recording.checked=data.recording===true;
 // Even if the saved list cannot be opened, let the person stop the watcher.
 recording.disabled=data.ok===false&&!recording.checked;
 if(data.ok===false)notice('tabActionError');
 clipboardItems=Array.isArray(data.items)?data.items:[];clipboardClearOnClose=data.clearOnClose===true;
 const box=panel.querySelector('[data-clipboard-clear-on-close]');
 if(box){box.checked=clipboardClearOnClose;box.disabled=typeof data.clearOnClose!=='boolean'||data.ok===false}
 paintClipboardPanel();
 KinanFocus.opened(panel,{opener:button,search:true}); // UI audit B6: a search surface starts in its field
}
$('clipboardButton').onclick=()=>void openClipboardPanel();
$('clipboardPanel').addEventListener('input',async e=>{
 if(e.target.id==='clipboardSearch'){clipboardQuery=e.target.value;clipboardIndex=-1;paintClipboardPanel();return}
 if(e.target.matches('[data-clipboard-recording]')){
  const box=e.target,on=box.checked;
  box.disabled=true;
  api.clipboardSettingsSet({recording:on}).then(result=>{
   box.checked=result?.recording===true;
   if(!result?.ok)notice('tabActionError');
  }).catch(()=>{box.checked=!on;notice('tabActionError')}).finally(()=>{box.disabled=false});
  return;
 }
 if(e.target.matches('[data-clipboard-clear-on-close]')){
  const box=e.target,generation=clipboardGeneration;
  if(box.disabled)return;
  box.disabled=true;
  let result;
  try{result=await api.clipboardSettingsSet(box.checked)}catch{}
  if(generation!==clipboardGeneration||!box.isConnected)return;
  if(result?.ok===true&&typeof result.clearOnClose==='boolean')clipboardClearOnClose=result.clearOnClose;
  else notice('tabActionError');
  box.checked=clipboardClearOnClose;
  box.disabled=false;
 }
});
$('clipboardPanel').addEventListener('keydown',e=>{
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeClipboardPanel();return}
 if(e.target.id==='clipboardSearch'&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
  const list=filteredClipboardItems();if(!list.length)return;
  e.preventDefault();
  clipboardIndex=e.key==='ArrowDown'?(clipboardIndex+1)%list.length:(clipboardIndex<=0?list.length-1:clipboardIndex-1);
  paintClipboardPanel();
  $('clipboardPanel').querySelector('.address-suggest-row.selected')?.scrollIntoView({block:'nearest'});
  return;
 }
 if(e.key==='Enter'&&e.target.id==='clipboardSearch'&&clipboardIndex>=0){
  e.preventDefault();
  const item=filteredClipboardItems()[clipboardIndex];if(!item)return;
  const row=$('clipboardPanel').querySelector('.clipboard-row.selected');
  api.clipboardPaste(item.id).then(r=>{if(r?.ok){KinanMotion.done(row,{text:t('kmCopied')});notice('clipboardCopied')}else notice('tabActionError')}).catch(()=>notice('tabActionError'));
 }
});
$('clipboardPanel').addEventListener('click',async e=>{
 const filter=e.target.closest('[data-clip-filter]');
 if(filter){
  clipboardFilter=filter.dataset.clipFilter;clipboardIndex=-1;
  for(const button of $('clipboardPanel').querySelectorAll('[data-clip-filter]'))button.setAttribute('aria-pressed',String(button===filter));
  paintClipboardPanel();return;
 }
 if(e.target.closest('[data-clipboard-close]'))return closeClipboardPanel();
 if(e.target.closest('[data-clipboard-clear-all]')){
  if(!await KinanMotion.confirm(e.target.closest('[data-clipboard-clear-all]')))return;
  clipboardUndo.flush();
  const ok=await api.clipboardClear().catch(()=>false);
  if(ok?.ok){clipboardItems=clipboardItems.filter(i=>i.pinned);clipboardIndex=-1;paintClipboardPanel();$('clipboardSearch')?.focus()}else notice('tabActionError');
  return;
 }
 const pinBtn=e.target.closest('[data-clipboard-pin]');
 if(pinBtn){
  const item=clipboardItems.find(x=>x.id===pinBtn.dataset.clipboardPin);if(!item)return;
  const r=await api.clipboardPin(item.id,!item.pinned).catch(()=>null);
  if(r?.ok){const keyboard=pinBtn.matches(':focus-visible');item.pinned=r.pinned;clipboardIndex=-1;paintClipboardPanel();const again=$('clipboardPanel').querySelector('[data-clipboard-pin="'+CSS.escape(item.id)+'"]');if(keyboard)again?.focus({focusVisible:true})}else notice('tabActionError');
  return;
 }
 const delBtn=e.target.closest('[data-clipboard-delete]');
 if(delBtn){
  void removeClipboardItem(delBtn.dataset.clipboardDelete,delBtn.closest('.clipboard-row'));
  return;
 }
 const row=e.target.closest('[data-clipboard-index]');
 if(row){
  const item=filteredClipboardItems()[Number(row.dataset.clipboardIndex)];if(!item)return;
  const r=await api.clipboardPaste(item.id).catch(()=>null);
  // Pointer: the row itself confirms (check + «copied» to a screen reader); no second toast for the same thing (B12).
  if(r?.ok)KinanMotion.done(row,{text:t('kmCopied')});else notice('tabActionError');
 }
});
// A press anywhere else closes the panel; the address field's own focus opens its suggestions instead.
document.addEventListener('pointerdown',e=>{
 if(!clipboardPanelOpen())return;
 // Its own right-click menu (the edit menu of its search field, owner 2026-12-11 item 5) is not "elsewhere".
 if(e.target.closest('#clipboardPanel,#clipboardButton,#confirmRoot,#tabContext,#kxSubmenu'))return;
 closeClipboardPanel();
});
$('address').addEventListener('focus',()=>{if(clipboardPanelOpen())closeClipboardPanel()});
