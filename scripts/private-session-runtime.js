'use strict';
// Local synthetic sites only. Keep all windows hidden and all profile writes under a new test directory.
const {app,webContents,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-private-qa-'));
for(const key of ['userData','sessionData','downloads'])app.setPath(key,root);
app.disableHardwareAcceleration();
// Optional diagnostics only. Never set the process-wide flag in production.
const phaseout=process.argv.includes('--qa-phaseout');
const frames=process.argv.includes('--qa-frames');
const probe=frames||phaseout||process.argv.includes('--qa-engine');
if(phaseout)app.commandLine.appendSwitch('test-third-party-cookie-phaseout');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1');
app.on('browser-window-created',(_,win)=>{win.show=win.showInactive=win.maximize=win.focus=()=>{}});
dialog.showErrorBox=(a,b)=>console.error(a,b);dialog.showMessageBox=async()=>({response:0});
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/legacy-reminder-cleanup.js').retire=async()=>{};
require('../electron/widevine.js').waitForWidevine=async()=>{};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=(w,exp)=>w.webContents.executeJavaScript(exp,true);
async function until(name,f){for(let i=0;i<200;i++){const v=await f();if(v)return v;await pause(40)}throw Error(name)}
let hits=0;
const server=http.createServer((req,res)=>{
 if(req.url==='/cookie-check'){
  res.setHeader('Content-Type','text/html');
  return res.end('<input autocomplete="off"><script>onmessage=e=>window.report=e.data</script><iframe src="http://localhost:'+server.address().port+'/frame"></iframe>');
 }
 if(req.url==='/download'){res.setHeader('Content-Disposition','attachment; filename="qa-download.txt"');return res.end('local file')}
 if(req.url==='/cached'){res.setHeader('Cache-Control','public,max-age=600');return res.end(String(++hits))}
 if(req.url==='/nested'){res.setHeader('Content-Type','text/html');return res.end('<iframe src="http://127.0.0.1:'+server.address().port+'/middle"></iframe>')}
 if(req.url==='/middle'){res.setHeader('Content-Type','text/html');return res.end('<iframe src="http://localhost:'+server.address().port+'/leaf"></iframe>')}
 if(req.url==='/leaf'){res.setHeader('Content-Type','text/html');return res.end('<script>document.cookie="nested=yes;Secure;SameSite=None;Path=/";top.postMessage([document.cookie,'+JSON.stringify(req.headers.cookie||'')+'],"*")</script>')}
 if(req.url==='/frame'){res.setHeader('Set-Cookie','thirdwrite=abc;Secure;SameSite=None;Path=/');res.setHeader('Content-Type','text/html');return res.end('<script>parent.postMessage([document.cookie,'+JSON.stringify(req.headers.cookie||'')+'],"*")</script>')}
 if(req.url==='/sw.js'){res.setHeader('Content-Type','application/javascript');return res.end("self.addEventListener('install',()=>self.skipWaiting())")}
 res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Local QA</title><p>Local QA</p>');
});
server.listen(0,'127.0.0.1');
try{require('../electron/main.js')}catch(error){console.error(error);app.exit(1)}
const shell=async(old=[])=>{
 const win=await until('new shell',()=>BrowserWindow.getAllWindows().find(w=>!old.includes(w)&&w.webContents.getURL().endsWith('/ui/index.html')));
 await until('ready',()=>js(win,"typeof browser!=='undefined'&&browser.activeId"));
 assert(!win.isVisible());return win;
};
const privateWin=async w=>{const old=BrowserWindow.getAllWindows();await js(w,"document.getElementById('privateToolbar').click()");return shell(old)};
const open=async(w,url)=>{
 const id=await js(w,'kinan.newTab('+JSON.stringify(url)+')');
 const wc=await until('page '+url,()=>webContents.getAllWebContents().find(c=>c.getURL()===url&&!c.isLoading()));
 return {id,webContents:wc};
};
const read=w=>js(w,`(async()=>[document.cookie,localStorage.k??null,sessionStorage.k??null,(await indexedDB.databases()).map(x=>x.name),await caches.keys(),(await navigator.serviceWorker.getRegistrations()).length])()`);
const deadline=setTimeout(()=>app.exit(3),18500);
(async()=>{
 await app.whenReady();
 const n=await shell(),url='http://127.0.0.1:'+server.address().port+'/';
 let regular,installed,ext;
 if(probe){
  ext=path.join(root,'fixture');fs.mkdirSync(ext);
  fs.writeFileSync(path.join(ext,'manifest.json'),JSON.stringify({manifest_version:3,name:'Local QA',version:'1.0',incognito:frames?'spanning':'split',content_scripts:[{matches:['http://127.0.0.1/*'],js:['marker.js']}]}));
  fs.writeFileSync(path.join(ext,'marker.js'),"document.documentElement.dataset.fixture='yes'");
  regular=n.webContents.session;
  installed=await regular.extensions.loadExtension(ext);
  console.log('engine',process.versions.electron,process.versions.chrome);
 }
 const normal=await open(n,url+'normal');await js(normal,"document.cookie='user=normal';localStorage.k='normal'");
 const a=await privateWin(n),b=await privateWin(a);
 const marker='qa-'+Date.now(),one=await open(a,url+marker),two=await open(b,url+'second');
 const ses=one.webContents.session;
 assert.equal(ses,two.webContents.session);assert.notEqual(ses,normal.webContents.session);assert(!ses.isPersistent());
 if(process.argv.includes('--qa-cookie-reload')){
  assert(!probe);
  const wc=two.webContents,host='http://localhost:'+server.address().port;
  const seed={url:host,name:'third',sameSite:'no_restriction',secure:true};
  await ses.cookies.set({...seed,value:'private'});
  await normal.webContents.session.cookies.set({...seed,value:'normal'});
  const fixture=url+'cookie-check';
  const result=w=>until('cookie report',()=>js(w,'window.report'));
  const reload=async()=>{
   const done=new Promise(resolve=>wc.once('did-finish-load',resolve));
   await js(b,"$('reload').click()");await done;
   assert.equal(wc.getURL(),fixture);
   return result(two);
  };
  const toggle=async value=>{
   await js(two,"document.querySelector('input').value='pending'");
   await js(b,"$('secure').click()");
   await until('site controls',()=>js(b,"!!document.querySelector('[data-private-third-party]')"));
   await js(b,"document.querySelector('[data-private-third-party]').click()");
   await until('session exception',()=>js(b,'!!current().privateThirdParty==='+value));
   await js(b,"if(!$('siteInfoPopover').hidden)$('secure').click()");
   await pause(350);
   assert.equal(await js(two,"document.querySelector('input').value"),'pending');
   await js(two,"document.querySelector('input').value=''");
  };
  await wc.loadURL(fixture);
  await until('URL synced',()=>js(b,"current().url.endsWith('/cookie-check')"));
  const initial=await result(two);
  assert.equal(initial[1],'');
  assert.equal((await ses.cookies.get({name:'thirdwrite'})).length,0);
  await toggle(true);
  const permitted=await reload();
  assert.match(permitted[1],/third=private/);
  await normal.webContents.loadURL(fixture);
  const ordinary=await result(normal);
  assert.match(ordinary[1],/third=normal/);
  await toggle(false);
  const revoked=await reload();
  assert.equal(revoked[1],'');
  console.log('DOM / HTTP',JSON.stringify({initial,permitted,ordinary,revoked}));
  await wc.loadURL(host+'/first-party');
  assert.match(await js(two,'document.cookie'),/third=private/);
  console.log('PASS network policy and first-party control');
  if(initial[0]||revoked[0]){
   console.warn('GAP third-party DOM access after reload');
   if(process.argv.includes('--require-dom-block'))throw Error('Third-party cookie visible to frame');
  }
  clearTimeout(deadline);server.close();return app.exit(0);
 }
 if(probe){
  const check=w=>js(w,'document.documentElement.dataset.fixture');
  await until('extension in regular',()=>check(normal));
  await pause(300);assert.equal(await check(one),undefined);
  console.log('same id?',ses.extensions.getAllExtensions().map(x=>x.id===installed.id),'persistent?',ses.isPersistent());
  await assert.rejects(ses.extensions.loadExtension(ext),/temporary session/);
  console.log('Explicit loading rejected in ephemeral session');
  await one.webContents.loadURL(url+'explicit');await pause(350);assert.equal(await check(one),undefined);console.log('PASS no private execution');
  console.log('native methods',Object.getOwnPropertyNames(Object.getPrototypeOf(ses)).filter(s=>/cookie|contentsetting/i.test(s)));
  const host='http://localhost:'+server.address().port;
  await ses.cookies.set({url:host,name:'third',value:'qa',sameSite:'no_restriction',secure:true});
  const third=(target=two,route="frame")=>js(target,`new Promise(resolve=>{const f=document.createElement('iframe');addEventListener('message',e=>resolve(e.data),{once:true});f.src='${host}/${route}';document.body.appendChild(f);setTimeout(()=>resolve('timeout'),1800)})`);
  await regular.cookies.set({url:host,name:'third',value:'qa',sameSite:'no_restriction',secure:true});
  if(frames){
   const wc=two.webContents,apply=await protect(wc);
   assert.equal((await third(normal))[1],'third=qa');
   assert.deepEqual(await third(),['','']);
   assert.deepEqual(await third(two,'nested'),['','']);
   assert.equal((await ses.cookies.get({name:'nested'})).length,0);
   await js(b,"document.getElementById('secure').click()");await pause(180);
   await js(b,"document.querySelector('[data-private-third-party]').click()");await pause(180);
   await apply(false);
   const allowed=await third();assert.equal(allowed[1],'third=qa');assert.match(allowed[0],/third=qa/);
   await js(two,"(()=>{const x=document.createElement('input');x.id='draft';document.body.append(x);x.value='unsaved'})()");
   await js(b,"document.querySelector('[data-private-third-party]').click()");
   await until('revoke',()=>js(b,"!current().privateThirdParty"));await apply(true);
   await js(b,"if(!$('siteInfoPopover').hidden)$('secure').click()");
   assert.equal(await js(two,"document.querySelector('#draft').value"),'unsaved');
   console.log('Frames retaining access after revoke:',(await Promise.all(wc.mainFrame.frames.map(f=>f.executeJavaScript("document.cookie")))).filter(Boolean).length);
   assert.deepEqual(await third(),['','']);
   // Complete the synthetic input before explicitly reloading via the toolbar.
   await js(two,"document.getElementById('draft').value=''");
   const finished=new Promise(resolve=>wc.once('did-finish-load',resolve));
   await js(b,"document.getElementById('reload').click()");await finished;
   assert.equal(wc.getURL(),url+'second');assert.deepEqual(await third(),['','']);
   assert.match((await third(normal))[1],/third=qa/);
   console.log('PASS new frames, nested read and write, exception, revoke, navigation, ordinary');
   await wc.loadURL(host+'/first');assert.match(await js(two,'document.cookie'),/third=qa/);
   wc.debugger.detach();regular.extensions.removeExtension(installed.id);await pause(300);
   clearTimeout(deadline);server.close();return app.exit(0);
  }
  console.log('ordinary',await third(normal));
  const blocked=await third();assert.equal(blocked[1],'');console.log('default [DOM,HTTP]',blocked);
  await js(b,"document.getElementById('secure').click()");await pause(180);
  await js(b,"document.querySelector('[data-private-third-party]').click()");await pause(180);
  const allowed=await third();assert.equal(allowed[1],phaseout?'':'third=qa');console.log('exception',allowed);
  await ses.cookies.remove(host,'thirdwrite');
  const wc=two.webContents,dbg=wc.debugger;
  dbg.attach('1.3');
  await dbg.sendCommand('Network.enable');
  await dbg.sendCommand('Network.setCookieControls',{enableThirdPartyCookieRestriction:true,disableThirdPartyCookieMetadata:true,disableThirdPartyCookieHeuristics:true});
  await wc.loadURL(url+'probe');
  console.log('CDP only after navigation',await third());
  await dbg.sendCommand('Network.setCookieControls',{enableThirdPartyCookieRestriction:false,disableThirdPartyCookieMetadata:false,disableThirdPartyCookieHeuristics:false});
  await wc.loadURL(url+'off');console.log('CDP off',await third());
  dbg.detach();
  await until('active URL',()=>js(b,"current().url.endsWith('/off')"));
  assert(await js(b,"kinan.privateSiteCookies(current().url,false)"));
  const revoked=await third();assert.equal(revoked[1],'');console.log('revoked',revoked);
  regular.extensions.removeExtension(installed.id);
  clearTimeout(deadline);server.close();return app.exit(0);
 }
 const empty=['',null,null,[],[],0];assert.deepEqual(await read(one),empty);
 await js(one,`(async()=>{document.cookie='user=${marker}';localStorage.k=sessionStorage.k='${marker}';await caches.open('${marker}');await new Promise((ok,no)=>{let r=indexedDB.open('${marker}');r.onsuccess=()=>{r.result.close();ok()};r.onerror=no});await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;return true})()`);
 const shared=['user='+marker,marker,null,[marker],[marker],1];
 assert.deepEqual(await read(two),shared);assert.equal((await read(one))[2],marker);
 assert.deepEqual(await read(normal),['user=normal','normal',null,[],[],0]);
 console.log('PASS shared session and isolated tab storage');
 const host='http://localhost:'+server.address().port;
 await ses.cookies.set({url:host,name:'third',value:'qa',sameSite:'no_restriction',secure:true});
 const third=()=>js(two,`new Promise(resolve=>{const f=document.createElement('iframe');addEventListener('message',e=>resolve(e.data),{once:true});f.src='${host}/frame';document.body.appendChild(f);setTimeout(()=>resolve('timeout'),1800)})`);
 assert.equal((await third())[1],'');
 await js(b,"document.getElementById('secure').click()");await pause(160);
 assert.equal((await ses.cookies.get({name:'thirdwrite'})).length,0);
 await js(b,"document.querySelector('[data-private-third-party]').click()");
 await pause(180);assert.equal((await third())[1],'third=qa');
 assert(await js(b,"kinan.privateSiteCookies(current().url,false)"));assert.equal((await third())[1],'');
 console.log('PASS third party network block, allow, revoke');
 assert((await js(b,"kinan.privateSuggest('normal')")).length);
 const cached=w=>js(w,"fetch('/cached').then(r=>r.text())");
 assert.equal(await cached(one),await cached(two));assert.notEqual(await cached(normal),await cached(two));
 const perms=require('../electron/site-permission-prompt.js').createPermissionPrompt({dialog:{showMessageBox:async()=>({response:1})},nativeText:x=>x,getStore:()=>({}),resolvePage:()=>({p:{win:a,activeId:one.id},tab:one}),isPersistent:s=>s.isPersistent()});
 const origin=new URL(url).origin;
 assert(await perms.ask(one.webContents,'geolocation',origin));
 assert.equal(perms.saved(two.webContents.session,origin,'geolocation'),'allow');
 assert.equal(perms.saved(normal.webContents.session,origin,'geolocation'),undefined);
 assert.equal(ses.extensions.getAllExtensions().length,0);
 const file=path.join(root,'qa-download.txt');
 await js(two,"(()=>{let a=document.createElement('a');a.href='/download';a.download='qa-download.txt';document.body.append(a);a.click()})()");
 await until('download',()=>fs.existsSync(file));
 await js(b,"document.getElementById('bookmark').click();document.getElementById('bmQuickTitle').value='Saved QA';document.getElementById('bmQuickSaveForm').requestSubmit()");
 await until('bookmark',()=>js(n,"browser.bookmarks.some(b=>b.title==='Saved QA')"));
 const extra=await open(b,url+'extra');await js(b,'kinan.closeTab('+extra.id+')');await pause(150);
 assert.equal(await js(b,'browser.canRestoreTab'),false);
 a.destroy();await until('closed first',()=>a.isDestroyed());assert.deepEqual(await read(two),shared);
 b.destroy();const c=await privateWin(n),fresh=await open(c,url+'fresh');
 assert.notEqual(ses,fresh.webContents.session);assert.deepEqual(await read(fresh),empty);
 assert.equal(fs.readFileSync(file,'utf8'),'local file');
 assert.equal(perms.saved(fresh.webContents.session,origin,'geolocation'),undefined);
 assert.equal(await cached(fresh),'3');
 await until('erased cookies',async()=>!(await ses.cookies.get({})).length);
 assert.equal(await js(n,"browser.history.some(x=>x.url.includes('"+marker+"'))"),false);
 console.log('PASS close, reopen, history isolation',fresh.webContents.session.extensions.getAllExtensions().length);
 await pause(650);
 const found=[];
 for(const f of fs.readdirSync(root,{recursive:true})){try{const file=path.join(root,f),st=fs.statSync(file);if(st.isFile()&&st.size<16000000){const bytes=fs.readFileSync(file);if(bytes.includes(marker))found.push(f);}}catch{}}
 console.log('disk markers',found);assert.deepEqual(found,[]);assert.equal(app.getPath('userData'),root);
 const persisted=await require('../electron/profile-store.js').loadProfileStoreAsync(path.join(root,'kinan-data.json'),{safeStorage:require('electron').safeStorage,sanitize:false});
 assert(persisted.value?.bookmarks?.some(b=>b.title==='Saved QA'),'bookmark persisted');
 assert(!JSON.stringify(persisted.value).includes(marker));
 assert(!JSON.stringify(persisted.value).includes('qa-download.txt'));
 clearTimeout(deadline);server.close();app.exit(0);
})().catch(e=>{console.error('FAIL',e);app.exit(1)});


// Isolated experiment only. Never attach to real browser tabs.
async function protect(wc){
 const dbg=wc.debugger,children=new Set();
 let block=true;
 // Apply on the top target and pause newly created out-of-process frames
 // until their own policy is installed. Always resume even if a frame exits.
 dbg.attach('1.3');
 const policy=id=>dbg.sendCommand('Network.setCookieControls',{enableThirdPartyCookieRestriction:block,disableThirdPartyCookieMetadata:block,disableThirdPartyCookieHeuristics:block},id);
 const watch=id=>dbg.sendCommand('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true,filter:[{type:'iframe'}]},id);
 dbg.on('message',async(_,name,data)=>{
  if(name==='Target.detachedFromTarget')children.delete(data.sessionId);
  if(name!=='Target.attachedToTarget')return;
  const id=data.sessionId;
  children.add(id);
  try{
   await dbg.sendCommand('Network.enable',{},id);
   await policy(id);
   await watch(id);
  }catch(e){if(children.has(id))console.log(e.message)}
  finally{await dbg.sendCommand('Runtime.runIfWaitingForDebugger',{},id).catch(()=>{})}
 });
 await dbg.sendCommand('Network.enable');
 await policy();await watch();
 return async value=>{block=value;await policy();await Promise.all([...children].map(id=>policy(id).catch(()=>{})))};
}
