'use strict';
// Site dark mode in the main process: reads the vendored Dark Reader library once, decides per page (site-dark-plan.js),
// injects it into the page's own isolated world, and keeps the early dark background that hides the white flash.
// A stylesheet from another origin is the one thing fetched again, without cookies (site-dark-css.js has the rules).
const fs=require('node:fs'),path=require('node:path');
const PLAN=require('./site-dark-plan.js');
const {fetchStylesheet}=require('./site-dark-css.js');
const LIBRARY_PATH=path.join(__dirname,'..','vendor','darkreader','darkreader.js');
// Isolated world 7413: the library's globals never appear in the page's own JavaScript.
const WORLD=7413;
// The colour behind the page until the real background is known: the same near-black Dark Reader uses for `dynamic`.
const EARLY_BG='#181a1b';
const EARLY_CSS='html{background-color:'+EARLY_BG+'!important}html{color-scheme:dark!important}';
// One document may ask for this many sheets and bytes; a real site stays far below both.
const MAX_SHEETS=150,MAX_SHEET_BYTES=24*1024*1024;
// Runs in the library's world: its cross-origin loads wait here until the main process takes them (it cannot be called
// from this world, so it asks for the next one).
// A sheet already received is kept for the document, so moving a slider repaints at once without asking again.
const BRIDGE=`(()=>{if(window.__kinanCss)return;const queue=[],waiting=new Map(),sheets=new Map();let wake=null,count=0;
 window.__kinanCss={next:()=>new Promise(r=>{if(queue.length)r(queue.shift());else wake=r}),
  done:(id,text)=>{const w=waiting.get(id);waiting.delete(id);if(!w)return;
   if(typeof text==='string'){sheets.set(w[2],text);w[0](text)}else w[1](new Error('css'))}};
 DarkReader.Plugins={fetch:({url,responseType})=>new Promise((resolve,reject)=>{
  if(responseType!=='text'){reject(new Error('css only'));return}
  const known=sheets.get(String(url));if(known!==undefined){resolve(known);return}
  const id=++count;waiting.set(id,[resolve,reject,String(url)]);const item={id,url:String(url)};
  if(wake){wake(item);wake=null}else queue.push(item)})}})()`;
const PROBE=`(()=>{const h=document.documentElement,b=document.body||h;
 const hb=getComputedStyle(h).backgroundColor,bb=getComputedStyle(b).backgroundColor;
 const meta=document.querySelector('meta[name="theme-color"]');
 return {htmlBg:hb,bodyBg:bb,scheme:String(getComputedStyle(h).colorScheme||''),meta:meta?String(meta.content||'').slice(0,60):''}})()`;
let library=null;
function librarySource(){
 // Share the lazy read across tabs, including the existing fallback for a missing bundled asset.
 if(library===null)library=fs.promises.readFile(LIBRARY_PATH,'utf8').catch(()=>'');
 return library;
}
function parseColor(value){
 const m=/rgba?\(([^)]+)\)/.exec(String(value||''));
 if(!m)return null;
 const parts=m[1].split(/[,/ ]+/).map(Number);
 if(parts.length<3||parts.some(n=>!Number.isFinite(n)))return null;
 const alpha=parts.length>3?parts[3]:1;
 if(!(alpha>0))return null;
 return parts.slice(0,3);
}
function luminance(value){
 const rgb=parseColor(value);
 if(!rgb)return null;
 const channel=n=>{const v=n/255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};
 return 0.2126*channel(rgb[0])+0.7152*channel(rgb[1])+0.0722*channel(rgb[2]);
}
// A page is dark on its own when its visible background is dark. A transparent body falls back to <html>, then to the
// theme-color a site declares, then to its color-scheme.
function pageIsDark(detection){
 if(!detection||typeof detection!=='object')return false;
 const body=luminance(detection.bodyBg),html=luminance(detection.htmlBg);
 if(body!==null)return body<PLAN.DARK_PAGE;
 if(html!==null)return html<PLAN.DARK_PAGE;
 const meta=luminance(detection.meta)||luminance(detection.meta&&/^#[0-9a-f]{6}$/i.test(detection.meta)
  ?'#'+detection.meta.slice(5,7)+detection.meta.slice(3,5)+detection.meta.slice(1,3):'');
 if(meta!==null)return meta<PLAN.DARK_PAGE;
 return /dark/i.test(String(detection.scheme||''));
}
function createSiteDark({getStore,persistSoon,notifyAll,themeDark,onChange,sessionFetch}){
 const pages=new Map();
 const isDarkTheme=()=>{try{return !!themeDark()}catch{return false}};
 const savedPrefs=()=>PLAN.normalizePrefs(getStore?.()?.siteDark);
 const savePrefs=next=>{const store=getStore?.();if(store)store.siteDark=next;try{persistSoon?.()}catch{}};
 function call(entry,code){
  const wc=entry.wc;
  if(!wc||wc.isDestroyed?.())return Promise.resolve(undefined);
  return wc.executeJavaScriptInIsolatedWorld(WORLD,[{code}]).catch(()=>undefined);
 }
 async function insertEarly(entry){
  if(entry.earlyKey)return;
  const wc=entry.wc;
  if(!wc||wc.isDestroyed?.())return;
  // The author origin: removeInsertedCSS leaves a user-origin sheet on the page, so switching off kept the dark colour.
  try{entry.earlyKey=await wc.insertCSS(EARLY_CSS)}catch{entry.earlyKey=''}
 }
 async function removeEarly(entry){
  const key=entry.earlyKey,wc=entry.wc;
  entry.earlyKey='';
  if(!key||!wc||wc.isDestroyed?.())return;
  try{await wc.removeInsertedCSS(key)}catch{}
 }
 async function probe(entry){
  const result=await call(entry,PROBE);
  return result&&typeof result==='object'?result:null;
 }
 async function disable(entry){
  if(entry.enabled){
   await call(entry,'window.DarkReader&&DarkReader.disable()');
   entry.enabled=false;
  }
 }
 async function serveSheets(entry){
  if(entry.serving||!sessionFetch)return;
  entry.serving=true;
  const doc=entry.doc;let count=0,bytes=0,running=0;
  for(;;){
   const item=await call(entry,'window.__kinanCss&&window.__kinanCss.next()');
   if(!item||entry.doc!==doc)return;
   const answer=text=>{if(entry.doc===doc)void call(entry,'window.__kinanCss.done('+Number(item.id)+','+JSON.stringify(text)+')')};
   if(++count>MAX_SHEETS||bytes>MAX_SHEET_BYTES){answer(null);continue}
   // A few at a time, so the total limit cannot be passed by many requests that all started under it.
   while(running>=4&&entry.doc===doc)await new Promise(resolve=>setTimeout(resolve,25));
   running++;
   fetchStylesheet({sessionFetch,session:entry.wc.session,url:item.url,pageUrl:entry.wc.getURL()})
    .then(text=>{if(bytes+text.length>MAX_SHEET_BYTES){bytes=MAX_SHEET_BYTES+1;answer(null);return}bytes+=text.length;answer(text)}).catch(()=>answer(null)).finally(()=>{running--});
  }
 }
 async function enable(entry,settings){
  const options=JSON.stringify(PLAN.libraryOptions(settings));
  if(entry.enabled&&entry.options===options)return true;
  const doc=entry.doc,url=entry.wc.getURL();
  const source=await librarySource();
  if(entry.doc!==doc||entry.wc.isDestroyed?.()||entry.wc.getURL()!==url)return null;
  if(!source)return false;
  const present=await call(entry,"typeof window.DarkReader==='object'&&typeof DarkReader.enable==='function'");
  if(present!==true)await call(entry,source);
  await call(entry,BRIDGE);
  void serveSheets(entry);
  // The library keeps the sheets it already painted, so new values on a dark page need a fresh start (one task: no flash).
  const restart=entry.enabled?'DarkReader.disable();':'';
  const result=await call(entry,'(()=>{try{if(!window.DarkReader)return "missing";'+restart+'DarkReader.enable('+options+');return "on"}catch(e){return "error"}})()');
  entry.enabled=result==='on';entry.options=options;
  return entry.enabled;
 }
 // One decision per page, serialised: dom-ready, an in-page navigation and a theme change can overlap, and the
 // library must never be enabled twice or disabled while it is still being applied.
 function schedule(entry,{early=false}={}){
  entry.queue=entry.queue.then(async()=>{
   const wc=entry.wc;
   if(!wc||wc.isDestroyed?.())return;
   const url=wc.getURL();
   const key=PLAN.siteKeyOf(url);
   if(!key){await disable(entry);await removeEarly(entry);entry.key='';entry.reason='not-a-site';publish(entry);return}
   const decided=PLAN.decide({prefs:savedPrefs(),url,themeDark:isDarkTheme()});
   if(early){
    if(decided.darken)await insertEarly(entry);
    else await removeEarly(entry);
    return;
   }
   // Only a page as the site drew it can be judged: once the library (or the early colour) is on it, it reads as dark,
   // and a second pass would switch the page off again.
   let detectedDark=entry.detected;
   if(!entry.enabled){await removeEarly(entry);detectedDark=pageIsDark(await probe(entry))}
   const decision=PLAN.decide({prefs:savedPrefs(),url,themeDark:isDarkTheme(),detectedDark});
   entry.key=key;entry.detected=detectedDark;entry.reason=decision.reason;
   if(!decision.darken){await disable(entry);await removeEarly(entry);publish(entry);return}
   // The page is already covered in the early colour; the library paints over it, then the early rule comes out.
   await insertEarly(entry);
   const ok=await enable(entry,decision.settings);
   if(ok===null)return;
   if(ok)await removeEarly(entry);
   publish(entry);
  }).catch(()=>{});
  return entry.queue;
 }
 function publish(entry){try{onChange?.()}catch{}}
 function attach(wc,{isPrivate=false}={}){
  if(!wc||wc.isDestroyed?.())return;
  if(pages.has(wc.id))return pages.get(wc.id);
  const entry={wc,isPrivate,queue:Promise.resolve(),enabled:false,detected:false,reason:'',key:'',earlyKey:'',doc:0,serving:false};
  pages.set(wc.id,entry);
  // A new document starts clean. A call into the old one may never answer, so the queue starts over too.
  wc.on('did-navigate',()=>{
   if(wc.isDestroyed())return;
   entry.doc++;entry.serving=false;entry.enabled=false;entry.detected=false;entry.earlyKey='';entry.queue=Promise.resolve();
   void schedule(entry,{early:true});
  });
  wc.on('dom-ready',()=>{void schedule(entry)});
  // A single-page app often paints after dom-ready: a page judged dark on its splash is judged once more.
  const again=()=>{if(!wc.isDestroyed()&&entry.reason==='site-already-dark')void schedule(entry)};
  wc.on('did-finish-load',()=>{again();setTimeout(again,2500).unref?.()});
  wc.on('did-navigate-in-page',(_event,url,isMainFrame)=>{
   if(isMainFrame===false||wc.isDestroyed())return;
   // A single-page app changed view without a new document: the host usually stays the same, so the decision and the
   // library's own observers are still right. A different host (or leaving the site) is decided again.
   if(PLAN.siteKeyOf(url)!==entry.key)void schedule(entry);
  });
  wc.once('destroyed',()=>{pages.delete(wc.id)});
  return entry;
 }
 function reapplyAll(){
  for(const entry of pages.values())void schedule(entry);
 }
 // Keeps the library off pages that become dark on their own later (a site's own theme switch).
 function rescan(entry){return schedule(entry)}
 function describe(wc,url,isPrivate=false){
  const entry=wc&&!wc.isDestroyed?.()?pages.get(wc.id):null;
  const prefs=savedPrefs();
  const key=PLAN.siteKeyOf(url);
  const detectedDark=!!entry?.detected;
  const decision=PLAN.decide({prefs,url,themeDark:isDarkTheme(),detectedDark});
  const settings=PLAN.siteSettings(prefs,key);
  return {available:!!key,key,mode:prefs.mode,on:settings.on,
   detectedDark,darken:decision.darken,reason:decision.reason,
   brightness:settings.brightness,contrast:settings.contrast,sepia:settings.sepia};
 }
 function setSite({url,on,brightness,contrast,sepia,remove}={},options={}){
  if(options.private)return {ok:false,error:'private'};
  const key=PLAN.siteKeyOf(url);
  if(!key)return {ok:false,error:'not-a-site'};
  const prefs=savedPrefs();
  const next=JSON.parse(JSON.stringify(prefs));
  if(remove){
   delete next.sites[key];
  }else{
   const site={...(next.sites[key]||{})};
   if(on===true||on===false)site.on=on;
   else if(on===null)delete site.on;
   for(const [name,limits] of [['brightness',PLAN.LIMITS.brightness],['contrast',PLAN.LIMITS.contrast],['sepia',PLAN.LIMITS.sepia]]){
    const value=[brightness,contrast,sepia][['brightness','contrast','sepia'].indexOf(name)];
    if(value!==undefined)site[name]=PLAN.clamp(value,limits,PLAN.DEFAULT[name]);
   }
   for(const name of Object.keys(PLAN.DEFAULT))if(site[name]===PLAN.DEFAULT[name])delete site[name];
   if(Object.keys(site).length)next.sites[key]=site;
   else delete next.sites[key];
  }
  savePrefs(next);
  reapplyKey(key);
  try{notifyAll?.()}catch{}
  return {ok:true};
 }
 function setMode(mode,options={}){
  if(options.private)return {ok:false,error:'private'};
  if(!PLAN.MODES.includes(mode))return {ok:false,error:'mode'};
  const prefs=savedPrefs();savePrefs({...prefs,mode});
  reapplyAll();try{notifyAll?.()}catch{}
  return {ok:true};
 }
 function reapplyKey(key){
  for(const entry of pages.values()){
   const wc=entry.wc;
   if(!wc||wc.isDestroyed?.())continue;
   if(PLAN.siteKeyOf(wc.getURL())===key)void schedule(entry);
  }
 }
 function listSites(){
  const prefs=savedPrefs();
  return Object.entries(prefs.sites).map(([key,site])=>({key,...PLAN.siteSettings(prefs,key)})).sort((a,b)=>a.key.localeCompare(b.key));
 }
 function state(){
  return {mode:savedPrefs().mode,sites:listSites()};
 }
 function dispose(){
  for(const entry of pages.values()){void removeEarly(entry)}
  pages.clear();
 }
 return {attach,reapplyAll,rescan,describe,setSite,setMode,listSites,state,dispose,pageIsDark,EARLY_BG};
}
module.exports={createSiteDark,pageIsDark,luminance,EARLY_BG,LIBRARY_PATH,PLAN};
