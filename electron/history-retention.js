'use strict';
// «Keep local history» (Brave's): how long the profile keeps browsing visits
// before they are dropped. Pure: no store, no IPC, no time reads outside the
// `now` argument, so tests can pin the clock. Private windows keep nothing and
// never reach this; the choice itself is a general setting they may not change.
const MS={hour:3600000,day:86400000,week:604800000,month:2592000000,'3month':7776000000,year:31536000000};
const CHOICES=Object.freeze(['hour','day','week','month','3month','year','unlimited']);
const DEFAULT='unlimited';
// Safety cap on the visits kept, whatever the window ("a year", "forever"): bounds the profile size and searches.
const MAX_ENTRIES=10000;
function normalize(choice){return CHOICES.includes(choice)?choice:DEFAULT}
// 0 means «keep everything»; any other value is the oldest `at` a visit may have.
function sinceMs(choice,now=Date.now()){
  const value=normalize(choice);
  return value==='unlimited'?0:now-MS[value];
}
// The history list, newest first, with everything older than the window dropped.
function keep(history,choice,now=Date.now()){
  if(!Array.isArray(history))return [];
  const since=sinceMs(choice,now);
  return since?history.filter(h=>Number(h.at||0)>=since):history;
}
// Only this path mutates a history array's visit timestamps/list membership in
// place. Imports, clearing data and retention IPC replace the array; title edits
// do not change timestamps. Cache a conservative oldest retained timestamp, not
// the last entry: imported histories need not be ordered.
const oldestChecked=new WeakMap();
function insert(history,visit,choice,now=visit.at){
  if(!Array.isArray(history))history=[];
  const since=sinceMs(choice,now);
  if(since){
    let oldest=oldestChecked.get(history);
    if(oldest===undefined||oldest<since){
      oldest=Infinity;let kept=0;
      for(const entry of history){
        const at=Number(entry.at||0);
        if(at>=since&&kept<MAX_ENTRIES){
          history[kept++]=entry;
          if(at<oldest)oldest=at;
        }
      }
      history.length=kept;
    }
    if(Number(visit.at||0)>=since){
      history.unshift(visit);oldest=Math.min(oldest,Number(visit.at||0));
    }
    oldestChecked.set(history,oldest);
  }else{
    history.unshift(visit);
    oldestChecked.delete(history);
  }
  if(history.length>MAX_ENTRIES)history.length=MAX_ENTRIES;
  return history;
}
module.exports={CHOICES,DEFAULT,MS,MAX_ENTRIES,normalize,sinceMs,keep,insert};
