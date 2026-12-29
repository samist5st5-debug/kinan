'use strict';
// Reader mode panel (moved verbatim from ui/app-panels.js; same global scope, loads right after it).
// Reader mode: the toggle in the address bar, and "Aa" for the reading look (size, width, colours,
// font), which applies at once to every open reader page without reloading it.
let readerPrefs=null,readerBusy=false;
function closeReaderSettings(){
 const panel=$('readerPopover');if(!panel||panel.hidden)return;
 panel.hidden=true;$('readerSettings')?.setAttribute('aria-expanded','false');overlay();
}
function readerSettingsMarkup(){
 const p=readerPrefs||{size:19,width:'normal',theme:'light',font:'sans'};
 // The agreed popover pieces: one segmented strip per choice (equal parts, one label column), .k-ib icon buttons for the
 // size and the two actions.
 const choice=(name,value,key)=>'<button type="button" class="'+(p[name]===value?'selected':'')+'" data-reader-pref="'+name+'" data-reader-value="'+value+'" aria-pressed="'+(p[name]===value)+'">'+esc(t(key))+'</button>';
 const row=(key,name,choices)=>'<div class="reader-row"><span>'+esc(t(key))+'</span><div class="kx-choices kx-seg" role="group" aria-label="'+esc(t(key))+'">'+choices.map(([value,label])=>choice(name,value,label)).join('')+'</div></div>';
 const icon=(attr,key,name)=>'<button type="button" class="k-ib" '+attr+' data-k-tip="'+esc(t(key))+'" aria-label="'+esc(t(key))+'">'+KinanIcons.svg(name)+'</button>';
 return '<div class="chrome-popover-heading"><strong>'+esc(t('readerSettings'))+'</strong><button type="button" data-reader-close title="'+esc(t('close'))+'" aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button></div>'+
  '<div class="site-info-body reader-settings">'+summaryAction()+
  '<div class="reader-row"><span>'+esc(t('readerTextSize'))+'</span><div class="reader-stepper">'+icon('data-reader-size="-1"','readerSmaller','minus')+'<output>'+p.size+'</output>'+icon('data-reader-size="1"','readerLarger','plus')+'</div></div>'+
  row('readerWidth','width',[['narrow','readerNarrow'],['normal','readerNormal'],['wide','readerWide']])+
  row('readerTheme','theme',[['light','readerLight'],['sepia','readerSepia'],['dark','readerDark']])+
  row('readerFont','font',[['sans','readerSans'],['serif','readerSerif']])+
  '<div class="reader-actions k-ib-row">'+icon('data-reader-print','readerPrint','print')+icon('data-reader-exit','readerExit','exit')+'</div></div>';
}
// «أبرز الجمل» is one of the reader's own actions (owner 2026-12-11 item 4: not a button of its own in the address bar);
// while the sentences are being picked it reads «stop» and is pressed. Variant A (owner 2026-12-11): the panel's first
// control, full width, labelled, with a one-line hint, so it is seen the moment Aa opens.
function summaryAction(){
 const busy=readerSummaryTab!==null&&readerSummaryTab===browser.activeId,label=t(busy?'readerSummarizeStop':'readerSummarize');
 return '<button type="button" class="reader-summary-lead'+(busy?' is-busy':'')+'" data-reader-summary aria-pressed="'+busy+'" aria-label="'+esc(label)+'">'+KinanIcons.svg('summarize')+
  '<span class="rs-text"><strong class="rs-label">'+esc(label)+'</strong><small>'+esc(t('readerSummarizeHint'))+'</small></span></button>';
}
async function openReaderSettings(){
 const panel=$('readerPopover');if(!panel)return;
 if(!panel.hidden)return closeReaderSettings();
 closeSiteInfo();closeBlockReport();closeDownloadsPopover();hideMenu(true);closeToolbarMore();closeTabContext();
 // Owner O1: shown at once with the last known settings, redrawn if the saved ones differ.
 panel.innerHTML=readerSettingsMarkup();panel.hidden=false;panel.setAttribute('aria-label',t('readerSettings'));
 $('readerSettings').setAttribute('aria-expanded','true');positionChromePopover(panel,$('readerSettings'),300);overlay(true);
 panel.querySelector('[data-reader-close]')?.focus({focusVisible:false});
 const before=JSON.stringify(readerPrefs);try{readerPrefs=await api.readerPrefs()}catch{}
 if(panel.hidden||JSON.stringify(readerPrefs)===before)return;
 panel.innerHTML=readerSettingsMarkup();positionChromePopover(panel,$('readerSettings'),300);
 panel.querySelector('[data-reader-close]')?.focus({focusVisible:false});
}
async function setReaderPref(change){
 try{readerPrefs=await api.readerPrefsSet(change)||readerPrefs}catch{notice('tabActionError')}
 const panel=$('readerPopover');if(panel&&!panel.hidden){
  const focused=document.activeElement?.closest?.('[data-reader-pref],[data-reader-size]');
  const key=focused?(focused.dataset.readerSize?'[data-reader-size="'+focused.dataset.readerSize+'"]':'[data-reader-pref="'+focused.dataset.readerPref+'"][data-reader-value="'+focused.dataset.readerValue+'"]'):null;
  panel.innerHTML=readerSettingsMarkup();if(key)panel.querySelector(key)?.focus();
 }
}
async function toggleReader(){
 if(readerBusy)return;readerBusy=true;
 const button=$('readerToggle');button?.classList.add('is-busy');
 try{const result=await api.readerToggle();if(!result?.ok)notice(result?.reason==='not-article'?'readerNotArticle':'tabActionError')}
 catch{notice('tabActionError')}
 finally{readerBusy=false;button?.classList.remove('is-busy')}
}
$('readerToggle').onclick=()=>void toggleReader();
// «أبرز الجمل» (owner 2026-12-11, item 16): the reader page's panel shows the article's own key sentences, picked on
// this device (extractive); a press while they are being picked stops it. It is an action in the reader settings (Aa,
// summaryAction above), owner 2026-12-11 item 4: the address bar has no summary button of its own.
let readerSummaryTab=null;
function paintReaderSummary(reading=!!current()?.reader,tab=current()){
 const panel=$('readerPopover');if(!panel||panel.hidden)return;
 if(!reading){closeReaderSettings();return}
 const b=panel.querySelector('[data-reader-summary]');if(!b)return;
 const busy=readerSummaryTab!==null&&readerSummaryTab===tab?.id,label=t(busy?'readerSummarizeStop':'readerSummarize');
 b.setAttribute('aria-pressed',String(busy));b.classList.toggle('is-busy',busy);
 if(b.getAttribute('aria-label')!==label){b.setAttribute('aria-label',label);const l=b.querySelector('.rs-label');if(l)l.textContent=label}
}
let summaryRequest=0;
async function summarizeReader(){
 const request=++summaryRequest;
 if(readerSummaryTab!==null){try{await api.readerSummaryCancel()}catch{if(request===summaryRequest)notice('readerSummaryFailed')}if(request===summaryRequest){readerSummaryTab=null;paintReaderSummary()}return}
 readerSummaryTab=browser.activeId;paintReaderSummary();
 try{const r=await api.readerSummarize();if(request===summaryRequest&&!r?.ok&&r?.reason!=='cancelled'&&r?.reason!=='not-reader')notice({'too-short':'readerSummaryTooShort',unavailable:'readerSummaryUnavailable'}[r?.reason]||'readerSummaryFailed')}
 catch{if(request===summaryRequest)notice('readerSummaryFailed')}
 finally{if(request===summaryRequest){readerSummaryTab=null;paintReaderSummary()}}
}
api.onReaderSummaryProgress?.(v=>{if(!v?.running&&v?.tabId!=null&&readerSummaryTab!==v.tabId)return;readerSummaryTab=v?.running?v.tabId:null;paintReaderSummary()});
// The chip «أبرز الجمل» above the reader page's title (owner 2026-12-11) runs the same summary as the Aa button.
api.onReaderSummaryRequest?.(v=>{if(v?.tabId===browser.activeId&&current()?.reader){closeReaderSettings();void summarizeReader()}});
$('readerSettings').onclick=()=>void openReaderSettings();
$('readerPopover').addEventListener('click',e=>{
 if(e.target.closest('[data-reader-close]'))return closeReaderSettings();
 if(e.target.closest('[data-reader-exit]')){closeReaderSettings();void toggleReader();return}
 if(e.target.closest('[data-reader-print]')){closeReaderSettings();printCurrentPage();return}
 if(e.target.closest('[data-reader-summary]')){closeReaderSettings();void summarizeReader();return}
 const size=e.target.closest('[data-reader-size]');
 if(size){const next=Math.max(14,Math.min(30,(readerPrefs?.size||19)+Number(size.dataset.readerSize)));void setReaderPref({size:next});return}
 const pref=e.target.closest('[data-reader-pref]');
 if(pref)void setReaderPref({[pref.dataset.readerPref]:pref.dataset.readerValue});
});
