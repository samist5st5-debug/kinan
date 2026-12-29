'use strict';
// Owned local Electron fixture. No real profile or OS pointer events.
const {app,BrowserWindow,WebContentsView}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hark-visual-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP comparison.invalid 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const colours=new Map(),setColour=WebContentsView.prototype.setBackgroundColor;
WebContentsView.prototype.setBackgroundColor=function(colour){if(this.webContents)colours.set(this.webContents.id,colour);return setColour.call(this,colour)};
require('../electron/main.js');
let server,win,done=false,failures=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms)),shell=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{const r=await test();if(r)return r}catch{}await delay(25)}throw Error('timeout '+label)}
function finish(e){if(done)return;done=true;try{server?.close()}catch{}if(e)failures.push(String(e.stack||e));console.log(JSON.stringify({failures,profile},null,2));app.exit(failures.length?1:0)}
setTimeout(()=>finish(Error('fixture deadline')),140000).unref();
const page='<!doctype html><meta charset="utf-8"><meta name="theme-color" content="#28456c"><title>Glass Fixture</title><style>html,body{margin:0;min-height:100%;background:#28456c;color:white}body{background-image:linear-gradient(120deg,#28456c,#31394d)}.pane{position:fixed;left:4%;right:4%;top:8%;bottom:12%;background:rgba(255,255,255,.16);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border-radius:20px;overflow:auto}</style><main class=pane>'+('<p>Local synthetic glass surface</p>'.repeat(200))+'</main><script>window.frames=0;window.resizes=0;addEventListener("resize",()=>resizes++);(function f(){frames++;requestAnimationFrame(f)})()</script>';
(async()=>{server=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(page)});await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();win=await until('shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell API',()=>shell('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 win.webContents.setBackgroundThrottling(false);win.setBounds({x:0,y:0,width:1280,height:820});
 await shell('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.tabHoverPreview=false;pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=false;pref.reducedMotion=false;save();kex.appearance();refresh();1');
 const p=server.address().port,url='http://hark.com:'+p+'/chat';
 await shell('kinan.newTab('+JSON.stringify(url)+');1');
 const view=await until('fixture tab',()=>win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&v.webContents.getURL()===url&&v.getBounds().width>1));
 await until('DOM',()=>view.webContents.executeJavaScript('!!document.querySelector(".pane")'));
 await delay(800);
 const originalFilter=await view.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter');
 if(originalFilter==='none')failures.push('site blur changed before enabling its option');
 const saveBlur=async on=>{
  await shell('window.KINAN_SITE_DARK.open({expand:true});1');
  await until('site appearance switch',()=>shell('!!document.querySelector("[data-ss-opt=disableBackdropBlur]")'));
  await shell('document.querySelector("[data-ss-opt=disableBackdropBlur]").checked='+on+';document.querySelector("[data-ss-save]").click();1');
  await until('saved site appearance',async()=>{const s=await shell('api.siteStyleGet("hark.com")');return s?.options?.disableBackdropBlur===on});
  await shell('window.KINAN_SITE_DARK.close();1');return{ok:true};
 };

 assert.equal((await saveBlur(true)).ok,true);
 await until('blur disabled by saved setting',()=>view.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter==="none"'));
 const before=await view.webContents.executeJavaScript('({filter:getComputedStyle(document.querySelector(".pane")).backdropFilter,meta:document.querySelector("meta[name=theme-color]").content,background:getComputedStyle(document.body).backgroundColor,frames,resizes})');
 console.log('SYNTHETIC HARK',JSON.stringify({...before,viewBacking:colours.get(view.webContents.id)}));if(colours.get(view.webContents.id)!=='#28456c')failures.push('Hark view backing not page colour');
 // Red/green: every actual native setBounds with a size change + actual DOM resize events.
 for(const lang of ['ar','en']){
  await shell('kinan.setLanguage('+JSON.stringify(lang)+');1');await until('language',()=>shell('document.documentElement.lang==='+JSON.stringify(lang)));await delay(500);
  for(const toIcons of [false,true,false,true]){
   const start=view.getBounds(),events=[],raw=view.setBounds.bind(view);view.setBounds=b=>{events.push({...b});return raw(b)};
   const domStart=await view.webContents.executeJavaScript('resizes');
   await shell('document.getElementById("vtabsCollapse").click();1');
   await until('rail settled',()=>shell('!document.body.classList.contains("kx-vtabs-morph")&&document.body.classList.contains("kx-vertical-icons")==='+toIcons));
   await delay(350);view.setBounds=raw;
   let last=start;const sizes=events.filter(b=>{const changed=b.width!==last.width||b.height!==last.height;last=b;return changed});
   const stop=view.getBounds(),domEnd=await view.webContents.executeJavaScript('resizes');
   console.log('PINNED',lang,toIcons?'fold':'expand',JSON.stringify({nativeSizeChanges:sizes.length,nativeWidths:sizes.map(b=>b.width),domResizeEvents:domEnd-domStart,start,stop}));
   if(sizes.length>1)failures.push(lang+' '+toIcons+' resized '+sizes.length+' times');
   if(stop.width===start.width)failures.push(lang+' '+toIcons+' did not resize to final width');
  }
 }
 assert.equal((await saveBlur(false)).ok,true);await until('blur restored',()=>view.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter==="blur(18px)"'));
 assert.equal((await saveBlur(true)).ok,true);
 if(before.filter!=='none')failures.push('Hark compatibility opt-out missing (computed backdrop-filter '+before.filter+')');
 const other='http://comparison.invalid:'+p+'/chat';await shell('kinan.newTab('+JSON.stringify(other)+');1');const otherView=await until('comparison',()=>win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&v.webContents.getURL()===other&&v.getBounds().width>1));await until('comparison DOM',()=>otherView.webContents.executeJavaScript('!!document.querySelector(".pane")'));
 const compare=await otherView.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter');console.log('COMPARISON',compare,colours.get(otherView.webContents.id));if(compare==='none')failures.push('blur disabled on unrelated site');
 if(colours.get(otherView.webContents.id)!=='#ffffffff')failures.push('unrelated view changed backing colour');
 // Return to initial tab and verify hover-expand retains the existing at-most-one
 // native placement per open/fold and that KINAN reuses the same hint overlay.
 await shell('kinan.activate(browser.tabs.find(t=>t.url==='+JSON.stringify(url)+').id);pref.verticalTabsHoverExpand=true;save();kex.appearance();refresh();1');
 await until('Hark tab back',()=>win.contentView.children.includes(view)&&view.getVisible?.()!==false);
 await delay(500);
 const placements=[],rawBounds=view.setBounds.bind(view);
 view.setBounds=b=>{placements.push({...b});return rawBounds(b)};
 let prev=view.getBounds();
 await shell('setVtabsPeek(true);1');await until('hover opened',()=>shell('document.body.classList.contains("kx-vtabs-peek")&&!document.body.classList.contains("kx-vtabs-peek-glide")'));
 await delay(300);
 await shell('setVtabsPeek(false);1');await until('hover folded',()=>shell('!document.body.classList.contains("kx-vtabs-peek")&&!document.body.classList.contains("kx-vtabs-peek-glide")'));
 await delay(300);view.setBounds=rawBounds;
 const count=placements.filter(b=>{const changed=b.width!==prev.width||b.height!==prev.height||b.x!==prev.x;prev=b;return changed}).length;
 console.log('HOVER_PLACEMENTS',count);if(count>2)failures.push('hover page placement changed more than twice');
 const seen=[];
 for(let i=0;i<4;i++){
  await shell('api.hintView({lines:["Fixture tip '+i+'"],dir:"ltr",rect:{x:400,y:180,width:150,height:32},style:{fg:"#000000",bg:"#ffffff",border:"#cccccc",radius:"5px",fontSize:"12px"}})');
  await until('hint view',()=>win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&/hint-view.html$/.test(v.webContents.getURL())&&v.getVisible?.()!==false));
  seen.push(win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&/hint-view.html$/.test(v.webContents.getURL())).webContents.id);
  await shell('api.hintView(null)');await delay(50);
 }
 console.log('HINT_NATIVE_IDS',JSON.stringify(seen));if(new Set(seen).size!==1)failures.push('hint overlay not reused');
 await shell('kinan.activate(browser.tabs.find(t=>t.url==='+JSON.stringify(other)+').id);1');await until('comparison tab back',()=>win.contentView.children.includes(otherView)&&otherView.getVisible?.()!==false);await delay(300);
 const rb=otherView.getBounds();win.minimize();await delay(250);win.restore();await delay(700);const after=otherView.getBounds();console.log('MINIMIZE_RESTORE',JSON.stringify({before:rb,after}));if(rb.width!==after.width||rb.height!==after.height)failures.push('restore geometry changed');
 finish();
})().catch(finish);