'use strict';
// Produce the offline list from the same public lists used by the updater.
// Run explicitly for a release; never during install or app startup.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const HOSTS_PROVENANCE='hosts-provenance.json';
const sha256=text=>createHash('sha256').update(text,'utf8').digest('hex');
const {SOURCE_URLS,hostBlocked,parseHosts,CACHE_HEADER,FALLBACK,MAX_RULES,MAX_DOWNLOAD_BYTES:MAX_HOSTS}=require('../electron/adblock/ad-blocker.js');
const {LISTS}=require('../electron/adblock/adblock-engine.js');
const MAX_FILTER=12*1024*1024;
const LICENSES=[
 ['LICENSE-StevenBlack.txt','https://raw.githubusercontent.com/StevenBlack/hosts/master/license.txt'],
 ['LICENSE-HaGeZi.txt','https://raw.githubusercontent.com/hagezi/dns-blocklists/main/LICENSE']
];
async function boundedText(fetcher,url,max){
 const response=await fetcher(url,{signal:AbortSignal.timeout(25000)});
 if(!response.ok||!response.body)throw Error('Download failed: '+response.status+' ('+url+')');
 const declared=Number(response.headers.get('content-length'));
 if(declared>max){await response.body.cancel().catch(()=>{});throw Error('Download too large: '+url)}
 const chunks=[];let bytes=0;
 for await(const chunk of response.body){
  bytes+=chunk.length;
  if(bytes>max)throw Error('Download too large: '+url);
  chunks.push(chunk);
 }
 return Buffer.concat(chunks,bytes).toString('utf8').replace(/^\uFEFF/,'');
}
async function revisionUrl(fetcher,source){
 if(!source.startsWith('ghostery:'))return source;
 const name=source.slice(9);
 if(!/^[A-Za-z0-9_-]+$/.test(name))throw Error('Bad filter name');
 const base='https://cdn.ghostery.com/adblocker/resources/'+name+'/';
 const meta=JSON.parse(await boundedText(fetcher,base+'metadata.json',256*1024));
 const rev=Array.isArray(meta.revisions)?meta.revisions.at(-1):undefined;
 if(typeof rev!=='string'||!(/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/).test(rev))throw Error('Bad revision for '+name);
 return base+rev+'/list.txt';
}
async function collect({fetcher=globalThis.fetch,lists=LISTS,sourceUrls=SOURCE_URLS,licenses=LICENSES}={}){
 const files=new Map(),assets=[];
 for(const [name,source,,minLines] of lists){
  const url=await revisionUrl(fetcher,source),txt=await boundedText(fetcher,url,MAX_FILTER);
  if(!/^(?:\[Adblock[^\]]*\]|!)/.test(txt)||txt.split(/\r?\n/).filter(line=>{const s=line.trim();return s&&!/^[!\[]/.test(s)}).length<minLines)
   throw Error('Invalid or incomplete filter list: '+name);
  files.set(name,txt);assets.push({name,url,sha256:sha256(txt)});
 }
 const union=new Set(FALLBACK),inputs=[];
 for(const url of sourceUrls){
  const text=await boundedText(fetcher,url,MAX_HOSTS);
  const parsed=parseHosts(text,{includeFallback:false});
  // The runtime parser stops at MAX_RULES. A source reaching that cap cannot prove complete provenance.
  if(parsed.size>=MAX_RULES)throw Error('Hosts source reached rule limit: '+url);
  if(parsed.size<1000)throw Error('Incomplete hosts source: '+url);
  inputs.push({url,sha256:sha256(text),domainCount:parsed.size});
  for(const domain of parsed)union.add(domain);
 }
 // Only positive, unconditional hosts enter this set. hostBlocked walks
 // every dot suffix, so a retained ancestor also covers every descendant.
 // Page allowances and filter exceptions are independent of which suffix hits.
 const domains=new Set(FALLBACK);
 for(const domain of union){
  const parent=domain.slice(domain.indexOf('.')+1);
  if(!hostBlocked(union,parent))domains.add(domain);
 }
 const reduction={unionCount:union.size,coveredByAncestor:union.size-domains.size};
 // Never publish counts for domains the runtime reader would silently drop.
 if(domains.size>MAX_RULES)throw Error('Bundled hosts exceed runtime rule limit');
 if(domains.size<5000)throw Error('Incomplete bundled list');
 for(const [name,url] of licenses){
  const txt=await boundedText(fetcher,url,256*1024);
  if(!/license/i.test(txt)||txt.length<500)throw Error('Invalid license text: '+name);
  files.set(name,txt);assets.push({name,url,sha256:sha256(txt)});
 }
 const hosts=CACHE_HEADER+'\n'+[...domains].sort().join('\n')+'\n';
 if(Buffer.byteLength(hosts,'utf8')>MAX_HOSTS)throw Error('Bundled hosts exceed runtime byte limit');
 // Prove coverage against the actual runtime parser, including its limits.
 const loaded=parseHosts(hosts);
 if(loaded.size!==domains.size)throw Error('Bundled hosts did not round-trip');
 for(const domain of loaded)if(!domains.has(domain))throw Error('Unexpected bundled host: '+domain);
 for(const domain of union)if(!hostBlocked(loaded,domain))throw Error('Lost host coverage: '+domain);
 files.set('hosts.txt',hosts);
 files.set(HOSTS_PROVENANCE,JSON.stringify({schemaVersion:1,fallbackDomainCount:FALLBACK.length,inputEncoding:'UTF-8 without leading BOM',inputs,assets,reduction,output:{sha256:sha256(hosts),domainCount:domains.size}},null,2)+'\n');
 return {files,count:domains.size};
}
function replaceBundle(folder,files){
 const parent=path.dirname(folder);
 fs.mkdirSync(parent,{recursive:true});
 const temp=fs.mkdtempSync(path.join(parent,'.kinan-adblock-'));
 const stage=path.join(temp,'stage'),backup=path.join(temp,'original');
 let keepBackup=false;
 try{
  if(fs.existsSync(folder))fs.cpSync(folder,stage,{recursive:true});
  else fs.mkdirSync(stage);
  for(const [name,text] of files){
   if(name!==HOSTS_PROVENANCE&&!/^[A-Za-z0-9_-]+\.txt$/.test(name))throw Error('Invalid bundle filename: '+name);
   const target=path.join(stage,name);
   fs.rmSync(target,{force:true});
   fs.writeFileSync(target,text,{flag:'wx',flush:true});
  }
  if(fs.existsSync(folder)){fs.renameSync(folder,backup);keepBackup=true}
  try{fs.renameSync(stage,folder)}catch(error){
   if(keepBackup){fs.renameSync(backup,folder);keepBackup=false}
   throw error;
  }
  keepBackup=false;
 }finally{
  if(!keepBackup)fs.rmSync(temp,{recursive:true,force:true});
  else console.error('Original bundle retained at '+backup);
 }
}
async function updateBundle(options={}){
 const {folder=path.join(__dirname,'../assets/adblock')}=options;
 const {files,count}=await collect(options);
 replaceBundle(folder,files);
 return count;
}
if(require.main===module)
 updateBundle().then(count=>console.log('Bundled '+count+' ad/tracker domains for offline startup.'))
 .catch(error=>{console.error(error.message);process.exitCode=1});
module.exports={updateBundle};
