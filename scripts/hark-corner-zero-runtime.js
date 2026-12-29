'use strict';
// Radius 0 is the existing page-fullscreen state, not a customization option.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const {PAGE_RADIUS}=require('../electron/floating/floating-corners.js'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-corner-zero-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
if(process.env.KINAN_CORNER_DSF)app.commandLine.appendSwitch('force-device-scale-factor',process.env.KINAN_CORNER_DSF);
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let server,win;const delay=ms=>new Promise(r=>setTimeout(r,ms)),sh=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(30)}throw Error('timeout '+label)}
function finish(e){server?.close();if(e)console.error(e.stack||e);app.exit(e?1:0)}
setTimeout(()=>finish(Error('deadline')),100000).unref();
(async()=>{
 server=http.createServer((_q,res)=>res.end('<!doctype html><title>Fullscreen fixture</title><style>html,body{background:#28456c}</style><main>Fixture</main>'));await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('ready',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 await sh('document.getElementById("kinanSetup")?.remove();1');const url='http://127.0.0.1:'+server.address().port+'/';await sh('kinan.newTab('+JSON.stringify(url)+');1');
 const page=await until('website',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));
 for(const radius of Object.keys(PAGE_RADIUS)){
  await sh('pref.look.radius='+JSON.stringify(radius)+';save();kex.appearance();1');await until('selected radius',()=>page.kinanRadius===PAGE_RADIUS[radius]);
  await page.webContents.executeJavaScript('document.documentElement.requestFullscreen()',true);
  await until('zero radius fullscreen',()=>page.kinanRadius===0&&win.isFullScreen());
  const [w,h]=win.getContentSize(),b=page.getBounds();assert.deepEqual(b,{x:0,y:0,width:w,height:h});
  assert.equal(await sh('document.documentElement.classList.contains("page-framed")'),false);
  await page.webContents.executeJavaScript('document.exitFullscreen()',true);
  await until('restored',()=>page.kinanRadius===PAGE_RADIUS[radius]&&!win.isFullScreen());
  console.log('PASS existing radius zero: '+radius+' '+PAGE_RADIUS[radius]+' -> 0 -> '+PAGE_RADIUS[radius]);
 }
 finish();
})().catch(finish);
