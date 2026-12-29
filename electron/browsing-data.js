'use strict';
// "Clear browsing data" by time range. History, the downloads list and site permissions carry the time they
// were made, so they can be cleared for the last hour / day / week / 4 weeks. Cookies and the cache carry no
// such time in Electron, so they are cleared only for "all time" (never more than asked).
const RANGES=Object.freeze({quarter:900000,hour:3600000,day:86400000,week:7*86400000,month:28*86400000,all:Infinity});
const TYPES=Object.freeze(['history','downloads','cookies','cache','permissions']);
const ALL_TIME_ONLY=Object.freeze(['cookies','cache']);
// Earliest time to clear from; 0 = everything.
function cutoff(range,now=Date.now()){return range==='all'?0:now-RANGES[range]}
// What a request may clear: known types, and cookies / cache only for all time.
function plan(request){
 const range=Object.hasOwn(RANGES,request?.range)?request.range:'';
 if(!range)return null;
 const asked=[...new Set(Array.isArray(request.types)?request.types.filter(x=>TYPES.includes(x)):[])];
 const types=asked.filter(x=>range==='all'||!ALL_TIME_ONLY.includes(x));
 return {range,types,skipped:asked.filter(x=>!types.includes(x))};
}
// Lists of records with "at": keep what is older than the cutoff. A record with no time is never known to be
// in the range, so it goes only with "all".
function keepOlder(list,from){
 if(!from)return [];
 return (Array.isArray(list)?list:[]).filter(x=>!(Number.isFinite(x?.at)&&x.at>=from));
}
// The clear dialog previews exactly the rows keepOlder would remove. Captures
// already listed in downloads also have a separate internal index, not a second visit.
function rangeCounts(store,range,now=Date.now()){
 if(!Object.hasOwn(RANGES,range))return null;
 const from=cutoff(range,now);
 const count=list=>Array.isArray(list)?list.length-keepOlder(list,from).length:0;
 return{history:count(store.history)+count(store.floatingHistory),downloads:count(store.downloads)};
}
// Site permissions: { origin: { permission: value } } with their times in a parallel map.
function clearPermissions(permissions,times,from){
 if(!from)return {permissions:{},times:{}};
 const nextPermissions={},nextTimes={};
 for(const [origin,entry] of Object.entries(permissions&&typeof permissions==='object'?permissions:{})){
  if(!entry||typeof entry!=='object')continue;
  const kept={},keptTimes={};
  for(const [permission,value] of Object.entries(entry)){
   const at=times?.[origin]?.[permission];
   if(Number.isFinite(at)&&at>=from)continue; // set within the range: cleared
   kept[permission]=value;if(Number.isFinite(at))keptTimes[permission]=at;
  }
  if(Object.keys(kept).length){nextPermissions[origin]=kept;if(Object.keys(keptTimes).length)nextTimes[origin]=keptTimes}
 }
 return {permissions:nextPermissions,times:nextTimes};
}
// Clears the saved lists (history, downloads, site permissions) of the profile store for one plan; cookies and the cache are
// cleared by the caller because they live in the network session.
function clearStore(store,types,from){
 if(types.includes('history')){
  store.history=keepOlder(store.history,from);
  if(Array.isArray(store.floatingHistory))store.floatingHistory=keepOlder(store.floatingHistory,from);
 }
 if(types.includes('downloads')){store.downloads=keepOlder(store.downloads,from);store.captureHistory=keepOlder(store.captureHistory,from)}
 if(types.includes('permissions')){
  const next=clearPermissions(store.sitePermissions,store.sitePermissionTimes,from);
  store.sitePermissions=next.permissions;store.sitePermissionTimes=next.times;
 }
}
// "Clear on exit": the types the person ticked, kept as { history:true, … } and always cleared for all time.
function normalizeExit(raw){
 const out={};for(const type of TYPES)out[type]=raw?.[type]===true;return out;
}
const exitTypes=settings=>TYPES.filter(type=>settings?.[type]===true);
module.exports={TYPES,cutoff,plan,keepOlder,rangeCounts,clearPermissions,clearStore,normalizeExit,exitTypes};
