'use strict';
const {createFloatingBrowser,webAddress}=require('./floating-browser.js');
const {registerFloatingBrowser}=require('../service-registry.js');
const {createFloatingSurfaces}=require('./floating-surfaces.js');
const {showFloatingContextMenu}=require('./floating-context-menu.js');
const {createFloatingPanels,KINDS:PANEL_KINDS,ACTIONS:PANEL_KIND_ACTIONS}=require('./floating-panels.js');
const BLOCK_REPORT=require('../adblock/block-report.js');
const HISTORY=require('../browsing-history.js');
const RETENTION=require('../history-retention.js');
const ACCOUNTS=require('../accounts.js');
const CHANNELS=new Set(['floating-toggle','floating-navigate','floating-action','floating-collapse']);
// The «…» menu also takes the bar's own buttons that a narrow bar has no room for (audit 2026-12-16 #5).
const TOOL_IDS=new Set(['adblock','video-skip','vpn','screenshot','private','settings','bookmarks','downloads','history','home','back','forward','reload','fullscreen','collapse']);
const PANEL_ACTIONS={tabmenu:new Set(['surface-fit','tabmenu-state','tabmenu-select','tabmenu-close']),tabcard:new Set(['surface-fit','tabcard-state']),downloads:new Set(['downloads-close','downloads-state','download-control','download-open-file','download-open','downloads-folder','download-retry','download-drag','surface-fit']),tools:new Set(['surface-fit','tools-state','tool-run','tools-close']),history:new Set(['surface-fit','history-close','history-state','history-open','history-clear']),...PANEL_KIND_ACTIONS};
// A status read never waits on a slow source: each part answers within STATUS_WAIT ms or reads as unknown. On Windows the
// encrypted-connection status runs sc.exe per WireGuard profile (10 s limit each), warp-cli and the protected-storage
// unlock; while it hung, the bar's pressed states and the «…» menu (tools-state waits for it) never updated, so every
// tool looked dead (owner report 2026-12-16).
const STATUS_WAIT=2500;
const settleWithin=(value,ms,fallback=null)=>{let timer;return Promise.race([Promise.resolve(value).catch(()=>fallback),new Promise(resolve=>{timer=setTimeout(()=>resolve(fallback),ms);timer.unref?.()})]).finally(()=>clearTimeout(timer))};
// The encrypted connection's answers that mean «set it up first»: the main toolbar opens Settings › VPN for them.
const VPN_SETUP=new Set(['setup-required','registration-required','engine-missing','unverified']);
// The floating browser keeps its own history (store.floatingHistory), apart from the main browser's.
const HISTORY_LIMIT=500;
function createFloatingFeature({services,getStore,storeWriter,BrowserWindow,WebContentsView,screen,session,
 getBrowserVpn,getAdblock,setupDownloads,events,controls={invoke:()=>false},downloadList=()=>[],downloadDrag=()=>false,notifyAll=()=>{},getVideoSkipService=()=>null,getSiteIconService=()=>null,sessionFetch,
 Menu,clipboard,nativeText=key=>key,userAgent='',persistSoon=()=>{},onContentsDisposed=()=>{},siteDark=()=>null,externalLinks=null,openTab=()=>false,getToolbarItems=()=>null,getTabPreferences=()=>({}),onToolbarItemsChange=()=>()=>{},getCorners=()=>'soft',
 pageTools={readerable:async()=>false,translateOffer:async()=>null,isTranslated:()=>false,translate:async()=>false,readerDocument:async()=>null,zoom:()=>1,zoomLevel:()=>1,applyZoom:()=>{}},openMain=()=>false,
 dialog=null,securityPage=()=>null,accountSession=()=>null,reducedMotion=()=>false}){
 const busy=new Set();let epoch=0,exclusions=JSON.stringify(getStore().adBlockAllowedSites||[]);
 const controllers=new Set(),visits=new WeakMap(),pageInfo=new WeakMap(),menus=new Map();
 // The address field's indicators for a controller's page (main.js pageTools: reader mode's article check, the
 // translation offer): worked out once per loaded address, in the background, and read by the next status poll.
 function indicators(c){
  const wc=c.contents()[0],url=wc&&!wc.isDestroyed()?wc.getURL():'',web=/^https?:\/\//i.test(url);
  // The reader view (a data: page in the floating window) reads as its article: secure as the article, reader pressed.
  const read=c.readerState?.();if(read?.active)return{secure:read.url.startsWith('https:'),readerable:true,reader:true,translate:false,translated:false};
  if(!web)return{secure:null,readerable:false,translate:false,translated:false};
  let info=pageInfo.get(c);
  if((!info||info.url!==url)&&c.state().phase!=='loading'&&!wc.isLoading()){
   info={url,readerable:false,offer:false};pageInfo.set(c,info);const mine=info;
   void Promise.all([pageTools.readerable(wc),pageTools.translateOffer(wc)]).then(([readerable,offer])=>{if(pageInfo.get(c)===mine){mine.readerable=readerable===true;mine.offer=!!offer}}).catch(()=>{});
  }
  const translated=!!pageTools.isTranslated(wc);
  return{secure:url.startsWith('https:'),readerable:!!(info&&info.url===url&&info.readerable),reader:false,translate:translated||!!(info&&info.url===url&&info.offer),translated};
 }
 const surfaces=createFloatingSurfaces({BrowserWindow,screen,getCorners,reducedMotion});
 const panels=createFloatingPanels({getStore,storeWriter,controls,pageTools});
 // The floating page as a one-tab profile for the main browser's own handlers (block report, site permissions, site
 // data, video skip, screenshots), one per controller so a capture's pending state stays with its page.
 const standIns=new WeakMap();
 function standIn(c){
  const p=c.profile(),wc=c.contents()[0];if(!p||!wc||wc.isDestroyed())return null;
  let s=standIns.get(c);if(!s){s={private:false,floating:true,activeId:'floating',tabs:[]};standIns.set(c,s)}
  s.win=p.win;s.networkSession=session.defaultSession;s.tabs=[{id:'floating',url:c.pageURL(),view:{webContents:wc}}];return s;
 }
 const alive=win=>win&&!win.isDestroyed();
 const allContents=()=>[...controllers].flatMap(c=>c.contents());
 const allowed=url=>BLOCK_REPORT.siteAllowed(getStore().adBlockAllowedSites,url);
 function invalidate(){epoch++}
 function closeChild(c){if(controllers.delete(c)){const id=c.profile()?.win.id;if(id)surfaces.close(undefined,id);c.stop();invalidate()}}
 // The opener's name a card remembers (a button's data-action, or «more»), checked against the bar's own buttons.
 // A site's icon as the main strip shows it: the PNG the site icon service keeps per host (data: only), else none.
 function siteIcon(url){let host='';try{host=new URL(url).hostname}catch{return ''}const icon=getStore().siteIcons?.[host];return typeof icon==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(icon)&&icon.length<450000?icon:''}
 function makeController(primary,initialPosition=null){
  const c=createFloatingBrowser({BrowserWindow,WebContentsView,screen,session,getStore,getToolbarItems,getTabPreferences,getCorners,userAgent,initialPosition,siteDark,externalLinks,openTab,dialog,nativeText,securityPage,
   readerDocument:wc=>pageTools.readerDocument?.(wc)??null,
   // The tabs' popup switch: blocking is on while the ad blocker is on and the site is not excluded from it.
   popupBlocking:source=>getStore().adBlockEnabled!==false&&getAdblock()?.status().enabled===true&&!allowed(source),
   // The main session is prepared here; an account's session was prepared once by main.js (accountSession).
   prepareSession:async ses=>{if(ses!==session.defaultSession)return;setupDownloads(ses);getAdblock()?.attach(ses);await getBrowserVpn()?.applySession(ses)},
   prepareContents:wc=>getBrowserVpn()?.applyContents(wc),warn:code=>console.warn('Floating browser:',code),
   onAction:name=>action(name,undefined,{floatingControllerId:c.profile()?.win.id}),
   // Audit #9: an OS close of the bar (Alt+F4, the taskbar, a shutdown) closes the floating windows for now but leaves the
   // feature on in Settings; only the bar's own × (action 'close') turns it off.
   onClose:()=>{if(primary)void services.stop('kinan.floating');else closeChild(c)},
   onClosed:()=>{controllers.delete(c);invalidate();if(primary)void services.stop('kinan.floating')},
   onZoom:step=>pageTools.zoom?.(step),
   onPage:wc=>{
    wc.on('dom-ready',()=>pageTools.applyZoom?.(wc));
    wc.on('did-finish-load',()=>{configureVideo();configureBlocking();pageTools.applyZoom?.(wc)});
    configureVideo();configureBlocking();pageTools.applyZoom?.(wc);
   },
   onPageDisposed:wc=>{getVideoSkipService()?.disposeContents(wc.id);visits.delete(wc);onContentsDisposed(wc.id)},
   onVisit:(wc,url,titleOnly)=>{
    if(!webAddress(url)||!/^https?:\/\//i.test(url))return;
    const store=getStore();if(!Array.isArray(store.floatingHistory))store.floatingHistory=[];
    if(titleOnly){if(HISTORY.updateVisit(store.floatingHistory,visits.get(wc),url,wc.getTitle()))persistSoon();return}
    const visit=HISTORY.makeVisit(url,wc.getTitle());
    store.floatingHistory.unshift(visit);if(store.floatingHistory.length>HISTORY_LIMIT)store.floatingHistory.length=HISTORY_LIMIT;
    visits.set(wc,visit);persistSoon();
   },
   onFavicon:(wc,urls)=>{const icon=urls.find(u=>typeof u==='string'&&/^https:\/\//i.test(u));if(icon&&getSiteIconService())void getSiteIconService().remember(wc.getURL(),icon,(url,options)=>sessionFetch(wc.session||session.defaultSession,url,{...options,credentials:'omit'})).then(()=>c.publish()).catch(()=>{})},
   popupBlocked:(url,source)=>!allowed(source)&&getStore().adBlockEnabled!==false&&getAdblock()?.status().enabled===true&&adWindow(url,source),
   popupNavigationBlocked:(url,source)=>!allowed(source)&&getStore().adBlockEnabled!==false&&getAdblock()?.status().enabled===true&&adWindow(url,source),
   onContextMenu:(wc,params,view)=>showFloatingContextMenu({Menu,clipboard,nativeText,wc,params,navigate:c.navigate,
    showMenu:items=>showMenu(c,items,{x:view.x+params.x},view.y+params.y),openTab:(url,options)=>options?.private?openTab(url,options):c.tabAction('tab-new-url',{url,background:true})}),
   // Floating tabs: the main browser's accounts and their sessions; the tabs are kept in store.floatingTabs.
   getAccounts:()=>ACCOUNTS.normalizeAccounts(getStore().accounts),accountSession,siteIcon,
   savedTabs:()=>primary?getStore().floatingTabs:null,
   saveTabs:value=>{if(!primary)return;getStore().floatingTabs=value;persistSoon()}
  });return c;
 }
 const controller=makeController(true);controllers.add(controller);
 function target(source){return source?.floatingControllerId?[...controllers].find(c=>c.profile()?.win.id===source.floatingControllerId):controller}
 function configureVideo(){
  const settings=services.has('kinan.video-skip')?services.getSettings('kinan.video-skip'):null;
  for(const wc of allContents())wc.send('kinan:video-skip-config',{settings,language:getStore().language});
 }
 function configureBlocking(){
  const engine=getAdblock();
  for(const wc of allContents()){
   const enabled=getStore().adBlockEnabled!==false&&engine?.status().enabled===true&&!allowed(wc.getURL());
   wc.send('kinan:page-adblock-state',{enabled,css:enabled?engine?.cosmetics?.(wc.getURL())||'':''});
  }
 }
 // A window to a known ad: the hosts lists plus the filter lists' popup-only ($popup) rules (ad-blocker.js).
 function adWindow(url,source){const engine=getAdblock();try{return typeof engine?.isPopupBlocked==='function'?engine.isPopupBlocked(url,source)===true:engine?.isBlocked?.(url)===true}catch{return false}}
 function pageOwner(wc){
  const c=[...controllers].find(c=>c.contents().includes(wc)),p=c?.profile();if(!p||wc.isDestroyed())return null;
  // Gesture state belongs to the controller; accessors keep the page-channel contract unchanged.
  const tab={id:wc.id,url:wc.getURL(),view:{webContents:wc}};
  Object.defineProperty(tab,'controlClickAt',{get:()=>c.gesture(wc).controlClickAt,set:()=>{c.controlClick(undefined,wc)}});
  Object.defineProperty(tab,'controlClick',{get:()=>c.gesture(wc).controlClick,set:value=>{c.controlClick(value||null,wc)}});
  Object.defineProperty(tab,'popupIntent',{set:value=>{if(value?.url)c.linkIntent(value.url,wc)}});
  return{p,tab,floatingZoom:step=>{
   if(c.tabOf(wc)===c.state().activeId)pageTools.zoom?.(step);
  }};
 }
 // Quick Peek's place in the floating window: Alt+click / long press on a link opens it in a new floating tab beside the
 // page (the page stays), instead of a card over a tab. Only a floating page may ask, for a web address.
 function peek(wc,url){
  const owner=[...controllers].find(c=>c.contents().includes(wc));
  return !!owner&&!!webAddress(url)&&/^https?:\/\//i.test(url)&&owner.peek(wc,url);
 }
 function externalFromPermission(wc,details){for(const c of controllers)if(c.externalFromPermission(wc,details))return true;return false}
 function stop(){surfaces.dispose();const closing=[...controllers];controllers.clear();for(const c of closing)c.stop();controllers.add(controller);invalidate()}
 async function toggle(enabled){
  if(enabled===undefined)return getStore().floatingBrowserEnabled===true;
  if(typeof enabled!=='boolean')return false;
  return(await services.updateSettings('kinan.floating',{enabled})).ok;
 }
 // open(): the menu item, its shortcut (Alt+W) and the jump list entry always bring the floating browser up: the feature is
 // switched on first when it is off (turning it off stays in Settings), then the bar is shown with its address
 // field focused.
 async function open(){
  const result=getStore().floatingBrowserEnabled===true?await services.start('kinan.floating'):await services.updateSettings('kinan.floating',{enabled:true});
  if(result?.ok===false||!controller.profile())return false;
  controller.focusAddress();return true;
 }
 // Audit #4: the services' state (ad blocker, encrypted connection, video skip) is read once for every bar and kept for
 // SERVICE_TTL ms (a service change clears it at once: invalidate). On Windows the encrypted-connection status runs
 // sc.exe per WireGuard profile and warp-cli, so one shared read replaces one read per bar every 3 s. The bar itself
 // only polls while its page is shown (floating-bar.js).
 const SERVICE_TTL=10000;let serviceRead={epoch:-1,at:0,value:null,pending:null};
 function serviceStatus(p){
  const stamp=epoch,now=Date.now();
  if(serviceRead.epoch===stamp){if(serviceRead.pending)return serviceRead.pending;if(serviceRead.value&&now-serviceRead.at<SERVICE_TTL)return Promise.resolve(serviceRead.value)}
  const entry={epoch:stamp,at:0,value:null,pending:null};serviceRead=entry;
  entry.pending=Promise.all([controls.invoke('adblock-status',p),controls.invoke('encrypted-status',p),controls.invoke('video-skip-settings',p)].map(value=>settleWithin(value,STATUS_WAIT)))
   .then(([adblock,vpn,video])=>{entry.value={adblock,vpn,video};entry.at=Date.now();return entry.value}).finally(()=>{entry.pending=null});
  return entry.pending;
 }
 async function status(c){
  const next=JSON.stringify(getStore().adBlockAllowedSites||[]);if(next!==exclusions){exclusions=next;configureBlocking();invalidate()}
  c.publish();const p=c.profile();if(!p)return null;
  let svc=null;for(let tries=0;tries<2&&!svc;tries++){const stamp=epoch;svc=await serviceStatus(p);if(stamp!==epoch)svc=null}
  const url=c.pageURL();if(!c.profile()||!svc)return null;
  return{...svc,bookmarked:!!url&&(getStore().bookmarks||[]).some(b=>b.url===url),page:indicators(c)};
 }
 // A main-window page (a private window, Settings or one of its sections): the floating page steps out of the way (the
 // floating windows stay on top of every other window, so the main window opened behind them and the tool looked dead).
 function mainPage(c,what){const ok=openMain(what)===true;if(ok&&c.state().expanded)c.collapse();return ok}
 // A tool's glass card, under the button that opened it (anchor: its x and width in the bar), or under «…» for a tool
 // run from that menu.
 async function openPanel(c,kind,anchor){
  const win=c.profile().win,b=win.getBounds(),r=anchor||{},num=v=>Number.isFinite(Number(v))?Math.round(Number(v)):0;
  const follow={bar:win,page:c.panelPage(),anchorOf};
  const anchorAction=kind==='tools'?'more':kind;
  const box=anchor?{x:b.x+num(r.x),y:b.y,width:Math.max(1,num(r.width)),height:b.height}:await anchorOf({owner:win.id,anchorAction,follow},0);
  if(!box||!alive(win))return false;
  for(const other of [...PANEL_KINDS,'downloads','history','tools'])if(other!==kind)surfaces.close(other,win.id);
  return surfaces.show(kind,win.id,box,{follow,rtl:getStore().language!=='en',anchorAction});
 }
 // ---- floating tabs: menus and hover card ----
 // What the bar's tab row may ask directly; everything else is reached through the menus below.
 const BAR_TAB_ACTIONS=new Set(['tab-new','tab-activate','tab-close','tab-next','tab-previous','tab-index','tab-mute','group-toggle','split-end']);
 const cards=new Map();

 // A tab's menu, the main window's tab menu (ui/features/tab-context-menu.js) as far as the floating window supports it.
 function tabMenu(c,id,point){
  const st=c.state(),t=st.tabs.find(x=>x.id===id);if(!t)return false;
  const run=(name,data={})=>()=>{void c.tabAction(name,{id,...data})},item=(key,click,extra={})=>({label:nativeText(key),click,...extra});
  const ids=new Set(Array.isArray(point?.selected)?point.selected:[]);
  const picked=st.tabs.filter(x=>ids.has(x.id));
  if(ids.has(id)&&picked.length>1){
   const batch=(name,data={},filter=()=>true)=>async()=>{
    for(const x of picked.filter(filter))await c.tabAction(name,{id:x.id,...data});
   };
   const free=x=>!x.pinned,pinned=picked.every(x=>x.pinned),muted=picked.every(x=>x.muted);
   const group=async()=>{
    const [first,...rest]=picked.filter(free);if(!first)return;
    const groupId=await c.tabAction('tab-group-new',{id:first.id});
    if(groupId)for(const x of rest)await c.tabAction('tab-group-add',{id:x.id,groupId});
   };
   return showMenu(c,[
    {label:nativeText('tabsSelected').replace('{n}',picked.length),enabled:false},
    {label:nativeText('tabGroups'),enabled:!pinned,submenu:[item('tabGroupNew',group),
     ...st.groups.map(g=>({label:g.name||nativeText('tabDefaultGroup'),click:batch('tab-group-add',{groupId:g.id},free)}))]},
    item('tabsUngroupSelected',batch('tab-group-remove'),{enabled:picked.some(x=>x.groupId)}),
    item(pinned?'tabsUnpinSelected':'tabsPinSelected',batch('tab-pin',{},x=>!!x.pinned===pinned)),
    item(muted?'tabsUnmuteSelected':'tabsMuteSelected',batch('tab-mute',{muted:!muted})),
    item('tabsDuplicateSelected',batch('tab-duplicate')),item('tabsReloadSelected',batch('tab-reload')),
    {type:'separator'},item('tabsCloseSelected',batch('tab-close'))],point);
  }
  const inSplit=!!st.split?.ids.includes(id),items=[item('tabNewBeside',()=>{void c.tabAction('tab-new',{after:id})}),{type:'separator'},
   item('tabReload',run('tab-reload')),item('tabDuplicate',run('tab-duplicate')),item(t.pinned?'tabUnpin':'tabPin',run('tab-pin')),
   item(t.muted?'tabUnmute':'tabMute',run('tab-mute',{muted:!t.muted})),{type:'separator'}];
  if(!t.pinned){
   if(t.groupId)items.push(item('tabGroupRemove',run('tab-group-remove')));
   else{items.push(item('tabGroupNew',run('tab-group-new')));
    const others=st.groups;if(others.length)items.push({label:nativeText('tabGroups'),submenu:others.map(g=>({label:g.name||nativeText('tabDefaultGroup'),click:run('tab-group-add',{groupId:g.id})}))})}
   items.push(inSplit?item('kxSplitSeparate',()=>{void c.tabAction('split-end')}):item('kxSplitTab',()=>{void c.tabAction('tab-split',id===st.activeId?{id}:{id:st.activeId,with:id})},{enabled:st.tabs.filter(x=>!x.pinned).length>1}));
  }
  if(st.accounts.length&&/^https?:/i.test(t.url)){
   const targets=[...(t.accountId?[{id:'main',name:nativeText('accountsMain')}]:[]),...st.accounts.filter(a=>a.id!==t.accountId)];
   items.push({label:nativeText('ctxOpenPageAccount'),submenu:targets.map(a=>({label:a.name,click:run('tab-account',{accountId:a.id})}))});
  }
  items.push({type:'separator'},item('closeTab',run('tab-close')),item('tabCloseOthers',run('tab-close-others'),{enabled:st.tabs.length>1}),item('tabCloseAfter',run('tab-close-right'),{enabled:st.tabs.findIndex(x=>x.id===id)<st.tabs.length-1}));
  return showMenu(c,items,point);
 }
 function showMenu(c,items,point={},pageY=null){
  // Only labels and indices cross IPC. Each menu owns its original command closures.
  const commands=[];
  function rows(list){
   return list.map(item=>{
    if(item.type==='separator')return {separator:true};
    const row={label:(item.checked?'✓ ':'')+item.label,disabled:item.enabled===false};
    if(item.submenu)return {...row,children:rows(item.submenu)};
    if(!row.disabled)row.index=commands.push(item.click)-1;
    return row;
   });
  }
  const win=c.profile().win,b=win.getBounds(),rtl=getStore().language!=='en';
  const coord=(v,max)=>Number.isFinite(v)?Math.max(0,Math.min(max-1,Math.round(v))):0;
  const anchor={x:b.x+coord(point?.x,b.width),y:b.y,width:1,height:b.height};
  surfaces.close('tabmenu',win.id);
  return surfaces.show('tabmenu',win.id,anchor,{follow:{bar:win,page:c.panelPage(),pageY},rtl,menu:{commands,state:{rtl,rows:rows(items)}}});
 }
 const GROUP_COLOR_IDS=['grey','blue','red','yellow','green','pink','purple','cyan','orange'];
 function groupMenu(c,groupId,point){
  const g=c.state().groups.find(x=>x.id===groupId);if(!g)return false;const run=(name,data={})=>()=>{void c.tabAction(name,{groupId,...data})};
  return showMenu(c,[{label:nativeText(g.collapsed?'tabGroupExpand':'tabGroupCollapse'),click:run('group-toggle')},
   {label:nativeText('tabGroupColor'),submenu:GROUP_COLOR_IDS.map(color=>({label:nativeText('tabColor_'+color),type:'radio',checked:g.color===color,click:run('group-color',{color})}))},
   {type:'separator'},{label:nativeText('tabUngroupAll'),click:run('group-ungroup')},{label:nativeText('tabCloseGroup'),click:run('group-close')}],point);
 }
 // The strip's chevron (the main window's tab search button): every tab, the current one checked.
 function tabList(c,point){
  const st=c.state();if(!st.tabs.length)return false;
  return showMenu(c,st.tabs.map(t=>({label:String(t.title||t.url||nativeText('newTab')).slice(0,80),type:'radio',checked:t.id===st.activeId,click:()=>{void c.tabAction('tab-activate',{id:t.id})}})),point);
 }
 // A right-click on «+»: a new tab in one of the accounts (as the main window's new-tab menu).
 function newTabMenu(c,point){
  const accounts=c.state().accounts;if(!accounts.length)return false;
  return showMenu(c,[{label:nativeText('accountMenuNewTab'),submenu:accounts.map(a=>({label:a.name,click:()=>{void c.tabAction('tab-new',{accountId:a.id})}}))}],point);
 }
 // The hover card (the main window's tab preview, ui/app-tab-preview.js): shown under the tab after the main strip's
 // rest time, only while Settings › Appearance «Tab preview on hover» is on, in a card window that never takes focus.
 function tabCard(c,own,data){
  const st=c.state(),id=Number(data?.id),t=st.tabs.find(x=>x.id===id),r=data?.anchor||{},num=v=>Number.isFinite(Number(v))?Math.round(Number(v)):0;
  if(!st.tabPrefs.hoverPreview||!t||(id===st.activeId&&!st.split?.ids.includes(id)))return false;
  const win=c.profile().win,b=win.getBounds();cards.set(own,{id});
  return surfaces.show('tabcard',own,{x:b.x+num(r.x),y:b.y,width:Math.max(1,num(r.width)),height:Math.max(1,num(r.bottom))},{rtl:getStore().language!=='en',passive:true,follow:{bar:win,page:c.panelPage()}}).then(ok=>{if(ok)surfaces.contents('tabcard',own)?.send('floating:state',{locale:getStore().language==='en'?'en':'ar',card:id});return ok});
 }
 function cardState(c,own){
  const card=cards.get(own),st=c.state(),info=card?c.tabInfo(card.id):null;if(!info)return null;
  const group=st.groups.find(g=>g.id===info.groupId),account=st.accounts.find(a=>a.id===info.accountId);
  return{language:getStore().language,tab:{...info,shot:st.tabPrefs.images?info.shot:''},group:group?{name:group.name||nativeText('tabDefaultGroup'),color:group.color}:null,account:account?{name:account.name,color:account.color}:null};
 }
 async function toggleVpn(c){
  const result=await controls.invoke('encrypted-toggle',c.profile());
  invalidate();
  if(result===true||result?.ok===true)return true;
  if(result?.error==='cancelled'||result?.error==='busy')return false;
  // As the main toolbar does: a connection that needs its setup (or its terms) opens Settings › VPN.
  if(VPN_SETUP.has(result?.error)){c.toast('encryptedConnectionInstall');return mainPage(c,'settings:vpn')}
  c.toast(result?.error==='other-provider-active'?'kxBrowserVpnOtherActive':result?.error==='browser-unreachable'?'kxWarpBrowserFailed':'kxWarpFailure');
  return false;
 }
 function visibleFloatingHistory(){
  const store=getStore();
  return RETENTION.keep(store.floatingHistory,store.historyRetention);
 }
 async function action(name,data,source){
  const kind=source?.floatingSurface;
  if(kind&&!PANEL_ACTIONS[kind]?.has(name))return false;
  if(name==='surface-fit')return !!kind&&surfaces.fit(kind,Number(data?.height),source?.floatingControllerId);
  const c=target(source);if(!c||!c.profile())return false;
  const own=c.profile().win.id;
  if(kind==='tabmenu'){
   const entry=surfaces.entries().find(e=>e.kind===kind&&e.owner===own&&e.win.id===source.menuWindow);
   if(!entry)return false;
   if(name==='tabmenu-state')return entry.menu.state;
   const run=Number.isInteger(data?.index)&&entry.menu.commands[data.index];
   if(name==='tabmenu-select'&&typeof run!=='function')return false;
   surfaces.close(kind,own);
   if(name==='tabmenu-select')run();
   else c.profile()?.win.focus();
   return true;
  }
  if(name==='panel-close')return !!kind&&surfaces.close(kind,own);
  // A tool card's own actions (floating-panels.js), on its controller's page.
  if(kind&&PANEL_KINDS.includes(kind))return panels.run(kind,name,data,{c,standIn:standIn(c),close:()=>surfaces.close(kind,own),openMain:what=>mainPage(c,what),after:()=>{invalidate();configureBlocking();c.publish()},text:key=>nativeText(key)});
  if(['home','back','forward','reload','collapse','fullscreen'].includes(name))return c.action(name);
  if(name==='status')return status(c);
  // Floating tabs (2026-12-16): the tab row's presses (floating-tabs.js), its native menus and the tab hover card.
  if(kind==='tabcard'&&name==='tabcard-state')return cardState(c,own);
  if(BAR_TAB_ACTIONS.has(name)){if(!kind)surfaces.close('tabcard',own);return c.tabAction(name,data&&typeof data==='object'?data:{})}
  if(name==='tab-menu')return tabMenu(c,Number(data?.id),data);
  if(name==='group-menu')return groupMenu(c,String(data?.groupId||''),data);
  if(name==='tab-list')return tabList(c,data);
  if(name==='new-tab-menu')return newTabMenu(c,data);
  if(name==='tab-card')return tabCard(c,own,data);
  if(name==='tab-card-hide'){cards.delete(own);return surfaces.close('tabcard',own)}
  if(name==='history'||name==='downloads')return openPanel(c,name,data?.anchor);
  if(name==='downloads-close'||name==='history-close')return surfaces.close(name.split('-')[0],own);
  if(name==='downloads-state')return{language:getStore().language,items:downloadList({private:false,networkSession:session.defaultSession})};
  if(name==='history-state'){
   const q=String(data?.query||'').trim().toLocaleLowerCase().slice(0,120);
   const items=visibleFloatingHistory().filter(h=>/^https?:\/\//i.test(h.url)&&(!q||String(h.title+' '+h.url).toLocaleLowerCase().includes(q))).slice(0,150).map(h=>{
    let icon='';try{icon=getStore().siteIcons?.[new URL(h.url).hostname]||''}catch{}
    return{url:h.url,title:HISTORY.titleFor(h.url,h.title),at:h.at,icon:typeof icon==='string'&&/^data:image\/png;base64,/.test(icon)&&icon.length<450000?icon:''};
   });
   const duration=RETENTION.MS[RETENTION.normalize(getStore().historyRetention)];
   const expiresAt=duration&&items.length?Math.min(...items.map(h=>Number(h.at)))+duration+1:0;
   return{language:getStore().language,items,expiresAt};
  }
  if(name==='history-open'){
   if(typeof data?.url!=='string'||!visibleFloatingHistory().some(h=>h.url===data.url)||!webAddress(data.url))return false;
   surfaces.close('history',own);return c.navigate(data.url);
  }
  if(name==='history-clear'){
   const result=storeWriter.update({source:'kinan.floating',apply:s=>{s.floatingHistory=[]}});
   return result?.ok===true;
  }
  // Drag-out asks from the floating downloads window only, and the drag starts from that window (the main lists' rules).
  if(name==='download-drag'){if(kind!=='downloads')return false;const wc=surfaces.contents('downloads',own);return !!wc&&downloadDrag(wc,typeof data?.id==='string'?data.id:'')===true}
  if(['download-control','download-open-file','download-open','downloads-folder','download-retry'].includes(name)){
   if(name==='download-control')return controls.invoke(name,c.profile(),String(data?.id||''),data?.action);
   return controls.invoke(name,c.profile(),typeof data?.id==='string'?data.id:'');
  }
  if(name==='close'){if(c===controller)return toggle(false);closeChild(c);return true}
  // The main toolbar's icons that do not fit the bar sit in a small glass menu under its «…» button (floating-tools.html).
  if(name==='tools-menu'){
   const ids=Array.isArray(data?.ids)?data.ids.filter(id=>TOOL_IDS.has(id)).slice(0,20):[],win=c.profile().win,r=data?.anchor||{};
   if(!ids.length)return false;menus.set(win.id,{ids,anchor:{x:r.x,width:r.width,action:'more'}});
   return openPanel(c,'tools',r);
  }
  if(name==='tools-state'){const ids=menus.get(c.profile().win.id)?.ids||[],st=await settleWithin(status(c),STATUS_WAIT);
   return{language:getStore().language,items:ids.map(id=>({id,pressed:id==='vpn'?st?.vpn?.status==='connected'&&st?.vpn?.verified===true:id==='adblock'?st?.adblock?.enabled===true:id==='video-skip'?st?.video?.enabled===true:false}))}}
  if(name==='tools-close')return surfaces.close('tools',own);
  if(name==='tool-run'){const id=String(data?.id||''),menu=menus.get(c.profile().win.id);if(!menu?.ids.includes(id))return false;surfaces.close('tools',own);return action(id,{anchor:menu.anchor},{...source,floatingSurface:undefined})}
  // The bar's tools, as the main toolbar works them: the ad blocker, video skip and screenshot open their card (the
  // block report, the SponsorBlock switch, the capture choices), bookmarks drops its list, the site button its settings.
  if(PANEL_KINDS.includes(name)){
   if(name==='site'&&!/^https?:\/\//i.test(c.pageURL()))return false;
   return openPanel(c,name,data?.anchor);
  }
  // Private window and Settings are main-window pages (there is no private or settings page inside the floating window).
  if(name==='private'||name==='settings')return mainPage(c,name);
  // Reader view toggles inside the floating window (not a main-window tab any more).
  if(name==='reader'){const ok=await c.toggleReader();invalidate();if(ok===false)c.toast('readerNotArticle');return ok!==false}
  if(name==='translate'){const wc=c.contents()[0];if(!wc)return false;const ok=await pageTools.translate(wc);invalidate();return ok===true}
  if(!['vpn','bookmark'].includes(name)||busy.has(name))return false;
  // Each tool waits only for itself: a VPN connecting for seconds no longer refuses the star (one shared lock did).
  busy.add(name);try{
   if(name==='vpn')return await toggleVpn(c);
   // The star in the address field adds the page, or removes it when it is already saved (as the main browser's star).
   const url=c.pageURL();if(!url||!/^https?:\/\//i.test(url))return false;
   const wc=c.contents()[0],saved=(getStore().bookmarks||[]).some(b=>b.url===url);
   const result=storeWriter.update({source:'kinan.floating',apply:s=>{if(!Array.isArray(s.bookmarks))s.bookmarks=[];
    if(saved)s.bookmarks=s.bookmarks.filter(b=>b.url!==url);else s.bookmarks.unshift({url,title:String(wc?.getTitle()||url).slice(0,90),folderId:null,addedAt:Date.now()})},notify:notifyAll}).ok;
   invalidate();return result===true;
  }finally{busy.delete(name)}
 }
 const disposeService=events.on('service.state-changed',({id})=>{if(['kinan.adblock','kinan.video-skip','kinan.vpn'].includes(id))invalidate();if(id==='kinan.adblock')configureBlocking()});
 // The floating windows follow the main browser's language and direction live: the bar re-reads its state, and an open
 // panel is told (floating:state) and moves to the bar's reading start for the new direction.
 const barOf=id=>{for(const c of controllers){const w=c.profile()?.win;if(alive(w)&&w.id===id)return w}return null};
 // Where the button that opened a card is in its bar now (after the bar has redrawn in the new direction): the card goes
 // back under it, falling back to the overflow button when the tool is hidden.
 async function anchorOf(entry,delay=120){
  const win=barOf(entry.owner);if(!win)return null;const b=win.getBounds();if(!entry.anchorAction)return b;
  const sel=entry.anchorAction==='more'?'.tools .more':'[data-action="'+entry.anchorAction+'"]';
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  if(!alive(win))return null;
  const r=await win.webContents.executeJavaScript('(()=>{let n=document.querySelector('+JSON.stringify(sel)+');if((!n||!n.getClientRects().length)&&'+!!entry.follow+')n=document.querySelector(".tools .more");if(!n||!n.getClientRects().length)return null;const r=n.getBoundingClientRect();return{x:Math.round(r.left),width:Math.round(r.width)}})()',true).catch(()=>null);
  const now=alive(win)?win.getBounds():b;return r?{x:now.x+r.x,y:now.y,width:Math.max(1,r.width),height:now.height}:now;
 }
 const disposeLanguage=events.on('language.changed',()=>{for(const c of controllers)c.publish();void surfaces.relocale(getStore().language==='en'?'en':'ar',anchorOf);configureVideo()});
 // The main toolbar's add-on tools reach the bar the same way when the user changes them (main.js says when), so it shows the same ones.
 // The same signal carries the corner setting (Customize › Corners): the bars, the page windows and the open cards
 // redraw their corners at once, no restart.
 const disposeToolbar=onToolbarItemsChange(()=>{for(const c of controllers)c.restyle();surfaces.restyle()});
 registerFloatingBrowser(services,{
  getSettings:()=>({enabled:getStore().floatingBrowserEnabled===true}),
  updateSettings:patch=>typeof patch?.enabled==='boolean'?storeWriter.update({source:'kinan.floating',apply:s=>{s.floatingBrowserEnabled=patch.enabled}}):false,
  start:()=>{controllers.add(controller);return controller.start()},stop,dispose:()=>{disposeLanguage();disposeToolbar();disposeService();stop()},reset:()=>({ok:false,error:'unsupported'})
 });
 function senderProfile(name,event){
  if(!CHANNELS.has(name))return null;
  for(const c of controllers)if(c.ownsSender(event))return{private:false,floating:true,floatingControllerId:c.profile().win.id};
  const panel=name==='floating-action'?surfaces.sender(event):null;
  return panel?{private:false,floating:true,...(panel.kind==='tabmenu'?{menuWindow:panel.win.id}:{}),floatingSurface:panel.kind,floatingControllerId:panel.owner}:null;
 }
 return{start:()=>services.start('kinan.floating'),toggle,open,navigate:(value,source)=>target(source)?.navigate(value)||false,action,collapse:source=>target(source)?.collapse()||false,state:controller.state,hasIndependentWindows:()=>[...controllers].some(c=>alive(c.profile()?.win)),contents:allContents,pageOwner,peek,externalFromPermission,configureVideo,configureBlocking,senderProfile,
  securityBack:wc=>{for(const c of controllers)if(c.securityBack(wc))return true;return false}};
}
function floatingSender(feature,name,event){return feature?.senderProfile(name,event)||null}
module.exports={createFloatingFeature,floatingSender};
