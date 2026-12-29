'use strict';
// Own-window reusable bounded menu mirror. The UI shell remains in its
// existing native position. Only the wheel-capture preload is installed; no renderer API is exposed.
const path=require('node:path');
const fs=require('node:fs');
const {fileURLToPath,pathToFileURL}=require('node:url');
const {toShellMouse}=require('./chrome-input.js');
const ROOT_IDS=new Set(['menu','downloadsPopover','tabContext','toolbarMoreMenu','bookmarkBarMenu']);
const IDS=new Set([...ROOT_IDS,'kxSubmenu']);
const num=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
function clean(data){
 if(!data||typeof data!=='object'||!num(data.seq,1,Number.MAX_SAFE_INTEGER)||!data.rect||!Array.isArray(data.panels)||data.panels.length<1||data.panels.length>2)return null;
 const r=data.rect;if(!num(r.x,0,20000)||!num(r.y,0,20000)||!num(r.width,10,4000)||!num(r.height,10,4000))return null;
 const seen=new Set(),panels=[];
 for(const a of data.panels){if(!a||!IDS.has(a.id)||seen.has(a.id)||!Array.isArray(a.tree)||JSON.stringify(a.tree).length>512*1024||!num(a.x,-40,r.width)||!num(a.y,-40,r.height)||!num(a.width,1,r.width+40)||!num(a.height,1,r.height+40)||!num(a.scroll,0,100000))return null;seen.add(a.id);panels.push({id:a.id,tree:a.tree,x:a.x,y:a.y,width:a.width,height:a.height,scroll:a.scroll})}
 if(!ROOT_IDS.has(panels[0]?.id)||[...seen].filter(id=>ROOT_IDS.has(id)).length!==1)return null;
 if(seen.has('kxSubmenu')&&!seen.has('menu')&&!seen.has('tabContext'))return null;
 const vars={};for(const [k,v] of Object.entries(data.vars||{}).slice(0,500))if(/^--[a-z0-9-]{1,80}$/i.test(k)&&typeof v==='string'&&v.length<400&&!/url\s*\(|(?:javascript|file|https?):/i.test(v))vars[k]=v;
 const appearance={};for(const [k,v] of Object.entries(data.appearance||{}).slice(0,25))if(/^(data-look-[a-z-]+|data-font-weight|data-kx-side|data-vtabs-side|data-density)$/.test(k)&&typeof v==='string'&&/^[a-zA-Z0-9_-]{1,40}$/.test(v))appearance[k]=v;
 return{seq:data.seq,focusKey:/^\d{1,16}$/.test(String(data.focusKey||''))?String(data.focusKey):'',takesFocus:data.takesFocus===true,returnToPage:data.returnToPage===true,appearance,rect:{x:r.x,y:r.y,width:r.width,height:r.height},panels,vars,lang:data.lang==='ar'?'ar':'en',dir:data.dir==='rtl'?'rtl':'ltr',classes:String(data.classes||'').slice(0,4000).replace(/[^a-z0-9_\- ]/gi,'')};
}
function resourceGuard(uiDir){
 const canonical=p=>process.platform==='win32'?p.toLowerCase():p;
 const roots=[uiDir,path.join(uiDir,'..','assets')].flatMap(p=>{try{return [canonical(fs.realpathSync(p))+path.sep]}catch{return []}});
 return url=>{
  try{const u=new URL(url);if(u.protocol==='data:'||u.protocol==='blob:')return true;if(u.protocol!=='file:')return false;
   const resolved=canonical(fs.realpathSync(path.resolve(fileURLToPath(u))));return roots.some(r=>resolved.startsWith(r));
  }catch{return false}
 };
}
function cleanWheel(raw,epoch,data,now=Date.now()){
 if(!raw||typeof raw!=='object'||!Number.isSafeInteger(epoch)||epoch<=0||raw.epoch!==epoch||!data?.rect||!Array.isArray(data.panels))return null;
 if(!num(raw.at,now-300,now+50)||!num(raw.x,0,data.rect.width)||!num(raw.y,0,data.rect.height)||!num(raw.dx,-10000,10000)||!num(raw.dy,-10000,10000)||(!raw.dx&&!raw.dy))return null;
 const panel=data.panels.find(a=>a.id===raw.panel);
 if(!panel||!IDS.has(raw.panel)||raw.x<panel.x||raw.y<panel.y||raw.x>=panel.x+panel.width||raw.y>=panel.y+panel.height)return null;
 return{epoch,panel:raw.panel,x:raw.x,y:raw.y,dx:raw.dx,dy:raw.dy,at:raw.at};
}
function createMenuSurfaces({WebContentsView,uiDir}){
 const allowedResource=resourceGuard(uiDir),wheelURL=pathToFileURL(path.join(uiDir,'menu-surface.html')).href;
 function wheelOwner(p,on){const wc=p.menuSurfaceView?.webContents,epoch=on?p.menuSurfaceEpoch:0;if(!wc||wc.isDestroyed()||p.menuWheelEpoch===epoch)return;p.menuWheelEpoch=epoch;try{wc.send('kinan-menu-wheel-owner',epoch)}catch{p.menuWheelEpoch=null}}
 function drop(p){const v=p.menuSurfaceView;p.menuSurfaceView=null;p.menuWheelEpoch=null;p.menuSurfaceOpen=false;p.menuSurfaceData=null;p.menuSurfaceReady=null;if(!v)return;try{if(!p.win.isDestroyed())p.win.contentView.removeChildView(v)}catch{}try{if(!v.webContents.isDestroyed())v.webContents.close()}catch{}}
 function ensure(p){
  if(p.menuSurfaceView&&!p.menuSurfaceView.webContents.isDestroyed())return p.menuSurfaceView;
  const view=new WebContentsView({webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:true,devTools:false,partition:'kinan-menu-surface-'+p.win.id,preload:path.join(__dirname,'menu-surface-preload.js')}});
  const wc=view.webContents;
  wc.session.webRequest.onBeforeRequest({urls:['<all_urls>']},(details,callback)=>{
   callback({cancel:!allowedResource(details.url)});
  });
  wc.setWindowOpenHandler(()=>({action:'deny'}));wc.on('will-navigate',e=>e.preventDefault());wc.on('will-redirect',e=>e.preventDefault());
  wc.on('render-process-gone',()=>{if(p.menuSurfaceView===view)drop(p)});
  const valid=()=>p.menuSurfaceOpen&&p.menuSurfaceData&&p.menuSurfaceTabId===p.activeId&&p.menuSurfaceView===view&&!p.ui.webContents.isDestroyed()&&!p.win.isDestroyed()&&p.win.isFocused();
  const ownerStill=(token)=>valid()&&token===p.menuSurfaceEpoch;
  let press=null,queue=Promise.resolve(),pendingWheels=0;
  function cancelPress(){
   if(press?.dragStarted&&valid())try{p.ui.webContents.sendInputEvent({type:'mouseUp',x:-1,y:-1,button:press.button||'left',clickCount:1})}catch{}
   press=null;
  }
  async function hit(input,token){
   if(!ownerStill(token))return null;
   const b=view.getBounds(),z=wc.getZoomFactor()||1,id=p.menuSurfaceData.panels[0].id;
   const [mirror,source]=await Promise.all([
    wc.executeJavaScript('window.menuSurfaceHit('+JSON.stringify(input.x/z)+','+JSON.stringify(input.y/z)+')'),
    p.ui.webContents.executeJavaScript('KinanMenuSurface.hit('+JSON.stringify((input.x+b.x)/z)+','+JSON.stringify((input.y+b.y)/z)+','+JSON.stringify(id)+')')
   ]).catch(()=>[null,null]);
   if(!ownerStill(token)||!mirror?.key||mirror.key!==source?.key)return null
   return{key:source.key,drag:source.drag===true&&mirror.drag===true,b};
  }
  function send(input,b,held=null){
   const out=toShellMouse(input,b,held);if(out)try{p.ui.webContents.sendInputEvent(out)}catch{}
  }
  // Electron 45 does not emit before-mouse-event for mouseWheel. The scoped
  // preload IPC comes only from this exact local view and its actual wheel.
  wc.ipc.on('kinan-menu-wheel',(event,raw)=>{
   if(event.sender!==wc||event.senderFrame!==wc.mainFrame||wc.getURL()!==wheelURL||!valid()||p.overlayOpen||p.websiteFullscreen||!view.getVisible()||pendingWheels>=12)return;
   const token=p.menuSurfaceEpoch,packet=cleanWheel(raw,token,p.menuSurfaceData);
   if(!packet)return;
   pendingWheels++;
   queue=queue.then(async()=>{
    if(!ownerStill(token)||p.overlayOpen||p.websiteFullscreen||!view.getVisible()||!cleanWheel(packet,token,p.menuSurfaceData))return;
    const b=view.getBounds(),z=wc.getZoomFactor()||1,id=p.menuSurfaceData.panels[0].id;
    const x=(b.x+packet.x*z)/z,y=(b.y+packet.y*z)/z;
    if(!num(packet.x*z,0,b.width-1)||!num(packet.y*z,0,b.height-1))return;
    const ticket=await p.ui.webContents.executeJavaScript('KinanMenuSurface.armWheel('+[x,y,id,packet.panel,packet.dx,packet.dy].map(value=>JSON.stringify(value)).join(',')+')').catch(()=>0);
    if(!Number.isSafeInteger(ticket)||ticket<=0)return;
    if(!ownerStill(token)||p.overlayOpen||p.websiteFullscreen||!view.getVisible()||!cleanWheel(packet,token,p.menuSurfaceData)){
     void p.ui.webContents.executeJavaScript('KinanMenuSurface.cancelWheel('+ticket+',true)').catch(()=>{});return;
    }
    // DOM deltas are CSS pixels, native Electron deltas are opposite-signed
    // DIP; keep both axes/amount under the source's own zoom.
    try{p.ui.webContents.sendInputEvent({type:'mouseWheel',x:Math.round(x*z),y:Math.round(y*z),deltaX:Math.max(-10000,Math.min(10000,-packet.dx*z)),deltaY:Math.max(-10000,Math.min(10000,-packet.dy*z)),hasPreciseScrollingDeltas:true,canScroll:true})}catch{void p.ui.webContents.executeJavaScript('KinanMenuSurface.cancelWheel('+ticket+',true)').catch(()=>{});return}
    await p.ui.webContents.executeJavaScript('KinanMenuSurface.waitWheel('+ticket+')').catch(()=>false);
   }).catch(()=>{}).finally(()=>{pendingWheels--});
  });
  wc.on('before-mouse-event',(event,input)=>{
   if(!valid()||!input)return;
   const b=view.getBounds();
   if(!Number.isFinite(input.x)||!Number.isFinite(input.y)||input.x<0||input.y<0||input.x>=b.width||input.y>=b.height)return;
   const token=p.menuSurfaceEpoch;
   if(input.type==='mouseDown'){
    event.preventDefault();p.menuSurfaceHadFocus=true;if(!wc.isFocused())wc.focus();
    queue=queue.then(async()=>{cancelPress();const h=await hit(input,token);if(h)press={...h,token,button:input.button,first:input,dragStarted:false}}).catch(cancelPress);return;
   }
   if(input.type==='mouseUp'){
    event.preventDefault();queue=queue.then(async()=>{
     const saved=press,h=await hit(input,token);
     if(!saved||saved.token!==token||!h||saved.key!==h.key||saved.button!==input.button){cancelPress();return}
     press=null;
     if(saved.dragStarted){send(input,h.b);return}
     if(Math.hypot(input.x-saved.first.x,input.y-saved.first.y)>5)return;
     // The source checks its actual DOM again at dispatch, not just the older
     // mirror revision. Cosmetic progress updates may retain the same node.
     const z=wc.getZoomFactor()||1,id=p.menuSurfaceData.panels[0].id,x=(h.b.x+input.x)/z,y=(h.b.y+input.y)/z;
     const armed=await p.ui.webContents.executeJavaScript('KinanMenuSurface.armClick('+JSON.stringify(h.key)+','+JSON.stringify(x)+','+JSON.stringify(y)+','+JSON.stringify(id)+')').catch(()=>false);
     if(!armed||!ownerStill(token)){void p.ui.webContents.executeJavaScript('KinanMenuSurface.clearGuard()').catch(()=>{});return}
     send({...saved.first,x:input.x,y:input.y},h.b);send(input,h.b);
    }).catch(cancelPress);return;
   }
   if(input.type==='mouseMove'){
    queue=queue.then(async()=>{
     if(!ownerStill(token)){cancelPress();return}
     if(press&&Math.hypot(input.x-press.first.x,input.y-press.first.y)>5){
      const h=await hit(press.first,token);
      if(press.token!==token||!h||h.key!==press.key){cancelPress();return}
      if(press.drag&&!press.dragStarted){
       const z=wc.getZoomFactor()||1,id=p.menuSurfaceData.panels[0].id,x=(h.b.x+press.first.x)/z,y=(h.b.y+press.first.y)/z;
       const armed=await p.ui.webContents.executeJavaScript('KinanMenuSurface.armDrag('+JSON.stringify(h.key)+','+JSON.stringify(x)+','+JSON.stringify(y)+','+JSON.stringify(id)+')').catch(()=>false);
       if(!armed||!ownerStill(token)){cancelPress();return}
       send(press.first,h.b);press.dragStarted=true;
      }
      if(press.dragStarted){send(input,b,press.button);return}
     }
     send(input,b);
    }).catch(cancelPress);
   }
  });
  wc.on('before-input-event',(event,input)=>{
   if(!valid()||!wc.isFocused())return;
   const key=String(input.key||'').replace(/^Arrow/,'');
   if(!key||!['keyDown','keyUp'].includes(input.type))return;event.preventDefault();
   const token=p.menuSurfaceEpoch,sendKey=()=>{if(ownerStill(token))try{p.ui.webContents.sendInputEvent({type:input.type,keyCode:key,modifiers:input.modifiers||[]})}catch{}};
   queue=queue.then(async()=>{
    if(!ownerStill(token))return;
    if(key==='Enter'||key===' '||key==='Space'){
     const [a,b]=await Promise.all([wc.executeJavaScript('window.menuSurfaceFocusKey()'),p.ui.webContents.executeJavaScript('KinanMenuSurface.focusKey()')]).catch(()=>[null,null]);
     if(!a||a!==b||!ownerStill(token))return;
     const armed=await p.ui.webContents.executeJavaScript('KinanMenuSurface.armKey('+JSON.stringify(a)+')').catch(()=>false);if(!armed||!ownerStill(token))return;
     sendKey();
     // Electron forwards keydown but does not synthesize the Return char
     // needed for a button's default Enter activation. Replay that native
     // char only when the actual guarded source keydown was not handled.
     if(key==='Enter'&&input.type==='keyDown'){
      const ready=await p.ui.webContents.executeJavaScript('KinanMenuSurface.takeEnterChar('+JSON.stringify(a)+')').catch(()=>false);
      if(ready&&ownerStill(token))p.ui.webContents.sendInputEvent({type:'char',keyCode:'\r'});
     }
     return;
    }
    sendKey();
   }).catch(()=>{});
  });
  view.setBackgroundColor('#00000000');view.setVisible(false);view.kinanTransient=true;
  p.menuSurfaceView=view;p.menuSurfaceReady=new Promise(r=>{wc.once('did-finish-load',()=>r(true));wc.once('did-fail-load',()=>r(false))});
  void wc.loadFile(path.join(uiDir,'menu-surface.html')).catch(()=>{});
  p.win.contentView.addChildView(view);
  if(!p.menuSurfaceClosed){p.menuSurfaceClosed=true;p.win.once('closed',()=>drop(p));p.win.on('focus',()=>{if(p.menuSurfaceOpen&&p.menuSurfaceTabId===p.activeId&&!p.overlayOpen&&!p.websiteFullscreen)wheelOwner(p,true)});p.win.on('blur',()=>{p.menuSurfaceEpoch=(p.menuSurfaceEpoch||0)+1;wheelOwner(p,false);cancelPress();if(!p.ui.webContents.isDestroyed())void p.ui.webContents.executeJavaScript('KinanMenuSurface.onWindowBlur()').catch(()=>{})})}
  return view;
 }
 function onLayout(p){
  if(p.menuSurfaceOpen&&(p.menuSurfaceTabId!==p.activeId||p.overlayOpen||p.websiteFullscreen)){
   const switched=p.menuSurfaceTabId!==p.activeId||p.websiteFullscreen;hide(p);
   if(switched&&!p.ui.webContents.isDestroyed())void p.ui.webContents.executeJavaScript('KinanMenuSurface.invalidate()').catch(()=>{});
   return;
  }
  const v=p.menuSurfaceView;if(!v||!p.menuSurfaceOpen||p.win.isDestroyed()||v.webContents.isDestroyed())return;
  const kids=p.win.contentView.children;if(kids.at(-1)!==v)p.win.contentView.addChildView(v);
 }
 function hide(p){p.menuSurfaceSeq=(p.menuSurfaceSeq||0)+1;p.menuSurfaceEpoch=(p.menuSurfaceEpoch||0)+1;const v=p.menuSurfaceView;const wasOpen=p.menuSurfaceOpen,hadFocus=p.menuSurfaceHadFocus,returnToPage=p.menuSurfaceData?.returnToPage,tabId=p.menuSurfaceTabId;p.menuSurfaceOpen=false;p.menuSurfaceData=null;p.menuSurfaceTabId=null;p.menuSurfaceHeld=null;p.menuSurfaceHadFocus=false;
  if(v&&!v.webContents.isDestroyed()){wheelOwner(p,false);v.setVisible(false);void v.webContents.executeJavaScript('window.clearMenuSurface?.()').catch(()=>{});}
  if(wasOpen&&hadFocus&&!p.ui.webContents.isDestroyed()){
   const page=p.tabs?.find(t=>t.id===tabId)?.view?.webContents;
   if(returnToPage&&p.activeId===tabId&&!p.overlayOpen&&page&&!page.isDestroyed())page.focus();
   else p.ui.webContents.focus();
  }
  return true;
 }
 async function show(p,raw){
  const data=clean(raw),tab=p.tabs?.find(t=>t.id===p.activeId);
  if(!data||p.win.isDestroyed()||p.overlayOpen||p.websiteFullscreen||!tab?.view?.webContents||tab.view.webContents.isDestroyed()||!/^https?:/.test(String(tab.url)))return false;
  const ownerId=p.activeId;
  const [width,height]=p.win.getContentSize(),zoom=p.ui.webContents.getZoomFactor()||1,b={x:Math.round(data.rect.x*zoom),y:Math.round(data.rect.y*zoom),width:Math.ceil(data.rect.width*zoom),height:Math.ceil(data.rect.height*zoom)};
  if(b.x<0||b.y<0||b.x+b.width>width+2||b.y+b.height>height+2)return false;
  const geom=JSON.stringify([b,ownerId,data.panels[0].id]);if(!p.menuSurfaceOpen||p.menuSurfaceGeometry!==geom){p.menuSurfaceGeometry=geom;p.menuSurfaceEpoch=(p.menuSurfaceEpoch||0)+1}
  const seq=p.menuSurfaceSeq=(p.menuSurfaceSeq||0)+1,v=ensure(p),wc=v.webContents;
  if(!await p.menuSurfaceReady||seq!==p.menuSurfaceSeq||wc.isDestroyed())return false;
  if(wc.getZoomFactor()!==zoom)wc.setZoomFactor(zoom);const old=v.getBounds();if(old.x!==b.x||old.y!==b.y||old.width!==b.width||old.height!==b.height)v.setBounds(b);
  const ok=await wc.executeJavaScript('window.renderMenuSurface('+JSON.stringify(data)+')').catch(()=>false);
  if(!ok||seq!==p.menuSurfaceSeq||ownerId!==p.activeId||wc.isDestroyed()||p.win.isDestroyed()||p.overlayOpen||p.websiteFullscreen)return false;
  const first=!p.menuSurfaceOpen;p.menuSurfaceOpen=true;p.menuSurfaceData=data;p.menuSurfaceTabId=ownerId;
  onLayout(p);if(!p.menuSurfaceOpen||p.menuSurfaceView!==v||p.overlayOpen)return false;wheelOwner(p,p.win.isFocused());v.setVisible(true);if(first){p.menuSurfaceHadFocus=data.takesFocus;if(data.takesFocus)wc.focus()}return true;
 }
 return{show,hide,onLayout};
}
module.exports={createMenuSurfaces,clean,resourceGuard,cleanWheel};
