 // Ctrl + mouse wheel zooms Home and Settings (the shell itself) as it zooms a website; the menu buttons do the same.
// A surface that took the wheel first (the canvas board zooms its cards with Ctrl + wheel) keeps it: a consumed wheel
// event must not zoom the shell as well, or the whole window grew and shrank around the board.
 document.addEventListener('wheel',e=>{
  if(!e.ctrlKey||!e.deltaY||e.defaultPrevented||document.body.classList.contains('kinan-canvas-open'))return;
  e.preventDefault();
  // The next Chrome level (25%–500%), the same list a website's Ctrl + wheel steps through.
  api.pageZoomStep(e.deltaY<0?1:-1).then(ok=>{if(Number.isFinite(ok)){zoom=ok;if($('kxZoomOutput'))$('kxZoomOutput').textContent=Math.round(zoom*100)+'%';if(typeof showZoomBubble==='function')showZoomBubble(zoom)}}).catch(()=>{});
 },{passive:false});
 api.onPageZoom?.(level=>{if(Number.isFinite(level)){zoom=level;if($('kxZoomOutput'))$('kxZoomOutput').textContent=Math.round(zoom*100)+'%'}});
 document.addEventListener('toggle',e=>{
  const fold=e.target.dataset?.kxFold;
  if(fold){if(e.target.open)openFolds.add(fold);else openFolds.delete(fold);return}
  if(e.target.id!=='kxVaultDisclosure')return;
  vaultListOpen=e.target.open; // the list stays open when the page redraws (after a delete or an edit)
  if(e.target.open)void loadVault();else {hideVaultPasswords();$('kxVaultList')?.replaceChildren()}
 },true);
 document.addEventListener('change',e=>{
  const x=e.target;
  if(x.dataset.kxVideoBool){void updateVideoSettings({[x.dataset.kxVideoBool]:x.checked});return}
  if(x.hasAttribute('data-kx-theme-select')){setTheme(x.value);refresh();redrawLook(custom);return}
  if(x.hasAttribute('data-kx-video-icon')){
    const list=new Set(ensure().toolbarItems);
    if(x.checked)list.add('videoSkip');else list.delete('videoSkip');
    ensure().toolbarItems=[...list];save();h.refreshBrowser();return;
  }
  if(x.hasAttribute('data-kx-screenshot-icon')){
    const list=new Set(ensure().toolbarItems);
    if(x.checked)list.add('screenshot');else list.delete('screenshot');
    ensure().toolbarItems=[...list];save();h.refreshBrowser();return;
  }
  if(x.hasAttribute('data-kx-pdf-icon')){
    const list=new Set(ensure().toolbarItems);
    if(x.checked)list.add('pdfEditor');else list.delete('pdfEditor');
    ensure().toolbarItems=[...list];save();h.refreshBrowser();return;
  }
  if(x.hasAttribute('data-kx-price-icon')){
    const list=new Set(ensure().toolbarItems);
    if(x.checked)list.add('priceWatch');else list.delete('priceWatch');
    ensure().toolbarItems=[...list];save();h.refreshBrowser();return;
  }
  if(x.dataset.kxVideoMode){void updateVideoSettings({modes:{[x.dataset.kxVideoMode]:x.value}});return}
  if(x.hasAttribute('data-kx-video-duration')){void updateVideoSettings({notificationSeconds:Number(x.value)});return}
  if(x.dataset.kxToolbarToggle){
   const id=x.dataset.kxToolbarToggle,current=new Set(ensure().toolbarItems);
   if(x.checked)current.add(id);else current.delete(id);
   ensure().toolbarItems=[...current];save();h.refreshBrowser();openCustomize('sidebar');return;
  }
  if(x.hasAttribute('data-kx-adblock-toggle')){void toggleAdBlock();return}
  if(x.hasAttribute('data-kx-adblock-cookies')){void toggleAdBlockCookies();return}
  if(x.hasAttribute('data-login-session-toggle')){api.loginSessionPreference(x.checked).then(()=>h.refreshBrowser()).catch(()=>h.notify('kxOperationFailed'));return}
  if(x.dataset.vaultToggle){api.autofillSettings({[x.dataset.vaultToggle]:x.checked}).then(()=>{h.refreshBrowser();loadVault()}).catch(()=>h.notify('kxOperationFailed'));return}
  if(x.id==='vaultCategory'){refreshVaultFields();return}
  if(x.hasAttribute('data-kx-site-select')){
    permissionSite.select(x.value);drawSettings();return;
  }
  if(x.dataset.kxSize){
   const v=Number(x.value);
   if([4,6,12].includes(v)){p().sizes[x.dataset.kxSize]=v;save();render()}
  }
  if(x.hasAttribute('data-kx-position')){
   if(['center center','top center','bottom center','left center','right center'].includes(x.value)){
    p().wallpaper.position=x.value;save();appearance();
   }
  }
  if(x.hasAttribute('data-kx-font-scale')){
   if(['small','normal','large','xl'].includes(x.value)){
    p().fontScale=x.value;save();appearance()
   }
  }
  if(x.hasAttribute('data-kx-sleep-never')){
   api.performancePreference('tabSleepNever',x.value.split(/[\s,]+/).filter(Boolean)).then(ok=>{
    h.notify(ok?'kxSettingSaved':'kxOperationFailed');
   }).catch(()=>h.notify('kxOperationFailed'));
  }
  if(x.dataset.kxPerformance){
   api.performancePreference(x.dataset.kxPerformance,Number(x.value)).then(ok=>{
    h.notify(ok?'kxSettingSaved':'kxOperationFailed');
   }).catch(()=>h.notify('kxOperationFailed'));
  }
  if(x.hasAttribute('data-kx-copy-global')){
   const requested=x.checked;x.disabled=true;
   api.pageBehaviorSet('global-copy',requested).then(result=>{
    if(result?.ok){getBrowser().pageBehavior={...(getBrowser().pageBehavior||{}),allowCopy:requested};h.notify('kxSettingSaved')}
    else{x.checked=!requested;h.notify('kxOperationFailed')}
   }).catch(()=>{x.checked=!requested;h.notify('kxOperationFailed')})
    .finally(()=>{x.disabled=false});
   return;
  }
  if(x.hasAttribute('data-kx-autoplay-global')){
   const requested=x.value;x.disabled=true;
   api.pageBehaviorSet('global-autoplay',requested).then(result=>{
    if(result?.ok){getBrowser().pageBehavior={...(getBrowser().pageBehavior||{}),autoplay:requested};h.notify('kxSettingSaved')}
    else{x.value=requested==='block'?'default':'block';h.notify('kxOperationFailed')}
   }).catch(()=>{x.value=requested==='block'?'default':'block';h.notify('kxOperationFailed')})
    .finally(()=>{x.disabled=false});
   return;
  }
  if(x.dataset.kxSitePermission){
   api.sitePermissionSet(x.dataset.kxSiteUrl,x.dataset.kxSitePermission,x.value).then(ok=>{
    h.notify(ok?'sitePermissionSaved':'kxOperationFailed');
   }).catch(()=>h.notify('kxOperationFailed'));
  }
  if(x.hasAttribute('data-home-search')){p().home.searchVisible=x.checked;save();refresh()}
  if(x.hasAttribute('data-wall-color')){p().wallpaper.mode='color';p().wallpaper.colorSource='custom';p().wallpaper.color=x.value;leaveHomeColour();save();appearance()}
  if(x.hasAttribute('data-wall-fit')){p().wallpaper.fit=x.value;save();appearance()}
  if(x.hasAttribute('data-kx-wall-on')){const w=p().wallpaper;
   // Off shows the theme gradient (the bars' own fabric), never a plain beige; on brings back the wallpaper it replaced.
   if(x.checked){w.off=false;if(wallPrevMode&&wallPrevMode!=='gradient')w.mode=wallPrevMode}else{if(w.mode!=='gradient')wallPrevMode=w.mode;w.mode='gradient';w.off=true}leaveHomeColour();save();appearance();redrawLook(custom)}
  if(x.hasAttribute('data-kx-wall-every')){const v=Number(x.value);if([0,15,60,1440].includes(v)){p().wallpaper.every=v;save();scheduleFolder()}}
  if(x.dataset.kxPref){
   if(x.dataset.kxPref==='downloadAskLocation')api.downloadPreference(x.checked).catch(()=>{});
   else if(x.dataset.kxPref==='httpsFirst'||x.dataset.kxPref==='downloadScan'||x.dataset.kxPref==='stripTracking'||x.dataset.kxPref==='pipKeepPlaying'||x.dataset.kxPref==='quickPeekNoHistory'||x.dataset.kxPref==='windowsPrintDialog'){const key=x.dataset.kxPref,requested=x.checked;api.browserPreference(key,requested).then(ok=>{if(ok){getBrowser()[key]=requested;h.notify('kxSettingSaved')}else{x.checked=!requested;h.notify('kxOperationFailed')}}).catch(()=>{x.checked=!requested})}
   else if(x.dataset.kxPref==='fastDownloadEnabled'||x.dataset.kxPref==='linkPrefetchEnabled'){const key=x.dataset.kxPref,requested=x.checked;api.uiPreferencesSet({[key]:requested}).then(ok=>{if(ok)getBrowser()[key]=requested;else x.checked=!requested}).catch(()=>{x.checked=!requested})}
   else if(x.dataset.kxPref==='autoUpdate'){const requested=x.checked;x.disabled=true;api.uiPreferencesSet({autoUpdate:requested}).then(ok=>{if(!ok)x.checked=!requested;return loadUpdateInfo()}).catch(()=>{x.checked=!requested}).finally(()=>{x.disabled=false})}
   else if(x.dataset.kxPref==='floatingBrowserEnabled'){const requested=x.checked;x.disabled=true;api.floatingToggle?.(requested).then(ok=>{if(ok){ensure().floatingBrowserEnabled=requested;save()}else x.checked=!requested;refresh()}).catch(()=>{x.checked=!requested}).finally(()=>{x.disabled=false})}else{ensure()[x.dataset.kxPref]=x.checked;save();refresh();h.refreshBrowser();if(!x.checked&&['tabHoverPreview','tabPreviewImages'].includes(x.dataset.kxPref))api.tabPreview?.(null).catch(()=>{})}
  }
  if(x.dataset.kxBrowser)api.browserPreference(x.dataset.kxBrowser,x.value).then(ok=>{
   h.notify(ok?'kxSettingSaved':'kxOperationFailed');h.refreshBrowser();
  }).catch(()=>h.notify('kxOperationFailed'));
 },true);
 document.addEventListener('input',e=>{
  const x=e.target;
  if(x.id==='kxSettingsFilter'){filterSettingsNav(x.value);clearTimeout(searchJumpTimer);searchJumpTimer=setTimeout(()=>jumpToSearch(x.value),250)}
  if(x.dataset.kxWall){
   const key=x.dataset.kxWall,v=Number(x.value);
   p().wallpaper[key]=key==='blur'?v:v/100;
   const output=x.parentElement.querySelector('output');if(output)output.textContent=key==='blur'?unit('unitPx',v):v+'%';
   save();appearance();
  }
 },true);
 document.addEventListener('submit',e=>{
  if(e.target.id==='kxVideoChannelForm'){
    e.preventDefault();e.stopPropagation();
    const value=String(e.target.elements.namedItem('channel')?.value||'').trim();
    if(/^UC[A-Za-z0-9_-]{22}$/.test(value))void updateVideoSettings({excludeChannel:value});
    else h.notify('videoSkipError');
    return;
  }
  if(e.target.id==='kxVideoLocalForm'){
    e.preventDefault();e.stopPropagation();
    if(!videoCurrent?.videoId)return;
    const start=Number(e.target.elements.namedItem('start')?.value),end=Number(e.target.elements.namedItem('end')?.value);
    if(!(end>start&&start>=0))return h.notify('videoSkipError');
    void updateVideoSettings({addLocal:{videoId:videoCurrent.videoId,start,end,category:'sponsor'}});
    return;
  }
  if(e.target.id==='kxProfileForm'){
   e.preventDefault();e.stopPropagation();
   const name=String(e.target.elements.namedItem('name')?.value||'').trim();
   if(!name||name.length>48){h.notify('kxProfileInvalid');return}
   api.profileUpdate(name).then(ok=>{
    h.notify(ok?'kxProfileSaved':'kxOperationFailed');
    if(ok){
     const nameEl=$('kxSettingsContent')?.querySelector('.kx-profile-preview strong');
     const iconEl=$('kxSettingsContent')?.querySelector('.kx-profile-avatar');
     if(nameEl)nameEl.textContent=name;
     if(iconEl)iconEl.textContent=Array.from(name)[0]||'K';
    }
   }).catch(()=>h.notify('kxOperationFailed'));
   return;
  }
  // getAttribute: the form has a field named "id", which hides form.id.
  if(e.target.getAttribute?.('id')==='vaultForm'){
   e.preventDefault();e.stopPropagation();
   const form=e.target,data={};for(const field of form.elements){if(field.name)data[field.name]=field.value}
   if(data.category==='password'&&!data.origin){h.notify('vaultMissingWebsite');return}
   api.vaultSave(data).then(ok=>{h.notify(ok?'vaultSaved':'vaultSaveFailed');if(ok){closeDialog();h.refreshBrowser();if($('kxVaultDisclosure')?.open)void loadVault();else drawSettings()}}).catch(()=>h.notify('vaultSaveFailed'));return;
  }
  if(e.target.id!=='kxFindForm')return;
  e.preventDefault();e.stopPropagation();
  api.pageFind($('kxFindInput').value).then(()=>closeDialog()).catch(()=>{});
 },true);
 ensure();appearance();
