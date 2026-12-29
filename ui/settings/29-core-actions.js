 function smallAction(name,el){
  if(name==='setup-start')return window.KINAN_SETUP?.open({replay:true});
  if(name.startsWith('legal-')){legalPage=['privacy','terms','licenses'].includes(name.slice(6))?name.slice(6):'privacy';section='legal';return drawSettings()}
  if(name==='shortcuts-reset')return setShortcut('reset','');
  if(name==='refresh-app-icons')return api.appIconRefresh().then(()=>{h.refreshBrowser();h.notify('kxSettingSaved')}).catch(()=>h.notify('kxOperationFailed'));
  if(name==='league-customize')return window.leagueCustomizeOpen?.();
  if(name==='vpn-refresh')return loadVpn();
  if(name==='dns-test')return testDns();
  if(name==='browser-vpn-use')return changeBrowserVpn('use');
  if(name==='browser-vpn-toggle')return changeBrowserVpn('toggle');
  if(name==='browser-vpn-reset')return changeBrowserVpn('reset');
  if(name==='vpn-split-add')return addVpnSplit();
  if(name==='kinan-vpn-free-config')return api.kinanVpnFreeConfig().catch(()=>h.notify('kxOperationFailed'));
  if(name==='encrypted-warp')return api.encryptedSelect('warp').then(ok=>{if(!ok)h.notify('kxVpnSelectBlocked');else h.notify('kxSettingSaved')});
  if(name==='kinan-vpn-refresh')return loadKinanVpn();
  if(name==='kinan-vpn-import')return api.kinanVpnImport().then(result=>{if(result?.ok){h.notify('kxKinanVpnImported');loadKinanVpn()}else if(result?.error!=='cancelled')h.notify(result?.error==='protection'?'kxKinanVpnProtectionUnavailable':'kxKinanVpnImportFailed')}).catch(()=>h.notify('kxKinanVpnImportFailed'));
  if(name==='warp-refresh')return loadWarp();
  if(name==='warp-connect')return changeWarp('connect');
  if(name==='warp-disconnect')return changeWarp('disconnect');
  if(name==='warp-download')return api.warpOpenDownload().catch(()=>h.notify('kxWarpFailure'));
  if(name==='warp-open')return api.warpOpenClient().then(ok=>{
    if(!ok)h.notify('kxWarpFailure');
  }).catch(()=>h.notify('kxWarpFailure'));
  if(name==='refresh-metrics')return Promise.resolve(loadSystemInfo()).then(()=>h.notify('noticeRefreshed'));
  if(name==='update-feed-check')return api.updateFeedCheck({userInitiated:true}).then(r=>{if(!r?.ok&&r?.error!=='update-feed-older')feedErrorNotice(r);return loadUpdateInfo()}).catch(()=>h.notify('kxUpdateError'));
  // Starting the download opens the update window (ui/app-boot.js openUpdateDialog), which follows it to the end.
  if(name==='update-feed-show'){if(typeof openUpdateDialog==='function')openUpdateDialog();return}
  if(name==='update-feed-download'){if(typeof openUpdateDialog==='function')openUpdateDialog()}
  if(name==='update-feed-download')return api.updateFeedDownload({userInitiated:true}).then(r=>{if(!r?.ok)feedErrorNotice(r);return loadUpdateInfo()}).catch(()=>h.notify('kxUpdateError'));
  if(name==='update-feed-cancel')return api.updateFeedCancel({userInitiated:true}).then(loadUpdateInfo).catch(()=>h.notify('kxUpdateError'));
  if(name==='update-feed-install')return api.updateFeedInstall({userInitiated:true}).then(r=>{if(!r?.ok)feedErrorNotice(r);return loadUpdateInfo()}).catch(()=>h.notify('kxUpdateError'));
  if(name==='feedback-email')return api.feedbackEmail().then(r=>{if(!r?.ok)h.notify('feedbackFailed')}).catch(()=>h.notify('feedbackFailed'));
  if(name==='network-diagnostics')return runNetworkDiagnostics(el);
  if(name==='diagnostics-export')return api.diagnosticsExport().then(r=>h.notify(r?.status==='saved'?'diagnosticsSaved':r?.status==='cancelled'?'diagnosticsCancelled':'diagnosticsFailed')).catch(()=>h.notify('diagnosticsFailed'));
  if(name==='default-apps')return askDefaultBrowser();
  if(name==='reset-browser')return api.browserSettingsReset().then(ok=>{
   h.notify(ok?'kxResetDone':'kxResetCanceled');
   if(ok){h.refreshBrowser();drawSettings()}
  }).catch(()=>h.notify('kxOperationFailed'));
  // Site styles «مظهر الموقع» (feat/site-styles): the rules live in the shell store, the UI module owns the list and the files.
  if(name==='site-styles-export')return window.KinanSiteStyles?.exportFile();
  if(name==='site-styles-import')return window.KinanSiteStyles?.importFile();
  if(name==='site-styles-delete-all')return window.KinanSiteStyles?.deleteAll();
  if(name==='vpn-open-settings')return api.vpnOpenSettings().catch(()=>{});
  if(name==='ext-adv-video'||name==='ext-adv-adblock'){extAdvanced=name.slice(8);return drawSettings()}
  if(name==='ext-adv-back'){extAdvanced=null;return drawSettings()}
  if(name==='vault-add'){showDialog(vaultForm(),'vault-editor');setTimeout(refreshVaultFields,0);return}
  if(name==='vault-import-passwords')return api.vaultImportPasswords().then(result=>{h.notify(result?.status==='imported'?'vaultImported':result?.status==='canceled'?'vaultImportCanceled':'vaultImportFailed');if(result?.status==='imported'){h.refreshBrowser();drawSettings()}}).catch(()=>h.notify('vaultImportFailed'));
  if(name==='backup-export')return api.backupExport().then(r=>{if(r?.status==='saved')h.notify('backupSaved');else if(r?.status!=='cancelled')h.notify('kxOperationFailed')}).catch(()=>h.notify('kxOperationFailed'));
  if(name==='backup-import')return api.backupImport().then(r=>{
   if(r?.status==='restored'){h.notify('backupRestored');h.refreshBrowser()}
   else if(r?.status==='nothing')h.notify('backupNothing');
   else if(r?.status==='invalid')h.notify('backupInvalid');
   else if(r?.status!=='cancelled')h.notify('kxOperationFailed');
  }).catch(()=>h.notify('kxOperationFailed'));
  if(name==='clear-site-data-current')return pickSiteToClear();
  if(name==='clear-site-data-all'){
   return kinanConfirm(t('allSiteDataAsk'),{confirmLabel:'kxConfirmClear'}).then(ok=>ok&&api.clearAllSiteData().then(ok=>{h.notify(ok?'allSiteDataCleared':'kxOperationFailed');if(ok)loadPrivacySummary()}).catch(()=>h.notify('kxOperationFailed')));
  }
  if(name==='adblock-refresh')return refreshAdBlock();
  if(name==='customize')return openCustomize();
  if(name==='customize-tabs')return openCustomize('tabs');if(name==='customize-motion')return openCustomize('motion');
  if(name==='tabs-top'||name==='tabs-side'){
   const on=name==='tabs-side';ensure().verticalTabs=on;save();appearance();refresh();h.refreshBrowser();
   // In place, so the page keeps its scroll: the two choices and the vertical list's options under them.
   for(const b of document.querySelectorAll('[data-kx-action="tabs-top"],[data-kx-action="tabs-side"]')){const picked=b.dataset.kxAction===name;b.classList.toggle('selected',picked);b.setAttribute('aria-checked',String(picked))}
   for(const wrap of document.querySelectorAll('[data-kx-depends="tabPosition"]')){wrap.classList.toggle('kx-dep-off',!on);wrap.inert=!on;wrap.toggleAttribute('aria-hidden',!on)}
   return;
  }
  if(name==='price-watch-icons')return openCustomize('sidebar');
  if(name==='open-shortcuts')return openSettings('shortcuts');
  if(name==='open-accessibility'){closeDialog();return openSettings('accessibility')}
  if(name==='choose-wallpaper')return $('wallInput').click();
  // Appearance only: bookmarks, tasks, the vault, sessions and a chosen wallpaper image stay.
  // Theme studio actions: the native dialog lives in the main process; validation and application stay in the
  // renderer's normal theme pipeline. A canceled or invalid file leaves the current look untouched.
  if(name==='theme-import'){
   if(typeof api.themeImport!=='function'){h.notify('kxThemeImportFailed');return}
   return api.themeImport().then(result=>{
    if(result?.status==='imported')applyThemePack(result.pack,{format:result.format});
    else h.notify(result?.status==='canceled'?'kxThemeImportCanceled':'kxThemeImportFailed');
   }).catch(()=>h.notify('kxThemeImportFailed'));
  }
  if(name==='theme-export'){
   if(typeof api.themeExport!=='function'){h.notify('kxThemeExportFailed');return}
   const x=ensure(),nameAr=window.KINAN_I18N.t('ar','kxThemeExportName'),nameEn=window.KINAN_I18N.t('en','kxThemeExportName');
   const pack=window.KINAN_THEME_PACKS?.fromState({theme:p().theme,look:x.look,cards:x.cardMode,wallpaper:p().wallpaper,
    name:{ar:x.look.themeName||nameAr,en:x.look.themeName||nameEn}});
   if(!pack){h.notify('kxThemeExportFailed');return}
   return api.themeExport(pack).then(result=>{
    h.notify(result?.status==='saved'?'kxThemeExportSaved':result?.status==='canceled'?'kxThemeExportCanceled':'kxThemeExportFailed');
   }).catch(()=>h.notify('kxThemeExportFailed'));
  }
  if(name==='reset-appearance-ask'){
   // The first press arms the button; a second press within five seconds resets.
   if(el?.dataset.kxArmed!=='1'){el.dataset.kxArmed='1';const label=el.querySelector('span:last-child'),before=label?.textContent;if(label)label.textContent=t('kxResetAppearanceConfirm');
    setTimeout(()=>{if(el.isConnected&&el.dataset.kxArmed==='1'){delete el.dataset.kxArmed;if(label)label.textContent=before}},5000);return}
   name='reset-appearance';
  }
  if(name==='theme-save'){
   if(getBrowser().private){h.notify('kxStudioPrivate');return}
   const field=$('kxStudioName'),label=window.KINAN_THEME.cleanLabel(field?.value);
   if(!label){h.notify('kxStudioNameMissing');field?.focus();return}
   const x=ensure();
   if(x.savedThemes.length>=SAVED_THEMES_MAX){h.notify('kxStudioFull');return}
   const item=savedThemeOf({id:'t'+Date.now().toString(36),name:label,theme:p().theme,look:x.look,cardMode:x.cardMode,wallpaper:p().wallpaper});
   x.savedThemes=[...x.savedThemes,item];save();redrawLook('studio');h.notify('kxStudioSaved');return;
  }
  if(name==='studio-apply'||name==='studio-delete'){
   const x=ensure(),item=x.savedThemes.find(entry=>entry.id===el?.dataset.kxStudio);if(!item)return;
   if(name==='studio-delete'){
    if(getBrowser().private){h.notify('kxStudioPrivate');return}
    x.savedThemes=x.savedThemes.filter(entry=>entry!==item);save();redrawLook('studio');h.notify('kxStudioDeleted');return;
   }
   x.look=window.KINAN_THEME.normalizeLook(item.look);x.cardMode=item.cardMode;
   Object.assign(p().wallpaper,item.wallpaper);setTheme(item.theme);save();appearance();refresh();redrawLook('studio');h.notify('kxStudioApplied');return;
  }
  if(name==='reset-appearance'){
   const x=ensure();x.look=window.KINAN_THEME.normalizeLook({});x.cardMode='solid';
   p().wallpaper=window.KINAN_HOME_APPEARANCE.normalize({});p().home.cards=window.KINAN_HOME.defaultCards();
   setTheme('soft');appearance();refresh();redrawLook(custom);h.notify('kxResetAppearanceDone');return;
  }
  if(name==='wallpaper-folder-choose')return Promise.resolve(api.wallpaperFolderChoose?.()).then(info=>{
   wallResetFolderThumbs();folderInfo=info||folderInfo;if(info?.chosen){p().wallpaper.mode='folder';p().wallpaper.folderIndex=0;p().wallpaper.folderChanged=0;leaveHomeColour();save();folderStarted=false;appearance();homeBoard.wallStart();announceFolder();h.notify('kxSettingSaved')}redrawLook(custom);
  }).catch(()=>h.notify('kxOperationFailed'));
  if(name==='wall-gallery')return showGalleryCard();
  if(name==='wallpaper-folder-next')return showFolderImage(p().wallpaper.folderIndex+1).then(scheduleFolder);
  if(name==='wallpaper-folder-clear')return Promise.resolve(api.wallpaperFolderClear?.()).then(()=>{
   wallResetFolderThumbs();folderInfo=null;p().wallpaper.mode='gradient';save();announceFolder();appearance();redrawLook(custom);void loadFolderInfo(true);h.notify('wallRemoved');
  }).catch(()=>h.notify('kxOperationFailed'));
  if(name==='remove-wallpaper'){
   try{localStorage.removeItem('kinan-wallpaper-v1')}catch{}
   window.KINAN_HOME_APPEARANCE.setImage('');p().wallpaper.mode='gradient';save();appearance();redrawLook(custom);return;
  }
  if(name==='add-app'){closeDialog();return api.addApp().then(()=>h.refreshBrowser()).catch(()=>h.notify('kxOperationFailed')).finally(()=>openCustomize('shortcuts'))} // back to Customize (Windows feedback bug 7)
  if(name==='bookmarks'){closeDialog();return h.openBookmarks()}
  if(name==='downloads')return h.openDownloads();
  if(name==='privacy')return h.openLegacyPrivacy();
  if(['clear-history','clear-cache','clear-cookies','clear-all'].includes(name))return h.legacyAction(name);
  if(name==='find-clear'){api.pageFind('');closeDialog()}
 }
 // WAI-ARIA vertical tabs: focus travels with arrow keys in both RTL and LTR.
 document.addEventListener('keydown',e=>{
  const capture=e.target?.dataset?.shortcutCapture;
  if(capture){
   if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey&&!e.metaKey)return;
   e.preventDefault();e.stopImmediatePropagation();
   if(e.key==='Escape'){e.target.blur();return}
   if(['Control','Shift','Alt','Meta'].includes(e.key))return;
   const key=window.KINAN_SHORTCUTS.fromEvent(e);
   if(!key){if($('shortcutStatus'))$('shortcutStatus').textContent=t('shortcutReserved');return}
   void setShortcut(capture,key);return;
  }
  if(e.target?.id==='kxSettingsFilter'){
   if(e.key==='Enter'){
    const first=$('kxSettingsNav')?.querySelector('[role="tab"]:not([hidden])');
    if(first){
     e.preventDefault();section=first.dataset.kxSection;drawSettings();
     $('kx-tab-'+section)?.focus({preventScroll:true});
    }
   }else if(e.key==='Escape'&&e.target.value){
    e.preventDefault();e.target.value='';filterSettingsNav('');
   }
   return;
  }
  const selected=e.target instanceof Element?e.target.closest('#kxSettingsNav [role="tab"]'):null;
  if(!selected||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  const visible=nav.filter(([id])=>!$('kx-tab-'+id)?.hidden);
  if(!visible.length)return;
  const current=visible.findIndex(([id])=>id===selected.dataset.kxSection);
  const next=e.key==='Home'?0:e.key==='End'?visible.length-1:
   (current+(e.key==='ArrowDown'?1:-1)+visible.length)%visible.length;
  section=visible[next][0];drawSettings();$('kx-tab-'+section)?.focus();
 },true);
 document.addEventListener('click',e=>{
  const legalLink=e.target.closest('.legal-document a');if(legalLink){e.preventDefault();e.stopImmediatePropagation();api.newTab(legalLink.href);return}
  const navToggle=e.target.closest('[data-kx-nav-toggle]');
  if(navToggle){e.preventDefault();e.stopPropagation();advancedNavOpen=!advancedNavOpen;filterSettingsNav($('kxSettingsFilter')?.value||'');
   navToggle.setAttribute('aria-expanded',String(advancedNavOpen));if(advancedNavOpen)revealAdvancedNav(navToggle.closest('#kxSettingsNav')||$('kxSettingsNav'),navToggle);return}
  const reset=e.target.closest('[data-shortcut-reset]'),clear=e.target.closest('[data-shortcut-clear]');
  if(reset||clear){e.preventDefault();e.stopImmediatePropagation();const id=(reset||clear).dataset[reset?'shortcutReset':'shortcutClear'];void setShortcut(id,reset?window.KINAN_SHORTCUTS.defaults()[id]:'');return}
  const x=e.target.closest('[data-kx-section],[data-kx-custom],[data-kx-menu],[data-kx-sidebar],'+
   'button[data-home-tone],[data-kx-look-accent],[data-kx-look-tint],[data-kx-look-font],[data-kx-look-font-weight],[data-kx-look-icon-stroke],[data-kx-look-density],[data-kx-look-radius],[data-kx-look-dark-tone],[data-kx-wall-mode],[data-home-engine],[data-home-remove-app],[data-wall-image],[data-kx-zoom],[data-kx-theme],button[data-kx-card],[data-kx-lang],[data-kx-clock],[data-kx-date],[data-kx-action],button[data-kx-vpn],button[data-kx-kinan-vpn],button[data-kx-video-channel-remove],button[data-kx-video-remove-local],button[data-kx-video-action],button[data-kx-toolbar-move],button[data-kx-toolbar-side],button[data-kx-screenshot-folder]');
  const removeExcluded=e.target.closest('[data-kx-adblock-site]');
  if(removeExcluded){api.adblockAllowedRemove(removeExcluded.dataset.kxAdblockSite).then(ok=>{h.notify(ok?'blockReportSiteOnNotice':'kxOperationFailed');void loadAdBlock()}).catch(()=>h.notify('kxOperationFailed'));return}
  const vaultSecret=e.target.closest('[data-vault-reveal],[data-vault-copy]');
  if(vaultSecret){e.preventDefault();void vaultPasswordAction(vaultSecret);return}
  const editVault=e.target.closest('[data-vault-edit]');
  if(editVault){hideVaultPasswords();const seed=vaultCache.find(x=>x.id===editVault.dataset.vaultEdit);if(seed){showDialog(vaultForm(seed),'vault-editor');setTimeout(refreshVaultFields,0)}return}
  if(e.target.closest('[data-kx-vault-dupes]')){void loadDupes();return}
  const dupe=e.target.closest('[data-kx-dupe-keep],[data-kx-dupe-all]');
  if(dupe){cleanDupes(dupe.dataset.kxDupeKeep||'');return}
  const groupToggle=e.target.closest('[data-vault-toggle-group]');
  if(groupToggle){const key=groupToggle.dataset.vaultToggleGroup;if(vaultOpenGroups.has(key))vaultOpenGroups.delete(key);else vaultOpenGroups.add(key);drawVault();return}
  const removeVault=e.target.closest('[data-vault-remove]');
  if(removeVault){vaultConfirm=removeVault.dataset.vaultRemove;drawVault();$('kxVaultList')?.querySelector('[data-vault-remove-yes]')?.focus();return}
  if(e.target.closest('[data-vault-remove-no]')){vaultConfirm='';drawVault();return}
  const removeYes=e.target.closest('[data-vault-remove-yes]');
  if(removeYes){
   const id=removeYes.dataset.vaultRemoveYes;removeYes.disabled=true;
   api.vaultRemove(id).then(ok=>{
    vaultConfirm='';h.notify(ok?'vaultRemoved':'kxOperationFailed');
    // Removed in place: the list, its open sites and the search stay as they were.
    if(ok){vaultCache=vaultCache.filter(x=>x.id!==id);drawVault();h.refreshBrowser();if($('kxVaultDupes')&&!$('kxVaultDupes').hidden)void loadDupes()}else drawVault();
   }).catch(()=>{vaultConfirm='';drawVault();h.notify('kxOperationFailed')});return}
  if(!x)return;
  e.preventDefault();e.stopPropagation();
  if(x.dataset.homeEngine){
   api.browserPreference('searchEngine',x.dataset.homeEngine).then(ok=>{if(ok){getBrowser().searchEngine=x.dataset.homeEngine;h.refreshBrowser();
    // The home page's engine mark is drawn by render(), not by a state update, so it only changed on the next
    // page draw. Draw it now, so the choice shows the moment it is made.
    render();
    if(x.closest('#settingsView'))drawSettings();else redrawLook('search')}else h.notify('kxOperationFailed')}).catch(()=>h.notify('kxOperationFailed'));
  }
  else if(x.dataset.homeRemoveApp){api.removeApp(x.dataset.homeRemoveApp).then(()=>{h.refreshBrowser();getBrowser().apps=getBrowser().apps.filter(a=>a.id!==x.dataset.homeRemoveApp);render();redrawLook('shortcuts')}).catch(()=>h.notify('kxOperationFailed'))}
  else if(x.dataset.kxWallMode){
   p().wallpaper.mode=x.dataset.kxWallMode;if(x.dataset.kxWallMode==='folder')wallBrowse='folder';leaveHomeColour();save();appearance();redrawLook(custom);
   if(x.dataset.kxWallMode==='folder')void loadFolderInfo(true).then(info=>{if(info&&!info.chosen)smallAction('wallpaper-folder-choose')});
  }
  else if(x.hasAttribute('data-wall-image')){p().wallpaper.mode='image';leaveHomeColour();save();appearance();redrawLook(custom)}
  else if(x.dataset.kxVideoChannelRemove){void updateVideoSettings({includeChannel:x.dataset.kxVideoChannelRemove})}
  else if(x.dataset.kxVideoRemoveLocal!==undefined&&videoCurrent?.videoId){void updateVideoSettings({removeLocal:{videoId:videoCurrent.videoId,index:Number(x.dataset.kxVideoRemoveLocal)}})}
  else if(x.dataset.kxVideoAction){const action=x.dataset.kxVideoAction;if(action==='reset'){void kinanConfirm(t('videoSkipReset')+(getLocale()==='ar'?'؟':'?'),{confirmLabel:'kxConfirmReset'}).then(ok=>{if(ok)void updateVideoSettings({reset:true})});return}void updateVideoSettings({[action]:true})}
  else if(x.hasAttribute('data-kx-screenshot-folder')){void api.captureFolderOpen?.()}
  else if(x.dataset.kxVpn){const [action,index]=x.dataset.kxVpn.split(':');changeVpn(action,Number(index))}
  else if(x.dataset.kxKinanVpn){const [action,id]=x.dataset.kxKinanVpn.split(':');changeKinanVpn(action,id)}
  else if(x.dataset.kxSection){section=x.dataset.kxSection;extAdvanced=null;drawSettings()}
  else if(x.dataset.kxCustom)openCustomize(x.dataset.kxCustom,'parent');
  else if(x.dataset.kxMenu)action(x.dataset.kxMenu);
  else if(x.dataset.kxSidebar){
   // «اللوح المكاني»: the same toggle as #canvasToolbar and the canvas command. Any other button leaves the canvas first.
   if(x.dataset.kxSidebar==='canvas')return void window.KinanCanvas?.toggle();
   if(document.body.classList.contains('kinan-canvas-open'))window.KinanCanvas?.toggle();
   if(x.dataset.kxSidebar==='home')api.home();else action(x.dataset.kxSidebar)}
  else if(x.dataset.kxToolbarSide){
   const cfg=ensure(),id=x.dataset.kxToolbarSide;
   cfg.toolbarSides[id]={nav:'menu',menu:'pack',pack:'nav'}[cfg.toolbarSides[id]]||'nav';save();h.refreshBrowser();openCustomize('sidebar');
  }
  else if(x.dataset.kxToolbarMove){
   const [id,delta]=x.dataset.kxToolbarMove.split(':'),cfg=ensure(),list=cfg.toolbarItems;
   const mates=list.filter(item=>cfg.toolbarSides[item]===cfg.toolbarSides[id]),at=mates.indexOf(id),neighbor=mates[at+Number(delta)];
   if(at>=0&&neighbor){const a=list.indexOf(id),b=list.indexOf(neighbor);[list[a],list[b]]=[list[b],list[a]];save();h.refreshBrowser();openCustomize('sidebar')}
  }  else if(x.dataset.kxZoom){
   // The next Chrome level (25%–500%, electron/browser-zoom.js), as Ctrl + / − and the zoom bubble.
   api.pageZoomStep(Number(x.dataset.kxZoom)<0?-1:1).then(ok=>{
    if(Number.isFinite(ok))zoom=ok;if($('kxZoomOutput'))$('kxZoomOutput').textContent=Math.round(zoom*100)+'%';
   }).catch(()=>{});
  }else if(x.dataset.kxLookFont==='local'){
   const picker=document.querySelector('[data-kx-font-pick]');
   if(picker)openFontPicker(picker);
   else{localFontPicking=true;fontOpen=true;redrawLook(custom);void loadLocalFonts();requestAnimationFrame(()=>document.querySelector('[data-kx-font-search]')?.focus())}
  }else if(Object.keys(x.dataset).some(k=>/^kxLook(Accent|Tint|Font|FontWeight|IconStroke|Density|Radius|DarkTone)$/.test(k))){
   const key=Object.keys(x.dataset).find(k=>/^kxLook(Accent|Tint|Font|FontWeight|IconStroke|Density|Radius|DarkTone)$/.test(k)),name=key.slice(6,7).toLowerCase()+key.slice(7);
   if(name==='font')localFontPicking=false;
   // Home's theme gradient and calm colour follow the colour you pick by themselves.
   if(LOOK[name]?.[0].includes(x.dataset[key])){ensure().look[name]=x.dataset[key];save();appearance();redrawLook(custom)}
  }else if(x.dataset.kxTheme){setTheme(x.dataset.kxTheme);refresh();redrawLook(custom)}
  else if(x.dataset.kxCard){ensure().cardMode=x.dataset.kxCard;save();refresh();redrawLook('home')}
  else if(x.dataset.kxLang){setLanguage(x.dataset.kxLang);refresh()}
  else if(x.dataset.kxAction)smallAction(x.dataset.kxAction,x);
 },true);
