'use strict';
// History length (0.9.118): rememberHistory used to cut the list to 500 visits whatever «Keep local history» said,
// so "a year" or "forever" kept only the last 500. The retention window decides; 10,000 visits is a safety cap.
// Runs the real rememberHistory from electron/view-layout.js.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const RETENTION=require('../electron/history-retention.js');
const HISTORY=require('../electron/browsing-history.js');
assert.equal(RETENTION.MAX_ENTRIES,10000,'safety cap');
const src=fs.readFileSync(path.join(__dirname,'..','electron','view-layout.js'),'utf8');
const body=src.slice(src.indexOf('function rememberHistory('),src.indexOf('return {resizeView,'));
assert(body.length>50,'rememberHistory found');
const run=(history,retention,isPrivate=false)=>{
 const store={history,historyRetention:retention};let saves=0;
 const fn=new Function('store','RETENTION','HISTORY','safeWebURL','persistSoon',body+';return {rememberHistory,updateHistoryTitle};')(store,RETENTION,HISTORY,u=>/^https?:/.test(u)?u:null,()=>saves++);
 const visit=fn.rememberHistory({private:isPrivate},'https://new.example/','New');return {store,saves,visit,fn};
};
const now=Date.now(),visits=n=>Array.from({length:n},(_,i)=>({url:'https://e.example/'+i,title:''+i,at:now-i*60000}));
let r=run(visits(3000),'unlimited');
assert.equal(r.store.history.length,3001,'"forever" keeps more than 500');assert.equal(r.store.history[0].url,'https://new.example/');assert.equal(r.saves,1);
r=run(visits(3000),'year');assert.equal(r.store.history.length,3001,'"a year" keeps every visit of the year');
r=run(visits(3000),'hour');assert.equal(r.store.history.length,61,'the window still drops older visits');
r=run(visits(12000),'unlimited');assert.equal(r.store.history.length,10000,'never more than the safety cap');assert.equal(r.store.history[0].url,'https://new.example/');
const p=run([],'unlimited');assert.equal(p.store.history.length,1);
const privateHistory=visits(3),before=privateHistory.slice();
const priv=run(privateHistory,'hour',true);
assert.deepEqual(priv.store.history,before);assert.equal(priv.saves,0);
const keep=run(visits(3),'year');
const stale=keep.visit;
assert.equal(stale.title,'New');
keep.fn.updateHistoryTitle({private:true},{historyVisit:stale,url:stale.url,title:'Private'});
keep.fn.updateHistoryTitle({private:false},{historyVisit:stale,url:'https://another.example/',title:'Wrong navigation'});
assert.equal(stale.title,'New');
keep.fn.updateHistoryTitle({private:false},{historyVisit:stale,url:stale.url,title:'Correct'});
assert.equal(stale.title,'Correct');
keep.store.history=keep.store.history.filter(v=>v!==stale);
keep.fn.updateHistoryTitle({private:false},{historyVisit:stale,url:stale.url,title:'Deleted visit'});
assert.equal(stale.title,'Correct');
const at=1700000000000,hour=RETENTION.MS.hour;
const visit=(key,stamp)=>HISTORY.makeVisit('https://example.test/'+key,key,stamp);
const imported=[visit('old',at-hour-5),visit('newer',at-5),visit('boundary',at-hour),visit('newest',at)];
assert.deepEqual(RETENTION.insert(imported,visit('first',at),'hour').map(v=>v.title),['first','newer','boundary','newest']);
assert.deepEqual(RETENTION.insert(imported,visit('next',at+1),'hour').map(v=>v.title),['next','first','newer','newest']);
const replaced=[visit('expired',at-hour-5),visit('new',at)];
assert.deepEqual(RETENTION.insert(replaced,visit('next',at),'hour').map(v=>v.title),['next','new']);
console.log('PASS history retention: the chosen window decides (year / forever keep more than 500), 10,000-visit safety cap, newest first.');
