 function defaultBody(){
  queueMicrotask(()=>void loadDefaultState());
  return group('kxDefaultBrowser',note('kxDefaultSetHint')+'<div id="kxDefaultStatus">'+defaultRow()+'</div>');
 }
 // Site styles «مظهر الموقع» (feat/site-styles): the saved rules, each with its switch, edit and delete. The rule
 // itself is written on the page it belongs to; this page only lists, searches, exports and imports them.
 // How to use it, as numbered steps; the shortcut is the one bound now, or only the button when none is.
 function siteStylesSteps(){
  const key=h.shortcutText('siteStyles');
  return group('siteStylesStepsTitle','<ol class="kx-note ss-steps">'+['siteStylesStep1',key?'siteStylesStep2':'siteStylesStep2NoKey','siteStylesStep3','siteStylesStep4','siteStylesStep5','siteStylesStep6']
   .map(step=>'<li>'+tr(step).replace('{0}',()=>'<kbd dir="ltr">'+esc(key)+'</kbd>')+'</li>').join('')+'</ol>');
 }
 // One section for the one address-bar window: dark mode, then the saved looks, then how to use both.
 function siteStylesBody(){
  queueMicrotask(()=>void window.KinanSiteStyles?.loadList());
  const query=window.KinanSiteStyles?.query?.()||'';
  return siteDarkSettings()+siteTextSizeSettings()+group('siteStyles',
   note('siteStylesNote')+
   '<label class="kx-select kx-ss-search"><span>'+tr('siteStylesSearch')+'</span>'+
    '<input type="search" id="kxSiteStylesSearch" value="'+esc(query)+'" placeholder="'+esc(tr('siteStylesSearchPlaceholder'))+'" autocomplete="off" spellcheck="false" aria-label="'+tr('siteStylesSearch')+'"></label>'+
   '<div id="kxSiteStylesList" class="kx-ss-list"><p class="ss-empty">'+tr('siteStylesLoading')+'</p></div>'+
   link('site-styles-export','siteStylesExport')+link('site-styles-import','siteStylesImport'))+
   siteStylesSteps()+
   dangerCard(dangerRow('siteStylesDeleteAll','siteStylesDeleteAllNote','data-kx-action="site-styles-delete-all"','siteStylesDeleteAll'));
 }
 const permissionSite=(()=>{
  let url='';
  return {
   select(value){url=value},
   current(sites){
    if(!sites.some(item=>item.url===url))url=sites[0]?.url||'';
    return url||null;
   }
  };
 })();
 function settingsBody(key){
  const x=ensure(),b=getBrowser();
  const availableSites=(b.tabs||[]).filter(item=>/^https?:\/\//i.test(item.url));
  const site=permissionSite.current(availableSites);
  const choose=(attr,current,choices)=>'<select '+attr+'>'+choices.map(([id,label])=>
   '<option value="'+esc(id)+'" '+(String(current)===String(id)?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select>';
  if(key==='floating')return floatingSettings();
  if(key==='siteApps')return siteAppsSettings();
  if(key==='siteStyles')return siteStylesBody();
  if(key==='profile'){
   const name=b.localProfile?.name||'';
   const icon=Array.from(name||t('kxProfileUser'))[0]||'K';
   return group('kxProfile','<div class="kx-profile-preview"><span class="kx-profile-avatar">'+
    esc(icon)+'</span><div><strong>'+esc(name||t('kxProfileUser'))+
    '</strong></div></div>'+
    '<form id="kxProfileForm" class="kx-profile-form"><label class="kx-select">'+tr('kxLocalProfileName')+
    '<input name="name" required maxlength="48" autocomplete="off" value="'+esc(name)+'"></label>'+
    '<button class="kx-action" type="submit">'+tr('kxSaveProfile')+'</button></form>')+
    group('accountsTitle','<p class="kx-note">'+tr('accountsNote')+'</p><div id="kxAccounts" class="kx-accounts">'+tr('privacySummaryLoading')+'</div>');
  }
  // Appearance in settings is only the shortcut to the appearance window.
  if(key==='appearance')return appearanceSettings();
  if(key==='backup')return group('backupTitle',note('backupNote')+'<div class="kx-privacy-actions">'+link('backup-export','backupExport')+link('backup-import','backupImport')+'</div>');
  if(key==='autofill')return autofillBody();
  if(key==='search')return searchSettings();
  // Downloads, Startup, Accessibility, Appearance and Performance are one group each, nothing folds (sami's review,
  // 2026-11-13). Privacy and Language keep their groups.
  if(key==='startup')return group('kxStartup',[['startupMode',[['restore','kxRestoreSession'],['home','kxKinanHome'],['google','kxGoogleHome']]],
    ['newTabMode',[['google','kxGoogleHome'],['kinan','kxKinanHome']]]].map(([name,options])=>
    '<label class="kx-select">'+tr(name==='startupMode'?'kxStartup':'newTab')+
    '<select data-kx-browser="'+name+'">'+options.map(([v,label])=>
    '<option value="'+v+'" '+(b[name]===v?'selected':'')+'>'+(label==='kxGoogleHome'?engineHomeLabel(b.searchEngine):tr(label))+'</option>').join('')+
    '</select></label>').join(''));
  // Language and translation, grouped by what each part does: the interface language, page translation, the engine,
  // and the models on the device. Everything but the language and the offer switch lives in main (store.translation,
  // translation packs) and is drawn by drawTranslation() once it arrives.
  if(key==='language')return group('kxLanguageTitle',pick('data-kx-lang',getLocale(),
   [['ar','arabic'],['en','english']]))+
   // Page translation and the engine are one card (Sami, batch 3); Language and Translation models stay their own.
   group('kxTranslationTitle',toggle('translateHint','kxTranslateHintSetting',x.translateHint!==false,'translateHint')+'<div id="kxTrPage">'+trPageHtml()+'</div><div id="kxTrEngine" class="kx-tr-engine">'+trEngineHtml()+'</div>')+
   group('kxTrModelsTitle','<div id="kxTrModels">'+trModelsHtml()+'</div><div id="kxTrPicker">'+trPickerHtml()+'</div>');
  // One Downloads page: the download settings only; Performance and Default browser follow it in the navigation.
  if(key==='downloads')return group('kxDownloads',
   '<div class="kx-folder-row" id="kxDownloadFolder"><span>'+tr('downloadFolderSetting')+'</span><span dir="ltr" id="kxDownloadFolderPath">'+esc(b.downloadFolder||'')+'</span><button type="button" data-kx-download-folder>'+tr('downloadFolderChange')+'</button></div>'+
   toggle('downloadAskLocation','downloadChooseLocation',!!b.downloadAskLocation)+
   toggle('fastDownloadEnabled','fastDownloadSetting',b.fastDownloadEnabled!==false)+note('fastDownloadSettingNote')+
   toggle('downloadScan','downloadScanSetting',b.downloadScan!==false)+note('downloadScanSettingNote')+
   multiDownloadSites(b)+link('downloads','downloadShow'));
  // One Printing page: Windows' own dialog instead of KINAN's preview, off by default (print-preview.js).
  if(key==='printing')return group('kxPrinting',note('kxPrintingNote')+
   toggle('windowsPrintDialog','kxUseWindowsPrintDialog',!!b.windowsPrintDialog)+note('kxUseWindowsPrintDialogNote'));
  if(key==='privacy'){
   const types=[['notifications','sitePermissionNotifications'],
    ['geolocation','sitePermissionLocation'],['media','sitePermissionMedia'],
    ['clipboard-read','sitePermissionClipboardRead'],['clipboard-sanitized-write','sitePermissionClipboardWrite'],
    ['fullscreen','sitePermissionFullscreen'],['pointerLock','sitePermissionPointerLock'],['popups','sitePermissionPopups']];
   const picker=availableSites.length?
    '<label class="kx-select">'+tr('kxPrivacyForSite')+'<select data-kx-site-select>'+
    availableSites.map(tab=>'<option value="'+esc(tab.url)+'" '+
      (tab.url===site?'selected':'')+'>'+esc(tab.title||new URL(tab.url).hostname)+'</option>').join('')+
    '</select></label>':'';
   const permissions=site?
    picker+'<p class="kx-note" dir="ltr">'+esc(new URL(site).origin)+'</p>'+
    types.map(([perm,label])=>'<label class="kx-permission"><span>'+tr(label)+'</span>'+
     choose('data-kx-site-permission="'+perm+'" data-kx-site-url="'+esc(site)+'"',
      'default',[['default','sitePermissionAsk'],['allow','sitePermissionAllow'],['block','sitePermissionBlock']])+
     '</label>').join('')+note('kxPrivacyNotice'):
    note('kxPrivacySelectSite');
   return group('kxSecurityTitle',
    toggle('httpsFirst','httpsFirstSetting',b.httpsFirst!==false)+note('httpsFirstSettingNote')+
    toggle('stripTracking','stripTrackingSetting',b.stripTracking!==false)+note('stripTrackingSettingNote')+
    // Quick Peek (electron/quick-peek.js): peeks stay out of history until opened as a tab; default on.
    toggle('quickPeekNoHistory','quickPeekNoHistorySetting',b.quickPeekNoHistory!==false)+note('quickPeekNoHistoryNote')+
    '<label class="kx-select"><span>'+tr('pageBehaviorGlobalAutoplay')+'</span><select data-kx-autoplay-global>'+
    [['default','pageBehaviorAutoplayDefault'],['block','pageBehaviorAutoplayBlock']]
     .map(([v,k])=>'<option value="'+v+'" '+((b.pageBehavior?.autoplay||'default')===v?'selected':'')+'>'+tr(k)+'</option>').join('')+
    '</select></label>'+note('pageBehaviorGlobalNote')+
    // Copy and right-click on every site, on by default (owner 2026-12-11); a site turns it off in its information popover.
    '<label class="kx-toggle"><span>'+tr('pageBehaviorGlobalCopy')+'</span><input type="checkbox" role="switch" data-kx-copy-global '+(b.pageBehavior?.allowCopy!==false?'checked':'')+'></label>'+note('pageBehaviorGlobalCopyNote')+
    '<label class="kx-toggle"><span>'+tr('restoreLoginSessions')+'</span><input type="checkbox" data-login-session-toggle '+(b.restoreLoginSessions!==false?'checked':'')+'></label>')+
    group('kxSiteData','<div id="kxPrivacySummary" class="kx-system-metrics">'+tr('privacySummaryLoading')+'</div>'+
    '')+dangerCard(dangerRow('clearDataTitle','clearDataCaption','data-kx-action="clear-all"','dangerClear')+dangerRow('clearCurrentSiteData','clearCurrentSiteCaption','data-kx-action="clear-site-data-current"','dangerClear')+
     dangerRow('clearAllSiteData','clearAllSiteCaption','data-kx-action="clear-site-data-all"','dangerClear'))+group('cookieManagerTitle','<div id="kxCookieManager" class="kx-cookies">'+tr('privacySummaryLoading')+'</div>')+group('kxPrivacyForSite',permissions)+
    group('sitePermissionsAll','<div id="kxSitePermissionsAll" class="kx-cookies">'+tr('privacySummaryLoading')+'</div>')+
    group('kxDnsTitle','<div id="kxDns">'+tr('privacySummaryLoading')+'</div>');
  }
  if(key==='performance')return performanceBody();
  if(key==='stickyNotes')return stickyNotesSettings();
  if(key==='accessibility')return group('kxAccessibility',
   interfaceSize()+
   toggle('highContrast','kxHighContrast',x.highContrast)+
   linkRow('kxStudioMotion','kxStudioMotionNote','customize-motion','kxOpenWindow')+
   note('kxAccessibilityDescription'));
  if(key==='default')return defaultBody();
  if(key==='system')return group('kxSystem',
   '<div id="kxSystemMetrics" class="kx-system-metrics"></div>'+
   link('refresh-metrics','kxPerfRefresh'))+
   group('kxUpdateFeed','<div id="kxUpdateFeedStatus" class="kx-update-status"><p class="kx-note">'+tr('privacySummaryLoading')+'</p></div>')+
   group('diagnosticsTitle',
    '<p class="kx-note">'+esc(t('feedbackHelpUs')).replace('{e}','<bdi dir="ltr">'+FEEDBACK_EMAIL+'</bdi>')+'</p>'+
    '<p class="kx-note">'+tr('feedbackContains')+'</p><p class="kx-note">'+tr('feedbackExcludes')+'</p><p class="kx-note">'+tr('feedbackOptional')+'</p>'+
    networkDiagnosticsBlock(b)+
    '<div class="kx-folder-row"><button type="button" data-kx-action="diagnostics-export">'+tr('diagnosticsExport')+'</button>'+
    '<button type="button" data-kx-action="feedback-email">'+tr('feedbackEmail')+'</button></div>');
  if(key==='reset')return dangerCard(dangerRow('kxResetBrowser','kxResetWarning','data-kx-action="reset-browser"','dangerReset'),'kxResetSettings');
  if(key==='vpn'){
   // The four ways to connect are plain rows of one card, split by a line. Each title carries one «?» with what
   // that way does and its limits; nothing folds inside the card.
   const hint=(...keys)=>window.KINAN_HINT?window.KINAN_HINT.mark(keys.map(k=>t(k)).join(' ')):'';
   const row=(id,title,hints,inner,cls='')=>'<div class="kx-vpn-sub '+cls+'" data-kx-vpn-sub="'+id+'"><h4 class="kx-sub">'+tr(title)+hint(...hints)+'</h4>'+inner+'</div>';
   return addonCard('vpn','kxVpn',
    row('browser','kxBrowserVpnTitle',['kxBrowserVpnDescription','kxBrowserVpnLimits'],
     '<div id="kxBrowserVpnStatus" class="kx-vpn-status" role="status" aria-live="polite">'+tr('kxWarpLoading')+'</div>'+
     '<div id="kxBrowserVpnActions" class="kx-warp-actions"></div>','kx-browser-vpn-card')+
    row('split','kxVpnSplitTitle',['kxVpnSplitDescription'],
     '<div id="kxVpnSplitStatus" class="kx-vpn-status" role="status" aria-live="polite">'+tr('kxVpnSplitLoading')+'</div>'+
     '<div class="kx-vpn-split-add"><input type="text" id="kxVpnSplitInput" dir="ltr" placeholder="example.com" aria-label="'+tr('kxVpnSplitAdd')+'" autocomplete="off" spellcheck="false"><button type="button" class="kx-action" data-kx-action="vpn-split-add">'+tr('kxVpnSplitAdd')+'</button></div>'+
     '<div id="kxVpnSplitList" role="region" aria-live="polite"></div>'+
     note('kxVpnSplitNote'),'kx-vpn-split-card')+
    row('kinan','kxKinanVpnTitle',['kxKinanVpnDescription'],
     '<div id="kxKinanVpnStatus" class="kx-vpn-status" role="status" aria-live="polite">'+tr('kxKinanVpnLoading')+'</div>'+
     '<div id="kxKinanVpnProfiles" role="region" aria-live="polite"></div>'+
     '<div class="kx-warp-actions">'+link('kinan-vpn-free-config','kxKinanVpnFreeConfig')+link('kinan-vpn-import','kxKinanVpnImport')+link('kinan-vpn-refresh','kxKinanVpnRefresh')+'</div>','kx-kinan-vpn-card')+
    row('warp','kxWarpTitle',['kxWarpDescription'],
     '<div id="kxWarpStatus" class="kx-vpn-status" role="status" aria-live="polite">'+tr('kxWarpLoading')+'</div>'+
     '<div id="kxWarpActions" class="kx-warp-actions"></div>')+
    row('windows','kxWarpWindowsProfiles',['kxVpnDescription','kxVpnWarning'],
     '<div id="kxVpnProfiles" role="region" aria-live="polite">'+tr('kxVpnLoading')+'</div>'+
     '<div class="kx-warp-actions">'+link('vpn-refresh','kxVpnRefresh')+link('vpn-open-settings','kxVpnOpenWindows')+'</div>'),
    {chip:'<span class="kx-card-chip" id="kxVpnChip" hidden></span>'});
  }
  if(key==='extensions'){
   // «Advanced settings» of one add-on: its own page with a way back (drawSettings puts the back button and title).
   if(extAdvanced==='adblock')return advPage('adblock-adv',
    '<div id="kxAdBlockStatus" class="kx-note" role="status" aria-live="polite">'+tr('adBlockLoading')+'</div>'+
    '<div id="kxAdBlockActions" data-kx-advanced="1"></div>');
   if(extAdvanced==='video')return '<div id="kxExtensionList" role="region" aria-live="polite"><p class="kx-note">'+tr('kxExtLoading')+'</p></div>';
   // One card per add-on of this page, in the order of the one add-ons registry (electron/internal-addons.js), each
   // headed by the registry's name (its icon tile comes from GROUP_META by that name).
   const cards={
    // Screenshot stays its own card; it no longer waits for the video-skip settings to load.
    screenshot:a=>addonCard(a.card,a.name,'<div class="kx-internal-addon">'+
     '<label class="kx-toggle"><span>'+tr('screenshotIcon')+'</span><input type="checkbox" role="switch" data-kx-screenshot-icon '+(ensure().toolbarItems.includes(a.settingsKey)?'checked':'')+'></label>'+
     '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-screenshot-folder>'+tr('screenshotOpenFolder')+'</button></div>'+
     '</div>'),
    // KINAN VPN has no page of its own: its card sits on Add-ons.
    vpn:()=>settingsBody('vpn'),
    adblock:a=>addonCard(a.card,a.name,
     '<div id="kxAdBlockActions"></div>'+advRow('adblock'),
     {chip:'<span class="kx-card-chip" id="kxAdBlockChip" hidden></span>',sw:'<span id="kxAdBlockSwitch"></span>'}),
    // The video-skip card is drawn into #kxExtensionList (display:contents) once its settings arrive.
    video:()=>'<div id="kxExtensionList" role="region" aria-live="polite"><p class="kx-note">'+tr('kxExtLoading')+'</p></div>',
    // The price watcher (sami, 2026-11-14), the KINAN editor and the video subtitles.
    priceWatch:()=>priceWatchSettings(),pdfEditor:()=>pdfEditorSettings(),videoSubtitles:()=>videoSubtitlesSettings()
   };
   return window.KINAN_ADDONS.onPage('extensions').map(a=>cards[a.card](a)).join('');
  }
  if(key==='shortcuts')return shortcutsBody();
  if(key==='legal')return legalBody();
  return '<section class="kinan-about"><svg class="brand-mark" viewBox="0 0 120 120" fill="currentColor" aria-hidden="true"><path d="M16 36L38 10V110H16Z"/><path d="M48 60L90 10H116L74 60L116 110H90Z"/></svg><h3>'+tr('appName')+'</h3><span dir="ltr">KINAN Browser · '+esc(h.version())+'</span><div class="about-links">'+link('legal-privacy','privacyPolicy')+link('legal-terms','termsOfUse')+link('legal-licenses','licenses')+'</div><p class="kx-note">'+tr('aboutPreviewNote')+'</p><div class="about-tour"><button type="button" class="kx-action" data-kx-action="setup-start"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('reload')+'</span><span>'+tr('setupReplay')+'</span></button><p class="kx-note">'+tr('setupReplayNote')+'</p></div></section>';

 }
 // Shortcuts that cannot be changed, listed too so the page tells the whole story.
 function fixedShortcutsHTML(){
  const rows=[['kxToolbarHark','Ctrl+Shift+H'],['shortcutDevTools','Ctrl+Shift+I'],['shortcutExitFullscreen','Esc']];
  // The drawing and moving keys of the picture and PDF editors (owner 2026-12-12; one list, ui/editor-tools.js).
  const KT=window.KinanEditorTools,mods=KT?'<h4 class="shortcut-fixed-title" data-shortcut-section="editor-mods">'+tr('editorModTitle')+'</h4>'+KT.MODIFIER_HELP.map(row=>'<div class="shortcut-row shortcut-fixed" data-mod="'+row[2]+'"><span>'+tr(row[2])+'</span><kbd dir="ltr">'+esc(KT.modifierKeys(row,t))+'</kbd></div>').join(''):'';
  return '<h4 class="shortcut-fixed-title">'+tr('shortcutFixedTitle')+'</h4>'+rows.map(([label,key])=>'<div class="shortcut-row shortcut-fixed"><span>'+tr(label)+'</span><kbd dir="ltr">'+key+'</kbd></div>').join('')+mods;
 }
 function shortcutsBody(){
  const bindings=window.KINAN_SHORTCUTS.bindings(getBrowser().shortcuts);
  return group('shortcutTitle',note('shortcutCaptureHint')+link('shortcuts-reset','shortcutResetAll')+
   '<div id="shortcutStatus" class="shortcut-status" role="status"></div>'+window.KINAN_SHORTCUTS.commands.map((c,i,all)=>
    // The owner's map (2026-12-12): the five sections of the printed sheet, and a command's fixed extra key (Alt+D, F5, F3) under its name.
    (c.section&&c.section!==all[i-1]?.section?'<h4 class="shortcut-fixed-title shortcut-section">'+tr('shortcutGroup_'+c.section)+'</h4>':'')+
    '<label class="shortcut-row"><span>'+tr(c.label)+window.KINAN_SHORTCUTS.alternateFor(c.id).map(k=>'<small class="shortcut-alt">'+esc(t('shortcutAlsoFixed')).split('{k}').join('<bdi dir="ltr">'+esc(k)+'</bdi>')+'</small>').join('')+'</span><input data-shortcut-capture="'+c.id+'" aria-label="'+tr(c.label)+'" readonly value="'+esc(bindings[c.id])+'" placeholder="'+tr('shortcutDisabled')+'"><button type="button" data-shortcut-reset="'+c.id+'" title="'+tr('shortcutReset')+'" aria-label="'+tr('shortcutReset')+("\">"+KinanIcons.svg("reset")+"</button><button type=\"button\" data-shortcut-clear=\"")+c.id+'" title="'+tr('shortcutDisable')+'" aria-label="'+tr('shortcutDisable')+("\">"+KinanIcons.svg("close")+"</button></label>")).join('')+fixedShortcutsHTML());
 }
 async function setShortcut(id,key){
  const result=await api.shortcutsSet(id,key).catch(()=>({ok:false,error:'kxOperationFailed'}));
  const status=$('shortcutStatus');
  if(!result.ok){if(status)status.style.color='var(--danger)';if(status)status.textContent=t(result.error)+(result.command?' · '+t(result.command):'');return}
  getBrowser().shortcuts=result.bindings;
  for(const input of document.querySelectorAll('[data-shortcut-capture]'))input.value=result.bindings[input.dataset.shortcutCapture]||'';
  if(status){status.textContent=t('kxSettingSaved');status.style.color='var(--success)'}
 }
 // Privacy, terms and licences, laid out like the other settings pages: a header card with the date and a
 // one-line summary, a switch between the three pages, and one card per section whose sentences are points.
 const LEGAL={
  privacy:{label:'privacyPolicy',icon:'privacy',sections:[['privacyScope','info'],['privacyLocal','desktop-notification'],['privacyAccounts','profile'],['privacyVault','key'],['privacyNetwork','globe'],['privacyIcons','app'],['privacyPrivate','private-window'],['privacyControl','trash']]},
  terms:{label:'termsOfUse',icon:'legal',sections:[['termsScope','info'],['termsAccounts','key'],['termsResponsibility','alert'],['termsThirdParty','link'],['termsUpdates','reload']]},
  licenses:{label:'licenses',icon:'file',sections:[['licenseApplication','legal'],['licenseThirdParty','extensions'],['licenseComponents','ad-blocker'],['licenseBrand','appearance']]}
 };
 // A section's text becomes one point per sentence (Arabic and English end sentences the same way here).
 // Bundled third-party code and data, with their licenses (see assets/adblock/SOURCES.md and electron/vendor/).
 // Feedback goes by email only for now; electron/diagnostics-ipc.js opens the message to the same address.
 const FEEDBACK_EMAIL='kinanbrowser@gmail.com';
 const LICENSE_LINKS=[['@ghostery/adblocker · MPL-2.0','https://github.com/ghostery/adblocker'],
  ['uBlock Origin scriptlets & uAssets lists · GPL-3.0','https://github.com/uBlockOrigin/uAssets'],
  ['EasyList / EasyPrivacy / Liste AR · GPL-3.0 or CC BY-SA 3.0','https://easylist.to'],
  ['StevenBlack hosts · MIT','https://github.com/StevenBlack/hosts'],['HaGeZi DNS blocklists · GPL-3.0','https://github.com/hagezi/dns-blocklists'],
  ['Mozilla Readability · Apache-2.0','https://github.com/mozilla/readability'],
  ['bergamot-translator · MPL-2.0','https://codeberg.org/mkljczk/bergamot-translator'],['Firefox Translations models · MPL-2.0','https://github.com/mozilla/translations'],
  ['Cairo · Rubik · Almarai · IBM Plex Sans Arabic · OFL-1.1','https://openfontlicense.org'],['yauzl · MIT','https://github.com/thejoshwolfe/yauzl'],
  ['SponsorBlock database · sponsor.ajay.app · CC BY-NC-SA 4.0','https://sponsor.ajay.app']];
 const legalPoints=text=>String(text).split(/(?<=[.!?؟])\s+(?=\S)/).map(x=>x.trim()).filter(Boolean);
 function legalBody(){
  const page=LEGAL[legalPage]||LEGAL.privacy;
  const tabs='<div class="legal-switch" role="tablist">'+Object.entries(LEGAL).map(([id,x])=>'<button type="button" role="tab" class="legal-switch-item'+(x===page?' selected':'')+'" aria-selected="'+(x===page)+'" data-kx-action="legal-'+id+'">'+KinanIcons.svg(x.icon)+'<span>'+tr(x.label)+'</span></button>').join('')+'</div>';
  const header='<header class="kx-group legal-header"><span class="legal-header-icon" aria-hidden="true">'+KinanIcons.svg(page.icon)+'</span><div><h2>'+tr(page.label)+'</h2><p>'+tr('legalSummary_'+legalPage)+'</p><small>'+tr('legalDate')+'</small></div></header>';
  const cards=page.sections.map(([id,icon])=>'<section class="kx-group legal-card"><h3><span class="legal-card-icon" aria-hidden="true">'+KinanIcons.svg(icon)+'</span>'+tr(id+'Title')+'</h3><ul>'+legalPoints(t(id)).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></section>').join('');
  const links=legalPage==='licenses'?'<section class="kx-group legal-card"><h3><span class="legal-card-icon" aria-hidden="true">'+KinanIcons.svg('open-external')+'</span>'+tr('legalLinksTitle')+'</h3><div class="legal-links"><a class="kx-action" href="https://www.electronjs.org/docs/latest/tutorial/about" target="_blank" rel="noreferrer">Electron</a><a class="kx-action" href="https://www.electronjs.org/docs/latest/tutorial/application-distribution#license-files" target="_blank" rel="noreferrer">LICENSE / LICENSES.chromium.html</a>'+
   LICENSE_LINKS.map(([name,href])=>'<a class="kx-action" dir="ltr" href="'+href+'" target="_blank" rel="noreferrer">'+name+'</a>').join('')+'</div></section>':'';
  return tabs+'<article class="legal-document">'+header+cards+links+'</article>';
 }
 let revealSettingsNav=false,lastNavSection='';
 // Scrolls only the side list (never the page) so the row is whole inside it.
 function revealNavRow(list,row){
  if(!list||!row||row.hidden||list.scrollHeight<=list.clientHeight+1)return;
  const l=list.getBoundingClientRect(),r=row.getBoundingClientRect();
  if(r.top<l.top)list.scrollTop-=l.top-r.top+4;else if(r.bottom>l.bottom)list.scrollTop+=r.bottom-l.bottom+4;
 }
 function drawSettings(){
  if($('settingsView').hidden)return;
  hideVaultPasswords();
  const source=$('kinanSettingsTemplate');
  if(!source)return;
  const page=$('settingsView');
  const previousFilter=$('kxSettingsFilter')?.value||'';
  const active=document.activeElement;
  const restoreNavFocus=$('kxSettingsNav')?.contains(active)||false;
  const supportsSelection=active instanceof HTMLTextAreaElement||
   (active instanceof HTMLInputElement&&['text','search','url','tel','password'].includes(active.type));
  const focusState=active instanceof HTMLElement&&page.contains(active)?{
   id:active.id||'',name:active.getAttribute('name')||'',
   attrs:Array.from(active.attributes).filter(attr=>attr.name.startsWith('data-kx-'))
    .map(attr=>[attr.name,attr.value]),
   start:supportsSelection?active.selectionStart:null,
   end:supportsSelection?active.selectionEnd:null
  }:null;
  if(section!=='extensions')extAdvanced=null;
  const view=section+(extAdvanced?':'+extAdvanced:'');
  const scrollTop=lastDrawnView===view?page.scrollTop:0;
  const localeNow=getLocale();
  const needsMount=!$('kxSettingsNav')||page.dataset.kxLocale!==localeNow;
  if(needsMount){
   page.replaceChildren(source.content.cloneNode(true));
   page.dataset.kxLocale=localeNow;
  }
  page.querySelector('.kx-settings-brand h1').textContent=t('settingsTitle');

  const filter=$('kxSettingsFilter');
  filter.placeholder=t('kxSearchSettings');
  filter.setAttribute('aria-label',t('kxSearchSettings'));
  filter.value=previousFilter;
  const currentLabel=nav.find(x=>x[0]===section)?.[1]||'kxCustomization';
  const navRoot=$('kxSettingsNav');
  // The advanced group opens when the current page belongs to it, so a saved link never lands behind a fold.
  if(navGroupOf[section]===ADVANCED_NAV)advancedNavOpen=true;
  navRoot.classList.toggle('kx-nav-advanced-open',advancedNavOpen);
  if(needsMount){
   navRoot.innerHTML=nav.map(([id,label,icon],i)=>{
    const group=navGroupOf[id],newGroup=i&&navGroupOf[nav[i-1][0]]!==group;
    const head=!i||newGroup?(i?'<div class="kx-settings-nav-sep" role="none"></div>':'')+
     (group===ADVANCED_NAV?
      '<button type="button" class="kx-settings-nav-heading kx-settings-nav-toggle" data-kx-nav-toggle="1" data-kx-nav-group="'+group+'" aria-expanded="'+advancedNavOpen+'">'+
       '<span>'+tr(group)+'</span><span class="kx-nav-chevron" aria-hidden="true">'+KinanIcons.svg('chevron-down')+'</span></button>':
      '<div class="kx-settings-nav-heading" role="none" aria-hidden="true" data-kx-nav-group="'+group+'">'+tr(group)+'</div>'):'';
    return head+'<button type="button" id="kx-tab-'+id+'" role="tab" aria-controls="kxSettingsPanel" data-kx-nav-group="'+group+'" '+
     (group===ADVANCED_NAV&&!advancedNavOpen?'hidden ':'')+
     'aria-selected="'+(id===section)+'" tabindex="'+(id===section?'0':'-1')+'" '+
     'data-kx-section="'+id+'" class="'+(id===section?'selected':'')+'"><span class="kx-settings-nav-icon">'+KinanIcons.svg(icon)+
     '</span><span>'+tr(label)+'</span></button>';
   }).join('');
  }else{
   // The advanced heading is a toggle button with a chevron; update only its label so the icon survives redraws.
   navRoot.querySelectorAll('.kx-settings-nav-heading').forEach(node=>{
    const label=node.querySelector('span:first-child');
    if(label)label.textContent=t(node.dataset.kxNavGroup);else node.textContent=t(node.dataset.kxNavGroup);
   });
   for(const [id,label] of nav){
    const button=$('kx-tab-'+id);if(!button)continue;
    const selected=id===section;
    const labelNode=button.querySelector('span:last-child');
    if(labelNode)labelNode.textContent=t(label);
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
   }
  }
  // The side list scrolls on its own when its nineteen pages do not fit (a short window, a large interface size): the
  // open page is brought into it when Settings opens on a page, the list is drawn anew or the page changes, so a page
  // opened from a link or a command is never selected out of sight (settings-runtime.js). A redraw of the same page
  // leaves a list the person scrolled where it is.
  if(needsMount||revealSettingsNav||section!==lastNavSection){
   const reveal=()=>revealNavRow(navRoot,$('kx-tab-'+section));reveal();requestAnimationFrame(reveal);
  }
  revealSettingsNav=false;lastNavSection=section;
  $('kxSettingsPanel').setAttribute('aria-labelledby','kx-tab-'+section);
  const heading=$('kxSettingsHeading');
  heading.textContent=extAdvanced?t(ADV_TITLES[extAdvanced])+': '+t('kxAdvancedSettings'):t(currentLabel);
  $('kxSettingsBack')?.remove();
  if(extAdvanced)heading.insertAdjacentHTML('beforebegin','<button type="button" id="kxSettingsBack" class="kx-back" data-kx-action="ext-adv-back">'+KinanIcons.svg('chevron-left')+'<span>'+tr(currentLabel)+'</span></button>');
  // Only the settings content column changes between sections. Keeping the
  // header/navigation DOM mounted prevents the visible shake/focus jump.
  // A private window writes nothing to the profile, so almost every control here is refused by the main
  // process. Say so once at the top of the page instead of letting each switch fail without a word.
  // Drawing the same page again keeps its height for a moment: cards that fill in asynchronously (add-ons, VPN,
  // privacy lists) would otherwise collapse the page, clamp the scroll and pull everything up, then push it back down.
  const content=$('kxSettingsContent');
  clearTimeout(drawSettings.hold);
  content.style.minHeight=lastDrawnView===view?content.offsetHeight+'px':'';
  if(content.style.minHeight)drawSettings.hold=setTimeout(()=>{content.style.minHeight=''},900);
  $('kxSettingsContent').innerHTML=(getBrowser().private&&section!=='about'&&section!=='legal'?
   '<p class="kx-note kx-private-note">'+tr('kxPrivateSettingsNote')+'</p>':'')+settingsBody(section);
  // The Add-ons page was one group, so foldGroups left it open; the ad blocker made it two, and both
  // folded shut — the add-ons list itself disappeared behind a chevron. This page stays open.
  attachHints($('kxSettingsContent'));
  if(section!=='appearance')foldGroups(section,$('kxSettingsContent')); // Appearance never folds (sami, 2026-11-13)
  if(section==='extensions'){loadExtensions();void loadAdBlock();loadBrowserVpn();loadVpnSplit();loadVpn();loadWarp();loadKinanVpn();void window.KINAN_PRICE_WATCH?.mountSettings();void window.KINAN_VIDEO_SUBTITLES?.mountSettings()}
  if(section==='siteApps')void window.KINAN_SITE_APPS?.mountSettings();
  if(section==='profile')void loadAccounts();
  if(section==='autofill'){void loadNeverSites();void loadFieldMemory()}
  if(section==='language')void loadTranslation();
  if(section==='privacy'){loadPermissions();loadPrivacySummary();void loadCookieSites();void loadSitePermissionsAll();loadDns()}
  // Saved sites/account metadata are not requested until explicitly expanded.
  if(section==='performance'||section==='system'||section==='downloads')loadSystemInfo();
  if(section==='system')loadUpdateInfo({auto:true});

  if(lastDrawnView!==view)flowEnter($('kxSettingsContent'));
  lastDrawnSection=section;lastDrawnView=view;
  filterSettingsNav(previousFilter);
  page.scrollTop=scrollTop;
  if(restoreNavFocus){$('kx-tab-'+section)?.focus({preventScroll:true});return}
  if(focusState){
   const controls=page.querySelectorAll('input,select,textarea,button,[tabindex]');
   const target=[...controls].find(node=>
    (focusState.id&&node.id===focusState.id)||
    (focusState.name&&node.getAttribute('name')===focusState.name)||
    (focusState.attrs.length&&focusState.attrs.every(([key,value])=>node.getAttribute(key)===value)));
   if(target){
    target.focus({preventScroll:true});
    if(focusState.start!==null&&typeof target.setSelectionRange==='function'){
     try{target.setSelectionRange(focusState.start,focusState.end)}catch{}
    }
   }
  }
 }
 async function loadPermissions(){
  const fields=[...$('settingsView').querySelectorAll('[data-kx-site-permission]')];
  if(!fields.length)return;
  const origin=fields[0].dataset.kxSiteUrl;
  try{
   const data=await api.sitePermissionGet(origin);
   if(section!=='privacy')return;
   for(const field of $('settingsView').querySelectorAll('[data-kx-site-permission]')){
    if(field.dataset.kxSiteUrl!==origin)continue;
    field.value=['allow','block'].includes(data?.[field.dataset.kxSitePermission])?
     data[field.dataset.kxSitePermission]:'default';
   }
  }catch{}
 }
 // Field memory: sites with remembered field values, each clearable, and clear all.
 async function loadFieldMemory(){
  const box=$('kxFieldMemory');if(!box)return;
  let list=[];try{list=await api.fieldHistorySites()||[]}catch{}
  if(!box.isConnected)return;
  box.innerHTML=list.length?'<div class="kx-cookie-sites">'+list.map(x=>'<div class="kx-cookie-row"><div><strong><bdi dir="ltr">'+esc(x.site.replace(/^https?:\/\//,''))+'</bdi></strong>'+
   '<small>'+esc(t('fieldMemoryCount').replace('{count}',x.values).replace('{العدد}',x.values))+'</small></div>'+
   '<button type="button" class="kx-site-remove" data-kx-memory-clear="'+esc(x.site)+'">'+tr('fieldMemoryClear')+'</button></div>').join('')+'</div>'+
   '<div class="kx-inline-actions"><button type="button" class="kx-site-remove" data-kx-memory-clear-all>'+tr('fieldMemoryClearAll')+'</button></div>':
   note('fieldMemoryEmpty');
 }
 document.addEventListener('click',async e=>{
  const one=e.target.closest('[data-kx-memory-clear]'),all=e.target.closest('[data-kx-memory-clear-all]');if(!one&&!all)return;
  e.preventDefault();if(all&&!await kinanConfirm(t('fieldMemoryClearAllAsk'),{confirmLabel:'kxConfirmClear'}))return;
  const ok=await api.fieldHistoryClear(all?null:one.dataset.kxMemoryClear).catch(()=>false);
  h.notify(ok?'kxSettingSaved':'kxOperationFailed');void loadFieldMemory();
 });
