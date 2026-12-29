'use strict';
// Floating tabs (2026-12-16), real Electron: the floating window's tab row is the main window's horizontal strip. Real
// clicks (sendInputEvent) on its tiles, «+», ×; Ctrl+T / Ctrl+W / Ctrl+Tab / Ctrl+1 in the bar and in the page; a page's
// new window (target=_blank, window.open) as a tab beside its opener; the tab menu (the native menu's own items) for a
// group, an account tab and a split; the hover card for a group, an account and a split tile; Arabic RTL and English LTR;
// the tabs kept across turning the floating window off and on (store.floatingTabs); the tiles' geometry equal to the
// main window's strip. Synthetic https pages, temporary profile, no network.
const electron=require('electron');const {app,BrowserWindow,session,webContents}=electron;
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-tabs-'));
const ACCOUNT='a1b2c3d4e5f6';
fs.writeFileSync(path.join(directory,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:true,language:'ar',
 accounts:[{id:ACCOUNT,name:'Work',color:'teal',createdAt:1}],uiPreferences:{dashboardLayout:{tabHoverPreview:false,tabPreviewImages:false}}}));
app.setPath('userData',directory);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const I18N=require('../ui/i18n.js');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){try{if(await test())return}catch{}await pause(40)}throw Error('Timeout '+label)}
const js=(win,code)=>win.webContents.executeJavaScript(code,true);
const fileOf=w=>w.webContents.getURL().split('/').pop();
const windowOf=file=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&fileOf(w)===file);
const windowsOf=file=>BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&fileOf(w)===file);
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating tabs deadline\n');app.exit(1)},170000);
const PAGE=url=>{const u=new URL(url);
 if(u.pathname==='/opener')return '<!doctype html><title>Opener</title><body style="margin:0"><a id="blank" href="https://pop.test/child" target="_blank" style="display:block;width:300px;height:120px;background:#cde">open</a><button id="open" style="display:block;width:300px;height:120px" onclick="window.open(\'https://pop.test/script\',\'_blank\',\'width=400,height=300\')">window.open</button></body>';
 return '<!doctype html><title>'+u.hostname+u.pathname+'</title><body style="background:#eef">'+u.href+'</body>'};
async function box(win,selector){return js(win,'(()=>{const n=document.querySelector('+JSON.stringify(selector)+');if(!n||!n.getClientRects().length)return null;const r=n.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),left:r.left,right:r.right,width:r.width,height:r.height}})()')}
async function click(wc,b,button='left'){wc.sendInputEvent({type:'mouseMove',x:b.x,y:b.y});wc.sendInputEvent({type:'mouseDown',x:b.x,y:b.y,button,clickCount:1});await pause(30);wc.sendInputEvent({type:'mouseUp',x:b.x,y:b.y,button,clickCount:1})}
async function clickIn(win,selector,button='left'){const b=await box(win,selector);assert(b,'visible '+selector);await click(win.webContents,b,button)}
function key(wc,keyCode,modifiers=['control']){wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})}
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>new Response(PAGE(request.url),{headers:{'content-type':'text/html'}}));
 await session.fromPartition('persist:account-'+ACCOUNT).protocol.handle('https',request=>new Response(PAGE(request.url),{headers:{'content-type':'text/html'}}));
 let normal,bar;
 await until('main window',()=>{normal=windowOf('index.html');return normal&&js(normal,'typeof browser!=="undefined"&&!!browser.activeId')});
 await until('floating bar',()=>{bar=windowOf('floating-bar.html');return bar&&js(bar,'typeof floating!=="undefined"&&!!window.KINAN_FLOAT_TABS')});

 // Test the actual computed tint in both windows, not the text of Electron-inserted CSS.
 const probe="(()=>{const b=document.createElement('button');b.id='qa-gradient-probe';b.textContent='QA neutral';document.body.append(b);return true})()";
 const image="getComputedStyle(document.getElementById('qa-gradient-probe')).backgroundImage";
 const icons=selector=>'(()=>Array.from(document.querySelectorAll('+JSON.stringify(selector)+')).filter(b=>b.getClientRects().length&&!b.matches(\':hover,:focus-visible\')).map(b=>({name:b.id||b.dataset.action||b.className, image:getComputedStyle(b).backgroundImage})))()';
 const mainIcons=icons('.toolbar-button:not(.nav-update),.connection-button');
 const floatingIcons=icons('#bar button');
 const previous=await js(normal,'pref.look.accentGradient');
 const setGradient=on=>js(normal,'pref.look.accentGradient='+on+';applyTheme();kex.appearance();save();true');
 await Promise.all([js(normal,probe),js(bar,probe)]);
 for(const on of [false,true,false]){
  await setGradient(on);
  await until('neutral buttons stay bare with gradient = '+on,async()=>{const imgs=await Promise.all([js(normal,image),js(bar,image)]);return imgs.every(css=>css==='none')});
  for(const [label,win,expr] of [['main',normal,mainIcons],['floating',bar,floatingIcons]]){
   const controls=await js(win,expr);assert(controls.length>3,label+' toolbar coverage');
   assert.deepEqual(controls.filter(b=>b.image!=='none'),[],label+' toolbar icons stay bare while gradient='+on);
  }
 }
 await setGradient(previous===true);
 await Promise.all([js(normal,"document.getElementById('qa-gradient-probe').remove()"),js(bar,"document.getElementById('qa-gradient-probe').remove()")]);
 fs.writeSync(1,'PASS Windows Electron: main and floating toolbar icons have no gradient tile at rest; neutral buttons stay bare with gradient off/on/off\n');

 if(process.env.KINAN_FLOAT_ICON_ONLY==='1'){clearTimeout(deadline);app.exit(0);return}
 const text=key=>I18N.t('ar',key);
 const tiles=()=>js(bar,'[...document.querySelectorAll("#tabs [data-activate]")].map(n=>({id:Number(n.dataset.activate),current:n.classList.contains("current"),cls:n.className,x:n.getBoundingClientRect().left,w:Math.round(n.getBoundingClientRect().width),label:n.getAttribute("aria-label")||n.textContent.trim()}))');
 // The bar's last state, as floating-tabs.js received it (its model of the strip).
 const now=()=>js(bar,'JSON.parse(JSON.stringify(browser))');
 const pageWindow=()=>windowOf('floating-page.html');
 const pageOf=url=>webContents.getAllWebContents().find(wc=>!wc.isDestroyed()&&wc.getURL()===url);
 const visibleViews=()=>(pageWindow()?.contentView.children||[]).filter(v=>v.getVisible?.()!==false&&v.webContents&&!v.webContents.isDestroyed()).map(v=>({url:v.webContents.getURL(),bounds:v.getBounds()}));

 // ---- open: the address bar makes the first tab; «+» (a real click) and Ctrl+T in the bar make the next ones ----
 assert.equal(await js(bar,'floating.navigate("https://one.test/a")'),true);
 await until('first tab',async()=>(await tiles()).length===1&&!!pageOf('https://one.test/a'));
 await clickIn(bar,'#newtab');
 await until('«+» opens a tab and focuses the address',async()=>(await tiles()).length===2&&await js(bar,'document.activeElement?.id==="q"'));
 assert.equal(await js(bar,'floating.navigate("https://two.test/b")'),true);
 await until('second page',()=>!!pageOf('https://two.test/b'));
 key(bar.webContents,'T');
 await until('Ctrl+T in the bar',async()=>(await tiles()).length===3);
 assert.equal(await js(bar,'floating.navigate("https://three.test/c")'),true);
 await until('third page',()=>!!pageOf('https://three.test/c'));
 let list=await tiles();assert.deepEqual(list.map(x=>x.current),[false,false,true],'the new tab is the current one, at the end');
 // Arabic: the strip reads right to left (the first tab rightmost), the current tile wider with its ×.
 assert.equal(await js(bar,'document.documentElement.dir'),'rtl');
 assert(list[0].x>list[1].x&&list[1].x>list[2].x,'RTL order');
 assert(list[2].w>list[0].w,'the current tile is the wide one');
 assert(await box(bar,'#tabs .tab.current [data-close]'),'the current tile shows its ×');

 const pick=(index,mods)=>js(bar,`document.querySelectorAll('#tabs .tab[data-activate]')[${index}].dispatchEvent(new MouseEvent('click',{bubbles:true,${mods}}))`);
 const countPicked=()=>js(bar,'document.querySelectorAll("#tabs .multi-selected").length');
 await pick(0,'ctrlKey:true');assert.equal(await countPicked(),2);
 await pick(2,'shiftKey:true');assert.equal(await countPicked(),3);
 await js(bar,"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");assert.equal(await countPicked(),0);
 // Ctrl/Meta takes precedence over Shift, as it does in the main window.
 await pick(0,'ctrlKey:true,shiftKey:true');assert.equal(await countPicked(),2,'Ctrl+Shift toggles one tab, not a range');
 await js(bar,"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");assert.equal(await countPicked(),0);
 await pick(0,'metaKey:true,shiftKey:true');assert.equal(await countPicked(),2,'Meta+Shift toggles one tab, not a range');
 await js(bar,"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");assert.equal(await countPicked(),0);
 // The fixed window controls leave a scrollable strip even at a narrow width.
 const wide=bar.getBounds();
 bar.setBounds({...wide,width:320});
 const stripViewport=()=>js(bar,'('+function(){
  const scroller=document.querySelector('.tabs-scroll'),tile=scroller.querySelector('.tab.current');
  if(!tile)return {active:null,viewport:innerWidth};
  const view=scroller.getBoundingClientRect(),bounds=tile.getBoundingClientRect();
  return {viewport:innerWidth,clip:Math.max(view.left-bounds.left,bounds.right-view.right),offset:Math.abs(scroller.scrollLeft),max:scroller.scrollWidth-scroller.clientWidth,
   active:Number(tile.dataset.activate),whole:bounds.left>=view.left-.25&&bounds.right<=view.right+.25,
   x:Math.round((view.left+view.right)/2),y:Math.round((view.top+view.bottom)/2)};
 }+')()');
 const activeInView=async id=>{const view=await stripViewport();return view.active===id&&view.whole;};
 await until('last active tab entirely visible in narrow strip',async()=>{const view=await stripViewport();
  return view.max>1&&view.active===list[2].id&&view.whole;}).catch(async error=>{throw Error(error.message+' '+JSON.stringify(await stripViewport()),{cause:error});});
 const wheel=async deltaY=>{const {x,y}=await stripViewport();bar.webContents.sendInputEvent({type:'mouseWheel',x,y,deltaY});};
 await pause(350);
 await wheel(500);
 await until('wheel reaches the first tabs in RTL',async()=>(await stripViewport()).offset<1);
 await wheel(-500);
 await until('wheel reaches the later tabs in RTL',async()=>{const {offset,max}=await stripViewport();return offset>1&&offset>=max-1;});
 key(bar.webContents,'1');
 await until('first tab fully revealed by keyboard',()=>activeInView(list[0].id));
 key(bar.webContents,'9');
 await until('last tab fully revealed by keyboard',()=>activeInView(list[2].id));
 bar.setBounds(wide);
 await until('wide tab strip restored',async()=>(await stripViewport()).max<=1);

 // ---- switch: a real click on the first tile shows its page ----
 await clickIn(bar,'#tabs [data-activate="'+list[0].id+'"]');
 await until('click switches',async()=>(await now())?.activeId===list[0].id&&visibleViews().some(v=>v.url==='https://one.test/a')&&!visibleViews().some(v=>v.url==='https://three.test/c'));
 // Ctrl+Tab and Ctrl+1 in the page itself (the page window's keys), Ctrl+9 for the last tab.
 const one=pageOf('https://one.test/a');key(one,'Tab');
 await until('Ctrl+Tab in the page',async()=>(await now())?.activeId===list[1].id);
 key(pageOf('https://two.test/b'),'9');await until('Ctrl+9',async()=>(await now())?.activeId===list[2].id);
 key(pageOf('https://three.test/c'),'1');await until('Ctrl+1',async()=>(await now())?.activeId===list[0].id);

 // ---- close: × on the current tile (after the main strip's 400ms guard), Ctrl+W in the page ----
 await clickIn(bar,'#tabs [data-activate="'+list[1].id+'"]');await until('second current',async()=>(await now())?.activeId===list[1].id);
 await pause(450);
 await clickIn(bar,'#tabs .tab.current [data-close]');
 await until('× closes the tab',async()=>(await tiles()).length===2&&!(await tiles()).some(x=>x.id===list[1].id));
 // A × pressed right as it appears (inside the guard) does nothing, as in the main strip.
 await clickIn(bar,'#tabs [data-activate="'+list[2].id+'"]');await until('third current',async()=>(await now())?.activeId===list[2].id);
 await clickIn(bar,'#tabs .tab.current [data-close]');await pause(250);
 assert.equal((await tiles()).length,2,'a × inside the 400ms guard is ignored');
 key(pageOf('https://three.test/c'),'W');
 await until('Ctrl+W in the page',async()=>(await tiles()).length===1&&(await now())?.activeId===list[0].id);

 // ---- a page's new window is a tab beside its opener (no second floating bar) ----
 assert.equal(await js(bar,'floating.navigate("https://pop.test/opener")'),true);
 let opener;await until('opener page',()=>{opener=pageOf('https://pop.test/opener');return opener&&visibleViews().some(v=>v.url==='https://pop.test/opener')});
 await pause(300);
 await click(opener,{x:150,y:60});
 await until('target=_blank → tab',async()=>(await tiles()).length===2&&!!pageOf('https://pop.test/child'));
 assert.equal(windowsOf('floating-bar.html').length,1,'no second floating bar');
 const afterBlank=await now();assert.equal(afterBlank.tabs[1].url,'https://pop.test/child','the new tab stands right after its opener');assert.equal(afterBlank.activeId,afterBlank.tabs[1].id,'and is the current tab');
 await clickIn(bar,'#tabs [data-activate="'+afterBlank.tabs[0].id+'"]');await until('back to the opener',async()=>(await now())?.activeId===afterBlank.tabs[0].id);
 await pause(200);await click(opener,{x:150,y:180});
 await until('window.open → tab',async()=>(await tiles()).length===3&&!!pageOf('https://pop.test/script'));
 const afterOpen=await now();assert.deepEqual(afterOpen.tabs.map(t=>t.url),['https://pop.test/opener','https://pop.test/child','https://pop.test/script'],'window.open: after the opener and the tab it opened before (Chrome order)');
 // The popup's window.opener is kept (the native guest), and window.close() closes its tab.
 assert.equal(await pageOf('https://pop.test/script').executeJavaScript('!!window.opener'),true,'window.opener kept');
 await pageOf('https://pop.test/script').executeJavaScript('window.close()');
 await until('window.close() closes the tab',async()=>(await tiles()).length===2);

 // ---- the tab menu (a right click): a group, an account tab, a split ----
 const openMenu=async id=>{
  await clickIn(bar,'#tabs [data-activate="'+id+'"]','right');
  const current=()=>windowOf('floating-tabmenu.html');
  await until('tab menu',()=>current()?.isVisible()&&js(current(),'!!document.querySelector("button:enabled")'));
  return current();
 };
 const choose=async(id,label,submenu)=>{
  const menu=await openMenu(id);
  for(const name of submenu?[submenu,label]:[label]){
   const index=await js(menu,'[...document.querySelectorAll("button")].findIndex(b=>!b.disabled&&b.querySelector("span")?.textContent==='+JSON.stringify(name)+')');
   assert(index>=0,'menu command '+name);
   const selector='button:nth-of-type('+(index+1)+')';
   await js(menu,'document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"})');
   await clickIn(menu,selector);
  }
  await until('menu dismissed',()=>menu.isDestroyed());
 };
 let s=await now();const [openerTab,childTab]=s.tabs;
 await pick(s.activeId===openerTab.id?1:0,'ctrlKey:true');
 assert.equal(await countPicked(),2);
 await choose(childTab.id,text('tabsMuteSelected'));
 await until('mute both selected tabs',async()=>(await now()).tabs.every(t=>t.muted));
 await choose(childTab.id,text('tabsUnmuteSelected'));
 await until('unmute both selected tabs',async()=>(await now()).tabs.every(t=>!t.muted));
 await js(bar,"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
 {
  const menu=await openMenu(childTab.id);
  key(menu.webContents,'End',[]);
  await until('last enabled command',()=>js(menu,'document.activeElement===[...document.querySelectorAll("button:enabled")].at(-1)'));
  key(menu.webContents,'Down',[]);
  await until('keyboard wraps',()=>js(menu,'document.activeElement===document.querySelector("button:enabled")'));
  key(menu.webContents,'Escape',[]);
  await until('dismissed with Escape',()=>menu.isDestroyed());
 }
 await choose(childTab.id,text('tabGroupNew'));
 await until('group made',async()=>(await now()).groups.length===1&&(await now()).tabs.find(t=>t.id===childTab.id).groupId);
 await until('group heading drawn',()=>js(bar,'!!document.querySelector("#tabs .tab-group-heading, #tabs .tab.grouped")'));
 await choose(openerTab.id,'Work',text('ctxOpenPageAccount'));
 await until('account tab',async()=>(await now()).tabs.some(t=>t.accountId===ACCOUNT));
 s=await now();const accountTab=s.tabs.find(t=>t.accountId===ACCOUNT);
 await until('account page',()=>webContents.getAllWebContents().some(wc=>!wc.isDestroyed()&&wc.getURL()==='https://pop.test/opener'&&wc.session===session.fromPartition('persist:account-'+ACCOUNT)));
 await until('account tile drawn',()=>js(bar,'!!document.querySelector(\'#tabs [data-activate="'+accountTab.id+'"].has-account\')'));
 // Split: the current tab with another one, side by side in the page window, as one tile in the strip.
 await clickIn(bar,'#tabs [data-activate="'+openerTab.id+'"]');await until('opener current',async()=>(await now())?.activeId===openerTab.id);
 const third=s.tabs.find(t=>t.id!==openerTab.id&&t.id!==childTab.id&&t.id!==accountTab.id)||null;assert.equal(third,null,'three tabs so far');
 {const r=await js(bar,'floating.action("tab-new")');if(r!==true)fs.writeSync(2,'DEBUG tab-new '+JSON.stringify(r)+' '+JSON.stringify(await now())+'\n');assert.equal(r,true)}assert.equal(await js(bar,'floating.navigate("https://four.test/d")'),true);
 await until('fourth page',()=>!!pageOf('https://four.test/d'));
 let four;await until('fourth tab in the strip',async()=>{s=await now();four=s.tabs.find(t=>t.url==='https://four.test/d');return !!four});
 await clickIn(bar,'#tabs [data-activate="'+openerTab.id+'"]');await until('opener current again',async()=>(await now())?.activeId===openerTab.id);
 await choose(four.id,text('kxSplitTab'));
 await until('split',async()=>(await now()).split?.ids.length===2);
 await until('split tile',()=>js(bar,'!!document.querySelector("#tabs .tab.split-group")'));
 await until('both halves shown',()=>{const v=visibleViews();return v.length===2&&v[0].bounds.width<pageWindow().getContentSize()[0]*0.6});
 {const v=visibleViews(),left=v.find(x=>x.bounds.x===0);assert(left,'one half on the left');}

 // ---- the hover card: group, account and split tiles ----
 const card=()=>windowOf('floating-tabcard.html');
 const hover=async(selector,expect)=>{
  await js(bar,'void floating.action("tab-card-hide")');await until('card closed',()=>!card());
  bar.webContents.sendInputEvent({type:'mouseMove',x:5,y:80});await pause(60);
  const b=await box(bar,selector);assert(b,'hover target '+selector);
  bar.webContents.sendInputEvent({type:'mouseMove',x:b.x,y:b.y});await pause(30);bar.webContents.sendInputEvent({type:'mouseMove',x:b.x+1,y:b.y});
  let info;await until('hover card for '+selector,async()=>{const w=card();if(!w)return false;info=await js(w,'(()=>{const c=document.getElementById("tabPreview");return c.hidden?null:{text:c.innerText,split:!!c.querySelector("[data-kind=split]"),account:!!c.querySelector("[data-kind=account]"),group:!!c.querySelector("[data-kind=group]"),focusable:null}})()');return !!info&&expect(info)},6000);
  const w=card();assert.equal(w.isFocused(),false,'the card never takes focus');assert.equal(bar.webContents.isDestroyed(),false);
  const cb=w.getBounds(),bb=bar.getBounds();assert(cb.y>=bb.y+b.y,'the card opens under the tab');
  return info;
 };
 // Off (the main browser's Settings › Appearance «Tab preview on hover», off by default): resting on a tab shows nothing.
 {const b=await box(bar,'#tabs [data-activate="'+childTab.id+'"]');bar.webContents.sendInputEvent({type:'mouseMove',x:b.x,y:b.y});await pause(30);bar.webContents.sendInputEvent({type:'mouseMove',x:b.x+1,y:b.y});
  await pause(900);assert.equal(card(),undefined,'no card while the main setting is off');bar.webContents.sendInputEvent({type:'mouseMove',x:5,y:80})}
 // Turned on in the main browser: the floating strip follows it at once.
 await js(normal,'pref.tabHoverPreview=true;save();true');await until('setting reaches the floating strip',()=>js(bar,'tabPrefs.hoverPreview===true'));
 const groupInfo=await hover('#tabs [data-activate="'+childTab.id+'"]',i=>i.group);assert.match(groupInfo.text,/pop\.test/);
 const accountInfo=await hover('#tabs [data-activate="'+accountTab.id+'"]',i=>i.account);assert.match(accountInfo.text,/Work/);
 const splitInfo=await hover('#tabs .tab.split-group',i=>i.split);assert.match(splitInfo.text,new RegExp(text('kxSplitView')));assert.match(splitInfo.text,/four\.test/);assert.match(splitInfo.text,/pop\.test/);
 // A press on the strip closes the card.
 await clickIn(bar,'#tabs [data-activate="'+childTab.id+'"]');await until('press hides the card',()=>!card());
 if(process.env.KINAN_FLOATING_TABS_SHOTS){const out=process.env.KINAN_FLOATING_TABS_SHOTS;fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'ar-tabs.png'),(await bar.webContents.capturePage()).toPNG())}

 // ---- English: left to right, live ----
 await js(normal,'kinan.setLanguage("en")');
 await until('English bar',()=>js(bar,'document.documentElement.dir==="ltr"&&document.documentElement.lang==="en"'));
 await until('LTR order',async()=>{const t=(await tiles()).filter(x=>!x.cls.includes('split-group'));return t.length>=2&&t[0].x<t[t.length-1].x});
 assert.equal(await js(bar,'document.getElementById("newtab").getAttribute("aria-label")'),I18N.t('en','newTab'));
 await pause(350); // allow the mirrored strip to settle before placing the pointer
 const enCard=await hover('#tabs [data-activate="'+accountTab.id+'"]',i=>i.account);assert.equal(await js(card(),'document.documentElement.dir'),'ltr');assert.match(enCard.text,/Work/);
 await js(bar,'void floating.action("tab-card-hide")');

 // ---- the tiles are the main window's: same sizes for the same kind of tile ----
 const geometry=win=>js(win,'(()=>{const g=n=>{if(!n)return null;const r=n.getBoundingClientRect(),c=getComputedStyle(n);return{w:Math.round(r.width),h:Math.round(r.height),radius:c.borderRadius,pad:c.padding}};return{rest:g(document.querySelector("#tabs .tab:not(.current):not(.pinned):not(.split-group):not(.has-account):not(.grouped)")),current:g(document.querySelector("#tabs .tab.current:not(.split-group):not(.has-account)")),close:g(document.querySelector("#tabs .tab.current:not(.split-group) .tabclose")),plus:g(document.getElementById("newtab")),list:g(document.getElementById("tabSearchButton"))}})()');
 await js(normal,'kinan.newTab?kinan.newTab("about:blank"):null').catch(()=>null);
 await clickIn(bar,'#tabs [data-activate="'+s.tabs.find(t=>t.id===childTab.id).id+'"]');
 const mainBox=await geometry(normal),floatBox=await geometry(bar);
 fs.writeSync(1,'geometry main '+JSON.stringify(mainBox)+'\ngeometry floating '+JSON.stringify(floatBox)+'\n');
 for(const part of ['current','close','plus','list']){assert(mainBox[part]&&floatBox[part],'both strips have '+part);}
 for(const part of ['current','close','plus','list'])assert.deepEqual(floatBox[part],mainBox[part],'same '+part+' as the main strip');
 if(mainBox.rest&&floatBox.rest)assert.deepEqual(floatBox.rest,mainBox.rest,'same resting tile as the main strip');

 // The same tiles drawn by the main window's own stylesheets match the same rules (only colours differ, by token): the
 // floating strip's DOM is put in the main strip for a moment and the CSS rules matching each element are compared.
 {const RULES=`(()=>{const rules=[];const walk=l=>{for(const r of l){if(r.cssRules&&!r.selectorText){if(r.media&&!matchMedia(r.media.mediaText).matches)continue;walk(r.cssRules);continue}if(r.selectorText)rules.push(r)}};
   for(const s of document.styleSheets){try{walk(s.cssRules)}catch{}}
   return [...document.querySelectorAll("#tabs *")].filter(e=>!e.closest(".tab-flow,.tab-flow-fill")).map(e=>{const out=[];for(const r of rules)for(const sel of r.selectorText.split(/,(?![^(]*\\))/)){try{if(e.matches(sel.trim()))out.push(sel.trim().replace(/\\s+/g," ")+"{"+r.style.cssText+"}")}catch{}}return out})})()`;
  const dom=await js(bar,'({html:document.getElementById("tabs").innerHTML,density:document.getElementById("tabs").dataset.density,width:document.getElementById("tabs").style.getPropertyValue("--tab-width")})');
  const mainRules=await js(normal,`(()=>{const t=document.getElementById("tabs"),keep=[t.innerHTML,t.dataset.density,t.style.getPropertyValue("--tab-width")];t.innerHTML=${JSON.stringify(dom.html)};t.dataset.density=${JSON.stringify(dom.density)};t.style.setProperty("--tab-width",${JSON.stringify(dom.width)});
   const out=${RULES};t.innerHTML=keep[0];t.dataset.density=keep[1];t.style.setProperty("--tab-width",keep[2]);return out})()`);
  const floatRules=await js(bar,RULES);assert.equal(floatRules.length,mainRules.length,'same elements');
  // Not compared: generic element and app-region rules (the floating row keeps the shell's button reset as #browserChrome
  // button), the icon set's own rules (ui/kinan-icons.css: its duotone tone, not loaded by the floating bar), and the main strip's animated pill (#tabs.has-flow, tab-flow.js) which the tile's
  // own current-tab rule paints over in both.
  const generic=/^(?:\*|html\[lang|:root svg|\.ki\b|\[aria-pressed="false"\] > span > \.ki|body:not\(\.kx-high-contrast\) svg|button\{|\.browser-chrome :is\(|#tabs\.has-flow)/;
  const missing=[];mainRules.forEach((list,i)=>{const own=new Set(floatRules[i]);for(const rule of list)if(!own.has(rule)&&!generic.test(rule))missing.push(i+': '+rule.slice(0,160))});
  assert.deepEqual(missing,[],'every main strip rule reaches the floating tiles (node scripts/build-floating-tabs-css.js)');}


 // ---- kept: off and on again brings the same tabs, group, account and split back ----
 const before=(await now()).tabs.map(t=>[t.url,t.accountId,!!t.groupId]);
 assert.equal(await js(normal,'kinan.floatingToggle(false)'),true);await until('floating off',()=>!windowOf('floating-bar.html'));
 const saved=async()=>{try{const {value}=await require('../electron/profile-store.js').loadProfileStoreAsync(path.join(directory,'kinan-data.json'),{safeStorage:electron.safeStorage});return value?.floatingTabs}catch{return null}};
 await until('kept on disk',async()=>(await saved())?.tabs?.length===before.length);
 assert.equal(await js(normal,'kinan.floatingToggle(true)'),true);
 await until('bar again',()=>{bar=windowOf('floating-bar.html');return bar&&js(bar,'typeof floating!=="undefined"&&!!window.KINAN_FLOAT_TABS')});
 await until('tabs restored',async()=>(await now())?.tabs?.length===before.length);
 const after=await now();assert.deepEqual(after.tabs.map(t=>[t.url,t.accountId,!!t.groupId]),before,'same tabs, accounts and groups');assert.equal(after.split?.ids.length,2,'split kept');
 await until('restored tiles drawn',async()=>(await tiles()).length>=before.length-1);
 fs.writeSync(1,'PASS floating tabs: real clicks open/switch/close (+, tiles, ×, 400ms guard), Ctrl+T/W/Tab/1/9 in bar and page, target=_blank and window.open as tabs beside the opener (opener kept, window.close closes), tab menu → group, account tab (own session), split side by side, hover card for group/account/split (never focused), AR RTL and EN LTR live, tile geometry = main strip, kept across off/on\n');
 clearTimeout(deadline);app.exit(0);
}catch(error){fs.writeSync(2,'FAIL floating tabs '+error.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
