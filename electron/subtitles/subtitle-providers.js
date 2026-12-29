'use strict';
// Video subtitles, the subtitle sites. Used only for a video with no captions of its own (the site's captions come
// first and need no network: video-subtitles-page.js). Main process only: keys and sign-ins never leave it, and nothing
// a provider returns reaches a page or a log before redact() has taken every key out of it.
//
// Providers, tried in the order the user set (Settings), each one answering the same shape:
//   search(info,{languages})  -> {result:'ok'|'not-found'|'network'|'blocked'|'auth'|'quota'|'no-key'|'error', candidates}
//   download(candidate)       -> {result, bytes}
//  - SubDL (subdl.com/developers, api-doc): v2 GET /api/v2/subtitles/search (Authorization: Bearer), download
//    GET /api/v2/subtitles/{nId}/download?format=file; v1 GET /api/v1/subtitles?api_key= as the fallback when v2
//    answers 404/400/5xx, and the dl.subdl.com file links of a pack's unpack_files. Found live (2026-11-17): the
//    season/episode filters are not honoured (S3E8 came first for S1E1), so every candidate is filtered here by
//    season, episode, episode_from..episode_end and full_season; and every `url` comes back with ?api_key=<the key>
//    in it, which redact() removes before anything is cached, logged or shown.
//  - OpenSubtitles.com (REST v1, api.opensubtitles.com/api/v1): GET /subtitles with Api-Key and a User-Agent, the query
//    keys sorted and the values lower case (the API redirects anything else with a 301); POST /download {file_id}
//    answers a temporary link. Without a sign-in a key gets a few downloads per IP a day; with the user's own account
//    (POST /login -> token, and the base_url it names) the account's quota applies.
// Network failure (DNS, refused, timeout) is 'network'; a 403/451 or an HTML answer where JSON was due is 'blocked'
// (a regional block page or a firewall); neither is "not found". A proxy base the user set (Settings) is tried after
// a direct request fails on the network: "https://proxy.example/" + the full address, or a base holding {url}, where
// the encoded address goes.
const crypto=require('node:crypto');
const {episodeOfName}=require('./subtitle-format.js');

const SUBDL_API='https://api.subdl.com',SUBDL_DL='https://dl.subdl.com',OS_API='https://api.opensubtitles.com/api/v1';
const TIMEOUT_MS=12000,MAX_BODY=6*1024*1024;
const PROVIDERS=Object.freeze(['subdl','opensubtitles']);

// Every secret the request used, and any api_key=/token= in a URL, out of a value before it is kept or shown.
function redact(value,secrets=[]){
 const list=secrets.filter(s=>typeof s==='string'&&s.length>=6);
 const scrub=s=>{let v=String(s);for(const k of list)v=v.split(k).join('[redacted]');
  return v.replace(/([?&](?:api_key|apikey|key|token|access_token)=)[^&#\s"']+/gi,'$1[redacted]')};
 if(typeof value==='string')return scrub(value);
 return JSON.parse(JSON.stringify(value??null,(_k,v)=>typeof v==='string'?scrub(v):v));
}
// The same address without its query secrets, for a candidate's link that is kept.
const stripKey=address=>String(address||'').replace(/([?&])(?:api_key|apikey|key|token)=[^&#]*&?/gi,'$1').replace(/[?&]$/,'');

function classifyError(error){
 const name=error?.name||'',message=String(error?.message||'');
 if(name==='AbortError'||name==='TimeoutError'||/timeout|timed out/i.test(message))return 'network';
 if(/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_INTERNET|ERR_TIMED_OUT|ERR_ADDRESS|ERR_PROXY|ERR_SSL|ERR_CERT|fetch failed|net::/i.test(message)||name==='TypeError')return 'network';
 return 'error';
}
function classifyStatus(status,contentType=''){
 if(status===401)return 'auth';
 if(status===403||status===451)return 'blocked';
 if(status===429||status===406)return 'quota';
 if(status===404)return 'not-found';
 if(status>=500)return 'error';
 if(status>=200&&status<300&&/text\/html/i.test(contentType))return 'blocked';
 return status>=400?'error':'ok';
}

// request(): one HTTP call through the injected fetcher with a timeout and a size cap, tried directly and then through the
// proxy base when the direct try failed on the network. Answers {result,status,json|bytes}; never throws.
function createRequester({fetcher,getProxy=()=>'',timeoutMs=TIMEOUT_MS}){
 function viaProxy(address,proxy){
  const base=String(proxy||'').trim();if(!/^https:\/\/[^\s]+$/i.test(base))return '';
  return base.includes('{url}')?base.replace('{url}',encodeURIComponent(address)):base.replace(/\/?$/,'/')+address;
 }
 async function once(address,init,want){
  let response;
  try{response=await fetcher(address,{...init,redirect:'follow',credentials:'omit',signal:AbortSignal.timeout(timeoutMs)})}
  catch(error){return {result:classifyError(error)}}
  const type=String(response.headers?.get?.('content-type')||'');
  const result=classifyStatus(response.status,want==='json'?type:'');
  if(result!=='ok'){
   // A JSON error body says more than the status (SubDL: {error:{code}}; quota codes become 'quota').
   let code='';try{const body=await response.text();code=String(JSON.parse(body)?.error?.code||JSON.parse(body)?.error||'')}catch{}
   return {result:/quota|limit/i.test(code)?'quota':/unauthori|invalid.?key|api.?key/i.test(code)&&result==='error'?'auth':result,status:response.status};
  }
  const buffer=Buffer.from(await response.arrayBuffer());
  if(buffer.length>MAX_BODY)return {result:'error',status:response.status};
  if(want==='json'){
   try{return {result:'ok',status:response.status,json:JSON.parse(buffer.toString('utf8'))}}
   catch{return {result:/^\s*</.test(buffer.toString('utf8',0,200))?'blocked':'error',status:response.status}}
  }
  return {result:'ok',status:response.status,bytes:new Uint8Array(buffer)};
 }
 return async function request(address,init={},want='json'){
  const direct=await once(address,init,want);
  if(direct.result!=='network'&&direct.result!=='blocked')return direct;
  const through=viaProxy(address,getProxy());
  if(!through)return direct;
  const proxied=await once(through,init,want);
  return proxied.result==='network'?direct:{...proxied,proxied:true};
 }
}

// Does a candidate cover the wanted episode? SubDL answers whole seasons and other episodes too.
function coversEpisode(c,info){
 if(info?.type!=='tv'||!Number.isInteger(info.episode))return true;
 if(Number.isInteger(info.season)&&Number.isInteger(c.season)&&c.season!==info.season&&c.season!==0)return false;
 if(c.fullSeason)return true;
 const from=Number.isInteger(c.episodeFrom)?c.episodeFrom:c.episode,to=Number.isInteger(c.episodeEnd)&&c.episodeEnd>=from?c.episodeEnd:from;
 if(Number.isInteger(from))return info.episode>=from&&info.episode<=to;
 const named=episodeOfName(c.release||c.fileName||'');
 return !named||named.episode===info.episode;
}
const langCode=value=>{const v=String(value||'').toLowerCase();
 if(/^(ar|ara|arabic)$/.test(v)||v.startsWith('arab'))return 'ar';if(/^(en|eng|english)$/.test(v)||v.startsWith('engl'))return 'en';return v.slice(0,12)};
const int=v=>{const n=Number(v);return Number.isInteger(n)?n:null};

function createSubdl({request,getKey}){
 function normalize(raw,info){
  const out=[];
  for(const s of Array.isArray(raw)?raw:[]){
   if(!s||typeof s!=='object')continue;
   const nId=String(s.n_id||s.nId||(/\/s\/info\/([A-Za-z0-9_-]+)/.exec(s.subtitlePage||'')||[])[1]||'');
   const base={provider:'subdl',lang:langCode(s.language||s.lang),release:String(s.release_name||s.name||'').slice(0,200),
    hi:!!s.hi,fps:s.fps?Number(s.fps)||null:null,season:int(s.season),episode:int(s.episode),
    episodeFrom:int(s.episode_from),episodeEnd:int(s.episode_end),fullSeason:!!s.full_season,downloads:0,machine:false};
   const files=Array.isArray(s.unpack_files)?s.unpack_files:[];
   // A pack's own files: the one for the wanted episode is a direct file, no zip and no guessing.
   const own=files.filter(f=>f&&(info?.type!=='tv'||!Number.isInteger(info.episode)||int(f.episode)===info.episode&&(!Number.isInteger(info.season)||int(f.season)==null||int(f.season)===info.season)));
   if(own.length){
    for(const f of own.slice(0,3))out.push({...base,id:'subdl:'+nId+':'+String(f.file_n_id||''),nId,fileId:String(f.file_n_id||''),
     lang:langCode(f.language||base.lang),release:String(f.release_name||base.release).slice(0,200),fileName:String(f.name||'').slice(0,200),
     season:int(f.season)??base.season,episode:int(f.episode)??base.episode,episodeFrom:int(f.episode),episodeEnd:int(f.episode),fullSeason:false,
     link:stripKey(f.url?SUBDL_DL+String(f.url):'')});
    continue;
   }
   out.push({...base,id:'subdl:'+nId,nId,fileId:'',fileName:String(s.name||'').slice(0,200),link:stripKey(s.url?SUBDL_DL+String(s.url):'')});
  }
  return out.filter(c=>(c.lang==='ar'||c.lang==='en')&&coversEpisode(c,info));
 }
 function params(info,languages,upper){
  const p=new URLSearchParams();
  if(info.imdbId)p.set('imdb_id',info.imdbId);else p.set('film_name',info.type==='tv'?info.show:info.title);
  p.set('type',info.type==='tv'?'tv':'movie');
  if(info.type==='tv'){if(Number.isInteger(info.season))p.set('season_number',String(info.season));if(Number.isInteger(info.episode))p.set('episode_number',String(info.episode))}
  else if(info.year)p.set('year',String(info.year));
  p.set('languages',languages.map(l=>upper?l.toUpperCase():l).join(','));p.set('unpack','1');p.set('subs_per_page','30');
  return p;
 }
 async function search(info,{languages=['ar','en']}={}){
  const key=getKey();if(!key)return {result:'no-key',candidates:[]};
  const headers={Accept:'application/json',Authorization:'Bearer '+key};
  let r=await request(SUBDL_API+'/api/v2/subtitles/search?'+params(info,languages,false),{method:'GET',headers});
  if(['not-found','error'].includes(r.result)||r.result==='ok'&&r.json?.status===false&&!Array.isArray(r.json?.subtitles)){
   // v1 takes the key in the query (its documented form); the address is never logged or kept.
   const v1=params(info,languages,true);v1.set('api_key',key);
   const old=await request(SUBDL_API+'/api/v1/subtitles?'+v1,{method:'GET',headers:{Accept:'application/json'}});
   if(old.result==='ok'||r.result!=='ok')r=old;
  }
  if(r.result!=='ok')return {result:r.result,candidates:[]};
  if(r.json?.status===false){const e=String(r.json.error||'');return {result:/not\s*found|no\s*(subtitle|result)/i.test(e)||!e?'not-found':/key|auth/i.test(e)?'auth':'error',candidates:[]}}
  const candidates=normalize(r.json?.subtitles||r.json?.data,info);
  return {result:candidates.length?'ok':'not-found',candidates:redact(candidates,[key])};
 }
 async function download(c){
  const key=getKey();
  // The pack's direct file first (no zip), then v2's single-file download, then the zip link.
  const tries=[];
  if(c.fileId&&c.link)tries.push([c.link,{}]);
  if(c.nId&&key)tries.push([SUBDL_API+'/api/v2/subtitles/'+encodeURIComponent(c.nId)+'/download?format=file',{Authorization:'Bearer '+key}]);
  if(c.link&&!c.fileId)tries.push([c.link,{}]);
  let last={result:'error'};
  for(const [address,headers] of tries){
   const r=await request(address,{method:'GET',headers:{Accept:'*/*',...headers}},'bytes');
   if(r.result==='ok'&&r.bytes?.length)return r;
   last=r;if(r.result==='network'&&!r.proxied)continue;
  }
  return last;
 }
 return {id:'subdl',search,download};
}

function createOpenSubtitles({request,getKey,getLogin=()=>null,userAgent='KINAN Browser v1.0',now=Date.now}){
 let session=null; // {token,base,expires} of the user's sign-in, in memory only
 async function signIn(key){
  const login=getLogin();if(!login?.username||!login?.password)return null;
  if(session&&session.expires>now()&&session.user===login.username)return session;
  const r=await request(OS_API+'/login',{method:'POST',headers:{'Api-Key':key,'User-Agent':userAgent,Accept:'application/json','Content-Type':'application/json'},
   body:JSON.stringify({username:login.username,password:login.password})});
  if(r.result!=='ok'||!r.json?.token)return {failed:r.result==='ok'?'auth':r.result};
  const host=/^[a-z0-9.-]+\.opensubtitles\.com$/i.test(String(r.json.base_url||''))?'https://'+r.json.base_url+'/api/v1':OS_API;
  session={token:String(r.json.token),base:host,expires:now()+20*3600*1000,user:login.username};
  return session;
 }
 function query(info,languages){
  const p={};
  if(info.imdbId)p.imdb_id=String(info.imdbId).replace(/^tt0*/,'');else p.query=String(info.type==='tv'?info.show:info.title).toLowerCase();
  p.languages=languages.join(',');
  if(info.type==='tv'){p.type='episode';if(Number.isInteger(info.season))p.season_number=String(info.season);if(Number.isInteger(info.episode))p.episode_number=String(info.episode)}
  else{p.type='movie';if(info.year)p.year=String(info.year)}
  const sorted=new URLSearchParams();for(const k of Object.keys(p).sort())sorted.set(k,String(p[k]).toLowerCase());
  return sorted.toString();
 }
 async function search(info,{languages=['ar','en']}={}){
  const key=getKey();if(!key)return {result:'no-key',candidates:[]};
  const r=await request(OS_API+'/subtitles?'+query(info,languages),{method:'GET',headers:{'Api-Key':key,'User-Agent':userAgent,Accept:'application/json'}});
  if(r.result!=='ok')return {result:r.result,candidates:[]};
  const out=[];
  for(const item of Array.isArray(r.json?.data)?r.json.data:[]){
   const a=item?.attributes||{},f=a.feature_details||{},file=(a.files||[])[0];
   if(!file?.file_id)continue;
   out.push({provider:'opensubtitles',id:'opensubtitles:'+file.file_id,fileId:String(file.file_id),lang:langCode(a.language),
    release:String(a.release||file.file_name||'').slice(0,200),fileName:String(file.file_name||'').slice(0,200),hi:!!a.hearing_impaired,
    fps:Number(a.fps)||null,season:int(f.season_number),episode:int(f.episode_number),episodeFrom:int(f.episode_number),episodeEnd:int(f.episode_number),
    fullSeason:false,downloads:Number(a.download_count)||0,machine:!!(a.machine_translated||a.ai_translated),link:''});
  }
  const candidates=out.filter(c=>(c.lang==='ar'||c.lang==='en')&&coversEpisode(c,info));
  return {result:candidates.length?'ok':'not-found',candidates};
 }
 async function download(c){
  const key=getKey();if(!key)return {result:'no-key'};
  const s=await signIn(key);
  if(s?.failed==='network')return {result:'network'};
  const headers={'Api-Key':key,'User-Agent':userAgent,Accept:'application/json','Content-Type':'application/json'};
  if(s?.token)headers.Authorization='Bearer '+s.token;
  const r=await request((s?.base||OS_API)+'/download',{method:'POST',headers,body:JSON.stringify({file_id:Number(c.fileId)||c.fileId})});
  if(r.result!=='ok')return {result:r.result};
  if(!/^https:\/\//.test(String(r.json?.link||'')))return {result:Number(r.json?.remaining)<0?'quota':'error'};
  return request(String(r.json.link),{method:'GET',headers:{'User-Agent':userAgent}},'bytes');
 }
 return {id:'opensubtitles',search,download,signOut(){session=null}};
}

// Release names against the site: a streaming site's own WEB-DL carries its tag (NF, AMZN, DSNP...) and its timing.
const SITE_TAGS={netflix:['nf','netflix'],prime:['amzn','amazon','atvp'],disney:['dsnp','dsny','disney'],shahid:['shahid','shd','mbc'],osn:['osn','osnplus'],youtube:['yt','youtube']};
// rankCandidates(list,info,site): candidates best first (score, the reasons kept for the status line and QA).
function rankCandidates(list,info,{site='generic'}={}){
 const tags=SITE_TAGS[site]||[],streaming=site!=='generic';
 return (Array.isArray(list)?list:[]).map(c=>{
  const name=String(c.release+' '+(c.fileName||'')).toLowerCase(),tokens=new Set(name.split(/[^a-z0-9]+/));
  let score=0;
  if(info?.type==='tv'&&Number.isInteger(info.episode)){
   if(c.episode===info.episode&&(c.episodeEnd==null||c.episodeEnd===c.episode)&&!c.fullSeason)score+=40;
   else if(c.fullSeason||c.episodeEnd>c.episodeFrom)score+=20;
  }
  if(c.lang==='ar')score+=30;
  if(/web[ .-]?dl|webrip|\bweb\b/.test(name))score+=streaming?15:6;
  if(tags.some(t=>tokens.has(t)))score+=25;
  if(streaming&&/bluray|blu-ray|bdrip|brrip|dvdrip|hdtv/.test(name))score-=5;
  if(info?.year&&new RegExp('\\b'+info.year+'\\b').test(name))score+=4;
  if(c.hi)score-=3;
  if(c.machine)score-=25;           // machine translation: below any human file of the same language
  score+=Math.min(6,Math.log10(1+(c.downloads||0)));
  return {...c,score};
 }).sort((a,b)=>b.score-a.score);
}
// spanScore(cues,duration): how well a file's running time fits the video (after it is downloaded): the last cue near
// the end is good; one that would need a frame-rate scale is kept, marked; one far off (another cut) is pushed down.
function spanScore(cues,duration){
 if(!(duration>0)||!cues?.length)return 0;
 const last=cues[cues.length-1].end,ratio=duration/last;
 // A frame-rate ratio is checked first (it also sits inside the credits range): usable, the scale will fix it.
 if(Math.abs(ratio-25/23.976)<0.004||Math.abs(ratio-23.976/25)<0.004)return 5;
 if(ratio>=0.99&&ratio<=1.12)return 20;     // credits after the last line
 if(ratio<0.97)return -40;                   // the file runs past the video: another cut or another episode
 return ratio>1.3?-30:-10;
}

// searchAll(providers,info): each provider in turn until one has candidates; the per-provider results come back so the
// status can say "not found" apart from "SubDL could not be reached".
async function searchAll(providers,info,options={}){
 const report=[];
 for(const p of providers){
  let r;try{r=await p.search(info,options)}catch(error){r={result:classifyError(error),candidates:[]}}
  report.push({provider:p.id,result:r.result});
  if(r.result==='ok'&&r.candidates.length)return {status:'found',provider:p.id,candidates:r.candidates,report};
 }
 const reached=report.filter(x=>['ok','not-found'].includes(x.result));
 const status=!report.length?'no-provider':reached.length?(reached.length===report.length?'not-found':'not-found-partial')
  :report.every(x=>x.result==='no-key')?'no-key':report.some(x=>['network','blocked'].includes(x.result))?'unreachable':'error';
 return {status,provider:'',candidates:[],report};
}

const cacheName=parts=>crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0,40);
module.exports={PROVIDERS,createRequester,createSubdl,createOpenSubtitles,rankCandidates,spanScore,searchAll,redact,stripKey,coversEpisode,cacheName};
