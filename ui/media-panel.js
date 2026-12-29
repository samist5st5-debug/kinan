/* Page media panel (لوحة وسائط الصفحة): the current page's images, videos and links in one popover,
   on top of the built-in media saving. Classic script: shares one global scope with the other app*.js
   files and must load in the order listed in index.html. Built with elements and text nodes only.
   QR codes are decoded on this device (vendor/qr/jsQR.js, loaded on first use); reverse image search
   sends only the image address, and only to the engine picked. */
(function(){
'use strict';
const panel=()=>$('mediaPanelPopover');
let state={tab:'images',data:null,loading:false,qrText:'',thumbs:new Map(),thumbQueue:[],thumbBusy:0};
const isWeb=url=>/^https?:\/\//i.test(String(url||''));
const hostOf=url=>{try{return new URL(url).hostname}catch{return ''}};
// The site a picture comes from, as a person reads it (owner 2026-12-12: «…om · 96×96» could not be read): without «www.»
// and without the server's own part (lh3.googleusercontent.com reads googleusercontent.com, cdn.example.com.sa reads
// example.com.sa); the full address is in the row's tip. A data: or blob: picture belongs to the page: its site.
const SECOND_LEVEL=new Set(['com','net','org','gov','edu','co','ac','sch','gob','nic','mil','or','ne','go','ltd','plc','med','info','biz']);
function siteParts(url){
 let host='';
 try{const u=new URL(url);host=u.protocol==='blob:'?new URL(u.pathname).hostname:/^https?:$/.test(u.protocol)?u.hostname:''}catch{}
 if(!host&&/^(data|blob):/i.test(String(url||'')))host=hostOf(state.data?.url);
 if(!host)return{host:'',site:''};
 const bare=host.replace(/^www\d*\./i,'');
 if(/^\[|^\d+(\.\d+){3}$/.test(bare)||!bare.includes('.'))return{host,site:bare};
 const labels=bare.split('.');
 const keep=labels.length>2&&labels.at(-1).length===2&&SECOND_LEVEL.has(labels.at(-2))?3:2;
 return{host,site:labels.slice(-keep).join('.')};
}
// The site on its own line, read left to right in both languages and cut at its end (never at its start), and under it
// the details (size, kind, length) on a line of their own, so neither pushes the other out of view.
function metaBlock(url,details){
 const meta=el('div','mp-meta');
 const{host,site}=siteParts(url);
 if(site){const line=el('p','mp-site',site);line.dir='ltr';meta.appendChild(line);meta.dataset.kTip=host}
 const rest=details.filter(Boolean).join(' · ');
 if(rest){const line=el('p','mp-detail',rest);line.dir='auto';meta.appendChild(line)}
 return meta;
}
const fileOf=url=>{try{return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop()||'')}catch{return ''}};
function el(tag,className,text){
 const node=document.createElement(tag);
 if(className)node.className=className;
 if(text!==undefined)node.textContent=text;
 return node;
}
function iconButton(icon,key,run,disabled){
 const button=el('button','k-ib');
 button.type='button';
 button.dataset.kTip=t(key);button.setAttribute('aria-label',t(key));
 if(disabled)button.disabled=true;
 const holder=el('span');holder.setAttribute('aria-hidden','true');
 holder.appendChild(KinanIcons.el(icon,{size:18}));
 button.appendChild(holder);
 button.addEventListener('click',event=>{event.stopPropagation();void run()});
 return button;
}
// Header buttons: the shared popover heading's icon buttons (the downloads popover's), named by a tooltip.
function headButton(icon,key,run){
 const button=el('button');
 button.type='button';
 button.dataset.kTip=t(key);button.setAttribute('aria-label',t(key));
 button.insertAdjacentHTML('afterbegin',KinanIcons.svg(icon));
 button.addEventListener('click',event=>{event.stopPropagation();void run()});
 return button;
}
// Row actions: the shared expanding row actions (KinanMotion.action) over the row end, always on screen; the pointed one
// grows to icon + label over the text. opts: disabled, done (its past-tense word, confirmed in place), pressed (a toggle).
function rowActions(row,list){
 const group=el('span','mp-actions km-actions km-over km-keep');
 group.insertAdjacentHTML('afterbegin',list.map(([icon,key,,opts={}])=>KinanMotion.action({label:t(key),name:icon,done:opts.done||'',pressed:opts.pressed===undefined?null:opts.pressed,attrs:opts.disabled?'disabled':''})).join(''));
 [...group.children].forEach((button,i)=>button.addEventListener('click',event=>{event.stopPropagation();void list[i][2](button)}));
 row.classList.add('km-row');row.style.setProperty('--km-n',String(list.length));
 row.appendChild(group);
}
function textButton(labelKey,run,className){
 const button=el('button',className||'pw-mini',t(labelKey));
 button.type='button';
 button.addEventListener('click',event=>{event.stopPropagation();void run()});
 return button;
}
function setStatus(text){
 const node=panel()?.querySelector('.mp-status');
 if(node){node.textContent=text||'';node.hidden=!text}
}
function formatBytes(value){
 if(!value)return '';
 const units=locale==='ar'?['بايت','كيلوبايت','ميجابايت','جيجابايت']:['B','KB','MB','GB'];
 let n=value,i=0;while(n>=1024&&i<3){n/=1024;i++}
 return n.toFixed(i?1:0)+' '+units[i];
}
function formatTime(seconds){
 if(!Number.isFinite(seconds)||seconds<0)return '0:00';
 const total=Math.round(seconds),m=Math.floor(total/60),s=total%60;
 return m+':'+String(s).padStart(2,'0');
}

// Thumbnails arrive through the main process (the shell loads no site address): a small PNG per picture, fetched a few
// at a time for the rows on show, cached for the panel's lifetime. Every format a page shows has one (the main process
// reads WebP, AVIF, GIF, SVG and ICO in Chromium, electron/image-decoder.js); a picture that truly cannot be read (the
// page could not load it either, or its server refuses) shows a «could not load» mark instead of an empty box.
// A picture smaller than the box (a 20×20 icon) is shown at its own size, not blown up.
function showThumb(thumb,img,dataUrl){
 img.onload=()=>{thumb.dataset.state='ok';thumb.classList.toggle('mp-thumb-small',img.naturalWidth<=52&&img.naturalHeight<=40)};
 img.onerror=()=>thumbFailed(thumb,img);
 img.src=dataUrl;
}
function thumbFailed(thumb,img){
 img?.remove();
 if(!thumb.dataset.failIcon){thumb.dataset.state='failed';return}
 if(thumb.dataset.state==='failed')return;
 thumb.dataset.state='failed';
 const mark=el('span','mp-thumb-failed');
 mark.setAttribute('role','img');mark.setAttribute('aria-label',t('mediaPanelThumbFailed'));mark.dataset.kTip=t('mediaPanelThumbFailed');
 mark.appendChild(KinanIcons.el('image-off',{size:20}));
 thumb.querySelector('.mp-thumb-fallback')?.replaceWith(mark);
}
function queueThumb(thumb,img,url){
 thumb.dataset.state='loading';
 if(state.thumbs.has(url)){const known=state.thumbs.get(url);known?showThumb(thumb,img,known):thumbFailed(thumb,img);return}
 state.thumbQueue.push({thumb,img,url});
 pumpThumbs();
}
function pumpThumbs(){
 while(state.thumbBusy<4&&state.thumbQueue.length){
  const{thumb,img,url}=state.thumbQueue.shift();
  if(state.thumbs.has(url)){const known=state.thumbs.get(url);known?showThumb(thumb,img,known):thumbFailed(thumb,img);continue}
  state.thumbBusy++;
  api.mediaPanelImageData({url,thumb:true}).then(answer=>{
   const dataUrl=answer?.ok&&answer.dataUrl?answer.dataUrl:null;
   state.thumbs.set(url,dataUrl);
   dataUrl?showThumb(thumb,img,dataUrl):thumbFailed(thumb,img);
  }).catch(()=>thumbFailed(thumb,img)).finally(()=>{state.thumbBusy--;pumpThumbs()});
 }
}

async function saveOne(url,item){
 setStatus(t('mediaPanelSaving'));
 const answer=await api.mediaPanelSave(url).catch(()=>null);
 setStatus(answer?.ok?t('mediaPanelSaved'):'');
 // No file behind this video (a stream played in pieces, YouTube): why, and the recorder instead (batch B item 3).
 if(answer?.error==='mediaSaveStreamOnly'||answer?.error==='mediaSaveYoutube'){
  notice(answer.error,{label:'mediaSaveRecordInstead',ms:12000,run:()=>void openClipEditor(item||{url,kind:'video',poster:'',duration:0})});return}
 if(!answer?.ok)notice('mediaSaveFailed');
}
async function copyText(text,button){
 try{await navigator.clipboard.writeText(text);KinanMotion.done(button,{text:t('mediaPanelCopied')})}
 catch{notice('mediaPanelCopyFailed')}
}
// The addresses come from the main process (media-panel-list), built from electron/media-panel.js's one engine list.
function openReverse(url){
 if(!isWeb(url))return;
 void api.newTab(url);
 closeMediaPanel();
}

// QR decoding, on-device: the vendored decoder loads once, on first use.
let qrLibrary=null;
function loadQrLibrary(){
 if(window.jsQR)return Promise.resolve(window.jsQR);
 if(!qrLibrary)qrLibrary=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='../vendor/qr/jsQR.js';
  script.onload=()=>window.jsQR?resolve(window.jsQR):reject(Error('qr-library'));
  script.onerror=()=>{qrLibrary=null;reject(Error('qr-library'))};
  document.head.appendChild(script);
 });
 return qrLibrary;
}
async function decodeQrDataUrl(dataUrl){
 const jsQR=await loadQrLibrary();
 const image=new Image();
 await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=dataUrl});
 // A whole screenshot at full size is slow to scan; 2000px on the long side keeps codes readable.
 const scale=Math.min(1,2000/Math.max(image.naturalWidth,image.naturalHeight));
 const canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
 canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
 const context=canvas.getContext('2d',{willReadFrequently:true});
 context.drawImage(image,0,0,canvas.width,canvas.height);
 const pixels=context.getImageData(0,0,canvas.width,canvas.height);
 const found=jsQR(pixels.data,canvas.width,canvas.height,{inversionAttempts:'attemptBoth'});
 return found?.data||'';
}
function showQrResult(text){
 state.qrText=text;
 const box=panel()?.querySelector('.mp-qr');
 if(!box)return;
 box.replaceChildren();
 if(!text){box.hidden=true;notice('mediaPanelQrNone');return}
 box.hidden=false;
 const label=el('p','mp-qr-label',t('mediaPanelQrResult'));
 const value=el('p','mp-qr-text',text);value.dir='auto';
 const actions=el('div','mp-qr-actions');
 actions.appendChild(textButton('mediaPanelCopy',()=>copyText(text)));
 if(isWeb(text))actions.appendChild(textButton('mediaPanelOpen',()=>{void api.newTab(text);closeMediaPanel()}));
 box.append(label,value,actions);
}
async function decodeQrFromImage(url){
 setStatus(t('mediaPanelQrWorking'));
 try{
  const answer=await api.mediaPanelImageData({url});
  if(!answer?.ok)throw Error(answer?.error||'image');
  showQrResult(await decodeQrDataUrl(answer.dataUrl));
 }catch{notice('mediaPanelQrFailed')}
 setStatus('');
}
async function decodeQrFromScreenshot(){
 setStatus(t('mediaPanelQrWorking'));
 try{
  const answer=await api.mediaPanelScreenshotData();
  if(!answer?.ok)throw Error(answer?.error||'screenshot');
  showQrResult(await decodeQrDataUrl(answer.dataUrl));
 }catch{notice('mediaPanelQrFailed')}
 setStatus('');
}
async function sendToEditor(url){
 if(state.data?.private){notice('mediaPanelPrivateEdit');return}
 setStatus(t('mediaPanelSaving'));
 try{
  const answer=await api.mediaPanelImageData({url});
  if(!answer?.ok){notice(answer?.error==='screenshotEditTooLarge'?'screenshotEditTooLarge':'mediaPanelImageFailed');return}
  closeMediaPanel();
  window.KinanEditor?.open({dataUrl:answer.dataUrl,name:answer.name||''});
 }finally{setStatus('')}
}

// «حفظ جزء من الفيديو» (owner 2026-12-12): an editor that sits on the page's own player. A timeline of the whole video
// with two handles (start and end) and the player's place, «من الآن» / «إلى الآن» from where the player is, times typed
// as m:ss.s, a preview that plays the part on a loop, then «حفظ المقطع»: the part is recorded from the player at the exact
// times chosen (electron/capture/media-clip-recorder.js) with its progress here, a cancel, and the saved file's name and length.
const clipEditor=()=>$('mediaClipEditor');
const MIN_CLIP=0.2;
let clip=null; // {item,tabId,duration,start,end,time,paused,loop,recording,timer,dragging}
function clipTime(seconds){
 if(!Number.isFinite(seconds)||seconds<0)seconds=0;
 const tenths=Math.round(seconds*10),h=Math.floor(tenths/36000),m=Math.floor(tenths/600)%60,s=Math.floor(tenths/10)%60,d=tenths%10;
 return(h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(s).padStart(2,'0')+'.'+d;
}
// Accepts 83.5, 1:23.5, 1:02:03 and Arabic digits (٠-٩, «٫» as the decimal sign).
function parseClipTime(text){
 const value=String(text||'').trim().replace(/[\u0660-\u0669]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[\u06f0-\u06f9]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace(/[٫,]/g,'.').replace(/[：]/g,':');
 if(!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(value))return NaN;
 return value.split(':').reduce((total,part)=>total*60+Number(part),0);
}
function clipControl(action,extra){
 if(!clip)return Promise.resolve(null);
 return api.mediaPanelVideoControl({action,url:clip.item.url,poster:clip.item.poster||'',...extra}).catch(()=>null);
}
function clipSay(text,kind){
 const line=clipEditor()?.querySelector('.mc-message');if(!line)return;
 const was=line.hidden;line.textContent=text||'';line.hidden=!text;line.dataset.kind=kind||'';
 if(was!==line.hidden&&clip)clipLayout(clip.rect||null);
}
// Moved by its header (owner 2026-12-12: «تحريكها لأي مكان في الشاشة»): where the person put it stays for this run of
// KINAN (the next part opens there too), always kept wholly inside the window; a double click on the header puts it back
// on the player. Keys are not involved: the header is not a stop on the Tab path and every control works as before.
let clipSpot=null;
const CLIP_EDGE=8;
function clipPlace(root,left,top){
 const width=root.offsetWidth,height=root.offsetHeight;
 left=Math.max(CLIP_EDGE,Math.min(left,innerWidth-width-CLIP_EDGE));top=Math.max(CLIP_EDGE,Math.min(top,innerHeight-height-CLIP_EDGE));
 root.style.left=Math.round(left)+'px';root.style.top=Math.round(top)+'px';
 return{left,top};
}
function clipDragStart(event){
 const root=clipEditor();
 if(!root||event.button!==0||event.target.closest('button,input'))return;
 event.preventDefault();
 const head=event.currentTarget;head.setPointerCapture(event.pointerId);
 const box=root.getBoundingClientRect(),dx=event.clientX-box.left,dy=event.clientY-box.top;
 root.classList.add('dragging');
 const move=e=>{clipSpot=clipPlace(root,e.clientX-dx,e.clientY-dy)};
 const up=()=>{root.classList.remove('dragging');head.removeEventListener('pointermove',move);head.removeEventListener('pointerup',up);head.removeEventListener('pointercancel',up)};
 head.addEventListener('pointermove',move);head.addEventListener('pointerup',up);head.addEventListener('pointercancel',up);
}
function clipLayout(rect){
 const root=clipEditor();if(!root||root.hidden)return;
 const k=rect&&rect.contentWidth>0?innerWidth/rect.contentWidth:1;
 const page=rect?.page?{x:rect.page.x*k,y:rect.page.y*k,w:rect.page.width*k,h:rect.page.height*k}:{x:0,y:0,w:innerWidth,h:innerHeight};
 const width=Math.max(300,Math.min(660,page.w-24));
 root.style.width=width+'px';
 if(clipSpot){clipSpot=clipPlace(root,clipSpot.left,clipSpot.top);return}
 const height=root.offsetHeight;
 const video=rect&&rect.width>40&&rect.height>40?{x:rect.x*k,y:rect.y*k,w:rect.width*k,h:rect.height*k}:null;
 let left=video?video.x+video.w/2-width/2:page.x+page.w/2-width/2;
 left=Math.max(page.x+12,Math.min(left,page.x+page.w-width-12));
 // On the player's lower part when it is tall enough (the picture above stays in view), else just under it, else at
 // the bottom of the page area.
 let top=page.y+page.h-height-12;
 if(video&&video.h>=height+80)top=video.y+video.h-height-10;
 else if(video&&video.y+video.h+height+8<=page.y+page.h)top=video.y+video.h+8;
 top=Math.max(page.y+8,Math.min(top,page.y+page.h-height-8));
 root.style.left=Math.round(left)+'px';root.style.top=Math.round(top)+'px';
}
function clipDraw(){
 const root=clipEditor();if(!root||!clip)return;
 const d=clip.duration>0?clip.duration:Math.max(clip.end,1);
 const pct=t=>Math.max(0,Math.min(100,t/d*100))+'%';
 const range=root.querySelector('.mc-range'),head=root.querySelector('.mc-head');
 range.style.left=pct(clip.start);range.style.width=Math.max(0,(clip.end-clip.start)/d*100)+'%';
 head.style.left=pct(clip.time);
 for(const[cls,value]of[['.mc-start',clip.start],['.mc-end',clip.end]]){
  const handle=root.querySelector(cls);handle.style.left=pct(value);
  handle.setAttribute('aria-valuenow',value.toFixed(1));handle.setAttribute('aria-valuetext',clipTime(value));
  handle.setAttribute('aria-valuemax',d.toFixed(1));
 }
 const startInput=root.querySelector('.mc-start-time'),endInput=root.querySelector('.mc-end-time');
 if(document.activeElement!==startInput)startInput.value=clipTime(clip.start);
 if(document.activeElement!==endInput)endInput.value=clipTime(clip.end);
 root.querySelector('.mc-now').textContent=clipTime(clip.time)+' / '+clipTime(clip.duration);
 root.querySelector('.mc-length').textContent=t('mediaClipLength').replace('{t}',clipTime(clip.end-clip.start));
 const play=root.querySelector('.mc-play');
 const glyph=el('span');glyph.setAttribute('aria-hidden','true');glyph.appendChild(KinanIcons.el(clip.paused?'play':'pause',{size:18}));play.replaceChildren(glyph);
 play.dataset.kTip=t(clip.paused?'mediaClipPlay':'mediaClipPause');play.setAttribute('aria-label',play.dataset.kTip);
 const loop=root.querySelector('.mc-loop');loop.textContent=t(clip.loop?'mediaClipLoopStop':'mediaClipLoop');loop.setAttribute('aria-pressed',clip.loop?'true':'false');
 root.classList.toggle('recording',!!clip.recording);
 for(const node of root.querySelectorAll('.mc-edit'))node.disabled=!!clip.recording;
 root.querySelector('.mc-progress').hidden=!clip.recording;
 const close=root.querySelector('.mc-close');close.dataset.kTip=t(clip.recording?'mediaClipCancel':'close');close.setAttribute('aria-label',close.dataset.kTip);
}
function setClipRange(start,end,moved){
 if(!clip)return;
 const d=clip.duration>0?clip.duration:Infinity;
 start=Math.max(0,Math.min(start,d));end=Math.max(0,Math.min(end,d));
 if(moved==='start')start=Math.min(start,end-MIN_CLIP);else if(moved==='end')end=Math.max(end,start+MIN_CLIP);
 if(end>d){end=d;start=Math.min(start,end-MIN_CLIP)}
 clip.start=Math.max(0,Math.round(start*10)/10);clip.end=Math.round(end*10)/10;
 if(clip.end>d)clip.end=d;
 clipDraw();
}
let clipSeekTimer=0;
function clipSeek(at){
 if(!clip||clip.recording)return;
 clip.time=at;clipDraw();
 clearTimeout(clipSeekTimer);clipSeekTimer=setTimeout(()=>{if(clip.loop){clip.loop=false}void clipControl('seek',{at})},120);
}
async function clipPoll(){
 if(!clip)return;
 const root=clipEditor();if(!root||root.hidden)return;
 if(!clip.recording&&typeof browser!=='undefined'&&browser.activeId!==clip.tabId){closeClipEditor();return}
 const answer=await clipControl('where');
 if(!clip)return;
 if(answer?.ok){
  if(!clip.dragging)clip.time=answer.time;clip.paused=answer.paused;
  if(answer.duration>0&&Math.abs(answer.duration-clip.duration)>0.05){clip.duration=answer.duration;setClipRange(clip.start,Math.min(clip.end,answer.duration))}
  if(!clip.placed&&answer.rect){clip.placed=true;clipLayout(answer.rect)}
  clip.rect=answer.rect;
  if(!clip.recording&&root.querySelector('.mc-message')?.dataset.kind==='lost')clipSay('');
 }else if(!clip.recording)clipSay(t('mediaPanelClipNoPlayer'),'lost');
 clipDraw();
}
function clipHandle(cls,labelKey,which){
 const handle=el('button','mc-handle mc-edit '+cls);handle.type='button';
 handle.setAttribute('role','slider');handle.setAttribute('aria-label',t(labelKey));handle.setAttribute('aria-valuemin','0');
 handle.dataset.kTip=t(labelKey);
 handle.addEventListener('keydown',event=>{
  const step=event.shiftKey?1:0.1,value=which==='start'?clip.start:clip.end;
  const next={ArrowRight:value+step,ArrowUp:value+step,ArrowLeft:value-step,ArrowDown:value-step,Home:0,End:clip.duration,PageUp:value+5,PageDown:value-5}[event.key];
  if(next===undefined)return;
  event.preventDefault();event.stopPropagation();
  if(which==='start')setClipRange(next,clip.end,'start');else setClipRange(clip.start,next,'end');
  clipSeek(which==='start'?clip.start:clip.end);
 });
 handle.addEventListener('pointerdown',event=>{
  if(clip.recording)return;
  event.preventDefault();event.stopPropagation();handle.setPointerCapture(event.pointerId);handle.focus();clip.dragging=which;
  const track=clipEditor().querySelector('.mc-track');
  const move=e=>{const box=track.getBoundingClientRect(),at=(e.clientX-box.left)/box.width*clip.duration;
   if(which==='start')setClipRange(at,clip.end,'start');else setClipRange(clip.start,at,'end');
   clipSeek(which==='start'?clip.start:clip.end)};
  const up=()=>{clip&&(clip.dragging=null);handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',up);handle.removeEventListener('pointercancel',up)};
  handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',up);handle.addEventListener('pointercancel',up);
 });
 return handle;
}
function clipTimeField(cls,labelKey,which){
 const wrap=el('label','mc-field');
 wrap.appendChild(el('span','mc-field-label',t(labelKey)));
 const input=el('input','mc-time mc-edit '+cls);input.type='text';input.dir='ltr';input.inputMode='decimal';input.spellcheck=false;
 input.setAttribute('aria-label',t(labelKey));
 const take=()=>{const value=parseClipTime(input.value);
  if(!Number.isFinite(value)){clipSay(t('mediaClipBadTime'),'error');input.value=clipTime(which==='start'?clip.start:clip.end);return}
  clipSay('');
  if(which==='start')setClipRange(value,clip.end,'start');else setClipRange(clip.start,value,'end');
  clipSeek(which==='start'?clip.start:clip.end)};
 input.addEventListener('change',take);
 input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();take()}});
 wrap.appendChild(input);
 return wrap;
}
async function saveClip(){
 if(!clip||clip.recording)return;
 if(!(clip.end-clip.start>=MIN_CLIP)){clipSay(t('mediaClipRange'),'error');return}
 if(clip.loop){clip.loop=false;await clipControl('pause')}
 clip.recording=true;clip.started=false;clipSay('');
 const root=clipEditor();
 KinanMotion.setProgress(root.querySelector('.mc-progress .km-progress'),0);root.querySelector('.mc-progress-text').textContent=t('mediaClipWaiting');
 root.querySelector('.mc-result').hidden=true;
 clipDraw();clipLayout(clip.rect||null); // the card grows by the progress row: keep it inside the page
 const answer=await api.mediaPanelClip({url:clip.item.url,poster:clip.item.poster||'',start:clip.start,end:clip.end}).catch(()=>null);
 if(!clip)return;
 const started=clip.started;
 clip.recording=false;clipDraw();
 queueMicrotask(()=>clip&&clipLayout(clip.rect||null));
 if(answer?.ok){
  const result=root.querySelector('.mc-result');result.hidden=false;
  result.querySelector('.mc-result-text').textContent=t('mediaClipSaved').replace('{name}',answer.name).replace('{t}',clipTime(answer.duration));
  return;
 }
 const error=answer?.error||'mediaSaveFailed';
 if(error==='canceled'){if(started)clipSay(t('mediaClipCanceled'));return}
 clipSay(t(error)&&t(error)!==error?t(error):t('mediaSaveFailed'),'error');
}
api.onMediaClipProgress?.(data=>{
 const root=clipEditor();if(!root||!clip||!clip.recording)return;
 clip.started=true;
 const progress=Math.max(0,Math.min(1,Number(data.progress)||0));
 KinanMotion.setProgress(root.querySelector('.mc-progress .km-progress'),Math.round(progress*100));
 root.querySelector('.mc-progress-text').textContent=data.state==='finishing'?t('mediaClipFinishing'):t('mediaClipRecording').replace('{p}',String(Math.round(progress*100)));
 if(Number.isFinite(Number(data.at))){clip.time=Number(data.at);clipDraw()}
});
function buildClipEditor(){
 const root=clipEditor();root.replaceChildren();
 root.setAttribute('aria-label',t('mediaPanelClipTitle'));
 const head=el('div','mc-headline');
 head.appendChild(el('h2','mc-title',t('mediaPanelClipTitle')));
 head.appendChild(el('span','mc-now'));
 const close=iconButton('close','close',()=>clip?.recording?api.mediaPanelClipCancel():closeClipEditor());
 close.classList.add('mc-close');head.appendChild(close);
 head.dataset.kTip=t('mediaClipMove');
 head.addEventListener('pointerdown',clipDragStart);
 head.addEventListener('dblclick',event=>{if(event.target.closest('button,input'))return;clipSpot=null;clipLayout(clip?.rect||null)});
 const track=el('div','mc-track');track.dir='ltr';track.setAttribute('aria-hidden','false');
 track.append(el('div','mc-rail'),el('div','mc-range'),el('div','mc-head'));
 track.append(clipHandle('mc-start','mediaClipStartHandle','start'),clipHandle('mc-end','mediaClipEndHandle','end'));
 track.addEventListener('pointerdown',event=>{
  if(event.target.closest('.mc-handle')||!clip||clip.recording)return;
  const box=track.getBoundingClientRect();clipSeek(Math.max(0,Math.min(1,(event.clientX-box.left)/box.width))*clip.duration);
 });
 const row=el('div','mc-row');
 const play=iconButton('play','mediaClipPlay',async()=>{if(!clip||clip.recording)return;clip.loop=false;const a=await clipControl(clip.paused?'play':'pause');if(a?.ok){clip.paused=a.paused;clipDraw()}});
 play.classList.add('mc-play','mc-edit');
 const fromNow=textButton('mediaClipFromNow',async()=>{const a=await clipControl('where');if(a?.ok){setClipRange(a.time,clip.end,'start')}},'pw-mini mc-edit');
 const toNow=textButton('mediaClipToNow',async()=>{const a=await clipControl('where');if(a?.ok){setClipRange(clip.start,a.time,'end')}},'pw-mini mc-edit');
 const startGroup=el('div','mc-group');startGroup.append(clipTimeField('mc-start-time','mediaClipStart','start'),fromNow);
 const endGroup=el('div','mc-group');endGroup.append(clipTimeField('mc-end-time','mediaClipEnd','end'),toNow);
 row.append(play,startGroup,endGroup,el('span','mc-length'));
 const actions=el('div','mc-actions');
 actions.appendChild(el('p','mc-note',t('mediaPanelClipNote')));
 const loop=textButton('mediaClipLoop',async()=>{
  if(!clip||clip.recording)return;
  clip.loop=!clip.loop;clipDraw();
  const a=await clipControl(clip.loop?'play-range':'pause',clip.loop?{start:clip.start,end:clip.end,loop:true}:{});
  if(a?.ok){clip.paused=a.paused;clipDraw()}
 },'pw-mini mc-loop mc-edit');
 const save=textButton('mediaClipSave',saveClip,'pw-mini primary mc-save mc-edit');
 actions.append(loop,save);
 const progress=el('div','mc-progress');progress.hidden=true;
 const progressText=el('p','mc-progress-text');progressText.setAttribute('role','status');
 // the browser's one progress bar (KinanMotion.progress, its own trusted markup): settle curve, accent or loading
 // gradient, success at 100%
 progress.insertAdjacentHTML('afterbegin',KinanMotion.progress(0));
 progress.append(progressText,textButton('mediaClipCancel',()=>api.mediaPanelClipCancel(),'pw-mini mc-cancel'));
 const message=el('p','mc-message');message.hidden=true;message.setAttribute('role','status');
 const result=el('div','mc-result');result.hidden=true;
 result.append(el('p','mc-result-text'),textButton('mediaClipReveal',()=>api.mediaPanelClipReveal(),'pw-mini mc-reveal'));
 root.append(head,track,row,actions,progress,message,result);
 root.onkeydown=event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!clip?.recording)closeClipEditor();return}
  if(event.key===' '&&!event.target.closest('input,button')){event.preventDefault();play.click()}
 };
}
async function openClipEditor(item){
 const root=clipEditor();if(!root)return;
 if(clip?.recording){notice('mediaClipBusy');return}
 closeMediaPanel();
 clip={item,tabId:typeof browser!=='undefined'?browser.activeId:null,duration:item.duration>0?item.duration:0,start:0,end:0,time:0,paused:true,loop:false,recording:false,placed:false};
 buildClipEditor();
 root.hidden=false;overlay(true);
 const answer=await clipControl('show');
 if(!clip)return;
 if(answer?.ok){
  if(answer.duration>0)clip.duration=answer.duration;
  clip.time=answer.time;clip.paused=answer.paused;
 }
 // The part starts where the player is and runs 15 seconds (or to the end).
 const d=clip.duration||Math.max(answer?.time||0,0)+15;
 if(!clip.duration)clip.duration=d;
 const start=Math.min(clip.time,Math.max(0,d-MIN_CLIP));
 setClipRange(start,Math.min(d,start+15));
 if(!answer?.ok)clipSay(t('mediaPanelClipNoPlayer'),'lost');
 clip.rect=answer?.rect||null;clipLayout(clip.rect);clip.placed=!!clip.rect;
 KinanFocus.opened(root,{opener:$('mediaPanelToolbar')});
 root.querySelector('.mc-start')?.focus();
 clip.timer=setInterval(()=>void clipPoll(),250);
}
function closeClipEditor(){
 const root=clipEditor();if(!root||root.hidden||clip?.recording)return;
 clearInterval(clip?.timer);
 if(clip?.loop)void clipControl('pause');
 clip=null;root.hidden=true;root.replaceChildren();
 overlay(!!activeModal||!$('menu').hidden||!$('tabContext').hidden);
 KinanFocus.closed(root);
}
addEventListener('resize',()=>{if(clip&&!clipEditor()?.hidden)clipLayout(clip.rect||null)});
window.openClipEditor=openClipEditor;
window.closeClipEditor=closeClipEditor;

function imageRow(item){
 const row=el('div','mp-row');
 const thumb=el('span','mp-thumb');thumb.dataset.failIcon='1';
 const img=el('img');img.alt='';
 thumb.appendChild(img);
 const fallback=el('span','mp-thumb-fallback');
 fallback.appendChild(KinanIcons.el('image',{size:20}));
 thumb.appendChild(fallback);
 queueThumb(thumb,img,item.url);
 const body=el('div','mp-body');
 const name=item.alt||fileOf(item.url)||siteParts(item.url).site;
 const title=el('p','mp-title',name);title.dir='auto';title.dataset.kTip=item.url.length>300?item.url.slice(0,300)+'…':item.url;
 // A picture's size reads 1920×1080 (the multiplication sign as text, not an icon glyph).
 body.append(title,metaBlock(item.url,[item.width&&item.height?item.width+'\u00d7'+item.height:'']));
 const engines=el('div','mp-engines');engines.hidden=true;
 const reverse=Array.isArray(item.reverse)?item.reverse:[];
 for(const engine of reverse){
  const button=el('button','pw-mini',engine.name);button.type='button';
  button.addEventListener('click',()=>openReverse(engine.url));
  engines.appendChild(button);
 }
 row.append(thumb,body);
 rowActions(row,[['download','mediaPanelDownload',()=>saveOne(item.url)],
  ['search','ctxReverseImageSearch',button=>{engines.hidden=!engines.hidden;button.setAttribute('aria-pressed',String(!engines.hidden))},{disabled:!reverse.length,pressed:false}],
  ['qr-code','ctxDecodeQr',()=>decodeQrFromImage(item.url)],
  ['edit','mediaPanelSendEditor',()=>sendToEditor(item.url),{disabled:!!state.data?.private}],
  ['link','mediaPanelCopyAddress',button=>copyText(item.url,button),{done:t('kmCopied')}]]);
 const wrap=el('div','mp-item');
 wrap.append(row,engines);
 return wrap;
}
function videoRow(item){
 const row=el('div','mp-row');
 const thumb=el('span','mp-thumb');
 const fallback=el('span','mp-thumb-fallback');
 fallback.appendChild(KinanIcons.el(item.kind==='audio'?'volume':'video-camera',{size:20}));
 thumb.appendChild(fallback);
 if(item.poster){
  const img=el('img');img.alt='';
  thumb.appendChild(img);queueThumb(thumb,img,item.poster);
 }
 const body=el('div','mp-body');
 const kindLabel=item.kind==='hls'?'HLS':item.kind==='dash'?'DASH':
  t(item.kind==='audio'?'mediaPanelKindAudio':'mediaPanelKindVideo');
 const title=el('p','mp-title',fileOf(item.url)||siteParts(item.url).site||kindLabel);
 title.dir='auto';title.dataset.kTip=item.url.length>300?item.url.slice(0,300)+'…':item.url;
 body.append(title,metaBlock(item.url,[kindLabel,formatBytes(item.size),item.duration?formatTime(item.duration):'']));
 row.append(thumb,body);
 rowActions(row,[['download','mediaPanelDownload',()=>saveOne(item.url,item)],['clip','mediaPanelClip',()=>openClipEditor(item)],
  ['link','mediaPanelCopyAddress',button=>copyText(item.url,button),{done:t('kmCopied')}]]);
 const wrap=el('div','mp-item');
 wrap.appendChild(row);
 return wrap;
}
function linkRow(item){
 const row=el('div','mp-row');
 const thumb=el('span','mp-thumb');
 const fallback=el('span','mp-thumb-fallback');
 fallback.appendChild(KinanIcons.el('link',{size:20}));
 thumb.appendChild(fallback);
 const body=el('div','mp-body');
 const title=el('p','mp-title',item.text||fileOf(item.url)||siteParts(item.url).site);
 title.dir='auto';title.dataset.kTip=item.url.length>300?item.url.slice(0,300)+'…':item.url;
 body.append(title,metaBlock(item.url,[]));
 row.append(thumb,body);
 rowActions(row,[['open-linked','mediaPanelOpen',()=>{void api.newTab(item.url);closeMediaPanel()}],['download','mediaPanelDownload',()=>saveOne(item.url)],
  ['link','mediaPanelCopyAddress',button=>copyText(item.url,button),{done:t('kmCopied')}]]);
 const wrap=el('div','mp-item');
 wrap.appendChild(row);
 return wrap;
}

function currentItems(){
 if(!state.data)return[];
 return state.tab==='images'?state.data.images:state.tab==='videos'?state.data.videos:state.data.links;
}
function draw(){
 const root=panel();if(!root)return;
 root.replaceChildren();
 root.setAttribute('aria-label',t('mediaPanelTitle'));
 const head=el('div','chrome-popover-heading');
 head.appendChild(el('strong','',t('mediaPanelTitle')));
 const headActions=el('span','chrome-popover-heading-tools');
 headActions.append(headButton('qr-code','mediaPanelQrScreenshot',decodeQrFromScreenshot),headButton('reload','mediaPanelRefresh',()=>load(true)),headButton('close','close',closeMediaPanel));
 head.appendChild(headActions);
 root.appendChild(head);
 const tabs=el('div','kx-choices kx-seg mp-tabs');
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label',t('mediaPanelTitle'));
 const counts={images:state.data?.images.length||0,videos:state.data?.videos.length||0,links:state.data?.links.length||0};
 for(const[key,labelKey]of[['images','mediaPanelImages'],['videos','mediaPanelVideos'],['links','mediaPanelLinks']]){
  const button=el('button',state.tab===key?'selected':'',t(labelKey)+' ('+counts[key]+')');
  button.type='button';button.setAttribute('role','tab');
  button.setAttribute('aria-selected',state.tab===key?'true':'false');
  button.addEventListener('click',()=>{state.tab=key;draw()});
  tabs.appendChild(button);
 }
 root.appendChild(tabs);
 const tools=el('div','mp-tools');
 const items=currentItems();
 // «تنزيل الكل» saves every item into ONE compressed file, with one save dialog (owner 2026-12-12), instead of one
 // dialog per file. Web pages and stream playlists are left out; the status says how many went in.
 const all=textButton('mediaPanelDownloadAll',async()=>{
  if(!items.length)return;
  setStatus(t('mediaPanelSaving'));
  if(all.disabled)return;
  all.disabled=true;
  const answer=await api.mediaPanelSaveZip({urls:items.map(x=>x.url),title:t('mediaPanelZipTitle')}).catch(()=>null).finally(()=>{all.disabled=false});
  if(answer?.error==='canceled')return setStatus('');
  if(!answer?.ok&&answer?.error!=='none'){setStatus(t('mediaSaveFailed'));notice('mediaSaveFailed');return}
  setStatus(answer?.ok?t('mediaPanelZipDone').replace('{n}',answer.count).replace('{total}',answer.total):t('mediaPanelZipNone'));
 });
 all.disabled=!items.length;
 tools.appendChild(all);
 if(!browser.private)tools.appendChild(textButton('mediaClipRecovery',async()=>{const result=await api.mediaPanelClipRecover().catch(()=>null);if(result?.error!=='canceled')setStatus(t(result?.ok?'mediaClipRecoveryDone':result?.error||'mediaClipRecoveryFailed'))}));
 root.appendChild(tools);
 const qr=el('div','mp-qr');qr.hidden=!state.qrText;
 root.appendChild(qr);
 if(state.qrText)showQrResult(state.qrText);
 const list=el('div','mp-list');list.dataset.kmHl='.mp-item';
 if(state.loading)list.appendChild(el('p','mp-empty',t('mediaPanelLoading')));
 else if(!state.data)list.appendChild(el('p','mp-empty',t('mediaPanelNoPage')));
 else if(!items.length)list.appendChild(el('p','mp-empty',t('mediaPanelEmpty')));
 else for(const item of items)
  list.appendChild(state.tab==='images'?imageRow(item):state.tab==='videos'?videoRow(item):linkRow(item));
 root.appendChild(list);
 const status=el('p','mp-status');status.hidden=true;status.setAttribute('role','status');
 root.appendChild(status);
}
async function load(force){
 if(state.loading)return;
 state.loading=true;
 if(force)for(const[url,value]of state.thumbs)if(!value)state.thumbs.delete(url);
 draw();
 try{
  const answer=await api.mediaPanelList();
  state.data=answer?.ok?answer:null;
 }catch{state.data=null}
 state.loading=false;
 if(!panel()?.hidden)draw();
}
function closeMediaPanel(){
 const root=panel();if(!root||root.hidden)return;
 root.hidden=true;
 $('mediaPanelToolbar')?.setAttribute('aria-expanded','false');
 state.thumbQueue=[];
 overlay(!!activeModal||!$('menu').hidden||!$('tabContext').hidden);
 KinanFocus.closed(root);
}
function openMediaPanel(){
 const root=panel();if(!root)return;
 if(!root.hidden){closeMediaPanel();return}
 closeDownloadsPopover();closeSiteInfo();closeBlockReport();closeTabOverflow();hideMenu();
 closeToolbarMore();closeTabContext();closePriceWatchPopover();if(typeof closeCouponsPopover==='function')closeCouponsPopover();closeScreenshotPopover();
 closeVideoSkipPopover();closeReaderSettings();closeNotePanel();closeAddonsLauncher();
 closePopupBlockedBubble();closeAddressSuggest();
 root.hidden=false;
 const button=$('mediaPanelToolbar'),more=$('toolbarMore');
 const anchor=button&&button.getClientRects().length?button:(more&&!more.hidden?more:button);
 anchor?.setAttribute?.('aria-expanded','true');
 button?.setAttribute('aria-expanded','true');
 draw();
 positionChromePopover(root,anchor,380);
 overlay(true);
 KinanFocus.opened(root,{opener:anchor});
 void load(true);
}
// The page menu's «Decode QR code» (electron/context-menus.js) opens the panel on that picture.
api.onMediaPanelQr?.(data=>{
 if(!data?.url)return;
 if(panel()?.hidden)openMediaPanel();
 void decodeQrFromImage(data.url);
});
$('mediaPanelToolbar')?.addEventListener('click',openMediaPanel);
window.openMediaPanel=openMediaPanel;
window.closeMediaPanel=closeMediaPanel;
})();
