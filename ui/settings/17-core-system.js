  const feedSize=bytes=>{const mb=Number(bytes)/1048576;return Number.isFinite(mb)&&mb>0?unit('unitMB',mb.toFixed(1)):''};
  function feedErrorKey(code){
   const value=String(code||'');
   if(value==='update-feed-url')return 'kxUpdateErrorUrl';
   if(value==='update-feed-signature'||value==='update-feed-key')return 'kxUpdateErrorSignature';
   if(value==='update-feed-hash')return 'kxUpdateErrorHash';
   return 'kxUpdateError';
  }
  function feedMarkup(feed){
   if(!feed)return note('kxSystemNotAvailable');
   const button=(action,key)=>'<button type="button" data-kx-action="'+action+'">'+tr(key)+'</button>';
   const phase=String(feed.phase||'idle'),available=feed.available||null,version=available?esc(available.version):'';
   let status;
   if(feed.safeMode)status=tr('kxUpdateSafe');
   else if(phase==='checking')status=tr('kxUpdateChecking');
   else if(phase==='downloading')status=esc(t('kxUpdateDownloading').replace('{v}',version))+' · '+Math.max(0,Math.min(100,Math.round(Number(feed.progress)||0)))+'%';
   else if(phase==='ready')status=esc(t('kxUpdateReady').replace('{v}',version));
   else if(phase==='available')status=esc(t('kxUpdateAvailable').replace('{v}',version));
   else if(phase==='error'&&String(feed.error||'')==='update-feed-older')status=tr('kxUpdateLatest');
   else if(phase==='error')status=tr(feedErrorKey(feed.error));
   else status=tr('kxUpdateIdle');
   const canCheck=!feed.safeMode&&phase!=='downloading'&&feed.canCheck!==false;
   const canDownload=!feed.safeMode&&!!available&&(phase==='available'||feed.canDownload===true)&&phase!=='downloading';
   const canInstall=!feed.safeMode&&(phase==='ready'||feed.canInstall===true);
   const actions=(canDownload?button('update-feed-download','kxUpdateDownload'):'')+
    (phase==='downloading'?button('update-feed-show','kxUpdateShowProgress')+button('update-feed-cancel','kxUpdateCancel'):'')+
    (canInstall?button('update-feed-install','kxUpdateInstall'):'')+
    (canCheck?button('update-feed-check','kxUpdateCheck'):'');
   return note('kxUpdateFeedNote')+
    (feed.safeMode?'':toggle('autoUpdate','kxUpdateAuto',feed.auto!==false)+note('kxUpdateAutoNote'))+
    '<div class="kx-metric"><span>'+tr('kxSystemVersion')+'</span><strong dir="ltr">'+esc(feed.current||'')+'</strong></div>'+
    '<div class="kx-metric"><span>'+tr('kxUpdateChannel')+'</span><strong dir="ltr">'+esc(feed.channel||'stable')+'</strong></div>'+
    (available?'<div class="kx-metric"><span>'+tr('kxUpdateSize')+'</span><strong dir="auto">'+esc(feedSize(available.size))+'</strong></div>':'')+
    '<p class="kx-note" role="status">'+status+'</p>'+
    (available&&available.notes?'<p class="kx-note">'+esc(String(available.notes).slice(0,600))+'</p>':'')+
    // No empty row: it showed as a blank tinted box under the pointer while a check was running.
    (actions?'<div class="kx-folder-row">'+actions+'</div>':'');
  }
  if(typeof api.onUpdateFeedState==='function'){
   api.onUpdateFeedState(state=>{const target=$('kxUpdateFeedStatus');if(target&&target.isConnected)target.innerHTML=feedMarkup(state)});
  }
  // Opening the Updates card checks at once, as Chrome's About page does, and downloads what it finds while the
  // automatic download is on. At most once a minute; errors stay in the card's status line, with no notice.
  let lastUpdateAutoCheck=0;
  async function loadUpdateInfo(options){
   const feedTarget=$('kxUpdateFeedStatus');
   if(!feedTarget)return;
   let feed=null;
   try{feed=await api.updateFeedState()}catch{}
   if(feedTarget.isConnected)feedTarget.innerHTML=feedMarkup(feed);
   const phase=String(feed?.phase||'idle');
   if(!options?.auto||!feed||feed.safeMode||feed.canCheck===false||!['idle','error','available'].includes(phase)||Date.now()-lastUpdateAutoCheck<60000)return;
   lastUpdateAutoCheck=Date.now();
   try{
    const found=phase==='available'?{ok:true}:await api.updateFeedCheck({userInitiated:true});
    if(found?.ok&&feed.auto!==false)await api.updateFeedDownload({userInitiated:true});
   }catch{}
  }
 async function loadSystemInfo(){
  const target=$('kxSystemMetrics')||$('kxPerformanceMetrics');
  if(!target)return;
  try{
   const info=await api.systemInfo();
   if(!target.isConnected)return;
   // The performance card sits on Downloads now, so the target itself decides the metrics, not the section id.
   const perf=target.id==='kxPerformanceMetrics'||section==='performance';
   const fields=perf?
    [['kxPerfMemory',unit('unitMB',info.memoryMB)],['kxPerfProcesses',info.processCount]]:
    [['kxSystemVersion',info.version],['kxSystemPlatform',info.platform],
     ['kxSystemArchitecture',info.arch],['kxSystemProcessors',info.logicalProcessors],
     ['kxPerfMemory',unit('unitMB',info.memoryMB)]];
   target.innerHTML=fields.map(([label,value])=>
    '<div class="kx-metric"><span>'+tr(label)+'</span><strong dir="auto">'+esc(value)+'</strong></div>').join('');
   target.classList.toggle('kx-perf-compact',perf);
   if(perf)target.insertAdjacentHTML('beforeend',loadTimingsHTML(info.loads));
  }catch{if(target.isConnected)target.textContent=t('kxSystemNotAvailable')}
 }
