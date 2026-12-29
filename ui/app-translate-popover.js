'use strict';
// The translate button inside the address field (#translateButton) and its popover (#translatePopover): translate this
// page into the chosen language or show the original, pick Arabic or English as the target, and stop the offer for the
// site. Everything goes through the channels the page menu and Settings already use (translate-page, translate-settings,
// translate-settings-set, translate-hint-never). The popover is the same shell as the other address-bar popovers.
// Translation belongs to the live document, not its display URL (which can change without a navigation).
let translateTarget='',translateStatus='',translateBusy=false;
function translatedNow(tab=typeof current==='function'?current():null){return !!tab?.translated}
// The button shows only where translation is needed: the page's language is not the target (the translation hint's own
// detection, channel translate-hint, null for the same language, never-translate languages and "don't ask" sites), or
// while the page is translated (to show the original). tab id -> {url,need}.
const translateNeed=new Map();let translateNeedKey='',translateNeedTimer=0;
function translateIconWanted(tab){if(!tab)return false;if(translatedNow(tab))return true;const n=translateNeed.get(tab.id);return !!n&&n.url===tab.url&&n.need}
function syncTranslateButton(){
 const b=$('translateButton');if(!b)return;
 const tab=current(),web=/^https?:/i.test(tab?.url||'');
 b.hidden=!(web&&translateIconWanted(tab));b.classList.toggle('is-active',!b.hidden&&translatedNow(tab));if(b.hidden)closeTranslatePopover();
 if(typeof markTranslateOffer==='function')markTranslateOffer();
 const hint=$('translateHint');if(hint&&!hint.hidden&&typeof placeTranslateHint==='function')placeTranslateHint(hint);
}
function checkTranslateNeed(){
 const tab=current(),url=tab?.url||'',key=tab&&!translatedNow(tab)&&/^https?:\/\//i.test(url)&&!tab.loading?tab.id+' '+url:'';
 if(key===translateNeedKey)return;
 translateNeedKey=key;clearTimeout(translateNeedTimer);
 if(!key||typeof api.translateHint!=='function')return;
 translateNeedTimer=setTimeout(()=>api.translateHint().then(info=>{
  if(translateNeedKey!==key)return;
  translateNeed.set(tab.id,{url,need:!!info&&info.tabId===tab.id});syncTranslateButton();
 }).catch(()=>{}),700);
}
function closeTranslatePopover(){
 const panel=$('translatePopover');if(!panel||panel.hidden)return;
 panel.hidden=true;$('translateButton')?.setAttribute('aria-expanded','false');overlay();syncTranslateButton();
}
function placeTranslatePopover(panel){positionChromePopover(panel,$('translateButton'),320)}
function translateTargetLang(){return translateTarget||(locale==='en'?'en':'ar')}
// Arabic and English keep the existing translations used by the two quick choices. Other targets are saved in Settings.
function translateLanguageLabel(code){
 if(code==='ar'||code==='en')return t(code==='en'?'tpLangEn':'tpLangAr');
 try{return new Intl.DisplayNames([locale],{type:'language',fallback:'code'}).of(code)||code}catch{return code}
}
function renderTranslatePopover(){
 const panel=$('translatePopover');if(!panel||panel.hidden)return;
 const target=translateTargetLang(),done=translatedNow(),priv=!!browser.private,name=translateLanguageLabel;
 const choice=l=>'<button type="button" class="reader-choice'+(target===l?' selected':'')+'" data-tp-target="'+l+'" aria-pressed="'+(target===l)+'">'+esc(name(l))+'</button>';
 const html='<div class="chrome-popover-heading"><strong>'+KinanIcons.svg('language')+'<span>'+esc(t('tpTitle'))+'</span></strong>'+
  '<button type="button" data-tp-close title="'+esc(t('close'))+'" aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button></div>'+
  '<div class="site-info-body translate-body">'+
  '<small class="translate-status" role="status" aria-live="polite">'+esc(translateStatus)+'</small>'+
  '<div class="translate-actions"><button type="button" class="primary" data-tp-act="translate"'+(done||translateBusy?' disabled':'')+'>'+esc(t('tpTranslate').replace('{l}',name(target)))+'</button>'+
  '<button type="button" data-tp-act="original"'+(!done||translateBusy?' disabled':'')+'>'+esc(t('tpShowOriginal'))+'</button></div>'+
  (priv?'':'<div class="translate-target"><span id="tpTargetLabel">'+esc(t('tpTarget'))+'</span><div class="kx-choices kx-seg reader-seg" role="group" aria-labelledby="tpTargetLabel">'+choice('ar')+choice('en')+'</div></div>'+
   '<button type="button" class="translate-never" data-tp-act="never">'+esc(t('tpNever'))+'</button>')+'</div>';
 // Built with DOMParser: the project keeps innerHTML assignments to a closed list (lint-innerhtml-qa); every text above is escaped.
 panel.replaceChildren(...new DOMParser().parseFromString(html,'text/html').body.childNodes);
 panel.setAttribute('aria-label',t('tpTitle'));
 placeTranslatePopover(panel);
}
async function openTranslatePopover(){
 const panel=$('translatePopover'),button=$('translateButton');if(!panel||!button||button.hidden)return;
 if(!panel.hidden)return closeTranslatePopover();
 closeSiteInfo();closeBlockReport();closeReaderSettings();closeDownloadsPopover();closeNotePanel();hideMenu(true);closeToolbarMore();closeTabContext();hideTranslateHint();window.KINAN_SITE_DARK?.close(); // one surface at a time (audit 2026-12-06)
 translateStatus=translatedNow()?t('tpDone'):'';translateBusy=false;
 // Owner O1: shown at once with the last known target, redrawn if the saved one differs.
 panel.hidden=false;button.setAttribute('aria-expanded','true');renderTranslatePopover();overlay(true);
 panel.querySelector('[data-tp-act]:not([disabled])')?.focus();
 const before=translateTarget;
 try{const data=await api.translateSettings();translateTarget=data?.settings?.target||''}catch{translateTarget=before}
 if(panel.hidden||translateTarget===before)return;
 renderTranslatePopover();panel.querySelector('[data-tp-act]:not([disabled])')?.focus();
}
async function runTranslateAction(act){
 const tab=current();
 if(act==='never'){
  if(tab?.url){await api.translateHintNever(tab.url).catch(()=>{});translateNeed.set(tab.id,{url:tab.url,need:false})}
  translateStatus=t('tpNeverDone');renderTranslatePopover();return;
 }
 translateBusy=true;translateStatus=t('tpWorking');renderTranslatePopover();
 const result=await translateCurrentPage(act).catch(()=>'failed');
 translateBusy=false;
 translateStatus=t(result==='translated'?'tpDone':result==='restored'?'tpRestored':result==='fallback'||result==='offered'?'tpExternal':result==='no-model'?'tpNoModel':result==='same-language'?'tpSameLanguage':'tpFailed').replace(/\{(l|اللغة)\}/g,()=>translateLanguageLabel(translateTargetLang()));
 renderTranslatePopover();
 const p=$('translatePopover');if(!p.hidden)(p.querySelector('[data-tp-act]:not([disabled])')||p.querySelector('[data-tp-close]'))?.focus();
}
// A waiting translation offer (its mark on the button, app-translate-hint.js) opens first; otherwise the popover.
$('translateButton').addEventListener('click',()=>{if($('translateHint')?.hidden===false){hideTranslateHint();return}if(typeof openTranslateOffer==='function'&&$('translatePopover').hidden&&openTranslateOffer())return;void openTranslatePopover()});
$('translatePopover').addEventListener('click',async e=>{
 if(e.target.closest('[data-tp-close]')){closeTranslatePopover();$('translateButton')?.focus();return}
 const lang=e.target.closest('[data-tp-target]')?.dataset.tpTarget;
 if(lang){const saved=await api.translateSettingsSet({target:lang}).catch(()=>null);if(saved){translateTarget=saved.target||'';renderTranslatePopover();$('translatePopover').querySelector('[data-tp-target="'+lang+'"]')?.focus()}return}
 const act=e.target.closest('[data-tp-act]')?.dataset.tpAct;if(act&&!translateBusy)void runTranslateAction(act);
});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||$('translatePopover')?.hidden)return;
 closeTranslatePopover();$('translateButton')?.focus();
});
addEventListener('resize',()=>{const p=$('translatePopover');if(p&&!p.hidden)placeTranslatePopover(p)});
