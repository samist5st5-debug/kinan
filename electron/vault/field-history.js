'use strict';
// Field memory (Chrome's "autocomplete"): what was typed into each form field, per site and per field,
// suggested again while typing in that same field. Pure data handling: main.js keeps it encrypted on disk
// and decides what may be stored. One field's values are never linked to another field's.

const MAX_SITES=300,MAX_FIELDS=200,MAX_VALUES=50,MAX_VALUE=200,MAX_KEY=80,SHOWN=6;
const MAX_MEMORY_BYTES=4*1024*1024;
const byteBudgets=new WeakMap();
const bytes=value=>Buffer.byteLength(JSON.stringify(value),'utf8');
function budget(memory){
 let result=byteBudgets.get(memory);if(result)return result;
 const sizes=new Map(Object.entries(memory).map(([site,fields])=>[site,bytes(site)+1+bytes(fields)]));
 result={sizes,total:2+[...sizes.values()].reduce((n,size)=>n+size,0)+Math.max(0,sizes.size-1)};
 byteBudgets.set(memory,result);return result;
}
const UNUSED_MS=365*86400000; // values not used for a year are forgotten

// Site = scheme + host without "www." + port: www.example.com and example.com share one memory.
function siteKey(origin){
 try{const u=new URL(origin);if(!/^https?:$/.test(u.protocol))return '';
  return u.protocol+'//'+u.hostname.toLowerCase().replace(/^www\./,'')+(u.port?':'+u.port:'')}catch{return ''}
}
const cleanKey=value=>typeof value==='string'?value.trim().toLowerCase().replace(/\s+/g,' ').slice(0,MAX_KEY):'';
const cleanValue=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim():'';

// Card numbers are never remembered, even in a field that does not say it is one (Luhn check, 13-19 digits).
function looksLikeCard(value){
 const digits=value.replace(/[\s-]/g,'');if(!/^\d{13,19}$/.test(digits))return false;
 let sum=0;for(let i=0;i<digits.length;i++){let d=+digits[digits.length-1-i];if(i%2){d*=2;if(d>9)d-=9}sum+=d}
 return sum%10===0;
}
function storable(value){return value.length>0&&value.length<=MAX_VALUE&&!looksLikeCard(value)}

function normalize(raw,now=Date.now()){
 const out={};
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
 for(const [site,fields] of Object.entries(raw).slice(0,MAX_SITES)){
  if(siteKey(site)!==site||!fields||typeof fields!=='object')continue;
  const clean={};
  for(const [key,list] of Object.entries(fields).slice(0,MAX_FIELDS)){
   if(cleanKey(key)!==key||!key||!Array.isArray(list))continue;
   const values=list.filter(x=>x&&typeof x.v==='string'&&storable(x.v)&&Number.isFinite(x.at)&&now-x.at<UNUSED_MS)
    .map(x=>({v:x.v,n:Number.isSafeInteger(x.n)&&x.n>0?x.n:1,at:x.at})).slice(0,MAX_VALUES);
   if(values.length)Object.defineProperty(clean,key,{value:values,enumerable:true,writable:true,configurable:true});
  }
  if(Object.keys(clean).length)out[site]=clean;
 }
 return out;
}

// Remember one submission: [{key,value}] for one site. Returns the new memory (input untouched).
function record(memory,origin,fields,now=Date.now()){
 const site=siteKey(origin);if(!site||!Array.isArray(fields))return memory;
 const next={...memory},bucket={...(next[site]||{})};let changed=false;
 for(const field of fields.slice(0,60)){
  const key=cleanKey(field?.key),value=cleanValue(field?.value);
  if(!key||!storable(value))continue;
  const previous=Object.hasOwn(bucket,key)&&Array.isArray(bucket[key])?bucket[key]:[];
  const list=previous.filter(x=>x.v!==value),old=previous.find(x=>x.v===value);
  list.unshift({v:value,n:(old?.n||0)+1,at:now});
  // Keep the most used, then the most recent.
  Object.defineProperty(bucket,key,{value:list.sort((a,b)=>b.n-a.n||b.at-a.at).slice(0,MAX_VALUES),enumerable:true,writable:true,configurable:true});changed=true;
 }
 if(!changed)return memory;
 const keys=Object.keys(bucket);
 if(keys.length>MAX_FIELDS){
  const newest=keys.sort((a,b)=>Math.max(...bucket[b].map(x=>x.at))-Math.max(...bucket[a].map(x=>x.at))).slice(0,MAX_FIELDS);
  for(const key of keys)if(!newest.includes(key))delete bucket[key];
 }
 next[site]=bucket;
 const sites=Object.keys(next);
 if(sites.length>MAX_SITES){
  const latest=site=>Math.max(...Object.values(next[site]).flat().map(x=>x.at));
  for(const s of sites.sort((a,b)=>latest(a)-latest(b)).slice(0,sites.length-MAX_SITES))delete next[s];
 }
 const previous=budget(memory),sizes=new Map(previous.sizes);
 sizes.set(site,bytes(site)+1+bytes(bucket));
 for(const key of sizes.keys())if(!Object.hasOwn(next,key))sizes.delete(key);
 const total=2+[...sizes.values()].reduce((n,size)=>n+size,0)+Math.max(0,sizes.size-1);
 if(total>MAX_MEMORY_BYTES&&total>previous.total)return memory;
 byteBudgets.set(next,{sizes,total});
 return next;
}

// Values for this field that start with what was typed (any case), most used first; never the exact text.
function suggest(memory,origin,key,prefix='',now=Date.now()){
 const list=memory?.[siteKey(origin)]?.[cleanKey(key)];if(!Array.isArray(list))return [];
 const typed=cleanValue(String(prefix||'')).toLocaleLowerCase();
 return list.filter(x=>now-x.at<UNUSED_MS&&x.v.toLocaleLowerCase().startsWith(typed)&&x.v.toLocaleLowerCase()!==typed)
  .sort((a,b)=>b.n-a.n||b.at-a.at).slice(0,SHOWN).map(x=>x.v);
}
function forget(memory,origin,key,value){
 const site=siteKey(origin),k=cleanKey(key),list=memory?.[site]?.[k];if(!Array.isArray(list))return null;
 const kept=list.filter(x=>x.v!==value);if(kept.length===list.length)return null;
 const bucket={...memory[site]};if(kept.length)bucket[k]=kept;else delete bucket[k];
 const next={...memory};if(Object.keys(bucket).length)next[site]=bucket;else delete next[site];
 return next;
}
function summary(memory){
 return Object.entries(memory||{}).map(([site,fields])=>({site,fields:Object.keys(fields).length,values:Object.values(fields).reduce((n,l)=>n+l.length,0)}))
  .sort((a,b)=>a.site.localeCompare(b.site));
}
function clearSite(memory,site){if(!memory?.[site])return null;const next={...memory};delete next[site];return next}

module.exports={siteKey,normalize,record,suggest,forget,summary,clearSite,looksLikeCard,MAX_VALUES,UNUSED_MS,MAX_MEMORY_BYTES};
