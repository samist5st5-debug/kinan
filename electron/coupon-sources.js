'use strict';
// Real coupon sources for Arab stores (owner 2026-12-12: «اربط الميزة بمصدر حقيقي للكوبونات… أكثر من مصدر… كل دول الخليج
// ومصر والأردن»). Instead of guessed codes (WELCOME10…), the trial now starts from codes that independent Arabic coupon
// sites publish as open data. Each source below publishes its whole catalogue as one JSON file under the Creative
// Commons Attribution 4.0 licence (credit with a link), and its robots.txt allows these paths:
//   Coupons Radar  https://couponsradar.com/api/offers.json   UAE, KSA, Kuwait, Qatar, Bahrain, Oman, Egypt
//   Arab Coupon    https://arab-coupon.com/api/codes.json     the six Gulf countries and Egypt
//   AhlaCode       https://ahlacode.com/api/codes.json        the six Gulf countries, Egypt, Jordan, Iraq
//   YaPromo        https://yapromo.com/data/offers.json       the six Gulf countries and Egypt (US/UK/India ignored)
//   Kobonatak      https://kobonatak.com/data/codes.json      Egypt, KSA, UAE
// Privacy: the browser downloads each catalogue WHOLE, with a plain GET that carries no query, no cookie (the isolated
// service session) and nothing about the page, the store or the cart; even the store domain stays on the device. The
// matching of a checkout to its store's codes happens here, locally. A code from a source is still only a candidate:
// coupons.js keeps it only when the order total the page shows goes down.
// Cashback codes are left out (they never lower the total, so they cannot be verified by it), as are codes a source
// marks ended/failed/rejected, codes past their end date and offers without a code.
const fs=require('node:fs');
const path=require('node:path');
const STORE_MAP=require('./coupon-stores.json');

const SOURCES=[
 {id:'couponsradar',url:'https://couponsradar.com/api/offers.json',site:'https://couponsradar.com/'},
 {id:'arabcoupon',url:'https://arab-coupon.com/api/codes.json',site:'https://arab-coupon.com/'},
 {id:'ahlacode',url:'https://ahlacode.com/api/codes.json',site:'https://ahlacode.com/'},
 {id:'yapromo',url:'https://yapromo.com/data/offers.json',site:'https://yapromo.com/'},
 {id:'kobonatak',url:'https://kobonatak.com/data/codes.json',site:'https://kobonatak.com/'}
];
const COUNTRIES=['sa','ae','kw','qa','bh','om','eg','jo','iq'];
const STALE_MS=12*60*60000;       // a catalogue is fetched again after 12 hours, and only when a checkout needs it
const MAX_BYTES=6*1024*1024;      // one catalogue
const MAX_STORES=800,MAX_PER_STORE=40;
const SOURCED_CODE=/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/;

const norm=value=>String(value==null?'':value).toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]/g,'');
const cleanHost=value=>String(value==null?'':value).trim().toLowerCase().replace(/^www\d?\./,'').replace(/\.$/,'');
// A source's store name or slug → the store key of coupon-stores.json (aliases first, then the name itself, then the
// name without a trailing country word: «noon-egypt», «hm-gcc», «amazon-egypt»).
const COUNTRY_WORDS={saudi:'sa',ksa:'sa',sa:'sa',uae:'ae',ae:'ae',kuwait:'kw',kw:'kw',qatar:'qa',qa:'qa',bahrain:'bh',bh:'bh',
 oman:'om',om:'om',egypt:'eg',eg:'eg',jordan:'jo',jo:'jo',iraq:'iq',iq:'iq'};
function storeKey(name){
 const raw=String(name==null?'':name).toLowerCase();
 const whole=norm(raw);
 if(!whole)return{key:'',countries:[]};
 const aliases=STORE_MAP.aliases||{},stores=STORE_MAP.stores||{};
 if(aliases[whole])return{key:aliases[whole],countries:[]};
 if(stores[whole])return{key:whole,countries:[]};
 // Strip country words from the end of a slug: «noon-saudi-uae» → noon (sa, ae); «hm-gcc» → hm (the Gulf).
 const parts=raw.split(/[^a-z0-9]+/).filter(Boolean),countries=[];
 while(parts.length>1){
  const last=parts[parts.length-1];
  if(COUNTRY_WORDS[last]){countries.unshift(COUNTRY_WORDS[last]);parts.pop();continue}
  if(last==='gcc'||last==='gulf'){countries.unshift('sa','ae','kw','qa','bh','om');parts.pop();continue}
  break;
 }
 const base=norm(parts.join(''));
 if(aliases[base])return{key:aliases[base],countries};
 return{key:base,countries};
}
const YAPROMO_MARKETS={uae:'ae',ksa:'sa',kuwait:'kw',qatar:'qa',bahrain:'bh',oman:'om',egypt:'eg',jordan:'jo',iraq:'iq',worldwide:'*'};
const today=()=>new Date().toISOString().slice(0,10);
const ended=ends=>typeof ends==='string'&&/^\d{4}-\d{2}-\d{2}/.test(ends)&&ends.slice(0,10)<today();
// Each source's records → {store, countries[], code, rank}. rank: 3 = the source's own or checkout-tested code, 2 = from
// the store or confirmed by the source, 1 = listed elsewhere / not checked. null = leave it out.
const PARSERS={
 couponsradar(json){
  const out=[];
  for(const o of Array.isArray(json?.offers)?json.offers:[]){
   if(!o||!o.code||o.type==='cashback'||ended(o.ends))continue;
   const rank={verified:3,tested:3,deal:2,unverified:1}[o.evidence];
   if(!rank)continue;
   out.push({store:o.store,countries:[o.country],code:o.code,rank});
  }
  return out;
 },
 arabcoupon(json){
  const out=[];
  for(const o of Array.isArray(json?.codes)?json.codes:[]){
   if(!o||!o.code||o.type==='cashback'||ended(o.ends))continue;
   const rank={own:3,tested:3,store:2,listed:1,unverified:1}[o.evidence];
   if(!rank)continue;
   out.push({store:o.brand,countries:[o.country],code:o.code,rank});
  }
  return out;
 },
 ahlacode(json){
  const out=[];
  for(const o of Array.isArray(json?.codes)?json.codes:[]){
   if(!o||!o.code||o.type==='cashback'||ended(o.ends))continue;
   const rank={own:3,ok:3,shop:2,hot:1,un:1}[o.evidence];
   if(!rank)continue;
   out.push({store:o.store,countries:[o.country],code:o.code,rank});
  }
  return out;
 },
 yapromo(json){
  const out=[];
  for(const o of Array.isArray(json?.offers)?json.offers:[]){
   if(!o||!o.code||ended(o.ends))continue;
   const market=YAPROMO_MARKETS[o.market];
   if(!market)continue; // US, UK, India: not Arab stores
   if(/cash\s?back/i.test(String(o.title||'')))continue;
   const label=String(o.label||'');
   const rank=/^verified/i.test(label)||/tested at checkout/i.test(String(o.evidence||''))?3:/official/i.test(label)?2:/unverified|popular|spotted/i.test(label)?1:0;
   if(!rank)continue;
   out.push({store:o.brand,countries:market==='*'?[]:[market],code:o.code,rank});
  }
  return out;
 },
 kobonatak(json){
  const out=[];
  for(const o of Array.isArray(json?.codes)?json.codes:[]){
   if(!o||!o.code||o.status!=='active'||ended(o.valid_through))continue;
   if(/كاش ?باك|استرداد/.test(String(o.title_ar||'')+' '+String(o.terms_ar||'')))continue;
   const slug=(String(o.store_page||'').match(/\/stores\/([^/]+)\//)||[])[1];
   if(!slug)continue;
   out.push({store:slug,countries:[],code:o.code,rank:2}); // published with a last-verified date
  }
  return out;
 }
};
// All sources' records → one index: store key → codes, each with the countries it is listed for, its best rank and
// which sources list it. The same code from several sources is one entry (case kept as published, compared without case).
function buildIndex(perSource){
 const stores={};
 for(const [sourceId,records] of Object.entries(perSource)){
  for(const record of records||[]){
   const code=String(record.code||'').trim();
   if(!SOURCED_CODE.test(code))continue;
   const {key,countries:fromName}=storeKey(record.store);
   if(!key||!/^[a-z0-9]{1,40}$/.test(key))continue;
   const list=stores[key]||(stores[key]=[]);
   const countries=[...new Set([...(record.countries||[]),...fromName].filter(c=>COUNTRIES.includes(c)))];
   let entry=list.find(e=>e.c.toUpperCase()===code.toUpperCase());
   if(!entry){
    if(list.length>=MAX_PER_STORE*3)continue;
    entry={c:code,k:[],r:0,s:[],any:false};list.push(entry);
   }
   if(!countries.length)entry.any=true;
   for(const c of countries)if(!entry.k.includes(c))entry.k.push(c);
   entry.r=Math.max(entry.r,record.rank|0);
   if(!entry.s.includes(sourceId))entry.s.push(sourceId);
  }
 }
 const keys=Object.keys(stores).sort((a,b)=>stores[b].length-stores[a].length).slice(0,MAX_STORES);
 const out={};
 for(const key of keys.sort()){
  out[key]=stores[key].sort((a,b)=>b.r-a.r||b.s.length-a.s.length).slice(0,MAX_PER_STORE)
   .map(e=>({c:e.c,k:e.any?[]:e.k.sort(),r:e.r,s:e.s.sort()}));
 }
 return out;
}
// The country a store page sells to, read from its address only: a country domain (amazon.ae, ounass.com.kw), a country
// subdomain (sa.example.com, en-ae.sssports.com) or a country path (noon.com/saudi-ar/, namshi.com/uae-en/,
// samsung.com/sa/). '' when the address does not say.
const TLD_COUNTRY={sa:'sa',ae:'ae',kw:'kw',qa:'qa',bh:'bh',om:'om',eg:'eg',jo:'jo',iq:'iq'};
const PLACE=/^(?:(?:en|ar)[-_])?(saudi|ksa|sa|uae|ae|kuwait|kw|qatar|qa|bahrain|bh|oman|om|egypt|eg|jordan|jo|iraq|iq)(?:[-_](?:en|ar))?$/i;
function countryOfUrl(url){
 let parsed;try{parsed=new URL(String(url||''))}catch{return ''}
 const host=cleanHost(parsed.hostname),labels=host.split('.');
 const tld=labels[labels.length-1];
 if(TLD_COUNTRY[tld])return TLD_COUNTRY[tld];
 if(labels.length>2){const sub=labels[0].match(PLACE);if(sub)return COUNTRY_WORDS[sub[1].toLowerCase()]}
 // A store that runs one domain per country names it in the domain: carrefourksa.com, carrefouruae.com, carrefouregypt.com.
 const name=(labels.length>=2?labels[labels.length-2]:'').match(/(ksa|saudi|uae|egypt|kuwait|qatar|bahrain|oman|jordan|iraq)$/);
 if(name&&name.index>0)return COUNTRY_WORDS[name[1]];
 for(const segment of parsed.pathname.split('/').filter(Boolean).slice(0,2)){
  const m=segment.match(PLACE);if(m)return COUNTRY_WORDS[m[1].toLowerCase()];
  const maf=segment.match(/^maf(sau|uae|egy|kwt|qat|bhr|omn|jor)$/i); // Carrefour's own path: /mafsau/, /mafegy/
  if(maf)return {sau:'sa',uae:'ae',egy:'eg',kwt:'kw',qat:'qa',bhr:'bh',omn:'om',jor:'jo'}[maf[1].toLowerCase()];
 }
 return '';
}
// The store a host belongs to: the store whose domain is the host or a parent of it.
function storesForHost(host){
 const clean=cleanHost(host);if(!clean)return[];
 const out=[];
 for(const [key,value] of Object.entries(STORE_MAP.stores||{})){
  if((value.domains||[]).some(domain=>clean===domain||clean.endsWith('.'+domain)))out.push(key);
 }
 return out;
}
// The sourced codes for one checkout address, best first: codes listed for this country (or for no country) before the
// rest when the address names a country; codes listed for another country are dropped when it does.
function sourcedCodes(index,url,host,cap=12){
 if(!index||!index.stores)return[];
 const country=countryOfUrl(url);
 const picked=[];
 for(const key of storesForHost(host)){
  for(const entry of index.stores[key]||[]){
   if(country&&entry.k.length&&!entry.k.includes(country))continue;
   if(picked.some(p=>p.code.toUpperCase()===entry.c.toUpperCase()))continue;
   picked.push({code:entry.c,rank:entry.r,sources:entry.s,exact:!!country&&entry.k.includes(country)});
  }
 }
 picked.sort((a,b)=>b.rank-a.rank||(b.exact?1:0)-(a.exact?1:0)||b.sources.length-a.sources.length);
 return picked.slice(0,cap);
}
// A saved index is trusted only in this shape (it is read back from disk).
function normalizeIndex(raw){
 if(!raw||typeof raw!=='object'||!raw.stores||typeof raw.stores!=='object')return null;
 const stores={};
 for(const key of Object.keys(raw.stores).slice(0,MAX_STORES)){
  if(!/^[a-z0-9]{1,40}$/.test(key)||!Array.isArray(raw.stores[key]))continue;
  stores[key]=raw.stores[key].slice(0,MAX_PER_STORE).filter(e=>e&&SOURCED_CODE.test(String(e.c||''))).map(e=>({
   c:String(e.c),k:(Array.isArray(e.k)?e.k:[]).filter(c=>COUNTRIES.includes(c)),r:Math.min(3,Math.max(0,e.r|0)),
   s:(Array.isArray(e.s)?e.s:[]).filter(id=>SOURCES.some(src=>src.id===id))}));
 }
 const sources=(Array.isArray(raw.sources)?raw.sources:[]).filter(s=>s&&SOURCES.some(src=>src.id===s.id)).map(s=>({
  id:s.id,ok:!!s.ok,codes:Number.isFinite(s.codes)?s.codes:0,error:typeof s.error==='string'?s.error.slice(0,40):''}));
 return{fetchedAt:Number.isFinite(raw.fetchedAt)?raw.fetchedAt:0,sources,stores};
}
function createCouponSources({fetch,file,now=()=>Date.now(),sources=SOURCES}){
 let index=null,loading=null,read=false,attempted=0;
 const load=()=>{
  if(index||read||!file)return index;
  read=true; // the saved index is read once; after that it lives in memory
  try{index=normalizeIndex(JSON.parse(fs.readFileSync(file,'utf8')))}catch{index=null}
  return index;
 };
 const fetchOne=async source=>{
  const response=await fetch(source.url,{method:'GET',headers:{accept:'application/json'},cache:'no-store',redirect:'follow'});
  if(!response||!response.ok)throw Error('http-'+(response?.status||0));
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>MAX_BYTES)throw Error('too-large');
  return PARSERS[source.id](JSON.parse(bytes.toString('utf8')));
 };
 // Every source at once; one that fails keeps its codes from the last good fetch.
 const refresh=async({persist=true}={})=>{
  if(loading)return loading;
  attempted=now();
  loading=(async()=>{
   const previous=load();
   const perSource={},status=[];
   await Promise.all(sources.map(async source=>{
    try{const records=await fetchOne(source);perSource[source.id]=records;status.push({id:source.id,ok:true,codes:records.length,error:''})}
    catch(error){status.push({id:source.id,ok:false,codes:0,error:String(error&&error.message||'failed').slice(0,40)})}
   }));
   if(previous)for(const s of status)if(!s.ok){
    const kept=[];
    for(const [key,list] of Object.entries(previous.stores))for(const e of list)if(e.s.includes(s.id))
     kept.push({store:key,countries:e.k,code:e.c,rank:e.r});
    perSource[s.id]=kept;
   }
   const anyOk=status.some(s=>s.ok);
   const next={fetchedAt:anyOk?now():(previous?.fetchedAt||0),
    sources:sources.map(src=>status.find(s=>s.id===src.id)),stores:buildIndex(perSource)};
   index=next;
   if(persist&&file&&anyOk){
    try{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(next));fs.renameSync(file+'.tmp',file)}catch{}
   }
   return next;
  })();
  try{return await loading}finally{loading=null}
 };
 // Stale after 12 hours; after a failed attempt (offline, a site down) the next try waits 10 minutes, so a checkout
 // that stays open is not polled again every few seconds.
 const stale=()=>{const value=load();return (!value||now()-value.fetchedAt>STALE_MS)&&now()-attempted>10*60000};
 const meta=()=>{
  const value=load();
  let codes=0;if(value)for(const list of Object.values(value.stores))codes+=list.length;
  return{fetchedAt:value?.fetchedAt||0,stores:value?Object.keys(value.stores).length:0,codes,
   sources:sources.map(src=>({id:src.id,site:src.site,ok:!!value?.sources?.find(s=>s.id===src.id)?.ok,
    codes:value?.sources?.find(s=>s.id===src.id)?.codes||0}))};
 };
 return{refresh,stale,busy:()=>!!loading,meta,index:load,codesFor:(url,host,cap)=>sourcedCodes(load(),url,host,cap)};
}
module.exports={SOURCES,PARSERS,buildIndex,countryOfUrl,sourcedCodes,createCouponSources,STALE_MS};
