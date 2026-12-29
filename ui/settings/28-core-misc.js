 document.addEventListener('click',async event=>{if(event.target.closest('[data-kx-download-folder]')){const ok=await api.downloadFolderChoose().catch(()=>false);if(ok)h.notify('kxSettingSaved');return}const target=event.target.closest('[data-kx-multi-remove]');if(!target)return;const origin=target.dataset.kxMultiRemove;
  const ok=await api.multiDownloadRemove(origin).catch(()=>false);if(ok){const b=getBrowser();b.multiDownloadAllowed=(b.multiDownloadAllowed||[]).filter(x=>x!==origin);const box=document.getElementById('kxMultiDownloadSites');if(box)box.outerHTML=multiDownloadSites(b)}h.notify(ok?'kxSettingSaved':'kxOperationFailed')});
 document.addEventListener('click',async event=>{const target=event.target.closest('[data-kx-vpn-select]');if(!target)return;const ok=await api.encryptedSelect('wireguard:'+target.dataset.kxVpnSelect);h.notify(ok?'kxSettingSaved':'kxVpnSelectBlocked');});
 document.addEventListener('click',async event=>{const target=event.target.closest('[data-kx-vpn-split-remove]');if(!target)return;await changeVpnSplit(target.dataset.kxVpnSplitRemove,'tunnel')});
 document.addEventListener('keydown',event=>{if(event.target?.id==='kxVpnSplitInput'&&event.key==='Enter'){event.preventDefault();void addVpnSplit()}});
 function feedErrorNotice(result){
  const error=String(result?.error||'');
  if(error==='update-feed-cancelled')return;
  h.notify(error==='update-feed-url'?'kxUpdateErrorUrl':error==='update-feed-signature'||error==='update-feed-key'?'kxUpdateErrorSignature':error==='update-feed-hash'?'kxUpdateErrorHash':'kxUpdateError');
 }
 // «Clear selected site data»: the sites open in tabs now, one row per origin, to pick from; KINAN asks once more
 // (kinanConfirm) and then clears that site only, in every account it is open with.
 function openSites(){
  const sites=new Map();
  for(const tab of getBrowser().tabs||[]){
   let origin;try{const url=new URL(tab.url);if(!/^https?:$/.test(url.protocol))continue;origin=url.origin}catch{continue}
   const site=sites.get(origin)||{origin,host:new URL(origin).host,title:tab.title||'',accounts:new Set()};
   site.accounts.add(tab.accountId||null);sites.set(origin,site);
  }
  return [...sites.values()];
 }
 function pickSiteToClear(){
  const sites=openSites();
  if(!sites.length)return h.notify('kxClearSiteNone');
  showDialog('<h2>'+tr('kxClearSitePick')+'</h2><p class="kx-note">'+tr('kxClearSiteOpenNow')+'</p><div class="tab-search-results kx-clear-site-list">'+
   sites.map(site=>'<button type="button" class="tab-search-result" data-kx-clear-site="'+esc(site.origin)+'"><strong dir="ltr">'+esc(site.host)+'</strong>'+
    (site.title?'<small>'+esc(site.title)+'</small>':'')+'</button>').join('')+'</div>','kinan-clear-site');
 }
 async function clearPickedSite(origin){
  const site=openSites().find(item=>item.origin===origin);closeDialog();
  if(!site)return h.notify('kxOperationFailed');
  if(!await kinanConfirm(t('kxClearSiteAsk'),{confirmLabel:'kxConfirmClear',detail:site.host}))return;
  try{
   let ok=true;for(const account of site.accounts)ok=await api.clearSiteData(site.origin,null,account)&&ok;
   h.notify(ok?'siteDataCleared':'kxOperationFailed');if(ok)loadPrivacySummary();
  }catch{h.notify('kxOperationFailed')}
 }
 document.addEventListener('click',event=>{const row=event.target.closest('[data-kx-clear-site]');if(row)void clearPickedSite(row.dataset.kxClearSite)});
 // Default browser. Windows 10/11 let no program make itself the default (the choice is signed), so KINAN reads the
 // https UserChoice (default-browser.js), asks with kinanConfirm, opens Windows' default apps page, and tells the
 // user what happened once Windows Settings has been used. A first-run bar offers the same. The bar goes away only on
 // «Dismiss» (remembered, and every open window drops it through the storage event) or once KINAN is confirmed default.
 let defaultState=null,defaultWatch=0,defaultFocus=null;
 const DEFAULT_BAR_DISMISSED='kinan-default-bar-dismissed-v1';
 const defaultRow=()=>defaultState?.isDefault?
  '<div class="kx-folder-row kx-default-row kx-default-on"><span><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('check-circle')+'</span>'+tr('kxDefaultIsKinan')+'</span></div>':
  '<div class="kx-folder-row kx-default-row"><span>'+tr(defaultState&&!defaultState.supported?'kxDefaultNotWindows':'kxDefaultNotKinan')+'</span>'+
  '<button type="button" class="primary" data-kx-action="default-apps">'+tr('kxDefaultSet')+'</button></div>';
 async function loadDefaultState(){
  try{defaultState=await api.defaultBrowserState()}catch{defaultState=null}
  const box=$('kxDefaultStatus');if(box)box.innerHTML=defaultRow();
  if(defaultState?.isDefault)$('defaultBrowserBar')?.remove();
  return defaultState;
 }
 async function askDefaultBrowser(){
  if(!await kinanConfirm(t('kxDefaultAsk'),{confirmLabel:'kxDefaultOpenSettings',detail:t('kxDefaultAskDetail'),danger:false,dismissOnShade:false}))return;
  let opened=false;try{opened=await api.systemDefaultApps()}catch{}
  if(!opened)return h.notify('kxDefaultNotWindows');
  h.notify('kxDefaultOpened');
  // Back from Windows Settings: KINAN became the default (checked every 2 s for 3 minutes), or the window got
  // focus again without it.
  clearInterval(defaultWatch);if(defaultFocus)removeEventListener('focus',defaultFocus);
  const started=Date.now();let away=false,done=false;
  const stop=()=>{done=true;clearInterval(defaultWatch);removeEventListener('focus',defaultFocus)};
  const finish=async focused=>{if(done)return;const state=await loadDefaultState();if(done)return;
   if(state?.isDefault){stop();h.notify('kxDefaultNowDefault');return}
   if(focused||Date.now()-started>180000){stop();h.notify('kxDefaultUnchanged')}};
  defaultFocus=()=>{if(away)void finish(true)};
  addEventListener('blur',()=>{away=true},{once:true});addEventListener('focus',defaultFocus);
  defaultWatch=setInterval(()=>void finish(false),2000);
 }
 async function defaultBar(force){
  if(getBrowser().private||$('defaultBrowserBar')||$('organizeBookmarksBar')||window.KINAN_SETUP?.isOpen?.())return;
  try{if(!force&&localStorage.getItem(DEFAULT_BAR_DISMISSED))return}catch{}
  const state=force?{supported:true,isDefault:false}:await loadDefaultState();
  if(!state?.supported||state.isDefault)return;
  const bar=document.createElement('div');bar.id='defaultBrowserBar';bar.className='kx-default-bar';bar.setAttribute('role','region');bar.dataset.i18nAria='kxDefaultBarText';bar.setAttribute('aria-label',t('kxDefaultBarText'));
  bar.innerHTML='<span class="kx-default-bar-icon" aria-hidden="true">'+KinanIcons.svg('check-circle')+'</span><span class="kx-default-bar-text" data-i18n="kxDefaultBarText">'+tr('kxDefaultBarText')+'</span>'+
   '<span class="modalactions"><button type="button" class="primary" data-kx-default-bar="set" data-i18n="kxDefaultSet">'+tr('kxDefaultSet')+'</button>'+
   '<button type="button" data-kx-default-bar="dismiss" data-i18n="kxDefaultBarDismiss">'+tr('kxDefaultBarDismiss')+'</button></span>';
  if($('defaultBrowserBar')||$('organizeBookmarksBar'))return;
  $('bookmarkBar')?.after(bar);
 }
 // Bookmark import from the other browsers on this computer (electron/browser-import.js), opened from the Bookmarks
 // page. The picker is a kinanConfirm with choices.
 const BROWSER_KEY={chrome:'browserChrome',edge:'browserEdge',brave:'browserBrave',vivaldi:'browserVivaldi',opera:'browserOpera',operaGx:'browserOperaGx',chromium:'browserChromium',firefox:'browserFirefox'};
 const browserName=id=>t(BROWSER_KEY[id]||'browserChromium');
 // Placeholders are Latin in English and Arabic in Arabic ({n} / {العدد}), like the other counted strings.
 const AR_NAME={n:'العدد',browsers:'المتصفحات',browser:'المتصفح'};
 const fill=(key,values)=>Object.entries(values).reduce((text,[k,v])=>text.split('{'+k+'}').join(String(v)).split('{'+(AR_NAME[k]||k)+'}').join(String(v)),t(key));
 const profileName=name=>{const m=String(name||'').match(/^(?:Person|Profile|Default)\s*(\d*)$/i);return m?(m[1]?fill('importProfileN',{n:m[1]}):''):String(name||'')};
 let importSources=null;
 async function loadImportSources(){try{importSources=await api.browserImportSources()}catch{importSources=[]}return importSources||[]}
 async function openImport(){
  const sources=importSources&&importSources.length?importSources:await loadImportSources();
  if(!sources.length){h.notify('importNone');const r=await api.bookmarkImport().catch(()=>({status:'failed'}));return importFileResult(r)}
  const choices=sources.map((s,i)=>({id:s.id,label:browserName(s.browser),detail:profileName(s.profile),meta:fill('importCount',{n:s.count}),icon:s.icon||'globe',checked:i===0||sources.length<=3}));
  const answer=await kinanConfirm(t('importPickTitle'),{detail:t('importPickDetail'),danger:false,choices,choicesLabel:t('importPickTitle'),
   confirmLabel:'importBarAction',extraLabel:'importPickFile',dismissOnShade:true});
  if(!answer)return false;
  if(answer.action==='extra'){const r=await api.bookmarkImport().catch(()=>({status:'failed'}));return importFileResult(r)}
  const folders={};for(const s of sources)if(answer.choices.includes(s.id))folders[s.id]=fill('importFolder',{browser:browserName(s.browser)+(profileName(s.profile)?' · '+profileName(s.profile):'')});
  let result;try{result=await api.browserImportRun(answer.choices,folders)}catch{result={status:'failed'}}
  if(result?.status!=='imported'){h.notify('bookmarkImportFailed');return false}
  h.notify(result.added?fill('importDone',{n:result.added}):'importNothingNew');
  if(result.added)organizeBar();else void defaultBar();
  return true;
 }
 function importFileResult(r){
  if(['saved','imported'].includes(r?.status)){h.notify('bookmarkImported');organizeBar();return true}
  if(!['canceled','cancelled'].includes(r?.status))h.notify('bookmarkImportFailed');return false;
 }
 // Right after an import: one bar offering to tidy the new bookmarks. «Yes» opens the Bookmarks page; either answer
 // closes it and lets the default-browser bar take its turn.
 function organizeBar(){
  if(getBrowser().private||$('organizeBookmarksBar'))return;
  $('defaultBrowserBar')?.remove();
  const bar=document.createElement('div');bar.id='organizeBookmarksBar';bar.className='kx-default-bar kx-organize-bar';bar.setAttribute('role','region');bar.setAttribute('aria-label',t('importOrganizeText'));
  bar.innerHTML='<span class="kx-default-bar-icon kx-default-bar-emoji" aria-hidden="true">🗂️</span><span class="kx-default-bar-text">'+tr('importOrganizeText')+'</span>'+
   '<span class="modalactions"><button type="button" class="primary" data-kx-organize-bar="yes">'+tr('importOrganizeYes')+'</button>'+
   '<button type="button" data-kx-organize-bar="dismiss">'+tr('kxDefaultBarDismiss')+'</button></span>';
  $('bookmarkBar')?.after(bar);
 }
 document.addEventListener('click',event=>{const button=event.target.closest('[data-kx-organize-bar]');if(!button)return;
  $('organizeBookmarksBar')?.remove();
  if(button.dataset.kxOrganizeBar==='yes')h.openBookmarks?.();
  void defaultBar()});
 document.addEventListener('click',event=>{const button=event.target.closest('[data-kx-default-bar]');if(!button)return;
  if(button.dataset.kxDefaultBar==='set'){void askDefaultBrowser();return}
  try{localStorage.setItem(DEFAULT_BAR_DISMISSED,'1')}catch{}
  $('defaultBrowserBar')?.remove();h.notify('kxDefaultBarDismissed')});
 addEventListener('storage',event=>{if(event.key===DEFAULT_BAR_DISMISSED&&event.newValue)$('defaultBrowserBar')?.remove()});
