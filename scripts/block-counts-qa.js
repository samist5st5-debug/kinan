'use strict';
// Behaviour of the blocked-request counters on their own (moved out of main.js): the number shown for a page, private windows
// leaving no total behind, totals saved soon, the pending save written out on quit, and a reset when the page navigates.
const assert=require('node:assert/strict');
const {createBlockCounts}=require('../electron/adblock/block-counts.js');
const BLOCK_REPORT=require('../electron/adblock/block-report.js');
(async()=>{
 const sent=[];let store={adBlockTotals:undefined},saves=0;
 const win=live=>({isDestroyed:()=>!live,webContents:{isDestroyed:()=>!live,send:(c,v)=>sent.push([c,v])}});
 const normal={win:win(true),private:false},priv={win:win(true),private:true};
 const pageOwners=new Map([[1,{p:normal,tab:{id:7}}],[2,{p:priv,tab:{id:8}}]]);
 const blockReport=BLOCK_REPORT.createBlockReport();
 const counts=createBlockCounts({getStore:()=>store,blockReport,pageOwners,persistSoon:()=>saves++});
 counts.recordBlocked({webContentsId:99,url:'https://x.example/a'});assert.equal(counts.unsavedBlocked(),0,'an unknown page is ignored');
 counts.recordBlocked({webContentsId:1,url:'https://ads.example/a'});counts.recordBlocked({webContentsId:1,url:'https://ads.example/b'});assert.equal(counts.unsavedBlocked(),2);
 counts.recordBlocked({webContentsId:2,url:'https://ads.example/c'});assert.equal(counts.unsavedBlocked(),2,'private windows leave no total behind');
 await new Promise(resolve=>setTimeout(resolve,400));assert(sent.some(([c,v])=>c==='kinan:block-count'),'the page count reaches the window');
 const lastForTab7=sent.flatMap(([c,v])=>v).filter(([tab])=>tab===7).at(-1);assert.equal(lastForTab7[1],2);
 // Quit: the pending total is written out at once and persisted.
 counts.flushPending();assert.equal(counts.unsavedBlocked(),0);assert.equal(saves,1);assert(store.adBlockTotals,'the total is in the profile');
 counts.flushPending();assert.equal(saves,1,'nothing pending, nothing saved again');
 // A new navigation resets the number shown for the tab.
 sent.length=0;counts.resetBlockCount(normal,{id:7},1);await new Promise(resolve=>setTimeout(resolve,400));assert.equal(sent.flatMap(([c,v])=>v).filter(([tab])=>tab===7).at(-1)[1],0);
 counts.resetBlockCount(normal,{id:7},1);
 console.log('PASS block counts: unknown pages ignored, page count sent, private windows leave no total, totals saved on quit, reset on navigation.');
 process.exit(0);
})().catch(error=>{console.error(error);process.exitCode=1});
