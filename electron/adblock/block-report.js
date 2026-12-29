'use strict';
// Block report: how many requests the ad blocker stopped on each open page,
// which domains they came from, a monthly total, and the sites where the user
// turned blocking off. Pure bookkeeping: it never decides what gets blocked.

const MAX_PAGE_DOMAINS=60;   // distinct domains remembered per page
const MAX_ALLOWED_SITES=500; // sites with blocking turned off
const TOP_DOMAINS=8;         // domains shown in the report

// A site is its hostname without a leading "www.". Only web pages have one.
function siteKey(url){
 try{
  const u=new URL(String(url||''));
  if(u.protocol!=='https:'&&u.protocol!=='http:')return '';
  const host=u.hostname.toLowerCase().replace(/\.$/,'').replace(/^www\./,'');
  return /^[a-z0-9.-]{1,253}$/.test(host)&&host.includes('.')||host==='localhost'?host:'';
 }catch{return ''}
}
function validSite(value){
 return typeof value==='string'&&value.length<=253&&(value==='localhost'||
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value));
}
// Saved list → clean, unique, bounded list. Damaged data yields an empty list.
function normalizeSites(list){
 if(!Array.isArray(list))return [];
 const out=[];
 for(const raw of list){
  const site=typeof raw==='string'?raw.trim().toLowerCase().replace(/^www\./,''):'';
  if(validSite(site)&&!out.includes(site))out.push(site);
  if(out.length>=MAX_ALLOWED_SITES)break;
 }
 return out;
}
// Turning blocking off for example.com also covers news.example.com.
function siteAllowed(sites,url){
 if(!Array.isArray(sites)||!sites.length)return false;
 let host=siteKey(url);
 while(host){
  if(sites.includes(host))return true;
  const dot=host.indexOf('.');
  if(dot<0)return false;
  host=host.slice(dot+1);
 }
 return false;
}
function setSiteAllowed(sites,url,allowed){
 const list=normalizeSites(sites),site=siteKey(url);
 if(!site)return list;
 const rest=list.filter(x=>x!==site&&!(allowed===false&&siteAllowed([x],'https://'+site+'/')));
 return allowed?normalizeSites([site,...rest]):rest;
}

function monthKey(date=new Date()){
 return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0');
}
// {month:'2026-10',month_count,total}. A new month starts its count at zero.
function normalizeTotals(value,now=new Date()){
 const month=monthKey(now);
 const total=Number.isSafeInteger(value?.total)&&value.total>=0?value.total:0;
 const count=value?.month===month&&Number.isSafeInteger(value?.monthCount)&&value.monthCount>=0?value.monthCount:0;
 return{month,monthCount:count,total};
}
function addTotals(value,amount,now=new Date()){
 const base=normalizeTotals(value,now),n=Number.isSafeInteger(amount)&&amount>0?amount:0;
 return{month:base.month,monthCount:base.monthCount+n,total:base.total+n};
}

function createBlockReport(){
 const pages=new Map();
 function record(pageId,requestUrl){
  if(!Number.isInteger(pageId))return 0;
  let entry=pages.get(pageId);
  if(!entry){entry={count:0,domains:new Map()};pages.set(pageId,entry)}
  entry.count++;
  let domain='';try{domain=new URL(String(requestUrl)).hostname.toLowerCase()}catch{}
  if(domain&&(entry.domains.has(domain)||entry.domains.size<MAX_PAGE_DOMAINS))
   entry.domains.set(domain,(entry.domains.get(domain)||0)+1);
  return entry.count;
 }
 function reset(pageId){pages.delete(pageId)}
 function count(pageId){return pages.get(pageId)?.count||0}
 function report(pageId){
  const entry=pages.get(pageId);
  if(!entry)return{count:0,domains:[]};
  const domains=[...entry.domains].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))
   .slice(0,TOP_DOMAINS).map(([domain,n])=>({domain,count:n}));
  return{count:entry.count,domains};
 }
 return{record,reset,count,report};
}

module.exports={createBlockReport,siteKey,normalizeSites,siteAllowed,setSiteAllowed,
 monthKey,normalizeTotals,addTotals,MAX_ALLOWED_SITES,TOP_DOMAINS};
