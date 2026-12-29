'use strict';
// The translation hint: a small offer under the address bar when a finished page is in another language than the
// interface. The window asks for it (translate-hint) after a page loads; a language with no pack yet is offered with
// its download size, the download reports its progress to the window, which translates the page once it is in.
// "Don't ask for this site" is kept per host in store.translateHintNever. Settings (translation-settings.js) choose the
// language to translate into, languages never offered, and languages translated at once (auto) when their model is here.
const {normalizeTranslation,targetOf}=require('./translation-settings.js');
const NEVER_MAX=500;

const hostOf=url=>{try{const u=new URL(url);return /^https?:$/.test(u.protocol)?u.hostname.toLowerCase():''}catch{return ''}};
const normalizeNever=list=>[...new Set((Array.isArray(list)?list:[]).map(x=>String(x||'').toLowerCase().trim())
 .filter(x=>/^[a-z0-9.-]{1,253}$/.test(x)))].slice(-NEVER_MAX);

function createTranslateHint({pageTranslation,languagePacks,languageName,getStore,persistSoon,errorLog=null}){
 const settings=()=>normalizeTranslation(getStore()?.translation);
 const activeTab=p=>p?.tabs?.find(x=>x.id===p.activeId)||null;
 const uiLang=()=>getStore()?.language==='en'?'en':'ar';
 const addressOf=tab=>tab?.reader?.url||tab?.view?.webContents?.getURL?.()||tab?.url||'';
 // info(p): {tabId,url,lang,name,to,toName,auto,installed,mb} for the active tab, or null when there is nothing to offer.
 // auto: the page's language is one the user always translates and its model is here, so the window translates it
 // without asking.
 async function info(p){
  const tab=activeTab(p),url=addressOf(tab),host=hostOf(url);
  if(!tab||!host||normalizeNever(getStore()?.translateHintNever).includes(host))return null;
  const ui=uiLang(),prefs=settings(),found=await pageTranslation.language(tab,targetOf(prefs,ui));
  if(!found||prefs.never.includes(found.from))return null;
  const base={tabId:tab.id,url,lang:found.from,name:languageName(found.from,ui),to:found.to,toName:languageName(found.to,ui),
   auto:!!found.available&&prefs.always.includes(found.from),installed:!!found.available,mb:0,downloading:!!languagePacks.downloading?.(found.from)};
  if(found.available)return base;
  if(p?.private)return null;
  let offer=null;try{offer=await languagePacks.offer(found.from)}catch{}
  if(!offer)return null; // no pack from Mozilla for it: the page menu still offers Google Translate
  return {...base,mb:Math.max(1,Math.round(offer.size/1048576))};
 }
 const send=(p,channel,value)=>{if(p?.win&&!p.win.isDestroyed()&&!p.win.webContents.isDestroyed())p.win.webContents.send(channel,value)};
 // download(p,lang,url): {ok:true,samePage} as soon as the pack is in (no translation here), {ok:false,cancelled:true},
 // or {ok:false,error}. Progress goes to the window as kinan:translate-pack-progress {lang,received,total}.
 async function download(p,lang,url=''){
  lang=String(lang||'').toLowerCase();if(!/^[a-z]{2,3}$/.test(lang))return {ok:false,error:'language'};
  let last=0;
  try{
   await languagePacks.install(lang,progress=>{
    if(!progress||!('total' in progress))return;const now=Date.now();
    if(now-last<150&&progress.received<progress.total)return;last=now;
    send(p,'kinan:translate-pack-progress',{lang,received:progress.received,total:progress.total});
   });
  }catch(error){
   if(error?.cancelled)return {ok:false,cancelled:true};
   errorLog?.write?.('translation-pack',lang,error?.message||String(error));return {ok:false,error:'download'};
  }
  // The pack is in: the window shows that at once and starts the translation itself, so the hint never waits on a
 // long page. samePage says whether the active tab is still the page the hint was for.
 const tab=activeTab(p);
 return {ok:true,samePage:!!tab&&(!url||addressOf(tab)===url)};
 }
 const cancel=lang=>!!languagePacks.cancel?.(String(lang||'').toLowerCase());
 // never(url): the hint is not shown again for that host.
 function never(url){
  const host=hostOf(url),store=getStore();if(!host||!store)return false;
  store.translateHintNever=normalizeNever([...normalizeNever(store.translateHintNever),host]);persistSoon?.();return true;
 }
 // forget(host): the offer comes back for that host (Settings › never-translate sites).
 function forget(host){
  const store=getStore(),value=String(host||'').toLowerCase().trim();if(!store||!value)return false;
  const list=normalizeNever(store.translateHintNever);if(!list.includes(value))return false;
  store.translateHintNever=list.filter(x=>x!==value);persistSoon?.();return true;
 }
 const neverList=()=>normalizeNever(getStore()?.translateHintNever);
 return {info,download,cancel,never,forget,neverList};
}

module.exports={createTranslateHint,normalizeNever};
