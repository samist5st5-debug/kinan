'use strict';
// Language packs: on-device translation for languages other than Arabic and English, downloaded only when the user
// asks for one, so the installer stays the same size. Arabic <-> English stays built in (resources/translation).
// Catalog: Mozilla's Firefox Translations models (MPL-2.0) on Remote Settings, the collection Firefox itself reads
// (translations-models: plain files, each with its SHA-256). Every file is checked against that hash, then stored
// gzipped in <userData>/translation-packs/<from>-<to>/ with a pack.json in the same shape as the built-in manifest,
// so local-translate.js reads both the same way. A language other than English goes through English (fr -> en -> ar).
// The only hosts contacted are Mozilla's settings server and its attachment CDN, and only after the user agrees.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');

const RECORDS='https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records';
const ATTACHMENTS='https://firefox-settings-attachments.cdn.mozilla.net/';
const PARTS=['model','lex','vocab'];
const CATALOG_MS=24*60*60*1000;
const PACK_ORIGINS=new Set([new URL(RECORDS).origin,new URL(ATTACHMENTS).origin]);
const gzip=require('node:util').promisify(zlib.gzip);
function isPackUrl(value){
 try{const u=new URL(value);return PACK_ORIGINS.has(u.origin)&&!u.username&&!u.password}
 catch{return false}
}

// onBytes(n) is told each chunk's size (the download's progress); signal (an AbortSignal) stops it with error.cancelled.
function httpsGet(url,{maxBytes=200*1024*1024,redirects=3,onBytes=null,signal=null}={}){
 return new Promise((resolve,reject)=>{
  if(!isPackUrl(url))return reject(Error('untrusted language pack URL'));
  if(signal?.aborted)return reject(Object.assign(Error('cancelled'),{cancelled:true}));
  const req=require('node:https').get(url,{headers:{'user-agent':'KINAN-Browser'},timeout:60000},res=>{
   if(res.statusCode>=300&&res.statusCode<400&&res.headers.location&&redirects>0){res.resume();
    let next;try{next=new URL(res.headers.location,url).href}catch{return reject(Error('invalid redirect'))}
    if(!isPackUrl(next))return reject(Error('untrusted language pack redirect'));
    return resolve(httpsGet(next,{maxBytes,redirects:redirects-1,onBytes,signal}))}
   if(res.statusCode!==200){res.resume();return reject(Error('HTTP '+res.statusCode))}
   const chunks=[];let size=0;
   res.on('data',c=>{size+=c.length;if(size>maxBytes){req.destroy(Error('too large'));return}chunks.push(c);onBytes?.(c.length)});
   res.on('end',()=>resolve(Buffer.concat(chunks)));res.on('error',reject);
  });
  const abort=()=>req.destroy(Object.assign(Error('cancelled'),{cancelled:true}));signal?.addEventListener('abort',abort,{once:true});
  req.on('close',()=>signal?.removeEventListener('abort',abort));
  req.on('timeout',()=>req.destroy(Error('timeout')));req.on('error',reject);
 });
}

const versionKey=v=>String(v||'').split(/[.a-z]+/i).map(n=>Number(n)||0);
const newer=(a,b)=>{const x=versionKey(a),y=versionKey(b);for(let i=0;i<Math.max(x.length,y.length);i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0)}return false};
const safeLang=lang=>/^[a-z]{2,3}$/.test(String(lang||''));

// Mozilla targets some records with a filter_expression (live examples, Nov 2026):
//   ''                                                      every Firefox: release
//   "env.appinfo.OS != 'Android' || env.channel != 'release'" desktop release too (only Android release is left out)
//   "env.appinfo.OS == 'Android' "                          Android only: never for KINAN
//   "env.channel == 'default' || env.channel == 'nightly'"  nightly (and beta) only
// desktopTarget(expression) reads these as KINAN, a desktop release: 'release', 'nightly' (a fallback when a pair has no
// release files) or '' (never). It understands ==/!= on env.appinfo.OS and env.channel joined by || and &&; anything
// else counts as nightly, unless it names Android, which is then left out rather than guessed.
const DESKTOP={OS:'WINNT'};
function desktopTarget(expression){
 const text=String(expression||'').trim();if(!text)return 'release';
 const terms=text.split('||').map(term=>term.split('&&').map(atom=>{
  const m=/^\(?\s*env\.(appinfo\.OS|channel)\s*(==|!=)\s*(['"])([^'"]*)\3\s*\)?$/.exec(atom.trim());
  return m&&{key:m[1]==='channel'?'channel':'OS',equal:m[2]==='==',value:m[4].trim()}}));
 if(terms.some(term=>term.some(atom=>!atom)))return /android/i.test(text)?'':'nightly';
 const passes=env=>terms.some(term=>term.every(atom=>(env[atom.key]===atom.value)===atom.equal));
 if(passes({...DESKTOP,channel:'release'}))return 'release';
 return ['beta','nightly','default'].some(channel=>passes({...DESKTOP,channel}))?'nightly':'';
}

// pickPairs(records): {'fr-en':{from,to,version,files:{model,lex,vocab}}}, the newest complete version of each pair,
// preferring the records desktop Firefox release uses over nightly-only ones, and never taking Android-only records.
function pickPairs(records){
 const groups=new Map();
 for(const r of records||[]){
  if(!r||!safeLang(r.fromLang)||!safeLang(r.toLang)||!PARTS.includes(r.fileType)||!r.attachment?.location||!/^[0-9a-f]{64}$/.test(r.attachment.hash||''))continue;
  const target=desktopTarget(r.filter_expression);if(!target)continue;
  const key=r.fromLang+'-'+r.toLang,release=target==='release';
  const g=groups.get(key)||new Map();groups.set(key,g);
  const vk=(release?'r':'n')+':'+r.version;const set=g.get(vk)||{from:r.fromLang,to:r.toLang,version:r.version,release,files:{}};
  set.files[r.fileType]={location:r.attachment.location,sha256:r.attachment.hash,size:Number(r.attachment.size)||0,name:r.name};g.set(vk,set);
 }
 const out={};
 for(const [key,g] of groups){let best=null;
  for(const set of g.values()){if(!PARTS.every(p=>set.files[p]))continue;
   if(!best||(set.release&&!best.release)||(set.release===best.release&&newer(set.version,best.version)))best=set}
  if(best)out[key]=best}
 return out;
}

function createLanguagePacks({dir,get=httpsGet,now=()=>Date.now()}={}){
 let catalogCache=null,catalogAt=0,installedCache=null;const busy=new Map();
 async function catalog(){
  if(catalogCache&&now()-catalogAt<CATALOG_MS)return catalogCache;
  const body=JSON.parse((await get(RECORDS,{maxBytes:20*1024*1024})).toString('utf8'));
  catalogCache=pickPairs(body?.data);catalogAt=now();return catalogCache;
 }
 // The pairs a language needs: to and from English, whichever Mozilla has.
 async function offer(lang,{both=false}={}){
  if(!safeLang(lang)||lang==='en'||lang==='ar')return null;
  // Reading a page needs only <lang> -> English (English -> Arabic is built in); the reverse is fetched only when asked.
  const pairs=await catalog();const keys=(both?[lang+'-en','en-'+lang]:[lang+'-en']).filter(k=>pairs[k]);
  if(!keys.length)return null;
  const size=keys.reduce((n,k)=>n+PARTS.reduce((m,p)=>m+pairs[k].files[p].size,0),0);
  return {lang,keys,size};
 }
 const packDir=key=>path.join(dir,key);
 function installed(){
  if(installedCache)return installedCache;
  const pairs={};
  let names=[];try{names=fs.readdirSync(dir)}catch{}
  for(const key of names){if(!/^[a-z]{2,3}-[a-z]{2,3}$/.test(key))continue;
   try{const pack=JSON.parse(fs.readFileSync(path.join(packDir(key),'pack.json'),'utf8'));
    if(pack?.from&&pack?.to&&PARTS.every(p=>pack.files?.[p]?.file))pairs[key]={...pack,base:packDir(key)}}catch{}}
  return installedCache=pairs;
 }
 async function installPair(key,set,onProgress,{signal=null,onBytes=null}={}){
  const target=packDir(key),temp=target+'.part';
  fs.rmSync(temp,{recursive:true,force:true});fs.mkdirSync(temp,{recursive:true});
  const files={};
  for(const part of PARTS){
   const f=set.files[part];
   let counted=0;const data=await get(ATTACHMENTS+f.location.replace(/^\/+/,''),{signal,onBytes:n=>{counted+=n;onBytes?.(n)}});
   if(data.length>counted)onBytes?.(data.length-counted); // a source that does not report chunks still moves the bar
   if(crypto.createHash('sha256').update(data).digest('hex')!==f.sha256)throw Error('downloaded '+f.name+' does not match Mozilla\'s hash');
   const gz=await gzip(data),file=path.basename(f.name)+'.gz';
   signal?.throwIfAborted();await fs.promises.writeFile(path.join(temp,file),gz);
   files[part]={file,sha256:crypto.createHash('sha256').update(gz).digest('hex'),source:f.sha256};
   onProgress?.({key,part});
  }
  await fs.promises.writeFile(path.join(temp,'pack.json'),JSON.stringify({from:set.from,to:set.to,version:set.version,files},null,1));
  signal?.throwIfAborted();fs.rmSync(target,{recursive:true,force:true});fs.renameSync(temp,target);installedCache=null;
 }
 // install(lang,onProgress): downloads what is missing for that language, verified, and returns the installed pairs.
 // onProgress({key,part}) after each file, and ({received,total}) as bytes arrive; cancel(lang) stops it
 // (the job then rejects with error.cancelled and nothing half-written is kept: a pack is renamed into place only whole).
 function install(lang,onProgress,{both=false}={}){
  if(busy.has(lang))return busy.get(lang).job;
  const control=new AbortController();
  const job=(async()=>{
   const pairs=await catalog(),have=installed(),found=await offer(lang,{both});
   if(!found)throw Error('no language pack for '+lang);
   fs.mkdirSync(dir,{recursive:true});
   const missing=found.keys.filter(key=>!have[key]);
   const total=missing.reduce((n,k)=>n+PARTS.reduce((m,p)=>m+pairs[k].files[p].size,0),0);let received=0;
   const onBytes=n=>{received+=n;onProgress?.({received:Math.min(received,total),total})};
   for(const key of missing){if(control.signal.aborted)throw Object.assign(Error('cancelled'),{cancelled:true});
    await installPair(key,pairs[key],onProgress,{signal:control.signal,onBytes})}
   return installed();
  })().catch(error=>{if(control.signal.aborted)throw Object.assign(Error('cancelled'),{cancelled:true});throw error})
   .finally(()=>{busy.delete(lang);for(const key of [lang+'-en','en-'+lang])fs.rmSync(packDir(key)+'.part',{recursive:true,force:true})});
  busy.set(lang,{job,control});return job;
 }
 function cancel(lang){const entry=busy.get(lang);if(!entry)return false;entry.control.abort();return true}
 const downloading=lang=>busy.has(lang);
 function remove(lang){
  if(!safeLang(lang))return false;
  for(const key of [lang+'-en','en-'+lang])fs.rmSync(packDir(key),{recursive:true,force:true});
  installedCache=null;
  return true;
 }
 return {catalog,offer,install,cancel,downloading,installed,remove,dir};
}

module.exports={desktopTarget,createLanguagePacks,pickPairs,isPackUrl,RECORDS,ATTACHMENTS};
