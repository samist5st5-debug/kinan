'use strict';
// Capture ONLY the disposable window by its exact native HWND with PrintWindow.
// Never enumerate windows, capture the desktop or use another window's handle.
const {app,BrowserWindow,WebContentsView,nativeImage}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const {PAGE_RADIUS}=require('../electron/floating/floating-corners.js');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hark-corner-pixels-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,server,done=false,failed=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms)),sh=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(50)}throw Error('timeout '+label)}
function finish(e){if(done)return;done=true;server?.close();if(e)failed.push(String(e.stack||e));console.log(JSON.stringify({failed,profile}));app.exit(failed.length?1:0)}
setTimeout(()=>finish(Error('deadline')),230000).unref();
async function capture(label,view,radius){
 const hwnd=win.getNativeWindowHandle().readBigUInt64LE().toString(),file=path.join(profile,label+'.png');
 const ps=`Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class OwnedCapture {
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int left,top,right,bottom;}
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
}
"@
$h=[IntPtr]::new([long]${hwnd});$r=New-Object OwnedCapture+RECT
if(![OwnedCapture]::GetClientRect($h,[ref]$r)){throw "GetClientRect"}
$b=[Drawing.Bitmap]::new($r.right-$r.left,$r.bottom-$r.top);$g=[Drawing.Graphics]::FromImage($b);$dc=$g.GetHdc()
try{if(![OwnedCapture]::PrintWindow($h,$dc,3)){throw "PrintWindow returned false"}}finally{$g.ReleaseHdc($dc);$g.Dispose()}
$b.Save('${file.replace(/'/g,"''")}',[Drawing.Imaging.ImageFormat]::Png);$b.Dispose()`;
 try{await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(ps,'utf16le').toString('base64')],{windowsHide:true,timeout:12000,stdio:'pipe'})}catch(e){throw Error('Owned HWND capture unavailable: '+String(e.stderr||e.message).slice(0,180))}
 const image=nativeImage.createFromPath(file),{width,height}=image.getSize(),b=view.getBounds(),sz=win.getContentSize(),scale=width/sz[0],data=image.toBitmap(),pixel=(x,y)=>{const i=(y*width+x)*4;return[data[i+2],data[i+1],data[i]]};
 const left=Math.round(b.x*scale),right=Math.round((b.x+b.width)*scale),top=Math.round(b.y*scale),r=Math.round(radius*scale);
 // Verify the capture actually includes the known magenta fixture, rather than an empty GPU surface.
 const centre=pixel(Math.round((left+right)/2),Math.round(top+(height-top)*.67));
 if(centre[0]<180||centre[1]>75||centre[2]<150)throw Error('PrintWindow did not include synthetic page: '+centre.join(','));
 const corners={},sides={};
 for(const [side,x,step] of [['left',left,1],['right',right-1,-1]]){
  corners[side]=[];sides[side]=[];
  for(let dy=0;dy<r;dy++)for(let dx=0;dx<r;dx++)corners[side].push(pixel(x+step*dx,top+dy));
  for(let n=0;n<5;n++){const y=top+Math.round((height-top)*(.50+n*.07));for(let dx=-3;dx<=3;dx++){const px=x+step*dx;if(px>=0&&px<width)sides[side].push(pixel(px,y))}}
 }
 // Delete full bitmap after reading pixel data; it is the synthetic window only.
 fs.unlinkSync(file);
 return {corners,sides,centre,r,scale};
}
function diff(a,b){let max=0,count=0,mean=0;for(let i=0;i<a.length;i++){const d=Math.max(...a[i].map((x,k)=>Math.abs(x-b[i][k])));max=Math.max(max,d);mean+=d;if(d>8)count++}return{max,count,mean:mean/a.length,total:a.length}}
(async()=>{
 server=http.createServer((_q,res)=>res.end('<!doctype html><title>Owned pixel fixture</title><style>html,body{margin:0;min-height:100%;background:#ee00cc}.pane{position:fixed;top:12%;left:25%;width:50%;height:25%;background:#28456c88;backdrop-filter:blur(18px)}</style><main class=pane>Fixture</main>'));await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 win.webContents.setBackgroundThrottling(false);await sh('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.tabHoverPreview=false;pref.verticalTabs=true;pref.verticalTabsIcons=false;pref.verticalTabsHoverExpand=false;save();kex.appearance();refresh();1');
 const url='http://hark.com:'+server.address().port+'/chat';await sh('kinan.newTab('+JSON.stringify(url)+');1');const view=await until('fixture',()=>win.contentView.children.find(v=>v instanceof WebContentsView&&v.webContents.getURL()===url&&v.getBounds().width>1));await until('page',()=>view.webContents.executeJavaScript('!!document.querySelector(".pane")'));
 assert.equal((await sh('api.siteStyleSave('+JSON.stringify({url,host:'hark.com',options:{disableBackdropBlur:true}})+')')).ok,true);await delay(700);
 const detached=()=>win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/ui/menu-surface.html')&&v.getVisible?.()===true);
 const raised=()=>win.contentView.children.indexOf(win.contentView.children.find(v=>v.webContents===win.webContents))>win.contentView.children.indexOf(view);
 const stable=async(label,radius)=>{
  let old;for(let attempt=0;attempt<4;attempt++){await delay(600);const a=await capture(label+'-'+attempt,view,radius);if(old&&diff(old.corners.left,a.corners.left).count===0&&diff(old.corners.right,a.corners.right).count===0)return a;old=a}
  throw Error('unstable owned screenshot '+label);
 };
 for(const lang of ['ar','en'])for(const radius of Object.keys(PAGE_RADIUS)){
  const r=PAGE_RADIUS[radius];await sh('kinan.setLanguage('+JSON.stringify(lang)+');pref.look.radius='+JSON.stringify(radius)+';save();kex.appearance();1');await until('native corner ready',()=>view.kinanRadius===r&&!raised());await delay(1000);
  const a=await stable(lang+'-'+radius+'-rest',r);await sh('openDownloadsPopover();1');await until('detached',detached);assert.equal(raised(),false);assert.equal(view.kinanRadius,r);await delay(700);const b=await stable(lang+'-'+radius+'-open',r);await sh('closeDownloadsPopover();1');await until('closed',()=>!detached()&&!raised()&&view.kinanRadius===r);await delay(700);const c=await stable(lang+'-'+radius+'-close',r);
  const areas=[diff(a.corners.left,b.corners.left),diff(a.corners.right,b.corners.right),diff(a.corners.left,c.corners.left),diff(a.corners.right,c.corners.right)];
  if(areas.some(x=>x.count!==0))failed.push(lang+' '+radius+' compositor corner pixels changed');
  console.log(JSON.stringify({lang,radius,scale:a.scale,r:a.r,centre:a.centre,openLeft:diff(a.corners.left,b.corners.left),openRight:diff(a.corners.right,b.corners.right),closeLeft:diff(a.corners.left,c.corners.left),closeRight:diff(a.corners.right,c.corners.right),sidesOpenLeft:diff(a.sides.left,b.sides.left),sidesOpenRight:diff(a.sides.right,b.sides.right)}));
 }
 finish();
})().catch(finish);
