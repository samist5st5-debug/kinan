'use strict';
// All floating tools use the same Glassline surface, independent of the main window/theme.
const path=require('node:path'),{pathToFileURL}=require('node:url');
const {applyFloatingMaterial}=require('./floating-material.js');
const {cornersOf}=require('./floating-corners.js');
// The tool cards (floating-panels.js) share floating-panel.js/.css; each has its own document so its sender is exact.
const FILES=Object.freeze({tabmenu:'floating-tabmenu.html',downloads:'floating-downloads.html',history:'floating-history.html',tools:'floating-tools.html',
 bookmarks:'floating-bookmarks.html',tabcard:'floating-tabcard.html',site:'floating-site.html',adblock:'floating-adblock.html','video-skip':'floating-video-skip.html',screenshot:'floating-screenshot.html'});
// getCorners: the main browser's corner setting (look.radius); each card's CSS scales its corners by it (floating:corners)
// and its click-through region (Windows) follows: the cards are the main window's popover shell (--r-lg), the tab hover
// card its .tab-preview (--r-md).
function createFloatingSurfaces({BrowserWindow,screen,getCorners=()=>'soft',reducedMotion=()=>false}){
 // Audit 2026-12-16 #12: one card of a kind per bar (key: owner bar id + kind), so a second floating bar never takes over
 // another bar's card and closing a bar closes only its own cards.
 const windows=new Map(),keyOf=(kind,owner)=>owner+'|'+kind;
 const matching=(kind,owner)=>[...windows.values()].filter(e=>(kind===undefined||e.kind===kind)&&(owner===undefined||owner===null||e.owner===owner));
 // Keep each tool next to its button and within the floating page in both directions.
 // The card hugs its rows: the page asks
 // for its height (surface-fit), up to the opening height.
 // the close motion's length: --t-fast (ui/kinan-motion.css §1), the card's km-win-out in floating-motion.css
 const LEAVE_MS=120;
 const SIZES=Object.freeze({tabmenu:{width:270,height:510},tabcard:{width:300,height:360},downloads:{width:400,height:460},history:{width:440,height:520},tools:{width:250,height:420},
  bookmarks:{width:400,height:500},site:{width:380,height:560},adblock:{width:360,height:420},'video-skip':{width:340,height:300},screenshot:{width:300,height:300}}),GAP=10;
 const radiusOf=kind=>{const c=cornersOf(getCorners());return kind==='tabcard'?c.hoverCard:c.sheet};
 const sendCorners=win=>{if(!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('floating:corners',cornersOf(getCorners()).name)};
 // Electron bounds and the unzoomed toolbar both use DIP, including on mixed-DPI displays.
 function layoutPanel(e){
  const {bar,page}=e.follow;
  if(bar.isDestroyed()||e.win.isDestroyed()||e.closing)return;
  const b=bar.getBounds(),a=screen.getDisplayMatching(b).workArea;
  const p=page&&!page.isDestroyed()&&page.isVisible()?page.getBounds():null;
  const size=SIZES[e.kind],left=Math.max(a.x,b.x),right=Math.min(a.x+a.width,b.x+b.width);
  const width=Math.min(size.width,right-left);
  const under=b.y+b.height+GAP,over=b.y-GAP;
  const bottom=Math.min(a.y+a.height,p?p.y+p.height:a.y+a.height);
  const top=Math.max(a.y,p?p.y:a.y);
  const below=bottom-Math.max(under,top),above=Math.min(over,bottom)-top;
  const want=Math.min(size.height,e.wanted??size.height);
  const up=below<Math.min(120,want)&&above>below;
  const height=Math.min(want,up?above:below);
  if(width<1||height<1){e.win.close();return}
  const x=Math.max(left,Math.min(b.x+e.offset+(e.rtl?e.buttonWidth-width:0),right-width));
  const edge=up?Math.min(over,bottom)-height:Math.max(under,top);
  const y=p&&Number.isFinite(e.follow.pageY)
   ?Math.max(top,Math.min(p.y+Math.round(e.follow.pageY),bottom-height)):edge;
  const old=e.win.getBounds();
  if(old.x!==x||old.y!==y||old.width!==width||old.height!==height)e.win.setBounds({x,y,width,height});
 }
 function watchPanel(e){
  const {bar,page,anchorOf}=e.follow;
  let revision=0,timer;
  function update(){
   layoutPanel(e);
   if(!anchorOf)return;
   const token=++revision;
   clearTimeout(timer);
   timer=setTimeout(async()=>{
    const box=await anchorOf(e,0);
    if(token===revision&&box&&!e.closing&&!bar.isDestroyed())place(e.win,box,e.rtl,e);
   },80);
  }
  const listeners=[[bar,'move'],[bar,'resize'],[page,'move'],[page,'resize'],[screen,'display-metrics-changed']];
  for(const [obj,event] of listeners)obj?.on?.(event,update);
  e.win.once('closed',()=>{revision++;clearTimeout(timer);for(const [obj,event] of listeners)obj?.removeListener?.(event,update)});
 }
 function place(win,anchor,rtl=false,entry=null){
  if(!anchor||win.isDestroyed())return;
  if(entry?.follow){
   if(entry.follow.bar.isDestroyed())return;
   entry.offset=anchor.x-entry.follow.bar.getBounds().x;
   entry.buttonWidth=anchor.width;entry.rtl=rtl;
   return layoutPanel(entry);
  }
  const a=screen.getDisplayMatching(anchor).workArea,{width:w,height:h}=win.getBounds();
  const below=anchor.y+anchor.height+GAP,above=anchor.y-h-GAP;
  const under=below+h<=a.y+a.height||above<a.y,y=under?below:above;
  if(entry)entry.above=!under;
  const x=rtl?anchor.x+anchor.width-w:anchor.x;
  win.setBounds({x:Math.round(Math.max(a.x,Math.min(x,a.x+a.width-w))),y:Math.round(Math.max(a.y,Math.min(y,a.y+a.height-h))),width:w,height:h});
 }
 // passive: the tab hover card, which never takes focus (the strip keeps the pointer and the keyboard) and does not close on
 // blur; it closes when the pointer leaves the tab (floating-tabs.js asks main: tab-card-hide).
 function show(kind,owner,anchor=null,{rtl=false,anchorAction='',passive=false,follow=null,menu=null}={}){
  if(!Object.hasOwn(FILES,kind))return Promise.resolve(false);
  const key=keyOf(kind,owner);let entry=windows.get(key);
  // Audit #8: a card that is already closing (its window closes asynchronously, on blur or by its ×) is not reused: a new
  // one opens in its place, or the press that reopened it showed nothing.
  if(entry&&!entry.win.isDestroyed()&&!entry.closing){entry.anchorAction=anchorAction;place(entry.win,anchor,rtl,entry);if(passive)entry.win.showInactive();else{entry.win.show();entry.win.focus()}return Promise.resolve(true)}
  const a=anchor?screen.getDisplayMatching(anchor).workArea:screen.getPrimaryDisplay().workArea,file=path.join(__dirname,FILES[kind]);
  const win=new BrowserWindow({show:false,resizable:false,...(passive?{focusable:false}:{}),width:Math.min(SIZES[kind].width,a.width),height:Math.min(SIZES[kind].height,a.height),frame:false,transparent:true,hasShadow:false,skipTaskbar:true,alwaysOnTop:true,backgroundColor:'#00000000',webPreferences:{preload:path.join(__dirname,'floating-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false}});
  entry={menu,follow,kind,owner,win,url:pathToFileURL(file).href,max:Math.min(SIZES[kind].height,a.height),above:false,closing:false,anchorAction};windows.set(key,entry);
  place(win,anchor,rtl,entry);
  if(follow)watchPanel(entry);
  win.setMenuBarVisibility(false);win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.on('dom-ready',()=>sendCorners(win));
  const dispose=applyFloatingMaterial(win,{radius:()=>radiusOf(kind)});entry.reshape=dispose.reshape;
  win.on('closed',()=>{dispose();if(windows.get(key)===entry)windows.delete(key)});
  win.on('close',()=>{entry.closing=true});
  if(!passive)win.on('blur',()=>leave(entry));
  return win.loadFile(file).then(()=>{if(win.isDestroyed())return false;if(passive)win.showInactive();else{win.show();win.focus()}return true}).catch(()=>{if(!win.isDestroyed())win.destroy();return false});
 }
 function sender(event){for(const entry of windows.values())if(!entry.win.isDestroyed()&&event?.sender===entry.win.webContents&&!event.sender.isDestroyed()&&event.sender.getURL()===entry.url&&event.senderFrame===event.sender.mainFrame)return entry;return null}
 function live(kind,owner){return matching(kind,owner).find(e=>!e.win.isDestroyed()&&!e.closing)||null}
 function contents(kind,owner){const e=live(kind,owner);return e&&!e.win.webContents.isDestroyed()?e.win.webContents:null}
 // The card's height follows its content (120px to its opening height); a card opened above the bar keeps its bottom edge.
 function fit(kind,height,owner){
  const e=live(kind,owner);if(!e||!Number.isFinite(height))return false;
  if(e.follow){e.wanted=Math.max(e.kind==='tabcard'||e.kind==='tabmenu'?40:120,Math.ceil(height));layoutPanel(e);return true}
  if(kind==='tabmenu'){
   const b=e.win.getBounds(),h=Math.min(e.max,Math.ceil(height));
   if(h>0&&h!==b.height)e.win.setBounds({...b,height:h,y:e.above?b.y+b.height-h:b.y});
   return true;
  }
  const b=e.win.getBounds(),h=Math.round(Math.max(kind==='tabcard'?40:120,Math.min(e.max,height))); // the tab hover card hugs its few lines
   if(Math.abs(b.height-h)<2)return true;
  e.win.setBounds({x:b.x,y:e.above?b.y+b.height-h:b.y,width:b.width,height:h});return true;
 }
 // The main browser's language changed: each open panel re-reads its text and moves to its bar's new reading start.
 // Audit #11: the card goes back under the button that opened it (anchorOf asks its bar where that button is now, in the new
 // direction), not to the edge of the whole bar.
 async function relocale(locale,anchorOf=async()=>null){
  for(const e of [...windows.values()]){if(e.win.isDestroyed()||e.win.webContents.isDestroyed()||e.closing)continue;
   if(e.kind==='tabmenu'){e.win.close();continue}
   e.win.webContents.send('floating:state',{locale});
   let anchor=null;try{anchor=await anchorOf(e)}catch{}
   if(!e.win.isDestroyed()&&e.follow&&!e.anchorAction)layoutPanel(e);else if(!e.win.isDestroyed())place(e.win,anchor,locale!=='en',e)}
 }
 // The corner setting changed: every open card redraws its corners and takes the matching region.
 function restyle(){for(const e of windows.values()){if(e.win.isDestroyed())continue;sendCorners(e.win);e.reshape?.()}}
 // Close motion (item 8): the card is marked closing at once (a reopen makes a new one, audit #8), told to leave
 // (floating-preload.js adds body.km-leave: floating-motion.css fades it out in --t-fast) and closed a beat later; a card
 // that is not on screen closes at once.
 function leave(e){
  if(e.win.isDestroyed())return;e.closing=true;if(e.leaving)return;e.leaving=true;
  if(reducedMotion()||!e.win.isVisible()||e.win.webContents.isDestroyed()){e.win.close();return}
  e.win.webContents.send('floating:leave');setTimeout(()=>{if(!e.win.isDestroyed())e.win.close()},LEAVE_MS);
 }
 function close(kind,owner){for(const e of matching(kind,owner))leave(e);return true}
 function dispose(){for(const e of [...windows.values()])if(!e.win.isDestroyed())e.win.destroy();windows.clear()}
 return{show,sender,contents,fit,relocale,restyle,close,dispose,entries:()=>[...windows.values()].filter(e=>!e.win.isDestroyed()&&!e.closing)};
}
module.exports={createFloatingSurfaces};
