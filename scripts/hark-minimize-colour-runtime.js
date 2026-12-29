'use strict';
// Actual Windows taskbar minimize/restore of a disposable GPU-enabled KINAN.
// Trace native colors and the owned, synthetic page. HWND capture does not
// contain DWM's animation surface; it is not photographic DWM acceptance.
const {app,BrowserWindow,WebContentsView}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hark-minimize-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP comparison.invalid 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');app.commandLine.appendSwitch('disable-component-update');app.commandLine.appendSwitch('disable-background-networking');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const pageColours=new Map(),paints=[],O=WebContentsView.prototype.setBackgroundColor,W=BrowserWindow.prototype.setBackgroundColor;
WebContentsView.prototype.setBackgroundColor=function(c){if(this.webContents){pageColours.set(this.webContents.id,c);paints.push({kind:'view',id:this.webContents.id,c,t:performance.now()})}return O.call(this,c)};
BrowserWindow.prototype.setBackgroundColor=function(c){paints.push({kind:'window',id:this.id,c,t:performance.now()});return W.call(this,c)};
require('../electron/main.js');
const delay=ms=>new Promise(r=>setTimeout(r,ms));let win,server;const failures=[];
const sh=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=16000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(40)}throw Error('timeout '+label)}
function finish(e){server?.close();if(e)failures.push(String(e.stack||e));console.log(JSON.stringify({failures,profile,limitation:'DWM taskbar animation pixels cannot be captured by the application HWND.'}));app.exit(failures.length?1:0)}
setTimeout(()=>finish(Error('deadline')),170000).unref();
async function colourOracle(){
 const img=(await win.webContents.capturePage()).resize({width:48,height:24}),b=img.toBitmap(),rgb=[0,0,0];let weight=0;
 for(let i=0;i<b.length;i+=4){weight+=b[i+3]/255;rgb[0]+=b[i+2];rgb[1]+=b[i+1];rgb[2]+=b[i]}
 return '#'+rgb.map(x=>Math.round(x/Math.max(1,weight)).toString(16).padStart(2,'0')).join('');
}
const parse=h=>{const v=h.slice(-6);return [0,2,4].map(i=>parseInt(v.slice(i,i+2),16))};
const dist=(a,b)=>Math.max(...parse(a).map((x,i)=>Math.abs(x-parse(b)[i])));
async function pageSample(view){
 for(let i=0;i<8;i++){try{const image=await view.webContents.capturePage();if(!image.isEmpty())return [...image.resize({width:9,height:9}).toBitmap()]}catch{}await delay(200)}
 return null;
}
async function settle(){
 let old='',steady=0;await until('backing settled',async()=>{const c=win.getBackgroundColor();steady=c===old?steady+1:0;old=c;await delay(250);return steady>=7});
 return win.getBackgroundColor();
}
async function cycle(label,view){
 const stable=await settle(),oracle=await colourOracle(),beforeColour=pageColours.get(view.webContents.id),before=await pageSample(view),b=view.getBounds();
 const observations=[],target=win.id,id=view.webContents.id,events=[];
 const eventMin=()=>events.push('minimize'),eventRes=()=>events.push('restore');win.on('minimize',eventMin);win.on('restore',eventRes);
 const start=performance.now();
 const timer=setInterval(()=>observations.push({colour:win.getBackgroundColor(),minimized:win.isMinimized(),page:pageColours.get(id)}),16);
 try{
  win.minimize();await until('actual minimized',()=>win.isMinimized());await delay(500);
  win.restore();await until('actual restored',()=>!win.isMinimized());await delay(850);
 }finally{clearInterval(timer);win.removeListener('minimize',eventMin);win.removeListener('restore',eventRes)}
 const calls=paints.filter(p=>p.t>=start&&((p.kind==='window'&&p.id===target)||(p.kind==='view'&&p.id===id))),after=await pageSample(view),changes=before&&after?before.filter((c,i)=>Math.abs(c-after[i])>8).length:null;
 const result={label,stable,oracle,oracleDistance:dist(stable,oracle),pageBacking:beforeColour,events,samples:observations.length,colors:[...new Set(observations.map(x=>x.colour))],pageColors:[...new Set(observations.map(x=>x.page))],calls,geometrySame:JSON.stringify(b)===JSON.stringify(view.getBounds()),restoredSampleDiff:changes,captureAvailable:changes!==null};
 console.log(JSON.stringify(result));
 if(result.colors.some(c=>c!==stable)||result.pageColors.some(c=>c!==beforeColour)||calls.some(c=>c.c!==(c.kind==='window'?stable:beforeColour))||!result.geometrySame||changes>0||!events.includes('minimize')||!events.includes('restore'))failures.push(label+' changed during minimize or restore');
 if(result.oracleDistance>20)failures.push(label+' native backing differs from own shell average');
}
(async()=>{
 server=http.createServer((_q,res)=>res.end('<!doctype html><title>Fixture</title><style>html,body{margin:0;min-height:100%;background:#28456c}body{background-image:linear-gradient(120deg,#28456c,#31394d)}.pane{position:fixed;inset:12%;background:#ffffff33;backdrop-filter:blur(18px);border-radius:24px}</style><main class=pane>Synthetic fixture</main>'));await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 await sh('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=false;save();kex.appearance();refresh();1');
 for(const host of ['comparison.invalid','hark.com']){
  const url='http://'+host+':'+server.address().port+'/chat';await sh('kinan.newTab('+JSON.stringify(url)+');1');
  const view=await until('fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));await until('page',()=>view.webContents.executeJavaScript('!!document.querySelector(".pane")'));
  if(host==='hark.com'){assert.equal((await sh('api.siteStyleSave('+JSON.stringify({url,host,options:{disableBackdropBlur:true}})+')')).ok,true);await until('blur off',()=>view.webContents.executeJavaScript('getComputedStyle(document.querySelector(".pane")).backdropFilter==="none"'));}
  for(const theme of ['light','midnight']){
   await sh('pref.theme='+JSON.stringify(theme)+';save();applyTheme();applyWallpaper();render();1');await delay(1200);
   for(let i=0;i<3;i++)await cycle(host+' '+theme+' '+(i+1),view);
  }
 }
 finish();
})().catch(finish);
