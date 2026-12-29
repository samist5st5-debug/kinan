'use strict';
// Real local downloads and KINAN's download UI in a disposable Windows profile. No external sites.
const {app,BrowserWindow,dialog,webContents,safeStorage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-private-downloads-')),dest=path.join(root,'files');
fs.mkdirSync(dest);for(const k of ['userData','sessionData','desktop','logs','crashDumps'])app.setPath(k,root);app.setPath('downloads',dest);
app.setAppUserModelId=()=>{};app.disableHardwareAcceleration();app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.on('browser-window-created',(_,win)=>{win.show=win.showInactive=win.maximize=win.focus=()=>{}});
dialog.showMessageBox=async()=>({response:0});dialog.showErrorBox=(a,b)=>console.error(a,b);
require('../electron/service-fetch').createServiceFetch=()=>async()=>new Response('{}',{status:503});
for(const m of ['legacy-reminder-cleanup','legacy-bg-model-cleanup'])require('../electron/'+m).retire=async()=>{};
require('../electron/widevine').waitForWidevine=async()=>{};
fs.writeFileSync(path.join(root,'kinan-data.json'),JSON.stringify({language:'en',startupMode:'home',newTabMode:'kinan',downloadAskLocation:false,downloadScan:false,updateAutoCheck:false,clipboardRecording:false}));
const q=JSON.stringify,pause=ms=>new Promise(r=>setTimeout(r,ms)),js=(w,code)=>w.webContents.executeJavaScript(code,true);
async function until(name,fn){for(let i=0;i<250;i++){try{const v=await fn();if(v)return v}catch{}await pause(45)}throw Error('Timed out: '+name)}
const personal='isolated-private-private-tag',names={private:personal+'.txt',normal:'isolated-normal-tag.txt',slow:personal+'-slow.txt'};
const data={private:'a synthetic private download\n',normal:'a synthetic normal download\n',slow:'slow synthetic content\n'.repeat(1000)};
let slowOpen=false,slowResponded=false;
const server=http.createServer((req,res)=>{
 const route=req.url.split('/').at(-1);
 if(req.url.startsWith('/download/')&&names[route]){
  const bytes=Buffer.from(data[route]);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':bytes.length,'Content-Disposition':'attachment; filename="'+names[route]+'"'});
  if(route!=='slow')return res.end(bytes);
  slowOpen=true;res.write(bytes.subarray(0,4096));const timer=setTimeout(()=>{slowResponded=true;if(!res.destroyed)res.end(bytes.subarray(4096));},3400);timer.unref();return;
 }
 res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Local downloads test</title><main>Local test</main>');
});
require('../electron/main');
async function shell(old=[]){const w=await until('browser shell',()=>BrowserWindow.getAllWindows().find(w=>!old.includes(w)&&w.webContents.getURL().endsWith('/ui/index.html')));await until('browser state',()=>js(w,'typeof browser!=="undefined"&&!!browser.activeId'));return w}
async function privateWin(w){const old=BrowserWindow.getAllWindows();await js(w,"document.getElementById('privateToolbar').click();1");return shell(old)}
async function open(w,url){await js(w,'kinan.newTab('+q(url)+')');return until('test page loaded',()=>webContents.getAllWebContents().find(c=>c.getURL()===url&&!c.isLoading()))}
const download=(p,kind)=>js({webContents:p},"(()=>{const a=document.createElement('a');a.href="+q('/download/'+kind)+";a.download="+q(names[kind])+";document.body.append(a);a.click();return 1})()");
const list=w=>js(w,'browser.downloads');
const markOfFile=(kind)=>path.join(dest,names[kind]);
const rows=(w,k)=>js(w,'[...document.querySelectorAll('+q(k)+')].map(row=>row.textContent)');
const deadline=setTimeout(()=>app.exit(2),53000);
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 const normal=await shell(),origin='http://127.0.0.1:'+server.address().port;
 await js(normal,'KINAN_SETUP.close(false);1');await until('setup closed',()=>js(normal,'!document.getElementById("kinanSetup")'));
 const nw=await open(normal,origin+'/normal');
 const a=await privateWin(normal),b=await privateWin(normal);
 const ap=await open(a,origin+'/private-a'),bp=await open(b,origin+'/private-b');const privateSession=ap.session;assert.equal(privateSession,bp.session);
 await download(nw,'normal');await until('normal completed',async()=> (await list(normal)).some(d=>d.filename===names.normal&&d.status==='completed'));
 await download(ap,'private');await until('private completion shared',async()=>[await list(a),await list(b)].every(rows=>rows.some(d=>d.filename===names.private&&d.status==='completed')));
 assert(!(await list(normal)).some(d=>d.filename===names.private));assert(!(await list(a)).some(d=>d.filename===names.normal));
 assert.equal(fs.readFileSync(markOfFile('private'),'utf8'),data.private);
 const priv=(await list(b)).find(d=>d.filename===names.private);assert(!priv.path&&!priv.url&&!priv.sourceUrl);
 await js(b,'document.getElementById("downloadsToolbar").click();1');
 await until('private toolbar row renders',async()=> (await rows(b,'#downloadsPopover [data-dl-row]')).some(t=>t.includes(names.private)));
 await js(b,'document.querySelector("#downloadsPopover [data-download-history]").click();1');
 await until('private full manager row renders',async()=> (await rows(b,'#downloadManagerList [data-dl-row]')).some(t=>t.includes(names.private)));
 assert.equal(await js(b,'!!document.querySelector("#downloadManagerList [data-download-action=file]")'),false);
 await js(normal,'document.getElementById("downloadsToolbar").click();1');
 await until('normal toolbar row renders',async()=> (await rows(normal,'#downloadsPopover [data-dl-row]')).some(t=>t.includes(names.normal)));
 assert(!(await rows(normal,'#downloadsPopover [data-dl-row]')).some(t=>t.includes(personal)));
 a.destroy();assert((await list(b)).some(d=>d.filename===names.private),'one private window still sees same session');
 await download(bp,'slow');await until('slow private transfer active',async()=>slowOpen&&(await list(b)).some(d=>d.filename===names.slow&&d.status==='progressing'));
 assert(!slowResponded,'close while transfer still active');b.destroy();
 const fresh=await privateWin(normal),fp=await open(fresh,origin+'/fresh');assert.notEqual(fp.session,privateSession);assert.deepEqual(await list(fresh),[]);
 await until('slow file survives closure',()=>fs.existsSync(markOfFile('slow'))&&fs.readFileSync(markOfFile('slow'),'utf8')===data.slow);
 assert(!((await list(fresh)).length));assert(!(await list(normal)).some(d=>d.filename.includes(personal)));
 assert.equal(fs.readFileSync(markOfFile('private'),'utf8'),data.private);
 await until('profile persisted only normal',async()=>{
  const persisted=await require('../electron/profile-store').loadProfileStoreAsync(path.join(root,'kinan-data.json'),{safeStorage,sanitize:false});
  assert(!JSON.stringify(persisted.value).includes(personal));
  return persisted.value?.downloads?.some(d=>d.filename===names.normal);
 });
 console.log('PASS private downloads: real saved files; completed row in toolbar and manager; shared between private windows, hidden in normal, cleared on last close; active transfer survives closing last private window; no private metadata in saved profile.');
 server.close();clearTimeout(deadline);app.exit(0);
})().catch(e=>{console.error(e.stack);clearTimeout(deadline);app.exit(1)});