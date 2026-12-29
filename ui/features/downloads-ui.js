'use strict';
// Downloads list, recent-downloads popover and manager (moved verbatim from ui/app-managers.js; same global scope, loads right after it).
// Download rows are patched in place on progress ticks. Replacing the list's
// HTML several times a second detached the button under the pointer, so
// Pause/Cancel clicks were lost mid-download.
const DOWNLOAD_STATUS_KEYS={queued:'fastDownloadQueued',completed:'downloadCompleted',paused:'downloadPaused',interrupted:'downloadInterrupted',progressing:'downloadProgress',cancelled:'downloadCancelled'};
const downloadScanBlocked=d=>['scanning','threat','missing'].includes(d.scan)||!!d.scanRequired&&d.scan!=='clean';
const liveDownload=d=>['progressing','paused','queued'].includes(d.status)||(d.status==='interrupted'&&d.canResume===true);
// A fast download that failed after some bytes and kept them: Resume continues from them, Retry starts over from the source in the same row.
const keptFastFailure=d=>d.status==='interrupted'&&d.canResume===true&&!!d.fast&&!d.private;
// Failed before a single byte arrived and cannot resume: say it never started, not that a session ended.
const notStarted=d=>d.status==='interrupted'&&d.canResume!==true&&!(d.received>0);
// The detail line's parts: Arabic joins them with the Arabic comma (a middle dot after the status read as the Arabic
// zero «٠» before the time), and a sentence's closing full stop is dropped when more follows it.
const downloadDetailText=d=>downloadDetail(d).map((part,i,all)=>i<all.length-1?String(part).replace(/[.。]\s*$/,''):part).join(locale==='ar'?'، ':' · ');
const downloadPercent=d=>d.total>0?Math.min(100,Math.floor((d.received||0)/d.total*100)):-1;
function downloadDetail(d){
 if(d.scan==='threat')return [t(d.removed?'downloadScanThreat':'downloadScanThreatKept')+(d.threat?' ('+d.threat+')':'')];
 if(downloadScanBlocked(d))return [t(d.scan==='scanning'?'downloadScanBusy':d.scan==='missing'?'downloadScanMissing':'downloadScanNone')];
 const parts=[t(d.status==='progressing'&&d.waiting==='network'?'downloadWaitingNetwork':d.status==='interrupted'&&d.resumeInvalid?'downloadResumeInvalid':d.status==='interrupted'&&d.expired?'downloadLinkExpired':keptFastFailure(d)?'downloadInterruptedResumable':notStarted(d)?'downloadNotStarted':DOWNLOAD_STATUS_KEYS[d.status]||'downloadFailed')];
 if(liveDownload(d)){
  const percent=downloadPercent(d);if(percent>=0)parts.push(percent+'%');
  parts.push(downloadBytes(d.received||0)+(d.total>0?' / '+downloadBytes(d.total):''));
  if(d.restarted==='file-changed')parts.push(t('downloadRestartedChanged'));else if(d.restarted==='no-range')parts.push(t('downloadRestartedNoRange'));
  if(!d.fast&&d.status==='progressing'&&d.speed>0)parts.push(t('fastDownloadRate').replace(/\{[^{}]+\}/,downloadBytes(d.speed)));
 }else{
  const size=d.status==='completed'?(d.total||d.received):d.received;if(size>0)parts.push(downloadBytes(size));
  if(d.at)parts.push(new Date(d.at).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit'}));
  // Defender's scan of the finished file (download-safety.js); nothing is shown off Windows or with scanning off.
  const scan={scanning:'downloadScanBusy',clean:'downloadScanClean',unavailable:'downloadScanNone',disabled:'downloadScanNone'}[d.scan];
  if(scan)parts.push(t(scan));
 }
 return parts;
}
const downloadShape=d=>[d.id,d.status,d.scan,downloadScanBlocked(d),d.canResume===true,validURL(d.url),liveDownload(d),downloadPercent(d)>=0].join('|');
function patchDownloadSegments(row,d){
 const segments=Array.isArray(d.segments)?d.segments.filter(s=>Number.isFinite(s.length)&&s.length>0).slice(0,16):[];
 const native=row.querySelector('.km-progress');let bar=row.querySelector('[data-dl-segments]');
 let metrics=row.querySelector('[data-dl-metrics]');
 if(native&&d.fast){
  if(!metrics){metrics=document.createElement('small');metrics.className='download-metrics';metrics.setAttribute('data-dl-metrics','');native.after(metrics)}
  const parts=[t('fastDownloadRate').replace(/\{[^{}]+\}/,downloadBytes(d.speed||0))];
  if(d.connections)parts.push(t('fastDownloadConnections').replace(/\{[^{}]+\}/,String(d.connections)));
  if(Number.isFinite(d.eta))parts.push(t('fastDownloadRemaining').replace(/\{[^{}]+\}/,String(d.eta)));
  metrics.textContent=parts.join(' · ');
 }else if(metrics)metrics.remove();
 if(segments.length<2||!native){if(bar)bar.remove();if(native)native.hidden=false;return}
 native.hidden=true;
 if(!bar){bar=document.createElement('div');bar.className='download-segments';bar.setAttribute('data-dl-segments','');bar.setAttribute('role','progressbar');native.after(bar)}
 bar.setAttribute('aria-label',t('fastDownloadParts'));bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');bar.setAttribute('aria-valuenow',String(Math.max(0,downloadPercent(d))));
 if(bar.children.length!==segments.length){bar.replaceChildren(...segments.map(()=>{const part=document.createElement('span'),fill=document.createElement('i');part.setAttribute('data-dl-segment','');part.setAttribute('aria-hidden','true');part.append(fill);return part}))}
 segments.forEach((s,i)=>{bar.children[i].style.flexGrow=String(s.length);bar.children[i].firstChild.style.width=Math.max(0,Math.min(100,(s.received||0)/s.length*100))+'%'})
}
function patchDownloadRows(root,items){
 for(const d of items){
  const row=[...root.querySelectorAll('[data-dl-row]')].find(x=>x.dataset.dlRow===d.id);if(!row)continue;
  patchDownloadSegments(row,d);
  const detail=row.querySelector('[data-dl-detail]');if(detail){const text=downloadDetailText(d);if(detail.textContent!==text)detail.textContent=text}
  const bar=row.querySelector('.km-progress');const percent=downloadPercent(d);KinanMotion.setProgress(bar,percent);
 }
}
function downloadActions(d,attr){
 const live=liveDownload(d),b=(action,key,kind)=>rowIcon(attr+'="'+action+'" data-id="'+esc(d.id)+'" data-download-id="'+esc(d.id)+'"',key,kind);
 if(downloadScanBlocked(d))return d.scan==='scanning'||browser.private?'':b('remove','downloadRemove','delete');
 return (d.status==='progressing'?b('pause','downloadPause','pause'):'')+
  ((d.status==='paused'||d.status==='interrupted')&&d.canResume===true?b('resume','downloadResume','resume'):'')+
  (live?b('cancel','downloadCancel','cancel'):'')+
  (!browser.private&&((!live&&['interrupted','cancelled'].includes(d.status)&&d.canResume!==true)||keptFastFailure(d))?b('retry','downloadRetry','reload'):'')+
  (!browser.private&&d.status==='completed'&&/\.(png|jpe?g|jfif|webp|gif|bmp)$/i.test(d.filename||'')?b('image-edit','pdfHomeEditPicture','edit'):'')+
  (!browser.private&&d.status==='completed'&&!downloadScanBlocked(d)&&pdfEditable(d)?b('pdf-edit','pdfEditAction','pdf'):'')+
  (!browser.private&&d.status==='completed'?b(attr==='data-recent-download'?'folder':'open','downloadShowFolder','folder'):'')+
  (validURL(d.url)?b('source','downloadOpenSite','open'):'')+
  (!browser.private&&!live?b('remove','downloadRemove','delete'):'');
}
let recentDownloadShape='';
function drawRecentDownloads(){
 const panel=$('downloadsPopover'),all=browser.downloads||[],single=!!downloadsPopoverOnly;
 const items=single?all.filter(d=>d.id===downloadsPopoverOnly):all.slice(0,8);
 panel.classList.toggle('is-single',single);
 const shape=locale+(single?'#1':'#')+items.map(downloadShape).join(',');
 const clear=panel.querySelector('[data-download-popover-clear]');if(clear){clear.disabled=!(browser.downloads||[]).some(d=>!liveDownload(d));clear.hidden=!(browser.downloads||[]).length}
 if(shape===recentDownloadShape&&panel.querySelector('.recent-download-list')){patchDownloadRows(panel,items);return}
 recentDownloadShape=shape;
 // The list is rebuilt when a row changes shape (one finishes, another starts): keep where it was scrolled, or it jumped to the top.
 const scrolled=panel.querySelector('.recent-download-list')?.scrollTop||0;
 const fileIcon=name=>fileTypeBadge(name);
 panel.innerHTML=(single?'':'<div class="chrome-popover-heading"><strong>'+esc(t('downloadRecent'))+'</strong><span class="chrome-popover-heading-tools">'+
  (browser.private?'':KinanMotion.confirmHTML('<button type="button" class="" data-download-popover-clear title="'+esc(t('downloadsClear'))+'" aria-label="'+esc(t('downloadsClear'))+'"'+((browser.downloads||[]).some(d=>!liveDownload(d))?'':' disabled')+'>'+KinanIcons.svg('trash')+'</button>',{ask:t('kmAskClearDone'),no:t('cancel'),yes:t('kmClear'),overlay:true}))+
  '<button type="button" data-download-popover-close title="'+esc(t('close'))+'" aria-label="'+esc(t('close'))+("\">"+KinanIcons.svg("close")+"</button></span></div>"))+'<div class="recent-download-list">'+
 (items.length?items.map(d=>{
  const live=liveDownload(d),percent=downloadPercent(d),icon=downloadIconCache.get(d.id),drag=d.status==='completed'&&!downloadScanBlocked(d)&&!browser.private?' draggable="true" data-drag-download="'+esc(d.id)+'"':'';
  return '<div class="recent-download-row" data-dl-row="'+esc(d.id)+'"'+drag+'><span class="recent-file-icon" data-file-icon="'+esc(d.id)+'">'+(icon?'<img draggable="false"'+(icon.startsWith('data:image/jpeg')?' class="is-preview"':'')+' src="'+esc(icon)+'" alt="">':fileIcon(d.filename))+'</span><div class="recent-file-info">'+
   '<button type="button" class="recent-file-name" data-recent-download="file" data-id="'+esc(d.id)+'" '+(browser.private||d.status!=='completed'||downloadScanBlocked(d)?'disabled':'')+' title="'+esc(d.filename)+'">'+esc(d.filename)+'</button>'+
   '<small><bdi data-dl-detail>'+esc(downloadDetailText(d))+'</bdi></small>'+
   (live?KinanMotion.progress(percent,{label:t(DOWNLOAD_STATUS_KEYS[d.status])}):'')+
   '<div class="recent-file-actions km-actions">'+downloadActions(d,'data-recent-download')+'</div></div></div>';
 }).join(''):emptyStateHTML('download','downloadNone','downloadEmptyHint'))+
 '</div>'+(single?'':'<button type="button" class="recent-download-history" data-download-history>'+esc(t('downloadAllHistory'))+(" <span aria-hidden=\"true\">"+KinanIcons.svg("open-external")+"</span></button>")+(browser.private?"":"<button type=\"button\" class=\"recent-download-history\" data-download-folder-setting>"+esc(t("downloadFolderSetting"))+" <span aria-hidden=\"true\">"+KinanIcons.svg("folder")+"</span></button>"));
 patchDownloadRows(panel,items);
 if(scrolled){const list=panel.querySelector('.recent-download-list');if(list)list.scrollTop=scrolled}
 for(const d of items)if(downloadIconRequested.get(d.id)!==d.status+':'+d.scan+':'+(d.path||'')){
  downloadIconRequested.set(d.id,d.status+':'+d.scan+':'+(d.path||''));
  api.downloadIcon(d.id).then(icon=>{
   if(!icon||!/^data:image\/(?:png|jpeg);base64,/.test(icon))return;
   downloadIconCache.set(d.id,icon);
   for(const slot of panel.querySelectorAll('[data-file-icon]'))if(slot.dataset.fileIcon===d.id){const image=document.createElement('img');image.draggable=false;if(icon.startsWith('data:image/jpeg'))image.className='is-preview';image.alt='';image.onerror=()=>{slot.innerHTML=fileIcon(d.filename)};image.src=icon;slot.replaceChildren(image)}
  }).catch(()=>{});
 }
}
// A finished download can be dragged out of the list onto a page (an upload box), the desktop or a folder.
let downloadClickSuppressedUntil=0;
// Chromium may select a button's label before a native drag starts. Keep the download name
// available as a drag source while suppressing that intermediate text selection.
document.addEventListener('selectstart',event=>{
  if(event.target?.closest?.('[data-drag-download]'))event.preventDefault();
},true);
// With a draggable ancestor Chromium can report the row as the drag source
// even when the press began on an action button. Keep those buttons clickable.
let recentDragActionRow=null;
document.addEventListener('pointerdown',event=>{
  recentDragActionRow=event.target.closest?.('.recent-file-actions button')?.closest('.recent-download-row')||null;
},true);
document.addEventListener('pointerup',()=>{recentDragActionRow=null},true);
document.addEventListener('dragstart',event=>{
  const node=event.target.closest?.('[data-drag-download]');if(!node)return;
  event.preventDefault();event.stopPropagation();
  if(node.matches('.recent-download-row')&&(node===recentDragActionRow||event.target.closest?.('.recent-file-actions button'))){
    recentDragActionRow=null;return;
  }
  const id=node.dataset.dragDownload;downloadClickSuppressedUntil=Date.now()+600;
  closeDownloadsPopover();if(activeModal==='download-manager')closeDialog();
  // Release the website's native view before starting the OS file drag, so
  // upload drop zones receive the file rather than the transparent shell.
  // Main answers whether the drag started: a file moved or deleted since it finished is told, not silently refused.
  if(hasOpenOverlay())shellUnder(false); // raised: the page frame's hole is clear (app.js overlay)
  api.uiOverlay(hasOpenOverlay()).then(()=>api.downloadDragStart(id)).then(ok=>{if(ok!==true)notice('downloadDragFailed')}).catch(()=>notice('downloadDragFailed'));
});
document.addEventListener('click',event=>{
  if(Date.now()<downloadClickSuppressedUntil&&event.target.closest('[data-recent-download="file"],[data-download-action="open"],[data-download-action="file"]')){event.preventDefault();event.stopImmediatePropagation()}
},true);
// A download that finishes opens the recent-downloads popover under the downloads button by itself, as in Chrome.
// It then stays until the person dismisses it (its ×, Escape, a click outside it or another panel opening). It used to
// close itself 6 seconds after the pointer left, which took the finished file away while it was still being read.
function autoOpenDownloadsPopover(id){
  if(browser.private||activeModal||document.body.classList.contains('website-fullscreen')||!$('downloadsPopover').hidden)return;
  openDownloadsPopover(id);
}
$('downloadsPopover').onclick=async event=>{
 if(event.target.closest('[data-download-popover-close]'))return closeDownloadsPopover();
 if(event.target.closest('[data-download-popover-clear]'))return void clearFinishedDownloads(event.target.closest('[data-download-popover-clear]'));
 if(event.target.closest('[data-download-history]'))return downloadManager();
 if(event.target.closest('[data-download-folder-setting]')){closeDownloadsPopover();return kex.openSettings('downloads')}
 const button=event.target.closest('[data-recent-download]');if(!button)return;
 const action=button.dataset.recentDownload,id=button.dataset.id;
 // A finished file goes to its own program: nothing is redrawn here after that, and main lets go of the window's focus
 // while handing it over, so the file's window stays in front instead of dropping behind KINAN a moment later.
 // A file moved or deleted since it finished is not opened; the list says so instead of doing nothing.
 if(action==='file')return void reportDownloadCommand(action,api.downloadOpenFile(id),'downloadOpenFailed');
 if(action==='image-edit'){closeDownloadsPopover();return void reportDownloadCommand(action,api.downloadEditImage(id))}
 if(action==='pdf-edit'){closeDownloadsPopover();return void openPdfEditor({download:id})}
 if(action==='folder')await reportDownloadCommand(action,api.downloadOpen(id),'downloadOpenFailed');
 else if(action==='source'){closeDownloadsPopover();await reportDownloadCommand(action,api.downloadSource(id))}
 else if(action==='remove')return void removeDownloadRow(id,button.closest('.recent-download-row'));
 else if(action==='retry')await reportDownloadCommand(action,api.downloadRetry(id));
 else await reportDownloadCommand(action,api.downloadControl(id,action));
 refresh();
};
// A finished file dropped from a list (popover or manager): removal with Undo (KinanMotion.undoList, like the clipboard).
// The row slips out at once and stays out of every redraw; main forgets it when the toast's time runs out or the list
// closes (the file itself stays on disk). Undo puts it back in its place.
const downloadPending=new Set();
const downloadUndo=KinanMotion.undoList({message:'commandRemoved',
 commit:list=>{for(const {id} of list)api.downloadRemove(id).then(ok=>{downloadPending.delete(id);if(ok!==true)notice('kxOperationFailed')}).catch(()=>{downloadPending.delete(id);notice('kxOperationFailed')})},
 restore:list=>{for(const {id,item,at} of list.sort((a,b)=>a.at-b.at)){downloadPending.delete(id);if(!browser.downloads.some(d=>d.id===id))browser.downloads.splice(Math.min(at,browser.downloads.length),0,item)}redrawDownloadLists()}});
async function removeDownloadRow(id,row){
 const at=(browser.downloads||[]).findIndex(d=>d.id===id);if(at<0||downloadPending.has(id))return;
 downloadPending.add(id);await downloadUndo.remove({id,item:browser.downloads[at],at},row);
 browser.downloads=browser.downloads.filter(d=>d.id!==id);redrawDownloadLists();
}
// Main's list as the shell shows it (without the rows waiting on Undo), redrawn wherever it is open.
function receiveDownloads(list){browser.downloads=list.filter(d=>!downloadPending.has(d.id));redrawDownloadLists()}
function redrawDownloadLists(){
 syncDownloadButton();
 if(activeModal==='download-manager')drawDownloads();
 if(!$('downloadsPopover').hidden)drawRecentDownloads();
}
async function reportDownloadCommand(action,task,failed='kxOperationFailed'){
 let ok=false;
 try{ok=(await task)===true}catch{}
 // File opening also returns true when the user dismisses the native prompt.
 if(ok&&(action==='file'||action==='image-edit'))return true;
 const messages={pause:'downloadPaused',resume:'commandResumed',cancel:'commandCancelRequested',retry:'commandRetryRequested',remove:'commandRemoved'};
 notice(ok?(messages[action]||'commandSucceeded'):failed);
 return ok;
}
// The one way to clear finished downloads, from the downloads list and from the toolbar's recent downloads: ask in
// KINAN's own box, clear the list (main keeps running downloads apart and never stops them), and say so if it failed.
// Asks in place (KinanMotion.confirm): the clear button widens into its question, Cancel and Clear.
async function clearFinishedDownloads(button){
 if(browser.private||!(browser.downloads||[]).some(d=>!liveDownload(d)))return false;
 if(!await KinanMotion.confirm(button))return false;
 let done=false;
 try{done=await api.downloadsClear()===true}catch{done=false}
 finally{overlay()}
 notice(done?'commandDownloadsCleared':'downloadsClearFailed');
 return done;
}
let managerDownloadShape='';
function downloadManager(){
  closeDownloadsPopover();markDownloadsSeen();
  const choice=browser.downloadAskLocation;
  const header='<h2>'+esc(t('downloadShow'))+'</h2>'+
    '<label class="browser-switch"><input id="downloadAsk" type="checkbox" aria-label="'+esc(t('downloadChooseLocation'))+'" '+(choice?'checked':'')+'>'+
    esc(t('downloadChooseLocation'))+'</label>'+
    (browser.private?'':KinanMotion.confirmHTML('<button type="button" class="secondary downloads-clear" data-downloads-clear>'+KinanIcons.svg('trash')+'<span>'+esc(t('downloadsClear'))+'</span></button>',{ask:t('kmAskClearDone'),no:t('cancel'),yes:t('kmClear')}));
  managerDownloadShape='';
  showDialog(header+'<div id="downloadManagerList" class="browser-management-list"></div>','download-manager');
  drawDownloads();
}
function drawDownloads(){
  const target=$('downloadManagerList');if(!target)return;
  const items=browser.downloads||[],shape=locale+'#'+items.map(downloadShape).join(',');
  const clear=document.querySelector('[data-downloads-clear]');if(clear){clear.disabled=!items.some(d=>!liveDownload(d));clear.hidden=!items.length}
  if(shape===managerDownloadShape&&target.firstChild){patchDownloadRows(target,items);return}
  managerDownloadShape=shape;
  target.innerHTML=items.length?items.map(d=>{
    const live=liveDownload(d),percent=downloadPercent(d),drag=d.status==='completed'&&!downloadScanBlocked(d)&&!browser.private?' draggable="true" data-drag-download="'+esc(d.id)+'"':'';
    // A finished file's name opens the file, as in the toolbar's recent downloads.
    const name=!browser.private&&d.status==='completed'&&!downloadScanBlocked(d)?'<button type="button" class="download-file-name" data-download-action="file" data-download-id="'+esc(d.id)+'"'+drag+'>'+esc(d.filename)+'</button>':'<b>'+esc(d.filename)+'</b>';
    const actions=downloadActions(d,'data-download-action');
    return '<div class="browser-management-row km-row" data-dl-row="'+esc(d.id)+'" style="--km-n:'+(actions.match(/class="km-act/g)||[]).length+'"><div>'+name+
      '<small><bdi data-dl-detail>'+esc(downloadDetailText(d))+'</bdi></small>'+
      (live?KinanMotion.progress(percent,{label:t(DOWNLOAD_STATUS_KEYS[d.status])}):'')+'</div>'+
      '<span class="km-actions km-over km-keep download-manager-actions">'+actions+'</span></div>';
  }).join(''):emptyStateHTML('download','downloadNone','downloadEmptyHint');
  patchDownloadRows(target,items);
}
