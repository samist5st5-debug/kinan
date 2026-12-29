'use strict';
// Public page only, isolated test profile. No account/session transfer.
// Run: electron scripts/hark-public-preview.js [--keep-open]
// --keep-open is for a subsequent manual test authorized by the user.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hark-public-preview-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,ms=30000){const end=Date.now()+ms;while(Date.now()<end){try{const r=await test();if(r)return r}catch{}await delay(100)}throw Error('timeout '+label)}
(async()=>{
 await app.whenReady();
 const win=await until('shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 const shell=code=>win.webContents.executeJavaScript(code,true);
 await until('shell API',()=>shell('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 await shell('document.getElementById("kinanSetup")?.remove();pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=false;save();kex.appearance();refresh();kinan.newTab("https://hark.com/chat");1');
 const view=await until('Hark public page',()=>win.contentView.children.find(v=>{try{return new URL(v.webContents.getURL()).hostname==='hark.com'&&!v.webContents.isLoading()&&v.getBounds().width>1}catch{return false}}));
 console.log('Public Hark URL (origin + path only):',new URL(view.webContents.getURL()).origin+new URL(view.webContents.getURL()).pathname);
 console.log('Isolated profile:',profile);
 for(const icons of [false,true,false,true]){
  const old=view.getBounds();
  await shell('document.getElementById("vtabsCollapse").click();1');
  await until('rail',()=>shell('!document.body.classList.contains("kx-vtabs-morph")&&document.body.classList.contains("kx-vertical-icons")==='+icons));
  await delay(250);console.log('RAIL',icons,old.width,view.getBounds().width);
 }
 win.minimize();await delay(300);win.restore();await delay(500);console.log('MINIMIZE_RESTORE',view.getBounds());
 if(!process.argv.includes('--keep-open'))app.exit(0);
})().catch(e=>{console.error(e.message);app.exit(1)});
