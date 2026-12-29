'use strict';
function reorderTabs(tabs,id,targetId,after=false){
 const source=tabs.find(t=>t.id===id),target=tabs.find(t=>t.id===targetId);
 if(!source||!target||id===targetId||!!source.pinned!==!!target.pinned)return null;
 const result=tabs.filter(t=>t!==source),item={...source};
 if(!item.pinned&&item.groupId!==(target.groupId||null))item.groupId=null;
 let index=result.findIndex(t=>t.id===targetId)+(after?1:0);
 // Dropping outside a group snaps to that group's indicated outer edge.
 if(target.groupId&&item.groupId!==target.groupId){
  const members=result.map((t,i)=>t.groupId===target.groupId?i:-1).filter(i=>i>=0);
  index=after?members.at(-1)+1:members[0];
 }
 result.splice(index,0,item);return result;
}
// Where a tab a page opened goes, as in Chrome: right after its opener, past the tabs that opener already opened since
// the person last switched tabs (chain.ids), so links 1, 2, 3 keep their order. A pinned opener's tabs start after the
// pinned tabs. newTab keeps the chain; showTab (a switch), a navigation of the opener and closing a tab of it drop it.
function openedTabIndex(tabs,opener,chain){
 let at=opener.pinned?tabs.findLastIndex(t=>t.pinned)+1:tabs.indexOf(opener)+1;
 const opened=chain?.opener===opener.id?chain.ids:[];
 while(at<tabs.length&&opened.includes(tabs[at].id))at++;
 return at;
}
module.exports={reorderTabs,openedTabIndex};
