'use strict';
const {fileErrorCode}=require('./error-log.js');
const {liveStore}=require('./live-store.js');
// Link routing and site groups (opening a link in the account that can see it, remembering the route, joining and leaving a site group, adding an account to a tab), moved out of main.js with the code unchanged.
const ACC=require('./accounts.js');
const SITES=require('../ui/tab-sites.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createLinkRouting({getStore,accountSession,attachView,closeTab,newTab,notify,pageOwners,persistSoon,releasePage,safeWebURL,showTab}){
 const store=liveStore(getStore);
// Link routing -----------------------------------------------------------------------------------------------
// A link that opens a new tab goes to the account that can see it. The accounts that hold cookies for the site
// are tried in turn while a page answers "not found" or "forbidden" (a private repository looks like that to the
// wrong account); the one that works is remembered for that address and its tab joins the site's group.
const ROUTE_STATUS=new Set([403,404,410]);
async function routeCandidates(p,url){
  const entries=[['main',p.networkSession],...ACC.normalizeAccounts(store.accounts).map(a=>[a.id,accountSession(a.id)])].filter(x=>x[1]);
  const found=[];
  for(const [key,ses] of entries){try{if((await ses.cookies.get({url})).length)found.push(key)}catch{}}
  return found;
}
async function routeAndAttach(p,t,url,opener){
  let order=[];const generation=t.navigationGeneration||0; // the user may go elsewhere while accounts are checked
  try{
    const remembered=store.accountRoutes?.[ACC.routeKey(url)];
    const known=remembered==='main'||ACC.find(store.accounts,remembered)?remembered:null;
    order=ACC.routeOrder({candidates:await routeCandidates(p,url),opener,remembered:known});
  }catch(error){console.warn('Choosing an account for a link failed:',fileErrorCode(error))}
  if(p.win.isDestroyed()||!p.tabs.includes(t)||(t.navigationGeneration||0)!==generation)return;
  if(order.length){
    t.accountId=order[0]==='main'?null:order[0];
    if(order.length>1)t.route={url,order,index:0};
  }
  attachView(p,t,url);showTab(p);
}
function settleRoute(p,t){
  const route=t.route;t.route=null;
  if(!route)return;
  store.accountRoutes=ACC.rememberRoute(store.accountRoutes,ACC.routeKey(route.url),t.accountId);persistSoon();
  joinSiteGroupOf(p,t,route.url);
}
function routeAfterNavigation(p,t,code){
  const route=t.route;
  if(!route)return;
  if(Number.isFinite(code)&&code>=200&&code<400){settleRoute(p,t);return}
  const next=route.order[route.index+1];
  if(!ROUTE_STATUS.has(code)||next===undefined){t.route=null;return}
  route.index++;
  setImmediate(()=>{
    if(p.win.isDestroyed()||!p.tabs.includes(t)||t.route!==route)return;
    releasePage(p,t);t.accountId=next==='main'?null:next;t.loading=true;
    attachView(p,t,route.url);showTab(p);
  });
}
function noteDownloadRoute(wc){
  const owner=wc&&!wc.isDestroyed?.()?pageOwners.get(wc.id):null;
  if(owner?.tab.route)settleRoute(owner.p,owner.tab);
  // A _blank link or window.open that only turned out to be a download leaves a tab that never showed a page: closed like Chrome does.
  if(owner&&owner.p.tabs.length>1&&!owner.tab.pinned){
    const blank=!wc.getURL()||wc.getURL()==='about:blank',tab=owner.tab;
    if(blank&&tab.nativePopup)setImmediate(()=>{if(owner.p.tabs.includes(tab)&&!owner.p.win.isDestroyed())closeTab(owner.p,tab.id,false)});
  }
}
// A tab that opened in an account joins the group its site already has in this window, if there is room for it.
function joinSiteGroupOf(p,t,url){
  if(t.siteGroup||t.pinned)return;
  let origin;try{origin=new URL(url).origin}catch{return}
  const group=p.tabs.find(x=>x!==t&&x.siteGroup&&x.siteOrigin===origin&&(x.groupId||null)===(t.groupId||null));
  if(!group)return;
  const members=SITES.members(p.tabs,group.siteGroup);
  if(!SITES.plan(p.tabs,members[0],SITES.keyOf(t)).ok)return;
  const meta=members.find(m=>m.siteName)||group;
  t.siteGroup=group.siteGroup;t.siteOrigin=meta.siteOrigin;t.siteName=meta.siteName;t.siteFavicon=meta.siteFavicon||'';
  notify(p);
}
// Right click on the new-tab button: a new tab in the main account or in one of the accounts.
// Adds a tab for the same page in another account and joins them into one site group (shown as one strip item).
// The account key is an account id or 'main'. Nothing is added unless the account exists and the group has room.
function addAccountToTab(p,tabId,key){
  if(p.private)return false;
  const tab=p.tabs.find(t=>t.id===tabId),accountId=key==='main'?null:key;
  if(!tab||(accountId!==null&&!ACC.find(store.accounts,accountId)))return false;
  const address=tab.reader?.url||tab.url;
  if(!safeWebURL(address))return false;
  const plan=SITES.plan(p.tabs,tab,accountId||'main');
  if(!plan.ok)return false;
  const group=tab.siteGroup||SITES.newId();
  // A tab that left a group (detached, or the group closed down to one) must not name the new one after the old site.
  if(!tab.siteGroup)forgetSite(tab);
  // The site's own name and icon belong to the whole group and never change with the page: the pages change, the site does not.
  const meta=plan.members.find(m=>m.siteName)||tab;
  if(!meta.siteName){try{const parsed=new URL(address);meta.siteOrigin=parsed.origin;meta.siteName=parsed.hostname.replace(/^www\./,'')}catch{return false}}
  if(!meta.siteFavicon&&safeWebURL(tab.favicon))meta.siteFavicon=tab.favicon;
  const id=newTab(p,address,false,accountId);
  const made=p.tabs.pop();
  made.siteGroup=group;made.groupId=tab.groupId||null;tab.siteGroup=group;
  for(const member of [...plan.members,made]){member.siteOrigin=meta.siteOrigin;member.siteName=meta.siteName;member.siteFavicon=meta.siteFavicon||''}
  p.tabs.splice(Math.max(...plan.members.map(m=>p.tabs.indexOf(m)))+1,0,made);
  p.activeId=id;showTab(p);return true;
}
// A group made before any of its pages reported an icon takes the first one that arrives, and keeps it.
function rememberSiteFavicon(p,t){
  if(!t.siteGroup||!safeWebURL(t.favicon))return;
  const group=SITES.members(p.tabs,t.siteGroup);
  if(group.some(m=>m.siteFavicon))return;
  for(const member of group)member.siteFavicon=t.favicon;
}
function forgetSite(tab){tab.siteName='';tab.siteOrigin='';tab.siteFavicon=''}
function detachSiteTab(p,tabId){
  const tab=p.tabs.find(t=>t.id===tabId);
  if(!tab?.siteGroup)return false;
  tab.siteGroup=null;forgetSite(tab);notify(p);return true;
}
function closeSiteGroup(p,tabId){
  const tab=p.tabs.find(t=>t.id===tabId);
  if(!tab)return false;
  const ids=(tab.siteGroup?SITES.members(p.tabs,tab.siteGroup):[tab]).map(t=>t.id);
  for(const id of ids)closeTab(p,id);
  return true;
}
return {ROUTE_STATUS,routeAndAttach,routeAfterNavigation,noteDownloadRoute,addAccountToTab,rememberSiteFavicon,detachSiteTab,closeSiteGroup};
}
module.exports={createLinkRouting};
