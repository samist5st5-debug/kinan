'use strict';
const {liveStore}=require('../live-store.js');
// Blocked-request counters: per tab while a page loads, and the running total saved with the profile. Moved out of main.js
// with the code unchanged; main reads the totals and flushes the pending save through the returned object.
const BLOCK_REPORT=require('./block-report.js');

// blockReport   the shared block report; pageOwners   web contents id to its window and tab; persistSoon()   save the profile soon
// floatingPage(id): true for a floating browser page (no tab): it is counted for its block report and the totals too.
function createBlockCounts({getStore,blockReport,pageOwners,persistSoon,floatingPage=()=>false}){
 const store=liveStore(getStore);

const pendingBlockCounts=new Map();let blockCountTimer=null,unsavedBlocked=0,blockTotalsTimer=null;
function flushBlockCounts(){
  blockCountTimer=null;
  for(const [p,counts] of pendingBlockCounts){
    if(!p.win.isDestroyed()&&!p.win.webContents.isDestroyed())p.win.webContents.send('kinan:block-count',[...counts]);
  }
  pendingBlockCounts.clear();
}
function queueBlockCount(p,tabId,count){
  if(!p||tabId==null)return;
  if(!pendingBlockCounts.has(p))pendingBlockCounts.set(p,new Map());
  pendingBlockCounts.get(p).set(tabId,count);
  if(!blockCountTimer)blockCountTimer=setTimeout(flushBlockCounts,300);
}
function saveBlockTotals(){
  blockTotalsTimer=null;if(!unsavedBlocked)return;
  store.adBlockTotals=BLOCK_REPORT.addTotals(store.adBlockTotals,unsavedBlocked);unsavedBlocked=0;persistSoon();
}
function recordBlocked(details){
  const owner=pageOwners.get(details?.webContentsId);
  if(!owner){if(details&&floatingPage(details.webContentsId)){blockReport.record(details.webContentsId,details.url);countBlocked()}return}
  queueBlockCount(owner.p,owner.tab?.id,blockReport.record(details.webContentsId,details.url));
  if(owner.p.private)return; // private windows leave no trace, not even a number
  countBlocked();
}
function countBlocked(){
  unsavedBlocked++;
  if(!blockTotalsTimer)blockTotalsTimer=setTimeout(saveBlockTotals,15000);
}
function resetBlockCount(p,t,webContentsId){
  if(!blockReport.count(webContentsId))return;
  blockReport.reset(webContentsId);queueBlockCount(p,t.id,0);
}
return {
  recordBlocked,resetBlockCount,saveBlockTotals,
  // What has been blocked since the totals were last saved, and writing a pending save out when the application quits.
  unsavedBlocked:()=>unsavedBlocked,
  flushPending(){if(blockTotalsTimer){clearTimeout(blockTotalsTimer);saveBlockTotals()}}
};
}
module.exports={createBlockCounts};
