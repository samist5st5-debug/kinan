'use strict';
const {targetIndex}=require('./navigation.js');
// Closing a WebContentsView can synchronously emit loading/failure events.
// Never read native navigation methods once the page has been detached.
function liveContents(tab){
 try{const wc=tab?.view?.webContents;return wc&&!wc.isDestroyed()?wc:null}catch{return null}
}
// Back/Forward for the shell. Every state snapshot asked this for every tab, and each answer copied the
// tab's whole history (getAllEntries) twice: with 30 tabs loading that was most of the main process's time
// (a 2 s CPU profile slice, state() answers of 0.6-1.7 s). The answer only changes when the history does,
// so it is kept per page until the active index, the entry count or the address moves.
const navigationFlags=new WeakMap();
function backForward(wc,history){
 if(typeof history?.getAllEntries!=='function')return{canGoBack:!!wc.navigationHistory?.canGoBack(),canGoForward:!!wc.navigationHistory?.canGoForward()};
 let key=null;
 try{if(typeof history.getActiveIndex==='function'&&typeof history.length==='function')key=history.getActiveIndex()+'|'+history.length()+'|'+(wc.getURL?.()||'')}catch{key=null}
 const known=key!==null&&navigationFlags.get(wc);
 if(known&&known.key===key)return known.flags;
 const flags={canGoBack:targetIndex(history,-1)>=0,canGoForward:targetIndex(history,1)>=0};
 if(key!==null)navigationFlags.set(wc,{key,flags});
 return flags;
}
function pageState(tab){
 const wc=liveContents(tab);
 if(!wc)return{canGoBack:false,canGoForward:false,muted:!!tab?.muted};
 try{const {canGoBack,canGoForward}=backForward(wc,wc.navigationHistory);return{canGoBack,canGoForward,muted:!!wc.isAudioMuted()}}
 catch{return{canGoBack:false,canGoForward:false,muted:false}}
}
function ownsPage(profile,tab,wc){
 return !profile.win.isDestroyed()&&profile.tabs.includes(tab)&&liveContents(tab)===wc;
}
module.exports={liveContents,pageState,ownsPage};
