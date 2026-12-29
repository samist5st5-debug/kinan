'use strict';
const {app,BrowserWindow}=require('electron');
// Drives real split WebContentsViews and the settings shell with an isolated profile.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-split-sidebar-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('force-device-scale-factor','1.25');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
const realId=app.setAppUserModelId.bind(app);app.setAppUserModelId=()=>realId('com.kinan.qa.splitsidebar');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<title>QA pane</title><p>Owned local split fixture</p>')});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(name,fn){for(let i=0;i<180;i++){const val=await fn();if(val)return val;await sleep(60)}throw Error(name+' timed out')}
const watchdog=setTimeout(()=>{console.error('FAIL split sidebar deadline');app.exit(1)},85000);
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 const win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 const js=src=>win.webContents.executeJavaScript(src);
 await until('shell',()=>js('typeof kex!=="undefined"&&typeof browser!=="undefined"&&!!browser.activeId').catch(()=>false));
 win.webContents.setBackgroundThrottling(false);if(win.isMaximized())win.unmaximize();
 win.setBounds({x:-3500,y:40,width:840,height:700});
 await until('normal native geometry',()=>{const [w,h]=win.getContentSize();return !win.isMaximized()&&w>750&&w<850&&h>640&&h<710});
 const urls=['/one','/two'].map(p=>'http://127.0.0.1:'+server.address().port+p);
 for(const url of urls)await js('kinan.newTab('+JSON.stringify(url)+')');
 const ids=await until('two local tabs',async()=>{const a=await js('('+JSON.stringify(urls)+').map(u=>browser.tabs.find(t=>t.url===u)?.id)');return a.every(Number.isInteger)&&a});
 for(const lang of ['ar','en']){
  const rtl=lang==='ar';await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js('kinan.splitView("close")');await js('kinan.activate('+ids[0]+')');
  assert((await js('kinan.splitView("open",'+ids[1]+','+rtl+')')).ok);
  const pageBounds=()=>win.contentView.children.filter(v=>v.getVisible?.()&&!v.webContents?.isLoading()&&urls.includes(v.webContents?.getURL())).map(v=>({...v.getBounds(),url:v.webContents.getURL()})).sort((a,b)=>a.x-b.x);
  const collect=async(side,on)=>{
   await js('pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=false;pref.sidebarVisible='+on+';pref.sidebarAutoHide=false;pref.sidebarSide='+JSON.stringify(side)+';save();kex.appearance();kex.sync();render();sendBounds();1');
   await until('controls visible',()=>js('!!document.getElementById("verticalTabs")&&!!document.getElementById("quickSidebar")&&document.getElementById("quickSidebar").hidden==='+!on));
   await sleep(750);
   const p=await until('two native views',()=>{const b=pageBounds();return b.length===2&&b});
   const [w,h]=win.getContentSize(),scale=await js('devicePixelRatio'),rail=await js('document.getElementById("verticalTabs").getBoundingClientRect().width');
   assert.equal(scale,1.25);assert(rail>25);
   assert(p.every(x=>x.x>=0&&x.width>100&&x.height>100&&x.x+x.width<=w+1&&x.y<h&&x.y+x.height>=h-1&&x.y+x.height<=h+32),JSON.stringify({w,h,p,lang,side,on,scale,rail}));
   assert(p[1].x-p[0].x-p[0].width>=5&&p[1].x-p[0].x-p[0].width<=8);
   assert.equal(p[rtl?1:0].url,urls[0]);
   return {left:p[0].x,right:p[1].x+p[1].width,widths:p.map(v=>v.width)};
  };
  for(const side of ['left','right']){
   const base=await collect(side,false),pinned=await collect(side,true);
   const inset=side==='left'?pinned.left-base.left:base.right-pinned.right;
   assert(inset>=47&&inset<=49,'the '+side+' sidebar reserves about 48 DIPs, got '+inset+' '+JSON.stringify({base,pinned}));
   const other=side==='left'?pinned.right-base.right:pinned.left-base.left;
   assert(Math.abs(other)<=1,'opposite edge remained stable');
   console.log(JSON.stringify({lang,side,inset,baseline:base.widths,pinned:pinned.widths}));
  }
 }
 console.log('PASS Windows 125% native split panes with sidebar on either side in Arabic and English');
 clearTimeout(watchdog);server.close();app.exit(0);
})().catch(e=>{clearTimeout(watchdog);console.error(e);app.exit(1)});
