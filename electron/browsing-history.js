'use strict';
// Visit titles may arrive after a navigation commits. A temporary browser title
// must never become the permanent label in History. No network access here.
const TEMPORARY=new Set(['Loading','Loading…','Loading...','جارٍ التحميل…','جاري التحميل','جارٍ التحميل','New tab','New Tab','تبويب جديد']);
// Network authentication embedded in a URL is not a bookmark/history label.
function historyURL(url){
 try{
  const parsed=new URL(url);
  if(!['http:','https:'].includes(parsed.protocol)||(!parsed.username&&!parsed.password))return url;
  parsed.username='';parsed.password='';
  return parsed.href;
 }catch{return url}
}
function makeVisit(url,title,at=Date.now()){
 return{url:historyURL(url),title:titleFor(url,title),at};
}
function titleFor(url,title){
 const cleaned=historyURL(url);
 let value=String(title||'').trim();
 if(cleaned!==url)value=value.replaceAll(url,()=>cleaned);
 if(value&&!TEMPORARY.has(value))return value.slice(0,160);
 try{return new URL(url).hostname||String(url)}catch{return String(url||'').slice(0,160)}
}
function updateVisit(history,visit,url,title){
 if(!visit||visit.url!==historyURL(url)||!history.includes(visit))return false;
 const value=titleFor(url,title);if(visit.title===value)return false;
 visit.title=value;return true;
}
// Work only on the current in-memory history, not portable backups or recovery points.
function sanitizeLoadedHistory(history){
 if(!Array.isArray(history))return history;
 let changed=false;
 const next=history.map(visit=>{
  if(!visit||typeof visit.url!=='string'||!visit.url.includes('@'))return visit;
  const {url,title}=visit,cleaned=historyURL(url);
  if(cleaned===url)return visit;
  changed=true;
  const copy={...visit,url:cleaned};
  if(typeof title==='string'&&title.includes(url))copy.title=title.replaceAll(url,()=>cleaned);
  return copy;
 });
 return changed?next:history;
}
module.exports={makeVisit,titleFor,updateVisit,sanitizeLoadedHistory};
