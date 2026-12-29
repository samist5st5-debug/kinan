'use strict';
// KINAN diagnostic: does YouTube load with the ad blocker? Run from the repo root:
//   npx electron scripts/youtube-adblock-live.js
// Manual, Windows-only live check (needs the internet): YouTube with blocking off, and with the scriptlets injected
// the old way (one call each), the KINAN way (scriptlet-bundle.js) and without scriptlets. Writes youtube-adblock-live.json.
const {app,BrowserWindow,session,ipcMain}=require('electron');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const ROOT=process.cwd();
const {createAdBlocker}=require(path.join(ROOT,'electron/adblock/ad-blocker.js'));
app.disableHardwareAcceleration();app.on('window-all-closed',()=>{});
const URLS=['https://www.youtube.com/','https://www.youtube.com/watch?v=jNQXAC9IVRw','https://www.google.com/'];
const {bundleScriptlets}=require(path.join(ROOT,'electron/adblock/scriptlet-bundle.js'));
const appData=process.env.APPDATA||path.join(os.homedir(),'AppData','Roaming');
const userDirs=['kinan-browser','KINAN Browser','KINAN'].map(n=>path.join(appData,n)).filter(d=>fs.existsSync(path.join(d,'adblock-hosts.txt'))||fs.existsSync(path.join(d,'easylist.txt')));
const preload=path.join(os.tmpdir(),'kinan-diag-preload.js');
fs.writeFileSync(preload,`const {ipcRenderer,webFrame}=require('electron');try{const s=ipcRenderer.sendSync('diag-scripts',location.href);for(const x of s)webFrame.executeJavaScript(x).catch(e=>ipcRenderer.send('diag-err',String(e&&e.message||e)))}catch(e){ipcRenderer.send('diag-err','preload '+e.message)}`);
const shape=(mode,list)=>mode.endsWith('-bundle')?[bundleScriptlets(list)].filter(Boolean):list;
let current=null;
ipcMain.on('diag-scripts',(e,href)=>{e.returnValue=current?.scriptlets&&current.engine?shape(current.mode,current.engine.scripts?.(href)||[]):[]});
ipcMain.on('diag-err',(e,m)=>{current?.errors.push('scriptlet: '+m)});
async function makeEngine(mode){
 if(mode==='off')return null;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-diag-'));
 if(mode.startsWith('user')){const src=userDirs[0];if(!src)return 'no-user-dir';for(const f of fs.readdirSync(src))if(/\.(txt|json)$/.test(f)&&/^(easy|ubo|liste|adblock-hosts)/.test(f))fs.copyFileSync(path.join(src,f),path.join(dir,f))}
 const blocked=[];
 const eng=createAdBlocker({cachePath:path.join(dir,'adblock-hosts.txt'),fetchImpl:null,onBlocked:d=>blocked.push(d?.url||String(d))});
 await eng.initialize?.();
 return {eng,blocked,dir};
}
async function run(mode){
 const made=await makeEngine(mode);if(made==='no-user-dir')return {mode,error:'no userData lists found',searched:appData};
 const ses=session.fromPartition('diag-'+mode+'-'+Date.now());
 const blocked=[];
 if(made){made.eng.attach(ses);made.eng.setEnabled?.(true);
  ses.webRequest.onErrorOccurred(d=>{if(/BLOCKED_BY_CLIENT/.test(d.error))blocked.push(d.resourceType+' '+d.url.slice(0,140))})}
 const out={mode,status:made?made.eng.status():null,pages:[]};
 for(const url of URLS){
  current={mode,engine:made&&{scripts:u=>{try{return require(path.join(ROOT,'electron/adblock/ad-blocker.js'))&&made.eng.scripts?made.eng.scripts(u):[]}catch{return []}}},scriptlets:!!made&&!mode.endsWith('nosc'),errors:[]};
  blocked.length=0;
  const w=new BrowserWindow({show:false,width:1280,height:800,webPreferences:{session:ses,preload,sandbox:false,contextIsolation:true}});
  const fails=[];w.webContents.on('did-fail-load',(e,code,desc,u,main)=>{if(main)fails.push(code+' '+desc)});
  w.webContents.on('console-message',(e,level,msg)=>{if(level>=3&&current.errors.length<15)current.errors.push(String(msg).slice(0,200))});
  w.webContents.on('render-process-gone',(e,d)=>fails.push('renderer gone '+d.reason));
  console.log('DIAG',mode,url);const t0=Date.now();w.loadURL(url).catch(e=>fails.push('load '+e.message));
  await new Promise(r=>setTimeout(r,Number(process.env.DIAG_WAIT||25000)));
  let probe={};try{probe=await Promise.race([new Promise((_,j)=>setTimeout(()=>j(Error('probe timeout')),8000)),w.webContents.executeJavaScript(`(()=>{const v=document.querySelector('video');return{title:document.title,ready:document.readyState,bodyText:(document.body&&document.body.innerText||'').length,ytdApp:!!document.querySelector('ytd-app'),contents:document.querySelectorAll('ytd-rich-item-renderer,ytd-video-renderer,ytd-compact-video-renderer').length,video:v?{rs:v.readyState,t:v.currentTime,paused:v.paused,err:v.error&&v.error.code}:null,errorScreen:!!document.querySelector('yt-playability-error-supported-renderers:not([hidden]), #error-screen ytd-enforcement-message-view-model')}})()`)])}catch(e){probe={probeError:e.message}}
  out.pages.push({url,ms:Date.now()-t0,fails,probe,scriptlets:made&&current.scriptlets?(made.eng.scripts?made.eng.scripts(url).length:'n/a'):0,errors:current.errors,blocked:blocked.slice(0,25),blockedCount:blocked.length});
  w.destroy();
 }
 return out;
}
app.whenReady().then(async()=>{
 const results={electron:process.versions.electron,userDirs,files:userDirs[0]?fs.readdirSync(userDirs[0]).filter(f=>/\.(txt|json|bin)$/.test(f)).map(f=>{const s=fs.statSync(path.join(userDirs[0],f));return f+' '+s.size+' '+s.mtime.toISOString()}):[],runs:[]};
 for(const mode of ['off','user','user-bundle','user-nosc','bundled-bundle'])try{results.runs.push(await run(mode))}catch(e){results.runs.push({mode,error:e.stack})}
 const file=path.join(ROOT,'youtube-adblock-live.json');fs.writeFileSync(file,JSON.stringify(results,null,1));console.log('WROTE',file);app.quit();
});
