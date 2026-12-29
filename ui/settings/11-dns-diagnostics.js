 function networkDiagnosticsBlock(b){
  const active=(b.tabs||[]).find(tab=>tab.id===b.activeId);
  let host='';try{if(/^https?:\/\//i.test(active?.url||''))host=new URL(active.url).hostname}catch{}
  return '<div class="kx-subgroup"><p class="kx-note"><strong>'+tr('netDiagTitle')+'</strong></p>'+note('netDiagNote')+
   '<label class="kx-select"><span>'+tr('netDiagAddress')+'</span>'+
   '<input type="text" id="kxNetDiagInput" dir="ltr" autocomplete="off" spellcheck="false" value="'+esc(host)+'" aria-label="'+tr('netDiagAddress')+'"></label>'+
   '<div class="kx-folder-row"><button type="button" data-kx-action="network-diagnostics">'+tr('netDiagRun')+'</button></div>'+
   '<div id="kxNetDiagResult" role="status" aria-live="polite"></div></div>';
 }
 function runNetworkDiagnostics(el){
  const input=$('kxNetDiagInput'),result=$('kxNetDiagResult');
  if(!input||!result)return;
  const value=input.value.trim();
  const say=key=>{result.replaceChildren();const p=document.createElement('p');p.className='kx-note';p.textContent=t(key);result.append(p)};
  if(!value){say('netDiagInvalid');input.focus();return}
  if(el)el.disabled=true;
  say('netDiagRunning');
  api.networkDiagnostics(value).then(r=>{
   if(!r?.ok){say(r?.error==='invalid-address'?'netDiagInvalid':'netDiagFailed');return}
   result.replaceChildren();
   const summary=document.createElement('p');summary.className='kx-note';
   const strong=document.createElement('strong');
   strong.textContent=t({ok:'netDiagSummaryOk','answered-despite-dns':'netDiagSummaryAnsweredDespiteDns',
    dns:'netDiagSummaryDns',cert:'netDiagSummaryCert','server-error':'netDiagSummaryServerError',
    refused:'netDiagSummaryRefused',timeout:'netDiagSummaryTimeout',offline:'netDiagSummaryOffline',
    blocked:'netDiagSummaryBlocked'}[r.summary]||'netDiagSummaryUnknown');
   summary.append(strong);result.append(summary);
   const row=(label,value)=>{
    const div=document.createElement('div');div.className='kx-folder-row';
    const name=document.createElement('span');name.textContent=t(label);
    const state=document.createElement('span');state.textContent=value;
    div.append(name,state);result.append(div);
   };
   row('netDiagDns',t({ok:'netDiagOk',failed:'netDiagDnsFailed',timeout:'netDiagDnsTimeout'}[r.dns?.state]||'netDiagUnknown'));
   row('netDiagCert',t({ok:'netDiagCertOk',invalid:'netDiagCertInvalid','not-applicable':'netDiagCertNa'}[r.certificate?.state]||'netDiagUnknown'));
   row('netDiagServer',t({answered:'netDiagAnswered','server-error':'netDiagServerError',refused:'netDiagRefused',
    timeout:'netDiagTimeout',offline:'netDiagOffline',blocked:'netDiagBlocked',cert:'netDiagCertInvalid',
    dns:'netDiagDnsFailed'}[r.server?.state]||'netDiagUnknown')+(r.server?.status?' ('+r.server.status+')':''));
   if(r.vpn){
    const provider=t({kinan:'kxBrowserVpnTitle',wireguard:'kxKinanVpnTitle',warp:'kxWarpTitle'}[r.vpn.provider]||'netDiagVpn');
    const state=r.vpn.error?t('netDiagVpnError')
     :t(r.vpn.status==='connected'?'netDiagVpnConnected':r.vpn.status==='connecting'?'netDiagVpnConnecting':'netDiagVpnDisconnected')+
      (r.vpn.status==='connected'?' '+t(r.vpn.verified?'netDiagVpnVerified':'netDiagVpnUnverified'):'');
    row('netDiagVpn',provider+': '+state);
   }
  }).catch(()=>say('netDiagFailed')).finally(()=>{if(el)el.disabled=false});
 }
