 // The interface size (pref.fontScale, the shell zoom): one control drawn in Settings › Accessibility and in Customize ›
 // Fonts, both saved by the same data-kx-font-scale change handler.
 const interfaceSize=()=>'<label class="kx-select">'+tr('kxAccessibilityScale')+'<select data-kx-font-scale>'+
  [['small','kxAccessibilityCompact'],['normal','kxAccessibilityNormal'],['large','kxAccessibilityLarge'],['xl','kxAccessibilityXL']]
   .map(([id,label])=>'<option value="'+id+'" '+(ensure().fontScale===id?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select></label>';
 // The sticky-note options, in Settings → الملاحظات اللاصقة (under its «shown» switch) and in Card settings. The
 // controls are handled in app-sticky-notes.js (data-kn-*). The rail's note button never hides, so it has no switch.
 const KN_CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
 const knSwitch=(on,label,key,owns)=>'<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-kn-pref="'+key+'" '+(on?'checked':'')+(owns?controls(owns):'')+'></label>';
 function stickyNotesOptions(x){
  const KN=window.KINAN_STICKY_NOTES;
  return knSwitch(x.removeChecked,'knRemoveChecked','removeChecked')+note('knRemoveCheckedNote')+
   knSwitch(x.askDelete,'knAskDelete','askDelete')+
   '<div class="kx-select kn-row"><span>'+tr('knDefaultColor')+'</span><div class="kn-swatches" role="group" aria-label="'+tr('knDefaultColor')+'">'+
    KN.COLORS.map(c=>'<button type="button" class="kn-sw" data-kn-default-color="'+c+'" style="--d:'+KN.SWATCH[c]+'" aria-pressed="'+(x.color===c)+'" title="'+tr('knColor_'+c)+'" aria-label="'+tr('knColor_'+c)+'">'+(x.color===c?KN_CHECK:'')+'</button>').join('')+'</div></div>'+
   segmented('knFontSize','data-kn-font',x.fontSize,[['small','knFontSmall'],['normal','knFontNormal'],['large','knFontLarge']]);
 }
 // Settings → Add-ons → مراقب الأسعار (price watcher). The card is drawn here so every row keeps the add-on card's
 // shapes; ui/app-price-watch.js fills the saved values and the watched-product list into these controls.
 const PRICE_WATCH_INTERVALS=[60,180,360,720,1440];
 const PRICE_WATCH_MIN_DROPS=[0,1,2,3,5,10];
 function priceWatchSettings(){
  const priv=getBrowser().private,onToolbar=ensure().toolbarItems.includes('priceWatch');
  const minDrop=PRICE_WATCH_MIN_DROPS.map(value=>'<option value="'+value+'">'+(value?value+'%':tr('priceWatchMinDropAny'))+'</option>').join('');
  return addonCard('priceWatch','priceWatchTitle',
   (priv?'<p class="kx-note">'+tr('priceWatchPrivateNote')+'</p>':'')+
   '<label class="kx-toggle"><span>'+tr('priceWatchIcon')+'</span><input type="checkbox" role="switch" data-kx-price-icon '+(onToolbar?'checked':'')+'></label>'+
   '<label class="kx-toggle"><span>'+tr('priceWatchEnabled')+'</span><input type="checkbox" role="switch" data-kx-price-enabled'+controls('priceWatch')+' checked></label>'+
   dependents('priceWatch',true,
    '<label class="kx-toggle"><span>'+tr('priceWatchNotify')+'</span><input type="checkbox" role="switch" data-kx-price-notify checked></label>'+
    '<label class="kx-select"><span>'+tr('priceWatchMinDrop')+'</span><select data-kx-price-mindrop>'+minDrop+'</select></label>'+
    '<label class="kx-select"><span>'+tr('priceWatchEvery')+'</span><select data-kx-price-interval>'+PRICE_WATCH_INTERVALS.map(m=>'<option value="'+m+'">'+tr('priceWatchEvery'+m)+'</option>').join('')+'</select></label>'+
    // Price compare: its switch only. The country and city come from the weather card or the IP (main.js), never a list.
    '<label class="kx-toggle"><span>'+tr('priceWatchCompareEnabled')+'</span><input type="checkbox" role="switch" data-kx-price-compare-enabled checked></label>'+note('priceWatchCompareNote')+
    '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-price-add>'+tr('priceWatchAddCurrent')+'</button>'+
     '<button type="button" class="kx-action" data-kx-price-link-toggle>'+tr('priceWatchAddLink')+'</button>'+
     '<button type="button" class="kx-action" data-kx-price-check>'+tr('priceWatchCheckNow')+'</button></div>'+
    '<form class="kx-price-watch-link" data-kx-price-link-form hidden><input type="url" name="url" dir="ltr" autocomplete="off" spellcheck="false" placeholder="'+tr('priceWatchAddLinkPlaceholder')+'" aria-label="'+tr('priceWatchAddLink')+'"><button type="submit" class="kx-action">'+tr('priceWatchAddLinkButton')+'</button></form>'+
    '<div id="kxPriceWatchSummary" class="kx-price-watch-summary" aria-live="polite"></div>'+
    '<div id="kxPriceWatchList" class="kx-price-watch-list" role="list" aria-live="polite"><p class="kx-note">'+tr('priceWatchLoading')+'</p></div>')+
   // Discount coupons live in this card: they are the price watcher's checkout half (electron/coupons.js).
   '<label class="kx-toggle"><span>'+tr('couponsEnabled')+'</span><input type="checkbox" role="switch" data-kx-coupons-enabled checked></label>'+note('couponsSettingsNote')+
   '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-coupons-update>'+tr('couponsUpdateList')+'</button>'+
    '<button type="button" class="kx-action" data-kx-coupons-clear-disabled>'+tr('couponsClearDisabled')+'</button></div>'+
   '<p class="kx-note" id="kxCouponsMeta" aria-live="polite"></p>'+
   linkRow('priceWatchCustomize','priceWatchCustomizeNote','price-watch-icons','priceWatchOpenCustomize')+
   dangerRow('priceWatchClear','priceWatchClearNote','data-kx-price-clear="1"','priceWatchClearButton')
  );
 }
 // Site apps (owner 2026-12-11): part of the browser, not an add-on, so a page of its own in the Browsing group; the
 // address bar offers «install» and «open in app» per site. ui/app-site-apps.js fills the body.
 function siteAppsSettings(){
  return group('siteAppsTitle',
   '<div id="kxSiteAppsBody" role="region" aria-live="polite"><p class="kx-note">'+tr('siteAppsLoading')+'</p></div>');
 }
 // Settings → Add-ons → محرّر بي دي إف (owner 2026-12-08, docs/design/pdf-editor/PROPOSAL.ar.md §5.1): its switch in the
 // heading, then the toolbar icon, «افتح في المحرّر» over Chromium's viewer, «تحرير» in Downloads, the shortcut (changed on
 // the Shortcuts page, where conflicts are refused) and the privacy line. The editor never opens PDFs instead of the viewer.
 function pdfEditorSettings(){
  const x=ensure(),on=x.pdfEditorEnabled!==false,key=(window.KINAN_SHORTCUTS?.bindings(getBrowser().shortcuts||{})||{}).pdfEditor||'';
  return addonCard('pdfEditor','pdfEditorTitle','<div class="kx-internal-addon">'+
   '<label class="kx-toggle"><span>'+tr('pdfEditorIcon')+'</span><input type="checkbox" role="switch" data-kx-pdf-icon '+(x.toolbarItems.includes('pdfEditor')?'checked':'')+'></label>'+
   toggle('pdfEditorViewerButton','pdfEditorViewerButton',x.pdfEditorViewerButton!==false)+toggle('pdfEditorDownloadsEdit','pdfEditorDownloadsEdit',x.pdfEditorDownloadsEdit!==false)+
   '<div class="kx-select kx-link-row"><span class="kx-row-label">'+tr('pdfEditorShortcut')+'<small>'+tr('pdfEditorShortcutNote')+'</small></span>'+
    (key?'<kbd class="kx-kbd" dir="ltr" data-kx-pdf-key>'+esc(key)+'</kbd>':'')+'<button type="button" class="kx-row-button" data-kx-action="open-shortcuts"><span aria-hidden="true">'+KinanIcons.svg('keyboard')+'</span><span>'+tr('pdfEditorShortcutOpen')+'</span></button></div>'+
   note('pdfEditorPrivacy')+'</div>',
   {sw:'<label class="kx-toggle"><span class="kx-visually-hidden">'+tr('pdfEditorEnabled')+'</span><input type="checkbox" role="switch" data-kx-pref="pdfEditorEnabled" '+(on?'checked':'')+'></label>',off:!on});
 }
 // Arabic video subtitles (electron/subtitles/video-subtitles.js). The card is drawn here with the shared helpers;
 // ui/app-video-subtitles.js fills the saved values in and saves changes. Key and password boxes are never filled: the
 // main process says only whether each one is saved.
 const VSUB_BACKGROUNDS=[0,25,40,60,75,90];
 const VSUB_ORDERS=['subdl,opensubtitles','opensubtitles,subdl','subdl','opensubtitles'];
 function videoSubtitlesSettings(){
  const priv=getBrowser().private;
  const secret=(field,label,type)=>'<label class="kx-select"><span>'+tr(label)+' <small data-kx-vsub-state="'+field+'"></small></span>'+
   '<input type="'+type+'" dir="ltr" autocomplete="off" spellcheck="false" data-kx-vsub-secret="'+field+'" aria-label="'+tr(label)+'"></label>';
  return addonCard('videoSubtitles','vsubTitle',
   (priv?'<p class="kx-note">'+tr('vsubPrivateNote')+'</p>':'')+
   dependents('videoSubtitles',true,
    note('vsubHow')+
    segmented('vsubFontSize','data-kx-vsub-font','normal',[['small','vsubFontSmall'],['normal','vsubFontNormal'],['large','vsubFontLarge']])+
    '<label class="kx-select"><span>'+tr('vsubBackground')+'</span><select data-kx-vsub-background>'+VSUB_BACKGROUNDS.map(v=>'<option value="'+v+'">'+tr('vsubBg'+v)+'</option>').join('')+'</select></label>'+
    '<label class="kx-toggle"><span>'+tr('vsubAudioSync')+'</span><input type="checkbox" role="switch" data-kx-vsub-audio checked></label>'+note('vsubAudioSyncNote')+
    note('vsubShortcuts')+
    '<h4 class="kx-sub">'+tr('vsubSourcesTitle')+'</h4>'+note('vsubSourcesNote')+
    '<label class="kx-select"><span>'+tr('vsubProviders')+'</span><select data-kx-vsub-order>'+VSUB_ORDERS.map(v=>'<option value="'+v+'">'+tr('vsubOrder_'+v.replace(',','_'))+'</option>').join('')+'</select></label>'+
    '<form data-kx-vsub-form>'+secret('subdlKey','vsubSubdlKey','password')+secret('osKey','vsubOsKey','password')+secret('osUser','vsubOsUser','text')+secret('osPassword','vsubOsPassword','password')+
     '<label class="kx-select"><span>'+tr('vsubProxy')+'</span><input type="url" dir="ltr" autocomplete="off" spellcheck="false" data-kx-vsub-proxy placeholder="https://" aria-label="'+tr('vsubProxy')+'"></label>'+note('vsubProxyNote')+
     '<div class="kx-inline-actions"><button type="submit" class="kx-action">'+tr('vsubSave')+'</button></div></form>'+
    '<p class="kx-note" data-kx-vsub-message role="status" aria-live="polite"></p>'+
    '<h4 class="kx-sub">'+tr('vsubSitesOff')+'</h4><div id="kxVsubSites"></div>'+
    '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-vsub-action="clearOffsets">'+tr('vsubClearOffsets')+'</button>'+
     '<button type="button" class="kx-action" data-kx-vsub-action="clearCache">'+tr('vsubClearCache')+'</button></div>'),
   {sw:'<label class="kx-toggle"><span class="kx-visually-hidden">'+tr('vsubEnabled')+'</span><input type="checkbox" role="switch" data-kx-vsub-enabled'+controls('videoSubtitles')+' checked></label>'});
 }
 function stickyNotesSettings(){
  const x=window.KINAN_STICKY_NOTES.normalizePrefs(p().stickyNotes);
  // Add-ons card: its «shown» switch is the same preference Home elements and Card settings use, so turning the notes
  // off here turns them off there (and back).
  return addonCard('stickyNotes','knTitle',
   (getBrowser().private?'<p class="kx-note">'+tr('knPrivateNote')+'</p>':'')+
   knSwitch(x.visible,'knShow','visible','stickyNotes')+dependents('stickyNotes',!!x.visible,stickyNotesOptions(x))+
   dangerRow('knDeleteAll','knDeleteAllNote','data-kn-action="delete-all"','knDeleteAllButton')
  );
 }
 // B+ add-on card: one card per add-on (ad blocker, screenshot, video skip, KINAN VPN). The heading is the shared
 // group() heading (icon tile and subtitle from GROUP_META/kxSub_) plus a status chip and the add-on's main switch.
 const addonCard=(id,key,body,o={})=>group(key,body,{...o,addon:id});
 // Site dark mode: the general mode and the sites that have a choice of their own (electron/site-dark-ipc.js).
 // The list is drawn after the card appears, from the same state the address-bar menu reads.
 const siteDarkRow=(site)=>{const host=esc(site.key);
  return '<div class="kx-select kx-site-dark-row" data-kx-site-dark-row="'+host+'"><span class="kx-site-dark-host" dir="ltr">'+host+'</span>'+
   '<span class="kx-site-dark-tools"><select class="kx-site-dark-set" data-kx-site-dark-set="'+host+'" aria-label="'+host+'">'+
   [['auto','siteDarkFollow'],['on','siteDarkOn'],['off','siteDarkOff']].map(([value,key])=>'<option value="'+value+'" '+
    ((value==='auto'&&typeof site.on!=='boolean')||(value==='on'&&site.on===true)||(value==='off'&&site.on===false)?'selected':'')+'>'+tr(key)+'</option>').join('')+
   '</select><span class="km-actions km-still">'+KinanMotion.action({attrs:'data-kx-site-dark-remove="'+host+'" data-k-tip="'+tr('siteDarkRemove')+'"',label:tr('siteDarkRemove'),name:'trash',danger:true,cls:'kx-site-dark-remove'})+'</span></span></div>'};
 const siteDarkSettings=()=>{setTimeout(()=>{void refreshSiteDarkCard()},0);
  return group('siteDarkTitle','<div id="kxSiteDarkBody" class="kx-site-dark" role="region" aria-live="polite"><p class="kx-note">'+tr('siteDarkSitesLoading')+'</p></div>')};
 async function refreshSiteDarkCard(){
  const body=$('kxSiteDarkBody');if(!body)return;
  let state=null;try{state=await api.siteDarkSites?.()}catch{}
  if(!body.isConnected)return;
  if(!state){body.textContent=tr('siteDarkFailed');return}
  body.innerHTML=segmented('siteDarkMode','data-kx-site-dark-mode',state.mode,[['auto','siteDarkModeAuto'],['always','siteDarkModeAlways'],['never','siteDarkModeNever']])+
   '<h4 class="kx-sub">'+tr('siteDarkSitesTitle')+'</h4>'+
   (state.sites.length?state.sites.map(siteDarkRow).join(''):'<p class="kx-note">'+tr('siteDarkNoSites')+'</p>');
  for(const mode of body.querySelectorAll('[data-kx-site-dark-mode]'))mode.addEventListener('click',()=>{
   void api.siteDarkMode?.(mode.getAttribute('data-kx-site-dark-mode')).then(()=>refreshSiteDarkCard()).catch(()=>{})});
  for(const select of body.querySelectorAll('[data-kx-site-dark-set]'))select.addEventListener('change',()=>{
   const value=select.value,on=value==='auto'?null:value==='on';
   void api.siteDarkSet?.({url:'https://'+select.getAttribute('data-kx-site-dark-set'),on}).then(()=>refreshSiteDarkCard()).catch(()=>{})});
  for(const remove of body.querySelectorAll('[data-kx-site-dark-remove]'))remove.addEventListener('click',()=>{
   void api.siteDarkSet?.({url:'https://'+remove.getAttribute('data-kx-site-dark-remove'),remove:true}).then(()=>refreshSiteDarkCard()).catch(()=>{})});
 }
 // The general text size for every site (electron/site-style-ipc.js): one slider, 100% is the site's own size,
 // and a site's own size from the «مظهر الموقع» window beats it. Built with elements, like the dark card's rows.
 const siteTextSizeSettings=()=>{setTimeout(()=>{void refreshSiteTextSizeCard()},0);
  return group('siteTextSizeTitle','<div id="kxSiteTextSizeBody" role="region" aria-live="polite"><p class="kx-note">'+tr('siteTextSizeNote')+'</p></div>')};
 async function refreshSiteTextSizeCard(){
  const body=$('kxSiteTextSizeBody');if(!body)return;
  let state=null;try{state=await api.siteStyleState?.()}catch{}
  if(!body.isConnected)return;
  if(!state||state.private){const p=document.createElement('p');p.className='kx-note';p.textContent=tr(state?'siteStylesPrivate':'siteTextSizeFailed');body.replaceChildren(p);return}
  const row=document.createElement('label');row.className='kx-range';
  const name=document.createElement('span');name.textContent=tr('siteTextSize');
  const range=document.createElement('input');
  range.type='range';range.min='80';range.max='150';range.step='5';
  range.value=String(state.textScaleDefault||100);
  range.dataset.kxSiteTextSize='';
  range.setAttribute('aria-label',tr('siteTextSize'));
  const out=document.createElement('output');out.textContent=range.value+'%';
  row.append(name,range,out);
  const note=document.createElement('p');note.className='kx-note';note.textContent=tr('siteTextSizeNote');
  body.replaceChildren(note,row);
  let pending=0;
  const save=()=>{void api.siteTextScaleSet?.(Number(range.value)).catch(()=>{})};
  range.addEventListener('input',()=>{
   out.textContent=range.value+'%';
   if(!pending)pending=setTimeout(()=>{pending=0;save()},150);
  });
  range.addEventListener('change',()=>{clearTimeout(pending);pending=0;save()});
 }
 const advRow=(id,disabled=false)=>'<button type="button" class="kx-adv-row km-tint" data-kx-action="ext-adv-'+id+'"'+(disabled?' disabled':'')+'><span>'+tr('kxAdvancedSettings')+'</span>'+KinanIcons.svg('chevron-right')+'</button>';
 const ADV_TITLES={video:'videoSkipTitle',adblock:'adBlocker'};
