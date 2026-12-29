'use strict';
const {liveStore}=require('./live-store.js');
// Account and site group tab IPC (add an account to a tab, close or detach a site group, account menus), moved out of main.js with the handler code unchanged. Normal windows only.
const ACC=require('./accounts.js');
const SITES=require('../ui/tab-sites.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerAccountTabsIpc({handle,getStore,searchHome,HOME,addAccountToTab,closeSiteGroup,closeTab,detachSiteTab,nativeText,newTab,popupNativeMenu,safeWebURL,popupThemedMenu=(p,items,at)=>popupNativeMenu(p,items,at?.fallback||null)}){
 const store=liveStore(getStore);
handle('close-site-group',(p,tabId)=>closeSiteGroup(p,tabId));
// The accounts card adds the account picked in it (sami, 2026-11-25): the same rules as the menu (a web tab, not pinned, a free
// account, under the group limit); a private window never gets here (channel-policy deny).
handle('account-add-to-tab',(p,tabId,key)=>{
  const tab=p.tabs.find(t=>t.id===tabId);if(!tab||tab.pinned||!safeWebURL(tab.reader?.url||tab.url)||typeof key!=='string')return false;
  const list=ACC.normalizeAccounts(store.accounts);if(!SITES.available(p.tabs,tab,list.map(a=>a.id)).includes(key))return false;
  addAccountToTab(p,tabId,key);return true;
});
// The detach button of an account row (expanded vertical list) and the command bar: the tab must be one of the sender
// window's own tabs and part of a site group. The same detach as the account menu.
handle('account-detach',(p,tabId)=>{
  if(!Number.isInteger(tabId)||!p.tabs.some(t=>t.id===tabId&&t.siteGroup))return false;
  return !!detachSiteTab(p,tabId);
});
handle('account-menu',(p,kind,tabId,at)=>{
  // at: {x,y} under the button that asked (window coordinates); without it Windows put the menu far from that button.
  const num=v=>Number.isFinite(v)?Math.round(v):null;
  let position=null;
  if(at&&typeof at==='object'&&num(at.x)!==null&&num(at.y)!==null&&p.win&&!p.win.isDestroyed()){
   const [w,h]=p.win.getContentSize();position={x:Math.max(0,Math.min(w-1,num(at.x))),y:Math.max(0,Math.min(h-1,num(at.y)))};
  }
  // at.anchor (the site information window's account row, owner 2026-12-14): the box to open beside, in the shell's CSS
  // pixels. The shell draws that menu (showThemedContext), so it can sit against the row on the reading side; a native
  // menu only opens to the right of one point.
  const box=position&&at.anchor&&typeof at.anchor==='object'?at.anchor:null;
  const anchor=box&&['left','right','top','bottom'].every(k=>num(box[k])!==null)?
   {left:num(box.left),right:num(box.right),top:num(box.top),bottom:num(box.bottom),owner:box.owner==='siteInfo'?'siteInfo':''}:null;
  if(kind==='add-account'||kind==='group-item'){
    const tab=p.tabs.find(t=>t.id===tabId);if(!tab)return false;
    const items=[];
    if(kind==='group-item'){
      if(!tab.siteGroup)return false;
      items.push({label:nativeText('accountCloseOne'),click:()=>closeTab(p,tabId)},{label:nativeText('accountDetach'),click:()=>detachSiteTab(p,tabId)});
    }else{
      const list=ACC.normalizeAccounts(store.accounts),free=SITES.available(p.tabs,tab,list.map(a=>a.id));
      items.push({label:nativeText('accountMenuAddTo'),enabled:false},{type:'separator'});
      if(!safeWebURL(tab.reader?.url||tab.url)||tab.pinned)return false;
      if(!list.length)items.push({label:nativeText('accountMenuNone'),enabled:false});
      else if((tab.siteGroup?SITES.members(p.tabs,tab.siteGroup).length:1)>=SITES.MAX)items.push({label:nativeText('accountMenuLimit'),enabled:false});
      else if(!free.length)items.push({label:nativeText('accountMenuAllUsed'),enabled:false});
      else for(const key of free)items.push({label:key==='main'?nativeText('accountsMain'):list.find(a=>a.id===key).name,click:()=>addAccountToTab(p,tabId,key)});
    }
    if(anchor)void popupThemedMenu(p,items,{x:num(at.x),y:num(at.y),anchor,fallback:position});
    else void popupNativeMenu(p,items,position);
    return true;
  }
  if(kind!=='new-tab')return false;
  const list=ACC.normalizeAccounts(store.accounts),address=store.newTabMode==='kinan'?HOME:searchHome();
  const items=[{label:nativeText('accountMenuNewTab'),enabled:false},{type:'separator'}];
  if(!list.length)items.push({label:nativeText('accountMenuNone'),enabled:false});
  else{
    items.push({label:nativeText('accountsMain'),click:()=>newTab(p,address)});
    for(const account of list)items.push({label:account.name,click:()=>newTab(p,address,false,account.id)});
  }
  void popupNativeMenu(p,items,position);
  return true;
});
}
module.exports={registerAccountTabsIpc};
