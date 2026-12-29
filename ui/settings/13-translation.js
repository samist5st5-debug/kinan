 // Settings › Language and translation: page translation, the engine and the translation models (main:
 // translation-settings.js, translation-models.js). trData {settings,neverSites} and trModels (installed list) come
 // from main; trCatalog is Mozilla's desktop catalog, fetched only when the user opens "Add a language".
 let trData=null,trModels=null,trCatalog=null,trPickerOpen=false,trQuery='';
 const trBusy=new Map(); // lang -> {received,total} while a language downloads from here
 const trName=code=>{try{return new Intl.DisplayNames([getLocale()],{type:'language'}).of(code)||code}catch{return code}};
 const trMB=bytes=>(Number(bytes)||0)>0?String(Math.max(0.1,Math.round(Number(bytes)/104857.6)/10)):'0';
 const trSort=list=>[...list].sort((a,b)=>trName(a).localeCompare(trName(b),getLocale()));
 const trToggle=(key,label,value)=>'<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-kx-tr-toggle="'+key+'" '+(value?'checked':'')+'></label>';
 const trDirections=dirs=>dirs.map(key=>{const [a,b]=key.split('-');return t('kxTrDirection').replace('{a}',trName(a)).replace('{b}',trName(b))}).join(' · ');
 const trRemoveRow=(label,attr,value,button)=>'<div class="kx-cookie-row"><div><strong>'+label+'</strong></div><button type="button" class="kx-site-remove" '+attr+'="'+esc(value)+'">'+tr(button)+'</button></div>';
 function trPageHtml(){
  if(!trData)return '<p class="kx-note">'+tr('privacySummaryLoading')+'</p>';
  const s=trData.settings,packs=trModels?.packs||[];
  // Into: the interface language (default), Arabic, English, or a language whose model works from English.
  const targets=[['',t('kxTrTargetUi').replace('{l}',trName(getLocale()))],['ar',trName('ar')],['en',trName('en')],
   ...trSort(packs.filter(x=>x.directions.includes('en-'+x.lang)).map(x=>x.lang)).map(lang=>[lang,trName(lang)])];
  if(s.target&&!targets.some(([v])=>v===s.target))targets.push([s.target,trName(s.target)]);
  const known=trSort([...new Set(['ar','en',...packs.map(x=>x.lang),...(trCatalog?.languages||[]).map(x=>x.lang)])]);
  const list=(which,label,hint)=>{const chosen=s[which];
   return '<label class="kx-select"><span>'+tr(label)+'</span><select data-kx-tr-add="'+which+'" aria-label="'+tr(label)+'"><option value="">'+tr('kxTrAddLanguageTo')+'</option>'+
    known.filter(lang=>!chosen.includes(lang)).map(lang=>'<option value="'+esc(lang)+'">'+esc(trName(lang))+'</option>').join('')+'</select></label>'+(hint?note(hint):'')+
    '<div class="kx-tr-chosen">'+(chosen.length?trSort(chosen).map(lang=>trRemoveRow(esc(trName(lang)),'data-kx-tr-list-remove',which+':'+lang,'kxTrRemove')).join(''):'<small>'+tr('kxTrNone')+'</small>')+'</div>'};
  return '<label class="kx-select"><span>'+tr('kxTrTarget')+'</span><select data-kx-tr-target aria-label="'+tr('kxTrTarget')+'">'+targets.map(([v,label])=>'<option value="'+esc(v)+'" '+(s.target===v?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>'+note('kxTrTargetNote')+
   list('always','kxTrAlways','kxTrAlwaysNote')+
   // «Don't offer» lists only matter while the offer is on.
   dependents('translateHint',ensure().translateHint!==false,list('never','kxTrNever','')+
   '<div class="kx-folder-row kx-tr-heading"><span>'+tr('kxTrNeverSites')+'</span></div><div class="kx-tr-chosen">'+
   (trData.neverSites.length?trData.neverSites.map(host=>trRemoveRow('<bdi dir="ltr">'+esc(host)+'</bdi>','data-kx-tr-site-remove',host,'kxTrRemove')).join(''):'<small>'+tr('kxTrNone')+'</small>')+'</div>');
 }
 function trEngineHtml(){
  const s=trData?.settings||{google:true,selection:true};
  return '<p class="kx-note kx-tr-ondevice">'+KinanIcons.svg('lock')+'<span>'+tr('kxTrOnDevice')+'</span></p>'+
   trToggle('google','kxTrGoogle',s.google)+note('kxTrGoogleNote')+trToggle('selection','kxTrSelection',s.selection)+note('kxTrSelectionNote');
 }
 function trModelsHtml(){
  if(!trModels)return '<p class="kx-note">'+tr('privacySummaryLoading')+'</p>';
  const b=trModels.builtIn,meta=parts=>'<small>'+parts.filter(Boolean).map(esc).join(' · ')+'</small>';
  const builtIn='<div class="kx-cookie-row kx-tr-model"><div><strong>'+esc(trName('ar'))+' ⇄ '+esc(trName('en'))+' <span class="kx-tr-badge">'+KinanIcons.svg('lock')+tr('kxTrBuiltIn')+'</span></strong>'+
   meta([trDirections(b.directions),b.bytes?t('kxTrSize').replace('{n}',trMB(b.bytes)):''])+'</div></div>';
  const packs=trModels.packs.map(x=>'<div class="kx-cookie-row kx-tr-model"><div><strong>'+esc(trName(x.lang))+'</strong>'+
   meta([trDirections(x.directions),x.version&&t('kxTrVersion').replace('{v}',x.version),t('kxTrSize').replace('{n}',trMB(x.bytes))])+'</div>'+
   '<span class="km-actions">'+KinanMotion.action({attrs:'data-kx-tr-delete="'+esc(x.lang)+'"',label:tr('kxTrDelete'),name:'trash',danger:true})+'</span></div>').join('');
  return '<div class="kx-tr-chosen kx-tr-models">'+builtIn+packs+'</div>'+
   '<div class="kx-folder-row kx-tr-total"><span>'+esc(t('kxTrTotal').replace('{n}',trMB(trModels.total)))+'</span><button type="button" class="kx-action" data-kx-tr-folder>'+KinanIcons.svg('folder')+'<span>'+tr('kxTrOpenFolder')+'</span></button></div>'+
   '<div class="kx-privacy-actions"><button type="button" class="kx-action" data-kx-tr-add-open aria-expanded="'+trPickerOpen+'">'+KinanIcons.svg(trPickerOpen?'chevron-down':'plus')+'<span>'+tr('kxTrAdd')+'</span></button></div>'+note('kxTrAddNote');
 }
 // The picker: Mozilla's desktop languages (Android-only models never reach here), each with what it still needs to
 // download; a language downloading shows its progress bar and Cancel.
 function trPickerHtml(){
  if(!trPickerOpen)return '';
  return '<div class="kx-tr-picker" role="region" aria-label="'+tr('kxTrAdd')+'"><label class="kx-tr-search">'+KinanIcons.svg('search')+
   '<input type="search" data-kx-tr-search value="'+esc(trQuery)+'" placeholder="'+tr('kxTrSearch')+'" aria-label="'+tr('kxTrSearch')+'"></label>'+
   '<div id="kxTrCatalog" class="kx-tr-catalog" role="list">'+trCatalogHtml()+'</div></div>';
 }
 function trCatalogHtml(){
  if(!trCatalog||trCatalog==='loading')return '<p class="kx-note">'+tr('kxTrCatalogLoading')+'</p>';
  if(!trCatalog.ok)return '<p class="kx-note">'+tr('kxTrCatalogFailed')+'</p><button type="button" class="kx-action" data-kx-tr-retry>'+KinanIcons.svg('reload')+'<span>'+tr('kxTrRetry')+'</span></button>';
  const q=trQuery.trim().toLowerCase();
  const rows=trCatalog.languages.filter(x=>!q||trName(x.lang).toLowerCase().includes(q)||x.lang.includes(q))
   .sort((a,b)=>trName(a.lang).localeCompare(trName(b.lang),getLocale())).map(x=>{
   const busy=trBusy.get(x.lang),complete=x.installed&&!x.missing.length;let side;
   if(busy){const total=busy.total||x.size,pct=total?Math.min(100,Math.round(busy.received*100/total)):0;
    side='<div class="kx-tr-progress"><small>'+esc(t('kxTrProgress').replace('{a}',trMB(busy.received)).replace('{b}',trMB(total)))+'</small>'+
     KinanMotion.progress(pct,{cls:'kx-hint-bar'})+'</div>'+
     '<button type="button" class="kx-site-remove" data-kx-tr-cancel="'+esc(x.lang)+'">'+tr('kxTrCancel')+'</button>'}
   else if(complete)side='<span class="kx-tr-badge">'+KinanIcons.svg('check-circle')+tr('kxTrInstalled')+'</span>';
   else side='<button type="button" class="kx-action" data-kx-tr-install="'+esc(x.lang)+'">'+KinanIcons.svg('download')+'<span>'+esc(t('kxTrDownload').replace('{n}',trMB(x.size)))+'</span></button>';
   return '<div class="kx-cookie-row" role="listitem"><div><strong>'+esc(trName(x.lang))+'</strong><small>'+esc(trDirections(x.directions))+'</small></div>'+side+'</div>'});
  return rows.length?rows.join(''):'<p class="kx-note">'+tr('kxTrNoMatch')+'</p>';
 }
 const trPut=(id,html)=>{const node=$(id);if(node)node.innerHTML=html};
 function drawTranslation(){trPut('kxTrPage',trPageHtml());trPut('kxTrEngine',trEngineHtml());trPut('kxTrModels',trModelsHtml());
  if(!$('kxTrCatalog')||!trPickerOpen)trPut('kxTrPicker',trPickerHtml());else trPut('kxTrCatalog',trCatalogHtml())}
 async function loadTranslation(){
  const [data,models]=await Promise.all([api.translateSettings().catch(()=>null),api.translatePacksList().catch(()=>null)]);
  if(data)trData={settings:data.settings,neverSites:Array.isArray(data.neverSites)?data.neverSites:[]};
  if(models)trModels=models;
  drawTranslation();
 }
 async function loadTranslationCatalog(){
  trCatalog='loading';trPut('kxTrCatalog',trCatalogHtml());
  trCatalog=await api.translatePacksCatalog().catch(()=>({ok:false}))||{ok:false};drawTranslation();
 }
 async function trSet(patch){
  const saved=await api.translateSettingsSet(patch).catch(()=>false);
  if(saved&&trData)trData.settings=saved;h.notify(saved?'kxSettingSaved':'kxOperationFailed');drawTranslation();
 }
 document.addEventListener('change',e=>{
  const x=e.target;if(!(x instanceof Element))return;
  if(x.matches('[data-kx-tr-target]'))void trSet({target:x.value});
  else if(x.matches('[data-kx-tr-add]')&&x.value&&trData){const which=x.dataset.kxTrAdd;void trSet({[which]:[...trData.settings[which],x.value]})}
  else if(x.matches('[data-kx-tr-toggle]'))void trSet({[x.dataset.kxTrToggle]:x.checked});
 });
 document.addEventListener('input',e=>{if(e.target instanceof Element&&e.target.matches('[data-kx-tr-search]')){trQuery=e.target.value;trPut('kxTrCatalog',trCatalogHtml())}});
 document.addEventListener('click',async e=>{
  const b=e.target.closest?.('[data-kx-tr-list-remove],[data-kx-tr-site-remove],[data-kx-tr-delete],[data-kx-tr-folder],[data-kx-tr-add-open],[data-kx-tr-install],[data-kx-tr-cancel],[data-kx-tr-retry]');
  if(!b||!trData&&!trModels)return;e.preventDefault();
  if(b.dataset.kxTrListRemove){const [which,lang]=b.dataset.kxTrListRemove.split(':');return void trSet({[which]:trData.settings[which].filter(x=>x!==lang)})}
  if(b.dataset.kxTrSiteRemove){const ok=await api.translateNeverSiteRemove(b.dataset.kxTrSiteRemove).catch(()=>false);h.notify(ok?'kxSettingSaved':'kxOperationFailed');return void loadTranslation()}
  if(b.dataset.kxTrDelete){const lang=b.dataset.kxTrDelete;
   if(!await kinanConfirm(t('kxTrDeleteAsk').replace('{l}',trName(lang)),{confirmLabel:'kxConfirmDelete'}))return;
   const ok=await api.translatePacksRemove(lang).catch(()=>false);h.notify(ok?t('kxTrDeleted').replace('{l}',trName(lang)):'kxOperationFailed');
   if(trCatalog?.ok)trCatalog=await api.translatePacksCatalog().catch(()=>trCatalog);return void loadTranslation()}
  if(b.hasAttribute('data-kx-tr-folder')){const ok=await api.translatePacksOpenFolder().catch(()=>false);if(!ok)h.notify('kxOperationFailed');return}
  if(b.hasAttribute('data-kx-tr-add-open')){trPickerOpen=!trPickerOpen;drawTranslation();if(trPickerOpen){$('kxTrPicker')?.querySelector('input')?.focus();if(!trCatalog?.ok)void loadTranslationCatalog()}return}
  if(b.hasAttribute('data-kx-tr-retry'))return void loadTranslationCatalog();
  if(b.dataset.kxTrCancel)return void api.translateHintCancel(b.dataset.kxTrCancel).catch(()=>{});
  if(b.dataset.kxTrInstall){const lang=b.dataset.kxTrInstall,entry=trCatalog?.languages?.find(x=>x.lang===lang);if(trBusy.has(lang))return;
   trBusy.set(lang,{received:0,total:entry?.size||0});trPut('kxTrCatalog',trCatalogHtml());
   const answer=await api.translatePacksInstall(lang).catch(()=>null);trBusy.delete(lang);
   if(answer?.ok)h.notify(t('kxTrAdded').replace('{l}',trName(lang)));else if(!answer?.cancelled)h.notify('kxTrFailed');
   if(trCatalog?.ok)trCatalog=await api.translatePacksCatalog().catch(()=>trCatalog);return void loadTranslation()}
 });
 api.onTranslatePackProgress?.(value=>{if(!trBusy.has(value.lang))return;trBusy.set(value.lang,{received:Number(value.received)||0,total:Number(value.total)||0});trPut('kxTrCatalog',trCatalogHtml())});
