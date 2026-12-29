'use strict';
// Keep groups contiguous and pinned tabs outside groups, without losing order.
function arrange(p){
 const known=new Set(p.groups.map(g=>g.id)),seen=new Set();
 for(const t of p.tabs)if(t.pinned||!known.has(t.groupId))t.groupId=null;
 const pinned=p.tabs.filter(t=>t.pinned),rest=p.tabs.filter(t=>!t.pinned),out=[];
 for(const t of rest){
  if(!t.groupId){out.push(t);continue}
  if(seen.has(t.groupId))continue;seen.add(t.groupId);
  out.push(...rest.filter(x=>x.groupId===t.groupId));
 }
 p.tabs=[...pinned,...out];
 return p;
}
function join(p,tab,id){
 const others=p.tabs.filter(t=>t!==tab);const index=others.findLastIndex(t=>t.groupId===id);
 tab.groupId=id;tab.pinned=false;others.splice(index<0?others.length:index+1,0,tab);p.tabs=others;
}
module.exports={arrange,join};
