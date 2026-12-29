'use strict';
// Synthetic Hark-like page only; capturePage is the owned shell, not a desktop capture.
const {app,BrowserWindow,WebContentsView}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const {PAGE_RADIUS}=require('../electron/floating/floating-corners.js');
const matrix=process.env.KINAN_CORNER_MATRIX==='1';
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hark-corners-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP comparison.invalid 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
if(process.env.KINAN_CORNER_DSF)app.commandLine.appendSwitch('force-device-scale-factor',process.env.KINAN_CORNER_DSF);
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const colours=new Map(),orig=WebContentsView.prototype.setBackgroundColor;
WebContentsView.prototype.setBackgroundColor=function(colour){if(this.webContents)colours.set(this.webContents.id,colour);return orig.call(this,colour)};
require('../electron/main.js');
const delay=ms=>new Promise(r=>setTimeout(r,ms));let win,server,done=false,failures=[];
async function until(label,test,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(25)}throw Error('timeout '+label)}
function finish(e){if(done)return;done=true;server?.close();if(e)failures.push(String(e.stack||e));console.log(JSON.stringify({failures,profile},null,2));app.exit(failures.length?1:0)}
setTimeout(()=>finish(Error('deadline')),230000).unref();
const page='<!doctype html><title>Glass fixture</title><style>html,body{margin:0;min-height:100%;background:#28456c;color:white}body{background-image:linear-gradient(120deg,#28456c,#31394d)}.pane{position:fixed;left:4%;right:4%;top:8%;bottom:12%;background:rgba(255,255,255,.16);backdrop-filter:blur(18px);border-radius:20px}</style><main class=pane>Glass fixture</main>';
const sh=code=>win.webContents.executeJavaScript(code,true);
const menus=[['downloads','openDownloadsPopover()','closeDownloadsPopover()','downloadsPopover'],['main','popupMenu("main")','hideMenu()','menu'],['tabs','openTabOverflow()','closeTabOverflow()','tabOverflowMenu']];
async function snapshot(view){
 const b=view.getBounds(),kids=win.contentView.children,info=await sh(`(()=>{const f=document.querySelector('body>.kx-page-frame:not([hidden])'),s=getComputedStyle(f),r=f.getBoundingClientRect();return{under:document.documentElement.classList.contains('kx-shell-under'),corner:parseFloat(s.borderTopLeftRadius)-parseFloat(s.borderLeftWidth),cornerRight:parseFloat(s.borderTopRightRadius)-parseFloat(s.borderRightWidth),mask:s.maskImage,frame:[r.x,r.y,r.width,r.height],top:parseFloat(s.borderTopWidth),left:parseFloat(s.borderLeftWidth),right:parseFloat(s.borderRightWidth),bottom:parseFloat(s.borderBottomWidth),rail:document.getElementById('verticalTabs').getBoundingClientRect().width,chrome:document.getElementById('browserChrome').getBoundingClientRect().bottom}})()`);
 const img=await win.webContents.capturePage(),size=img.getSize(),scale=size.width/win.getContentSize()[0],data=img.toBitmap();
 const alpha=(x,y)=>data[(Math.round(y*scale)*size.width+Math.round(x*scale))*4+3];
 const r=view.kinanRadius||0,rad=Number(await sh('parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--page-frame-r"))||0'));
 const left=[],right=[];
 for(let y=0;y<rad;y++)for(let x=0;x<rad;x++){
  left.push(alpha(b.x+x,b.y+y));right.push(alpha(b.x+b.width-1-x,b.y+y));
 }
 // Shell alpha is measured directly. Native corner is separate; do not claim composite HWND capture.
 return {bounds:b,native:r,backing:colours.get(view.webContents.id),shellOrder:kids.indexOf(kids.find(v=>v.webContents===win.webContents))-kids.indexOf(view),...info,alphaLeft:left,alphaRight:right,rad};
}
(async()=>{
 server=http.createServer((_q,res)=>res.end(page));await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 await until('shell',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 win.webContents.setBackgroundThrottling(false);await sh('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.tabHoverPreview=false;pref.verticalTabs=true;pref.verticalTabsIcons=false;pref.verticalTabsHoverExpand=false;save();kex.appearance();refresh();1');
 const port=server.address().port;
 for(const host of matrix?['hark.com']:['hark.com','comparison.invalid']){
  const url='http://'+host+':'+port+'/chat';await sh('kinan.newTab('+JSON.stringify(url)+');1');
  const v=await until('fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));
  await until('page',()=>v.webContents.executeJavaScript('!!document.querySelector(".pane")'));
  if(host==='hark.com'){assert.equal((await sh('api.siteStyleSave('+JSON.stringify({url,host,options:{disableBackdropBlur:true}})+')')).ok,true);await until('blur opted out',()=>v.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter==="none"'));}
  for(const lang of ['ar','en'])for(const radius of matrix?Object.keys(PAGE_RADIUS):['soft'])for(const icons of [false,true]){
   await sh('kinan.setLanguage('+JSON.stringify(lang)+');pref.look.radius='+JSON.stringify(radius)+';pref.verticalTabsIcons='+icons+';save();kex.appearance();refresh();1');await delay(850);
   await until('native corner choice',()=>v.kinanRadius===PAGE_RADIUS[radius]);
   if(matrix){
    const start=v.getBounds(),calls=[],orig=v.setBounds.bind(v);v.setBounds=box=>{calls.push(box);return orig(box)};
    await sh('document.getElementById("vtabsCollapse").click();1');
    await until('rail transition',()=>sh('!document.body.classList.contains("kx-vtabs-morph")&&document.body.classList.contains("kx-vertical-icons")==='+(!icons)));
    await delay(200);v.setBounds=orig;let last=start;const changes=calls.filter(b=>{const changed=b.width!==last.width||b.height!==last.height;last=b;return changed}).length;
    console.log(JSON.stringify({host,lang,radius,operation:icons?'expand':'fold',changes,from:start.width,to:v.getBounds().width,native:v.kinanRadius}));
    if(changes!==1||start.width===v.getBounds().width||v.kinanRadius!==PAGE_RADIUS[radius])failures.push(lang+' '+radius+' rail transition');
   }
   for(const [name,open,close,id] of (matrix?menus.slice(0,1):menus)){
    await until('rest',()=>sh('document.documentElement.classList.contains("kx-shell-under")'));
    const a=await snapshot(v);await sh(open+';1');await until('open',()=>sh('!document.getElementById('+JSON.stringify(id)+').hidden'));await until('raised',()=>win.contentView.children.indexOf(win.contentView.children.find(w=>w.webContents===win.webContents))>win.contentView.children.indexOf(v));await delay(250);
    const b=await snapshot(v);await sh(close+';1');await until('closed',()=>sh('document.getElementById('+JSON.stringify(id)+').hidden'));await delay(300);const c=await snapshot(v);
    const trim=s=>{const {alphaLeft,alphaRight,...r}=s;return{...r,leftOpaque:alphaLeft.filter(a=>a>=250).length,rightOpaque:alphaRight.filter(a=>a>=250).length}};
    console.log(JSON.stringify({host,lang,radius,icons,name,rest:trim(a),open:trim(b),close:trim(c)}));
    if(JSON.stringify(a.bounds)!==JSON.stringify(b.bounds)||JSON.stringify(a.bounds)!==JSON.stringify(c.bounds))failures.push(host+' '+lang+' '+radius+' '+name+' bounds moved');
    if(a.shellOrder>=0||b.shellOrder<=0||c.shellOrder>=0)failures.push(host+' '+lang+' '+radius+' '+name+' shell order');
    if(b.native!==0||c.native!==a.native)failures.push(host+' '+lang+' '+radius+' '+name+' original anti-flash workaround changed');
    // Visible radius is native while underneath, CSS when the shell is above.
    // Assert both curve radius and inner frame boundaries, on both sides.
    const k=await sh('innerWidth')/win.getContentSize()[0];
    const expected=a.native*k;
    if(Math.abs(b.corner-expected)>.12||Math.abs(b.cornerRight-expected)>.12)failures.push(host+' '+lang+' '+radius+' '+name+' visible radius differs: '+b.corner+' vs '+expected);
    for(const s of [a,b,c]){
     const [x,y,w,h]=s.frame,box=s.bounds;
     if(Math.abs(x+s.left-box.x*k)>.12||Math.abs(y+s.top-box.y*k)>.12||Math.abs(x+w-s.right-(box.x+box.width)*k)>.12||Math.abs(y+h-s.bottom-(box.y+box.height)*k)>.12)failures.push(host+' '+lang+' '+radius+' '+name+' shell inner bounds drift');
    }
    if(a.backing!==b.backing||a.backing!==c.backing)failures.push(host+' '+lang+' '+radius+' '+name+' backing changed');
    if(a.rad!==b.rad||a.rad!==c.rad)failures.push(host+' '+lang+' '+radius+' '+name+' frame radius changed');
   }
  }
 }
 finish();
})().catch(finish);
