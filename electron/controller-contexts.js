'use strict';
// Explicit contracts for the two big controllers. main.js builds each controller from three small contexts:
//   session    profile data and where pages/windows live (store, history, routing, session saving)
//   ui         the window/shell side: Electron classes and the functions that show things
//   services   the services a page uses (ad blocker, VPN, reader, video skip, site icons, downloads)
// A context holds exactly the names its contract lists: building one with a missing or extra name throws, and
// reading a name outside the contract throws, so a controller cannot quietly reach for anything else in main.
// Nothing here requires Electron: a test passes plain fakes.
const CONTRACTS=Object.freeze({
 tabs:Object.freeze({
  session:Object.freeze(['getStore','pageOwners','tabSession','parseTarget','safeWebURL','routeAfterNavigation','routeAndAttach','ROUTE_STATUS','rememberHistory','updateHistoryTitle','rememberSiteFavicon','errorLog','browserUserAgent','localPage','BOOKMARKS','HOME','SETTINGS']),
  ui:Object.freeze(['WebContentsView','app','dialog','nativeText','notify','showTab','releasePage','setWebsiteFullscreen','showNetworkFailure','showHttpStatusPage','showPageContextMenu','showRendererFailure','askAboutHungPage','toggleDevTools','toggleHark','runCommand','createWindow']),
  services:Object.freeze(['getAdBlocker','getBrowserVpn','pagesReady','getSiteIconService','adBlockOn','externalLinks','blockingOffForPage','blockCounts','blockReport','applyReaderPrefs','scheduleReaderCheck','mediaCatalog','sessionFetch','videoSkipChannels','videoSkipStates','siteDark','getPdfEditor'])
 }),
 window:Object.freeze({
  session:Object.freeze(['getStore','profiles','lifecycle','session','saveSessionWindows','scheduleSessionSave','newTab','safeWebURL','browserUserAgent','errorLog','events','BOOKMARKS','HOME','SETTINGS']),
  ui:Object.freeze(['BrowserWindow','WebContentsView','app','dialog','shell','nativeTheme','nativeText','notify','windowTitle','applyShellZoom','resizeView','endFullscreenTransition','showTab','releasePage','setWebsiteFullscreen','confirmCloseWithDownloads','hasIndependentWindows','toggleHark','showTabStripMenu','printEscape']),
  services:Object.freeze(['getAdblock','services','harkServices','setupDownloads','releasePrivateDownloads'])
 })
});
const built=new WeakSet();
function controllerContext(controller,parts){
 const contract=CONTRACTS[controller];if(!contract)throw Error('no controller contract: '+controller);
 const problems=[];
 for(const part of Object.keys(parts||{}))if(!contract[part])problems.push('unknown context '+part);
 const context={};
 for(const [part,keys] of Object.entries(contract)){
  const given=parts?.[part]||{};
  for(const key of keys)if(!Object.hasOwn(given,key))problems.push(part+'.'+key+' missing');
  for(const key of Object.keys(given))if(!keys.includes(key))problems.push(part+'.'+key+' is not in the contract');
  const values=Object.freeze({...given});
  context[part]=new Proxy(values,{
   get:(target,key)=>{if(typeof key==='string'&&!Object.hasOwn(target,key))throw Error(controller+' controller: '+part+'.'+key+' is not in its contract');return target[key]},
   set:()=>{throw Error(controller+' controller: contexts are read-only')}
  });
 }
 if(problems.length)throw Error(controller+' controller context: '+problems.join(', '));
 built.add(context);return Object.freeze(context);
}
// What a controller reads at creation: one flat view of its three contexts (each name lives in one part only).
function openContext(controller,context){
 if(!built.has(context))throw Error(controller+' controller needs a context from controllerContext()');
 const flat={};
 for(const [part,keys] of Object.entries(CONTRACTS[controller]))for(const key of keys){if(Object.hasOwn(flat,key))throw Error(controller+' controller: '+key+' is in two contexts');flat[key]=context[part][key]}
 return new Proxy(Object.freeze(flat),{get:(target,key)=>{if(typeof key==='string'&&!Object.hasOwn(target,key))throw Error(controller+' controller: '+key+' is not in its contract');return target[key]}});
}
module.exports={CONTRACTS,controllerContext,openContext};
