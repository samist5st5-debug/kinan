'use strict';
// The translation hint: a small offer under the address bar when a loaded page is in another language than the
// interface (electron/translation/translate-hint.js). "Translate" when the language is ready on the device, "Download and
// translate" with the pack's size when it is not; the download shows its progress here and can be cancelled. As soon
// as the pack is in, the same hint turns into a green check ("{l} finished downloading") for about two seconds and
// closes, while the page is translated with the usual translation notices. "Not now" (or ×) hides it for that site until KINAN restarts;
// "Don't ask for this site" keeps it hidden. A page in a language the user always translates (Settings) is translated
// at once without the offer, even when the offer itself is turned off.
let translateHintState=null,translateHintKey='',translateHintTimer=0,translateHintDoneTimer=0;
const TRANSLATE_HINT_DONE_MS=2000;
const translateHintSkipped=new Set();
const hintHost=url=>{try{return new URL(url).hostname.toLowerCase()}catch{return ''}};
function hideTranslateHint(){const panel=$('translateHint');if(!panel)return;clearTimeout(translateHintDoneTimer);panel.classList.remove('kx-hint-is-done');
 const wasOpen=!panel.hidden;panel.hidden=true;panel.innerHTML='';
 if(translateHintState&&!translateHintState.downloading&&!translateHintState.waiting)translateHintState=null;if(wasOpen)overlay();markTranslateOffer()}
function renderTranslateHint(){
 const panel=$('translateHint'),s=translateHintState;if(!panel||!s)return;
 // Dialog v3 card (app-toolbar.js kd3Head): icon tile, title, the page's site as the chip, × at the end.
 const head=(icon,title,closeLabel)=>kd3Head({icon,title,site:hintHost(s.url||''),level:2,
  close:'<button type="button" class="dialog-close kd3-x" data-translate-hint="close" title="'+esc(closeLabel)+'" aria-label="'+esc(closeLabel)+'">'+KinanIcons.svg('close')+'</button>'});
 panel.classList.add('kd3');
 if(s.done){
  panel.innerHTML=head('check',t('translateHintDone').replace('{l}',s.name),t('close'))+
   '<div class="kx-hint-body"><span>'+esc(t(s.translating?'translateHintTranslating':'translateHintDoneBody'))+'</span>'+
   KinanMotion.progress(100,{cls:'kx-hint-bar'})+'</div>';
  panel.classList.add('kx-hint-is-done');
 }else if(s.downloading){
  const total=s.total||s.mb*1048576,received=Math.min(s.received||0,total),pct=total?Math.round(received*100/total):0;
  panel.innerHTML=head('download',t('translateHintDownloading').replace('{l}',s.name),t('close'))+
   '<div class="kx-hint-body"><span>'+esc(t('translateHintProgress').replace('{a}',String(Math.round(received/1048576))).replace('{b}',String(Math.max(1,Math.round(total/1048576)))))+'</span>'+
   KinanMotion.progress(pct,{cls:'kx-hint-bar'})+'</div>'+
   '<div class="chrome-popover-actions"><button type="button" data-translate-hint="cancel">'+esc(t('translateHintCancel'))+'</button></div>';
 }else{
  panel.innerHTML=head('language',t('translateHintTitle').replace('{l}',s.name),t('close'))+
   // The target is the interface language unless Settings chose another one; then the offer names it.
   '<div class="kx-hint-body">'+esc(t((s.installed?'translateHintAsk':'translateHintAskPack')+(s.to&&s.to!==locale?'Into':'')).replace('{l}',s.name).replace('{t}',s.toName||''))+'</div>'+
   // The main action last (the visual end; on top when the three stack), «Never for this site» a quiet text button.
   '<div class="chrome-popover-actions">'+
   '<button type="button" class="kd3-quiet" data-translate-hint="never">'+esc(t('translateHintNever'))+'</button>'+
   '<button type="button" data-translate-hint="later">'+esc(t('translateHintLater'))+'</button>'+(s.installed
    ?'<button type="button" class="primary" data-translate-hint="translate">'+esc(t('translateHintTranslate'))+'</button>'
    :'<button type="button" class="primary" data-translate-hint="download">'+KinanIcons.svg('download')+'<span>'+esc(t('translateHintDownload').replace('{n}',String(s.mb)))+'</span></button>')+'</div>';
 }
 if(!s.done)panel.classList.remove('kx-hint-is-done');
 if(panel.hidden){panel.hidden=false;overlay()}
 placeTranslateHint(panel);kd3FitActions(panel);
}
// Under the translate icon when it shows (the same placement as its popover); the whole field was the anchor before, so in
// Arabic the bubble hung from the far end of the field, away from the icon (sami, 2026-11-25).
function placeTranslateHint(panel){
 if(typeof placeTranslatePopover==='function'&&$('translateButton')&&!$('translateButton').hidden)return placeTranslatePopover(panel);
 positionChromePopover(panel,$('address'),360);
}
// Called on every state update: once a web page has finished loading in the active tab, ask main once for that page.
function checkTranslateHint(){
 const tab=typeof current==='function'?current():null,url=tab?.url||'';
 // Settings › Language and translation can turn the offer off (pref.translateHint===false); main is still asked, so a
 // language the user always translates is translated without it.
 const key=tab&&/^https?:\/\//.test(url)&&!tab.loading&&!browser.private?tab.id+' '+url:'';
 if(key===translateHintKey)return;
 translateHintKey=key;clearTimeout(translateHintTimer);
 if(!(translateHintState?.downloading||translateHintState?.done)||translateHintState.tabId!==tab?.id)hideTranslateHint();
 if(!key||translateHintSkipped.has(hintHost(url)))return;
 translateHintTimer=setTimeout(()=>{
  if(translateHintKey!==key||typeof api.translateHint!=='function')return;
  api.translateHint().then(info=>{
   if(!info||translateHintKey!==key||info.tabId!==tab.id||translatedNow(tab)||$('translateButton')?.hasAttribute('aria-busy'))return;
   if(info.auto){translateCurrentPage();return}
   if(pref?.translateHint===false||translateHintState?.downloading||translateHintState?.done)return;
   // Audit 2026-12-06: the offer no longer opens over the page by itself (it covered the content on every English site):
   // the translate button in the address field carries a small mark, and a press on it opens this offer.
   translateHintState={...info,downloading:false,waiting:true};markTranslateOffer();
  }).catch(()=>{});
 },700);
}
// The waiting offer's mark on the translate button: only for the page it was made for, while the offer is not open.
function translateOfferWaiting(){
 const s=translateHintState,tab=typeof current==='function'?current():null;
 return !translatedNow(tab)&&!!s&&s.waiting&&!s.downloading&&!s.done&&!!tab&&s.tabId===tab.id&&(s.url||tab.url)===tab.url&&!translateHintSkipped.has(hintHost(tab.url||''))&&$('translateHint')?.hidden!==false;
}
function markTranslateOffer(){
 const b=$('translateButton');if(!b)return;const on=translateOfferWaiting();
 b.classList.toggle('kx-translate-offer',on);
 if(on)b.setAttribute('aria-description',t('translateOfferMark'));else b.removeAttribute('aria-description');
}
// A press on the marked button opens the waiting offer (translate / download / not now / never for this site).
function openTranslateOffer(){
 if(!translateOfferWaiting())return false;
 translateHintState.waiting=false;markTranslateOffer();renderTranslateHint();
 $('translateHint').querySelector('[data-translate-hint].primary,[data-translate-hint]')?.focus({preventScroll:true});
 return true;
}
function startTranslateHintDownload(){
 const s=translateHintState;if(!s||s.downloading)return;
 s.downloading=true;s.received=0;s.total=s.mb*1048576;renderTranslateHint();
 api.translateHintDownload(s.lang,s.url).then(answer=>{
  if(!answer?.ok){if(translateHintState===s){translateHintState=null;hideTranslateHint()}if(!answer?.cancelled)notice('translatePackFailed');return}
  // Same tab, same address as when the download started: translate it now (its own notices say how it goes).
  const tab=typeof current==='function'?current():null,same=!!answer.samePage&&tab?.id===s.tabId&&(tab?.url||'')===s.url;
  if(translateHintState===s){
   s.downloading=false;s.done=true;s.translating=same;
   const panel=$('translateHint');
   if(panel&&!panel.hidden)renderTranslateHint();
   clearTimeout(translateHintDoneTimer);
   translateHintDoneTimer=setTimeout(()=>{if(translateHintState===s){translateHintState=null;hideTranslateHint()}},TRANSLATE_HINT_DONE_MS);
   if(!panel||panel.hidden)notice(t('translateHintDone').replace('{l}',s.name)); // hint was tucked away: say it at the bottom
  }else notice(t('translateHintDone').replace('{l}',s.name));
  if(same)translateCurrentPage();
 }).catch(()=>{if(translateHintState===s){translateHintState=null;hideTranslateHint()}notice('translatePackFailed')});
}
document.addEventListener('click',event=>{
 const button=event.target.closest?.('[data-translate-hint]');if(!button)return;
 const s=translateHintState,action=button.dataset.translateHint;if(!s)return hideTranslateHint();
 if(s.done){translateHintState=null;return hideTranslateHint()}
 if(action==='download')return startTranslateHintDownload();
 if(action==='cancel'){api.translateHintCancel(s.lang).catch(()=>{});return}
 if(action==='translate'){translateHintState=null;hideTranslateHint();translateCurrentPage();return}
 if(action==='never'){
  api.translateHintNever(s.url).then(ok=>{
   if(!ok)return notice('kxOperationFailed');
   translateHintSkipped.add(hintHost(s.url));notice('kxSettingSaved');
  },()=>notice('kxOperationFailed'));
 }
 if(action==='later'||(action==='close'&&!s.downloading))translateHintSkipped.add(hintHost(s.url));
 // × while downloading only tucks the hint away; the download goes on and its notice still comes.
 const panel=$('translateHint');panel.hidden=true;panel.innerHTML='';if(!s.downloading)translateHintState=null;overlay();markTranslateOffer();
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('translateHint')?.hidden){$('translateHint').hidden=true;if(!translateHintState?.downloading)translateHintState=null;overlay()}});
document.addEventListener('pointerdown',event=>{const panel=$('translateHint');if(panel&&!panel.hidden&&!translateHintState?.downloading&&!panel.contains(event.target)&&!event.target.closest?.('#address,#translateButton'))hideTranslateHint()},true);
if(typeof api!=='undefined'&&typeof api.onTranslatePackProgress==='function')api.onTranslatePackProgress(value=>{
 const s=translateHintState;if(!s||!s.downloading||value.lang!==s.lang)return;
 s.received=Number(value.received)||0;s.total=Number(value.total)||s.total;if(!$('translateHint').hidden)renderTranslateHint();
});
addEventListener('resize',()=>{const panel=$('translateHint');if(panel&&!panel.hidden)placeTranslateHint(panel)});
