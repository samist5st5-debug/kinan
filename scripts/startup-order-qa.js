'use strict';
// hark/startup: the window comes first, pages wait. The upgrade recovery point and the profile are read before any
// window; the window opens without waiting for saved sign-ins, the ad blocker or Widevine; every page load waits for
// the sign-ins (restored in parallel), the ad blocker (capped; its existing listener holds early requests, capped) and
// Widevine (same 5 s cap). Tasks are ready before a task link opens. Closing early never writes over the saved
// session, cookies or sign-ins. Safe mode and private windows are unchanged.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 // 1. The page gate: closed until what it waits on settles (a failure opens it too), and a capped wait.
 const {createPageGate,waitAtMost}=require('../electron/page-gate.js');
 {const gate=createPageGate();let opened=false;gate.wait().then(()=>{opened=true});
  await wait(5);assert.equal(opened,false,'pages wait while the gate is closed');assert.equal(gate.isOpen(),false);
  let release;gate.open(new Promise(r=>{release=r}));await wait(5);assert.equal(opened,false,'still waiting on what it was given');
  release();await wait(1);assert.equal(opened,true);assert.equal(gate.isOpen(),true);
  const failing=createPageGate();failing.open(Promise.reject(Error('boom')));await failing.wait();assert.equal(failing.isOpen(),true,'a failed step never keeps pages from loading');
  assert.equal(await waitAtMost(new Promise(()=>{}),20),'timeout');assert.equal(await waitAtMost(Promise.resolve(1),20),'ready');
  assert.equal(await waitAtMost(Promise.reject(Error('x')),20),'failed');}

 // 2. Tabs: a page's loadURL waits for the gate (with the VPN session), the gate is in the tabs contract.
 {const tabs=read('electron/tabs-controller.js'),contexts=read('electron/controller-contexts.js');
  assert(/Promise\.all\(\[getBrowserVpn\(\)\?\.applySession\(loadingContents\.session\),pagesReady\(\)\]\)\.then\(/.test(tabs),'a page load waits for the start-up gate');
  assert(/services:Object\.freeze\(\['getAdBlocker','getBrowserVpn','pagesReady',/.test(contexts),'pagesReady is part of the tabs services contract');}

 // 3. main.js order.
 {const main=read('electron/main.js'),start=main.indexOf('app.whenReady().then(async()=>{'),body=main.slice(start,main.indexOf("app.on('window-all-closed'",start));
  const firstWindow=body.indexOf('createWindow(false');
  assert(firstWindow>body.indexOf('createUpgradeSnapshot(')&&firstWindow>body.indexOf('profileReady=true'),'recovery point and profile before the window');
  const beforeWindow=body.slice(0,firstWindow);
  for(const blocking of ["await services.start('kinan.adblock')",'await loginSessions.restore()','await widevineReady',"await services.start('kinan.video-skip')",'.restore()}'])
   assert(!beforeWindow.includes(blocking),'the window does not wait for: '+blocking);
  assert(body.includes('loginsReady=restoreLoginsAtMost(signal=>Promise.all([loginSessions,...accountStores].map(item=>item.restore({signal}))))'),'restore only within the startup deadline');
  assert(/pageGate\.open\(Promise\.all\(\[loginsReady,waitAtMost\(adblockReady,ADBLOCK\.EARLY_HOLD_MS\),widevineReady\]\)\)/.test(body),'pages wait for sign-ins, the ad blocker (capped) and Widevine');
  assert(body.indexOf('pageGate.open(')<firstWindow,'the gate knows what it waits on before any window');
  assert(/if\(SAFE_MODE\)await pageGate\.wait\(\);/.test(beforeWindow),'safe mode keeps its order: everything ready before the window');
  assert(main.includes("waitForWidevine({components:require('electron').components,timeoutMs:5000"),'Widevine keeps its 5 s cap');
  assert(body.indexOf('await pageGate.wait()',firstWindow)>firstWindow&&body.indexOf('await pageGate.wait()',firstWindow)<body.indexOf('floatingBrowser.open()'),'the floating browser and waiting launches run after the pages may load');
  assert(/createTabsController\(controllerContext\('tabs',\{[\s\S]*?services:\{[^}]*pagesReady:\(\)=>pageGate\.wait\(\)/.test(main),'the tabs controller gets the gate');
  assert(!/webRequest\.onBeforeRequest/.test(body),'no new blocking listener at start');}

 // 4. The ad blocker's existing listener holds early requests until its lists are loaded, at most EARLY_HOLD_MS.
 const {createAdBlocker,EARLY_HOLD_MS}=require('../electron/adblock/ad-blocker.js');
 assert(Number.isFinite(EARLY_HOLD_MS)&&EARLY_HOLD_MS>0&&EARLY_HOLD_MS<=5000);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-startup-order-'));
 try{
  const offline=async()=>{throw Error('offline')};
  {const blocker=createAdBlocker({cachePath:path.join(temp,'a.txt'),fetchImpl:offline,holdMs:5000});
   assert.equal(blocker.hold(),true);let handler,listeners=0;
   assert(blocker.attach({webRequest:{onBeforeRequest:(_f,cb)=>{listeners++;handler=cb}}}));
   const answers=[];handler({url:'https://ad.doubleclick.net/pixel',resourceType:'script'},r=>answers.push(r));
   let page=null;handler({url:'https://example.com/',resourceType:'mainFrame'},r=>{page=r});
   assert.deepEqual(page,{},'the page itself is never held');
   await wait(10);assert.equal(answers.length,0,'an early request waits for the lists');
   await blocker.initialize();await wait(1);
   assert.equal(answers.length,1);assert.equal(answers[0].cancel,true,'and is then blocked by the loaded lists');
   assert.equal(listeners,1,'one listener, the existing one');
   let later;handler({url:'https://ad.doubleclick.net/pixel',resourceType:'script'},r=>{later=r});assert.equal(later.cancel,true,'after loading nothing waits');}
  {const blocker=createAdBlocker({cachePath:path.join(temp,'b.txt'),fetchImpl:offline,holdMs:30});
   blocker.hold();let handler;blocker.attach({webRequest:{onBeforeRequest:(_f,cb)=>{handler=cb}}});
   let count=0;handler({url:'https://example.org/app.js',resourceType:'script'},()=>count++);
   await wait(120);assert.equal(count,1,'the hold is capped: a request never waits past holdMs');
   await blocker.initialize();assert.equal(count,1,'answered once');}
  {const blocker=createAdBlocker({cachePath:path.join(temp,'c.txt'),fetchImpl:offline,holdMs:5000});
   blocker.hold();let handler;blocker.attach({webRequest:{onBeforeRequest:(_f,cb)=>{handler=cb}}});
   blocker.setEnabled(false);let r;handler({url:'https://ad.doubleclick.net/pixel',resourceType:'script'},x=>{r=x});assert.deepEqual(r,{},'blocking off holds nothing');
   await blocker.initialize();}

  // 5. The service attaches its listener (holding) as soon as it starts; a stop while loading leaves blocking off.
  {const {createServiceManager}=require('../electron/service-lifecycle.js'),{registerAdBlock}=require('../electron/service-registry.js');
   let release,engine;const events=[];
   const fake={enabled:false,attached:new Set(),hold(){events.push('hold');return true},setEnabled(v){this.enabled=!!v},
    async initialize(){events.push('initialize');await new Promise(r=>{release=r})},setCookieBlocking(){},attach(s){events.push('attach');this.attached.add(s);return true}};
   const manager=createServiceManager(),defaultSession={webRequest:{}};
   registerAdBlock(manager,{createEngine:()=>fake,getSettings:()=>({enabled:true}),saveSettings:()=>true,getCookieBlocking:()=>false,defaultSession,onEngine:e=>{engine=e}});
   const starting=manager.start('kinan.adblock');await wait(10);
   assert.equal(events[0],'hold');assert(events.indexOf('attach')>0&&events.indexOf('attach')<events.indexOf('initialize'),'held and attached before the lists load');assert(engine.attached.has(defaultSession));
   const stopping=manager.stop('kinan.adblock');await wait(5);release();await starting;await stopping;
   assert.equal(engine.enabled,false,'a stop while loading leaves blocking off');}

  // 6. Sign-ins: a flush (KINAN closed early) while the saved sign-ins are still being restored waits for the restore,
  // so the checkpoint on disk is never replaced by the half-restored cookies.
  {const {createLoginSessionStore}=require('../electron/vault/login-session-store.js');
   const file=path.join(temp,'login.json'),jar=[];
   const safeStorage={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>'gnome_libsecret',encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
   const saved=[1,2,3].map(i=>({name:'sid'+i,value:'v'+i,domain:'.example.com',path:'/',secure:true,httpOnly:true,session:true,hostOnly:false,sameSite:'lax'}));
   fs.writeFileSync(file,JSON.stringify({version:1,data:Buffer.from(JSON.stringify({at:Date.now(),cookies:saved})).toString('base64')}));
   const ses={cookies:{on(){},get:async()=>jar.map(c=>({...c})),set:async d=>{await wait(15);jar.push({name:d.name,value:d.value,domain:d.domain,path:d.path,secure:d.secure,httpOnly:d.httpOnly,session:true,hostOnly:false,sameSite:d.sameSite})},flushStore:async()=>{}},flushStorageData(){}};
   const logins=createLoginSessionStore({session:ses,safeStorage,file});
   const restoring=logins.restore();await wait(5);await logins.flush();await restoring;
   const onDisk=JSON.parse(Buffer.from(JSON.parse(fs.readFileSync(file,'utf8')).data,'base64').toString()).cookies;
   assert.deepEqual(onDisk.map(c=>c.name).sort(),['sid1','sid2','sid3'],'closing during the restore keeps every saved sign-in');}
  // Timeout may leave one native write in flight, but no later writes or checkpoint replacement are allowed.
  {const {createLoginSessionStore}=require('../electron/vault/login-session-store.js');
   const {fakeSafeStorage}=require('./fake-safe-storage.js');
   const file=path.join(temp,'login-timeout.json'),jar=[];
   const saved=['first','second'].map(name=>({name,value:'fixture',domain:'.example.test',path:'/',secure:true,session:true}));

   const safeStorage=fakeSafeStorage();
   // Use the fixture codec for the checkpoint instead of the real OS keychain.
   const encoded=await safeStorage.encryptStringAsync(JSON.stringify({at:Date.now(),cookies:saved}));
   fs.writeFileSync(file,JSON.stringify({version:1,data:encoded.toString('base64')}));
   const checkpoint=fs.readFileSync(file,'utf8');
   let entered,unblock;
   const queued=new Promise(resolve=>{entered=resolve});
   const firstWrite=new Promise(resolve=>{unblock=resolve});
   const ses={cookies:{on(){},get:async()=>jar.slice(),set:async cookie=>{entered();await firstWrite;jar.push(cookie)},flushStore:async()=>{}},flushStorageData(){}};
   const logins=createLoginSessionStore({session:ses,safeStorage,file});
   const controller=new AbortController();
   const restoring=logins.restore({signal:controller.signal});
   await queued;
   controller.abort();unblock();await restoring;
   assert.deepEqual(jar.map(cookie=>cookie.name),['first'],'do not schedule another cookie write after abort');
   await logins.flush();
   assert.equal(fs.readFileSync(file,'utf8'),checkpoint,'do not overwrite a valid checkpoint with partial restoration');
  }
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
 console.log('PASS startup order: profile and recovery point before the window, window without waiting, pages wait for sign-ins (parallel), the ad blocker (held in its listener, capped) and Widevine (5 s), early close keeps saved sign-ins, safe mode unchanged.');
})().catch(error=>{console.error('STARTUP ORDER QA FAILED:',error);process.exitCode=1});
