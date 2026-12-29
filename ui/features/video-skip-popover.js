'use strict';
// Video skip (SponsorBlock) toolbar button and popover (moved verbatim from ui/app-events.js; same global scope, loads right after it).
$('videoSkip').onclick=()=>void openVideoSkipPopover();

const videoSkipStatusKey=status=>({loading:'videoSkipLoading',ready:'videoSkipReady',empty:'videoSkipEmpty',error:'videoSkipNetworkError',disabled:'videoSkipDisabled',paused:'videoSkipPaused',excluded:'videoSkipExcluded',unsupported:'videoSkipNoVideo'}[status]||'videoSkipNoVideo');
function paintVideoSkipToolbar(state){
  const button=$('videoSkip');if(!button)return;
  button.classList.toggle('is-active',!!state.settings?.enabled);
  button.classList.toggle('is-warning',state.status==='error');
  button.setAttribute('aria-pressed',String(!!state.settings?.enabled));
  button.title=t('videoSkipTitle')+' · '+t(videoSkipStatusKey(state.status));
  button.setAttribute('aria-label',button.title);
}
function closeVideoSkipPopover(){
  const panel=$('videoSkipPopover');if(!panel||panel.hidden)return;
  panel.hidden=true;$('videoSkip')?.setAttribute('aria-expanded','false');overlay();
}
function drawVideoSkipPopover(state){
  const panel=$('videoSkipPopover');if(!panel||panel.hidden)return;
  const cfg=state.settings||{},items=state.segments||[],enabled=cfg.enabled!==false,scroll=panel.scrollTop;
  if(panel.dataset.videoLocale!==locale||!panel.querySelector('[data-video-skip-toggle]')){
    panel.innerHTML='<div class="chrome-popover-heading"><strong>'+KinanIcons.svg('video-skip')+esc(t('videoSkipTitle'))+'</strong>'+
      '<button type="button" data-video-skip-close aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button></div>'+
      '<div class="site-info-body"><label class="site-info-permission"><span>'+esc(t('videoSkipEnabled'))+'</span><input type="checkbox" role="switch" data-video-skip-toggle></label>'+
      '<div class="site-info-status" role="status"><div><b data-video-status></b><small data-video-count></small></div></div>'+
      '<div class="site-info-permission" data-video-duration><span>'+esc(t('videoSkipAvailableSeconds'))+'</span><b></b></div>'+
      '<button type="button" class="site-info-clear" data-video-skip-retry>'+KinanIcons.svg('reload')+'<span>'+esc(t('videoSkipRefresh'))+'</span></button>'+
      '<button type="button" class="site-info-clear" data-video-skip-pause>'+KinanIcons.svg('video-skip')+'<span></span></button>'+
      '<button type="button" class="site-info-clear" data-video-skip-channel>'+KinanIcons.svg('settings')+'<span></span></button>'+
      '<p class="site-info-note" data-video-private>'+esc(t('videoSkipPrivate'))+'</p><div class="video-skip-segments"></div>'+
      '<button type="button" class="site-info-clear" data-video-skip-settings>'+KinanIcons.svg('settings')+'<span>'+esc(t('videoSkipSettings'))+'</span></button></div>';
    panel.dataset.videoLocale=locale;delete panel.dataset.segmentShape;
  }
  const toggle=panel.querySelector('[data-video-skip-toggle]');toggle.checked=enabled;toggle.disabled=!!browser.private;
  panel.querySelector('[data-video-status]').textContent=t(videoSkipStatusKey(state.status));
  panel.querySelector('[data-video-count]').textContent=t('videoSkipSkipCount')+': '+items.length;
  const seconds=items.filter(x=>x.actionType!=='poi'&&cfg.modes?.[x.category]==='auto').reduce((sum,x)=>sum+x.segment[1]-x.segment[0],0);
  const duration=panel.querySelector('[data-video-duration]');duration.hidden=!state.supported;duration.querySelector('b').textContent=String(Math.round(seconds));
  const retry=panel.querySelector('[data-video-skip-retry]');retry.hidden=!state.supported;retry.disabled=state.status==='loading';
  const pause=panel.querySelector('[data-video-skip-pause]');pause.hidden=!state.supported||browser.private;pause.querySelector('span').textContent=t(state.paused?'videoSkipResumeVideo':'videoSkipPauseVideo');
  const channel=panel.querySelector('[data-video-skip-channel]');channel.hidden=!state.supported||!state.channelId||browser.private;
  channel.querySelector('span').textContent=t(cfg.excludedChannels?.includes(state.channelId)?'videoSkipIncludeCurrentChannel':'videoSkipExcludeCurrentChannel');
  panel.querySelector('[data-video-private]').hidden=!browser.private;
  const shape=JSON.stringify(items);
  if(panel.dataset.segmentShape!==shape){
    const labels=['videoSkipSponsor','videoSkipIntro','videoSkipOutro','videoSkipSelfpromo','videoSkipInteraction','videoSkipPreview','videoSkipHook','videoSkipFiller','videoSkipMusic','videoSkipHighlight'];
    const categories=['sponsor','intro','outro','selfpromo','interaction','preview','hook','filler','music_offtopic','poi_highlight'];
    panel.querySelector('.video-skip-segments').innerHTML=items.map(item=>{const key=item.UUID||item.category+':'+item.segment.join(':');return '<button type="button" class="site-info-clear" data-video-skip-jump="'+esc(key)+'"><span>'+esc(t(labels[categories.indexOf(item.category)]||'videoSkipSponsor'))+'</span><bdi>'+item.segment.map(n=>Math.floor(n/60)+':'+(n%60).toFixed(1).padStart(4,'0')).join(' – ')+'</bdi></button>'}).join('');
    panel.dataset.segmentShape=shape;
  }
  panel.scrollTop=scroll;
}
async function refreshVideoSkipState(options={}){
  const request=++videoSkipStateRequest,tabId=browser.activeId;
  try{
    const state=await api.videoSkipCurrent(options);
    if(request!==videoSkipStateRequest||tabId!==browser.activeId)return;
    videoSkipToolbarState=state;paintVideoSkipToolbar(state);drawVideoSkipPopover(state);
  }catch{if(!$('videoSkipPopover').hidden)$('videoSkipPopover').textContent=t('videoSkipError')}
}
async function openVideoSkipPopover(){
  const panel=$('videoSkipPopover');if(!panel)return;
  if(!panel.hidden)return closeVideoSkipPopover();
  closeDownloadsPopover();closeSiteInfo();closeBlockReport();closeReaderSettings();closeNotePanel();closeToolbarMore();closeTabOverflow();hideMenu();closeTabContext();closeScreenshotPopover();closeHistoryRowMenu();
  panel.hidden=false;panel.setAttribute('aria-label',t('videoSkipTitle'));
  const button=$('videoSkip'),anchor=button&&!button.hidden&&button.getClientRects().length?button:$('toolbarMore');
  button?.setAttribute('aria-expanded','true');positionChromePopover(panel,anchor,340);overlay();
  drawVideoSkipPopover(videoSkipToolbarState||{settings:{enabled:true},status:'loading',segments:[]});
  await refreshVideoSkipState();
}
api.onVideoSkipState?.(event=>{if(event?.tabId===browser.activeId)void refreshVideoSkipState()});
$('videoSkipPopover').addEventListener('click',async event=>{
  if(event.target.closest('[data-video-skip-close]')){closeVideoSkipPopover();return}
  if(event.target.closest('[data-video-skip-retry]')){void refreshVideoSkipState({refresh:true});return}
  const jump=event.target.closest('[data-video-skip-jump]');
  if(jump){try{if(!await api.videoSkipJump({key:jump.dataset.videoSkipJump}))throw Error('missing')}catch{notice('videoSkipError')}return}
  if(event.target.closest('[data-video-skip-pause]')||event.target.closest('[data-video-skip-channel]')){
    try{
      const info=await api.videoSkipCurrent();
      if(!info.supported||browser.private)return;
      const patch=event.target.closest('[data-video-skip-pause]')?
        {[info.paused?'enableVideo':'disableVideo']:info.videoId}:
        {[info.settings.excludedChannels.includes(info.channelId)?'includeChannel':'excludeChannel']:info.channelId};
      const result=await api.videoSkipSet(patch);
      if(!result.ok)throw Error('failed');
      void refreshVideoSkipState();void refresh();
    }catch{notice('videoSkipError')}
    return;
  }

  if(event.target.closest('[data-video-skip-settings]')){closeVideoSkipPopover();kex.openSettings('extensions')}
});
$('videoSkipPopover').addEventListener('change',async event=>{
  if(!event.target.matches('[data-video-skip-toggle]'))return;
  const enabled=event.target.checked;
  try{const r=await api.videoSkipSet({enabled});if(!r.ok)throw Error('failed');void refreshVideoSkipState();void refresh()}catch{notice('videoSkipError')}
});
