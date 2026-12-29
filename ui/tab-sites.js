(function(root){
'use strict';
// Site groups: the accounts of one site shown as a single strip item. Each account is still an ordinary tab
// (its own page, history and session); this file only decides which tabs belong together and how they are
// kept side by side. Used by the main process (to keep the model valid) and by the tab strip (to draw it).
const MAX=5;
const keyOf=tab=>tab.accountId||'main';
const members=(tabs,id)=>id?tabs.filter(t=>t.siteGroup===id):[];
let counter=0;
const newId=()=>'s'+Date.now().toString(36)+(++counter).toString(36)+Math.random().toString(36).slice(2,6);
// A valid group has two to five unpinned tabs of one tab group, one per account, side by side where the
// first of them is. Anything else is dissolved, so a half-closed or dragged-apart group never lingers.
function arrange(tabs){
 const list=Array.isArray(tabs)?tabs.slice():[];
 const groups=new Map();
 for(const tab of list){
  if(!tab.siteGroup)continue;
  if(tab.pinned){tab.siteGroup=null;continue}
  if(!groups.has(tab.siteGroup))groups.set(tab.siteGroup,[]);
  groups.get(tab.siteGroup).push(tab);
 }
 for(const items of groups.values()){
  const first=items[0],seen=new Set(),keep=[];
  for(const tab of items){
   if((tab.groupId||null)!==(first.groupId||null)||seen.has(keyOf(tab))||keep.length>=MAX)continue;
   seen.add(keyOf(tab));keep.push(tab);
  }
  for(const tab of items)if(!keep.includes(tab))tab.siteGroup=null;
  if(keep.length<2)for(const tab of keep)tab.siteGroup=null;
 }
 const out=[],placed=new Set();
 for(const tab of list){
  if(!tab.siteGroup){out.push(tab);continue}
  if(placed.has(tab.siteGroup))continue;
  placed.add(tab.siteGroup);out.push(...list.filter(x=>x.siteGroup===tab.siteGroup));
 }
 return out;
}
// Can this tab get one more account? Returns the tabs of its group (or just itself).
function plan(tabs,tab,accountKey){
 if(!tab)return{ok:false,error:'tab'};
 if(tab.pinned)return{ok:false,error:'pinned'};
 const group=tab.siteGroup?members(tabs,tab.siteGroup):[tab],list=group.length?group:[tab];
 if(list.length>=MAX)return{ok:false,error:'limit'};
 if(list.some(t=>keyOf(t)===accountKey))return{ok:false,error:'duplicate'};
 return{ok:true,members:list};
}
// Accounts a tab could still add: the main account and every account in `accountIds` that its group lacks.
function available(tabs,tab,accountIds){
 if(!tab||tab.pinned)return[];
 const group=tab.siteGroup?members(tabs,tab.siteGroup):[tab],used=new Set((group.length?group:[tab]).map(keyOf));
 if(used.size>=MAX)return[];
 return['main',...accountIds].filter(key=>!used.has(key));
}
// One strip item per group: its representative is the active member, else the first one.
function fold(tabs,activeId){
 const list=Array.isArray(tabs)?tabs:[],reps=[],byId=new Map(),done=new Set();
 for(const tab of list){
  if(!tab.siteGroup){reps.push(tab);byId.set(tab.id,[tab]);continue}
  if(done.has(tab.siteGroup))continue;done.add(tab.siteGroup);
  const group=members(list,tab.siteGroup),rep=group.find(t=>t.id===activeId)||group[0];
  reps.push(rep);byId.set(rep.id,group);
 }
 return{reps,members:byId};
}
// Moving a tab that belongs to a site group moves the whole group; dropping on a group lands beside it.
// Returns the new order, or null when nothing should change. Tab objects are kept, not copied.
function reorder(tabs,id,targetId,after=false){
 const source=tabs.find(t=>t.id===id),target=tabs.find(t=>t.id===targetId);
 if(!source||!target||id===targetId||!!source.pinned!==!!target.pinned)return null;
 if(source.siteGroup&&source.siteGroup===target.siteGroup)return null;
 const block=source.siteGroup?members(tabs,source.siteGroup):[source],rest=tabs.filter(t=>!block.includes(t));
 const groupId=source.groupId||null;
 if(!source.pinned&&groupId!==(target.groupId||null))for(const t of block)t.groupId=null;
 let anchor=target;
 if(target.siteGroup){const items=members(rest,target.siteGroup);anchor=after?items.at(-1):items[0]}
 let index=rest.indexOf(anchor)+(after?1:0);
 // Dropping outside a tab group snaps to that group's outer edge.
 if(target.groupId&&(block[0].groupId||null)!==target.groupId){
  const edges=rest.map((t,i)=>t.groupId===target.groupId?i:-1).filter(i=>i>=0);
  index=after?edges.at(-1)+1:edges[0];
 }
 rest.splice(index,0,...block);return rest;
}
const api={MAX,keyOf,members,newId,arrange,plan,available,fold,reorder};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KINAN_TAB_SITES=api;
})(typeof window!=='undefined'?window:globalThis);
