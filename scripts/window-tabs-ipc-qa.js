'use strict';
// Behaviour of the window and tab IPC module on its own (moved out of main.js): the tab commands (activate, order, pin,
// duplicate, close others/after, move to a window, groups), navigation and history, zoom/print/find, layout and the
// window controls, with unknown tabs and bad values refused.
const assert=require('node:assert/strict');
const {registerWindowTabsIpc}=require('../electron/window-tabs-ipc.js');
(async()=>{
 const channels={},events=[],store={newTabMode:'google'};let nextId=100,created;
 const {EventEmitter}=require('node:events');
 const tab=(id,extra={})=>({id,url:'https://t'+id+'.example',groupId:null,pinned:false,...extra});
 const p={private:false,tabs:[tab(1),tab(2),tab(3,{accountId:'acc'}),tab(4)],groups:[],activeId:1,win:{isMaximized:()=>false,isFullScreen:()=>false,maximize:()=>events.push('maximize'),unmaximize:()=>events.push('unmax'),minimize:()=>events.push('minimize'),close:()=>events.push('close'),setFullScreen:v=>events.push('fs:'+v),webContents:{isDestroyed:()=>false,focus:()=>events.push('focus'),setZoomFactor(){},getZoomFactor:()=>1}}};
 const {moveToWindow}=registerWindowTabsIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=fn},getStore:()=>store,searchHome:()=>'https://g.example/',HOME:'kinan://home',activateRelativeTab:(w,d)=>events.push('rel:'+d),
  closeTab:(w,id,record)=>{events.push('close:'+id+':'+record);w.tabs=w.tabs.filter(t=>t.id!==id)},createWindow:(priv,url,x,account)=>{
   events.push('window:'+priv+':'+url+':'+account);
   const win=Object.assign(new EventEmitter(),{webContents:new EventEmitter(),isDestroyed:()=>false});
   return created={win,groups:[],tabs:[tab(90,{url,accountId:account})]};
  },localPage:url=>String(url).startsWith('kinan:'),
  navigate:(w,id,u)=>events.push('nav:'+id+':'+u),newTab:(w,url,pin,account)=>{const id=nextId++;w.tabs.push(tab(id,{url,accountId:account}));return id},notify:()=>events.push('notify'),
  reloadWebsiteTab:(w,t)=>events.push('reload:'+t?.id),resizeView:()=>events.push('resize'),restoreClosedTab:()=>events.push('restore'),saveWebsitePage:(w,id)=>events.push('save:'+id),showTab:()=>events.push('show'),toggleHark:()=>'hark',updateGroup:(w,id,c)=>events.push('group:'+id)});
 const expected='new-window popup-allow-once split-view activate next-tab previous-tab close-tab restore-tab update-group reorder-tab reload-tab duplicate-tab pin-tab mute-tab close-tabs move-tab-window save-page group-tab group-tabs navigate home back forward reload stop-loading private ui-overlay pass-click hark-toggle hark-state sidebar-layout page-zoom page-zoom-step page-print page-find window-fullscreen window-exit-fullscreen window-minimize window-toggle-maximize window-close bounds'.split(' ');
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the same '+expected.length+' channels as before the move (native print still uses its shortcut command)');
 // Allow once (fix/browsing-weaknesses): what the blocker refused on the tab opens now, windows as tabs and a
 // refused redirect in the tab itself; the record goes; nothing for a tab without one.
 {const before=p.tabs.length;p.tabs[1].blocked={count:3,items:[{kind:'popup',url:'https://ad.example/a'},{kind:'redirect',url:'https://x.example/r'},{kind:'popup',url:'javascript:alert(1)'}]};
  events.length=0;assert.equal(channels['popup-allow-once'](p,2),true);assert.equal(p.tabs.length,before+1,'one window opens (only web addresses)');
  assert.equal(p.tabs.at(-1).url,'https://ad.example/a');assert(events.includes('nav:2:https://x.example/r'),'the redirect goes in its own tab');
  assert.equal(p.tabs[1].blocked,null);assert.equal(channels['popup-allow-once'](p,2),false,'nothing left to allow');
  p.tabs=p.tabs.slice(0,before)}
 // Split view (2026-11-13): the current tab beside another website tab; the most recent one when none is named.
 p.tabs[1].lastActiveAt=5;p.tabs[3].lastActiveAt=9;
 assert.deepEqual(channels['split-view'](p,'toggle',null,true),{ok:true,on:true});
 assert.deepEqual(p.split,{ids:[1,4],rtl:true},'pairs the current tab with the website tab used last');assert.equal(p.activeId,1,'the current tab stays current');
 assert.deepEqual(channels['split-view'](p,'toggle'),{ok:true,on:false});assert.equal(p.split,null,'the same call ends it');
 assert.deepEqual(channels['split-view'](p,'open',2,false),{ok:true,on:true});assert.deepEqual(p.split.ids,[1,2],'the tab menu names the partner');
 channels['split-view'](p,'close');assert.equal(p.split,null);
 assert.equal(channels['split-view'](p,'explode').ok,false,'unknown actions are refused');
 // Review item 1: the pair is one merged tab, so the end tab follows the start tab; 'new' opens a new tab beside the
 // current one as newTabMode says (Google, or Home as one pane); swap, close a side, separate, both into a group.
 const order=()=>p.tabs.map(t=>t.id);
 assert.deepEqual(channels['split-view'](p,'open',4,true),{ok:true,on:true});assert.deepEqual(order().slice(0,2),[1,4],'the end tab moves right after the start tab');
 assert.deepEqual(channels['split-view'](p,'swap'),{ok:true,on:true});assert.deepEqual(p.split.ids,[4,1]);assert.deepEqual(order().slice(0,2),[4,1],'swapping keeps the pair together in the new order');
 channels['split-view'](p,'group');const pairGroup=p.tabs.find(t=>t.id===4).groupId;assert(pairGroup&&p.tabs.find(t=>t.id===1).groupId===pairGroup,'both tabs join one new group');
 for(const t of p.tabs)t.groupId=null;p.groups.length=0;
 assert.deepEqual(channels['split-view'](p,'close'),{ok:true,on:false});assert.equal(p.split,null);assert(p.tabs.some(t=>t.id===4)&&p.tabs.some(t=>t.id===1),'separating keeps both tabs');
 assert.equal(channels['split-view'](p,'swap').reason,'no-split');
 p.activeId=1;assert.deepEqual(channels['split-view'](p,'new',null,true),{ok:true,on:true});const fresh=p.split.ids[1];
 assert.equal(p.tabs.find(t=>t.id===fresh).url,'https://g.example/','Google opens in the new pane');assert.equal(order()[order().indexOf(1)+1],fresh);
 assert.deepEqual(channels['split-view'](p,'new'),{ok:true,on:false},'the toolbar button on a split ends it');
 store.newTabMode='kinan';channels['split-view'](p,'new',null,false);const homePane=p.tabs.find(t=>t.id===p.split.ids[1]);assert.equal(homePane.url,'kinan://home','Home opens in the new pane');
 p.activeId=homePane.id;channels['split-view'](p,'close');
 // Batch 3: from Home the toolbar opens two new-tab pages. KINAN Home: Home beside Home.
 assert.deepEqual(channels['split-view'](p,'new',null,true),{ok:true,on:true},'Home beside Home from Home');const homePair=p.split.ids.map(id=>p.tabs.find(t=>t.id===id).url);assert.deepEqual(homePair,['kinan://home','kinan://home']);
 const secondHome=p.split.ids[1];channels['split-view'](p,'close');channels['close-tab'](p,secondHome);p.activeId=homePane.id;
 // Google: the Home tab itself goes to Google and a second Google tab opens beside it.
 store.newTabMode='google';events.length=0;assert.deepEqual(channels['split-view'](p,'new',null,true),{ok:true,on:true});assert(events.includes('nav:'+homePane.id+':https://g.example/'),'the Home pane becomes the new-tab page');assert.equal(p.tabs.find(t=>t.id===p.split.ids[1]).url,'https://g.example/');
 const googlePane=p.split.ids[1];channels['split-view'](p,'close');channels['close-tab'](p,googlePane);store.newTabMode='kinan';p.activeId=homePane.id;
 p.activeId=1;channels['split-view'](p,'open',fresh,true);events.length=0;channels['split-view'](p,'close-end');assert.deepEqual(events.filter(e=>e.startsWith('close:')),['close:'+fresh+':undefined'],'close-end closes the end pane only');assert.equal(p.split,null);assert.equal(p.activeId,1);
 channels['split-view'](p,'open',homePane.id,true);events.length=0;channels['split-view'](p,'close-both');assert.deepEqual(events.filter(e=>e.startsWith('close:')).sort(),['close:1:undefined','close:'+homePane.id+':undefined'].sort());
 p.tabs.unshift(tab(1));p.activeId=1;store.newTabMode='google';
 // 0.9.84 (Sami): the tab menu's «Split view» on tab 2 puts tab 2 beside a NEW tab (the new-tab page), never beside a tab
 // already open; the named tab becomes current. Asked again on a tab of that split, it ends the split.
 {const before=p.tabs.length;assert.deepEqual(channels['split-view'](p,'new',2,true),{ok:true,on:true});
  assert.equal(p.split.ids[0],2,'the named tab takes the start pane');assert.equal(p.tabs.length,before+1,'a new tab opens');
  const added=p.tabs.find(t=>t.id===p.split.ids[1]);assert.equal(added.url,'https://g.example/','the new pane follows Settings › New tab');
  assert.equal(p.activeId,added.id);assert.deepEqual(channels['split-view'](p,'new',2,true),{ok:true,on:false},'again on the split ends it');
  channels['close-tab'](p,added.id);p.activeId=1}
 events.length=0;channels['new-window']();assert.deepEqual(events,['window:false:https://g.example/:undefined']);
 channels['activate'](p,99);assert.equal(p.activeId,1,'an unknown tab is not activated');channels['activate'](p,3);assert.equal(p.activeId,3);
 events.length=0;assert.equal(channels['next-tab'](p),true);channels['previous-tab'](p);assert.deepEqual(events,['rel:1','rel:-1']);
 assert.equal(channels['update-group'](p,'g',null),false);channels['update-group'](p,'g',{name:'x'});assert(events.includes('group:g'));
 // New tab right after another; duplicate keeps account and group beside the original.

 p.tabs.find(t=>t.id===3).groupId='g1';const copy=channels['duplicate-tab'](p,3);const dup=p.tabs.find(t=>t.id===copy);assert.equal(dup.accountId,'acc');assert.equal(dup.groupId,'g1');assert.equal(p.tabs.findIndex(t=>t.id===copy),p.tabs.findIndex(t=>t.id===3)+1);assert.equal(channels['duplicate-tab'](p,999),null);
 // Pin goes first and leaves its group; unpinned tabs stay after the pinned ones.
 assert.equal(channels['pin-tab'](p,999,true),false);assert.equal(channels['pin-tab'](p,3,true),true);assert.equal(p.tabs[0].id,3);assert.equal(p.tabs[0].groupId,null);
 // Close others/after.
 assert.equal(channels['close-tabs'](p,1,'everything'),false);assert.equal(channels['close-tabs'](p,999,'others'),false);
 const ids=()=>p.tabs.map(t=>t.id);const before=ids();const idx=before.indexOf(1);events.length=0;channels['close-tabs'](p,1,'after');assert.deepEqual(ids(),before.slice(0,idx+1),'only the tabs after it close');
 assert.equal(channels['close-tabs'](p,1,'sideways'),false,'unknown modes are refused');channels['close-tabs'](p,1,'others');assert.deepEqual(ids(),[3,1],'close others keeps pinned tabs (Chrome)');
 channels['pin-tab'](p,3,false);channels['close-tabs'](p,1,'others');assert.deepEqual(ids(),[1]);
 // Move to its own window: reopened there, closed here without a record.
 p.tabs.push(tab(7,{accountId:'acc'}));events.length=0;const failedMove=channels['move-tab-window'](p,7);
 created.win.emit('closed');assert.equal(await failedMove,false);assert(p.tabs.some(t=>t.id===7));
 const mismatched=channels['move-tab-window'](p,7);
 created.tabs[0].accountId=null;created.win.webContents.emit('did-finish-load');
 assert.equal(await mismatched,false);assert.equal(p.tabs.find(t=>t.id===7).accountId,'acc');
 events.length=0;const moving=channels['move-tab-window'](p,[7,7]);
 assert(p.tabs.some(t=>t.id===7));created.win.webContents.emit('did-finish-load');
 assert.equal(await moving,true);events.splice(events.indexOf('notify'),1);assert.deepEqual(events,['window:false:https://t7.example:acc','close:7:false']);assert.equal(channels['move-tab-window'](p,999),false);
 {
  const group={id:'group1',name:'work'},member=tab(77,{groupId:group.id,muted:true});
  const source={private:true,groups:[group],tabs:[member],win:p.win};
  events.length=0;const pending=moveToWindow(source,[member],null,group);
  assert(events[0].startsWith('window:true:'));assert.equal(source.tabs.length,1);
  created.win.webContents.emit('did-finish-load');assert.equal(await pending,true);
  assert.equal(source.tabs.length,0);assert.equal(created.groups[0].name,'work');
  assert.equal(created.tabs[0].groupId,group.id);assert.equal(created.tabs[0].muted,true);
 }
 // Closing several picked tabs: the shown account gives way to a staying account of its site before any other tab.
 {const kept=p.tabs,active=p.activeId;p.closedTabs=[];
  p.tabs='aabb'.split('').map((siteGroup,i)=>tab(31+i,{siteGroup}));p.activeId=32;channels['close-tabs'](p,32,'selected',[32,34]);assert.equal(p.activeId,31,'the staying account of the same site');
  p.tabs='aabb'.split('').map((siteGroup,i)=>tab(31+i,{siteGroup}));p.activeId=32;channels['close-tabs'](p,32,'selected',[31,32]);assert.equal(p.activeId,33,'the whole site picked: the next staying tab');
  p.tabs=kept;p.activeId=active}
 // Groups.
 assert.equal(channels['group-tab'](p,999,null),false);assert.equal(channels['group-tab'](p,1,'new'),true);assert.equal(p.groups.length,1);assert.equal(p.tabs[0].groupId,p.groups[0].id);assert.equal(channels['group-tab'](p,1,'nope'),false);assert.equal(channels['group-tab'](p,1,null),true);assert.equal(p.tabs[0].groupId,null);
 // «New group» for several tabs (owner, 2026-12-08): always a brand-new group of exactly these tabs, named in the answer;
 // a tab already in another group leaves it and that group keeps its other tabs; an existing id adds; null takes out.
 {const kept=p.tabs;p.groups.length=0;p.tabs=[tab(501),tab(502),tab(503),tab(504)];const ids=p.tabs.map(t=>t.id),[a,b,c,d]=ids,of=id=>p.tabs.find(t=>t.id===id).groupId;
  const g=channels['group-tabs'](p,[a,b],'new');assert(g.ok&&g.groupId&&of(a)===g.groupId&&of(b)===g.groupId,'a new group of a and b');
  const n=channels['group-tabs'](p,[b,c,d],'new');assert(n.ok&&n.groupId!==g.groupId,'«new» never reuses the existing group');
  assert.deepEqual(p.tabs.filter(t=>t.groupId===n.groupId).map(t=>t.id).sort(),[b,c,d].sort(),'exactly the picked tabs');
  assert.deepEqual(p.tabs.filter(t=>t.groupId===g.groupId).map(t=>t.id),[a],'the old group keeps its other tab');
  assert.equal(p.groups.length,2);
  assert.deepEqual(channels['group-tabs'](p,[c],g.groupId),{ok:true,groupId:g.groupId},'an existing id adds to that group');assert.equal(of(c),g.groupId);
  assert.equal(channels['group-tabs'](p,[999],'new').ok,false,'unknown tabs are refused');assert.equal(channels['group-tabs'](p,[a],'nope').ok,false,'an unknown group is refused');
  assert.equal(channels['group-tabs'](p,'x','new').ok,false,'a non-list is refused');assert.equal(p.groups.length,2,'nothing made on refusal');
  assert.deepEqual(channels['group-tabs'](p,ids,null),{ok:true,groupId:null});for(const id of ids)assert.equal(of(id),null);p.groups.length=0;p.tabs=kept}
 // Navigation and history.
 events.length=0;channels['navigate'](p,1,'https://x.example');channels['home'](p);assert.deepEqual(events,['nav:1:https://x.example','nav:'+p.activeId+':kinan://home'],'home navigates the active tab');
 assert.equal(channels['reload-tab'](p,999),false);assert.equal(channels['page-find'](p,'x'),false,'no live page, nothing to find');assert.equal(await channels['page-print'](p),false);
 assert.equal(channels['page-zoom'](p,NaN),false);assert.equal(channels['page-zoom-step'](p,2),false,'only one step up or down');assert.equal(channels['page-zoom-step'](p,'1'),false);
 // Layout and window controls.
 channels['bounds'](p,{y:0});assert.equal(p.bounds,undefined,'the fullscreen chrome is not the normal layout');channels['bounds'](p,{y:900,viewportWidth:1200,sidebarVisible:false});assert.equal(p.bounds.y,320,'the toolbar height is limited');assert.equal(p.bounds.viewportWidth,1200);
 p.tabs.push(tab(8,{url:'kinan://home'}));p.activeId=8;channels['sidebar-layout'](p,true,'right');assert.equal(p.sidebarWidth,48);assert.equal(p.sidebarSide,'right','English puts the rail on the right');channels['sidebar-layout'](p,true,'left');assert.equal(p.sidebarSide,'left');channels['sidebar-layout'](p,true,'top');assert.equal(p.sidebarSide,'left','an unknown side falls back to the left');
 channels['bounds'](p,{y:100,viewportWidth:1200,sidebarVisible:true,sidebarWidth:48,sidebarSide:'right'});assert.equal(p.sidebarSide,'right');channels['bounds'](p,{y:100,viewportWidth:1200,sidebarVisible:true,sidebarWidth:48,sidebarSide:'x'});assert.equal(p.sidebarSide,'right','an invalid side keeps the last one');p.activeId=1;channels['sidebar-layout'](p,true);assert.equal(p.sidebarWidth,48,'«Always»: a website gets the sidebar column too');channels['sidebar-layout'](p,true,'left',true);assert.equal(p.sidebarWidth,0,'«On hover» reserves nothing');channels['sidebar-layout'](p,'yes');assert.equal(p.sidebarWidth,0,'only true shows it');
 events.length=0;channels['ui-overlay'](p,true);assert(p.overlayOpen&&events.includes('focus'));channels['ui-overlay'](p,false);assert.equal(p.overlayOpen,false);
 events.length=0;assert.equal(channels['window-fullscreen'](p),true);assert.equal(channels['window-toggle-maximize'](p),false);channels['window-minimize'](p);channels['window-close'](p);assert.deepEqual(events,['fs:true','maximize','minimize','close']);
 // Esc in the shell (owner 2026-12-12): leaves F11 only; not a page's own (video) full screen, not a window not in full screen.
 {const real=p.win.isFullScreen;events.length=0;p.manualFullscreen=false;assert.equal(channels['window-exit-fullscreen'](p),false,'no F11, nothing to leave');
  p.win.isFullScreen=()=>true;p.manualFullscreen=true;p.websiteFullscreen=true;assert.equal(channels['window-exit-fullscreen'](p),false,'a video\'s full screen is the page\'s Esc');
  p.websiteFullscreen=false;assert.equal(channels['window-exit-fullscreen'](p),true);assert.equal(p.manualFullscreen,false);assert.deepEqual(events,['fs:false'],'F11 is left');
  p.win.isFullScreen=real}
 assert.equal(channels['hark-toggle'](p),'hark');assert.equal(channels['hark-state'](p),false);
 console.log('PASS window and tab IPC module: all '+expected.length+' channels, activation and order, duplicate keeps account and group, pin first, close others/after, move to window, groups, navigation, bounds limits, sidebar column on every page («Always»), none «On hover», window controls.');
})().catch(error=>{console.error(error);process.exitCode=1});
