'use strict';
const {liveStore}=require('./live-store.js');
// View layout (stacking the shell and the page views, the Hark hole, sizing and showing the active tab, releasing a page, and remembering history visits), moved out of main.js with the code unchanged.
const HARK=require('./hark-panel.js');
const HISTORY=require('./browsing-history.js');
const RETENTION=require('./history-retention.js');
const {computeWebViewBounds}=require('./layout-manager.js');
const {liveContents}=require('./page-state.js');
const {toShellMouse}=require('./chrome-input.js');
const SNAPSHOTS=require('./tab-snapshots.js');
const ZOOM=require('./browser-zoom.js');
const THEME=require('../ui/theme-preferences.js');
// The page in the frame (sami, 2026-12-04, round 3: «why doesn't the page show fully, without the bottom gap and the
// side gap?»). A website goes flush to the window's bottom and outer side edges: no gap there. Where it meets the chrome
// (the toolbar above it, the tab list, the rail or the side panel beside it) it meets it directly, and its top corners
// are rounded by the look's radius (Settings → Layout: sharp, soft, round) so the card reads against the bars; the
// corners at the window edge stay square. A native view takes one radius for all four corners, so a page that reaches
// the window's bottom runs that radius past the bottom edge, where the window clips its rounded bottom corners: they
// are square on screen and the strip under the edge is as tall as the radius (5/10/14px, scaled). The shell paints the
// bars' wash around the card (syncPageFrame below), so the rounded corners never show the window's own background.
// Website fullscreen and a popup window keep the page edge to edge and square.
// The radius is the shared page corner (floating-corners.js PAGE_RADIUS = ui/kinan-motion.css --zen-r-page), so Home,
// Settings and Bookmarks, which the shell draws, have the very same corner (check:page-corners).
const {PAGE_RADIUS}=require('./floating/floating-corners.js');
const readContentSize=win=>typeof win.getContentSize==='function'?win.getContentSize():null;
function contentSize(win,size=readContentSize(win)){
 return Array.isArray(size)?{width:size[0],height:size[1]}:win.contentView.getBounds();
}
function pageFrame(store,scale){
 const look=THEME.saved(store.uiPreferences).look,k=scale>0?scale:1;
 return{radius:Math.round((PAGE_RADIUS[look.radius]||PAGE_RADIUS.soft)*k)};
}
// No gap at the window edges; a page that reaches the window's bottom runs the radius past it (square bottom corners).
function inset(area,radius,winHeight){
 if(!radius||area.height<=radius*4||!(winHeight>0)||area.y+area.height<winHeight-1)return area;
 return{...area,height:area.height+radius};
}
function roundView(view,radius){
 if(!view||view.kinanRadius===radius)return;
 try{if(typeof view.setBorderRadius==='function'){view.setBorderRadius(radius);view.kinanRadius=radius}}catch{}
}
// The frame around the page card (sami, 2026-12-04: «white sliver at the corner», «white gaps at the edges»). Over a website
// the shell is transparent where the page sits, so the gap and the cut-off corners showed the window's own background (a
// plain page colour, near white) instead of the bars' wash. The shell now paints the wash around each page rectangle with a
// rounded hole of the very same radius (ui/zen-sheet.css .kx-page-frame, ui/app-events.js applyPageFrame): main sends the
// rectangles it placed, in window pixels, and nothing when no website is framed (Home, website fullscreen, a popup).
function syncPageFrame(p,frame){
 const key=frame?JSON.stringify(frame):'';
 if(!p.ui||p.ui.webContents.isDestroyed())return;
 if(!p.pageFrameReset){p.pageFrameReset=true;p.ui.webContents.on('did-finish-load',()=>{const k=p.pageFrameKey;p.pageFrameKey=undefined;if(k)syncPageFrame(p,JSON.parse(k))})} // a reloaded shell gets it again
 if(p.pageFrameKey===key)return;
 p.pageFrameKey=key;
 try{p.ui.webContents.send('kinan:page-frame',frame)}catch{}
}

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createViewLayout({getQuickPeek=()=>null,getStore,getVideoSkipService,attachView,harkCardReady,localPage,notify,pageOwners,persistSoon,safeWebURL,onPrintLayout=null,onHintLayout=null,onPageShown=()=>undefined}){
 const store=liveStore(getStore);
// The shell (toolbar, menus, Home) is a transparent WebContentsView that is always as large as the window,
// so panels never measure a short viewport. What changes is the stacking order:
//   no panel:   [shell, page, Hark card]   the page and the card sit above the shell, which shows around them
//   panel open: [page, Hark card, shell]   the shell goes on top; over a website it is transparent, so the live
//                                          page and Hark stay visible under the panel
// On Home (no page) the shell is opaque, so the renderer cuts a hole where the card is (kinan:hark-hole).
function bindChromeInput(p,view){
  if(view===p.ui)return;
  if(!p.chromeInputViews)p.chromeInputViews=new WeakSet();
  if(p.chromeInputViews.has(view))return;p.chromeInputViews.add(view);
  const wc=view.webContents;
  // A new or restored document hears whether it forwards its wheel to the shell. That is true only for the page
  // resizeView picked as the wheel target (the active page under a raised shell). dom-ready used to answer
  // 'p.overlayOpen' alone: a page that finished loading under a passive layer (tab hover card, rail tip, the expanded
  // rail, zoom bubble) or a second page (split partner, Quick Peek) was told true and, not being the target, never false:
  // it swallowed every wheel for good (only the scrollbar still moved it). A document restored from the back-forward
  // cache has no dom-ready and kept the flag it had when it was left: did-navigate tells it again.
  const tell=()=>{if(!p.win.isDestroyed()&&!wc.isDestroyed())wc.send('kinan:chrome-overlay',p.chromeWheelTarget===wc&&(shellRaised(p)||p.menuSurfaceOpen===true))};
  wc.on('dom-ready',tell);wc.on('did-navigate',tell);
  wc.on('before-mouse-event',(event,input)=>{
    const captured=p.chromePointerSource!=null&&p.chromePointerSource===wc.id;
    const raised=shellRaised(p)||p.menuSurfaceOpen===true,edgeOn=!!p.sidebarEdgeOn;
    const type=input?.type,move=type==='mouseMove';
    const checkEdge=p.sidebarHover&&move&&!raised&&!p.websiteFullscreen;
    const route=(captured||raised)&&(move||type==='mouseDown'||type==='mouseUp')&&Number.isFinite(input.x)&&Number.isFinite(input.y);
    // Ordinary page input does not need Electron liveness/geometry calls. A
    // previously revealed edge still needs to clear on wheel or button input.
    if(!edgeOn&&!checkEdge&&!route)return;
    const shell=p.ui.webContents;
    if(p.win.isDestroyed()||shell.isDestroyed())return;
    if(edgeOn||checkEdge)sidebarEdge(p,view,input);
    if(!route||(!captured&&!p.win.contentView.children.includes(view)))return;
    const forwarded=toShellMouse(input,view.getBounds(),captured?p.chromePointerButton:null);if(!forwarded)return;
    event.preventDefault();
    if(type==='mouseDown'){p.chromePointerSource=wc.id;p.chromePointerButton=forwarded.button||'left';shell.focus()}
    if(type==='mouseUp'){p.chromePointerSource=null;p.chromePointerButton=null}
    shell.sendInputEvent(forwarded);
  });
}
// «الشريط الجانبي» set to «عند المرور» (p.sidebarHover, window-tabs-ipc.js sidebar-layout) on a website: the page covers
// the window edge where the shell keeps the hidden sidebar's hover strip, so the shell never sees the pointer there. A
// mouse move on the page's outer 6px (shell pixels, so it follows the shared zoom) tells the shell once
// (kinan:sidebar-edge true), and leaving that strip, a pressed button (a scrollbar drag) or a raised shell tells it false.
// Nothing is reserved and the event is never taken: the page keeps its wheel, its clicks and its mouse at the edge. The
// shell then slides the sidebar in after a short rest and raises itself passively over the page (app-events.js).
const SIDEBAR_EDGE_PX=6;
function sidebarEdge(p,view,input){
  let on=false;
  if(p.sidebarHover&&!shellRaised(p)&&!p.websiteFullscreen&&input?.type==='mouseMove'&&Number.isFinite(input.x)&&p.win.contentView.children.includes(view)&&
    !(Array.isArray(input.modifiers)&&input.modifiers.some(m=>/buttondown$/i.test(m)))){
    const {width}=contentSize(p.win);
    const scale=p.bounds?.viewportWidth>0?width/p.bounds.viewportWidth:1,zone=Math.max(2,Math.round(SIDEBAR_EDGE_PX*scale)),x=input.x+view.getBounds().x;
    on=p.sidebarSide==='right'?x>=width-zone:x<zone;
  }
  if(!!p.sidebarEdgeOn===on)return;
  p.sidebarEdgeOn=on;
  try{p.ui.webContents.send('kinan:sidebar-edge',on)}catch{}
}
// The shell is raised for a panel (it takes the page's input) or only drawn above it for the tab hover card
// ('passive', window-tabs-ipc.js), where the page keeps the keyboard, the wheel and its mouse.
function shellRaised(p){return !!p.overlayOpen&&!p.overlayPassive}
// Regression guard (AGENTS.md «أعطال تعود»): moving the shell (p.ui) here is what shakes the bars on Windows; do not add a
// new reason to raise it for something shown by hover (side-peek-view.js, hint-view.js). scripts/side-peek-steady-runtime.js.
function restack(p,desired){
  // The shell used to be re-parented (removed and added again) at a real overlay transition, because reordering alone
  // was thought to leave the old native widget target active on Windows (rc5); chrome-input.js now hands the pointer
  // over from the page side, so it is only added here when it is not in the window yet. A passive raise only reorders: taking the shell out of the window under the pointer is what made Windows send the
  // hovered tab a mouseleave and the shell a blur, which closed the hover card at once.
  // Windows feedback bug 6 (owner, 0.9.166): a shell that is already in the window is never taken out for a popup either.
  // Removing it left the window without the bars it draws for a frame, so the tab strip, the address bar and the
  // bookmarks bar shook each time a popup (tab search, a menu) opened or closed. Electron's addChildView moves a view that
  // is already a child, which is what the ordering below does; the page side keeps chrome-input.js's pointer handover.
  if(p.nativeOverlayState!==p.overlayOpen&&p.ui&&!(p.overlayOpen&&p.overlayPassive)){
    const others=p.win.contentView.children;
    if(!others.includes(p.ui)){
      const below=others.findIndex(view=>desired.includes(view));
      p.win.contentView.addChildView(p.ui,p.overlayOpen||below<0?others.length:below);
    }
    p.nativeOverlayState=p.overlayOpen;
  }
  const kids=p.win.contentView.children,current=kids.filter(view=>desired.includes(view));
  if(current.length!==desired.length||current.some((view,index)=>view!==desired[index])){
   // Fewest moves (sami, 2026-11-25): when only the shell has to go on top (the tab hover card), move it alone. Re-adding every
   // view also re-attached the page under it, and Windows repainted the bookmarks bar for a frame: a small shake on each card.
   const rest=current.filter(view=>view!==p.ui),wanted=desired.filter(view=>view!==p.ui);
   const onlyShell=current.includes(p.ui)&&rest.length===wanted.length&&rest.every((view,index)=>view===wanted[index]);
   if(onlyShell&&desired[desired.length-1]===p.ui)p.win.contentView.addChildView(p.ui);
   else if(onlyShell&&desired[0]===p.ui)p.win.contentView.addChildView(p.ui,0);
   else for(const view of desired)p.win.contentView.addChildView(view);
  }
}
function syncHarkHole(p,rect,width){
  const key=rect?[rect.x,rect.y,rect.width,rect.height,width].join(','):'';
  if(p.harkHoleKey===key)return;
  p.harkHole=rect?{...rect,contentWidth:width}:null;
  const shell=p.ui.webContents;
  if(shell.isDestroyed())return;
  shell.send('kinan:hark-hole',p.harkHole);
  p.harkHoleKey=key;
}
function bindShellLayoutReload(p){
  const shell=p.ui.webContents;
  if(p.shellLayoutReload===shell)return;
  p.shellLayoutReload=shell;
  shell.on('did-finish-load',()=>{
    if(p.ui?.webContents!==shell||shell.isDestroyed())return;
    // The new document has no hover timer. Wait for new pointer input rather than replaying a stale hover.
    p.sidebarEdgeOn=false;
    // The hole is layout state, not pointer state: restore it even if the geometry never changes.
    p.harkHoleKey=undefined;
    const hole=p.harkHole;
    if(hole){
      const {contentWidth,...rect}=hole;
      syncHarkHole(p,rect,contentWidth);
    }
  });
}
// Setting the same bounds or visibility again still makes Chromium lay the view out and repaint it.
function place(view,bounds){
  const now=view.getBounds();
  if(now.x!==bounds.x||now.y!==bounds.y||now.width!==bounds.width||now.height!==bounds.height)view.setBounds(bounds);
}
function show(view,visible){if(view.getVisible?.()!==visible)view.setVisible(visible)}
// Split view: two tabs side by side (p.split={ids:[start,end],rtl}). It shows while either of the two is the active
// tab; the first id sits on the reading start (the right in Arabic). One pane may be Home: Home is the shell itself, so
// that half is simply left uncovered and the shell draws Home there (body[data-split-home] in the renderer); Home beside
// Home leaves both halves uncovered (the live Home in the active half, a copy in the other). A pair
// whose tab closed or turned into another KINAN page ends; a website pane that is asleep shows the active tab alone.
// Clicking into a pane makes its tab the active one. Answers the two tabs [start,end], or null.
const SPLIT_HOME='kinan://home';
function splitPanes(p){
  const s=p.split;if(!s)return null;
  const tabs=s.ids.map(id=>p.tabs.find(t=>t.id===id)),home=t=>t?.url===SPLIT_HOME;
  if(tabs.some(t=>!t||(localPage(t.url)&&!home(t)))){p.split=null;return null}
  if(!s.ids.includes(p.activeId)||tabs.some(t=>!home(t)&&!liveContents(t)))return null;
  return tabs;
}
function bindSplitFocus(p,tab){
  const wc=liveContents(tab);if(!wc)return;
  if(!p.splitFocusBound)p.splitFocusBound=new WeakSet();
  if(p.splitFocusBound.has(wc))return;p.splitFocusBound.add(wc);
  wc.on('focus',()=>{
    const id=p.tabs.find(t=>t.view?.webContents===wc)?.id;
    if(id==null||!p.split?.ids.includes(id)||p.activeId===id)return;
    p.activeId=id;notify(p);
  });
}
// Entering or leaving video fullscreen resizes the window. Laying the views out on every resize step on the way
// drew the page and the toolbar at sizes that were neither the old nor the new one (the jerky fill). The layout
// waits for the window to arrive (enter-full-screen / leave-full-screen) and is then done once at the final size.
const TRANSITION_LIMIT_MS=1500;
function beginFullscreenTransition(p){
  clearTimeout(p.fullscreenTransition);
  p.fullscreenTransition=setTimeout(()=>endFullscreenTransition(p),TRANSITION_LIMIT_MS);
}
function endFullscreenTransition(p){
  if(!p.fullscreenTransition)return;
  clearTimeout(p.fullscreenTransition);p.fullscreenTransition=null;
  resizeView(p);
}
function resizeView(p) {
  if(p.win.isDestroyed()||!p.ui||p.ui.webContents.isDestroyed()||p.fullscreenTransition)return;
  bindShellLayoutReload(p);
  const size=readContentSize(p.win);
  // A minimized window reports 0x0. Leave every view as it is, so nothing is squashed to one pixel
  // and laid out again from scratch when the window comes back.
  if((typeof p.win.isMinimized==='function'&&p.win.isMinimized())||(Array.isArray(size)&&(size[0]<2||size[1]<2)))return;
  const t=p.tabs.find(x=>x.id===p.activeId);
  const page=liveContents(t)?t.view:null;
  // Avoid a second native bounds read when the current content size is already available.
  const {width,height}=contentSize(p.win,size);
  // CSS px of the shell -> window px: the shell's own zoom factor, which is right at once. It used to be the content
  // width over the LAST REPORTED viewport width, which right after a resize mixes the new width with the old viewport
  // (1920/1280 = 1.5 on maximize): the page was placed with a header and rail 1.5× too big, uncovering a band of the
  // window's background until the shell's next report (owner 2026-12-06: colour flash on maximize / restore / zoom).
  const shellZoom=(()=>{try{const z=p.ui.webContents.getZoomFactor();return Number.isFinite(z)&&z>0?z:0}catch{return 0}})();
  const scale=shellZoom||(p.bounds?.viewportWidth>0?width/p.bounds.viewportWidth:1);
  const panes=p.websiteFullscreen?null:splitPanes(p);
  // Quick Peek (quick-peek.js) raises the shell over the page as a popup does.
  const peeking=!p.websiteFullscreen&&typeof getQuickPeek==='function'&&!!getQuickPeek()?.isOpen(p);
  const partnerTab=panes?panes.find(x=>x.id!==t.id):null,partner=liveContents(partnerTab)?partnerTab:null;
  let pageFrameData=null;
  p.pageArea=null; // Quick Peek falls back to the current window when there is no laid-out page.
  if(page&&p.websiteFullscreen){roundView(page,0);place(page,{x:0,y:0,width:Math.max(1,Math.floor(width)),height:Math.max(1,Math.floor(height))})}
  else if(page||partner){
    let area=computeWebViewBounds({width,height,
    headerHeight:(p.bounds?.y??132)*scale,sidebarWidth:(panes&&panes.some(x=>x.url===SPLIT_HOME)?0:p.sidebarWidth)*scale,side:p.sidebarSide==='right'?'right':'left',
    topReserve:(p.capturingVideo?40:0)*scale});
    // The resting rail and its expansion share one budget. Keep the existing pane
    // minimum even when the rail alone would consume all remaining space.
    const minimum=panes?Math.round(6*scale)+2:1;
    const rail=Math.min(Math.round((p.bounds?.railWidth||0)*scale),Math.max(0,area.width-minimum));
    if(rail>0){area.width-=rail;if(p.bounds.railSide==='left')area.x+=rail}
    // The open list (hover-expand) slides the page aside instead of resizing it (owner 2026-12-13, Windows: a page view that
    // changes size shows its unpainted part black until the page draws again). Same size, moved by the open list's extra
    // width; the part pushed past the window's other edge is out of sight meanwhile. A sidebar kept on that other edge
    // would be drawn over, so there the page is narrowed as before. scripts/vtabs-peek-size-runtime.js.
    const shift=Math.round((p.bounds?.railShift||0)*scale);
    if(shift>0){
      const otherSidebar=(p.sidebarWidth||0)>0&&(p.sidebarSide==='right'?'right':'left')!==p.bounds.railSide;
      if(otherSidebar){
        const applied=Math.min(shift,Math.max(0,area.width-minimum));
        area.width-=applied;if(p.bounds.railSide==='left')area.x+=applied;
      }else{
        const applied=Math.min(shift,Math.max(0,area.width-1));
        area.x+=p.bounds.railSide==='left'?applied:-applied;
      }
    }
    const framed=!p.bounds?.popup,frame=framed?pageFrame(store,scale):{radius:0};
    area=inset(area,frame.radius,height);
    // Owner 2026-12-12 (QUEUE #1, «شريط فاتح عند فتح نافذة منبثقة فوق صفحة مفتوحة»): while the shell is drawn above the
    // page for a popup or Quick Peek, the page is square and the shell's frame, then above it, draws the rounded corners
    // (ui/app-events.js applyPageFrame, hole radius r). A rounded page view repainted only in part under the raised shell,
    // and surface cards (backdrop-filter) in that part were drawn against the wrong backdrop: a light band. The bounds stay
    // as they are (the radius strip under the bottom edge too). scripts/popup-square-page-runtime.js.
    const square=framed&&frame.radius>0&&(shellRaised(p)||peeking);
    for(const tab of [page?t:null,partner])if(tab)roundView(tab.view,square?0:frame.radius);
    if(panes){
      const gap=Math.round(6*scale),half=Math.max(1,Math.floor((area.width-gap)/2));
      const left={...area,width:half},right={...area,x:area.x+area.width-half,width:half};
      const boxOf=tab=>(tab.id===p.split.ids[0])===!!p.split.rtl?right:left;
      for(const tab of [page?t:null,partner])if(tab){place(tab.view,boxOf(tab));bindSplitFocus(p,tab)}
      if(framed)pageFrameData={contentWidth:width,radius:frame.radius,split:gap,panes:[left,right],square};
    }else{place(page,area);if(framed)pageFrameData={contentWidth:width,radius:frame.radius,split:0,panes:[area],square}}
    // The frame follows the actual native corners, even if they are offscreen. Quick Peek instead needs
    // the intersection with the window, not the part of the native view that slid beyond its edge.
    const x=Math.max(0,area.x),y=Math.max(0,area.y);
    const right=Math.min(Math.floor(width),area.x+area.width),bottom=Math.min(Math.floor(height),area.y+area.height);
    if(right>x&&bottom>y)p.pageArea={x,y,width:right-x,height:bottom-y};
  }
  const uiWidth=Math.max(1,Math.floor(width)),uiHeight=Math.max(1,Math.floor(height));
  show(p.ui,!(page&&p.websiteFullscreen));
  place(p.ui,{x:0,y:0,width:uiWidth,height:uiHeight});
  const card=p.harkCard,cardShown=!!(card?.open&&harkCardReady(card)&&!p.websiteFullscreen);
  const area={width:uiWidth,height:uiHeight},collapsed=!!card?.collapsed;
  let cardRect=null;
  if(cardShown){
    card.rect=HARK.clampCardRect(card.rect||HARK.defaultCardRect(area),area);
    // «الشريط الجانبي» «دائماً» keeps its column on every page now: the card (it starts at the bottom left) stays clear of it.
    const column=Math.round((p.sidebarWidth||0)*scale);
    if(column>0&&card.rect.width<=uiWidth-column){
      if(p.sidebarSide==='right')card.rect={...card.rect,x:Math.min(card.rect.x,uiWidth-column-card.rect.width)};
      else card.rect={...card.rect,x:Math.max(card.rect.x,column)};
    }
    if(collapsed){card.bubble=HARK.clampBubbleRect(card.bubble||HARK.bubbleFromCard(card.rect,area),area);cardRect=card.bubble;place(card.frame,card.bubble)}
    else{cardRect=card.rect;place(card.frame,card.rect);place(card.view,HARK.harkViewRect(card.rect))}
  }
  const cardViews=cardShown?(collapsed?[card.frame]:[card.frame,card.view]):[];
  const desired=[];
  // Quick Peek (quick-peek.js): the shell is raised over the page (it draws the dimmed backdrop and the card) and the
  // peek's page view goes on top of it, inside the card (peeking: read above).
  const peekView=peeking?getQuickPeek().layout(p,p.pageArea||{x:0,y:0,width:uiWidth,height:uiHeight},scale):null;
  if(p.overlayOpen){
    if(partner)desired.push(partner.view);
    if(page)desired.push(page);
    desired.push(...cardViews,p.ui);
  }else{
    desired.push(p.ui);
    if(partner)desired.push(partner.view);
    if(page)desired.push(page);
    desired.push(...cardViews);
  }
  if(peeking){
    if(!p.overlayOpen){desired.splice(desired.indexOf(p.ui),1);desired.push(p.ui)}
    if(peekView){
      if(p.themedMenu?.peekShown&&p.themedMenu.peekView===peekView)desired.splice(desired.indexOf(p.ui),0,peekView);
      else desired.push(peekView);
    }
  }
  for(const view of desired)bindChromeInput(p,view);
  restack(p,desired);
  const wheelTarget=shellRaised(p)?page?.webContents:p.menuSurfaceOpen===true?page?.webContents:null;
  if(p.chromeWheelTarget!==wheelTarget){
    if(p.chromeWheelTarget&&!p.chromeWheelTarget.isDestroyed())p.chromeWheelTarget.send('kinan:chrome-overlay',false);
    if(wheelTarget&&!wheelTarget.isDestroyed())wheelTarget.send('kinan:chrome-overlay',true);
    p.chromeWheelTarget=wheelTarget;
  }
  if(card)for(const view of [card.frame,card.view])if(view&&!cardViews.includes(view)&&p.win.contentView.children.includes(view)){try{p.win.contentView.removeChildView(view)}catch{}}
  syncHarkHole(p,cardShown&&p.overlayOpen&&!page?cardRect:null,uiWidth);
  syncPageFrame(p,pageFrameData);
  // The print preview is an overlay above the page (print-preview.js): every layout — a resize, a tab change, a
  // panel — hides it with its tab, brings it back with the tab and keeps it above the restack.
  if(onPrintLayout)onPrintLayout(p);
  // A KINAN tip shown in the window's tip view (hint-view.js) stays above whatever this layout put on top.
  if(onHintLayout)onHintLayout(p);
}function setWebsiteFullscreen(p,active,tabId=p.activeId){
  if(p.win.isDestroyed()||(active&&tabId!==p.activeId))return;
  if(active){
    if(!p.websiteFullscreen){
      p.fullscreenBeforeVideo=!!p.manualFullscreen;
      p.beforeVideoLayout={bounds:p.bounds?{...p.bounds}:null,sidebarWidth:p.sidebarWidth||0};
    }
    p.websiteFullscreen=true;p.fullscreenTabId=tabId;
    if(!p.win.isFullScreen()){beginFullscreenTransition(p);p.win.setFullScreen(true)}
  }else{
    // Native and HTML exit events can arrive in either order.
    const previous=p.beforeVideoLayout,hadVideo=!!(previous||p.websiteFullscreen);
    p.websiteFullscreen=false;p.fullscreenTabId=null;
    if(previous){p.bounds=previous.bounds;p.sidebarWidth=previous.sidebarWidth;delete p.beforeVideoLayout}
    if(hadVideo&&!p.fullscreenBeforeVideo&&p.win.isFullScreen()){beginFullscreenTransition(p);p.win.setFullScreen(false)}
  }
  p.win.webContents.send('kinan:website-fullscreen',p.websiteFullscreen);
  resizeView(p);
}
// Windows feedback 2 (owner, 0.9.167, item 2: «a yellow flash when going Home»). Home and Settings are drawn by the shell,
// which lies under the page views. The website's view used to leave the window at once, and the shell needed several frames
// (state message, render, raster) to draw Home: meanwhile the window's own flat background showed over the whole page area
// (and, with the Home button, white for a few more frames), recorded frame by frame on Linux. The leaving view now stays
// where it is, above the shell, until the shell reports two drawn frames of the tab it now shows (or HOLD_MS passes),
// then leaves; whatever the shell paints meanwhile is under it. No IPC channel: main asks the shell itself.
const HOLD_MS=500;
function whenShellShows(p,tabId,done){
  let finished=false;const finish=()=>{if(finished)return;finished=true;clearTimeout(timer);try{done()}catch(error){console.warn('Shell paint hold failed:',error?.message||error)}};
  const timer=setTimeout(finish,HOLD_MS+150);
  const ui=p.ui?.webContents;
  if(!ui||ui.isDestroyed()){finish();return}
  // The shell's own report (ui/app-toolbar.js KINAN_SHELL_PAINTED: shown, sized, fonts and images in, layout still for
  // three frames, audit 2026-12-06); the plain three-frame wait only for a shell without it.
  ui.executeJavaScript('typeof KINAN_SHELL_PAINTED==="function"?KINAN_SHELL_PAINTED('+JSON.stringify(tabId)+','+HOLD_MS+'):new Promise(r=>{const want='+JSON.stringify(tabId)+',end=performance.now()+'+HOLD_MS+';'+
   '(function check(){if(typeof browser!=="undefined"&&browser&&browser.activeId===want){requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))));return}'+
   'if(performance.now()>end)return r(false);requestAnimationFrame(check)})()})',true).then(finish,finish);
}
function releasePage(p,t,{force=false,holdFor=null}={}){
  const view=t.view,wc=liveContents(t);
  // Clear ownership BEFORE close() dispatches any synchronous page events.
  t.view=null;
  t.navigationGeneration=(t.navigationGeneration||0)+1;
  if(p.fullscreenTabId===t.id)setWebsiteFullscreen(p,false);
  if(wc){getVideoSkipService()?.disposeContents(wc.id);pageOwners.delete(wc.id)}
  const close=()=>{
    if(view){try{if(!p.win.isDestroyed())p.win.contentView.removeChildView(view)}catch{}}
    // A page that is already gone from the tab strip (closed, or put to sleep) must not veto its own unload:
    // a beforeunload prompt there would keep a live renderer with no tab attached — leaked memory, never seen.
    if(wc&&!wc.isDestroyed()){try{if(force)wc.close({waitForBeforeUnload:false});else wc.close()}catch{}}
  };
  // holdFor (a tab id the shell draws itself, e.g. Home after the Home button): the view stays until the shell has drawn it.
  if(holdFor!=null&&view&&!p.win.isDestroyed()&&p.win.contentView.children.includes(view))whenShellShows(p,holdFor,close);
  else close();
}
function holdForSnapshot(p,t){
  const view=t.view;
  void SNAPSHOTS.take(p,t,{covered:true}).finally(()=>{
    if(p.win.isDestroyed()||t.view!==view)return;
    const shown=p.split?.ids.includes(p.activeId)?p.split.ids:[p.activeId];
    if(!shown.includes(t.id)){try{p.win.contentView.removeChildView(view)}catch{}}
  });
}
function holdUntilShellShows(p,t,tabId){
  const view=t.view;
  whenShellShows(p,tabId,()=>{
    if(p.win.isDestroyed()||t.view!==view)return;
    const shown=p.split?.ids.includes(p.activeId)?p.split.ids:[p.activeId];
    if(!shown.includes(t.id)){try{p.win.contentView.removeChildView(view)}catch{}}
  });
}
function showTab(p) {
  const target = p.tabs.find(x => x.id === p.activeId);
  // Tab sleeping: remember when each tab was last in front, and wake a sleeping tab when it is selected.
  const now=Date.now(),previous=p.tabs.find(x=>x.id===p.shownTabId);
  if(previous&&previous!==target)previous.autofillOffer?.cancel();
  if(previous&&previous!==target)previous.lastActiveAt=now;
  if(target){target.lastActiveAt=now;p.shownTabId=target.id}
  // Switching tabs ends the run of tabs the opener put beside itself (tabs-controller newTab).
  if(p.linkChain&&p.linkChain.active!==p.activeId)p.linkChain=null;
  if(target?.sleeping){target.sleeping=false;if(!target.view&&!localPage(target.url))attachView(p,target,target.url)}
  if(p.websiteFullscreen&&p.fullscreenTabId!==p.activeId)setWebsiteFullscreen(p,false);
  // The other half of a split stays in the window; showTab only removes the views no pane shows.
  const pair=p.split?.ids.includes(p.activeId)?p.split.ids:[];
  // The tab being left is pictured for its hover card (tab-snapshots.js) while it is still painted: when another page
  // covers it, its view stays in the window under that page until the picture is taken. Over Home (the shell, which
  // lies under every page) it goes at once, and the card keeps the picture taken when the pointer entered the strip.
  const covered=!!liveContents(target)&&p.tabSnapshotsOn;
  // Switching to a tab the shell draws (Home, Settings) keeps the page being left above the shell until that is drawn (item 2).
  const shellDrawn=!!target&&!liveContents(target)&&localPage(target.url);
  for (const t of p.tabs) {
    if (t.view && t !== target && !pair.includes(t.id)) {
      if(covered&&t===previous&&p.win.contentView.children.includes(t.view)){holdForSnapshot(p,t);continue}
      if(shellDrawn&&t===previous&&p.win.contentView.children.includes(t.view)){holdUntilShellShows(p,t,target.id);continue}
      try { p.win.contentView.removeChildView(t.view); } catch {}
    }
  }
  if (liveContents(target)) {
    p.win.contentView.addChildView(target.view);
    if(!p.win.webContents.isDestroyed())p.win.webContents.send('kinan:page-zoom',ZOOM.level());
  }else if(target&&localPage(target.url)&&!p.win.webContents.isDestroyed()){
    // Home and Settings are drawn in the shell: their content takes the page level as CSS zoom, the interface never zooms (browser-zoom.js).
    p.win.webContents.send('kinan:page-zoom',ZOOM.level());
  }
  resizeView(p);
  // A page left on an old VPN route while it was in the background reloads once now that it is in front (browser-vpn.js).
  for(const t of [target,...p.tabs.filter(x=>x!==target&&pair.includes(x.id))]){const shown=liveContents(t);if(shown){try{onPageShown(shown)}catch{}}}
  const wc=liveContents(target);
  if(wc&&!shellRaised(p)&&(target!==previous||p.focusedPageId!==wc.id)){
    wc.focus();p.focusedPageId=wc.id;
  }else if(!wc&&target&&localPage(target.url)&&target!==previous&&!shellRaised(p)){
    p.win.webContents.focus();p.focusedPageId=null;
  }
  notify(p);
}
function rememberHistory(p, url, title) {
  if (p.private || !safeWebURL(url)) return;
  const visit=HISTORY.makeVisit(url,title);
  // «Keep local history» drops everything older than the chosen window; RETENTION.MAX_ENTRIES (10,000) is only a safety cap.
  store.history = RETENTION.insert(store.history,visit,store.historyRetention);
  persistSoon();
  return visit;
}
function updateHistoryTitle(p,t){
  if(!p.private&&HISTORY.updateVisit(store.history,t.historyVisit,t.url,t.title))persistSoon();
}
return {resizeView,endFullscreenTransition,releasePage,showTab,rememberHistory,updateHistoryTitle,setWebsiteFullscreen};
}
module.exports={createViewLayout};
