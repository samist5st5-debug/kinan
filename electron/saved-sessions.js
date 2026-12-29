'use strict';
// Named sessions: a window's tabs (or one tab group) saved under a name, to be opened
// again later in a new window. Pure data handling; main.js owns windows and storage.

const MAX_SESSIONS=30;
const MAX_TABS=100;
const MAX_GROUPS=25;
const MAX_NAME=60;

const ACCOUNT_ID=/^[0-9a-f]{12}$/,SITE_GROUP=/^[A-Za-z0-9_-]{1,40}$/;
const webAddress=value=>typeof value==='string'&&value.length<=2048&&/^https?:\/\/[^\s]+$/i.test(value);
// The account of a tab and, when it belongs to a site group, the group's id and its fixed site name and icon:
// only what is set, in the shape that is saved and checked again when it is read back. Whether the account
// still exists is decided when the tab is opened, not here.
function siteFields(t){
 const out={},group=SITE_GROUP.test(String(t?.siteGroup||''))?t.siteGroup:null;
 if(ACCOUNT_ID.test(String(t?.accountId||'')))out.accountId=t.accountId;
 if(group){
  out.siteGroup=group;
  const name=typeof t.siteName==='string'?t.siteName.replace(/[\u0000-\u001f\u007f<>]/g,'').slice(0,120):'';
  if(name)out.siteName=name;
  if(webAddress(t.siteOrigin))out.siteOrigin=t.siteOrigin;
  if(webAddress(t.siteFavicon))out.siteFavicon=t.siteFavicon;
 }
 return out;
}
// The tab's spatial canvas card key (k + 12 hex), so a reopened session finds its cards on the board again.
const canvasField=t=>/^k[0-9a-f]{12}$/.test(String(t?.canvasKey||''))?{canvasKey:t.canvasKey}:{};
const cleanName=value=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,MAX_NAME);

// The active tab is followed by identity (audit 2026-12-06): dropping tabs that will not open, or cutting the list to
// a limit, used to leave activeIndex pointing at another tab. Over the limit, the active tab replaces the last kept
// one; if it was dropped itself, the nearest kept tab before it is active.
function keepActive(list,activeIndex,keep,limit){
 const index=Number.isInteger(activeIndex)?activeIndex:0,entries=list.map((tab,at)=>({tab,at})).filter(x=>keep(x.tab));
 let kept=entries.slice(0,limit);const own=entries.find(x=>x.at===index);
 if(own&&!kept.includes(own)&&limit>0)kept=[...entries.slice(0,limit-1),own];
 let at=kept.indexOf(own);
 if(at<0)at=Math.max(0,kept.filter(x=>x.at<index).length-1);
 return {tabs:kept.map(x=>x.tab),activeIndex:Math.max(0,Math.min(kept.length-1,at))};
}
// Startup / named-session restore: the tabs that will open and which of them was active.
function restorePlan(restore,{limit=MAX_TABS,allowedUrl}){
 return keepActive(Array.isArray(restore?.tabs)?restore.tabs:[],restore?.activeIndex,t=>!!t&&typeof t.url==='string'&&allowedUrl(t.url),limit);
}
// Session save with the person's tab limit: the active tab is always saved, and the index points at it.
function tabsToSave(tabs,activeId,limit){
 return keepActive(tabs,Math.max(0,tabs.findIndex(t=>t.id===activeId)),()=>true,limit);
}
function cleanWindow(value,allowedUrl){
 if(!value||typeof value!=='object'||!Array.isArray(value.tabs))return null;
 const groups=(Array.isArray(value.groups)?value.groups:[])
  .filter(g=>g&&typeof g.id==='string'&&g.id.length<=80).slice(0,MAX_GROUPS)
  .map(g=>({id:g.id,name:String(g.name||'').slice(0,32),color:typeof g.color==='string'?g.color.slice(0,20):'teal',collapsed:!!g.collapsed}));
 const ids=new Set(groups.map(g=>g.id));
 const plan=keepActive(value.tabs,value.activeIndex,t=>t&&typeof t.url==='string'&&t.url.length<=4096&&allowedUrl(t.url),MAX_TABS);
 const tabs=plan.tabs.map(t=>({url:t.url,pinned:!!t.pinned,groupId:ids.has(t.groupId)?t.groupId:null,...siteFields(t),...canvasField(t)}));
 if(!tabs.length)return null;
 const used=new Set(tabs.map(t=>t.groupId).filter(Boolean));
 return{activeIndex:plan.activeIndex,groups:groups.filter(g=>used.has(g.id)),tabs};
}

// Saved list → clean list. Anything damaged is dropped instead of breaking the browser.
function normalizeSessions(list,allowedUrl){
 if(!Array.isArray(list))return [];
 const out=[],seen=new Set();
 for(const item of list){
  if(!item||typeof item.id!=='string'||!item.id||item.id.length>80||seen.has(item.id))continue;
  const name=cleanName(item.name),window=cleanWindow(item.window,allowedUrl);
  if(!name||!window)continue;
  seen.add(item.id);
  out.push({id:item.id,name,savedAt:Number.isFinite(item.savedAt)?item.savedAt:0,window,...(item.kind==='group'||item.kind==='window'?{kind:item.kind}:{})});
  if(out.length>=MAX_SESSIONS)break;
 }
 return out;
}

// What a window looks like now: {tabs:[{url,pinned,groupId}],groups,activeId}. With groupId,
// only that group's tabs (unpinned, as in the window) are kept.
function snapshot(win,{groupId=null,allowedUrl}={}){
 const tabs=(Array.isArray(win?.tabs)?win.tabs:[]).filter(t=>!groupId||t.groupId===groupId);
 const activeIndex=Math.max(0,tabs.findIndex(t=>t.id===win?.activeId));
 return cleanWindow({activeIndex,groups:(win?.groups||[]).filter(g=>!groupId||g?.id===groupId),tabs:tabs.map(t=>({url:t.url,pinned:groupId?false:!!t.pinned,groupId:t.groupId||null,...siteFields(t),...canvasField(t)}))},allowedUrl);
}

function summary(session){
 // A saved tab group (Save group in the group menu): every tab sits in one group; its colour shows in the saved list.
 // Saves record their kind, so a whole window that happens to hold one group stays a window session;
 // only older saves without a kind fall back to the one-group shape.
 const tabs=session.window.tabs,gid=tabs[0]?.groupId,shape=gid&&tabs.every(t=>t.groupId===gid)?session.window.groups.find(g=>g.id===gid):null;
 const group=session.kind==='window'?null:session.kind==='group'?shape||null:shape;
 return{id:session.id,name:session.name,savedAt:session.savedAt,tabs:tabs.length,groups:session.window.groups.length,...(group?{savedGroup:true,color:group.color}:{})};
}

// Newest first; the oldest drops off past the limit.
function add(list,{id,name,window,kind,now=Date.now()}){
 const label=cleanName(name);
 if(!label||!window||typeof id!=='string'||!id)return null;
 return[{id,name:label,savedAt:now,window,...(kind==='group'||kind==='window'?{kind}:{})},...list.filter(s=>s.id!==id)].slice(0,MAX_SESSIONS);
}
function rename(list,id,name){
 const label=cleanName(name);
 if(!label||!list.some(s=>s.id===id))return null;
 return list.map(s=>s.id===id?{...s,name:label}:s);
}
function replace(list,id,window,now=Date.now()){
 if(!window||!list.some(s=>s.id===id))return null;
 return list.map(s=>s.id===id?{...s,window,savedAt:now}:s);
}
function remove(list,id){
 return list.some(s=>s.id===id)?list.filter(s=>s.id!==id):null;
}

module.exports={siteFields,restorePlan,tabsToSave,normalizeSessions,snapshot,summary,add,rename,replace,remove,cleanName,MAX_SESSIONS,MAX_TABS};
