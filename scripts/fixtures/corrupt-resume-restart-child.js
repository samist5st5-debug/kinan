'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {app,BrowserWindow,session,clipboard}=require('electron');
const repo=path.resolve(__dirname,'../..'),dir=process.env.KINAN_RESUME_FIXTURE,mode=process.env.KINAN_RESUME_MODE,url=process.env.KINAN_RESUME_URL,id='corrupt-fixture';
assert.ok(typeof dir==='string'&&path.dirname(dir)===require('node:os').tmpdir()&&path.basename(dir).startsWith('kinan-45-disk-restart-'),'disposable fixture only');
const dl=path.join(dir,'downloads'),dest=path.join(dl,'test.bin'),part=dest+'.kinanpart',manifest=part+'.json';
for(const key of ['userData','sessionData','desktop','logs','crashDumps'])app.setPath(key,dir);app.setPath('downloads',dl);app.setAppUserModelId=()=>{};app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP fixture.test 127.0.0.1, MAP * ~NOTFOUND');app.commandLine.appendSwitch('no-proxy-server');app.commandLine.appendSwitch('disable-background-networking');
clipboard.readText=()=>Promise.resolve('');clipboard.readHTML=()=>'';clipboard.writeText=()=>{};clipboard.write=()=>{};clipboard.writeImage=()=>{};clipboard.clear=()=>{};clipboard.availableFormats=()=>[];
for(const m of ['legacy-reminder-cleanup','legacy-bg-model-cleanup'])require(repo+'/electron/'+m).retire=async()=>{};
require(repo+'/electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const wait=ms=>new Promise(r=>setTimeout(r,ms));const js=(w,code)=>w.webContents.executeJavaScript(code,true);
const until=async(label,fn,ms=25000)=>{const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await wait(40)}throw Error('timeout '+label)};
const windowOf=name=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/'+name));
const row=async w=>await js(w,'browser.downloads.find(x=>x.id==='+JSON.stringify(id)+')');
const deadline=setTimeout(()=>{console.error('TIMEOUT native restart '+mode);app.exit(1)},60000);
if(mode==='first'){assert.equal(fs.existsSync(path.join(dir,'kinan-data.json')),false);fs.writeFileSync(part,'synthetic preserved prefix');fs.writeFileSync(manifest,'{malformed');
 // Session data set to this exact path; main default session should match.
 fs.writeFileSync(path.join(dir,'kinan-data.json'),JSON.stringify({language:'en',startupMode:'home',newTabMode:'kinan',downloadFolder:dl,downloadAskLocation:false,downloadScan:false,updateAutoCheck:false,clipboardRecording:false,floatingBrowserEnabled:true,downloads:[{id,filename:'test.bin',status:'interrupted',url,sourceUrl:url,path:dest,fast:true,fastSessionPath:dir,received:26,total:5*1048576+7}]}));
}
require(repo+'/electron/main.js');
app.whenReady().then(async()=>{
 console.log('session storagePath',session.defaultSession.storagePath);
 const normal=await until('main ready',async()=>{const w=windowOf('index.html');return w&&await js(w,'typeof browser!=="undefined"&&!!browser.activeId')&&w});
 await js(normal,'if(typeof KINAN_SETUP!=="undefined")KINAN_SETUP.close(false);1');
 if(mode==='first'){
  const paused=await until('restored resumable',async()=>{const d=await row(normal);return d?.status==='paused'&&d.canResume&&d});
  assert.equal(paused.id,id);assert.equal(await js(normal,'kinan.downloadControl('+JSON.stringify(id)+',"resume")'),true);
  const failed=await until('invalid row',async()=>{const d=await row(normal);return d?.resumeInvalid&&d});
  assert.equal(failed.canResume,false);assert.equal(failed.status,'interrupted');
  assert.equal(await js(normal,'kinan.downloadControl('+JSON.stringify(id)+',"resume")'),false);
  console.log('PASS actual main IPC rejects corrupt checkpoint, no second resume; quitting to persist real profile');
 }else{
  const failed=await until('disk-restored marker',async()=>{const d=await row(normal);return d?.resumeInvalid&&d});
  assert.equal(failed.canResume,false);assert.equal(failed.status,'interrupted');assert.equal(await js(normal,'kinan.downloadControl('+JSON.stringify(id)+',"resume")'),false);
  console.log('PASS second process loaded persisted invalid marker from synthetic profile');
  const old=BrowserWindow.getAllWindows();await js(normal,'document.getElementById("privateToolbar").click();1');
  const priv=await until('private shell',async()=>{const w=BrowserWindow.getAllWindows().find(w=>!old.includes(w)&&w.webContents.getURL().endsWith('/ui/index.html'));return w&&await js(w,'typeof browser!=="undefined"&&browser.private')&&w});
  assert.equal(await js(priv,'kinan.downloadRetry('+JSON.stringify(id)+')'),false);
  assert.equal(await js(priv,'browser.downloads.some(x=>x.id==='+JSON.stringify(id)+')'),false);
  console.log('PASS real private window cannot see or retry normal corrupt checkpoint');priv.destroy();
  const bar=await until('floating bar',()=>windowOf('floating-bar.html'));
  await js(bar,'floating.action("downloads",{anchor:{x:100,y:100,width:32,height:32}})');
  const panel=await until('floating downloads',()=>windowOf('floating-downloads.html'));
  const selector='[data-id="'+id+'"] .actions button';
  const info=await until('floating invalid row',()=>js(panel,`(()=>{const r=document.querySelector('[data-id="${id}"]');if(!r)return null;return {text:r.querySelector('small')?.textContent,actions:[...r.querySelectorAll('.actions button')].map(b=>b.getAttribute('aria-label')||b.title||b.textContent)}})()`));
  assert.match(info.text,/Resume data is invalid/i);assert.equal(info.actions.length,1);assert.match(info.actions[0],/Retry/i);
  await js(panel,`window.retryEvidence=false;document.querySelector(${JSON.stringify(selector)}).addEventListener('click',e=>window.retryEvidence=e.isTrusted,{once:true});1`);
  const box=await js(panel,`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  panel.webContents.sendInputEvent({type:'mouseMove',...box});panel.webContents.sendInputEvent({type:'mouseDown',...box,button:'left',clickCount:1});panel.webContents.sendInputEvent({type:'mouseUp',...box,button:'left',clickCount:1});await until('trusted click',()=>js(panel,'window.retryEvidence'));
  const done=await until('fresh retry completed',()=>js(normal,'browser.downloads.find(x=>x.id!=='+JSON.stringify(id)+'&&x.status==="completed")'));
  assert.notEqual(done.path,dest);assert.deepEqual(fs.readFileSync(done.path),Buffer.alloc(5*1048576+7,29));assert.equal(fs.readFileSync(part,'utf8'),'synthetic preserved prefix');assert.equal(fs.readFileSync(manifest,'utf8'),'{malformed');assert.equal(fs.existsSync(dest),false);
  console.log('PASS trusted native floating Retry only, fresh distinct destination byte-exact, old files retained');
 }
 clearTimeout(deadline);app.quit();
}).catch(e=>{console.error(e);clearTimeout(deadline);app.exit(1)});
