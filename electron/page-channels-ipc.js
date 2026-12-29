'use strict';
const {fileErrorCode}=require('./error-log.js');const {liveStore}=require('./live-store.js');
// Page channels IPC (the channels web pages and page helpers send: autofill offers and suggestions, form candidates, field history, media context menu, ad blocker scripts, fullscreen, zoom and overlay wheel, control click, link intent), moved out of main.js. Every channel looks its owner up first (findPageOwner/autofillOwner); scripts/ipc-surface-qa.js checks that for this module too. Changes from the main.js code: the listener registration is the injected onPage, and the field memory is read through its object.
const AUTOFILL=require('./vault/autofill-policy.js');
const FIELD_HISTORY=require('./vault/field-history.js');
const VAULT=require('./vault/secure-vault.js');
const crypto=require('node:crypto');
const {toShellMouse}=require('./chrome-input.js');
const ZOOM=require('./browser-zoom.js');
const {bundleScriptlets}=require('./adblock/scriptlet-bundle.js');
const bundles=new WeakMap();
// URL -> matched scriptlet list, kept per ad-block engine instance so an engine
// update cannot serve a stale list. This makes the synchronous document-start
// lookup O(1) on repeat visits instead of re-running rule matching.
const scriptLists=new WeakMap();
const PROFILE=new Set(['contact','address']);
// A sign-in waits for proof that it worked before the save offer shows (see watchLoginOutcome in page-preload.js).
const LOGIN_PROOF_MS=120000;

// onPage(name,fn)   main's listener registration for page channels, injected: the module registers nothing on its own
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerPageChannelsIpc({onPage,showOffer,isDark=()=>false,setWebsiteFullscreen,getStore,getAdBlocker,adBlockOn,blockingOffForPage,fieldMemory,findPageOwner,findBrowserPageOwner=findPageOwner,matchingVault,nativeText,safeWebURL,saveVault,securityFlagged=()=>false,permissionState=()=>'denied',showPageContextMenu,vaultEntries,getQuickPeek=()=>null,floatingPeek=()=>false}){
 showOffer??=require("./vault/offer-window.js").showOffer;
 const store=liveStore(getStore);
// A site on the harmful list (security-pages.js) never has what its forms hold remembered or offered back, even after
// the person proceeded to it for the session: no save offer, no autofill, no field memory.
const harmful=url=>{try{return securityFlagged(String(url||''))===true}catch{return false}};
function autofillOwner(sender,forSelection=false){
 const owner=findPageOwner(sender);
 return owner&&(forSelection||!owner.p.private)&&owner.tab.id===owner.p.activeId&&AUTOFILL.webOrigin(sender.getURL())?owner:null;
}
// Autofill in iframes (audit 2026-12-06): a sign-in or card form inside a frame asks from that frame. It is matched by
// the frame's OWN origin and answered in that frame only (an offer is bound to the frame that asked), so the top page
// or another frame never receives what was meant for it. A frame without a web origin (about:blank, srcdoc,
// sandboxed) gets nothing. Events without a frame (the top page in older callers) keep the page's own address.
const askingFrame=event=>{try{const f=event.senderFrame;return f&&typeof f.url==='string'?f:null}catch{return null}};
const frameURL=event=>{const f=askingFrame(event);return f?f.url:event.sender.getURL()};
const frameKey=event=>{const f=askingFrame(event);return f&&Number.isInteger(f.processId)?f.processId+':'+f.routingId:'top'};
// The renderer may reuse routing IDs for another document at the same origin.
function offerDocument(event){
 try{
  const frame=event.senderFrame;
  if(frame===undefined)return 'top';
  if(!frame||frame.detached||frame.isDestroyed?.())return null;
  return JSON.stringify([frameKey(event),frame.frameToken||'']);
 }catch{return null}
}
const isTopFrame=(wc,frame)=>!frame||(wc.mainFrame?frame===wc.mainFrame:!frame.parent);
function canAnchorOffer(wc,frame,origin){
 if(isTopFrame(wc,frame))return true;
 try{
  for(let current=frame,depth=0;current&&depth<=6;current=current.parent,depth++){
   if(current.detached||AUTOFILL.webOrigin(current.url)!==origin)return false;
   if(current===wc.mainFrame)return true;
  }
 }catch{}
 return false;
}
function embeddedIdentity(frame){
 try{
  if(!frame?.parent||frame.detached||!Number.isInteger(frame.frameTreeNodeId))return null;
  const ancestors=[];
  for(let parent=frame.parent;parent;parent=parent.parent){
   if(!Number.isInteger(parent.frameTreeNodeId)||typeof parent.frameToken!=='string'||!parent.frameToken)return null;
   ancestors.push([parent.frameTreeNodeId,parent.frameToken,parent.url]);
  }
  return JSON.stringify([frame.frameTreeNodeId,ancestors]);
 }catch{return null}
}
function loginUsernameFor(event,owner,origin){
 const frame=askingFrame(event);
 if(isTopFrame(event.sender,frame))return owner.tab.loginUsername;
 const identity=embeddedIdentity(frame);
 if(!identity)return null;
 const step=owner.tab.embeddedLoginUsernames?.get(identity);
 return step?.origin===origin?step:null;
}
function replyInFrame(event,channel,data){
 const f=askingFrame(event);
 if(f&&typeof f.send==='function'){try{if(!f.isDestroyed?.())f.send(channel,data)}catch{}return} // never the top frame instead
 event.sender.send(channel,data);
}
function present(event,owner,info,rows,fieldRect){
 const {p,tab}=owner,wc=event.sender,frame=askingFrame(event);
 const offer=tab.autofillOffer={...info,private:!!p.private,at:Date.now(),cancel,frame};
 const hooks=[];
 let hide,timer,highlight=-1;
 function keyboard(event,input){
  if(!hide?.highlight||offer.approved||input.type!=='keyDown'||input.isComposing||
   input.control||input.alt||input.meta||input.shift)return;
  if(input.key==='Escape'){event.preventDefault();cancel();return}
  if(input.key==='ArrowDown'||input.key==='ArrowUp'){
   const step=input.key==='ArrowDown'?1:-1;
   const next=highlight<0?(step>0?0:rows.length-1):(highlight+step+rows.length)%rows.length;
   if(hide.highlight(next)){highlight=next;event.preventDefault()}
  }else if(input.key==='Enter'&&highlight>=0){
   event.preventDefault();
   choose(highlight);
  }
 }
 wc.on?.('before-input-event',keyboard);
 function cancel(){
  if(tab.autofillOffer===offer)tab.autofillOffer=null;
  clearTimeout(timer);
  wc.removeListener?.("before-input-event",keyboard);
  for(const [target,name] of hooks)target.removeListener(name,cancel);
  const close=hide;hide=null;close?.();
 }
 function watch(target,names){
  for(const name of names)if(target?.once){hooks.push([target,name]);target.once(name,cancel)}
 }
 watch(wc,['did-start-navigation','destroyed','blur','render-process-gone']);
 watch(p.win,['blur','move','resize','hide','closed']);
 timer=setTimeout(cancel,30000);
 timer.unref();
 function choose(index){
  const current=autofillOwner(wc,true);
  if(tab.autofillOffer!==offer||offer.approved||current?.tab!==tab||current.p!==p||!!p.private!==offer.private||
   store.autofillEnabled===false||Date.now()-offer.at>30000||harmful(info.origin)||
   offerDocument(event)!==info.documentKey||askingFrame(event)!==frame||
   AUTOFILL.webOrigin(frameURL(event))!==info.origin)return cancel();
  const selected=info.offers[index];if(!selected)return cancel();
  offer.approved=selected.token;
  const close=hide;hide=null;close?.();
  replyInFrame(event,'kinan:page-autofill-choice',{requestId:info.requestId,token:selected.token});
 }
 try{
  const anchored=!!fieldRect&&canAnchorOffer(wc,frame,info.origin);
  hide=showOffer({parent:p.win,origin:info.origin,rows,choose,cancel,manage(){
    if(tab.autofillOffer!==offer||autofillOwner(wc)?.tab!==tab)return cancel();
    cancel();p.win.webContents.send('kinan:command','passwords');p.win.webContents.focus();
   },
   view:anchored?tab.view?.getBounds?.():null,field:anchored?fieldRect:null,zoom:anchored?wc.getZoomFactor?.():1,
   language:store.language,prefs:store.uiPreferences,generate:!!info.generate,login:info.category==='password'&&!info.generate});
 }catch{cancel()}
}
onPage('kinan:page-autofill-dismiss',(event,payload={})=>{
 const owner=findPageOwner(event.sender),offer=owner?.tab.autofillOffer;
 if(offer&&offer.frame===askingFrame(event)&&offer.requestId===payload.requestId&&offer.documentKey===offerDocument(event))offer.cancel();
});
onPage('kinan:page-autofill-request',(event,payload={})=>{
 const owner=autofillOwner(event.sender,true);if(!owner||store.autofillEnabled===false)return;
 const category=payload.category,requestId=String(payload.requestId||'').slice(0,80);
 const documentKey=offerDocument(event);
 if(!documentKey||!Object.hasOwn(AUTOFILL.FIELDS,category)||!requestId)return;
 owner.tab.autofillOffer?.cancel();
 const origin=AUTOFILL.webOrigin(frameURL(event));
 // Vault suggestions and generated passwords are only offered to a secure document.
 if(!origin?.startsWith('https:')||harmful(origin))return;
 if(owner.p.private&&(payload.generate===true||!isTopFrame(event.sender,askingFrame(event))||
  AUTOFILL.webOrigin(event.sender.getURL())!==origin))return;
 if(payload.generate===true){
  // A new-password field: offer a strong password (made in the page helper). Only where saving is on.
  if(category!=='password'||store.autoSavePasswords===false||AUTOFILL.neverSave(store.autofillNeverSites,origin))return;
  present(event,owner,{requestId,category,origin,documentKey,generate:true,offers:[{token:crypto.randomUUID()}]},[{label:nativeText('vaultUseStrong')}],payload.fieldRect);
  return;
 }
 // Saved contact / address / card / travel data is offered in a field only when it has a value for that
 // very field (a phone field never offers an entry with no phone), labelled with that value. The site
 // the entry was first saved on is never shown.
 const field=category!=='password'&&AUTOFILL.FIELDS[category].includes(payload.field)?payload.field:'';
 const valueFor=entry=>field?String(AUTOFILL.fillValues(entry.category,entry)[field]||'').trim():'';
 // Contact and address entries are one profile family: a name, email or street field offers both kinds.
 const family=PROFILE.has(category)?[...PROFILE]:[category];
 let matches=family.flatMap(kind=>matchingVault(origin,kind))
  .filter(entry=>!field||valueFor(entry))
  .filter(entry=>!owner.p.private||category!=='password'||AUTOFILL.webOrigin(entry.origin)===origin).sort((a,b)=>(b.lastUsedAt||0)-(a.lastUsedAt||0));
 // Password step of a two-step sign-in (Google): only the login of the account given on the step before, when one is saved.
 const step=loginUsernameFor(event,owner,origin);
 if(category==='password'&&step&&Date.now()-step.at<300000&&AUTOFILL.sameSite(step.origin,origin)){
  const same=matches.filter(entry=>String(entry.username||'').toLowerCase()===step.username.toLowerCase());
  if(same.length)matches=same;
 }
 matches=matches.slice(0,12);
 const describe=entry=>{
  if(entry.category==='password'){
   const label=String(AUTOFILL.label(entry)||'');
   return {label:/^\p{Nd}{7,20}$/u.test(label)?'•••• '+label.slice(-4):label,detail:'••••••••'};
  }
  const whole=String(AUTOFILL.label(entry)||'');
  if(!field||entry.category==='payment'||entry.category==='travel')return {label:whole,detail:''};
  const own=valueFor(entry);return {label:own,detail:''};
 };
 const offers=matches.map(entry=>({token:crypto.randomUUID(),id:entry.id,...describe(entry)}));
 if(!offers.length)return replyInFrame(event,'kinan:page-autofill-suggestions',{requestId,category,suggestions:[]});
 present(event,owner,{requestId,origin,category,offers,documentKey},offers.map(({label,detail})=>({label,detail})),payload.fieldRect);
});
onPage('kinan:page-autofill-select',(event,payload={})=>{
 const owner=autofillOwner(event.sender,true);if(!owner||store.autofillEnabled===false)return;
 const offer=owner.tab.autofillOffer;
 if(!offer||!!owner.p.private!==offer.private||offer.frame!==askingFrame(event)||offer.requestId!==payload.requestId||offer.documentKey!==offerDocument(event))return;
 if(Date.now()-offer.at>30000||offer.origin!==AUTOFILL.webOrigin(frameURL(event))||harmful(offer.origin)){
  offer.cancel();
  return;
 }
 if(!offer.approved||offer.approved!==payload.token)return;
 const selected=offer.offers.find(x=>x.token===payload.token);if(!selected)return;
 offer.cancel();
 if(offer.generate){
  if(store.autoSavePasswords!==false&&!AUTOFILL.neverSave(store.autofillNeverSites,offer.origin))
   replyInFrame(event,'kinan:page-autofill-generate',{requestId:offer.requestId});
  return;
 }
 const sameKind=c=>c===offer.category||(PROFILE.has(c)&&PROFILE.has(offer.category));
 const entries=vaultEntries(),entry=entries.find(x=>x.id===selected.id&&sameKind(x.category));
 if(!entry||(offer.category==='password'&&!AUTOFILL.sameSite(entry.origin,offer.origin)))return;
 if(owner.p.private){
  if(!isTopFrame(event.sender,askingFrame(event))||AUTOFILL.webOrigin(event.sender.getURL())!==offer.origin||
   (offer.category==='password'&&AUTOFILL.webOrigin(entry.origin)!==offer.origin))return;
 }else{entry.lastUsedAt=Date.now();void saveVault(entries)}
 replyInFrame(event,'kinan:page-autofill-data',{requestId:offer.requestId,values:AUTOFILL.fillValues(entry.category,entry)});
});
// Picture in picture (page-preload.js). Settings: keep the PiP video playing when the site pauses it (default on).
onPage('kinan:page-pip-settings',event=>{event.returnValue=findPageOwner(event.sender)?{keepPlaying:store.pipKeepPlaying!==false}:{}});
// Chromium allows one PiP window: a PiP from another page closes the previous one, so say so once it happens (bug 15).
// The previous page's leave may arrive just before or after the new page's enter.
const pip={holder:0,leftBy:0,leftAt:0},reopenAt=new WeakMap();
onPage('kinan:page-pip',(event,state)=>{
 const id=event.sender.id;
 if(state?.on===true){const replaced=pip.holder&&pip.holder!==id||!pip.holder&&pip.leftBy&&pip.leftBy!==id&&Date.now()-pip.leftAt<1500;pip.holder=id;
  if(replaced){const owner=findPageOwner(event.sender);if(owner&&!owner.p.win.isDestroyed())owner.p.win.webContents.send('kinan:media-save-error','pipReplaced')}}
 else if(state?.on===false){if(pip.holder===id)pip.holder=0;pip.leftBy=id;pip.leftAt=Date.now()}
});
// The picture changed shape inside one stream and the PiP window kept the old one (bug 16): leave and enter PiP again
// in that frame, at most once a second.
onPage('kinan:page-pip-reopen',event=>{
 if(!findPageOwner(event.sender))return;const frame=event.senderFrame;if(!frame||frame.isDestroyed?.())return;const last=reopenAt.get(frame)||0;if(Date.now()-last<1000)return;reopenAt.set(frame,Date.now());
 frame.executeJavaScript('(async()=>{const v=document.pictureInPictureElement;if(!v)return false;await document.exitPictureInPicture();await v.requestPictureInPicture();return true})().catch(()=>false)',true).catch(()=>{});
});
onPage('kinan:page-media-context',(event,params)=>{
 const owner=findPageOwner(event.sender);if(!owner||owner.tab.id!==owner.p.activeId||!['image','video','audio'].includes(params?.mediaType))return;
 if(!Number.isFinite(params.x)||!Number.isFinite(params.y)||params.x<0||params.y<0)return;
 owner.tab.mediaContextAt=Date.now();if(params.hint===true)return; // the page claims this right-click; its menu follows
 const src=String(params.srcURL||'');if(src.length>3*1024*1024)return;
 const info={x:Math.round(params.x),y:Math.round(params.y),srcURL:src,mediaType:params.mediaType,mediaFlags:{canSave:params.canSave===true},frame:event.senderFrame,pageCoordinates:true};
 if(params.drm===true)info.mediaFlags.drm=true;
 for(const k of ['isLooping','isControlsVisible','isShowingPictureInPicture','canShowPictureInPicture'])if(typeof params.flags?.[k]==='boolean')info.mediaFlags[k]=params.flags[k];const link=String(params.linkURL||'');if(link&&link.length<4096&&safeWebURL(link))info.linkURL=link;
 showPageContextMenu(owner.p,owner.tab,info);
});
// navigator.permissions.query in a tab's page or one of its frames (page-preload.js): what KINAN would answer for
// the asking frame's own origin, granted / denied / prompt (downloads-controller.js permissionState). Synchronous so
// the page's promise resolves with it; anything but a tab's own page (Hark, helpers) keeps Chromium's denied.
const QUERY_NAMES=new Set(['geolocation','notifications','camera','microphone','clipboard-read']),QUERY_STATES=new Set(['granted','denied','prompt']);
onPage('kinan:page-permission-state',(event,name)=>{
 let state='denied';
 try{
  if(!findPageOwner(event.sender)||typeof name!=='string'||!QUERY_NAMES.has(name))return;
  const origin=String(event.senderFrame?.origin||'');if(!/^https?:\/\//.test(origin)||origin.length>2048)return;
  const answer=permissionState(event.sender,origin,name);if(QUERY_STATES.has(answer))state=answer;
 }catch{}finally{event.returnValue=state}
});
// Synchronous so the page preload can run uBlock scriptlets at document start,
// before the site's own scripts (e.g. YouTube's ad payloads). Code comes only
// from the bundled scriptlet library; see adblock-engine.js.
onPage('kinan:page-adblock-scripts',(event,href)=>{
  let scripts=[];
  try{
    if(!findBrowserPageOwner(event.sender)||!adBlockOn())return;
    if(blockingOffForPage(event.sender.id,href))return;
    const frame=String(event.senderFrame?.url||''),url=/^https?:\/\//.test(frame)?frame:String(href||'');
    if(!/^https?:\/\//.test(url)||url.length>8192)return;
    // One script with each scriptlet in its own scope (scriptlet-bundle.js); the engine keeps the list per host,
    // so the bundle is kept per list.
    const engine=getAdBlocker();
    let lists=scriptLists.get(engine);
    if(!lists){lists=new Map();scriptLists.set(engine,lists)}
    if(!lists.has(url)){
     if(lists.size>=256)lists.delete(lists.keys().next().value);
     lists.set(url,engine.scripts(url));
    }
    const list=lists.get(url);
    let bundle=bundles.get(list);if(bundle===undefined){bundle=bundleScriptlets(Array.isArray(list)?list.filter(x=>typeof x==='string').slice(0,200):[]);if(list&&typeof list==='object')bundles.set(list,bundle)}
    scripts=bundle?[bundle]:[];
  }catch(error){console.warn('page-adblock-scripts failed:',fileErrorCode(error))}finally{event.returnValue=scripts}
});
onPage('kinan:page-adblock-request',(event,tokens)=>{
  const owner=findBrowserPageOwner(event.sender);if(!owner)return;
  const safeTokens={};for(const key of ['classes','ids'])safeTokens[key]=Array.isArray(tokens?.[key])?tokens[key].filter(x=>typeof x==='string'&&x.length<160).slice(0,4000):[];
  if(blockingOffForPage(event.sender.id)){event.reply('kinan:page-adblock-state',{enabled:false});return}
  event.reply('kinan:page-adblock-state',{enabled:adBlockOn(),css:getAdBlocker()?.cosmetics(event.senderFrame?.url||event.sender.getURL(),safeTokens)||''});
});
onPage('kinan:page-fullscreen',(event,payload)=>{
  const owner=findPageOwner(event.sender);
  if(!owner||owner.tab.id!==owner.p.activeId||typeof payload?.active!=='boolean')return;
  setWebsiteFullscreen(owner.p,payload.active,owner.tab.id);
});
onPage('kinan:page-zoom-wheel',(event,payload)=>{
  if(payload?.direction!==1&&payload?.direction!==-1)return;
  const owner=findBrowserPageOwner(event.sender);
  if(owner?.floatingZoom)return owner.floatingZoom(payload.direction);
  if(!owner||owner.tab.id!==owner.p.activeId)return;
  ZOOM.step(payload.direction,owner.p);
});
onPage('kinan:chrome-overlay-wheel',(event,payload)=>{
  const owner=findPageOwner(event.sender);if(!owner)return;
  // A page that forwards a wheel the shell will not take (no panel raised over it, or it is not the active tab) is
  // told to keep its wheel: one notch is lost instead of every wheel from then on (scripts/wheel-scroll-qa.js).
  if(!owner.p.overlayOpen||owner.p.overlayPassive||owner.p.activeId!==owner.tab.id){
    try{if(!event.sender.isDestroyed?.())event.sender.send('kinan:chrome-overlay',false)}catch{}
    if(owner.p.chromeWheelTarget===event.sender)owner.p.chromeWheelTarget=null;
    return;
  }
  if(!payload||
    ![payload.x,payload.y,payload.deltaX,payload.deltaY].every(Number.isFinite)||
    ![0,1,2].includes(payload.deltaMode)||Math.abs(payload.deltaX)>100000||Math.abs(payload.deltaY)>100000)return;
  const bounds=owner.tab.view.getBounds(),zoom=event.sender.getZoomFactor();
  const point=toShellMouse({type:'mouseMove',x:payload.x*zoom,y:payload.y*zoom},bounds);if(!point)return;
  const unit=payload.deltaMode===1?16:payload.deltaMode===2?bounds.height:1;
  const modifiers=['shift','control','alt','meta'].filter(key=>payload[key]===true);
  owner.p.ui.webContents.sendInputEvent({type:'mouseWheel',x:point.x,y:point.y,
    deltaX:-payload.deltaX*unit,deltaY:-payload.deltaY*unit,modifiers,canScroll:true});
});
onPage('kinan:page-control-click',(event,payload)=>{
  // Constant-time acknowledgement, before a site's pointer/click handler can
  // synchronously call window.open. No disk/network/decryption in this path.
  // The click may come from any frame of the page (the helper runs in subframes too): remember which frame's
  // origin and what kind of element, for popup-policy.js.
  // The page waits on this synchronous reply: it is set in finally, so a throw here never hangs the page.
  let reply=false;
  try{
  const owner=findBrowserPageOwner(event.sender);
  if(owner){
   reply={ok:true,noPing:store.stripTracking!==false};
   owner.tab.controlClickAt=Date.now();
   const frame=event.senderFrame,top=!frame||!frame.parent;
   // The frame's security origin (an about:blank or srcdoc frame has its parent's), not just its address.
   let frameOrigin='';try{frameOrigin=String(frame?.origin||'');if(!/^https?:\/\//.test(frameOrigin))frameOrigin=new URL(String(frame?.url||'')).origin}catch{}
   owner.tab.controlClick={frame:/^https?:\/\//.test(frameOrigin)?frameOrigin:'',top:!!top,
    kind:['control','clickable','plain'].includes(payload?.kind)?payload.kind:'control'};
  }
  }catch(error){console.warn('page-control-click failed:',fileErrorCode(error))}finally{event.returnValue=reply}
});
onPage('kinan:page-link-intent',(event,payload)=>{
  const owner=findBrowserPageOwner(event.sender),url=payload?.url;
  if(!owner||typeof url!=='string'||url.length>8192||!safeWebURL(url))return;
  // Any link the person clicks may navigate the tab (never blocked as a redirect); one that opens a window is also
  // the popup intent (the old message had no "open" and was only sent for those).
  owner.tab.navIntent={url,at:Date.now()};
  if(payload?.open!==false)owner.tab.popupIntent={url,at:Date.now(),route:payload?.route===true};
});
// Quick Peek: Alt+click / long press on a link (page-preload.js). The sender is a tab's page, or a peek's own page
// (a peek opened from inside a peek joins the stack). The link's rectangle becomes window pixels for the grow-in.
onPage('kinan:page-quick-peek',(event,payload)=>{
  const peeks=typeof getQuickPeek==='function'?getQuickPeek():null,url=payload?.url;
  if(!peeks||typeof url!=='string'||url.length>8192||!safeWebURL(url))return;
  const tabOwner=findPageOwner(event.sender),peekOwner=tabOwner?null:peeks.ownerOf(event.sender);
  const owner=tabOwner||peekOwner;
  // A floating page (no tab to lay a card over): its own floating window (floating-browser-feature.js peek, which checks
  // that the sender is one of its pages).
  if(!owner&&floatingPeek(event.sender,url))return;
  if(!owner)return;
  let from=null;const r=payload.rect;
  if(tabOwner&&r&&[r.x,r.y,r.width,r.height].every(Number.isFinite)){
    try{const b=tabOwner.tab.view.getBounds(),z=event.sender.getZoomFactor?.()||1;from={x:b.x+r.x*z,y:b.y+r.y*z,width:r.width*z,height:r.height*z}}catch{}
  }
  peeks.open(owner.p,tabOwner?owner.tab:null,url,from);
});
onPage('kinan:page-field-history-save',(event,payload={})=>{
 const owner=findPageOwner(event.sender);if(!owner||!fieldMemory.enabledFor(owner.p))return;
 const origin=AUTOFILL.webOrigin(frameURL(event));
 if(!origin||payload.origin!==origin||!Array.isArray(payload.fields)||harmful(origin))return;
 const next=FIELD_HISTORY.record(fieldMemory.memory,origin,payload.fields);
 if(next!==fieldMemory.memory){fieldMemory.memory=next;fieldMemory.save()}
});
onPage('kinan:page-field-history-request',(event,payload={})=>{
 const owner=findPageOwner(event.sender);if(!owner)return;
 if(owner.p.private){
  const top=AUTOFILL.webOrigin(event.sender.getURL());
  if(store.fieldHistoryEnabled===false||owner.tab.id!==owner.p.activeId||!top?.startsWith('https:')||
   !isTopFrame(event.sender,askingFrame(event))||top!==AUTOFILL.webOrigin(frameURL(event)))return;
 }else if(!fieldMemory.enabledFor(owner.p))return;
 const requestId=String(payload.requestId||'').slice(0,80),origin=AUTOFILL.webOrigin(frameURL(event));
 if(!requestId||!origin||harmful(origin)||typeof payload.key!=='string')return;
 const values=FIELD_HISTORY.suggest(fieldMemory.memory,origin,payload.key,typeof payload.prefix==='string'?payload.prefix.slice(0,200):'');
 const {palette,offerStyle,historyMotionCSS}=require('./vault/offer-window.js');
 const theme=palette(store.uiPreferences,isDark());
 replyInFrame(event,'kinan:page-field-history-suggestions',{requestId,values,rtl:store.language==='ar',style:offerStyle(theme),motion:historyMotionCSS(),reduced:theme.reduced,high:theme.high});
});
onPage('kinan:page-field-history-remove',(event,payload={})=>{
 const owner=findPageOwner(event.sender);if(!owner||!fieldMemory.enabledFor(owner.p))return;
 const origin=AUTOFILL.webOrigin(frameURL(event));
 if(!origin||harmful(origin)||typeof payload.key!=='string'||typeof payload.value!=='string')return;
 const next=FIELD_HISTORY.forget(fieldMemory.memory,origin,payload.key,payload.value);
 if(next){fieldMemory.memory=next;fieldMemory.save()}
});
// A password field got focus on a plain-http page (not this computer): the page helper shows Chrome's
// "Not secure" note under it, in the browser's language. Private windows get it too; nothing is stored.
onPage('kinan:page-insecure-password',(event,payload={})=>{
 if(!findPageOwner(event.sender))return;
 let url;try{url=new URL(event.sender.getURL())}catch{return}
 if(url.protocol!=='http:'||/^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(url.hostname))return;
 const requestId=String(payload.requestId||'').slice(0,80);if(!requestId)return;
 event.sender.send('kinan:page-insecure-password-notice',{requestId,text:nativeText('secHttpPassword')});
});
// First step of a two-step sign-in: remember the user name for this tab only, in memory, for 5 minutes.
onPage('kinan:page-login-username',(event,payload={})=>{
 const owner=autofillOwner(event.sender);if(!owner||store.autoSavePasswords===false)return;
 const origin=AUTOFILL.webOrigin(frameURL(event)),username=typeof payload.username==='string'?payload.username.trim().slice(0,512):'';
 if(payload.origin!==origin||!username||harmful(origin))return;
 const frame=askingFrame(event),step={origin,username,at:Date.now()};
 if(isTopFrame(event.sender,frame))owner.tab.loginUsername=step;
 else{
  const key=embeddedIdentity(frame);if(!key)return;
  const steps=owner.tab.embeddedLoginUsernames??=new Map();
  steps.delete(key);steps.set(key,step);
  while(steps.size>16)steps.delete(steps.keys().next().value);
 }
});
// Fill on page load (off unless the user turns it on): https only, exactly one saved login for the site.
onPage('kinan:page-autofill-onload',(event,payload={})=>{
 const owner=findPageOwner(event.sender);if(!owner||owner.p.private||store.autofillOnLoad!==true||store.autofillEnabled===false)return;
 const origin=AUTOFILL.webOrigin(event.sender.getURL()),requestId=String(payload.requestId||'').slice(0,80);
 if(!requestId||!origin.startsWith('https:')||harmful(origin))return;
 const matches=matchingVault(origin,'password');if(matches.length!==1)return;
 event.sender.send('kinan:page-autofill-onload-data',{requestId,values:AUTOFILL.valuesFor('password',matches[0])});
});
onPage('kinan:page-form-candidate',(event,payload={})=>{
 const owner=autofillOwner(event.sender);if(!owner||store.autoSavePasswords===false)return;
 const origin=AUTOFILL.webOrigin(frameURL(event)),category=payload.category;
 if(!origin||payload.origin!==origin||harmful(origin))return;
 if(!AUTOFILL.FIELDS[category])return;
 if(AUTOFILL.neverSave(store.autofillNeverSites,origin))return; // the user chose "Never" for this site
 const values=AUTOFILL.valuesFor(category,payload.values);
 // Only filter automatic save offers. Keep manual entries and filling unchanged.
 if(values.phone){
  const digits=values.phone.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/\D/g,'');
  const mobile=digits.match(/^(?:(?:00)?966|0)?(5\d*)$/);
  if(mobile?mobile[1].length<9:digits.length<7)delete values.phone;
 }
 if(!Object.keys(values).length||(category==='password'&&!values.password))return;
 // Two-step sign-in (user name on one page, password on the next): use the user name the same tab
 // gave on this site in the last 5 minutes.
 const step=loginUsernameFor(event,owner,origin);
 if(category==='password'&&!payload.values?.currentPassword&&!values.username&&step&&Date.now()-step.at<300000&&AUTOFILL.sameSite(step.origin,origin))values.username=step.username;
 // A change-password form sends the current password too: it only identifies which saved login
 // changes, is compared here and dropped, never stored or sent to the shell.
 const current=category==='password'&&typeof payload.values?.currentPassword==='string'?payload.values.currentPassword.slice(0,512):'';
 let existing,choices=null;
 if(category==='password'){
  const saved=matchingVault(origin,category);
  if(current){
   const matches=saved.filter(item=>item.password===current&&(!values.username||item.username===values.username));
   if(matches.length!==1)return;
   existing=matches[0];
  }else if(values.username)existing=saved.find(item=>item.username===values.username);
  // No user name on the page and no current password to match: if the password is one already saved
  // (a password-only sign-in step) nothing changed; otherwise the user says which login it updates.
  if(!existing&&!values.username&&saved.length){
   if(saved.some(item=>item.password===values.password))return;
   choices=saved.slice(0,10).map(item=>({id:item.id,label:AUTOFILL.label(item)}));
  }
 }else{
  // Contact, address, card and travel data are not tied to one site: the same data typed on another
  // site is the same entry (nothing to offer), and the same email / phone / card... is an update.
  if((category==='contact'||category==='address')&&!values.fullName&&(values.firstName||values.lastName))
   values.fullName=[values.firstName,values.lastName].filter(Boolean).join(' ').slice(0,512);
  existing=AUTOFILL.sameEntry(vaultEntries(),category,values);
 }
 if(AUTOFILL.unchanged(existing,values))return;
 // A strong password KINAN suggested and the user accepted is saved straight away (Chrome does the same).
 // Only the page helper sets this, and only when the field still holds exactly the password it made.
 // A login already saved under that user name still gets the normal update offer, so a page cannot
 // silently replace a saved password by putting another user name next to the suggested one.
 if(payload.generated===true&&category==='password'&&!current&&!choices&&!existing){
  const entry=VAULT.normalizeEntry({...existing,...values,category,origin,title:String(payload.title||new URL(origin).hostname).slice(0,120)});
  if(!entry)return;
  const entries=vaultEntries(),index=entries.findIndex(x=>x.id===entry.id);
  if(index>=0)entries[index]=entry;else entries.unshift(entry);
  void Promise.resolve(saveVault(entries)).then(saved=>{if(saved&&!owner.p.win.isDestroyed())owner.p.win.webContents.send('kinan:autofill-generated-saved',{origin,tabId:owner.tab.id})});
  return;
 }
 const digest=crypto.createHash('sha256').update(JSON.stringify([origin,category,values,current?existing?.id:null])).digest('hex');
 const p=owner.p;
 p.autofillCandidates??=new Map();p.dismissedAutofill??=new Set();
 for(const [key,value] of p.autofillCandidates)if(Date.now()-value.at>600000)p.autofillCandidates.delete(key);
 if(p.dismissedAutofill.has(digest)||[...p.autofillCandidates.values()].some(x=>x.digest===digest)||p.autofillCandidates.size>=10)return;
 const token=crypto.randomUUID(),entry={...existing,...values,category,origin,title:String(payload.title||new URL(origin).hostname).slice(0,120)};
 p.autofillCandidates.set(token,{entry,digest,at:Date.now(),tabId:owner.tab.id,origin,choices});
 // Passwords/card/passport values stay in main memory until Save is selected.
 const offer={token,category,origin,tabId:owner.tab.id,
   existingId:existing?.id||'',label:AUTOFILL.label(entry),masked:category==='password'?'••••••••':'',choices:choices||[]};
 if(category!=='password'){p.win.webContents.send('kinan:autofill-save-candidate',offer);return}
 // A login is offered only once the sign-in looks successful: the page goes away to one without a password box,
 // or (signing in without a new page) every password box disappears. The same form shown again (a wrong
 // password) drops the offer. A newer attempt in the tab replaces an older one.
 dropPendingLogin(owner);
 const wc=event.sender,frame=askingFrame(event),top=isTopFrame(wc,frame),identity=top?null:embeddedIdentity(frame);
 const pending={offer,token,at:Date.now(),wc,top,change:!!current,frame:frameKey(event),identity,origin,navigated:false,check:null,listeners:[]};
 const listen=(name,fn)=>{if(typeof wc.on!=='function')return;wc.on(name,fn);pending.listeners.push([name,fn])};
 if(top){
  // A later address-bar visit or history traversal is not the result of the pending change.
  if(pending.change)listen('will-navigate',()=>{pending.pageNavigation=true});
  listen('did-navigate',(_event,url,status)=>{
   if(pending.change&&(!pending.pageNavigation||AUTOFILL.webOrigin(url)!==origin||!(status>=200&&status<400))){dropPendingLogin(owner);return}
   pending.navigated=true;
  });
  listen('did-stop-loading',()=>{if(pending.navigated&&owner.tab.pendingLogin===pending&&!wc.isDestroyed?.())wc.send('kinan:page-login-check',pending.change?{change:true}:undefined)});
 }else if(identity&&origin.startsWith('https:')){
  // Retain the browser-owned tree node number, not an old renderer frame object.
  const frameNode=frame.frameTreeNodeId;
  const frameAt=(pid,rid)=>{
   try{return wc.mainFrame.framesInSubtree.find(f=>f.processId===pid&&f.routingId===rid)}catch{return null}
  };
  listen('did-navigate',()=>{if(owner.tab.pendingLogin===pending)dropPendingLogin(owner)});
  listen('did-frame-navigate',(_event,url,status,_statusText,isMain,pid,rid)=>{
   if(isMain||owner.tab.pendingLogin!==pending)return;
   const current=frameAt(pid,rid);
   if(current?.frameTreeNodeId!==frameNode)return;
   if(embeddedIdentity(current)!==identity||AUTOFILL.webOrigin(url)!==origin||
      AUTOFILL.webOrigin(current.url)!==origin||status<200||status>=400){dropPendingLogin(owner);return}
   pending.navigated=true;
   pending.check=null;
   pending.frame=pid+':'+rid;
  });
  listen('did-frame-finish-load',(_event,isMain,pid,rid)=>{
   if(isMain||owner.tab.pendingLogin!==pending||!pending.navigated||pending.check||pending.frame!==pid+':'+rid)return;
   const current=frameAt(pid,rid);
   if(embeddedIdentity(current)!==identity||AUTOFILL.webOrigin(current?.url)!==origin){dropPendingLogin(owner);return}
   pending.check=crypto.randomUUID();
   try{current.send('kinan:page-login-check',pending.change?{change:true,token:pending.check}:pending.check)}catch{dropPendingLogin(owner)}
  });
 }
 owner.tab.pendingLogin=pending;
 pending.timeout=setTimeout(()=>{if(owner.tab.pendingLogin===pending)dropPendingLogin(owner)},LOGIN_PROOF_MS);
 pending.timeout.unref?.();
});
function dropPendingLogin(owner,forget=true){
 const pending=owner?.tab?.pendingLogin;if(!pending)return;
 owner.tab.pendingLogin=null;
 clearTimeout(pending.timeout);
 if(!pending.wc.isDestroyed?.())for(const [name,fn] of pending.listeners)pending.wc.removeListener(name,fn);
 if(forget)owner.p.autofillCandidates?.delete(pending.token);
}
onPage('kinan:page-login-outcome',(event,payload={})=>{
 const owner=autofillOwner(event.sender),pending=owner?.tab?.pendingLogin;
 if(!pending||pending.wc!==event.sender)return;
 if(Date.now()-pending.at>LOGIN_PROOF_MS){dropPendingLogin(owner);return}
 // In place: only the page that sent the sign-in may say its password boxes are gone.
 if(payload.inPlace===true){
  if(pending.navigated||pending.frame!==frameKey(event)||pending.origin!==AUTOFILL.webOrigin(frameURL(event)))return;
  if(pending.identity&&pending.identity!==embeddedIdentity(askingFrame(event)))return;
 }else{
  const frame=askingFrame(event);
  if(!pending.navigated)return;
  if(pending.top){
   if(!isTopFrame(event.sender,frame))return;
  }else if(!pending.check||pending.check!==payload.check||pending.frame!==frameKey(event)||
    pending.identity!==embeddedIdentity(frame)||pending.origin!==AUTOFILL.webOrigin(frameURL(event)))return;
 }
 if(payload.failed){dropPendingLogin(owner);return}
 if(pending.change){
  if(pending.origin!==AUTOFILL.webOrigin(frameURL(event))||
     (payload.changed!==true&&(payload.inPlace===true||payload.formPresent!==false))){dropPendingLogin(owner);return}
 }else if(payload.formPresent!==false){if(pending.navigated)dropPendingLogin(owner);return}
 dropPendingLogin(owner,false);
 if(owner.p.autofillCandidates?.has(pending.token)&&!owner.p.win.isDestroyed?.())owner.p.win.webContents.send('kinan:autofill-save-candidate',pending.offer);
});
}
module.exports={registerPageChannelsIpc};
