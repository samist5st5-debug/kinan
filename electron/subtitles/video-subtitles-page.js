'use strict';
// Video subtitles, the part that runs in the page. main.js injects pageScript() into an isolated world of the tab's top
// frame (WORLD below), the way page-translation.js and price-watch.js read pages: page scripts never see it, and it has
// no IPC at all. The main process talks to it by running small calls in the same world (video-subtitles.js):
//   __kinanSubs.install(config) / configure(config)   labels, look, the site switch, which languages can be translated
//   __kinanSubs.next(ms)       a promise answered as soon as there is something for main (texts to translate, a
//                              change of state, the user's actions) or after ms: main's loop waits on it, so a caption
//                              that appears is translated within one round trip without polling
//   __kinanSubs.translated(list) / load(payload) / providerStatus(status)
// No key, sign-in or provider address ever reaches this world: load() carries cues and a release name only.
//
// Order of sources (Sami, 2026-11-17: the subtitle sites may be blocked in Saudi Arabia without a VPN):
//  1. the site's own captions. An Arabic track is used as it is; any other language is translated on this device
//     (local-translate.js through main). A <video> text track is read whole when the site loaded it whole and ahead
//     of the playhead otherwise (the look-ahead window below); captions a player draws itself in the page (Netflix,
//     Prime Video, YouTube, Disney+, Shahid's and OSN+'s players) are read as they appear, with their exact times.
//     The site's own rendering is hidden while ours shows (track mode 'hidden', the caption box made transparent).
//  2. only when the video has no captions: a file from the subtitle sites, timed by the auto-sync (the site's captions
//     in a language that cannot be translated, else speech onsets from the audio when the media is not DRM), else by
//     the running time alone, shown as "sync not verified". Shortcuts and the chip move it by hand.
// The renderer reads video.currentTime on every animation frame and finds the cue by binary search (subtitle-core.js),
// so seeking, pausing and playback speed need nothing of their own.
const {subtitleCore}=require('./subtitle-core.js');
const {identifyVideo}=require('./video-title.js');

const WORLD=1996;            // capture-ipc 1998, reader mode 1999, page translation 1997, price watch 1977

// The players' own caption boxes. Netflix and Prime Video are DRM and need an account, so these come from their known
// markup (scripts/video-subtitles-qa.js has fixtures for each); the generic players cover most other sites.
const CAPTION_SELECTORS=Object.freeze([
 '.player-timedtext','.player-timedtext-text-container',                  // Netflix (outer box first: it holds every line)
 '.atvwebplayersdk-captions-overlay','.atvwebplayersdk-captions-text',    // Prime Video
 '.ytp-caption-window-container','.caption-window',                       // YouTube
 '.dss-subtitle-renderer-wrapper','.hive-subtitle-renderer-wrapper','.dss-subtitle-renderer-cue-window', // Disney+
 '.shaka-text-container','.bmpui-ui-subtitle-overlay','.bmpui-subtitle-region-container', // Shahid, OSN+ (Shaka, Bitmovin)
 '.vjs-text-track-display','.jw-captions','.plyr__captions','.vp-captions','.fp-captions','.mejs__captions-layer','.theoplayer-texttracks' // generic players, Vimeo
]);

// subtitleEngine(env): everything in the page. env = {window,document,CORE,identify,selectors,config}. Self-contained
// (pageScript() injects its text); the QA drives it with a fake video and calls tick() itself.
function subtitleEngine(env){
 const win=env.window,doc=env.document,CORE=env.CORE,SELECTORS=env.selectors||[];
 // BATCH lines are out at a time: a seek is answered after at most one batch, not after the whole file.
 const LOOKAHEAD=120,TRANSLATE_CHUNK=80,BATCH=24,BATCH_LOST_MS=20000;
 let config={lang:'ar',labels:{},fontSize:'normal',background:0,audioSync:true,siteOn:true,translatable:['en'],...(env.config||{})};
 const isArabicText=t=>{const s=String(t||'');const letters=(s.match(/\p{L}/gu)||[]).length;return letters>0&&(s.match(/[\u0600-\u06FF]/g)||[]).length/letters>0.3};
 const isArabicLang=(lang,label)=>/^ar\b|^ar[-_]|^ara$/i.test(String(lang||''))||/arab|عرب/i.test(String(label||''));
 const langOf=t=>String(t&&t.language||'').toLowerCase().split(/[-_]/)[0];
 const S={video:null,mode:'idle',native:null,cues:CORE.prepare([]),rawCues:[],translations:new Map(),requested:new Set(),flight:new Set(),flightAt:0,fileFrom:'',offsetAsk:false,
  timing:{scale:1,offset:0},manual:0,sync:{method:'none',verified:false,confidence:0},status:'idle',providerState:'',release:'',source:'',
  refs:[],fitAt:0,lowSent:false,needSent:false,playSince:0,outbox:[],actions:[],waiter:null,lastText:'',lastShown:'',restoreTracks:[],
  hiddenStyle:null,host:null,root:null,box:null,chip:null,chipTimer:0,pointerAt:0,raf:0,housekeep:0,domCue:null,onsets:null,audio:null,
  loadedFor:'',duration:0,dirty:true,trackCount:-1,lastStatusKey:'',media:0,mediaKey:''};
 const now=()=>Date.now();
 function label(key,fallback){return config.labels&&config.labels[key]||fallback||key}

 // ---- finding the video (top document, open shadow roots) ----
 function allVideos(root,out,depth){
  if(!root||depth>6)return out;
  try{for(const v of root.querySelectorAll('video'))out.push(v)}catch{}
  try{for(const el of root.querySelectorAll('*'))if(el.shadowRoot)allVideos(el.shadowRoot,out,depth+1)}catch{}
  return out;
 }
 function mainVideo(){
  let best=null,area=0;
  for(const v of allVideos(doc,[],0)){
   const r=v.getBoundingClientRect?v.getBoundingClientRect():{width:0,height:0};
   const a=r.width*r.height,ready=(v.readyState||0)>=1&&(v.duration||0)>30;
   const score=a*(ready?1:0.01)*(v.paused?0.5:1);
   if(score>area){area=score;best=v}
  }
  return best;
 }

 // ---- messages to main ----
 function wake(){if(S.waiter){const w=S.waiter;S.waiter=null;w(take())}}
 function take(){
  const v=S.video;
  const msg={alive:true,media:S.media,href:String(win.location&&win.location.href||''),video:v?{duration:+v.duration||0,playing:!v.paused,drm:!!v.mediaKeys}:null,
   status:statusObject(),translate:S.outbox.splice(0,TRANSLATE_CHUNK),actions:S.actions.splice(0),
   needProvider:null,needOffset:null,lowConfidence:false};
  if(S.offsetAsk==='pending'){S.offsetAsk=true;msg.needOffset={media:S.media}}
  if(S.needSent==='pending'){S.needSent=true;msg.needProvider={duration:+(v&&v.duration)||0,media:S.media}}
  if(S.lowSent==='pending'){S.lowSent=true;msg.lowConfidence=true}
  return msg;
 }
 function hasNews(){return S.outbox.length||S.actions.length||S.needSent==='pending'||S.lowSent==='pending'||S.offsetAsk==='pending'||statusKey()!==S.lastStatusKey}
 function next(ms){
  return new Promise(resolve=>{
   if(hasNews()){S.lastStatusKey=statusKey();resolve(take());return}
   if(S.waiter)S.waiter(null);
   S.waiter=m=>{S.lastStatusKey=statusKey();resolve(m)};
   setTimeout(()=>{if(S.waiter){const w=S.waiter;S.waiter=null;w(take())}},Math.max(50,Math.min(5000,ms||1500)));
  });
 }
 function statusObject(){
  return {state:S.status,provider:S.providerState,source:S.source,release:S.release,
   sync:{method:S.sync.method,verified:!!S.sync.verified,confidence:Math.round((S.sync.confidence||0)*100)/100,
    offset:Math.round(S.manual*10)/10,fitOffset:Math.round(S.timing.offset*1000)/1000,scale:Math.round(S.timing.scale*100000)/100000},
   siteOn:!!config.siteOn,native:S.native?{kind:S.native.kind,lang:S.native.lang}:null};
 }
 function statusKey(){const s=statusObject();return [s.state,s.provider,s.source,s.sync.method,s.sync.verified,s.sync.offset,s.siteOn,s.native&&s.native.kind].join('|')}
 function setStatus(state){if(S.status!==state){S.status=state;showChip();wake()}}

 // ---- the site's own captions ----
 function captionTracks(v){
  const out=[];try{for(const t of v.textTracks||[])if(t&&(t.kind==='subtitles'||t.kind==='captions'))out.push(t)}catch{}
  return out;
 }
 // chooseTrack(tracks,translatable): Arabic first, else the one shown, else a translatable language (English first);
 // an untranslatable track is returned too, marked, for the auto-sync of a file from the subtitle sites.
 function chooseTrack(tracks,translatable){
  const ok=new Set(translatable||[]);
  const ar=tracks.find(t=>isArabicLang(t.language,t.label));
  if(ar)return {track:ar,lang:'ar',translate:false};
  const shown=tracks.find(t=>t.mode==='showing'&&ok.has(langOf(t)));
  const en=ok.has('en')?tracks.find(t=>langOf(t)==='en'||!langOf(t)&&/english|إنجليزي/i.test(t.label||'')):null;
  const any=tracks.find(t=>ok.has(langOf(t)));
  const pick=shown||en||any;
  if(pick)return {track:pick,lang:langOf(pick)||'en',translate:true};
  // No declared language (many sites): read it and decide by the text (main detects it).
  const unknown=ok.has('en')?tracks.find(t=>!langOf(t)):null;
  if(unknown)return {track:unknown,lang:'auto',translate:true};
  const ref=tracks.find(t=>t.mode==='showing')||tracks.find(t=>t.mode==='hidden')||tracks[0];
  return ref?{track:ref,lang:langOf(ref),translate:false,untranslatable:true}:null;
 }
 const stripTags=s=>String(s||'').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ')
  .split('\n').map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n');
 function trackCues(track){
  const list=[];let cues=null;try{cues=track.cues}catch{}
  if(!cues)return list;
  for(let i=0;i<cues.length;i++){const c=cues[i];const text=stripTags(c.text!=null?c.text:'');if(text)list.push({id:'t'+(+c.startTime).toFixed(3)+':'+hash(text),start:+c.startTime,end:+c.endTime,text})}
  return list;
 }
 function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(36)}
 // The text a caption box shows, with its line breaks (<br> and block children), from textContent only.
 function captionText(el){
  if(!el)return '';
  let out='';
  const walk=n=>{for(const c of n.childNodes||[]){
   if(c.nodeType===3)out+=c.nodeValue;
   else if(c.nodeType===1){const tag=c.tagName;if(tag==='BR'){out+='\n';continue}
    if(tag==='STYLE'||tag==='SCRIPT')continue;const block=/^(DIV|P|LI)$/.test(tag);if(block&&out&&!out.endsWith('\n'))out+='\n';walk(c);if(block)out+='\n'}}};
  walk(el);
  return out.split('\n').map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n');
 }
 function findCaptionBox(){
  const roots=[doc];if(S.video&&S.video.getRootNode){const r=S.video.getRootNode();if(r&&r!==doc)roots.push(r)}
  // The first box that shows text; an empty box of a player that is present is kept as a fallback.
  let empty=null;
  for(const root of roots)for(const sel of SELECTORS){try{const el=root.querySelector(sel);if(el){if(captionText(el))return {el,selector:sel,root};if(!empty)empty={el,selector:sel,root}}}catch{}}
  return empty;
 }
 function hideNative(selector){
  if(!S.hiddenStyle){S.hiddenStyle=doc.createElement('style');S.hiddenStyle.setAttribute('data-kinan-subtitles','');(doc.head||doc.documentElement).appendChild(S.hiddenStyle)}
  const rule=selector+'{opacity:0!important}';
  if(!S.hiddenStyle.textContent.includes(rule))S.hiddenStyle.textContent+=rule;
 }
 function restoreNative(){
  if(S.hiddenStyle){S.hiddenStyle.remove();S.hiddenStyle=null}
  for(const [t,mode] of S.restoreTracks){try{t.mode=mode}catch{}}
  S.restoreTracks=[];
 }
 function useTrack(choice){
  const t=choice.track;
  // A track in a language we cannot translate only lends its times (auto-sync of a file): it is loaded ('hidden' when
  // it was off) and the site keeps drawing it until a file is shown (hideForFile).
  if(choice.untranslatable){
   if(t.mode==='disabled'){S.restoreTracks.push([t,'disabled']);try{t.mode='hidden'}catch{}}
   S.native={kind:'track',lang:choice.lang,track:t,translate:false,untranslatable:true};S.trackCount=-1;return;
  }
  for(const other of captionTracks(S.video)){
   if(other.mode==='showing'){S.restoreTracks.push([other,'showing']);try{other.mode='hidden'}catch{}}
  }
  if(t.mode==='disabled'){S.restoreTracks.push([t,'disabled']);try{t.mode='hidden'}catch{}}
  S.native={kind:'track',lang:choice.lang,track:t,translate:choice.translate,untranslatable:!!choice.untranslatable};
  S.trackCount=-1;hideBoxes();if(!S.offsetAsk){S.offsetAsk='pending';wake()}
 }
 // Players that draw a track themselves (Vimeo, video.js, Shaka...) keep drawing it with the track 'hidden': their
 // caption boxes are made transparent too while ours shows.
 function hideBoxes(){
  const roots=[doc];if(S.video&&S.video.getRootNode){const r=S.video.getRootNode();if(r&&r!==doc)roots.push(r)}
  for(const root of roots)for(const sel of SELECTORS){try{if(root.querySelector(sel))hideNative(sel)}catch{}}
 }
 // A file is on screen: the site's own captions (in a language we could not translate) are hidden, still read for times.
 function hideForFile(){
  if(!S.video)return;
  for(const t of captionTracks(S.video))if(t.mode==='showing'){S.restoreTracks.push([t,'showing']);try{t.mode='hidden'}catch{}}
  hideBoxes();
 }
 // Called every housekeeping round: notices captions the site adds or turns on later.
 function detectNative(){
  const v=S.video;if(!v)return;
  const tracks=captionTracks(v);
  if(!S.native||S.native.kind!=='track'||S.native.untranslatable){
   const choice=chooseTrack(tracks,config.translatable);
   if(choice&&!choice.untranslatable){switchToNative();useTrack(choice)}
   else if(choice&&choice.untranslatable&&!S.native)useTrack(choice);
  }
  if(!S.native||S.native.untranslatable){
   const box=findCaptionBox();
   if(box&&captionText(box.el)){switchToNative();S.native={kind:'dom',lang:'auto',selector:box.selector,translate:true};hideNative(box.selector)}
  }
 }
 function switchToNative(){
  if(S.mode!=='native'){S.mode='native';S.rawCues=[];S.cues=CORE.prepare([]);S.timing={scale:1,offset:0};S.sync={method:'native',verified:true,confidence:1};S.source='native'}
 }
 // Track cues: whole when the site loaded them whole, else what it has buffered; texts near the playhead go first.
 function refreshTrackCues(t){
  const n=S.native;if(!n||n.kind!=='track')return;
  const list=trackCues(n.track);
  // A sliding (live, HLS) list keeps its size while its cues change: the ends are compared too.
  const mark=list.length?list.length+'|'+list[0].id+'|'+list[list.length-1].id:'0';
  if(mark!==S.trackCount){
   S.trackCount=mark;
   if(n.untranslatable){S.refs=list.map(c=>c.start);return}
   S.rawCues=list;S.cues=CORE.prepare(list);
   setStatus(n.translate&&!isArabicLang(n.lang)?'native-translated':'native-ar');
  }
  pump(t);
 }
 // The language the cues on screen need translating from; '' when they need none.
 const translateFrom=()=>S.mode==='provider'?S.fileFrom:S.native&&S.native.kind==='track'&&!S.native.untranslatable&&S.native.translate&&S.native.lang!=='ar'?S.native.lang:'';
 // Near the playhead first, then what is ahead, then what is behind (a seek back): the whole file or track when it is
 // all there, a growing window when a site adds cues as it buffers.
 function pump(t){
  const from=translateFrom();if(!from)return;
  if(S.flight.size){if(now()-S.flightAt<BATCH_LOST_MS)return;S.flight.clear()}
  const scale=S.timing.scale,offset=S.timing.offset+S.manual,s=(t-offset)/scale;
  const near=[],later=[],earlier=[];
  for(const c of S.cues.cues){
   if(S.requested.has(c.id)||S.translations.has(c.id)||isArabicText(c.text))continue;
   if(c.end>=s-2&&c.start<=s+LOOKAHEAD)near.push(c);else if(c.start>s)later.push(c);else earlier.push(c);
   if(near.length>=BATCH)break;
  }
  const picked=near.concat(later.slice(0,BATCH),earlier.slice(-BATCH).reverse()).slice(0,BATCH);
  if(!picked.length)return;
  S.flightAt=now();
  for(const c of picked){S.flight.add(c.id);request(c.id,c.text,from)}
 }
 function request(id,text,from){if(S.requested.has(id))return;S.requested.add(id);S.outbox.push({id:String(id),text,from:from||'auto'});wake()}
 // Player-drawn captions: a change of text closes the cue on screen and opens the next one at currentTime.
 function readDomCaptions(t){
  const n=S.native;if(!n||n.kind!=='dom')return;
  const box=findCaptionBox();const text=box?captionText(box.el):'';
  if(box&&box.selector!==n.selector){n.selector=box.selector;hideNative(box.selector)}
  if(text===S.lastText)return;
  S.lastText=text;
  if(S.domCue){S.domCue.end=t;S.domCue=null}
  if(!text){S.dirty=true;return}
  const id='d'+hash(text);
  S.domCue={id,start:t,end:t+3600,text};
  S.refs.push(t);if(S.refs.length>4000)S.refs.splice(0,1000);
  S.rawCues.push(S.domCue);if(S.rawCues.length>3000)S.rawCues.splice(0,500);
  S.cues=CORE.prepare(S.rawCues);
  if(isArabicText(text))setStatus('native-ar');else{setStatus('native-translated');if(!S.translations.has(id))request(id,text,'auto')}
  S.dirty=true;
 }

 // ---- a file from the subtitle sites ----
 // A reply names the video it was asked for; one for an earlier episode is refused.
 const stale=p=>!!p&&p.media!=null&&p.media!==S.media;
 function load(p){
  if(!p||!Array.isArray(p.cues)||stale(p))return false;
  if(S.mode==='native')return false;
  S.mode='provider';S.rawCues=p.cues;S.cues=CORE.prepare(p.cues);S.source=p.source||'provider';S.release=String(p.release||'').slice(0,160);
  S.translations=new Map();S.requested.clear();S.flight.clear();S.fileFrom=p.translate?'en':'';S.lowSent=false;S.fitAt=0;
  const last=S.cues.cues.length?S.cues.cues[S.cues.cues.length-1].end:0;
  const v=S.video,scale=p.timing&&p.timing.scale>0?p.timing.scale:CORE.durationScale(last,v&&v.duration);
  S.timing={scale,offset:p.timing&&Number.isFinite(p.timing.offset)?p.timing.offset:0};
  S.manual=Number.isFinite(p.manual)?p.manual:0;
  S.sync={method:p.timing&&p.timing.verified?'remembered':scale!==1?'duration':'none',verified:!!(p.timing&&p.timing.verified),confidence:0};
  setStatus(p.translate?'provider-translated':p.lang!=='ar'?'no-translator':p.translated?'provider-translated':'provider-ar');S.providerState='found';
  S.dirty=true;hideForFile();startAudioSync();pump(+(v&&v.currentTime)||0);wake();
  return true;
 }
 function providerStatus(st){if(stale(st))return;S.providerState=String(st&&st.state||'');if(S.mode!=='native'&&S.providerState&&S.providerState!=='found')setStatus(S.providerState);wake()}
 function translated(list){
  // A file's cue ids are numbers; they cross to main and back as strings.
  for(const item of Array.isArray(list)?list:[]){if(item&&typeof item.id==='string'&&typeof item.text==='string'){const id=S.mode==='provider'&&/^\d+$/.test(item.id)?+item.id:item.id;S.translations.set(id,item.text);S.flight.delete(id)}}
  S.dirty=true;if(S.video)pump(+S.video.currentTime||0);
 }
 // The correction saved for this film or episode, for a site's own track (a file brings its own in load()).
 function savedOffset(p){if(!p||stale(p)||S.manual||!Number.isFinite(p.manual))return;S.manual=p.manual;S.dirty=true}
 // Auto-sync for a file: the reference starts (captions in a language we cannot translate, or speech onsets) are
 // fitted every few seconds once there are enough of them; a fit is taken only when it is confident.
 function syncRound(){
  // A correction made by hand wins: a fit applied under it would count the same delay twice.
  if(S.mode!=='provider'||S.manual||!S.refs.length)return;
  const n=S.refs.length;if(n<8||n-S.fitAt<4)return;S.fitAt=n;
  const audio=S.sync.method==='audio'||S.sync.method==='audio-pending';
  const fit=CORE.fitTiming(S.cues.cues.map(c=>c.start),S.refs,{tolerance:audio?0.6:0.3,minPairs:audio?15:8});
  if(fit.confidence>=(audio?0.45:0.5)&&fit.inliers>=(audio?15:8)){
   S.timing={scale:fit.scale,offset:fit.offset};S.sync={method:audio?'audio':'native-ref',verified:true,confidence:fit.confidence};S.dirty=true;
   S.actions.push({type:'fit',scale:fit.scale,offset:fit.offset,confidence:fit.confidence});wake();
  }else if(n>=(audio?60:25)&&fit.confidence<0.3&&!S.lowSent){S.lowSent='pending';S.sync={...S.sync,confidence:fit.confidence};wake()}
 }
 // Speech onsets through WebAudio, only where the audio can be read: no DRM (MediaKeys) and a source of this origin
 // (blob: from MSE, or same-origin). A cross-origin source without CORS would play silence through the graph, so it is
 // never touched. The element is routed analyser -> speakers, so the sound stays as it was.
 function startAudioSync(){
  const v=S.video;if(!v)return;
  // The element's audio graph is made once; the next episode in it only starts a fresh onset list.
  if(S.audio){if(!S.audio.failed&&!S.refs.length){S.onsets=CORE.createOnsetDetector({});S.refs=S.onsets.onsets;S.sync={method:'audio-pending',verified:false,confidence:0}}return}
  // Captions in a language that cannot be translated still give exact times to fit the file against.
  if(S.native&&S.native.untranslatable){S.refs=trackCues(S.native.track).map(c=>c.start);S.sync={method:'native-ref',verified:false,confidence:0};return}
  if(!config.audioSync)return;
  if(v.mediaKeys){S.sync={...S.sync,drm:true};return}
  let same=false;try{const src=String(v.currentSrc||v.src||'');same=src.startsWith('blob:')?new URL(src.slice(5)).origin===win.location.origin:new URL(src,win.location.href).origin===win.location.origin||v.crossOrigin!=null}catch{}
  if(!same||typeof win.AudioContext!=='function')return;
  try{
   const ctx=new win.AudioContext(),source=ctx.createMediaElementSource(v),analyser=ctx.createAnalyser();
   analyser.fftSize=1024;source.connect(analyser);analyser.connect(ctx.destination);
   const bins=new Float32Array(analyser.frequencyBinCount),hz=ctx.sampleRate/analyser.fftSize;
   const lo=Math.floor(300/hz),hi=Math.ceil(3400/hz);
   S.onsets=CORE.createOnsetDetector({});S.audio={ctx,analyser,bins,lo,hi};S.refs=S.onsets.onsets;
   S.sync={method:'audio-pending',verified:false,confidence:0};
  }catch{S.audio={failed:true}}
 }
 function audioTick(t){
  const a=S.audio;if(!a||a.failed||!S.video||S.video.paused)return;
  a.analyser.getFloatFrequencyData(a.bins);
  let sum=0;for(let i=a.lo;i<=a.hi;i++)sum+=Math.pow(10,a.bins[i]/10);
  S.onsets.push(t,Math.min(1,Math.sqrt(sum/(a.hi-a.lo+1))*10));
 }

 // ---- rendering ----
 function ensureOverlay(){
  if(S.host&&S.host.isConnected)return;
  S.host=doc.createElement('kinan-subtitles');
  S.host.style.cssText='position:fixed;left:0;top:0;right:auto;bottom:auto;width:0;height:0;margin:0;border:0;padding:0;background:transparent;overflow:visible;pointer-events:none;z-index:2147483647;contain:layout style;display:block';
  S.root=S.host.attachShadow?S.host.attachShadow({mode:'closed'}):S.host;
  const style=doc.createElement('style');
  // The look of Netflix's Arabic subtitles (its Timed Text Style Guide: Arial as the proportional sans-serif, white, sized
  // to the picture so about 42 characters fit across; on the web, no box, a soft dark shadow and a thin outline). A box
  // behind the text is the user's choice (Settings: line background), hugging each line.
  style.textContent=':host{all:initial}.box{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;'+
   'pointer-events:none;font-family:Arial,"Segoe UI","Noto Sans Arabic","Noto Naskh Arabic",Tahoma,sans-serif;font-weight:400;transition:padding-bottom .25s}'+
   '.line{max-width:88%;margin-top:.06em;color:#fff;line-height:1.35;text-align:center;white-space:pre-wrap;overflow-wrap:break-word;unicode-bidi:plaintext;'+
   'text-shadow:0 0 4px rgba(0,0,0,.9),0 2px 3px rgba(0,0,0,.9),-1px 0 0 rgba(0,0,0,.55),1px 0 0 rgba(0,0,0,.55),0 -1px 0 rgba(0,0,0,.55),0 1px 0 rgba(0,0,0,.55)}'+
   '.line span{padding:.04em .3em;border-radius:.12em;-webkit-box-decoration-break:clone;box-decoration-break:clone}.line.wait{opacity:.6}'+
   '.chip{position:absolute;top:12px;inset-inline-start:12px;display:flex;gap:6px;align-items:center;pointer-events:none;font:12px/1.4 "Segoe UI",Tahoma,sans-serif;'+
   'color:#fff;background:rgba(20,20,24,.78);border-radius:999px;padding:4px 6px 4px 10px;opacity:0;transition:opacity .2s;backdrop-filter:blur(6px)}'+
   '.chip.on{opacity:1;pointer-events:auto}.chip button{all:unset;cursor:pointer;min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:rgba(255,255,255,.14);text-align:center}'+
   '.chip button:hover,.chip button:focus-visible{background:rgba(255,255,255,.3)}.dot{width:7px;height:7px;border-radius:50%;background:#f5a524}.dot.ok{background:#3ccf7a}';
  S.box=doc.createElement('div');S.box.className='box';
  S.chip=doc.createElement('div');S.chip.className='chip';S.chip.setAttribute('dir',config.lang==='ar'?'rtl':'ltr');
  S.root.appendChild(style);S.root.appendChild(S.box);S.root.appendChild(S.chip);
  for(const type of ['pointerdown','mousedown','click','dblclick','pointerup','mouseup'])S.host.addEventListener(type,e=>e.stopPropagation());
  S.chip.addEventListener('click',onChip);
  placeHost();
 }
 function placeHost(){
  const fs=doc.fullscreenElement;
  const parent=fs&&fs.tagName!=='VIDEO'?fs:doc.documentElement;
  if(!S.host)return;
  if(S.host.parentNode!==parent)parent.appendChild(S.host);
  // A fullscreen <video> cannot hold children and covers every z-index: a popover opened after it is drawn above it.
  const top=!!(fs&&fs.tagName==='VIDEO'&&S.host.showPopover);
  if(top&&!S.host.hasAttribute('popover')){S.host.setAttribute('popover','manual');try{S.host.showPopover()}catch{}}
  else if(!top&&S.host.hasAttribute('popover')){try{S.host.hidePopover()}catch{}S.host.removeAttribute('popover')}
 }
 function layout(){
  const v=S.video;if(!v||!S.host)return null;
  const r=v.getBoundingClientRect();
  const st=S.host.style,px=x=>Math.round(x)+'px';
  if(st.left!==px(r.left))st.left=px(r.left);if(st.top!==px(r.top))st.top=px(r.top);
  if(st.width!==px(r.width))st.width=px(r.width);if(st.height!==px(r.height))st.height=px(r.height);
  // Above the player's controls while they are likely shown (pointer moved within 2.5 s or paused).
  const controls=v.paused||now()-S.pointerAt<2500;
  const pad=px(r.height*(controls?0.17:0.08));if(S.box.style.paddingBottom!==pad)S.box.style.paddingBottom=pad;
  return r;
 }
 // Size from the picture's width: about 42 characters across (width/42*1.1), times the size setting, kept between
 // 14 px and 9% of the height (a very wide, short player).
 const FONT={small:0.85,normal:1,large:1.18,xl:1.38};
 const fontPx=(r,size)=>Math.round(Math.max(14,Math.min(r.height*0.09,r.width/42*1.1*(FONT[size]||1))));
 // At most two lines on screen, as on Netflix: overlapping cues each become one line, the newest two kept.
 function twoLines(items){
  const lines=items.reduce((n,x)=>n+x.text.split('\n').length,0);
  if(lines<=2)return items;
  return items.slice(-2).map(x=>({...x,text:items.length>1?x.text.replace(/\n/g,' '):x.text.split('\n').slice(0,1).concat(x.text.split('\n').slice(1).join(' ')).join('\n')}));
 }
 function render(t,force){
  if(!config.siteOn||S.mode==='idle'){if(S.box&&S.lastShown){S.box.textContent='';S.lastShown=''}return}
  ensureOverlay();
  const r=layout();if(!r)return;
  const timing={scale:S.timing.scale,offset:S.timing.offset+S.manual};
  let lines=CORE.cuesAt(S.cues,t,timing);
  if(S.native&&S.native.kind==='dom')lines=S.domCue?[S.domCue]:[];
  const shown=twoLines(lines.map(c=>{const tr=S.translations.get(c.id);return {text:tr||c.text,wait:!tr&&!!(S.mode==='provider'?S.fileFrom:S.native&&S.native.translate)&&!isArabicText(c.text)}}));
  const key=shown.map(x=>x.text+(x.wait?'~':'')).join('\n--\n')+'|'+Math.round(r.width)+'x'+Math.round(r.height)+'|'+config.fontSize+'|'+config.background;
  if(key===S.lastShown&&!force&&!S.dirty)return;
  S.lastShown=key;S.dirty=false;S.lastRender={t,ids:lines.map(c=>c.id)};
  S.box.textContent='';S.box.style.fontSize=fontPx(r,config.fontSize)+'px';
  const bg=Math.max(0,Math.min(1,(+config.background||0)/100));
  for(const item of shown){
   const line=doc.createElement('div');line.className='line'+(item.wait?' wait':'');
   line.setAttribute('dir',isArabicText(item.text)?'rtl':'auto');
   const span=doc.createElement('span');span.textContent=item.text;
   if(bg>0)span.style.background='rgba(0,0,0,'+bg+')';
   line.appendChild(span);S.box.appendChild(line);
  }
 }
 // ---- the chip and the shortcuts ----
 function syncLabel(){
  if(S.mode==='native')return label('vsubSyncVerified','Sync verified');
  return S.sync.verified?label('vsubSyncVerified','Sync verified'):label('vsubSyncNot','Sync not verified');
 }
 const STATE_KEYS={'native-ar':'vsubStNative','native-translated':'vsubStNativeTr',searching:'vsubStSearching','provider-ar':'vsubStProviderAr',
  'provider-translated':'vsubStProviderTr','not-found':'vsubStNotFound','not-found-partial':'vsubStNotFoundPartial',unreachable:'vsubStUnreachable',
  'no-key':'vsubStNoKey','no-provider':'vsubStNoKey',blocked:'vsubStUnreachable',unidentified:'vsubStUnidentified',error:'vsubStError',quota:'vsubStQuota',translating:'vsubStTranslating','no-translator':'vsubNoTranslator',idle:'vsubStIdle'};
 function showChip(){
  if(!S.video||!S.chip&&(ensureOverlay(),!S.chip))return;
  const on=!!config.siteOn;
  const state=on?label(STATE_KEYS[S.status]||'vsubStIdle',S.status):label('vsubOff','Off');
  const offset=S.manual?(S.manual>0?'+':'')+S.manual.toFixed(1)+'s':'';
  S.chip.textContent='';
  const dot=doc.createElement('span');dot.className='dot'+(S.mode==='native'||S.sync.verified?' ok':'');
  const text=doc.createElement('span');text.textContent=label('vsubTitle','Arabic subtitles')+' · '+state+(on&&S.mode!=='idle'?' · '+syncLabel():'')+(offset?' · '+offset:'');
  const mk=(act,txt,title)=>{const b=doc.createElement('button');b.type='button';b.dataset.act=act;b.textContent=txt;b.title=title;b.setAttribute('aria-label',title);return b};
  S.chip.append(dot,text);
  if(on&&canShift())S.chip.append(mk('minus','−',label('vsubEarlier','Earlier 0.1 s')+' (Alt+[)'),mk('plus','+',label('vsubLater','Later 0.1 s')+' (Alt+])'));
  S.chip.append(mk('toggle',on?label('vsubTurnOff','Turn off'):label('vsubTurnOn','Turn on'),label('vsubSiteToggle','On this site')));
  S.chip.classList.add('on');holdChip();
 }
 function holdChip(){clearTimeout(S.chipTimer);S.chipTimer=setTimeout(()=>S.chip&&S.chip.classList.remove('on'),4000)}
 // Captions the player draws itself are shown as they appear: there is no clock of theirs to shift.
 const canShift=()=>S.mode!=='idle'&&!(S.native&&S.native.kind==='dom');
 // The chip fades after a few seconds; the pointer over the video brings it (and its ± buttons) back.
 function pointerMoved(e){
  S.pointerAt=now();
  if(!S.video||!config.siteOn||S.mode==='idle'||!S.chip)return;
  const r=S.video.getBoundingClientRect();
  if(e&&(e.clientX<r.left||e.clientX>r.left+r.width||e.clientY<r.top||e.clientY>r.top+r.height))return;
  if(S.chip.classList.contains('on'))holdChip();else showChip();
 }
 function nudge(delta){
  if(delta===0)S.manual=0;else S.manual=Math.round((S.manual+delta)*10)/10;
  // Saved whole: next time there is no fit under it (it does not run over a hand correction).
  S.actions.push({type:'offset',offset:delta===0?0:Math.round((S.timing.offset+S.manual)*10)/10,scale:S.timing.scale});S.dirty=true;showChip();wake();
 }
 function onChip(e){
  const b=e.target&&e.target.closest?e.target.closest('button'):null;if(!b)return;
  e.preventDefault();
  if(b.dataset.act==='minus')nudge(-0.1);else if(b.dataset.act==='plus')nudge(0.1);
  else if(b.dataset.act==='toggle'){setSite(!config.siteOn);S.actions.push({type:'site',on:config.siteOn});wake()}
 }
 function setSite(on){
  config.siteOn=!!on;
  if(!on){restoreNative();S.requested.clear();S.flight.clear();S.outbox=[];S.offsetAsk=false;S.fileFrom='';S.native=null;S.mode='idle';S.status='off';S.rawCues=[];S.cues=CORE.prepare([]);S.needSent=false;if(S.box)S.box.textContent=''}
  else{S.status='idle';S.needSent=false}
  S.dirty=true;showChip();
 }
 function onKey(e){
  if(!e.altKey||e.ctrlKey||e.metaKey||!S.video||!config.siteOn||!canShift())return;
  const step=e.shiftKey?1:0.1;
  if(e.code==='BracketLeft')nudge(-step);else if(e.code==='BracketRight')nudge(step);else if(e.code==='Backslash')nudge(0);else return;
  e.preventDefault();e.stopImmediatePropagation();
 }
 // ---- the loop ----
 function tick(){
  const v=S.video;if(!v)return;
  const t=+v.currentTime||0;
  if(config.siteOn){
   if(S.native&&S.native.kind==='dom')readDomCaptions(t);
   if(S.audio)audioTick(t);
   render(t,false);
  }
 }
 function frame(){S.raf=0;try{tick()}catch{}if(S.video&&(!doc.hidden))S.raf=win.requestAnimationFrame(frame)}
 // The address without what changes while one video plays (time stamps, tracking); the episode parameters and a
 // hash route stay.
 function pageKey(href){
  const base=href.split(/[?#]/)[0],hash=/#[!/].*/.exec(href);let q='';
  try{const p=new URL(href).searchParams;for(const k of ['v','ep','episode','e','season','s'])if(p.has(k))q+='&'+k+'='+p.get(k)}catch{}
  return base+q+(hash?hash[0]:'');
 }
 function housekeeping(){
  const v=mainVideo();
  // Players reuse one <video> for the next episode: a new source or page path is another video too.
  const key=v?String(v.currentSrc||v.src||'')+'|'+pageKey(String(win.location&&win.location.href||'')):'';
  if(v!==S.video||key!==S.mediaKey){
   const same=v===S.video;
   if(S.video)restoreNative();
   S.media++;S.mediaKey=key;S.providerState='';S.release='';S.source='';S.fitAt=0;S.trackCount=-1;S.timing={scale:1,offset:0};S.lastShown='';S.dirty=true;
   if(S.box)S.box.textContent='';
   S.video=v;S.native=null;S.mode='idle';S.rawCues=[];S.cues=CORE.prepare([]);S.translations=new Map();S.requested.clear();S.flight.clear();S.fileFrom='';S.offsetAsk=false;S.refs=[];S.needSent=false;S.lowSent=false;
   S.domCue=null;S.lastText='';S.manual=0;S.sync={method:'none',verified:false,confidence:0};if(!same)S.audio=null;S.playSince=0;S.status='idle';
   wake();
  }
  if(!v||!config.siteOn)return;
  if(!v.paused&&!S.playSince)S.playSince=now();
  detectNative();
  const t=+v.currentTime||0;
  if(S.native&&S.native.kind==='track'){refreshTrackCues(t);if(!S.native.untranslatable)hideBoxes()}
  if(S.mode==='provider')pump(t);
  // No captions of its own a few seconds into playback: ask main for a file (once per video).
  if(S.mode==='idle'&&!S.needSent&&S.playSince&&now()-S.playSince>3000&&(v.duration||0)>=120&&(!S.native||S.native.untranslatable)){
   S.needSent='pending';setStatus('searching');wake();
  }
  syncRound();
  if(!S.raf&&!doc.hidden)S.raf=win.requestAnimationFrame(frame);
 }
 function install(cfg){
  configure(cfg);
  if(S.housekeep)return true;
  // Paused while the tab is hidden (captions are not on screen); picks up again on the next tick once shown.
  S.housekeep=setInterval(()=>{if(doc.hidden)return;try{housekeeping()}catch{}},500);
  win.addEventListener('keydown',onKey,true);
  doc.addEventListener('fullscreenchange',()=>{placeHost();S.dirty=true});
  doc.addEventListener('pointermove',pointerMoved,{passive:true,capture:true});
  doc.addEventListener('visibilitychange',()=>{if(!doc.hidden&&!S.raf&&S.video)S.raf=win.requestAnimationFrame(frame)});
  win.addEventListener('pagehide',()=>{restoreNative();if(S.waiter){const w=S.waiter;S.waiter=null;w({alive:false})}});
  housekeeping();
  return true;
 }
 function configure(cfg){
  const before=config.siteOn;
  config={...config,...(cfg&&typeof cfg==='object'?cfg:{})};
  if(cfg&&'siteOn' in cfg&&before!==config.siteOn)setSite(config.siteOn);
  if(S.chip)S.chip.setAttribute('dir',config.lang==='ar'?'rtl':'ltr');
  S.dirty=true;
 }
 return {install,configure,next,load,translated,providerStatus,savedOffset,
  // Seen by the QA only (the page world has no reason to call these).
  _:{S,tick,housekeeping,placeHost,chooseTrack,captionText,findCaptionBox,readDomCaptions,refreshTrackCues,render,nudge,syncRound,mainVideo,take}};
}

// The script main injects: core, title reader and engine as text, one engine per document.
function pageScript(){
 return '(()=>{if(window.__kinanSubs)return true;const CORE=('+subtitleCore.toString()+')();'+
  'const identify='+identifyVideo.toString()+';'+
  'const engine=('+subtitleEngine.toString()+')({window,document,CORE,identify,selectors:'+JSON.stringify(CAPTION_SELECTORS)+'});'+
  'window.__kinanSubs={...engine,identify:()=>identify(document,location.href)};return true})()';
}
module.exports={WORLD,CAPTION_SELECTORS,subtitleEngine,pageScript};
