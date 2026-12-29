'use strict';
const {liveStore}=require('./live-store.js');
// Reader mode and tab sleep (the readable-page check, entering and leaving reader mode, applying reader preferences, and unloading tabs that have been idle), moved out of main.js with the code unchanged.
const READER=require('./reader-mode.js');
const {shellLook}=require('./shell-look.js');
const TAB_SLEEP=require('./tab-sleep.js');
const {liveContents,ownsPage}=require('./page-state.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createReaderSleepController({getStore,nativeText,notify,profiles,releasePage,safeWebURL,externallyBusy=()=>false}){
 const store=liveStore(getStore);
// Reader mode (see reader-mode.js). World 1999 is ours: separate from the page and the preload.
const READER_WORLD=1999;let readerableCode=null;
function scheduleReaderCheck(p,t,wc){
  if(t.reader||t.readerCheckTimer)return;
  t.readerCheckTimer=setTimeout(async()=>{
    t.readerCheckTimer=null;
    if(!ownsPage(p,t,wc)||t.reader||!safeWebURL(wc.getURL()))return;
    const url=wc.getURL(),document=t.readerDocument;let result=false;
    const stillCurrent=()=>ownsPage(p,t,wc)&&!t.reader&&t.readerDocument===document&&wc.getURL()===url;
    try{
      readerableCode=readerableCode||await READER.readerableScript();
      if(!stillCurrent())return;
      result=await wc.executeJavaScriptInIsolatedWorld(READER_WORLD,[{code:readerableCode}])===true;
    }catch{}
    if(stillCurrent()&&t.readerable!==result){t.readerable=result;notify(p)}
  },500);
}
// Pressed again while the article is still being read: the same entry, never a second reader page in history.
function enterReader(p,t){
  if(t.readerEntering&&(t.reader||t.readerEnteringDocument===t.readerDocument))return t.readerEntering;
  const document=t.readerDocument;
  const run=enterReaderNow(p,t);t.readerEntering=run;t.readerEnteringDocument=document;
  const done=()=>{if(t.readerEntering===run)t.readerEntering=null};run.then(done,done);
  return run;
}
async function enterReaderNow(p,t){
  const wc=liveContents(t);if(!wc)return{ok:false};
  const url=wc.getURL(),document=t.readerDocument;if(!safeWebURL(url))return{ok:false};
  const stillCurrent=()=>ownsPage(p,t,wc)&&t.readerDocument===document&&wc.getURL()===url;
  let article=null;
  try{
    const code=await READER.extractionScript();
    if(!stillCurrent())return{ok:false};
    article=await wc.executeJavaScriptInIsolatedWorld(READER_WORLD,[{code}]);
  }catch{}
  if(!stillCurrent())return{ok:false};
  if(!article||typeof article.html!=='string'||!article.html.trim())return{ok:false,reason:'not-article'};
  const dataUrl=readerDataUrl(article,url,{prefs:p.private?p.privateReaderPrefs||store.readerPrefs:store.readerPrefs});
  const previous=t.readerLast;
  t.reader={url};t.readerLast={dataUrl,url};t.readerable=true;t.readerCssKey=null;
  const entry=t.reader;
  try{await wc.loadURL(dataUrl)}catch{
    if(t.reader===entry){t.reader=null;t.readerLast=previous;if(ownsPage(p,t,wc))notify(p)}
    return{ok:false,reason:'load-failed'};
  }
  if(!ownsPage(p,t,wc)||t.reader!==entry)return{ok:false};
  void applyReaderPrefs(t);
  notify(p);return{ok:true};
}
// summary:false leaves out the «أبرز الجمل» chip: only a tab's window has the summary card it opens.
function readerDataUrl(article,url,{summary=true,prefs=store.readerPrefs}={}){
  const html=READER.renderDocument({article,url,prefs,labels:{minutes:{one:nativeText('readerMinutesOne'),two:nativeText('readerMinutesTwo'),few:nativeText('readerMinutesFew'),other:nativeText('readerMinutes')},lang:store.language==='en'?'en':'ar',original:nativeText('readerOriginal'),summarize:summary?nativeText('readerSummarize'):''}});
  return 'data:text/html;charset=utf-8,'+encodeURIComponent(html.toWellFormed());
}
// The floating window's reader view (2026-12-16): the same article and page as a tab's, for a page that has no tab;
// null when the page holds no article or moved on meanwhile.
async function readerDocument(wc){
  if(!wc||wc.isDestroyed())return null;const url=wc.getURL();if(!safeWebURL(url))return null;
  let article=null;
  try{
    const code=await READER.extractionScript();
    if(wc.isDestroyed()||wc.getURL()!==url)return null;
    article=await wc.executeJavaScriptInIsolatedWorld(READER_WORLD,[{code}]);
  }catch{}
  if(wc.isDestroyed()||wc.getURL()!==url||!article||typeof article.html!=='string'||!article.html.trim())return null;
  return readerDataUrl(article,url,{summary:false});
}
function exitReader(p,t){
  const wc=liveContents(t),target=t.reader?.url;if(!wc||!target)return false;
  // Leaving is a Back navigation that ends reader mode only once it lands: a second press before that went Back
  // twice, past the article (stress 0.9.119). A press within 3 s of the first leaves it to finish.
  if(t.reader.leavingAt&&Date.now()-t.reader.leavingAt<3000)return true;
  t.reader.leavingAt=Date.now();
  const history=wc.navigationHistory;
  try{if(history?.canGoBack())history.goBack();else wc.loadURL(target)}catch{try{wc.loadURL(target)}catch{}}
  return true;
}
// Reader pages have no access to the shell's font files. Only embed known UI faces.
async function chipCss({font='',rk}){
 const family=font.split(',')[0].replace(/["']/g,'').trim();
 const key=new Map([['Cairo','cairo'],['Rubik','rubik'],['Almarai','almarai']]).get(family);
 const files=family==='IBM Plex Sans Arabic'?['ibm-plex-sans-arabic/IBMPlexSansArabic-SemiBold']:
  key?['arabic','latin'].map(script=>key+'/'+key+'-'+script+(key==='almarai'?'-700-normal':'-wght-normal')):[];
 const faces=await Promise.all(files.map(async(file,i)=>{
  const path=require('node:path').join(__dirname,'../assets/fonts',file+'.woff2');
  const data=await require('node:fs/promises').readFile(path,'base64').catch(()=>null);
  return data?'@font-face{font-family:"'+family+'";font-weight:600;src:url(data:font/woff2;base64,'+data+');'+
   (key?'unicode-range:'+(i?'U+0000-00FF,U+2000-206F':'U+0600-06FF,U+0750-077F,U+08A0-08FF,U+FB50-FDFF,U+FE70-FEFF')+';':'')+'}':'';
 }));
 const stack=/^[\p{L}\p{M}\d _,"'.-]{1,300}$/u.test(font)?font:'system-ui,sans-serif';
 return faces.join('')+'.rd-chip[data-reader-summary-chip]{--rd-ui:'+stack+';--r-k:'+(Number(rk)>0&&Number(rk)<=2?Number(rk):1)+'}';
}
async function applyReaderPrefs(only,owner){
 for(const p of profiles.values()){
  if(owner&&owner!==p)continue;
  const css=':root'+READER.prefsCss(p.private?p.privateReaderPrefs||store.readerPrefs:store.readerPrefs);
  let chip;
  for(const t of p.tabs){
   if(only&&only!==t)continue;
   const wc=t.reader&&liveContents(t),url=t.readerLast?.dataUrl;
   if(!wc||!url||wc.getURL()!==url)continue;
   const request=t.readerStyleRequest={};
   try{
    chip??=await shellLook(p.win?.webContents).then(chipCss);
    if(!t.reader||t.readerStyleRequest!==request||wc.getURL()!==url)continue;
    const old=t.readerCssKey,next=await wc.insertCSS(css+chip);
    if(t.readerStyleRequest!==request){await wc.removeInsertedCSS(next);continue}
    t.readerCssKey=next;if(old)await wc.removeInsertedCSS(old);
   }catch{}
  }
 }
}
// Tab sleeping (see tab-sleep.js), checked once a minute; nothing happens while the setting is off.
let tabSleepRunning=false;
async function sleepIdleTabs(){
  const minutes=TAB_SLEEP.normalizeMinutes(store.tabSleepMinutes);if(!minutes||tabSleepRunning)return;
  const quick=minutes===TAB_SLEEP.QUICK_MINUTES;
  tabSleepRunning=true;
  try{
    for(const p of profiles.values()){
      if(p.win.isDestroyed()||(quick&&externallyBusy(p)))continue;
      let changed=false;
      for(const t of TAB_SLEEP.candidates(p.tabs,{activeId:p.activeId,minutes,keepIds:p.split?.ids.includes(p.activeId)?p.split.ids:[],neverHosts:store.tabSleepNever})){
        const wc=liveContents(t);if(!wc||!safeWebURL(wc.getURL()))continue;
        // A native child may contain a generated report or a live WindowProxy.
        // Reloading its address cannot reconstruct it or its opener connection.
        if(TAB_SLEEP.neverSleeps(wc.getURL(),TAB_SLEEP.normalizeHosts(store.tabSleepNever)))continue;
        if(t.nativePopup||p.tabs.some(child=>child.openerContentsId===wc.id&&liveContents(child)))continue;
        if(wc.isCurrentlyAudible?.()||p.fullscreenTabId===t.id)continue;
        // The new short interval never interrupts active media or a browser-owned transfer or capture.
        if(quick&&t.mediaPlaying)continue;
        // A hung page never answers (not even after a crash and reload): give up after 2 s, keep it awake.
        let unsaved=true,timer;try{unsaved=await Promise.race([wc.executeJavaScriptInIsolatedWorld(READER_WORLD,[{code:quick?TAB_SLEEP.QUICK_KEEP_CHECK:TAB_SLEEP.UNSAVED_INPUT_CHECK}]),new Promise(resolve=>{timer=setTimeout(()=>resolve(true),2000)})])!==false}catch{}finally{clearTimeout(timer)}
        if(unsaved||!ownsPage(p,t,wc)||t.id===p.activeId)continue;
        if(quick&&(externallyBusy(p)||t.mediaPlaying))continue;
        const keep={url:wc.getURL(),title:t.title,favicon:t.favicon};
        releasePage(p,t,{force:true});Object.assign(t,keep,{sleeping:true,loading:false});changed=true;
      }
      if(changed)notify(p);
    }
  }finally{tabSleepRunning=false}
}
setInterval(()=>{void sleepIdleTabs()},60000).unref?.();
return {scheduleReaderCheck,enterReader,exitReader,applyReaderPrefs,readerDocument};
}
module.exports={createReaderSleepController};
