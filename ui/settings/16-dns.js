
 // Encrypted DNS (electron/dns-privacy.js): the privacy page's card. The state comes from the main process;
 // the card only draws it and sends patches. A custom provider is saved together with its template, so
 // picking Custom only opens the field and never saves an empty template.
 let dnsInfo=null,dnsBusy=false,dnsTesting=false,dnsCustomOpen=false;
 async function loadDns(){
  const body=$('kxDns');if(!body)return;
  dnsBusy=true;drawDns();
  try{dnsInfo=await api.dnsState()}catch{dnsInfo=null}
  dnsBusy=false;dnsCustomOpen=false;drawDns();
 }
 function drawDns(){
  const body=$('kxDns');if(!body)return;
  if(dnsBusy){body.textContent=tr('privacySummaryLoading');return}
  const info=dnsInfo||{enabled:false,provider:'cloudflare',customTemplate:'',template:'',exceptions:[],effective:'off',vpnActive:false,lastTest:null,error:null};
  const statusKey=info.effective==='doh'?'kxDnsOn':info.effective==='paused-vpn'?'kxDnsPausedVpn':info.effective==='paused-vpn-unverified'?'kxDnsPausedVpnUnverified':'kxDnsOff';
  const test=info.lastTest;
  body.innerHTML=
   '<label class="kx-toggle"><span>'+tr('kxDnsEnable')+'</span><input type="checkbox" role="switch" data-kx-dns-enabled'+(info.enabled?' checked':'')+controls('dns')+'></label>'+
   note('kxDnsEnableNote')+
   dependents('dns',info.enabled,
    segmented('kxDnsProvider','data-kx-dns-provider',info.provider,[['cloudflare','kxDnsProviderCloudflare'],['google','kxDnsProviderGoogle'],['quad9','kxDnsProviderQuad9'],['custom','kxDnsProviderCustom']])+
    (info.provider==='custom'||dnsCustomOpen?'<label class="kx-select"><span>'+tr('kxDnsCustomTemplate')+'</span><input type="url" dir="ltr" data-kx-dns-template value="'+esc(info.customTemplate)+'"></label>'+note('kxDnsCustomTemplateNote'):'')+
    (info.template?'<p class="kx-note" dir="ltr">'+esc(info.template)+'</p>':''))+
   '<p class="kx-note"><strong>'+tr(statusKey)+'</strong></p>'+
   (info.error?'<p class="kx-note" dir="ltr">'+esc(info.error)+'</p>':'')+
   // «اختبار الآن» (owner 2026-12-11, item 7: the card jumped and shook): the result has its own line, always there
   // (empty before the first test), so the button never moves; a test changes that line's text only.
   '<p class="kx-note kx-dns-result" data-kx-dns-result role="status" aria-live="polite">'+(dnsTesting?tr('kxDnsTesting'):test?tr(test.ok?'kxDnsTestOk':'kxDnsTestFail'):'')+'</p>'+
   '<div class="kx-privacy-actions">'+link('dns-test','kxDnsTest')+'</div>'+
   '<h4 class="kx-sub">'+tr('kxDnsExceptions')+'</h4>'+
   '<p class="kx-note" dir="ltr">'+info.exceptions.map(value=>esc(value)).join(' · ')+'</p>'+note('kxDnsExceptionsNote');
  const enabled=body.querySelector('[data-kx-dns-enabled]');
  enabled?.addEventListener('change',()=>{void saveDns({enabled:enabled.checked})});
  for(const choice of body.querySelectorAll('[data-kx-dns-provider]'))choice.addEventListener('click',()=>{
   const provider=choice.getAttribute('data-kx-dns-provider');
   if(provider==='custom'){dnsCustomOpen=true;drawDns();body.querySelector('[data-kx-dns-template]')?.focus();return}
   dnsCustomOpen=false;void saveDns({provider});
  });
  const template=body.querySelector('[data-kx-dns-template]');
  template?.addEventListener('change',()=>{void saveDns({provider:'custom',customTemplate:template.value})});
  queueDependents();
 }
 async function saveDns(patch){
  let result=null;
  try{result=await api.dnsSet(patch)}catch{result=null}
  if(result?.error==='invalid-template')h.notify('kxDnsInvalidTemplate');
  else if(!result?.ok)h.notify('kxOperationFailed');
  else if(result.changed)h.notify('kxSettingSaved');
  await loadDns();
 }
 // The test changes the result line in place: no «loading» redraw of the card (that collapsed it to one line and back),
 // and the button stays where it is, focused, marked busy while the question is out.
 async function testDns(){
  if(dnsTesting)return;dnsTesting=true;
  const parts=()=>{const body=$('kxDns');return {line:body?.querySelector('[data-kx-dns-result]'),button:body?.querySelector('[data-kx-action="dns-test"]')}};
  {const {line,button}=parts();if(line)line.textContent=tr('kxDnsTesting');if(button){button.setAttribute('aria-busy','true');button.setAttribute('aria-disabled','true')}}
  try{await api.dnsTest()}catch{}
  let next=null;try{next=await api.dnsState()}catch{}
  dnsTesting=false;
  const before=JSON.stringify({...(dnsInfo||{}),lastTest:null}),after=next?JSON.stringify({...next,lastTest:null}):before;
  if(next)dnsInfo=next;
  // anything else that changed with the test (the status, an error) redraws the card; the result alone does not
  if(after!==before){drawDns();return}
  const {line,button}=parts(),test=dnsInfo?.lastTest;
  if(line)line.textContent=test?tr(test.ok?'kxDnsTestOk':'kxDnsTestFail'):'';
  if(button){button.removeAttribute('aria-busy');button.removeAttribute('aria-disabled')}
 }
 function loadTimingsHTML(loads){
  const metric=(label,value,cls='')=>'<div class="kx-metric'+cls+'"><span>'+label+'</span><strong dir="auto">'+esc(value)+'</strong></div>';
  if(!loads||!loads.count)return note('kxLoadNone');
  const sec=ms=>unit('unitSeconds',(ms/1000).toFixed(2));
  // 0.9.84: the slowest sites are short rows in two columns (kx-perf-compact), the figures above them tiles.
  return metric(tr('kxLoadCount'),loads.count)+metric(tr('kxLoadMedian'),sec(loads.medianMs))+
   (loads.last?metric(tr('kxLoadLast')+' · <bdi dir="ltr">'+esc(loads.last.host)+'</bdi>',sec(loads.last.ms),' kx-metric-wide'):'')+
   (loads.slowest.length?note('kxLoadSlowest')+loads.slowest.map(s=>metric('<bdi dir="ltr">'+esc(s.host)+'</bdi>',sec(s.ms),' kx-metric-row')).join(''):'');
 }
