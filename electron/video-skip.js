'use strict';
// KINAN-owned SponsorBlock integration. No third-party extension code is loaded.
// SponsorBlock API docs: https://wiki.sponsor.ajay.app/w/API_Docs
const crypto=require('node:crypto');
const HOSTS=require('./internal-addons.js').find('kinan.video-skip').sites;
const VIDEO_RE=/^[A-Za-z0-9_-]{11}$/;
const CATEGORY_MODES=Object.freeze(['auto','manual','marker','off']);
const CATEGORIES=Object.freeze(['sponsor','intro','outro','selfpromo','interaction','preview','hook','filler','music_offtopic','poi_highlight']);
const DEFAULT_MODES=Object.freeze({
  sponsor:'auto',intro:'auto',outro:'auto',
  selfpromo:'manual',interaction:'manual',preview:'manual',hook:'manual',
  filler:'off',music_offtopic:'manual',poi_highlight:'manual'
});
const API_ROOT='https://sponsor.ajay.app/api/skipSegments/';
const MAX_SEGMENTS=300;
const MAX_RESPONSE_BYTES=1024*1024;
const DEFAULTS=Object.freeze({
  enabled:true,notify:true,markers:true,notificationSeconds:4,
  modes:DEFAULT_MODES,excludedChannels:[],disabledVideos:[],localSegments:{},
  stats:{segments:0,seconds:0}
});
function youtubeVideoId(address){
  try{
    const u=new URL(address);
    if(u.protocol!=='https:'||!HOSTS.includes(u.hostname))return '';
    if(u.pathname!=='/watch')return '';
    const id=u.searchParams.get('v')||'';
    return VIDEO_RE.test(id)?id:'';
  }catch{return ''}
}
function normalize(input){
  const s=input&&typeof input==='object'&&!Array.isArray(input)?input:{};
  const modes={};
  for(const cat of CATEGORIES)modes[cat]=CATEGORY_MODES.includes(s.modes?.[cat])?s.modes[cat]:DEFAULT_MODES[cat];
  const excludedChannels=Array.isArray(s.excludedChannels)?
    [...new Set(s.excludedChannels.filter(x=>typeof x==='string'&&/^UC[A-Za-z0-9_-]{22}$/.test(x)))].slice(0,200):[];
  const disabledVideos=Array.isArray(s.disabledVideos)?[...new Set(s.disabledVideos.filter(id=>typeof id==='string'&&VIDEO_RE.test(id)))].slice(-300):[];
  const localSegments={};
  if(s.localSegments&&typeof s.localSegments==='object'&&!Array.isArray(s.localSegments)){
    for(const [id,list] of Object.entries(s.localSegments).slice(-300)){
      if(!VIDEO_RE.test(id)||!Array.isArray(list))continue;
      const cleaned=list.slice(0,30).map(item=>sanitizeSegment(item)).filter(Boolean);
      if(cleaned.length)localSegments[id]=cleaned;
    }
  }
  const rawStats=s.stats&&typeof s.stats==='object'?s.stats:{};
  const clampCount=(v,max)=>Number.isFinite(v)?Math.max(0,Math.min(max,Math.floor(v))):0;
  return{
    enabled:s.enabled!==false,notify:s.notify!==false,markers:s.markers!==false,
    notificationSeconds:[2,4,6,8].includes(s.notificationSeconds)?s.notificationSeconds:4,
    modes,excludedChannels,disabledVideos,localSegments,
    stats:{segments:clampCount(rawStats.segments,100000000),seconds:clampCount(rawStats.seconds,1000000000)}
  };
}
function sanitizeSegment(item){
  if(!item||!Array.isArray(item.segment)||item.segment.length!==2)return null;
  const [start,end]=item.segment;
  const actionType=item.actionType==='poi'?'poi':'skip';
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start||
    (actionType==='skip'&&end===start)||end>86400||end-start>3600)return null;
  if(!CATEGORIES.includes(item.category))return null;
  const category=item.category;
  return{segment:[start,end],category,actionType,UUID:String(item.UUID||'').slice(0,80)};
}
function parseResponse(json,videoId){
  const match=Array.isArray(json)?json.find(x=>x&&x.videoID===videoId):null;
  if(!match||!Array.isArray(match.segments))return[];
  return match.segments.slice(0,MAX_SEGMENTS).map(sanitizeSegment).filter(Boolean);
}
function requestedCategories(settings){
  return CATEGORIES.filter(x=>settings.modes[x]!=='off');
}
function applyPatch(old,patch){
  const before=normalize(old);
  if(!patch||typeof patch!=='object'||Array.isArray(patch))return before;
  if(patch.reset===true)return normalize({...before,enabled:true,notify:true,markers:true,notificationSeconds:4,modes:DEFAULT_MODES});
  const next={...before};
  for(const field of ['enabled','notify','markers'])if(typeof patch[field]==='boolean')next[field]=patch[field];
  if([2,4,6,8].includes(patch.notificationSeconds))next.notificationSeconds=patch.notificationSeconds;
  if(patch.modes&&typeof patch.modes==='object'){
    const modes={...before.modes};
    for(const category of CATEGORIES)if(CATEGORY_MODES.includes(patch.modes[category]))modes[category]=patch.modes[category];
    next.modes=modes;
  }
  if(typeof patch.excludeChannel==='string'&&/^UC[A-Za-z0-9_-]{22}$/.test(patch.excludeChannel))
    next.excludedChannels=[...new Set([...before.excludedChannels,patch.excludeChannel])].slice(-200);
  if(typeof patch.includeChannel==='string')next.excludedChannels=before.excludedChannels.filter(x=>x!==patch.includeChannel);
  if(typeof patch.clearExclusions==='boolean'&&patch.clearExclusions)next.excludedChannels=[];
  if(typeof patch.disableVideo==='string'&&VIDEO_RE.test(patch.disableVideo))next.disabledVideos=[...new Set([...before.disabledVideos,patch.disableVideo])].slice(-300);
  if(typeof patch.enableVideo==='string'&&VIDEO_RE.test(patch.enableVideo))next.disabledVideos=before.disabledVideos.filter(id=>id!==patch.enableVideo);
  if(typeof patch.clearStats==='boolean'&&patch.clearStats)next.stats={segments:0,seconds:0};
  if(patch.addLocal&&VIDEO_RE.test(patch.addLocal.videoId)){
    const safe=sanitizeSegment({segment:[patch.addLocal.start,patch.addLocal.end],category:patch.addLocal.category,UUID:'local-'+Date.now()});
    if(safe){
      next.localSegments={...before.localSegments,[patch.addLocal.videoId]:[...(before.localSegments[patch.addLocal.videoId]||[]),safe].slice(-30)};
    }
  }
  if(patch.removeLocal&&VIDEO_RE.test(patch.removeLocal.videoId)){
    const id=patch.removeLocal.videoId,index=patch.removeLocal.index;
    if(Number.isInteger(index)&&index>=0&&index<(before.localSegments[id]||[]).length){
      next.localSegments={...before.localSegments,[id]:before.localSegments[id].filter((_,i)=>i!==index)};
    }
  }
  return normalize(next);
}
// Count actual streamed bytes before collecting or decoding them. A length
// header can reject early but is not a substitute for the streaming limit.
async function boundedResponseText(response,signal){
  const body=response.body;
  if(!body)throw Error('sponsorblock-no-body');
  if(Number(response.headers.get('content-length'))>MAX_RESPONSE_BYTES){
    void body.cancel().catch(()=>{});
    throw Error('sponsorblock-oversize');
  }
  const reader=body.getReader(),decoder=new TextDecoder();
  let bytes=0,complete=false,text='';
  try{
    for(;;){
      signal.throwIfAborted();
      const {done,value}=await reader.read();
      signal.throwIfAborted();
      if(done){complete=true;return text+decoder.decode()}
      bytes+=value.byteLength;
      if(bytes>MAX_RESPONSE_BYTES)throw Error('sponsorblock-oversize');
      text+=decoder.decode(value,{stream:true});
    }
  }finally{
    if(!complete)void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
function createClient(fetcher,{ttlMs=5*60*1000,now=Date.now}={}){
  const cache=new Map(),inflight=new Map();
  const aborted=()=>Object.assign(Error('sponsorblock-aborted'),{name:'AbortError'});
  function segments(videoId,config,{signal}={}){
    if(signal?.aborted)return Promise.reject(aborted());
    if(!VIDEO_RE.test(videoId))return Promise.resolve([]);
    const settings=normalize(config),categories=requestedCategories(settings);
    if(!settings.enabled||settings.disabledVideos.includes(videoId)||!categories.length)return Promise.resolve([]);
    const key=videoId+':'+categories.join(','),saved=cache.get(key);
    if(saved&&saved.expires>now())return Promise.resolve(saved.segments);
    let entry=inflight.get(key);
    if(!entry){
      entry={controller:new AbortController(),consumers:new Set(),promise:null};
      const current=entry;
      entry.promise=Promise.resolve().then(async()=>{
        if(current.controller.signal.aborted)throw aborted();
        const prefix=crypto.createHash('sha256').update(videoId).digest('hex').slice(0,4),url=new URL(API_ROOT+prefix);
        url.searchParams.set('categories',JSON.stringify(categories));
        url.searchParams.set('actionTypes',JSON.stringify(['skip','poi']));
        const signal=AbortSignal.any([current.controller.signal,AbortSignal.timeout(8000)]);
        const response=await fetcher(url.href,{method:'GET',headers:{Accept:'application/json'},redirect:'error',
          signal,credentials:'omit'});
        if(current.controller.signal.aborted)throw aborted();
        let parsed=[];
        if(response.status!==404){
          if(!response.ok)throw Error('sponsorblock-http-'+response.status);
          const body=await boundedResponseText(response,signal);
          parsed=parseResponse(JSON.parse(body),videoId);
        }
        if(current.controller.signal.aborted)throw aborted();
        if(cache.size>=150)cache.delete(cache.keys().next().value);
        cache.set(key,{segments:parsed,expires:now()+ttlMs});return parsed;
      }).catch(error=>{
        if(current.controller.signal.aborted)throw aborted();
        if(['AbortError','TimeoutError'].includes(error?.name))throw Error('sponsorblock-timeout');
        throw error;
      }).finally(()=>{if(inflight.get(key)===current)inflight.delete(key)});
      inflight.set(key,entry);
    }
    return new Promise((resolve,reject)=>{
      const consumer={};entry.consumers.add(consumer);let completed=false;
      function finish(error,value){
        if(completed)return;completed=true;
        signal?.removeEventListener('abort',cancel);entry.controller.signal.removeEventListener('abort',cancel);
        entry.consumers.delete(consumer);
        if(!entry.consumers.size&&inflight.get(key)===entry){inflight.delete(key);entry.controller.abort()}
        if(error)reject(error);else resolve(value);
      }
      function cancel(){finish(aborted())}
      signal?.addEventListener('abort',cancel,{once:true});entry.controller.signal.addEventListener('abort',cancel,{once:true});
      entry.promise.then(value=>finish(null,value),error=>finish(error));
      if(signal?.aborted||entry.controller.signal.aborted)cancel();
    });
  }
  return{segments,
    invalidate(videoId){for(const key of cache.keys())if(key.startsWith(videoId+':'))cache.delete(key)},
    abortAll(){for(const entry of inflight.values())entry.controller.abort();inflight.clear()},
    getPendingCount:()=>inflight.size};
}
function visibleSegments(videoId,settings,remote){
  const cfg=normalize(settings);
  const unique=new Set(),out=[];
  for(const s of [...(Array.isArray(remote)?remote:[]),...(cfg.localSegments[videoId]||[])]){
    const v=sanitizeSegment(s);
    if(!v||cfg.modes[v.category]==='off')continue;
    const key=v.category+':'+v.segment.map(n=>n.toFixed(3)).join(':');
    if(unique.has(key))continue;unique.add(key);out.push(v);
  }
  return out.sort((a,b)=>a.segment[0]-b.segment[0]).slice(0,MAX_SEGMENTS);
}
module.exports={CATEGORIES,DEFAULTS,normalize,applyPatch,youtubeVideoId,sanitizeSegment,parseResponse,createClient,visibleSegments};
