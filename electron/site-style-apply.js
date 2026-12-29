'use strict';
// The page side of site styles: one inserted stylesheet per page, keyed by the key insertCSS returns, so an edit
// replaces the old sheet with no reload and stopping removes it again. Pure plumbing: main.js decides where the rules
// live, which pages exist and which window is private.
function pageUrl(wc){
 let value='';try{value=wc.getURL()}catch{return null}
 let url;try{url=new URL(value)}catch{return null}
 if(url.protocol!=='https:'&&url.protocol!=='http:')return null;
 if(/\.pdf$/i.test(url.pathname))return null;                     // the PDF viewer is not a page we can style
 return url;
}

// sheetFor(url,wc) returns {css, host, selector} for an address, or null when nothing applies.
function createSiteStyleLayer({sheetFor,onChange,urlFor=pageUrl}){
 const pages=new Map();      // webContents.id -> {wc,key,host,css}
 const attached=new Set();
 const queues=new Map();     // one insert/remove at a time per page
 const matches=new Map();    // host -> {count,at} seen on the page in this run

 const remove=async(wc,key)=>{try{await wc.removeInsertedCSS(key)}catch{}};
 const enqueue=(wc,task)=>{
  const previous=queues.get(wc.id)||Promise.resolve();
  const next=previous.then(task,task).catch(()=>{});
  queues.set(wc.id,next);
  next.then(()=>{if(queues.get(wc.id)===next)queues.delete(wc.id)});
  return next;
 };

 async function stop(wc){
  const entry=pages.get(wc.id);
  pages.delete(wc.id);
  if(entry&&entry.key)await remove(wc,entry.key);
 }

 async function sync(wc,{fresh=false}={}){
  if(!wc||wc.isDestroyed())return;
  const url=urlFor(wc);
  const sheet=url?sheetFor(url,wc):null;
  const entry=pages.get(wc.id);
  if(!sheet||!sheet.css){
   if(entry)await stop(wc);
   return;
  }
  if(!fresh&&entry&&entry.css===sheet.css&&entry.host===sheet.host)return;
  let key='';
  // The default (author) origin: Electron's removeInsertedCSS leaves a user-origin sheet on the page, so deleting or
  // editing a rule would never take the old one away. The generated declarations are !important already.
  try{key=await wc.insertCSS(sheet.css)}catch{return}
  if(!key)return;
  if(wc.isDestroyed()){await remove(wc,key);return}
  // The new sheet is in place before the old one goes, so an edit does not blink.
  if(entry&&entry.key&&entry.key!==key)await remove(wc,entry.key);
  pages.set(wc.id,{wc,key,host:sheet.host,css:sheet.css});
  if(sheet.selector){try{wc.send('kinan:site-style-measure',{host:sheet.host,selector:sheet.selector})}catch{}}
  if(typeof onChange==='function')onChange({host:sheet.host,key});
 }

 // attach(wc,{ownerOf}) follows one page from its first load: a new document gets the saved sheet again, a private
 // window never does, and leaving the site takes the sheet away.
 function attach(wc,{ownerOf,allowPrivate=false}={}){
  if(!wc||attached.has(wc))return;
  attached.add(wc);
  const run=()=>{
   if(wc.isDestroyed())return;
   const owner=typeof ownerOf==='function'?ownerOf():null;
   if(!owner||(!allowPrivate&&owner.private)){enqueue(wc,()=>stop(wc));return}
   enqueue(wc,()=>sync(wc,{fresh:true}));
  };
  wc.on('dom-ready',run);
  wc.on('did-navigate',run);
  wc.on('destroyed',()=>{
   attached.delete(wc);pages.delete(wc.id);queues.delete(wc.id);
  });
 }

 async function refreshAll(){
  await Promise.all([...attached].filter(wc=>!wc.isDestroyed()).map(wc=>enqueue(wc,()=>sync(wc,{fresh:true}))));
 }

 async function clearSite(host){
  const wanted=String(host||'');
  await Promise.all([...attached].filter(wc=>!wc.isDestroyed()&&pages.get(wc.id)?.host===wanted)
   .map(wc=>enqueue(wc,()=>sync(wc,{fresh:true}))));
 }

 // A page reports how many elements a saved selector still matches: the settings list marks a rule that no longer does.
 function noteCount(host,count){
  const key=String(host||'');if(!key||!Number.isFinite(count))return;
  matches.set(key,{count:Math.max(0,Math.floor(count)),at:Date.now()});
 }
 const matchFor=host=>matches.get(String(host||''))||null;
 const activeHosts=()=>[...new Set([...pages.values()].map(entry=>entry.host))];

 return {attach,sync,refreshAll,clearSite,noteCount,matchFor,activeHosts};
}
module.exports={createSiteStyleLayer,pageUrl};
