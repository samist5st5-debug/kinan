'use strict';
// A page asked for an address that belongs to another program on the computer (TeamViewer, Zoom, Teams, mail, the
// Microsoft Store product pages...). Tabs only show web pages, so these are handed to Windows/macOS, the way Google Chrome does it
// (hark/app-links; before, only an allow-list of schemes and programs could be asked about):
//  - any scheme that a program on the computer registered (getApplicationNameForProtocol gives a name) gets the question
//    "Open <program>?" naming the site, and only "Open" hands it over. It may come without a fresh click (a redirect
//    after a sign-in) because the question is always asked;
//  - a scheme that no program registered opens nothing and shows nothing (Chrome does the same);
//  - a hard block list is refused silently and never asked: Chrome's blocked schemes, the DANGEROUS set below, every ms-*
//    scheme except ms-word/ms-excel/ms-powerpoint and the strictly checked Store product link, Office's and Steam's command forms, over-long addresses and control
//    characters.
// Anti-abuse rules:
//  - only the page itself (top frame) of the tab in front, or a frame the person just clicked in, may ask: a
//    background tab or a third-party iframe that nobody touched is refused quietly;
//  - one question at a time per tab, and after Cancel the same site is not heard again in that tab for 30 seconds
//    unless the person clicks again;
//  - "Always allow <site> to open links of this type in the associated app" (not in a private window) is kept per site
//    and scheme in the site's permissions (sitePermissions[origin]['external:<scheme>']), so Settings > Site permissions
//    (Reset) and "Clear browsing data > site permissions" remove it. It is used only right after a click; a script or
//    redirect alone is asked again.
// mailto: and tel: are asked about like any other scheme (as Chrome does).
const {shell}=require('electron');
// Web documents: left to the tab (popup-policy.js decides about about:blank / blob: / data:); never "another program".
const WEB_LAYER=new Set(['http','https','about','blob','data','javascript','file','filesystem','view-source','chrome','chrome-extension',
 'chrome-untrusted','devtools','ws','wss','kinan']);
// Chrome's blocked schemes (ExternalProtocolHandler): never handed to another program, never asked about. data,
// file, javascript and view-source are web documents here (WEB_LAYER) and never reach this list.
const CHROME_BLOCKED=new Set(['afp','data','disk','disks','file','hcp','ie.http','javascript','ms-help','nntp','res','shell','vbscript',
 'view-source','vnd.ms.radio']);
// Command forms are refused on any scheme: Office's open-a-remote-document ("ms-word:ofe|u|https://..."),
// Steam's run/install commands.
const OFFICE_COMMAND=/^[a-z-]+:\s*(?:ofe|ofv|nft|ofcm|ofn|onenote)\s*\|/i;
const STEAM_COMMAND=/^steam:\/*(?:run|rungameid|install|uninstall|validate|backup|exec|-?applaunch)\b/i;
const GESTURE_MS=5000,CANCEL_QUIET_MS=30000,REPEAT_MS=1000,MAX_LENGTH=2048;
const STORE_SCHEME='ms-windows-store';
const STORE_PRODUCT=/^ms-windows-store:\/\/pdp\/?\?ProductId=([a-z0-9]{12})(?:&mode=mini)?$/i;
// A separate browser-only interpretation: recognized attribution is validated and then discarded.
function storeWebProduct(value){
 if(typeof value!=='string'||value.length>240)return '';
 const match=/^ms-windows-store:\/\/pdp\/?\?([a-z0-9_=&-]+)$/i.exec(value);
 if(!match||match[0]!==value)return '';
 let id='';const seen=new Set();
 for(const field of match[1].split('&')){
  const pair=/^([a-z]+)=([a-z0-9_-]+)$/i.exec(field);
  if(!pair)return '';
  const [,raw,keyValue]=pair,key=raw.toLowerCase();
  if(seen.has(key))return '';
  seen.add(key);
  if(key==='productid'&&/^[a-z0-9]{12}$/i.test(keyValue))id=keyValue.toUpperCase();
  else if(key==='cid'&&/^[a-z0-9_-]{1,64}$/i.test(keyValue))continue;
  else if(key==='mode'&&/^mini$/i.test(keyValue))continue;
  else return '';
 }
 return id;
}
const STORE_ORIGINS=new Set(['https://apps.microsoft.com','https://www.microsoft.com']);
// Windows settings and troubleshooters, search/shell handlers, help viewers, installers, script hosts.
const DANGEROUS=new Set(['search-ms','search','shell','res','mk','its','hcp','mhtml','jar','wsh','ie','vbs','ms-its']);
const isDangerous=scheme=>/^ms-/.test(scheme)&&!/^ms-(?:word|excel|powerpoint)$/.test(scheme)||DANGEROUS.has(scheme)||CHROME_BLOCKED.has(scheme);
// {kind:'external', href, scheme} for an address another program may get (asked only if a program registered it),
// {kind:'blocked'} for a refused one, 'web' for a web document, 'invalid' for something that is not an address at all.
function classify(value){
 const text=String(value??'');
 const m=/^([a-z][a-z0-9+.-]{0,63}):/i.exec(text);if(!m)return {kind:'invalid'};
 const scheme=m[1].toLowerCase();
 if(WEB_LAYER.has(scheme))return {kind:'web',scheme};
 if(text.length>MAX_LENGTH||/[\u0000-\u001f\u007f]/.test(text))return {kind:'blocked',scheme};
 if(scheme===STORE_SCHEME){
  const match=STORE_PRODUCT.exec(text);
  return match?{kind:'external',scheme,href:'ms-windows-store://pdp/?ProductId='+match[1].toUpperCase()}:{kind:'blocked',scheme};
 }
 // The command forms are matched after percent-decoding too: «ofe%7Cu%7C…» is the same command.
 const plain=text.replace(/%([0-7][0-9a-f])/gi,(_m,hex)=>String.fromCharCode(parseInt(hex,16)));
 if([text,plain].some(v=>OFFICE_COMMAND.test(v)||STEAM_COMMAND.test(v))||isDangerous(scheme))return {kind:'blocked',scheme};
 // Spaces and quotes are encoded before the hand-over (as Chrome does): they cannot add arguments to a handler's command line.
 let href='';try{href=new URL(text).href.replace(/ /g,'%20').replace(/"/g,'%22')}catch{return {kind:'blocked',scheme}}
 if(href.length>MAX_LENGTH||/[\r\n]/.test(href))return {kind:'blocked',scheme};
 return {kind:'external',scheme,href};
}
function externalLink(value){const c=classify(value);return c.kind==='external'?{href:c.href,scheme:c.scheme}:null}
// True for any non-web address (asked about, refused, or ignored here): the caller stops the navigation or window.
const notWeb=value=>{const c=classify(value);return c.kind==='external'||c.kind==='blocked'};
const {displayHost}=require('./prompt-display-host.js');
const {webOrigin}=require('./web-origin.js'); // shared with autofill-policy.js and popup-policy.js
// appNameFor(href)   the registered program's name, '' when none (app.getApplicationNameForProtocol).
// permissionFor(origin,key) / savePermission(origin,key)   the site's saved choice ('allow' | undefined).
function createExternalLinks({dialog,nativeText,appNameFor=()=>'',openExternal=href=>shell.openExternal(href),
 permissionFor=()=>undefined,savePermission=()=>{},now=()=>Date.now(),onRefused=()=>{},openStoreProductPage=null}){
 const asking=new WeakSet(),storeNoticeAt=new WeakMap();
 // Placeholders: {app} {site} in English, {التطبيق} {الموقع} in Arabic.
 const AR={app:'التطبيق',site:'الموقع',scheme:'النوع'};
 const text=(key,values)=>{let s=String(nativeText(key)||key);for(const [k,v] of Object.entries(values||{}))s=s.split('{'+k+'}').join(v).split('{'+(AR[k]||k)+'}').join(v);return s};
 // frame: {isMainFrame, frameUrl} of the frame that asked (main frame when missing).
 function request(p,t,value,sourceURL,frame={}){
  const c=classify(value);
  if(c.kind==='web'||c.kind==='invalid')return false;
  if(!p||!t||!p.win||p.win.isDestroyed())return true;
  const storeProduct=c.scheme===STORE_SCHEME,sub=frame.isMainFrame===false;
  const asker=webOrigin(sub?frame.frameUrl:sourceURL)||webOrigin(sourceURL);
  const clickAge=now()-(t.controlClickAt||0),clicked=!!t.controlClickAt&&clickAge>=0&&clickAge<GESTURE_MS;
  const storeClick=storeProduct&&clicked&&clickAge<1500&&!sub&&p.activeId===t.id&&t.controlClick?.top===true&&t.controlClick.kind!=='plain'&&t.controlClick.frame===asker;
  const refuse=(reason,consumeClick=true)=>{
   const stamp=now(),previous=storeNoticeAt.get(p.win);
   const reportStoreClick=storeClick&&reason!=='repeat'&&!p.win.isDestroyed()&&
    (previous===undefined||stamp<previous||stamp-previous>=REPEAT_MS);
   if(reportStoreClick){storeNoticeAt.set(p.win,stamp);if(consumeClick)t.controlClickAt=0}
   try{onRefused(reason,c.scheme,{window:p.win,storeClick:reportStoreClick})}catch{}
   return true;
  };
  // Third-party Store product CTAs may ask to open a web page only, never a native protocol.
  const product=typeof openStoreProductPage==='function'&&storeProduct&&asker.startsWith('https://')&&!STORE_ORIGINS.has(asker)?storeWebProduct(value):'';
  if(product){
   const host=new URL(asker).hostname,storePage='https://apps.microsoft.com/detail/'+product;
   if(!storeClick||sub||!p.tabs?.includes(t)||typeof openStoreProductPage!=='function')return refuse('no-click');
   const win=p.win,source=t.view?.webContents,top=source?.mainFrame;
   let currentDocument=true;
   const didStart=(_event,url,inPlace,main)=>{if(main&&!inPlace&&!notWeb(url))currentDocument=false};
   const didCommit=()=>{currentDocument=false};
   const current=()=>{
    try{return currentDocument&&!!top&&p.win===win&&!win.isDestroyed()&&p.activeId===t.id&&p.tabs.includes(t)&&
     t.view?.webContents===source&&!source.isDestroyed()&&source.mainFrame===top&&!top.detached&&
     source.getURL()===sourceURL&&top.url===sourceURL&&webOrigin(sourceURL)===asker}
    catch{return false}
   };
   if(!current()||!win.isFocused())return refuse('context-changed');
   if(asking.has(t))return refuse('asking');
   if(t.externalLastAt&&now()-t.externalLastAt>=0&&now()-t.externalLastAt<REPEAT_MS)return refuse('repeat');
   t.controlClickAt=0;
   source.on('did-start-navigation',didStart);
   source.on('did-navigate',didCommit);
   asking.add(t);
   const title=text('externalStoreProductTitle');
   // Show the exact consented HTTPS destination. Neither the original URI nor its campaign is forwarded.
   Promise.resolve().then(()=>{
    if(!current()||!win.isFocused())return;
    return dialog.showMessageBox(win,{type:'question',buttons:[nativeText('cancel'),text('externalStoreProductOpen')],
     defaultId:0,cancelId:0,noLink:true,title,message:title,detail:text('externalStoreProductDetail',{site:host}),
     site:host,icon:'app-install',well:{icon:'app',title:'Microsoft Store',code:storePage}});
   }).then(result=>{
    if(!result||!current())return;
    t.externalLastAt=now();
    if(result.response!==1){t.externalQuiet={origin:asker,until:now()+CANCEL_QUIET_MS};return}
    t.externalQuiet=null;
    return openStoreProductPage(p,t,storePage);
   }).catch(()=>{}).finally(()=>{
    source.removeListener('did-start-navigation',didStart);
    source.removeListener('did-navigate',didCommit);
    asking.delete(t);
   });
   return true;
  }
  if(c.kind==='blocked')return refuse('blocked');
  if(storeProduct&&!storeClick)return refuse('no-click');
  if(storeProduct&&!STORE_ORIGINS.has(asker))return refuse('origin-not-supported');
  // Trust only an installed app handler; never persist an Always allow for Store.
  let app='';try{app=String(appNameFor(c.href)||'').trim()}catch{}
  if(!app)return refuse('no-handler');
  if(frame.requireClick&&!clicked)return refuse('no-click');
  if(sub){
   // A frame may ask only when the person just clicked inside that very frame.
   const clickedFrame=t.controlClick?.frame||'';
   if(!clicked||!asker||(t.controlClick&&t.controlClick.top!==false)||clickedFrame!==asker)return refuse('frame');
  }else if(p.activeId!==undefined&&p.activeId!==t.id&&!(p.split?.ids||[]).includes(t.id)&&!clicked)return refuse('background');
  const site=displayHost(asker);
  const quiet=t.externalQuiet;
  if(quiet&&quiet.origin===asker&&now()<quiet.until&&!clicked)return refuse('cancelled'); // a fresh click asks again
  if(asking.has(t))return refuse('asking');
  if(t.externalLastAt&&now()-t.externalLastAt>=0&&now()-t.externalLastAt<REPEAT_MS)return refuse('repeat');
  app=app.replace(/\.(?:exe|desktop|app)$/i,'').replace(/\s+v?\d[\d.]*$/i,'').slice(0,80);
  t.controlClickAt=0;
  const key='external:'+c.scheme;
  if(!storeProduct&&asker&&!p.private&&clicked&&permissionFor(asker,key)==='allow'){ // "Always allow" still needs a click; a script alone is asked
   t.externalLastAt=now();
   Promise.resolve().then(()=>openExternal(c.href)).catch(()=>{});
   return true;
  }
  asking.add(t);
  const shown=c.href.length>160?c.href.slice(0,157)+'...':c.href;
  const values={app,site:site||nativeText('externalAppThisSite')};
  // KINAN's box shows the app and its link in a row of their own (the native fallback folds them into the text).
  dialog.showMessageBox(p.win,{type:'question',buttons:[nativeText('cancel'),text('externalAppOpen',values)],defaultId:1,cancelId:0,noLink:true,
   site,icon:c.scheme==='ms-windows-store'?'app-install':'open-external',well:{icon:'app',title:app,code:shown},
   title:text('externalAppTitle',values),message:text('externalAppTitle',values),detail:text('externalAppDetail',values),
   ...(!storeProduct&&asker&&!p.private?{checkboxLabel:text('externalAppAlways',values),checkboxChecked:false}:{})})
   .then(async ({response,checkboxChecked})=>{
    t.externalLastAt=now();
    if(response!==1){t.externalQuiet={origin:asker,until:now()+CANCEL_QUIET_MS};return}
    t.externalQuiet=null;
    if(!storeProduct&&checkboxChecked&&asker&&!p.private)try{savePermission(asker,key)}catch{}
    try{await openExternal(c.href)}catch{if(storeProduct)refuse('launch-failed',false)}
   })
   .catch(()=>{})
   .finally(()=>asking.delete(t));
  return true;
 }
 return {request};
}
// The registered program for an address: Windows/macOS answer; elsewhere (and in QA) a test map may stand in.
// KINAN_QA_EXTERNAL_APPS="scheme=Name,scheme2=Name2" is read only when KINAN_QA_EXTERNAL_LOG is set too.
function systemAppName(app){
 const qa=process.env.KINAN_QA_EXTERNAL_LOG&&process.env.KINAN_QA_EXTERNAL_APPS;
 if(qa){
  const map=new Map(String(qa).split(',').map(x=>x.split('=')).filter(x=>x.length===2).map(([k,v])=>[k.trim().toLowerCase(),v.trim()]));
  return href=>{try{return map.get(new URL(href).protocol.slice(0,-1))||''}catch{return ''}};
 }
 return href=>{try{return typeof app?.getApplicationNameForProtocol==='function'?app.getApplicationNameForProtocol(href):''}catch{return ''}};
}
function systemOpener(){
 const log=process.env.KINAN_QA_EXTERNAL_LOG&&process.env.KINAN_QA_EXTERNAL_APPS?process.env.KINAN_QA_EXTERNAL_LOG:'';
 if(log)return href=>require('node:fs').promises.appendFile(log,href+'\n');
 return href=>shell.openExternal(href);
}
module.exports={createExternalLinks,externalLink,classify,notWeb,systemAppName,systemOpener};
