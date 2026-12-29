 function drawKinanVpn(){
  queueMicrotask(paintVpnChip);
  const status=$('kxKinanVpnStatus'),target=$('kxKinanVpnProfiles');if(!status||!target)return;
  if(kinanVpnBusy){status.textContent=t('kxKinanVpnLoading');target.replaceChildren();return}
  const info=kinanVpnInfo||{};
  if(kinanVpnError){status.textContent=t(kinanVpnError);target.replaceChildren();return}
  if(!info.supported){status.textContent=t('kxKinanVpnWindowsOnly');target.replaceChildren();return}
  if(!info.protectionAvailable){status.textContent=t('kxKinanVpnProtectionUnavailable');target.replaceChildren();return}
  if(!info.runtimeAvailable){status.textContent=t('kxKinanVpnEngineMissing');target.innerHTML=note('kxKinanVpnEngineNote');return}
  status.textContent=t('kxKinanVpnReady');
  const profiles=Array.isArray(info.profiles)?info.profiles:[];
  target.innerHTML=profiles.length?profiles.map(item=>'<div class="kx-vpn-row"><div class="kx-vpn-info"><strong>'+esc(item.name)+'</strong><small>'+tr(item.status==='connected'?(item.verified?'kxKinanVpnVerified':'kxKinanVpnServiceActive'):item.status==='connecting'?'kxKinanVpnConnecting':item.status==='disconnected'?'kxKinanVpnDisconnected':'kxKinanVpnUnavailable')+' · <span dir="ltr">'+esc(item.endpoint)+'</span></small></div><div class="kx-inline-actions"><button type="button" data-kx-vpn-select="'+esc(item.id)+'">'+tr('kxVpnUseIcon')+'</button><button type="button" data-kx-kinan-vpn="'+(item.status==='connected'?'disconnect':'connect')+':'+esc(item.id)+'">'+tr(item.status==='connected'?'kxKinanVpnDisconnect':'kxKinanVpnConnect')+'</button><button type="button" data-kx-kinan-vpn="remove:'+esc(item.id)+'" title="'+tr('delete')+'" aria-label="'+tr('delete')+("\">"+KinanIcons.svg("close")+"</button></div></div>")).join(''):note('kxKinanVpnEmpty');
 }
 async function loadKinanVpn(){
  const generation=++kinanVpnGeneration;kinanVpnBusy=true;kinanVpnError='';drawKinanVpn();
  try{const result=await api.kinanVpnState();if(generation!==kinanVpnGeneration)return;kinanVpnInfo=result||null}
  catch{if(generation!==kinanVpnGeneration)return;kinanVpnInfo=null;kinanVpnError='kxKinanVpnUnavailable'}
  finally{if(generation===kinanVpnGeneration){kinanVpnBusy=false;drawKinanVpn()}}
 }
 async function changeKinanVpn(action,id){
  if(kinanVpnBusy)return;kinanVpnBusy=true;kinanVpnError='';drawKinanVpn();
  try{const result=action==='remove'?await api.kinanVpnRemove(id):await api.kinanVpnAction(action,id);if(!result?.ok)kinanVpnError=result?.error==='engine-missing'?'kxKinanVpnEngineMissing':result?.error==='protection'?'kxKinanVpnProtectionUnavailable':'kxKinanVpnActionFailed'}catch{kinanVpnError='kxKinanVpnActionFailed'}
  finally{const failed=kinanVpnError;kinanVpnBusy=false;await loadKinanVpn();if(failed){kinanVpnError=failed;drawKinanVpn()}}
 }
 let browserVpnInfo=null,browserVpnBusy=false,browserVpnError='';
 const BROWSER_VPN_ERRORS={'registration-failed':'kxBrowserVpnRegFailed','engine-missing':'kxBrowserVpnEngineMissing','engine-failed':'kxBrowserVpnEngineFailed',
  'browser-unreachable':'kxWarpBrowserFailed','protection':'kxKinanVpnProtectionUnavailable','other-provider-active':'kxBrowserVpnOtherActive','tunnel-stopped':'kxBrowserVpnStopped','split-quarantined':'kxVpnSplitQuarantined','split-route-unknown':'kxVpnSplitRouteUnknown'};
 function drawBrowserVpn(){
  queueMicrotask(paintVpnChip);
  const status=$('kxBrowserVpnStatus'),actions=$('kxBrowserVpnActions');if(!status||!actions)return;
  if(browserVpnBusy){status.textContent=t('kxWarpLoading');actions.replaceChildren();return}
  const info=browserVpnInfo||{};
  if(!info.available){status.textContent=t('kxBrowserVpnEngineMissing');actions.replaceChildren();return}
  const key=info.status==='connected'?(info.verified===true?'kxBrowserVpnOn':'kxBrowserVpnStopped'):
   info.status==='connecting'?'kxWarpConnecting':info.status==='disconnecting'?'kxBrowserVpnDisconnecting':'kxBrowserVpnOff';
  const problem=browserVpnError||info.error;
  status.innerHTML='<strong>'+tr(key)+'</strong>'+(problem&&BROWSER_VPN_ERRORS[problem]&&problem!=='tunnel-stopped'?'<p class="kx-note">'+tr(BROWSER_VPN_ERRORS[problem])+'</p>':'')+
   '<p class="kx-note">'+tr(info.selected?'kxBrowserVpnSelected':'kxBrowserVpnNotSelected')+'</p>';
  actions.innerHTML=(info.selected?'':link('browser-vpn-use','kxBrowserVpnUse'))+
   link('browser-vpn-toggle',info.status==='connected'?'kxBrowserVpnDisconnect':'kxBrowserVpnConnect')+
   (info.registered&&info.status==='disconnected'?link('browser-vpn-reset','kxBrowserVpnReset'):'');
 }
 async function loadBrowserVpn(){
  browserVpnBusy=true;drawBrowserVpn();
  try{browserVpnInfo=await api.browserVpnState()}catch{browserVpnInfo=null}finally{browserVpnBusy=false;drawBrowserVpn()}
 }
 // Split tunnelling: the sites that go direct while the KINAN in-browser VPN
 // is connected. The list is the profile's vpnSplitRules; WARP and Windows
 // VPN never see it, and a private window cannot change it.
 let vpnSplitInfo=null,vpnSplitBusy=false,vpnSplitError='',vpnSplitGeneration=0;
 const VPN_SPLIT_ERRORS={'invalid-host':'kxVpnSplitInvalid','trace-host':'kxVpnSplitTraceHost','too-many':'kxVpnSplitTooMany','invalid-route':'kxVpnSplitInvalid','busy':'kxVpnSplitBusy','unsupported':'kxVpnSplitUnavailable','persist-failed':'kxOperationFailed','apply-failed':'kxOperationFailed','split-quarantined':'kxVpnSplitQuarantined','split-route-unknown':'kxVpnSplitRouteUnknown'};
 function drawVpnSplit(){
  const status=$('kxVpnSplitStatus'),list=$('kxVpnSplitList');if(!status||!list)return;
  if(vpnSplitBusy){status.textContent=t('kxVpnSplitLoading');return}
  if(vpnSplitError||vpnSplitInfo?.splitSafety){status.textContent=t(vpnSplitError||VPN_SPLIT_ERRORS[vpnSplitInfo.splitSafety]||'kxOperationFailed');list.replaceChildren();return}
  const rules=Array.isArray(vpnSplitInfo?.rules)?vpnSplitInfo.rules:[];
  status.textContent='';
  list.innerHTML=rules.length?rules.map(rule=>'<div class="kx-vpn-row"><div class="kx-vpn-info"><strong dir="ltr">'+esc(rule.host)+'</strong><small>'+tr('kxVpnSplitDirect')+'</small></div><div class="kx-inline-actions"><button type="button" data-kx-vpn-split-remove="'+esc(rule.host)+'" title="'+tr('delete')+'" aria-label="'+tr('delete')+'">'+KinanIcons.svg('close')+'</button></div></div>').join(''):note('kxVpnSplitEmpty');
 }
 async function loadVpnSplit(){
  const generation=++vpnSplitGeneration;vpnSplitBusy=true;vpnSplitError='';drawVpnSplit();
  try{const result=await api.vpnSplitState();if(generation!==vpnSplitGeneration)return;vpnSplitInfo=result||null}
  catch{if(generation!==vpnSplitGeneration)return;vpnSplitInfo=null;vpnSplitError='kxOperationFailed'}
  finally{if(generation===vpnSplitGeneration){vpnSplitBusy=false;drawVpnSplit()}}
 }
 async function changeVpnSplit(host,route){
  if(vpnSplitBusy)return false;vpnSplitBusy=true;vpnSplitError='';drawVpnSplit();
  try{const result=await api.vpnSplitSet(host,route);if(!result?.ok){vpnSplitError=VPN_SPLIT_ERRORS[result?.error]||'kxOperationFailed';return false}return true}
  catch{vpnSplitError='kxOperationFailed';return false}
  finally{const failed=vpnSplitError;vpnSplitBusy=false;await loadVpnSplit();if(failed){vpnSplitError=failed;drawVpnSplit()}}
 }
 async function addVpnSplit(){
  const input=$('kxVpnSplitInput');if(!input)return;
  const host=input.value.trim();if(!host)return;
  if(await changeVpnSplit(host,'direct'))input.value='';
 }
 async function changeBrowserVpn(action){
  if(browserVpnBusy)return;browserVpnError='';
  try{
   if(action==='use'||action==='toggle'){
    if(!browserVpnInfo?.selected&&!(await api.encryptedSelect('kinan'))){browserVpnError='other-provider-active';return}
   }
   if(action==='toggle'){
    browserVpnBusy=true;drawBrowserVpn();
    const result=await api.encryptedToggle();
    if(!result?.ok&&result?.error!=='cancelled')browserVpnError=result?.error||'engine-failed';
   }
   if(action==='reset'){const result=await api.browserVpnReset();if(!result?.ok)browserVpnError='engine-failed'}
  }catch{browserVpnError='engine-failed'}
  finally{browserVpnBusy=false;await loadBrowserVpn();h.refreshVpnToolbar?.()}
 }
 function drawWarp(){
  queueMicrotask(paintVpnChip);
  const status=$('kxWarpStatus'),actions=$('kxWarpActions');
  if(!status||!actions)return;
  if(warpBusy){status.textContent=t('kxWarpLoading');actions.replaceChildren();return}
  if(warpError&&warpError!=='cancelled'){
   status.textContent=t(warpError==='registration-required'?'kxWarpRegistrationRequired':warpError==='browser-unreachable'?'kxWarpBrowserFailed':'kxWarpFailure');
  }else if(!warpInfo?.supported){
   status.textContent=t('kxWarpUnsupported');
  }else if(!warpInfo?.installed){
   status.textContent=t('kxWarpMissing')+' '+t('kxWarpGettingStarted');
  }else{
   const key=warpInfo.status==='connected'?'kxWarpConnected':
    warpInfo.status==='disconnected'?'kxWarpDisconnected':
    warpInfo.status==='connecting'?'kxWarpConnecting':'kxWarpUnknown';
   status.innerHTML='<strong>'+tr(key)+'</strong>'+
    '<p class="kx-note">'+tr(
      warpInfo.status==='connected'?
       warpInfo.verified===true?'kxWarpVerified':
       warpInfo.verified===false?'kxWarpUnverified':'kxWarpVerificationUnavailable':
       'kxWarpNotPrivate')+'</p>';
  }
  if(!warpInfo?.supported){actions.replaceChildren();return}
  const links=[];
  if(!warpInfo.installed){
   links.push(link('warp-download','kxWarpInstall'));
   links.push(link('warp-refresh','kxWarpRefresh'));
  }
  else{
   links.push(link('encrypted-warp','kxVpnUseIcon'));
   links.push(link('warp-open','kxWarpOpen'));
   if(warpInfo.status==='connected')links.push(link('warp-disconnect','kxWarpDisconnect'));
   else if(warpInfo.status==='disconnected')links.push(link('warp-connect','kxWarpConnect'));
   links.push(link('warp-refresh','kxWarpRefresh'));
  }
  actions.innerHTML=links.join('');
 }
 async function loadWarp(){
  const generation=++warpGeneration;
  warpBusy=true;warpError='';drawWarp();
  try{
   const state=await api.warpStatus();
   if(generation!==warpGeneration)return;
   warpInfo=state;
  }catch{
   if(generation!==warpGeneration)return;
   warpInfo={supported:false,installed:false,status:'unknown',verified:null};
   warpError='failed';
  }finally{if(generation===warpGeneration){warpBusy=false;drawWarp()}}
 }
 async function changeWarp(action){
  if(warpBusy||!['connect','disconnect'].includes(action)||!warpInfo?.installed)return;
  warpBusy=true;warpError='';drawWarp();
  try{
   const result=await api.warpAction(action);
   if(!result?.ok&&result?.error!=='cancelled')warpError=['browser-unreachable','registration-required'].includes(result?.error)?result.error:'failed';
  }catch{warpError='failed'}
  finally{
   const failed=warpError;
   await loadWarp();
   if(failed){warpError=failed;drawWarp()}
  }
 }
 // The KINAN VPN card's chip: connected when any of its four ways is connected now.
 function paintVpnChip(){
  const chip=$('kxVpnChip');if(!chip)return;
  const statuses=[browserVpnInfo?.status,warpInfo?.status,
   ...(Array.isArray(kinanVpnInfo?.profiles)?kinanVpnInfo.profiles.map(x=>x.status):[]),
   ...vpnProfiles.map(x=>x.status)];
  const on=statuses.includes('connected');
  chip.hidden=false;chip.classList.toggle('on',on);
  chip.textContent=t(on?'kxChipConnected':statuses.includes('connecting')?'kxWarpConnecting':
   statuses.includes('disconnecting')?'kxBrowserVpnDisconnecting':'kxChipDisconnected');
 }
 function drawVpn(){
  queueMicrotask(paintVpnChip);
  const target=$('kxVpnProfiles');if(!target)return;
  if(vpnBusy){target.textContent=t('kxVpnLoading');return}
  if(!vpnSupported){target.textContent=t('kxVpnUnsupported');return}
  if(vpnError&&!vpnProfiles.length){target.textContent=t('kxVpnError');return}
  if(!vpnProfiles.length){target.textContent=t('kxVpnNoProfiles');return}
  target.innerHTML=(vpnError?'<p role="alert" class="kx-note">'+tr('kxVpnFailed')+'</p>':'')+
   vpnProfiles.map((item,i)=>'<div class="kx-vpn-row"><div class="kx-vpn-info"><strong>'+
    '<bdi>'+esc(item.name)+'</bdi></strong><small>'+
    // Each part isolated (the name and type are often Latin inside Arabic text) and joined by a spaced dot.
    [tr(item.status==='connected'?'kxVpnConnected':item.status==='connecting'?'kxWarpConnecting':item.status==='disconnecting'?'kxBrowserVpnDisconnecting':'kxVpnDisconnected'),esc(item.type||''),tr(item.split?'kxVpnSplit':'kxVpnFull')]
     .filter(Boolean).map(part=>'<bdi>'+part+'</bdi>').join('<span class="kx-vpn-sep" aria-hidden="true"> · </span>')+'</small></div>'+
    '<button type="button"'+(item.status==='connecting'||item.status==='disconnecting'?' disabled':'')+' data-kx-vpn="'+(item.status==='connected'?'disconnect':'connect')+
    ':'+i+'">'+tr(item.status==='connected'?'kxVpnDisconnect':item.status==='connecting'?'kxWarpConnecting':item.status==='disconnecting'?'kxBrowserVpnDisconnecting':'kxVpnConnect')+'</button></div>').join('');
 }
 async function loadVpn(){
  const generation=++vpnGeneration;vpnBusy=true;vpnError='';drawVpn();
  try{
   const result=await api.vpnProfiles();
   if(generation!==vpnGeneration)return;
   vpnSupported=!!result?.supported;vpnProfiles=Array.isArray(result?.profiles)?result.profiles:[];
   vpnError=result?.error||'';
  }catch{if(generation!==vpnGeneration)return;vpnSupported=true;vpnProfiles=[];vpnError='failed'}
  finally{if(generation===vpnGeneration){vpnBusy=false;drawVpn()}}
 }
 async function changeVpn(action,index){
  if(vpnBusy||!['connect','disconnect'].includes(action)||!Number.isInteger(index)||!vpnProfiles[index])return;
  const name=vpnProfiles[index].name;vpnBusy=true;vpnError='';drawVpn();
  try{const result=await api.vpnAction(action,name);if(!result?.ok&&result?.error!=='busy')vpnError='failed'}
  catch{vpnError='failed'}
  finally{const failed=vpnError;await loadVpn();if(failed){vpnError=failed;drawVpn()}}
 }
