'use strict';
const {nextGroupColor}=require('./group-colors.js');
// Window and tab IPC (tab list, navigation, groups, page tools, window controls, layout bounds), moved out of main.js with the handler code unchanged.
const SITES=require('../ui/tab-sites.js');
const {join:joinGroup}=require('./tab-groups.js');
const {liveContents}=require('./page-state.js');
const ZOOM=require('./browser-zoom.js');
const {reorderTabs}=require('./tab-order.js');
const {traverse:traverseHistory}=require('./navigation.js');
const {popupWindowSize}=require('./popup-policy.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerWindowTabsIpc({handle,getStore,searchHome,HOME,activateRelativeTab,closeTab,createWindow,localPage,navigate,newTab,notify,reloadWebsiteTab,resizeView,restoreClosedTab,saveWebsitePage,showTab,toggleHark,updateGroup,restoreSnapped=()=>false,openPrintPreview=()=>false}){
handle('new-window',()=>{createWindow(false,searchHome());return true});
// "Allow once" in the address bar notice: what the blocker refused on this tab's page opens now, as the person asked
// (windows as new tabs, a refused redirect in the tab itself), and the notice goes. Only addresses the tab recorded.
handle('popup-allow-once',(p,tabId)=>{
  const t=p.tabs.find(tab=>tab.id===tabId);if(!t?.blocked)return false;
  const items=t.blocked.items.filter(item=>/^https?:/i.test(item.url));t.blocked=null;
  const redirect=items.filter(item=>item.kind==='redirect').at(-1);
  for(const item of items.filter(item=>item.kind==='popup'))newTab(p,item.url,false,t.accountId||null);
  if(redirect)navigate(p,t.id,redirect.url);
  if(!items.length)notify(p);
  return items.length>0;
});
handle('activate',(p,id)=>{if(p.tabs.some(t=>t.id===id)){p.activeId=id;showTab(p)}});
// Split view (view-layout.js lays the pair out; p.split={ids:[start,end],rtl}, the start pane on the reading start).
// The pair is one merged tab in the strip, so the end tab always sits right after the start tab, in its group and pin.
// action: 'new' (toolbar, shortcut, sidebar: a new tab beside the current one, Google or Home as newTabMode says),
// 'open' with a tab (the tab menu: that tab beside the current one), 'toggle' (the website tab used most recently),
// 'close' (separate into two tabs), 'swap', 'close-start' / 'close-end' / 'close-both', 'group' (both into a new
// group) and 'window' (both to a new window, still split). 'new' or 'toggle' on a split ends it. Home can be one pane
// (it is the shell itself, drawn in the free half); two Home panes or any other KINAN page cannot.
// Answers {ok,on} or {ok:false,reason:'no-partner'|'not-website'|'no-split'|'bad-action'}.
const isHome=t=>t?.url===HOME;
const splitable=t=>!!t&&(!localPage(t.url)||isHome(t));
function keepSplitTogether(p){
  const [a,b]=(p.split?.ids||[]).map(id=>p.tabs.find(t=>t.id===id));if(!a||!b)return;
  b.groupId=a.groupId||null;b.pinned=!!a.pinned;
  p.tabs.splice(p.tabs.indexOf(b),1);p.tabs.splice(p.tabs.indexOf(a)+1,0,b);
}
function showPair(p,first,second){p.activeId=second;showTab(p);p.activeId=first;showTab(p)}
handle('split-view',(p,action,tabId,rtl)=>{
  const active=p.tabs.find(t=>t.id===p.activeId),s=p.split&&p.split.ids.every(id=>p.tabs.some(t=>t.id===id))?p.split:null;
  if(!s)p.split=null;
  if(action==='close'||(((action==='new'&&tabId==null)||action==='toggle')&&s?.ids.includes(p.activeId))){p.split=null;showTab(p);notify(p);return{ok:true,on:false}}
  if(['swap','close-start','close-end','close-both','group','window'].includes(action)){
    if(!s)return{ok:false,reason:'no-split'};
    if(action==='swap'){s.ids.reverse();keepSplitTogether(p);showTab(p);notify(p);return{ok:true,on:true}}
    const [a,b]=s.ids.map(id=>p.tabs.find(t=>t.id===id));
    if(action==='group'){
      const id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
      p.groups.push({id,name:'',color:nextGroupColor(p.groups.length),collapsed:false});
      for(const t of [a,b]){t.groupId=id;t.pinned=false}
      notify(p);return{ok:true,on:true};
    }
    if(action==='window')return moveToWindow(p,[a,b],s).then(ok=>({ok,on:!ok}));
    p.split=null;
    const closing=action==='close-both'?[a,b]:[action==='close-start'?a:b],kept=[a,b].find(t=>!closing.includes(t));
    if(kept)p.activeId=kept.id;
    for(const t of closing)closeTab(p,t.id);
    return{ok:true,on:false};
  }
  if(action==='new'){
    // 0.9.84 (Sami): the tab menu's «Split view» names a tab; that tab takes one pane and a NEW tab opens in the other
    // (never the tab beside it). Without an id it is the current tab, as the toolbar button always was.
    const named=tabId!=null?p.tabs.find(t=>t.id===tabId):null;
    if(named&&s?.ids.includes(named.id)){p.split=null;p.activeId=named.id;showTab(p);notify(p);return{ok:true,on:false}}
    const active=named||p.tabs.find(t=>t.id===p.activeId);
    if(!splitable(active))return{ok:false,reason:'not-website'};
    p.activeId=active.id;
    // Both panes follow Settings › New tab. From a website: the site stays in one pane and the new-tab page opens in
    // the other. From Home: two new-tab pages, so with Google the Home tab itself becomes Google too, and with KINAN
    // Home the pair is Home beside Home (the shell draws the live Home in the active half and a copy in the other).
    const url=getStore?.()?.newTabMode==='kinan'?HOME:searchHome();
    if(isHome(active)&&url!==HOME)navigate(p,active.id,url);
    const id=newTab(p,url,false,active.accountId||null);
    p.split={ids:[active.id,id],rtl:rtl===true};keepSplitTogether(p);
    p.activeId=id;showTab(p);notify(p);
    return{ok:true,on:true};
  }
  if(action!=='toggle'&&action!=='open')return{ok:false,reason:'bad-action'};
  let first=active,partner=tabId!=null?p.tabs.find(t=>t.id===tabId):null;
  if(partner&&partner.id===active?.id)partner=null;
  if(!splitable(first)&&splitable(partner)){first=partner;partner=null}
  if(!splitable(first))return{ok:false,reason:'not-website'};
  if(!splitable(partner)||(isHome(first)&&isHome(partner)))partner=p.tabs.filter(t=>t.id!==first.id&&!localPage(t.url)).sort((a,b)=>(b.lastActiveAt||0)-(a.lastActiveAt||0))[0]||null;
  if(!partner)return{ok:false,reason:'no-partner'};
  p.split={ids:[first.id,partner.id],rtl:rtl===true};keepSplitTogether(p);
  showPair(p,first.id,partner.id);notify(p);
  return{ok:true,on:true};
});
handle('next-tab',p=>{activateRelativeTab(p,1);return true});
handle('previous-tab',p=>{activateRelativeTab(p,-1);return true});
handle('close-tab',(p,id)=>closeTab(p,id));
// An index reopens that entry of the recently closed list (tab search); none reopens the newest.
handle('restore-tab',(p,index)=>{
  const i=Number(index);
  if(Number.isInteger(i)&&i>0&&i<p.closedTabs.length)p.closedTabs.unshift(...p.closedTabs.splice(i,1));
  return restoreClosedTab(p);
});
handle('update-group',(p,id,changes)=>{
  if(!changes||typeof changes!=='object')return false;
  return updateGroup(p,id,changes);
});
handle('reorder-tab',(p,id,targetId,after=false)=>{
  // A split is one strip item: it moves by its start tab, and a drop beside it lands outside both panes.
  const pair=p.split?.ids;
  if(pair){
    if(pair.includes(id)&&pair.includes(targetId))return false;
    if(pair.includes(id))id=pair[0];
    if(pair.includes(targetId))targetId=pair[after?1:0];
  }
  const source=p.tabs.find(t=>t.id===id),target=p.tabs.find(t=>t.id===targetId);
  const result=(source?.siteGroup||target?.siteGroup)?SITES.reorder(p.tabs,id,targetId,after):reorderTabs(p.tabs,id,targetId,after);if(!result)return false;
  p.tabs=result;keepSplitTogether(p);notify(p);return true;
});
handle('reload-tab',(p,id)=>{
  const tab=p.tabs.find(t=>t.id===id);
  if(tab?.view)reloadWebsiteTab(p,tab);
  return !!tab;
});
handle('duplicate-tab',(p,id)=>{
  const source=p.tabs.find(t=>t.id===id);
  if(!source)return null;
  const made=newTab(p,source.url,false,source.accountId);
  const duplicated=p.tabs.pop();duplicated.groupId=source.groupId;duplicated.pinned=!!source.pinned; // a pinned tab's copy is pinned too, as in Chrome
  const index=p.tabs.findIndex(t=>t.id===id);
  p.tabs.splice(index+1,0,duplicated);
  showTab(p);return made;
});
handle('pin-tab',(p,id,pin)=>{
  const index=p.tabs.findIndex(t=>t.id===id);
  if(index<0)return false;
  const tab=p.tabs.splice(index,1)[0];
  tab.pinned=!!pin;if(tab.pinned)tab.groupId=null;
  const indexNew=p.tabs.filter(t=>t.pinned).length;
  p.tabs.splice(indexNew,0,tab);
  // The two halves of a split are one strip item: pinning one pins both (one used to stay behind, unpinned).
  if(p.split?.ids.includes(id)){for(const t of p.tabs)if(p.split.ids.includes(t.id)){t.pinned=tab.pinned;if(t.pinned)t.groupId=null}p.tabs=[...p.tabs.filter(t=>t.pinned),...p.tabs.filter(t=>!t.pinned)];keepSplitTogether(p)}
  notify(p);return true;
});
handle('mute-tab',(p,id,mute)=>{
  const tab=p.tabs.find(t=>t.id===id);
  if(!tab)return false;
  // One tile, one speaker: a site group's accounts play in their own pages, so the tile mutes every account with it.
  // (Muting only the tab the tile shows left the other account audible and the button looked broken.)
  const targets=tab.siteGroup?p.tabs.filter(t=>t.siteGroup===tab.siteGroup):[tab];
  // Kept on the tab: a sleeping tab can be muted, and a woken page (new view) is muted again (stress tabs).
  for(const t of targets){t.muted=!!mute;t.view?.webContents?.setAudioMuted(t.muted)}
  notify(p);return true;
});
// The selected tabs (Ctrl+W with several picked, the menu's «close selected»): one action, one reopen entry, a sensible next tab.
function closeSelected(p,ids){
  const set=new Set((Array.isArray(ids)?ids.slice(0,200):[]).filter(Number.isInteger)),picked=p.tabs.filter(t=>set.has(t.id));
  if(!picked.length)return false;
  if(set.has(p.activeId)){ // the nearest tab that stays, after the current one first; an account of the same site wins
    const at=p.tabs.findIndex(t=>t.id===p.activeId),site=p.tabs[at]?.siteGroup;
    const near=[...p.tabs.slice(at),...p.tabs.slice(0,at).reverse()].filter(t=>!set.has(t.id)),stay=(site&&near.find(t=>t.siteGroup===site))||near[0];
    if(stay)p.activeId=stay.id;
  }
  const entries=picked.map(t=>({url:t.url,accountId:t.accountId||null,title:t.title,index:p.tabs.indexOf(t),pinned:!!t.pinned,groupId:t.groupId||null,group:p.groups.find(g=>g.id===t.groupId)?{...p.groups.find(g=>g.id===t.groupId)}:null}));
  for(const t of picked)closeTab(p,t.id,false);
  if(!p.private){p.closedTabs.unshift(entries.length===1?entries[0]:{...entries[0],batch:entries});p.closedTabs=p.closedTabs.slice(0,20)}
  notify(p);return true;
}
handle('close-tabs',(p,id,which,ids)=>{
  if(which==='selected')return closeSelected(p,ids);
  const index=p.tabs.findIndex(t=>t.id===id);
  if(index<0 || !['others','after','before','duplicates'].includes(which))return false;
  // Pinned tabs stay, as in Chrome: "close others" must not wipe the tabs the user pinned (stress 0.9.119).
  // "before" is the strip's start side (left in LTR, right in RTL): the strip follows the language direction.
  let victims;
  if(which==='duplicates'){
    // Same URL: keep the active copy when it is one of them, otherwise the first; pinned copies are never closed.
    const keep=new Map(),active=p.tabs.find(t=>t.id===p.activeId);
    if(active?.url)keep.set(active.url,active.id);
    for(const t of p.tabs)if(t.url&&!keep.has(t.url))keep.set(t.url,t.id);
    victims=p.tabs.filter(t=>t.url&&!t.pinned&&keep.get(t.url)!==t.id).map(t=>t.id);
  }else victims=p.tabs.filter((t,i)=>t.id!==id && !t.pinned && (which==='others'||(which==='before'?i<index:i>index))).map(t=>t.id);
  for(const victim of victims)closeTab(p,victim);
  return true;
});
// Reopen addresses, then close the originals only after every destination tab exists.
// Keep the source intact on shell failure, early close, timeout or navigation during the handoff.
const moving=new WeakSet();
async function moveToWindow(p,tabs,split=null,group=null){
  if(!tabs.length||tabs.some(t=>moving.has(t)))return false;
  const plans=tabs.map(tab=>({tab,url:tab.url,account:tab.accountId||null}));
  for(const t of tabs)moving.add(t);
  try{
    const q=createWindow(p.private,plans[0].url,null,plans[0].account);
    const win=q?.win,wc=win?.webContents;
    if(!wc?.once||win.isDestroyed?.())return false;
    const ready=await new Promise(resolve=>{
      const timer=setTimeout(fail,30000);
      function finish(ok){
        clearTimeout(timer);wc.removeListener('did-finish-load',loaded);wc.removeListener('did-fail-load',failed);
        wc.removeListener('destroyed',fail);win.removeListener('closed',fail);resolve(ok);
      }
      function loaded(){finish(true)}
      function failed(_event,_code,_description,_url,main){if(main!==false)fail()}
      function fail(){finish(false)}
      wc.once('did-finish-load',loaded);wc.on('did-fail-load',failed);wc.once('destroyed',fail);win.once('closed',fail);
    });
    if(!ready||win.isDestroyed()||p.win.isDestroyed?.()||!q.tabs[0]||split&&p.split!==split)return false;
    if(plans.some(({tab,url,account})=>!p.tabs.includes(tab)||tab.url!==url||(tab.accountId||null)!==account))return false;
    if(group&&(!p.groups.includes(group)||tabs.some(t=>t.groupId!==group.id)))return false;
    const ids=[q.tabs[0].id];
    for(const plan of plans.slice(1))ids.push(newTab(q,plan.url,false,plan.account,
      split?{}:{background:true,asleep:{title:plan.tab.title||'',favicon:plan.tab.favicon||''}}));
    if(new Set(ids).size!==plans.length)return false;
    for(const [i,id] of ids.entries()){
      const target=q.tabs.find(t=>t.id===id);
      if(!target||target.url!==plans[i].url||(target.accountId||null)!==plans[i].account)return false;
      target.pinned=!!plans[i].tab.pinned;
      target.muted=!!plans[i].tab.muted;
      if(target.muted)target.view?.webContents?.setAudioMuted(true);
      if(group)target.groupId=group.id;
    }
    if(group)q.groups.push({...group,collapsed:false});
    if(split){q.split={ids,rtl:split.rtl};keepSplitTogether(q);showPair(q,...ids)}
    notify(q);
    if(split)p.split=null;
    for(const t of tabs)closeTab(p,t.id,false);
    return true;
  }catch{return false}finally{for(const tab of tabs)moving.delete(tab)}
}
handle('move-tab-window',(p,id)=>{
  const ids=[...new Set(Array.isArray(id)?id:[id])];
  if(!ids.length||ids.length>50)return false;
  const tabs=ids.map(i=>p.tabs.find(t=>t.id===i));
  return tabs.every(Boolean)?moveToWindow(p,tabs):false;
});
handle('save-page',(p,id)=>saveWebsitePage(p,id));
handle('group-tab',(p,id,groupId)=>{
  const tab=p.tabs.find(t=>t.id===id);
  if(!tab)return false;
  // A split's two panes join and leave a tab group together.
  const done=()=>{if(p.split?.ids.includes(id)){for(const t of p.tabs)if(p.split.ids.includes(t.id)){t.groupId=tab.groupId;t.pinned=tab.pinned}keepSplitTogether(p)}notify(p);return true};
  if(groupId===null){tab.groupId=null;return done()}
  tab.pinned=false;
  if(groupId==='new'){
    const idValue=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
    p.groups.push({id:idValue,name:'',color:nextGroupColor(p.groups.length),collapsed:false});
    tab.groupId=idValue;return done();
  }
  const group=p.groups.find(group=>group.id===groupId);
  if(!group)return false;
  group.collapsed=false;
  joinGroup(p,tab,groupId);return done();
});
// «New group» / «Add to group» for one or several tabs in one call (owner, 2026-12-08): 'new' always makes a brand-new
// group holding exactly these tabs (a tab already in another group leaves it), an existing id adds them to that group,
// null takes them out. The answer names the group, so the shell never guesses it from a later state.
handle('group-tabs',(p,ids,groupId)=>{
  const tabs=[...new Set(Array.isArray(ids)?ids.slice(0,200):[])].map(id=>p.tabs.find(t=>t.id===id)).filter(Boolean);
  if(!tabs.length)return{ok:false,error:'tabs'};
  // A split's two panes join and leave a tab group together.
  const pairs=()=>{if(p.split&&tabs.some(t=>p.split.ids.includes(t.id))){const lead=tabs.find(t=>p.split.ids.includes(t.id));for(const t of p.tabs)if(p.split.ids.includes(t.id)){t.groupId=lead.groupId;t.pinned=lead.pinned}keepSplitTogether(p)}};
  if(groupId===null){for(const t of tabs)t.groupId=null;pairs();notify(p);return{ok:true,groupId:null}}
  let id=groupId;
  if(id==='new'){
    do id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);while(p.groups.some(g=>g.id===id));
    p.groups.push({id,name:'',color:nextGroupColor(p.groups.length),collapsed:false});
    // The group starts where the first tab stands; the others follow it.
    tabs[0].pinned=false;tabs[0].groupId=id;
    for(const t of tabs.slice(1))joinGroup(p,t,id);
  }else{
    const group=typeof id==='string'&&p.groups.find(g=>g.id===id);
    if(!group)return{ok:false,error:'group'};
    group.collapsed=false;
    for(const t of tabs)joinGroup(p,t,id);
  }
  pairs();notify(p);return{ok:true,groupId:id};
});
handle('navigate',(p,id,u)=>navigate(p,id,u));
handle('home',p=>navigate(p,p.activeId,HOME));
handle('back',p=>traverseHistory(liveContents(p.tabs.find(t=>t.id===p.activeId)),-1));
handle('forward',p=>traverseHistory(liveContents(p.tabs.find(t=>t.id===p.activeId)),1));
handle('reload',p=>reloadWebsiteTab(p,p.tabs.find(t=>t.id===p.activeId)));
handle('stop-loading',p=>{const wc=liveContents(p.tabs.find(t=>t.id===p.activeId));if(!wc)return false;wc.stop();return true});
handle('private',()=>{createWindow(true);return true;});
// A panel needs the whole window: the transparent UI view expands above the live page (and
// Hark) and shrinks back to the toolbar when the last panel closes.
// 'passive' (the tab hover card alone) only draws the shell above the page: the shell is reordered, never taken out
// of the window and put back (on Windows that sends the tab under the pointer a mouseleave and the shell a blur, so the
// card hid itself a moment after it showed, and came back, in a loop, before its picture arrived), and the page keeps
// the keyboard, the mouse wheel and its own mouse events (view-layout.js).
handle('ui-overlay',(p,open)=>{
  const wasModal=p.overlayOpen&&!p.overlayPassive;
  const generation=p.overlayFocusGeneration=(p.overlayFocusGeneration||0)+1;
  p.overlayOpen=!!open;p.overlayPassive=open==='passive';
  resizeView(p);
  if(p.overlayOpen&&!p.overlayPassive&&!p.win.webContents.isDestroyed()){
    if(p.peekMenuFocus&&p.themedMenu?.seq!==p.peekMenuFocus.seq)p.peekMenuFocus=null;
    // A later unrelated modal owns its own return focus, not an earlier peek transition.
    if(!wasModal&&p.peekLifecycleFocus&&p.themedMenu?.seq!==p.peekLifecycleFocus.epoch)p.peekLifecycleFocus=null;
    p.win.webContents.focus();
  }
  // A panel that took the keyboard gives it back: lowering the shell left neither view focused, so typing after Esc went nowhere.
  // A field of the shell that holds it (a sticky note) keeps it.
  else if(wasModal&&!p.overlayOpen&&!p.win.webContents.isDestroyed()){
    const activeId=p.activeId,ownerKey=p.peekMenuFocus?'peekMenuFocus':'peekLifecycleFocus',owner=p[ownerKey],menuEpoch=p.themedMenuEpoch;
    // A newer owned menu may be awaiting its paint ack. Never hand its
    // keyboard to the underlying tab while that operation is pending.
    if(!owner&&p.themedMenu?.peekView)return true;
    const currentPeek=()=>p.peeks?.[p.peekIndex];
    const samePeek=()=>owner&&p[ownerKey]===owner&&p.themedMenuEpoch===(ownerKey==='peekMenuFocus'?owner.seq:owner.epoch)&&
      currentPeek()===owner.peek&&(owner.peek.menuRevision||0)===owner.revision&&
      (p.peekOrigin===p.activeId||p.split?.ids?.includes(p.peekOrigin))&&p.win.contentView.children.includes(owner.peek.view);
    const wc=owner?(samePeek()?owner.peek.wc:null):liveContents(p.tabs.find(t=>t.id===activeId));
    if(wc)p.win.webContents.executeJavaScript('(()=>{const a=document.activeElement;return !!a&&(a.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))})()',true)
      .then(editing=>{
        if(!editing&&!p.overlayOpen&&!p.win.isDestroyed()&&!wc.isDestroyed()&&p.overlayFocusGeneration===generation&&
           (owner?samePeek():p.activeId===activeId&&!p.peekMenuFocus&&!p.peekLifecycleFocus&&!p.themedMenu?.peekView&&p.themedMenuEpoch===menuEpoch))wc.focus();
      }).catch(()=>{}).finally(()=>{if(owner&&p[ownerKey]===owner&&p.overlayFocusGeneration===generation)p[ownerKey]=null});
    else if(owner&&p[ownerKey]===owner)p[ownerKey]=null;
  }
  return true;
});
// A click on the page while a light panel was open closes the panel (shell) and still reaches the page, as in
// Chrome. The shell sends it after its overlay has closed; x/y are shell CSS pixels, scaled by the shell zoom.
handle('pass-click',(p,click)=>{
  const tab=p.tabs.find(t=>t.id===p.activeId),wc=liveContents(tab);
  // A passive raise (zoom bubble, hover card) leaves the page its mouse: a press on the shell over it must still reach the site.
  if((p.overlayOpen&&!p.overlayPassive)||!wc||!tab.view||!p.win.contentView.children.includes(tab.view))return false;
  const zoom=p.ui.webContents.getZoomFactor()||1,b=tab.view.getBounds();
  const x=Math.round(Number(click?.x)*zoom-b.x),y=Math.round(Number(click?.y)*zoom-b.y);
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=b.width||y>=b.height)return false;
  const button=['left','middle','right'][click?.button]||'left';
  p.chromePointerSource=null;
  for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,x,y,button,clickCount:1});
  return true;
});
handle('hark-toggle',p=>toggleHark(p));
handle('hark-state',p=>!!p.harkCard?.open);
// «الشريط الجانبي» on every page, websites too (owner, 2026-12-04): «دائماً» (auto false) reserves its 48px column beside
// any page; «عند المرور» (auto true) reserves nothing and waits at the window edge (view-layout.js kinan:sidebar-edge).
// It used to reserve the column only on KINAN's own pages. Only booleans count; anything else is «hidden».
handle('sidebar-layout',(p,open,side,auto)=>{
  const shown=open===true;
  p.sidebarHover=shown&&auto===true;
  p.sidebarWidth=shown&&!p.sidebarHover?48:0;
  // The rail sits on the left in Arabic and on the right in English (the shell mirrors per language).
  p.sidebarSide=side==='right'?'right':'left';
  resizeView(p);return true;
});
// The shell's zoom controls (menu row, bubble, Ctrl + wheel on Home and Settings): one level for the interface, every
// tab and the Hark panel, from any tab (browser-zoom.js). It used to zoom only the interface on Home/Settings and only
// the page elsewhere, so a reset on a website left the interface enlarged.
handle('page-zoom',(p,level)=>{
  if(typeof level!=='number'||!Number.isFinite(level))return false;
  return ZOOM.set(level,null,p); // p: a private window's change is not saved
});
// The next Chrome level up or down (browser-zoom.js LEVELS): the shell's zoom bubble, menu row and Ctrl + wheel on
// Home and Settings step through the same 25%–500% list as Ctrl + / − and a website's Ctrl + wheel.
handle('page-zoom-step',(p,direction)=>{
  if(direction!==1&&direction!==-1)return false;
  return ZOOM.step(direction<0?-1:1,null,p); // p: a private window's change is not saved
});
// «طباعة» (Ctrl+P, the page menu, the page's own window.print through the shell): KINAN lays the page out as paper and
// shows it in its own preview window first (print-preview.js), with Chromium's PDF viewer for the pages, the zoom and
// the print button. webContents.print() alone has no preview: Windows answers that the app does not support print
// preview and asks for a printer with no page on screen.
handle('page-print',(p,options)=>{
  // «استخدم مربع طباعة ويندوز» (Settings → Printing): every print request keeps the native dialog.
  if(getStore?.()?.windowsPrintDialog){
    const wc=p.tabs.find(t=>t.id===p.activeId)?.view?.webContents;
    if(wc){try{wc.print({silent:false})}catch{}return Promise.resolve(true)}
    return false;
  }
  const wc=p.tabs.find(t=>t.id===p.activeId)?.view?.webContents;
  if(!wc)return false;
  return Promise.resolve(openPrintPreview(p,wc,options&&typeof options==='object'?options:null)).then(ok=>ok===true);
});
// «بحث في الصفحة» (ui/find-bar.js): the bar is part of the shell, the text lives in the page's own view, so the
// found-in-page counts are forwarded to the window it belongs to. options = {findNext, forward}.
const findWatch=new WeakSet();
handle('page-find',(p,term,options)=>{
  const active=p.tabs.find(t=>t.id===p.activeId);
  const wc=active?.view?.webContents;
  if(!wc)return false;
  const q=String(term||'').slice(0,160);
  if(!q){wc.stopFindInPage('clearSelection');return true}
  if(!findWatch.has(wc)){
   findWatch.add(wc);
   wc.on('found-in-page',(_event,result)=>{
    const shell=p.win.webContents;
    if(!shell||shell.isDestroyed())return;
    const current=p.tabs.find(t=>t.id===p.activeId);
    if(current?.view?.webContents!==wc)return;
    shell.send('kinan:find-result',{tabId:current.id,term:String(result.query||''),
     matches:Number(result.matches)||0,active:Number(result.activeMatchOrdinal)||0,final:!!result.finalUpdate});
   });
  }
  const opts=options&&typeof options==='object'?options:{};
  wc.findInPage(q,{forward:opts.forward!==false,findNext:!!opts.findNext});
  return true;
});
handle('window-fullscreen',p=>{
  p.manualFullscreen=!p.win.isFullScreen();p.win.setFullScreen(p.manualFullscreen);return p.manualFullscreen;
});
// Esc in the shell with nothing of its own open (ui/app-events.js): leaves F11 full screen, never a page's (a video's).
handle('window-exit-fullscreen',p=>{
  if(!p.manualFullscreen||p.websiteFullscreen||!p.win.isFullScreen())return false;
  p.manualFullscreen=false;p.win.setFullScreen(false);return true;
});
handle('window-minimize',p=>{try{p.hideHint?.()}catch{}try{p.prepareThumbnail?.()}catch{}p.win.minimize();return true}); // the button's tip leaves first (hint-view.js, owner 2026-12-12)
// A window snapped to a zone (snap-layouts-ipc.js) shows the restore button: it goes back to its size before the snap.
handle('window-toggle-maximize',p=>{if(restoreSnapped(p))return false;if(p.win.isMaximized())p.win.unmaximize();else p.win.maximize();return p.win.isMaximized()});
handle('window-close',p=>{p.win.close();return true});
handle('bounds',(p,b)=>{
  if(!b||!Number.isFinite(b.y))return;
  if(b.y<=0)return; // fullscreen's hidden chrome is not the normal layout
  p.bounds={y:Math.min(320,Math.max(0,b.y)),
    viewportWidth:Number.isFinite(b.viewportWidth)&&b.viewportWidth>0?b.viewportWidth:0,
    // Vertical tabs: the side list's width and side, kept clear of the page.
    railWidth:Number.isFinite(b.railWidth)?Math.max(0,Math.min(400,b.railWidth)):0,railSide:b.railSide==='right'?'right':'left',
    // hover-expand: page slide (view-layout.js)
    railShift:Number.isFinite(b.railShift)?Math.max(0,Math.min(400,b.railShift)):0,
    // A window.open popup's page is square and edge to edge (view-layout.js reads p.bounds.popup); without the flag it was
    // framed and ran the frame's radius past the page area it asked for (audit 2026-12-06: «10px taller»).
    popup:b.popup===true};
  if(typeof b.sidebarVisible==='boolean')p.sidebarWidth=b.sidebarVisible&&Number.isFinite(b.sidebarWidth)?Math.max(0,Math.min(80,b.sidebarWidth)):0;
  if(b.sidebarSide==='left'||b.sidebarSide==='right')p.sidebarSide=b.sidebarSide;
  // A window.open popup is fitted once, when the shell first reports its popup bar: the page area becomes exactly the
  // requested size (popup-policy.js popupWindowSize). After that the person resizes it freely.
  if(b.popup===true&&p.popupBox&&!p.popupFitted&&!p.win.isDestroyed()&&!p.win.isMaximized()&&!p.win.isFullScreen()){
    p.popupFitted=true;
    try{const [width]=p.win.getContentSize(),scale=p.bounds.viewportWidth>0?width/p.bounds.viewportWidth:1,size=popupWindowSize(p.popupBox,p.bounds.y*scale);p.win.setContentSize(size.width,size.height)}catch{}
  }
  resizeView(p);
});
return {moveToWindow};
}
module.exports={registerWindowTabsIpc};
