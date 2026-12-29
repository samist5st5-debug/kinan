'use strict';
const {liveStore}=require('./live-store.js');
// Page tools IPC (translate, reader mode, app icons, version), moved out of main.js with the handler code unchanged.
const READER=require('./reader-mode.js');
const {normalizeTranslation,patchTranslation}=require('./translation/translation-settings.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerPageToolsIpc({handle,getStore,pageTranslation,translateHint,translationModels,translateInto,openPacksFolder,APPLICATION_VERSION,appIconCache,applyReaderPrefs,enterReader,exitReader,persistSoon,refreshMissingAppIcons,summarizer,nativeText,liveContents}){
 const store=liveStore(getStore);
// On this device for Arabic <-> English, Google Translate in a new tab for other languages (page-translation.js).
// A second call on a translated page shows the original. Returns translated | restored | fallback | failed | false.
handle('translate-page',(p,action)=>{
 const tab=p.tabs.find(x=>x.id===p.activeId);
 // The current document might already be original (for example, after a reload). Never translate it here.
 if(action==='original'&&!pageTranslation.isTranslated(tab?.view?.webContents))return 'restored';
 return pageTranslation.toggle(p,tab,translateInto());
});
// The translation hint (translate-hint.js): what to offer for the active page, its pack download, and "not for this site".
handle('translate-hint',p=>translateHint.info(p));
handle('translate-hint-download',(p,lang,url)=>p.private?{ok:false,error:'private'}:translateHint.download(p,lang,url));
handle('translate-hint-cancel',(p,lang)=>p.private?false:translateHint.cancel(lang));
handle('translate-hint-never',(p,url)=>p.private?false:translateHint.never(url));
// Settings › Language and translation (translation-settings.js, translation-models.js). translate-settings answers
// {settings,neverSites}; the set channel takes a partial patch and answers the saved settings.
handle('translate-settings',()=>({settings:normalizeTranslation(store.translation),neverSites:translateHint.neverList()||[]}));
handle('translate-settings-set',(_p,patch)=>{store.translation=patchTranslation(store.translation,patch);persistSoon();return store.translation});
handle('translate-never-site-remove',(_p,host)=>!!translateHint.forget(host));
// Translation models: installed list (built-in Arabic <-> English included), Mozilla's desktop catalog, add a language
// (progress as kinan:translate-pack-progress, cancel through translate-hint-cancel), remove one, open the folder.
handle('translate-packs-list',()=>translationModels.list());
handle('translate-packs-catalog',()=>translationModels.catalog());
handle('translate-packs-install',(p,lang)=>translationModels.install(lang,progress=>{
  if(p?.win&&!p.win.isDestroyed()&&!p.win.webContents.isDestroyed())p.win.webContents.send('kinan:translate-pack-progress',progress)}));
handle('translate-packs-remove',(_p,lang)=>{
  const removed=!!translationModels.remove(lang);
  // A removed language cannot stay the one pages are translated into: back to the interface language.
  if(removed&&normalizeTranslation(store.translation).target===String(lang||'').toLowerCase()){store.translation=patchTranslation(store.translation,{target:''});persistSoon()}
  return removed;
});
// The folder is main's own (<userData>/translation-packs); nothing from the window names it.
handle('translate-packs-open-folder',()=>openPacksFolder());
handle('reader-toggle',async p=>{
  const t=p.tabs.find(x=>x.id===p.activeId);if(!t)return{ok:false};
  if(t.reader)return{ok:exitReader(p,t)};
  return enterReader(p,t);
});
handle('reader-prefs',p=>READER.normalizePrefs(p?.private?p.privateReaderPrefs||store.readerPrefs:store.readerPrefs));
handle('reader-prefs-set',async(p,prefs)=>{
  if(p.private){
    p.privateReaderPrefs=READER.normalizePrefs({...READER.normalizePrefs(p.privateReaderPrefs||store.readerPrefs),...(prefs&&typeof prefs==='object'?prefs:{})});
    await applyReaderPrefs(null,p);return p.privateReaderPrefs;
  }
  store.readerPrefs=READER.normalizePrefs({...READER.normalizePrefs(store.readerPrefs),...(prefs&&typeof prefs==='object'?prefs:{})});
  persistSoon();await applyReaderPrefs();return store.readerPrefs;
});
// «أبرز الجمل» in reader mode (owner 2026-12-11, item 16; local-summarize.js): the article's own most telling
// sentences, picked on this device by the extractive engine; nothing is sent anywhere and nothing is written. The
// panel sits at the top of the reader page; progress goes to the window as kinan:reader-summary-progress. One job at
// a time: a press while one runs stops it (reader-summary-cancel).
const SUMMARY_WORLD=1998;
let summaryJob=null; // {tabId, p}
const showSummary=async(wc,view)=>{try{if(wc&&!wc.isDestroyed())await wc.executeJavaScriptInIsolatedWorld(SUMMARY_WORLD,[{code:READER.summaryScript(view)}])}catch{}};
const summaryProgress=(p,value)=>{try{if(p?.win&&!p.win.isDestroyed()&&!p.win.webContents.isDestroyed())p.win.webContents.send('kinan:reader-summary-progress',value)}catch{}};
const summaryLabels=()=>({title:nativeText('readerSummaryTitle'),note:nativeText('readerSummaryNote')});
handle('reader-summarize',async p=>{
  const t=p.tabs.find(x=>x.id===p.activeId);const wc=t?.reader&&liveContents?.(t);
  if(!t||!wc||!summarizer)return{ok:false,reason:!summarizer?'unavailable':'not-reader'};
  if(summaryJob){summarizer.cancel();summaryJob=null}
  let text='';try{text=String(await wc.executeJavaScriptInIsolatedWorld(SUMMARY_WORLD,[{code:READER.ARTICLE_TEXT_SCRIPT}])||'')}catch{}
  const job={tabId:t.id,p};summaryJob=job;
  await showSummary(wc,{state:'running',...summaryLabels(),text:nativeText('readerSummaryRunning')});
  summaryProgress(p,{tabId:t.id,running:true,done:0,total:0});
  try{
    const result=await summarizer.summarize(text,null,progress=>{if(summaryJob===job)summaryProgress(p,{tabId:t.id,running:true,done:progress.done,total:progress.total})});
    if(summaryJob!==job)return{ok:false,reason:'cancelled'};
    await showSummary(wc,{state:'done',...summaryLabels(),sentences:result.sentences,reveal:true});
    return{ok:true,count:result.sentences.length,method:result.method,lang:result.lang};
  }catch(error){
    const reason=error?.cancelled?'cancelled':error?.name==='SummarizerTooShort'?'too-short':error?.name==='SummarizerUnavailable'?'unavailable':'failed';
    const key={cancelled:'readerSummaryCancelled','too-short':'readerSummaryTooShort',unavailable:'readerSummaryUnavailable',failed:'readerSummaryFailed'}[reason];
    if(summaryJob===job||reason==='cancelled')await showSummary(wc,{state:'message',...summaryLabels(),text:nativeText(key)});
    return{ok:false,reason};
  }finally{if(summaryJob===job){summaryJob=null;summaryProgress(p,{tabId:t.id,running:false})}}
});
handle('reader-summary-cancel',()=>{if(!summaryJob)return false;const job=summaryJob;summaryJob=null;summarizer?.cancel();summaryProgress(job.p,{tabId:job.tabId,running:false});return true});
handle('app-icon-refresh',async p=>{appIconCache.clear();for(const entry of store.apps)entry.iconVersion=0;await refreshMissingAppIcons();return true});
handle('app-version',()=>APPLICATION_VERSION);
}
module.exports={registerPageToolsIpc};
