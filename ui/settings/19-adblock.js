 function drawAdBlock(){
  const actions=$('kxAdBlockActions');if(!actions)return;
  const status=$('kxAdBlockStatus'),sw=$('kxAdBlockSwitch'),chip=$('kxAdBlockChip'),card=actions.closest('section.kx-group');
  const advanced=actions.dataset.kxAdvanced==='1';
  if(adBlockBusy){if(status)status.textContent=t('adBlockLoading');card?.querySelectorAll('input,.kx-action,.kx-site-remove').forEach(node=>{node.disabled=true});return}
  const on=!!adBlockInfo.enabled;
  if(status)status.textContent=t(on?adBlockInfo.ready?'adBlockActive':'adBlockFallbackActive':'adBlockInactive')+
   ' · '+t('adBlockRules')+': '+Number(adBlockInfo.rules||0).toLocaleString();
  if(!advanced){
   // The main switch is in the card heading; the card keeps only the essential option and the way to the rest.
   if(sw)sw.innerHTML='<label class="kx-toggle"><span class="kx-visually-hidden">'+tr('adBlocker')+'</span><input type="checkbox" role="switch" data-kx-adblock-toggle '+(on?'checked':'')+'></label>';
   if(chip){chip.hidden=false;chip.classList.toggle('on',on);chip.textContent=on?Number(adBlockInfo.rules||0).toLocaleString()+' '+t('kxChipRules'):t('kxChipOff')}
   card?.classList.toggle('kx-card-off',!on);
   actions.innerHTML='<label class="kx-toggle"><span>'+tr('adBlockCookies')+'</span><input type="checkbox" role="switch" data-kx-adblock-cookies '+(adBlockInfo.cookies?'checked':'')+(on&&!browser.private?'':' disabled')+'></label>';
   const adv=card?.querySelector('.kx-adv-row');if(adv)adv.disabled=!on;
   return;
  }
  actions.innerHTML='<h4 class="kx-sub">'+tr('adBlockRules')+'</h4>'+
   '<p class="kx-note">'+tr(adBlockInfo.scriptlets?'adBlockScriptletsOn':'adBlockScriptletsOff')+'</p>'+
   '<div class="kx-inline-actions">'+link('adblock-refresh','adBlockRefresh')+'</div>'+
   '<h4 class="kx-sub">'+tr('blockReportManage')+'</h4><div class="kx-excluded-sites">'+
   (adBlockSites.length?adBlockSites.map(site=>'<div class="kx-toggle"><span dir="ltr">'+esc(site)+'</span>'+
    '<button type="button" class="kx-site-remove" data-kx-adblock-site="'+esc(site)+'">'+tr('blockReportRemove')+'</button></div>').join(''):
    note('blockReportExcludedNone'))+'</div>';
 }
 async function loadAdBlock(){
  adBlockBusy=true;drawAdBlock();
  try{adBlockInfo=await api.adblockStatus()||adBlockInfo}
  catch{}
  try{const sites=await api.adblockAllowedSites();adBlockSites=Array.isArray(sites)?sites.filter(x=>typeof x==='string'):[]}
  catch{adBlockSites=[]}
  finally{adBlockBusy=false;drawAdBlock()}
 }
 async function toggleAdBlock(){
  if(adBlockBusy)return;adBlockBusy=true;drawAdBlock();
  try{
   const ok=await api.adblockSetEnabled(!adBlockInfo.enabled);
   if(!ok)h.notify('kxOperationFailed');
  }catch{h.notify('kxOperationFailed')}
  finally{adBlockBusy=false;await loadAdBlock();h.refreshBrowser()}
 }
 async function toggleAdBlockCookies(){
  if(adBlockBusy)return;adBlockBusy=true;drawAdBlock();
  try{if(!await api.adblockSetCookies(!adBlockInfo.cookies))h.notify('kxOperationFailed');else h.notify('kxSettingSaved')}
  catch{h.notify('kxOperationFailed')}
  finally{adBlockBusy=false;await loadAdBlock()}
 }
 async function refreshAdBlock(){
  if(adBlockBusy)return;adBlockBusy=true;drawAdBlock();
  try{
   const result=await api.adblockRefresh();
   h.notify(result?.ok?'adBlockUpdated':'adBlockUpdateFailed');
  }catch{h.notify('adBlockUpdateFailed')}
  finally{adBlockBusy=false;await loadAdBlock()}
 }
