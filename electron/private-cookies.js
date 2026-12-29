'use strict';
// Never keep exceptions beyond the private session, or use a subframe's site as the top site.
const {getDomain}=require('tldts-experimental');
const exceptions=new WeakMap();
function site(url){
 try{
  const {protocol,hostname}=new URL(url);
  if(!['http:','https:','ws:','wss:'].includes(protocol))return '';
  return protocol.replace(/^ws/,'http')+'//'+(getDomain(hostname,{allowPrivateDomains:true})||hostname);
 }catch{return ''}
}
function allowed(ses,url){return exceptions.get(ses)?.has(site(url))||false}
function change(p,url,value){
 if(!p.private||!p.networkSession||typeof value!=='boolean'||!site(url))return false;
 const tab=p.tabs?.find(t=>t.id===p.activeId);
 if(!tab||tab.url!==url||tab.view?.webContents?.getURL()!==url)return false;
 let set=exceptions.get(p.networkSession);
 if(!set)exceptions.set(p.networkSession,set=new Set());
 if(value)set.add(site(url));else set.delete(site(url));
 return true;
}
function strip(ses,details,headers,field){
 if(!headers||details.resourceType==='mainFrame')return;
 const keys=Object.keys(headers).filter(k=>k.toLowerCase()===field);
 if(!keys.length)return;
 let top;
 try{top=details.webContents?.getURL()||details.frame?.top?.url}catch{}
 const first=site(top);
 if(first&&first!==site(details.url)&&!exceptions.get(ses)?.has(first))for(const key of keys)delete headers[key];
}
module.exports={allowed,change,strip};
