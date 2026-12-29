'use strict';
// Screenshot and page recording popover and record bar (moved verbatim from ui/app-events.js; same global scope, loads right after it).
$('screenshotToolbar').onclick=()=>void openScreenshotPopover();
let captureMode='visible',captureDelay=0,activeRecording=null;
// «بعد اللقطة» lives in the profile (capture-prefs / capture-prefs-set); the chosen shape is this window's own
// choice and starts at «image», so nothing about the old capture changes until someone asks for a PDF.
let captureAfter='both',privateCaptureAfter='copy',captureFormat='png';
const currentCaptureAfter=()=>browser.private?privateCaptureAfter:captureAfter;
let captureRevision=0,capturePending=false;
function closeScreenshotPopover(){
  const panel=$('screenshotPopover');if(!panel||panel.hidden)return;
  panel.hidden=true;$('screenshotToolbar')?.setAttribute('aria-expanded','false');overlay();
}
function drawScreenshotPopover(){
  const panel=$('screenshotPopover');if(!panel||panel.hidden)return;
  const modes=[['visible','screenshotModeVisible','screenshot'],['full','screenshotModeFull','fullscreen'],['region','screenshotModeRegion','crop'],['video','screenshotModeVideo','video-camera']];
  const tip=key=>' data-k-tip="'+esc(t(key))+'"';
  const named=key=>tip(key)+' aria-label="'+esc(t(key))+'"';
  const ki=name=>KinanIcons.svg(name);
  // Each choice: value, its full name (tip and accessible label), what the segment shows.
  const delays=[[0,'screenshotDelayNone',esc(t('screenshotDelayShortNone'))],[3,'screenshotDelay3','3'],[5,'screenshotDelay5','5'],[10,'screenshotDelay10','10']];
  const afters=[['copy','screenshotAfterCopy',ki('copy')],['save','screenshotAfterSave',ki('save')],['both','screenshotAfterBoth',ki('copy')+ki('save')]];
  // PNG first (the default, and the only one the clipboard ever receives). The two PDF shapes: «page» keeps text
  // selectable (the text mark), «image» looks exactly like the screen (the camera mark).
  const formats=[['png','screenshotFormatPng','PNG'],['jpg','screenshotFormatJpg','JPG'],['webp','screenshotFormatWebp','WebP'],
    ['page-pdf','screenshotFormatPagePdf',ki('text-tool')+'PDF'],['image-pdf','screenshotFormatImagePdf',ki('screenshot')+'PDF']];
  // One row per option: its icon carries the name as a tip, every choice sits side by side in KINAN's segmented strip.
  const row=(icon,key,name,choices)=>'<div class="capture-row" data-capture-row="'+name+'"><span class="capture-row-icon"'+tip(key)+' aria-hidden="true">'+ki(icon)+'</span>'+
    '<div class="kx-choices kx-seg reader-seg" role="radiogroup" aria-label="'+esc(t(key))+'">'+choices.map(([value,label,face])=>
      '<button type="button" role="radio" data-capture-choice="'+name+'" data-value="'+value+'"'+named(label)+'><span dir="ltr" class="capture-face">'+face+'</span></button>').join('')+'</div></div>';
  panel.innerHTML='<div class="chrome-popover-heading"><strong>'+KinanIcons.svg('screenshot')+esc(t('screenshotTitle'))+'</strong>'+
    '<button type="button" data-capture-close'+named('close')+'>'+KinanIcons.svg('close')+'</button></div>'+
    '<div class="site-info-body">'+
    '<div class="capture-mode-row" role="radiogroup" aria-label="'+esc(t('screenshotTitle'))+'">'+modes.map(([value,key,icon])=>
      '<label'+tip(key)+'><input type="radio" name="captureMode" value="'+value+'" aria-label="'+esc(t(key))+'" '+(captureMode===value?'checked':'')+'><span aria-hidden="true">'+KinanIcons.svg(icon)+'</span></label>').join('')+'</div>'+
    row('clock','screenshotDelayTitle','delay',delays)+
    row('check-circle','screenshotAfter','after',afters)+
    row('file','screenshotFormat','format',formats)+
    '<div class="capture-go-row k-ib-row">'+
    '<button type="button" class="k-ib is-primary capture-go-button" data-capture-go></button>'+
    (browser.private?'':'<button type="button" class="k-ib capture-go-end" data-capture-history'+named('screenshotHistory')+'>'+ki('history')+'</button>')+
    (browser.private?'':'<button type="button" class="k-ib" data-capture-folder'+named('screenshotOpenFolder')+'>'+ki('folder')+'</button>')+'</div></div>';
  for(const name of ['delay','after','format'])paintCaptureRow(name);
  syncScreenshotMode();
  if(browser.private)return;
  const revision=captureRevision;
  api.capturePrefs?.().then(prefs=>{
    if(revision!==captureRevision||capturePending)return;
    // The folder's path is the folder button's tip, not a long cut-off line of its own.
    const folder=panel.querySelector('[data-capture-folder]');
    if(folder&&prefs?.folder)folder.dataset.kTip=t('screenshotOpenFolder')+' ⁦'+prefs.folder+'⁩';
    if(['copy','save','both'].includes(prefs?.after)){captureAfter=prefs.after;paintCaptureRow('after')}
  }).catch(()=>{});
}
const captureChoice=name=>String(name==='delay'?captureDelay:name==='after'?currentCaptureAfter():captureFormat);
// One radio of each row is checked and is the row's single stop for the Tab key; the arrows move inside it.
function paintCaptureRow(name){
  for(const button of $('screenshotPopover').querySelectorAll('[data-capture-choice="'+name+'"]')){
    const on=button.dataset.value===captureChoice(name);
    button.classList.toggle('selected',on);button.setAttribute('aria-checked',String(on));button.tabIndex=on?0:-1;
  }
}
function chooseCapture(name,value){
  if(name==='delay')captureDelay=Number(value)||0;
  else if(name==='format')captureFormat=value;
  else if(['copy','save','both'].includes(value)){
    if(browser.private){privateCaptureAfter=value;paintCaptureRow(name);return}
    if(capturePending||value===captureAfter)return;
    capturePending=true;captureRevision++;
    Promise.resolve().then(()=>api.capturePrefsSet({after:value})).then(result=>{
      if(!result?.ok)throw Error('not-saved');
      captureAfter=value;notice('kxSettingSaved');
    }).catch(()=>notice('kxOperationFailed')).finally(()=>{
      captureRevision++;capturePending=false;paintCaptureRow('after');
    });
  }
  paintCaptureRow(name);
}
// Switching the capture type changes only what differs. Rebuilding the popover made it blink and jump: the format row
// keeps its place, disabled for a video.
function syncScreenshotMode(){
  const panel=$('screenshotPopover'),video=captureMode==='video';
  const go=panel.querySelector('[data-capture-go]');
  if(!go)return;
  panel.querySelector('[data-capture-row="format"]').classList.toggle('is-off',video);
  for(const button of panel.querySelectorAll('[data-capture-choice="format"]'))button.disabled=video;
  const key=video?'screenshotStartRecording':'screenshotGo';
  go.dataset.kTip=t(key);go.setAttribute('aria-label',t(key));KinanMotion.morph(go,video?'play':'screenshot');
}
async function openScreenshotPopover(requestedMode){
  const panel=$('screenshotPopover');if(!panel)return;
  if(requestedMode==='video')captureMode='video';
  else if(!panel.hidden)return closeScreenshotPopover();
  // A picker still waiting in the page would sit frozen under this popover.
  void api.captureSelectRegion?.({cancel:true})?.catch?.(()=>{});
  closeDownloadsPopover();closeSiteInfo();closeBlockReport();closeVideoSkipPopover();closeReaderSettings();closeNotePanel();closeToolbarMore();closeTabOverflow();hideMenu();closeTabContext();closeHistoryRowMenu();
  panel.hidden=false;panel.setAttribute('aria-label',t('screenshotTitle'));
  $('screenshotToolbar')?.setAttribute('aria-expanded','true');
  drawScreenshotPopover();
  placeScreenshotPopover();overlay();
}
// Also used by the views drawn inside this popover (recent screenshots, text read from one: ui/capture-toast.js).
function placeScreenshotPopover(){
  // The button may be hidden or tucked into the extensions launcher (1px, off the bar): hang from what is on the bar,
  // or the popover lands on the tab strip.
  const anchor=['screenshotToolbar','addons','toolbarMore'].map($).find(node=>node&&!node.hidden&&!node.classList.contains('in-launcher')&&node.getBoundingClientRect().width>8);
  positionChromePopover($('screenshotPopover'),anchor,320);
}
$('screenshotPopover').addEventListener('change',event=>{
  if(event.target.name==='captureMode'){captureMode=event.target.value;syncScreenshotMode()}
});
$('screenshotPopover').addEventListener('keydown',event=>{
  const button=event.target.closest?.('[data-capture-choice]'),step={ArrowRight:1,ArrowLeft:-1,ArrowDown:1,ArrowUp:-1}[event.key];
  if(!button||!step)return;
  event.preventDefault();
  const all=[...button.parentElement.children],mirrored=document.documentElement.dir==='rtl'&&/Left|Right/.test(event.key);
  const next=all[(all.indexOf(button)+(mirrored?-step:step)+all.length)%all.length];
  chooseCapture(next.dataset.captureChoice,next.dataset.value);next.focus();
});
$('screenshotPopover').addEventListener('click',async event=>{
  const choice=event.target.closest('[data-capture-choice]');
  if(choice){chooseCapture(choice.dataset.captureChoice,choice.dataset.value);return}
  if(event.target.closest('[data-capture-close]')){closeScreenshotPopover();return}
  // stopPropagation: these redraw the popover, and the clicked button would then look like a click outside it.
  if(event.target.closest('[data-capture-history]')){event.stopPropagation();void KinanCaptureToast.openHistory();return}
  if(event.target.closest('[data-capture-back]')){event.stopPropagation();drawScreenshotPopover();placeScreenshotPopover();return}
  if(event.target.closest('[data-capture-folder]')){void api.captureFolderOpen?.();return}
  if(event.target.closest('[data-capture-go]')){
    const mode=captureMode,delay=captureDelay;closeScreenshotPopover();
    // The wait is not done here: the main process shows a real countdown inside the page, because the
    // shell is drawn behind the page while browsing and anything it draws over a live page is invisible.
    if(mode==='video'){void startPageRecording(delay);return}
    void runScreenshot(mode,delay);
  }
});
function screenshotErrorKey(result){
  const error=result?.error;
  if(error==='too-large')return 'screenshotTooLarge';
  if(error==='private')return 'screenshotPrivatePdfSave';
  if(error==='pdf-timeout')return 'screenshotPdfTimeout';
  if(error==='pdf-too-large')return 'screenshotPdfTooLarge';
  if(error==='pdf-failed')return 'screenshotPdfFailed';
  if(error==='copy-failed')return 'screenshotCopyFailed';
  return 'screenshotFailed';
}
async function runScreenshot(mode,delay){
  try{
    // The last capture's card raises the shell above the page: over the picker it would take the drag.
    if(typeof KinanCaptureToast!=='undefined')KinanCaptureToast.hide();
    closeDownloadsPopover();
    const format=captureFormat==='page-pdf'||captureFormat==='image-pdf'?'pdf':'image';
    const after=currentCaptureAfter(),saveToDisk=browser.private&&after!=='copy';
    if(browser.private&&format==='pdf'&&!saveToDisk){captureNotice('screenshotPrivatePdfSave');return}
    let rect=null;
    if(mode==='region'){
      rect=await api.captureSelectRegion?.({delay,hint:t('screenshotRegionHint')});
      if(!rect)return;
      if(rect.error){captureNotice('screenshotFailed');return}
      delay=0; // already waited, before the page was frozen
    }
    // «Page PDF» is only a page when the whole page is the subject; any other capture becomes an image PDF that
    // looks exactly like the screen (capture-ipc.js decides the same way).
    const encoding=['png','jpg','webp'].includes(captureFormat)?captureFormat:'png';
    const pdfKind=captureFormat==='page-pdf'&&mode==='full'?'page':'image';
    const result=await api.captureScreenshot?.({mode,rect,delay,format,pdfKind,encoding,after,saveToDisk});
    if(result?.ok){
      if(typeof KinanCaptureToast!=='undefined')KinanCaptureToast.show({...result,private:!!browser.private});
      else notice(result.copied?'screenshotToastCopied':result.saved?'screenshotToastSaved':'screenshotFailed');
      return;
    }
    if(result?.error!=='cancelled')captureNotice(screenshotErrorKey(result));
  }catch{captureNotice('screenshotFailed')}
}
// A plain notice is drawn in the shell, under a live page: the capture card rises above it.
function captureNotice(key){
  if(typeof KinanCaptureToast!=='undefined')KinanCaptureToast.show({messageKey:key});else notice(key);
}
function formatElapsed(ms){const total=Math.max(0,Math.floor(ms/1000)),m=Math.floor(total/60),s=total%60;return String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')}
function drawRecordBar(){
  const bar=$('captureRecordBar');if(!bar)return;
  // title= as well as aria-label: the bar is icons only, so the name shows on hover.
  bar.innerHTML='<span class="capture-dot" aria-hidden="true"></span><time>00:00</time>'+
    '<button type="button" data-capture-pause title="'+esc(t('screenshotPause'))+'" aria-label="'+esc(t('screenshotPause'))+'">'+KinanIcons.svg('pause')+'</button>'+
    '<button type="button" data-capture-finish title="'+esc(t('screenshotFinish'))+'" aria-label="'+esc(t('screenshotFinish'))+'">'+KinanIcons.svg('check-circle')+'</button>'+
    '<button type="button" data-capture-cancel title="'+esc(t('screenshotCancel'))+'" aria-label="'+esc(t('screenshotCancel'))+'">'+KinanIcons.svg('close')+'</button>';
}
async function startPageRecording(delay){
  if(activeRecording)return;
  try{
    const start=await api.captureRecordStart?.({delay});
    if(start?.error==='cancelled')return;
    if(!start?.ok)throw Error('start');
    // While recording main moves the page 40px down (view-layout.js topReserve) for the recorder's bar: the shell paints
    // that strip in the bars' own layers (body.capture-recording::before), never the window's background (Sami 2026-12-13).
    document.body.classList.add('capture-recording');
    const dpr=window.devicePixelRatio||1;
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:start.sourceId}}});
    const video=document.createElement('video');video.muted=true;video.srcObject=stream;await video.play();
    await new Promise(resolve=>{if(video.readyState>=2)resolve();else video.onloadedmetadata=resolve});
    const sx=Math.round(start.bounds.x*dpr),sy=Math.round(start.bounds.y*dpr),sw=Math.round(start.bounds.width*dpr),sh=Math.round(start.bounds.height*dpr);
    const canvas=document.createElement('canvas');canvas.width=sw;canvas.height=sh;
    const ctx=canvas.getContext('2d');
    const canvasStream=canvas.captureStream(30);
    const mime=MediaRecorder.isTypeSupported('video/webm;codecs=vp9')?'video/webm;codecs=vp9':'video/webm';
    const recorder=new MediaRecorder(canvasStream,{mimeType:mime});
    const chunks=[];recorder.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data)};
    activeRecording={stream,video,canvas,ctx,recorder,paused:false,startedAt:Date.now(),pausedMs:0,pauseStartedAt:0,raf:0,timer:0};
    const draw=()=>{if(!activeRecording)return;if(!activeRecording.paused)try{ctx.drawImage(video,sx,sy,sw,sh,0,0,sw,sh)}catch{}activeRecording.raf=requestAnimationFrame(draw)};
    draw();
    recorder.onstop=async()=>{
      for(const track of stream.getTracks())track.stop();
      const blob=new Blob(chunks,{type:mime});
      const buffer=await blob.arrayBuffer();
      const result=await api.captureRecordSave?.({buffer});
      captureNotice(result?.ok?'screenshotSaved':'screenshotFailed');
    };
    recorder.start();
    $('captureRecordBar').hidden=false;drawRecordBar();
    activeRecording.timer=setInterval(()=>{
      const el=$('captureRecordBar').querySelector('time');if(!el)return;
      const elapsed=Date.now()-activeRecording.startedAt-activeRecording.pausedMs-(activeRecording.paused?Date.now()-activeRecording.pauseStartedAt:0);
      el.textContent=formatElapsed(elapsed);
    },500);
  }catch{captureNotice('screenshotFailed');void api.captureRecordCancel?.();activeRecording=null;document.body.classList.remove('capture-recording')}
}
function endPageRecording(save){
  if(!activeRecording)return;
  const rec=activeRecording;activeRecording=null;
  clearInterval(rec.timer);cancelAnimationFrame(rec.raf);
  $('captureRecordBar').hidden=true;document.body.classList.remove('capture-recording');
  if(save)rec.recorder.stop();
  else{for(const track of rec.stream.getTracks())track.stop();void api.captureRecordCancel?.()}
}
$('captureRecordBar').addEventListener('click',event=>{
  if(event.target.closest('[data-capture-pause]')&&activeRecording){
    const rec=activeRecording,button=event.target.closest('[data-capture-pause]');
    if(rec.paused){rec.pausedMs+=Date.now()-rec.pauseStartedAt;rec.paused=false;rec.recorder.resume()}
    else{rec.paused=true;rec.pauseStartedAt=Date.now();rec.recorder.pause()}
    KinanMotion.morph(button,rec.paused?'play':'pause');
    const label=t(rec.paused?'screenshotResume':'screenshotPause');
    button.setAttribute('aria-label',label);button.setAttribute('title',label);
    $('captureRecordBar').dataset.paused=String(rec.paused);
    return;
  }
  if(event.target.closest('[data-capture-finish]')){endPageRecording(true);return}
  if(event.target.closest('[data-capture-cancel]')){endPageRecording(false)}
});
