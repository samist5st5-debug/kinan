'use strict';
// Video subtitles (Arabic subtitles for any video), the main-process side: settings, the secrets, and the service that
// runs one loop per tab with a playing video. The page side is video-subtitles-page.js (sources, sync, rendering); the
// subtitle sites are subtitle-providers.js; files are read by subtitle-format.js; on-device translation is
// local-translate.js. A private window never gets any of it (main.js never attaches one; the channels refuse it).
//
// Settings (store.videoSubtitles), all but `secrets` shown to Settings:
//   enabled, fontSize (small|normal|large|xl), background (0..100, opacity of a box behind each line; 0 = none,
//   the default: white text with a shadow, like Netflix), audioSync,
//   providers (order of the subtitle sites), proxy (https base, optional), sites {host:false} (off on a site),
//   offsets {titleKey:{offset}} (a hand correction per film or episode, at most 300)
//   secrets   the SubDL key, the OpenSubtitles key and the OpenSubtitles sign-in, as one safeStorage-encrypted blob
//             (base64), the same pattern as browser-vpn-setup.js and field-memory.js. Without OS encryption they are
//             not saved at all. They are read in this process only, for a request, and never sent to a page or to
//             the shell: Settings learns only whether each one is set (publicSettings()).
const fs=require('node:fs'),path=require('node:path');
const PROVIDERS=require('./subtitle-providers.js');
const FORMAT=require('./subtitle-format.js');
const CORE=require('./subtitle-core.js');
const {titleKey}=require('./video-title.js');
const SAFE=require('../safe-crypto.js');
const {WORLD,pageScript}=require('./video-subtitles-page.js');
const {detectTextDirection}=require('../translation/local-translate.js');

const FONT_SIZES=['small','normal','large','xl'];
const BACKGROUNDS=[0,25,40,60,75,90];
const MAX_SITES=500,MAX_OFFSETS=300,MAX_CACHE_FILES=300,MAX_DOWNLOADS=4;
const HOST_RE=/^[a-z0-9.-]{1,253}$/;
const DEFAULTS=Object.freeze({enabled:true,fontSize:'normal',background:0,audioSync:true,providers:['subdl','opensubtitles'],proxy:'',sites:{},offsets:{},secrets:''});

const cleanProxy=v=>{const s=String(v||'').trim();if(!s)return '';try{const u=new URL(s.replace('{url}','x'));return u.protocol==='https:'&&!u.username&&!u.password?s.slice(0,400):''}catch{return ''}};
function normalizeSettings(input){
 const s=input&&typeof input==='object'&&!Array.isArray(input)?input:{};
 const providers=Array.isArray(s.providers)?[...new Set(s.providers.filter(p=>PROVIDERS.PROVIDERS.includes(p)))]:[...DEFAULTS.providers];
 const sites={};
 if(s.sites&&typeof s.sites==='object'&&!Array.isArray(s.sites))for(const [host,on] of Object.entries(s.sites).slice(-MAX_SITES))if(HOST_RE.test(host)&&typeof on==='boolean')sites[host]=on;
 const offsets={};
 if(s.offsets&&typeof s.offsets==='object'&&!Array.isArray(s.offsets))for(const [key,v] of Object.entries(s.offsets).slice(-MAX_OFFSETS)){
  if(typeof key!=='string'||key.length>200||!/^(tv|movie):/.test(key))continue;
  const offset=Number(v?.offset),scale=Number(v?.scale);
  // scale: the frame-rate correction the hand correction was made over, kept only when there is one.
  if(Number.isFinite(offset)&&Math.abs(offset)<=600)offsets[key]={offset:Math.round(offset*10)/10,...(scale>0.9&&scale<1.1&&Math.abs(scale-1)>1e-4?{scale:Math.round(scale*100000)/100000}:{})};
 }
 return {
  enabled:s.enabled!==false,
  fontSize:FONT_SIZES.includes(s.fontSize)?s.fontSize:'normal',
  background:BACKGROUNDS.includes(s.background)?s.background:0,   // no box by default (the Netflix look)
  audioSync:s.audioSync!==false,
  providers:providers.length?providers:[...DEFAULTS.providers],
  proxy:cleanProxy(s.proxy),sites,offsets,
  secrets:typeof s.secrets==='string'&&s.secrets.length<20000?s.secrets:''
 };
}
const hostOf=url=>{try{const u=new URL(url);return /^https?:$/.test(u.protocol)?u.hostname.replace(/^www\./,'').toLowerCase():''}catch{return ''}};
const siteOn=(settings,host)=>settings.enabled&&settings.sites[host]!==false;

// The secrets blob: {subdlKey,osKey,osUser,osPassword}, encrypted with safeStorage (Electron), never in plain text.
// Through safe-crypto.js (the async safeStorage API): read() answers what is already decrypted (main decrypts the blob at
// start), write() is async and decrypts the stored blob first so a save keeps the other keys (an unreadable blob starts
// empty, as before).
function createSecretStore({safeStorage,getBlob,setBlob}){
 const available=()=>SAFE.available(safeStorage);
 const parse=text=>{try{const v=JSON.parse(text);return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}};
 function read(){
  const blob=getBlob();if(!blob||!available())return {};
  const text=SAFE.peek(safeStorage,blob);return text===undefined?{}:parse(text);
 }
 async function write(patch){
  if(!await SAFE.ready(safeStorage))return {ok:false,error:'no-encryption'};
  const blob=getBlob();let current={};
  if(blob){try{current=parse(await SAFE.decrypt(safeStorage,blob))}catch{current={}}}
  const next={...current};
  for(const field of ['subdlKey','osKey','osUser','osPassword'])if(typeof patch[field]==='string'){
   const value=patch[field].trim().slice(0,field==='osPassword'?256:200);
   if(value)next[field]=value;else delete next[field];
  }
  const empty=!Object.keys(next).length;
  let encrypted='';
  if(!empty)try{encrypted=await SAFE.encrypt(safeStorage,JSON.stringify(next))}catch{return {ok:false,error:'no-encryption'}}
  return setBlob(encrypted)?{ok:true}:{ok:false,error:'save-failed'};
 }
 return {read,write,available};
}
// What Settings is shown: the settings without the blob, and which secrets are set (never their values).
function publicSettings(settings,secrets,encryption){
 const {secrets:_blob,...rest}=normalizeSettings(settings);
 return {...rest,subdlKeySet:!!secrets.subdlKey,osKeySet:!!secrets.osKey,osUser:String(secrets.osUser||''),osPasswordSet:!!secrets.osPassword,encryption:!!encryption};
}
// applyPatch(settings,patch): the settings after one change from Settings or from the page's chip (secrets apart).
function applyPatch(current,patch){
 const now=normalizeSettings(current),p=patch&&typeof patch==='object'&&!Array.isArray(patch)?patch:{};
 const next={...now,sites:{...now.sites},offsets:{...now.offsets}};
 if(typeof p.enabled==='boolean')next.enabled=p.enabled;
 if(typeof p.audioSync==='boolean')next.audioSync=p.audioSync;
 if(FONT_SIZES.includes(p.fontSize))next.fontSize=p.fontSize;
 if(BACKGROUNDS.includes(p.background))next.background=p.background;
 if(Array.isArray(p.providers))next.providers=p.providers;
 if(typeof p.proxy==='string')next.proxy=cleanProxy(p.proxy);
 if(p.site&&HOST_RE.test(String(p.site.host||''))&&typeof p.site.on==='boolean'){
  // A site back on is the default again (removed), so the list holds only sites turned off.
  if(p.site.on)delete next.sites[p.site.host];else next.sites[p.site.host]=false;
 }
 if(typeof p.siteRemove==='string')delete next.sites[p.siteRemove];
 if(p.offset&&typeof p.offset.key==='string'&&/^(tv|movie):/.test(p.offset.key)&&Number.isFinite(p.offset.offset)){
  if(Math.abs(p.offset.offset)<0.05)delete next.offsets[p.offset.key];else next.offsets[p.offset.key]={offset:p.offset.offset,scale:p.offset.scale};
 }
 if(p.clearOffsets===true)next.offsets={};
 if(p.reset===true)return normalizeSettings({...DEFAULTS,secrets:now.secrets});
 return normalizeSettings(next);
}

// The on-disk cache: one JSON per film/episode (cues, source, release; no key, no address), oldest pruned.
function createCache(dir){
 const file=key=>path.join(dir,PROVIDERS.cacheName(['v1',key])+'.json');
 return {
  get(key){try{const v=JSON.parse(fs.readFileSync(file(key),'utf8'));return v&&v.key===key&&Array.isArray(v.cues)?v:null}catch{return null}},
  set(key,value){
   try{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file(key),JSON.stringify({...value,key,savedAt:Date.now()}));
    const names=fs.readdirSync(dir).filter(n=>n.endsWith('.json'));
    if(names.length>MAX_CACHE_FILES){const by=names.map(n=>({n,t:fs.statSync(path.join(dir,n)).mtimeMs})).sort((a,b)=>a.t-b.t);
     for(const x of by.slice(0,names.length-MAX_CACHE_FILES))fs.rmSync(path.join(dir,x.n),{force:true})}
    return true}catch{return false}
  },
  clear(){try{fs.rmSync(dir,{recursive:true,force:true});return true}catch{return false}}
 };
}

// resolveSubtitles(): a file for a video with no captions of its own. Arabic first; an English one is returned at once,
// marked `translate`: the page asks for its lines a few at a time, the playhead's first (translating a whole film
// first kept the screen empty for 43 s). Candidates come back ranked; at most MAX_DOWNLOADS are fetched, the first that reads and fits the
// running time wins (the rest stay for "try the next release" when the auto-sync is not confident).
async function resolveSubtitles({providers,info,duration,translator,cache,skip=new Set(),onStatus=()=>{},secrets=[]}){
 const toArabic=lang=>lang==='en'&&!!translator?.available?.('en','ar');
 const key=titleKey(info);
 if(!key)return {status:'unidentified'};
 if(!skip.size){const saved=cache?.get(key);if(saved){
  const {cues,lang}=saved;
  return {status:'found',key,cues,lang,translated:!!saved.translated,translate:toArabic(lang),release:saved.release,provider:saved.provider,id:saved.id,cached:true,rest:[]};
 }}
 onStatus('searching');
 const found=await PROVIDERS.searchAll(providers,info,{languages:['ar','en']});
 if(found.status!=='found')return {status:found.status,key,report:found.report};
 const ranked=PROVIDERS.rankCandidates(found.candidates,info,{site:info.site}).filter(c=>!skip.has(c.id));
 const provider=providers.find(p=>p.id===found.provider);
 let best=null,tries=0,lastError='error';
 for(const c of ranked){
  if(tries>=MAX_DOWNLOADS)break;tries++;
  const got=await provider.download(c);
  if(got.result!=='ok'){lastError=got.result;if(['quota','auth','network','blocked'].includes(got.result))break;continue}
  let parsed;try{parsed=await FORMAT.readSubtitleFile(got.bytes,{season:info.season,episode:info.episode,name:c.fileName})}catch{continue}
  const fit=PROVIDERS.spanScore(parsed.cues,duration);
  const score=c.score+fit;
  if(!best||score>best.score)best={c,parsed,score};
  if(fit>=0)break;
 }
 if(!best)return {status:lastError==='quota'?'quota':['network','blocked'].includes(lastError)?'unreachable':'error',key,report:found.report};
 const cues=best.parsed.cues,translated=false;let lang=best.c.lang;
 // A file labelled English may really be Arabic (mislabelled uploads); the text decides.
 if(lang!=='ar'&&detectTextDirection(cues.slice(0,40).map(c=>c.text).join(' '))?.from==='ar')lang='ar';
 const release=PROVIDERS.redact(PROVIDERS.stripKey(best.c.release),secrets);
 const result={status:'found',key,cues,lang,translated,translate:toArabic(lang),release,provider:best.c.provider,id:best.c.id,rest:ranked.filter(c=>c.id!==best.c.id).map(c=>c.id)};
 cache?.set(key,{cues,lang,translated,release,provider:best.c.provider,id:best.c.id});
 return result;
}

// createVideoSubtitlesService: main.js hands it the tabs to look at (scan) and it keeps one loop per page.
//   getSettings()/saveSettings(next)  store.videoSubtitles;  secrets  createSecretStore(...)
//   fetcher  service fetch (Chromium network, the in-browser VPN when on);  translator  local-translate.js
//   labels() the page's strings in the interface language;  cacheDir;  userAgent
function createVideoSubtitlesService({getSettings,saveSettings,secrets,fetcher,translator,labels=()=>({}),cacheDir,userAgent='KINAN Browser',
 translatableLanguages=['en','fr','es','de','it','pt','tr','ru','nl','pl','fa','ur','hi','id','ja','ko','zh']}){
 const settings=()=>normalizeSettings(getSettings());
 const pages=new Map();            // webContents id -> {wc,loop,key,rest,info,...}
 const cache=createCache(cacheDir);
 const translations=new Map();     // text -> Arabic, shared by every page (a rerun of an episode costs nothing)
 const requester=PROVIDERS.createRequester({fetcher,getProxy:()=>settings().proxy});
 function providerList(){
  const list={
   subdl:PROVIDERS.createSubdl({request:requester,getKey:()=>secrets.read().subdlKey||''}),
   opensubtitles:PROVIDERS.createOpenSubtitles({request:requester,getKey:()=>secrets.read().osKey||'',userAgent,
    getLogin:()=>{const v=secrets.read();return v.osUser&&v.osPassword?{username:v.osUser,password:v.osPassword}:null}})
  };
  return settings().providers.map(id=>list[id]).filter(Boolean);
 }
 const secretValues=()=>{const s=secrets.read();return [s.subdlKey,s.osKey,s.osPassword].filter(Boolean)};
 function translatable(){return translatableLanguages.filter(l=>{try{return translator?.available?.(l,'ar')}catch{return false}})}
 function pageConfig(url){
  const s=settings(),host=hostOf(url);
  return {lang:labels().__lang||'ar',labels:labels(),fontSize:s.fontSize,background:s.background,audioSync:s.audioSync,siteOn:siteOn(s,host),translatable:translatable()};
 }
 const run=(wc,code)=>wc.executeJavaScriptInIsolatedWorld(WORLD,[{code}]);
 async function translateBatch(list){
  // Group by language; 'auto' is decided by the text (Arabic passes through, Latin is taken as English).
  const out=[],groups=new Map();
  for(const item of list){
   const known=translations.get(item.text);if(known!=null){out.push({id:item.id,text:known});continue}
   let from=item.from;
   if(from==='auto'){const d=detectTextDirection(item.text);from=d?.from==='ar'?'ar':'en'}
   if(from==='ar'){out.push({id:item.id,text:item.text});continue}
   if(!groups.has(from))groups.set(from,[]);groups.get(from).push(item);
  }
  for(const [from,items] of groups){
   if(!translator?.available?.(from,'ar'))continue;
   try{
    const texts=items.map(i=>i.text),res=await translator.translate(texts,from,'ar');
    items.forEach((item,i)=>{const text=String(res[i]||'').trim();if(text){out.push({id:item.id,text});translations.set(item.text,text)}});
    if(translations.size>8000)for(const k of [...translations.keys()].slice(0,2000))translations.delete(k);
   }catch{}
  }
  return out;
 }
 async function handleProvider(page,msg,next=false){
  // One search per video: a request for the next episode takes over from the one still running.
  const media=(msg.needProvider||msg).media??0;
  if(page.resolving===media)return;page.resolving=media;
  const latest=()=>page.alive()&&page.resolving===media;
  try{
   const info=await run(page.wc,'window.__kinanSubs&&window.__kinanSubs.identify()').catch(()=>null);
   if(!info||!latest())return;
   page.info=info;page.duration=msg.needProvider?.duration||msg.video?.duration||page.duration||0;
   const status=state=>{if(latest())void run(page.wc,'window.__kinanSubs&&window.__kinanSubs.providerStatus('+JSON.stringify({state,media})+')').catch(()=>{})};
   if(!next)page.skip=new Set();
   const result=await resolveSubtitles({providers:providerList(),info,duration:page.duration,translator,cache,skip:page.skip,onStatus:status,secrets:secretValues()});
   if(!latest())return;
   page.key=result.key||'';
   if(result.status!=='found'){status(result.status);return}
   page.skip.add(result.id||'cached');
   const saved=settings().offsets[result.key];
   // Only cues and a release name cross into the page.
   const payload={media,cues:result.cues,lang:result.lang,translated:result.translated,translate:!!result.translate,source:result.translate||result.translated?'provider-translated':result.lang!=='ar'?'provider-en':'provider-ar',
    release:PROVIDERS.redact(result.release||'',secretValues()),manual:saved?.offset||0,...(saved?.scale?{timing:{scale:saved.scale,offset:0}}:{})};
   await run(page.wc,'window.__kinanSubs&&window.__kinanSubs.load('+JSON.stringify(payload)+')');
  }catch{}finally{if(page.resolving===media)page.resolving=null}
 }
 // A site's own track: name the video, so a correction by hand has a key, and send back the one saved for it.
 async function sendOffset(page,media){
  const info=await run(page.wc,'window.__kinanSubs&&window.__kinanSubs.identify()').catch(()=>null);
  const key=info?titleKey(info):'';
  if(!key||!page.alive()||page.media!==media)return;
  page.key=key;
  const saved=settings().offsets[key];
  if(saved)await run(page.wc,'window.__kinanSubs&&window.__kinanSubs.savedOffset('+JSON.stringify({media,manual:saved.offset})+')').catch(()=>{});
 }
 function applyActions(page,actions){
  for(const a of actions||[]){
   if(a?.type==='site'&&typeof a.on==='boolean'&&page.host)saveSettings(applyPatch(getSettings(),{site:{host:page.host,on:a.on}}));
   else if(a?.type==='offset'&&Number.isFinite(a.offset)&&page.key)saveSettings(applyPatch(getSettings(),{offset:{key:page.key,offset:Math.max(-600,Math.min(600,a.offset)),scale:a.scale}}));
  }
 }
 async function loop(page){
  while(page.alive()){
   let msg=null;
   try{msg=await run(page.wc,'window.__kinanSubs?window.__kinanSubs.next(1500):null')}catch{msg=null}
   if(!page.alive())break;
   if(!msg){await new Promise(r=>setTimeout(r,600));if(!(await injected(page.wc)))break;continue}
   if(msg.alive===false)break;
   if(page.media!==msg.media){page.media=msg.media;page.key=''}
   page.status=msg.status||null;page.host=hostOf(msg.href||page.wc.getURL());
   if(msg.actions?.length)applyActions(page,msg.actions);
   if(msg.translate?.length){
    const list=msg.translate.filter(x=>x&&typeof x.id==='string'&&typeof x.text==='string'&&x.text.length<=2000).slice(0,200);
    void translateBatch(list).then(out=>{if(out.length&&page.alive())return run(page.wc,'window.__kinanSubs&&window.__kinanSubs.translated('+JSON.stringify(out)+')')}).catch(()=>{});
   }
   if(msg.needOffset)void sendOffset(page,msg.needOffset.media).catch(()=>{});
   if(msg.needProvider)void handleProvider(page,msg,false);
   if(msg.lowConfidence)void handleProvider(page,msg,true);
  }
  if(pages.get(page.wc.id)===page)pages.delete(page.wc.id);
 }
 async function injected(wc){try{return await run(wc,'!!window.__kinanSubs')===true}catch{return false}}
 // scan(list): the pages worth looking at now (active tabs and tabs playing sound of normal windows, from main.js).
 async function scan(list){
  const s=settings();if(!s.enabled)return;
  const jobs=[];
  for(const wc of list){
   if(!wc||wc.isDestroyed?.()||pages.has(wc.id))continue;
   const url=wc.getURL();if(!/^https?:/.test(url))continue;
   const page={wc,key:'',skip:new Set(),host:hostOf(url),resolving:null,status:null,
    alive:()=>!wc.isDestroyed()&&pages.get(wc.id)===page};
   pages.set(wc.id,page);
   jobs.push((async()=>{
    try{
     const ok=await run(wc,pageScript())&&page.alive()&&await run(wc,'window.__kinanSubs.install('+JSON.stringify(pageConfig(url))+')');
     if(ok&&page.alive()){void loop(page);return}
    }catch{}
    if(pages.get(wc.id)===page)pages.delete(wc.id);
   })());
  }
  await Promise.all(jobs);
 }
 // Settings changed: every page takes the new look and site switch at once.
 function settingsChanged(){
  for(const page of pages.values()){if(page.alive())void run(page.wc,'window.__kinanSubs&&window.__kinanSubs.configure('+JSON.stringify(pageConfig(page.wc.getURL()))+')').catch(()=>{})}
 }
 function current(wc){
  const page=wc?pages.get(wc.id):null;
  return page?{status:page.status,host:page.host,key:page.key}:null;
 }
 function stop(){for(const page of pages.values())if(!page.wc.isDestroyed())void run(page.wc,'window.__kinanSubs&&window.__kinanSubs.configure({siteOn:false})').catch(()=>{});pages.clear()}
 return {scan,settingsChanged,current,stop,clearCache:()=>cache.clear(),diagnostics:()=>({pages:pages.size,translations:translations.size}),
  _:{translateBatch,pages}};
}

module.exports={DEFAULTS,FONT_SIZES,normalizeSettings,applyPatch,publicSettings,createSecretStore,createCache,resolveSubtitles,
 createVideoSubtitlesService,hostOf,siteOn,CORE};
