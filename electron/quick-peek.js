'use strict';
// Quick Peek «نظرة سريعة». A link opens in a large card over the page it
// came from: Alt+click, a long press or the link menu. The card is drawn by the shell (ui/quick-peek.js: dimmed
// backdrop, header with the final host and three buttons); the page itself is a WebContentsView placed inside the
// card by view-layout.js (p.peeks / p.peekIndex). Peeks stack (a link or a new window inside a peek is a new peek),
// the arrows switch between them, Esc or a click outside closes the one in front. «Open as tab» hands the same
// webContents to a real tab (tabs-controller newTab {adopt}), so the page is not loaded again; «Side by side» does the
// same and pins it in split view beside the tab it came from. Media playing in that tab is paused while the first
// peek opens and resumed when the last one closes. Peeks are not tabs, so nothing reaches history unless
// Settings › quickPeekNoHistory is off or the peek becomes a tab (then its address is recorded once).
const path=require('path');
const {rememberWindowIcon}=require('./site-icons.js');
const MAX=6,HEADER=46;
const PAUSE=`(()=>{const l=[...document.querySelectorAll('video,audio')].filter(m=>!m.paused&&!m.ended);for(const m of l)try{m.pause()}catch{}window.__kinanPeekPaused=l;return l.length})()`;
const RESUME=`(()=>{const l=window.__kinanPeekPaused||[];window.__kinanPeekPaused=null;for(const m of l)try{const r=m.play();if(r&&r.catch)r.catch(()=>{})}catch{}return l.length})()`;
function hostOf(url){try{return new URL(url).host.replace(/^www\./i,'')}catch{return ''}}
function cleanRect(r){if(!r||typeof r!=='object')return null;const n=k=>Number.isFinite(+r[k])?Math.round(+r[k]):0;return{x:n('x'),y:n('y'),width:Math.max(0,n('width')),height:Math.max(0,n('height'))}}
// The card: 70 % of the page area, centred in it; the page view sits under the card's header.
function cardRect(area){
  const width=Math.max(320,Math.round(area.width*.7)),height=Math.max(240,Math.round(area.height*.78));
  const w=Math.min(width,area.width),h=Math.min(height,area.height);
  return{x:Math.round(area.x+(area.width-w)/2),y:Math.round(area.y+(area.height-h)/2),width:w,height:h};
}
function viewRect(card,scale=1){const head=Math.round(HEADER*scale);return{x:card.x,y:card.y+head,width:card.width,height:Math.max(1,card.height-head)}}

function createQuickPeek({WebContentsView,liveContents,newTab,showTab,resizeView,notify,rememberHistory,getStore,safeWebURL,iconFor,showContextMenu,applyContents,siteDark}){
  const owners=new Map();
  const stack=p=>p.peeks||(p.peeks=[]);
  const current=p=>stack(p)[p.peekIndex]||null;
  const noHistory=()=>getStore?.()?.quickPeekNoHistory!==false;
  function state(p){
    const list=stack(p),cur=current(p),scale=p.peekScale||1;
    if(!cur)return{open:false};
    const shell=r=>r&&{x:Math.round(r.x/scale),y:Math.round(r.y/scale),width:Math.round(r.width/scale),height:Math.round(r.height/scale)};
    return{open:true,index:p.peekIndex,count:list.length,url:cur.url,host:cur.host,title:cur.title,favicon:cur.icon||'',loading:cur.loading,
      from:shell(cur.from),card:shell(p.peekCard),items:list.map(x=>({host:x.host,title:x.title}))};
  }
  function send(p){try{if(p.ui&&!p.ui.webContents.isDestroyed())p.ui.webContents.send('kinan:quick-peek',state(p))}catch{}}
  function refresh(p){send(p);resizeView(p);retargetLifecycleFocus(p)}
  function origin(p){return p.tabs.find(t=>t.id===p.peekOrigin)||null}
  // A menu belongs to this exact preview page. Navigation/stack changes
  // invalidate its action map and release its shell mask, never the next preview.
  function retargetLifecycleFocus(p){
    const prior=p.peekLifecycleFocus;if(!prior)return;
    const peek=current(p);if(!peek){p.peekLifecycleFocus=null;return}
    const revision=peek.menuRevision||0,epoch=p.themedMenuEpoch;
    const token=prior.peek===peek&&prior.revision===revision&&prior.epoch===epoch?prior:{peek,revision,epoch};
    p.peekLifecycleFocus=token;
    // If overlay dismissal already completed during a navigation, transfer
    // the keyboard to its new current visible preview after layout.
    setImmediate(()=>{
      if(p.peekLifecycleFocus!==token||p.themedMenuEpoch!==epoch||p.overlayOpen||p.themedMenu||
         current(p)!==peek||(peek.menuRevision||0)!==revision||p.win.isDestroyed()||peek.wc.isDestroyed()||
         !(p.peekOrigin===p.activeId||p.split?.ids?.includes(p.peekOrigin))||!p.win.contentView.children.includes(peek.view))return;
      try{peek.wc.focus()}catch{}if(p.peekLifecycleFocus===token)p.peekLifecycleFocus=null;
    });
  }
  function clearOwnedMenu(p,peek=null){
    const affected=peek||current(p);
    if(affected)affected.menuRevision=(affected.menuRevision||0)+1;
    if(p.peekMenuFocus&&(!peek||p.peekMenuFocus.peek===peek)){p.peekMenuFocus=null;p.peekLifecycleFocus={peek:affected}}
    const native=p.peekNativeMenu;
    const nativeOwned=!!native&&(!peek||native.owner===peek.wc);
    if(nativeOwned){p.peekLifecycleFocus={peek:affected};p.peekNativeMenu=null;try{native.menu.closePopup?.(p.win)}catch{}}
    const menu=p.themedMenu;
    if(!menu?.peekView||(peek&&menu.peekView!==peek.view)){if(p.peekLifecycleFocus?.peek===affected)retargetLifecycleFocus(p);return nativeOwned}
    p.peekLifecycleFocus={peek:affected};p.themedMenu=null;
    // Invalidate pending native fallback as well as the visible themed menu.
    if(p.themedMenuEpoch===menu.seq)p.themedMenuEpoch=null;
    const shell=p.ui?.webContents;
    if(shell&&!shell.isDestroyed()){
      const seq=Number(menu.seq);
      void shell.executeJavaScript('if(typeof themedMenuSeq!=="undefined"&&themedMenuSeq==='+seq+'&&typeof closeTabContext==="function")closeTabContext();if(typeof clearPeekMenuMask==="function")clearPeekMenuMask('+seq+')').catch(()=>{});
    }
    retargetLifecycleFocus(p);return true;
  }
  function detach(p,peek){
    for(const [name,fn] of peek.listeners)try{peek.wc.removeListener(name,fn)}catch{}
    peek.listeners=[];owners.delete(peek.id);
    try{if(p.win&&!p.win.isDestroyed()&&p.win.contentView.children.includes(peek.view))p.win.contentView.removeChildView(peek.view)}catch{}
  }
  function destroy(p,peek){detach(p,peek);try{if(!peek.wc.isDestroyed())peek.wc.close()}catch{}}
  // No user gesture: the page can replace pause()/play(), and must not gain an activation from them.
  function pauseOrigin(p){const wc=liveContents(origin(p));if(wc)wc.executeJavaScript(PAUSE).catch(()=>{})}
  function resumeOrigin(p){const wc=liveContents(origin(p));if(wc)wc.executeJavaScript(RESUME).catch(()=>{})}

  // The stack emptied: the tab under it gets its media back.
  function ended(p){resumeOrigin(p);p.peekOrigin=null;p.peekIndex=-1;p.peekCovered=false;p.peekLifecycleFocus=null}
  const onScreen=(p,id)=>id===p.activeId||!!(p.split?.ids?.includes(p.activeId)&&p.split.ids.includes(id));
  // Open url in a new peek. tab: the tab (or peek) it comes from; from: the link's rectangle in shell pixels.
  function open(p,tab,url,from=null){
    if(!p||p.win?.isDestroyed()||!safeWebURL(url))return false;
    const list=stack(p);
    // A stack lives in one tab's session: a hidden tab opens nothing, and the other split pane starts its own stack.
    if(tab&&p.tabs.includes(tab)){
      if(!onScreen(p,tab.id))return false;
      if(list.length&&tab.id!==p.peekOrigin)closeQuietly(p);
    }
    if(!list.length){
      const base=tab&&p.tabs.includes(tab)?tab:p.tabs.find(t=>t.id===p.activeId);
      const wc=liveContents(base);if(!wc)return false;
      p.peekOrigin=base.id;p.peekSession=wc.session;p.peekAccount=base.accountId||null;pauseOrigin(p);
      if(!p.peekCloseBound){p.peekCloseBound=true;p.win.once('closed',()=>{for(const x of stack(p).splice(0))destroy(p,x)})}
    }
    clearOwnedMenu(p);
    if(list.length>=MAX)destroy(p,list.shift());
    const view=new WebContentsView({webPreferences:{session:p.peekSession,sandbox:true,contextIsolation:true,nodeIntegration:false,
      nodeIntegrationInSubFrames:true,webviewTag:false,spellcheck:true,plugins:true,
      autoplayPolicy:'document-user-activation-required',preload:path.join(__dirname,'page-preload.js'),
      disableHtmlFullscreenWindowResize:true}}); // as a tab, KINAN itself puts the window in full screen
    view.setBackgroundColor('#ffffffff');
    const wc=view.webContents;
    applyContents?.(wc); // the VPN's WebRTC route policy, as on a tab
    // A peek shows a website too, so it follows the same site-dark choice, and a private window's peek writes nothing.
    siteDark?.()?.attach(wc,{isPrivate:!!p.private});
    const peek={id:wc.id,gestureAt:0,view,wc,url,host:hostOf(url),title:'',favicon:'',loading:true,from:cleanRect(from),listeners:[],shown:false};
    // The shell grows the card first and says 'shown'; the page view joins it then (or after 400 ms at most).
    setTimeout(()=>{if(!peek.shown&&stack(p).includes(peek)){peek.shown=true;resizeView(p)}},400);
    const on=(name,fn)=>{wc.on(name,fn);peek.listeners.push([name,fn])};
    const moved=(_e,addr)=>{if(!safeWebURL(addr))return;if(clearOwnedMenu(p,peek))resizeView(p);peek.url=addr;peek.host=hostOf(addr);
      if(!noHistory()&&!p.private)rememberHistory(p,addr,wc.getTitle());send(p)};
    on('did-navigate',moved);
    on('did-navigate-in-page',(_e,addr,main)=>{if(main&&safeWebURL(addr)){if(clearOwnedMenu(p,peek))resizeView(p);peek.url=addr;peek.host=hostOf(addr);send(p)}});
    on('page-title-updated',(_e,title)=>{peek.title=String(title||'').slice(0,300);send(p)});
    // The shell shows icons only as data: URLs (no site addresses in the shell): the site-icon service reads it
    // through the peek's session, as tabs do.
    on('page-favicon-updated',(_e,icons)=>{const src=(icons||[]).find(x=>/^(https?|data):/i.test(x))||'';peek.favicon=src;peek.icon=/^data:image\//i.test(src)?src:'';send(p);
      if(/^https?:/i.test(src)&&typeof iconFor==='function')Promise.resolve(iconFor(p,wc,peek.url,src)).then(data=>{
        if(typeof data==='string'&&/^data:image\//i.test(data)&&peek.favicon===src&&stack(p).includes(peek)){peek.icon=data;send(p)}}).catch(()=>{})});
    // KINAN's own right-click menu, as on a tab (the peek stands in for the tab; a link menu's «Quick Peek» stacks).
    on('context-menu',(_e,params)=>{if(typeof showContextMenu==='function')showContextMenu(p,{id:'quick-peek',view:peek.view,url:peek.url,title:peek.title,quickPeek:true,accountId:p.peekAccount},params)});
    on('did-start-loading',()=>{if(clearOwnedMenu(p,peek))resizeView(p);peek.loading=true;send(p)});
    on('did-stop-loading',()=>{peek.loading=false;send(p)});
    on('before-input-event',(event,input)=>{if(input.type==='keyDown'&&input.key==='Escape'&&!input.alt&&!input.control){event.preventDefault();if(clearOwnedMenu(p,peek)){resizeView(p);return}close(p)}});
    // No full screen from a peek: it would take the whole window, with nothing of KINAN's to bring it back.
    on('enter-html-full-screen',()=>setImmediate(()=>{if(stack(p).includes(peek))wc.executeJavaScript('document.exitFullscreen()').catch(()=>{})}));
    on('destroyed',()=>drop(p,peek)); // window.close()
    // A window needs the person's click or key in this peek, one window each (no popup chains).
    on('input-event',(_e,input)=>{if(/^(mouseDown|keyDown|rawKeyDown|gestureTap|touchEnd)$/.test(input?.type))peek.gestureAt=Date.now()});
    wc.setWindowOpenHandler(({url:next})=>{if(safeWebURL(next)&&Date.now()-peek.gestureAt<5000){peek.gestureAt=0;setImmediate(()=>open(p,null,next))}return{action:'deny'}});
    owners.set(wc.id,{p,peek});
    list.push(peek);p.peekIndex=list.length-1;
    refresh(p);
    try{p.ui?.webContents.focus()}catch{}
    wc.loadURL(url).catch(()=>{});
    return true;
  }
  // Close the peek in front (all: every peek). Closing the front one keeps the keyboard where the person is looking.
  function close(p,all=false){
    const list=stack(p);if(!list.length)return false;
    clearOwnedMenu(p);
    const tab=origin(p);
    if(all)for(const x of list.splice(0))destroy(p,x);
    else{const [x]=list.splice(p.peekIndex,1);if(x)destroy(p,x)}
    p.peekIndex=Math.min(p.peekIndex,list.length-1);
    if(!list.length)ended(p);
    refresh(p);
    // all: «Add to board» goes on in the shell.
    if(!all)try{if(list.length)p.ui?.webContents.focus();else if(tab&&onScreen(p,tab.id))liveContents(tab)?.focus()}catch{}
    return true;
  }
  function drop(p,peek){
    const list=stack(p),i=list.indexOf(peek);if(i<0)return;
    clearOwnedMenu(p,peek);list.splice(i,1);detach(p,peek);
    if(i<p.peekIndex)p.peekIndex--;
    p.peekIndex=Math.min(p.peekIndex,list.length-1);
    if(!list.length)ended(p);
    refresh(p);
  }
  // The tab changed under the peeks. The layout runs again, or the shell would stay raised over the new page.
  function closeQuietly(p){const list=stack(p);if(!list.length)return;clearOwnedMenu(p);for(const x of list.splice(0))destroy(p,x);ended(p);refresh(p)}
  function switchTo(p,dir){
    const list=stack(p);if(list.length<2)return false;
    clearOwnedMenu(p);p.peekIndex=(p.peekIndex+(dir<0?-1:1)+list.length)%list.length;refresh(p);return true;
  }
  // Turn the peek in front into a tab with the same webContents (no reload). Answers the new tab id.
  function toTab(p,{resume=false}={}){
    const list=stack(p),peek=current(p);if(!peek||peek.wc.isDestroyed())return null;
    const base=origin(p);
    clearOwnedMenu(p,peek);list.splice(p.peekIndex,1);detach(p,peek);
    for(const x of list.splice(0))destroy(p,x);
    p.peekIndex=-1;p.peekLifecycleFocus=null;
    if(resume)resumeOrigin(p);
    p.peekOrigin=null;p.peekCovered=false;send(p);
    // The tab's icon is the one already read here (no second favicon event comes).
    if(peek.icon&&/^https?:/i.test(peek.favicon))rememberWindowIcon(p.iconData||(p.iconData=new Map()),peek.favicon,peek.icon);
    const id=newTab(p,peek.url,false,p.peekAccount,{adopt:peek.wc,adoptView:peek.view,title:peek.title,favicon:peek.favicon,opener:base});
    const t=p.tabs.find(x=>x.id===id);
    if(t&&noHistory()&&!p.private)t.historyVisit=rememberHistory(p,peek.url,peek.title);
    return{id,base};
  }
  // Pin the peek beside the tab it came from (split view, the origin in the start pane).
  function pin(p){
    const made=toTab(p,{resume:true});if(!made)return false;
    const {id,base}=made,t=p.tabs.find(x=>x.id===id);
    if(!base||!t||!p.tabs.includes(base))return true;
    t.groupId=base.groupId||null;t.pinned=!!base.pinned;
    p.tabs.splice(p.tabs.indexOf(t),1);p.tabs.splice(p.tabs.indexOf(base)+1,0,t);
    p.split={ids:[base.id,t.id],rtl:getStore?.()?.language!=='en'};
    p.activeId=t.id;showTab(p);p.activeId=base.id;showTab(p);notify(p);
    return true;
  }
  // view-layout.js: place the peek in front inside the card; anything behind it leaves the window.
  // Answers the view to stack on top of the shell, or null.
  function layout(p,area,scale=1){
    const list=stack(p);if(!list.length)return null;
    if(p.peekOrigin!==p.activeId&&!p.split?.ids?.includes(p.peekOrigin)){setImmediate(()=>closeQuietly(p));return null}
    p.peekScale=scale;p.peekCard=cardRect(area);
    const cur=current(p);
    for(const x of list)if(x!==cur){try{if(p.win.contentView.children.includes(x.view))p.win.contentView.removeChildView(x.view)}catch{}}
    try{cur.view.setBounds(viewRect(p.peekCard,scale))}catch{}
    // A KINAN dialog in the shell (ui/quick-peek.js says so) must not be hidden under the page.
    if(!cur.shown||p.peekCovered){try{if(p.win.contentView.children.includes(cur.view))p.win.contentView.removeChildView(cur.view)}catch{}return null}
    return cur.view;
  }
  function ownerOf(sender){const o=owners.get(sender?.id);return o&&o.peek.wc===sender&&!o.p.win?.isDestroyed()&&current(o.p)===o.peek?o:null}
  // Shell actions (ui/quick-peek.js through the kinan:quick-peek-action handle).
  function action(p,name,value){
    if(!stack(p).length)return false;
    if(name==='close')return close(p,value===true);
    if(name==='tab')return !!toTab(p);
    if(name==='pin')return pin(p);
    if(name==='next')return switchTo(p,1);
    if(name==='prev')return switchTo(p,-1);
    if(name==='shown'){const cur=current(p);if(cur&&!cur.shown){cur.shown=true;resizeView(p)}return true}
    if(name==='cover'){p.peekCovered=value===true;resizeView(p);return true}
    if(name==='focus'){const cur=current(p);try{cur?.wc.focus()}catch{}return true}
    return false;
  }
  return{open,close,closeQuietly,switchTo,toTab,pin,layout,ownerOf,action,state,syncMenuLayer:p=>resizeView(p),isOpen:p=>stack(p).length>0};
}
module.exports={createQuickPeek,cardRect,viewRect,hostOf,HEADER,MAX};
