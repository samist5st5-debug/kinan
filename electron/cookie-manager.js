'use strict';
// Cookie manager: groups the profile's cookies by site and describes them for the settings page.
// Cookie values never leave the main process; the page sees names, places, expiry and size only.

const MAX_SITES=2000;
const MAX_LIST=500;

// "example.com" for ".example.com", "www.example.com" and "example.com".
function siteOf(domain){
 const host=String(domain||'').trim().toLowerCase().replace(/^\.+/,'').replace(/\.$/,'');
 return host.replace(/^www\./,'');
}
function validSite(site){
 return typeof site==='string'&&site.length>0&&site.length<=253&&/^[a-z0-9.-]+$/.test(site)&&!site.startsWith('.')&&!site.includes('..');
}
// A cookie belongs to the site row it is listed under (its domain without a leading dot or
// "www."), so a row's count, its list and "remove all" always cover exactly the same cookies.
function belongsTo(cookie,site){
 return siteOf(cookie?.domain)===site;
}
const sizeOf=c=>String(c?.name||'').length+String(c?.value||'').length;

function groupBySite(cookies){
 const sites=new Map();
 for(const cookie of Array.isArray(cookies)?cookies:[]){
  const site=siteOf(cookie?.domain);if(!validSite(site))continue;
  const entry=sites.get(site)||{site,count:0,bytes:0};
  entry.count++;entry.bytes+=sizeOf(cookie);sites.set(site,entry);
 }
 return [...sites.values()].sort((a,b)=>b.count-a.count||a.site.localeCompare(b.site)).slice(0,MAX_SITES);
}
function describe(cookie){
 return{name:String(cookie.name||'').slice(0,256),domain:String(cookie.domain||'').slice(0,253),path:String(cookie.path||'/').slice(0,512),
  expires:Number.isFinite(cookie.expirationDate)&&!cookie.session?Math.round(cookie.expirationDate*1000):null,
  secure:!!cookie.secure,httpOnly:!!cookie.httpOnly,sameSite:typeof cookie.sameSite==='string'?cookie.sameSite:'',
  hostOnly:!!cookie.hostOnly,size:sizeOf(cookie)};
}
function cookiesFor(cookies,site){
 if(!validSite(site))return [];
 return (Array.isArray(cookies)?cookies:[]).filter(c=>belongsTo(c,site)).slice(0,MAX_LIST).map(describe)
  .sort((a,b)=>a.domain.localeCompare(b.domain)||a.name.localeCompare(b.name));
}
// The address Chromium needs to remove a cookie (its domain, path and scheme).
function removalUrl(cookie){
 const host=String(cookie?.domain||'').replace(/^\.+/,'');
 if(!host||!/^[a-z0-9.-]+$/i.test(host))return '';
 const path=String(cookie?.path||'/').startsWith('/')?String(cookie.path||'/'):'/';
 return (cookie.secure?'https://':'http://')+host+path;
}
// The cookie the page asked about, matched exactly against the real jar (never trusted as sent).
function findExact(cookies,{name,domain,path}={}){
 return (Array.isArray(cookies)?cookies:[]).find(c=>c.name===name&&c.domain===domain&&(c.path||'/')===(path||'/'))||null;
}

module.exports={siteOf,validSite,belongsTo,groupBySite,cookiesFor,removalUrl,findExact};
