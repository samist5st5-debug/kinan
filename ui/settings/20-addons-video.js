 const VIDEO_CATEGORY_LABELS={
  sponsor:'videoSkipSponsor',intro:'videoSkipIntro',outro:'videoSkipOutro',
  selfpromo:'videoSkipSelfpromo',interaction:'videoSkipInteraction',preview:'videoSkipPreview',
  hook:'videoSkipHook',filler:'videoSkipFiller',music_offtopic:'videoSkipMusic',poi_highlight:'videoSkipHighlight'
 };
 const VIDEO_MODE_OPTIONS=[['auto','videoSkipAutomatic'],['manual','videoSkipManual'],['marker','videoSkipMarker'],['off','videoSkipOff']];
 function drawExtensions(){
  const target=$('kxExtensionList');if(!target)return;
  // (status, not note: the page's own note() draws the cards' descriptions below; shadowing it left «undefined» there)
  const status=key=>{target.innerHTML='<p class="kx-note">'+tr(key)+'</p>'};
  if(extBusy){status('kxExtLoading');return}
  if(extError){status('videoSkipError');return}
  const cfg=videoConfig;
  if(!cfg){status('kxExtLoading');return}
  const bool=(field,key,checked,owns)=>'<label class="kx-toggle"><span>'+tr(key)+'</span><input type="checkbox" role="switch" data-kx-video-bool="'+field+'" '+(checked?'checked':'')+(owns?controls(owns):'')+'></label>';
  const select=([category,label])=>'<label class="kx-select"><span>'+tr(label)+'</span><select data-kx-video-mode="'+category+'">'+VIDEO_MODE_OPTIONS.map(([value,key])=>'<option value="'+value+'"'+(cfg.modes?.[category]===value?' selected':'')+'>'+tr(key)+'</option>').join('')+'</select></label>';
  const toolbarVisible=ensure().toolbarItems.includes('videoSkip');
  const iconToggle='<label class="kx-toggle"><span>'+tr('videoSkipIcon')+'</span><input type="checkbox" role="switch" data-kx-video-icon '+(toolbarVisible?'checked':'')+'></label>';
  if(extAdvanced==='video'){
   // The video-skip «Advanced settings» page: the ten segment kinds, notifications, excluded channels and statistics.
   target.innerHTML=advPage('video-adv','<div class="kx-internal-addon">'+
    '<h4 class="kx-sub">'+tr('videoSkipMode')+'</h4>'+Object.entries(VIDEO_CATEGORY_LABELS).map(select).join('')+
    '<h4 class="kx-sub">'+tr('videoSkipNotifySection')+'</h4>'+bool('notify','videoSkipNotifications',cfg.notify)+bool('markers','videoSkipMarkers',cfg.markers)+
     '<label class="kx-select"><span>'+tr('videoSkipNotifyDuration')+'</span><select data-kx-video-duration>'+[2,4,6,8].map(n=>'<option value="'+n+'"'+(cfg.notificationSeconds===n?' selected':'')+'>'+(n===2?tr('videoSkipSeconds2'):unit('videoSkipSecondsN',n))+'</option>').join('')+'</select></label>'+
    '<h4 class="kx-sub">'+tr('videoSkipExclusions')+'</h4>'+'<form id="kxVideoChannelForm" class="editrow"><input name="channel" dir="ltr" pattern="UC[A-Za-z0-9_-]{22}" maxlength="24" required placeholder="'+tr('videoSkipChannelId')+'" aria-label="'+tr('videoSkipChannelId')+'"><button type="submit">'+tr('videoSkipAddChannel')+'</button></form>'+
     cfg.excludedChannels.map(id=>'<div class="kx-vpn-row"><span dir="ltr">'+esc(id)+'</span><button type="button" data-kx-video-channel-remove="'+esc(id)+'">'+tr('videoSkipRemoveChannel')+'</button></div>').join('')+
     '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-video-action="clearExclusions">'+tr('videoSkipClearExclusions')+'</button></div>'+
    '<h4 class="kx-sub">'+tr('videoSkipStats')+'</h4>'+'<div class="kx-stat"><span>'+tr('videoSkipSavedSegments')+'</span><strong data-kx-video-stat="segments">'+Number(cfg.stats?.segments||0)+'</strong></div>'+
     '<div class="kx-stat"><span>'+tr('videoSkipSavedSeconds')+'</span><strong data-kx-video-stat="seconds">'+Number(cfg.stats?.seconds||0)+'</strong></div>'+
     '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-video-action="clearStats">'+tr('videoSkipClearStats')+'</button>'+
     '<button type="button" class="kx-action" data-kx-video-action="reset">'+tr('videoSkipReset')+'</button></div>'+
    '</div>');
  }else{
   // The video-skip card keeps only the essentials; the rest is on its «Advanced settings» page.
   const segments=Number(cfg.stats?.segments||0);
   target.innerHTML=addonCard('video','videoSkipTitle','<div class="kx-internal-addon">'+iconToggle+'</div>'+advRow('video'),{
     chip:segments?'<span class="kx-card-chip'+(cfg.enabled?' on':'')+'">'+esc(t('kxChipSkips').replace('{n}',segments.toLocaleString()))+'</span>':'',
     sw:'<label class="kx-toggle"><span class="kx-visually-hidden">'+tr('videoSkipEnabled')+'</span><input type="checkbox" role="switch" data-kx-video-bool="enabled" '+(cfg.enabled?'checked':'')+'></label>',
     off:!cfg.enabled});
   paintVideoOff();
  }
  if(getBrowser().private){
    target.insertAdjacentHTML('afterbegin',note('videoSkipPrivate'));
    target.querySelectorAll('input,select,button:not(.kx-group-toggle)').forEach(node=>{node.disabled=true});
  }
  // These cards are drawn after the page-level foldGroups(section) has run, so fold them here with the ad blocker,
  // folded by default like every other page; each card keeps its open state by its own id across redraws.
  foldGroups('extensions',[$('kxAdBlockActions')?.closest('section.kx-group'),...target.children]);
 }
 // A switched-off video skip fades its options and disables them (the main switch in the heading stays usable).
 function paintVideoOff(){
  const card=document.querySelector('#kxExtensionList section[data-kx-addon="video"]');if(!card||!videoConfig)return;
  const off=!videoConfig.enabled;card.classList.toggle('kx-card-off',off);
  if(getBrowser().private)return;
  card.querySelectorAll(':scope>:not(h3) :is(input,select,button),:scope>.kx-adv-row').forEach(node=>{node.disabled=off});
 }
 async function loadExtensions(){
  const generation=++extGeneration;extBusy=true;extError='';drawExtensions();
  try{
   const [config,current]=await Promise.all([api.videoSkipSettings(),api.videoSkipCurrent()]);
   if(generation!==extGeneration)return;
   videoConfig=config;videoCurrent=current;
  }catch{if(generation!==extGeneration)return;extError='failed'}
  finally{if(generation===extGeneration){extBusy=false;drawExtensions()}}
 }
 let videoSettingsQueue=Promise.resolve(),videoMutationVersion=0;
 function patchVideoControls(){
  const target=$('kxExtensionList');if(!target||!videoConfig)return;
  for(const node of target.querySelectorAll('[data-kx-video-bool]'))node.checked=!!videoConfig[node.dataset.kxVideoBool];
  for(const node of target.querySelectorAll('[data-kx-video-mode]'))node.value=videoConfig.modes[node.dataset.kxVideoMode];
  const duration=target.querySelector('[data-kx-video-duration]');if(duration)duration.value=String(videoConfig.notificationSeconds);
  for(const node of target.querySelectorAll('[data-kx-video-stat]'))node.textContent=String(videoConfig.stats?.[node.dataset.kxVideoStat]||0);
  paintVideoOff();
 }
 function redrawVideoSettingsInPlace(){
  const page=$('settingsView'),top=page.scrollTop,active=document.activeElement;
  const attrs=active?.getAttributeNames?.().filter(name=>name.startsWith('data-kx-video-')).map(name=>[name,active.getAttribute(name)])||[];
  drawExtensions();
  for(const [name,value] of attrs){const found=[...page.querySelectorAll('['+name+']')].find(node=>node.getAttribute(name)===value);if(found){found.focus({preventScroll:true});break}}
  page.scrollTop=top;
 }
 function updateVideoSettings(patch){
  const version=++videoMutationVersion;
  videoSettingsQueue=videoSettingsQueue.catch(()=>{}).then(async()=>{
   try{
    const result=await api.videoSkipSet(patch);
    if(!result?.ok)throw Error('not-saved');
    if(version!==videoMutationVersion)return;
    videoConfig=result.settings;
    if(patch.reset||patch.excludeChannel||patch.includeChannel||patch.clearExclusions)redrawVideoSettingsInPlace();
    else patchVideoControls();
    h.refreshBrowser();
    h.notify('kxSettingSaved');
   }catch{h.notify('videoSkipError');if(version===videoMutationVersion)void loadExtensions()}
  });
  return videoSettingsQueue;
 }
