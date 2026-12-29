 function autofillBody(){
  const b=getBrowser();
  // The real protection state (secure-vault.js protectionState). Saving is refused only where nothing protects it
  // on Windows; a development build off Windows says plainly that its saved data is not protected.
  const protection=b.vaultProtection||(b.vaultProtectionAvailable===false?'unavailable':'os');
  const vaultUnavailable=protection==='unavailable';
  return group('vaultTitle',
   note('vaultSecurityNote')
   +(vaultUnavailable?'<p class="kx-note kx-warning">'+tr('vaultProtectionUnavailable')+'</p>':'')
   +(protection==='plain'||protection==='weak'?'<p class="kx-note kx-warning" data-kx-vault-protection="'+protection+'">'+tr(protection==='weak'?'vaultProtectionWeak':'vaultProtectionPlain')+'</p>':'')
   +'<label class="kx-toggle"><span>'+tr('autofillEnabled')+'</span><input type="checkbox" data-vault-toggle="autofillEnabled"'+controls('autofill')+' '+(b.autofillEnabled!==false?'checked':'')+' '+(vaultUnavailable?'disabled':'')+'></label>'
   +'<label class="kx-toggle"><span>'+tr('autoSavePasswords')+'</span><input type="checkbox" data-vault-toggle="autoSavePasswords" '+(b.autoSavePasswords!==false?'checked':'')+' '+(vaultUnavailable?'disabled':'')+'></label>'
   +dependents('autofill',b.autofillEnabled!==false,'<label class="kx-toggle"><span>'+tr('autofillOnLoad')+'</span><input type="checkbox" data-vault-toggle="autofillOnLoad" '+(b.autofillOnLoad===true?'checked':'')+' '+(vaultUnavailable?'disabled':'')+'></label>')
   +note('autofillOnLoadNote')
   +'<div class="kx-vault-actions"><button type="button" class="kx-action" data-kx-action="vault-add" '+(vaultUnavailable?'disabled':'')+'>'+tr('vaultAdd')+'</button>'
   +'<button type="button" class="kx-action" data-kx-action="vault-import-passwords" '+(vaultUnavailable?'disabled':'')+'>'+tr('vaultImportChromePasswords')+'</button></div>'
   +note('chromeImportNote')
   +'<details id="kxVaultDisclosure" class="kx-vault-disclosure"'+(vaultListOpen?' open':'')+'><summary>'+KinanIcons.svg('key')+'<span>'+tr('vaultShowSaved')+'</span></summary>'+'<div class="kx-vault-tools"><input id="kxVaultSearch" type="search" value="'+esc(vaultQuery)+'" placeholder="'+tr('vaultSearch')+'" aria-label="'+tr('vaultSearch')+'">'
    +'<select id="kxVaultType" aria-label="'+tr('vaultCategory')+'"><option value="">'+tr('vaultAllTypes')+'</option>'+Object.entries(VAULT_LABELS).map(([id,label])=>'<option value="'+id+'" '+(vaultType===id?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select>'
    +'<button type="button" class="kx-site-remove" data-kx-vault-dupes>'+tr('vaultDupes')+'</button></div>'
    +'<div id="kxVaultDupes" class="kx-vault-list" hidden></div><div id="kxVaultList" class="kx-vault-list" role="list"></div></details>')
   +group('fieldMemoryTitle','<label class="kx-toggle"><span>'+tr('fieldMemoryEnabled')+'</span><input type="checkbox" data-vault-toggle="fieldHistoryEnabled" '+(b.fieldHistoryEnabled!==false?'checked':'')+' '+(vaultUnavailable?'disabled':'')+'></label>'
    +'<p class="kx-note">'+tr(vaultUnavailable?'fieldMemoryUnavailable':'fieldMemoryNote')+'</p><div id="kxFieldMemory" class="kx-cookies">'+tr('privacySummaryLoading')+'</div>')
   +group('vaultNeverTitle','<p class="kx-note">'+tr('vaultNeverNote')+'</p><div id="kxNeverSites" class="kx-cookies">'+tr('privacySummaryLoading')+'</div>');
 }
 // Performance and Default browser are pages of their own now, after Downloads (their ids stay as aliases).
 function performanceBody(){
  const b=getBrowser(),choose=(attr,current,choices)=>'<select '+attr+'>'+choices.map(([id,label])=>
   '<option value="'+esc(id)+'" '+(String(current)===String(id)?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select>';
  return group('kxPerformance',
   '<label class="kx-select">'+tr('kxPerfRestore')+
    choose('data-kx-performance="restoreTabLimit"',b.restoreTabLimit||35,
     [[10,'kxRestoreTen'],[20,'kxRestoreTwenty'],[35,'kxRestoreThirtyFive']])+
   '</label>'+note('kxPerfRestoredNote')+
   '<label class="kx-select">'+tr('tabSleepTitle')+
    choose('data-kx-performance="tabSleepMinutes"',b.tabSleepMinutes||0,[[0,'tabSleepOff'],[5,'tabSleep5'],[30,'tabSleep30'],[60,'tabSleep60'],[180,'tabSleep180']])+
   '</label>'+note('tabSleepNote')+
   '<label class="kx-select kx-sleep-never">'+tr('tabSleepNeverTitle')+
    '<textarea data-kx-sleep-never rows="3" dir="ltr" spellcheck="false" placeholder="mail.google.com">'+esc((b.tabSleepNever||[]).join('\n'))+'</textarea>'+
   '</label>'+note('tabSleepNeverNote')+
   // Bug 14: a site's own pause() of the video in Picture in picture is ignored (page-preload.js pipGuard); default on.
   toggle('pipKeepPlaying','pipKeepPlayingSetting',b.pipKeepPlaying!==false)+note('pipKeepPlayingNote')+
   // Link prefetch on hover (feature 100): warmed through the tab's own session, never in a private window.
   toggle('linkPrefetchEnabled','linkPrefetchSetting',b.linkPrefetchEnabled!==false)+note('linkPrefetchSettingNote')+
   '<label class="kx-select">'+tr('kxPerfGpu')+
    choose('data-kx-performance="hardwareAcceleration"',b.hardwareAcceleration?.saved===false?0:1,[[1,'kxPerfGpuOn'],[0,'kxPerfGpuOff']])+
   '</label><p class="kx-note">'+tr(b.hardwareAcceleration?.autoOff?'kxPerfGpuAutoOff':'kxPerfGpuNote')+
    (b.hardwareAcceleration&&b.hardwareAcceleration.saved!==b.hardwareAcceleration.running?' '+tr('kxPerfGpuRestart'):'')+'</p>'+
   '<div id="kxPerformanceMetrics" class="kx-system-metrics"></div>'+
   link('refresh-metrics','kxPerfRefresh'));
 }
