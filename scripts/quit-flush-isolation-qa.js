'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
const start=main.indexOf("app.on('before-quit',event=>{"),end=main.indexOf('\n  });',start);
assert(start>=0&&end>start);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const pending=new Promise(r=>{resolve=r});return {resolve,pending}};
function setup({dispose,checkpoint,firstLogin,confirm=true}){
 let handler,quits=0,downloadSaves=0,clipboardClears=0;
 const order=[];
 const warnings=[],timers=[];
 const context={
  console:{warn:(...args)=>warnings.push(args.join(' '))},
  app:{on:(_n,callback)=>{handler=callback},quit:()=>{quits++},exit(){}},
  SAFE_MODE:false,lifecycle:{sessionReady:false,isQuitting:false},
  activeDownloads:new Map(),BrowserWindow:{getFocusedWindow:()=>null},confirmCloseWithDownloads:()=>{order.push('confirm');return confirm},
  keepUnfinishedDownloads(){downloadSaves++;order.push('downloads-checkpoint')},
  clipboardManager:{clearForQuit(){clipboardClears++;order.push('clipboard-clear')}},store:{},BROWSING_DATA:{exitTypes:()=>[]},
  services:{has:()=>false,disposeAll:dispose},kinanVpn:null,browserTunnel:null,
  flushPersist(){},disposeHarkEvents(){},disposeWindowEvents(){},
  fieldMemory:{flush:()=>Promise.resolve()},vaultQueue:checkpoint.pending,
  loginSessions:{flush:firstLogin},accountLogins:new Map([[1,{flush:()=>checkpoint.pending}]]),
  siteIconSaveTimer:null,blockCounts:{flushPending(){}},QUIT_FLUSH_MS:3000,QUIT_HARD_MS:8000,
  setTimeout(fn,ms){const timer={fn,ms,unref(){}};timers.push(timer);return timer},
  clearTimeout(timer){timer.cancelled=true}
 };
 // Avoid unrelated teardown after the checkpoint block. The functions and timers above run as written.
 const stop=main.indexOf('    if(lifecycle.sessionSaveTimer)',start);
 assert(stop>start&&stop<end);
 vm.runInNewContext(main.slice(start,stop)+'  });',context);
 const fire=()=>handler({preventDefault(){}});
 return {fire,timers,order,quits:()=>quits,downloadSaves:()=>downloadSaves,clipboardClears:()=>clipboardClears,warnings};
}
(async()=>{
 const checkpoint=deferred(),bad=setup({checkpoint,dispose:()=>{throw Error('optional failure')},firstLogin:()=>Promise.reject(Error('one mock account failed'))});
 bad.fire();bad.fire();await tick();
 assert.equal(bad.quits(),0,'another account and vault checkpoint still get their time');
 assert.equal(bad.downloadSaves(),1,'repeat quit requests must not checkpoint downloads twice');
 assert.deepEqual(bad.order,['confirm','downloads-checkpoint','clipboard-clear'],'clipboard clears only after the quit is decided');
 assert.equal(bad.clipboardClears(),1,'repeat quit requests must not clear the clipboard twice');
 assert.equal(bad.timers.filter(t=>t.ms===3000).length,1,'repeat quit requests cannot start a second watchdog');
 checkpoint.resolve();await tick();
 assert.equal(bad.quits(),1);
 assert(bad.warnings.some(w=>w.includes('services')&&w.includes('sign-ins')));
 const soft=bad.timers.find(t=>t.ms===3000);assert.equal(soft.cancelled,true);
 soft.fn();assert.equal(bad.quits(),1);
 assert(!bad.warnings.some(w=>w.includes('too long')),'a late soft timer must not claim a false timeout');
 const stalled=deferred(),limit=setup({checkpoint:stalled,dispose:()=>Promise.resolve(),firstLogin:()=>Promise.resolve()});
 limit.fire();await tick();
 assert.equal(limit.quits(),0);const watchdog=limit.timers.find(t=>t.ms===3000);watchdog.fn();
 assert.equal(limit.quits(),1,'existing soft timeout still bounds this phase');
 stalled.resolve();await tick();assert.equal(limit.quits(),1,'late writes cannot trigger a second quit');
 assert(limit.timers.some(t=>t.ms===8000),'existing hard timeout is retained');
 const cancelled=setup({checkpoint:deferred(),dispose:()=>Promise.resolve(),firstLogin:()=>Promise.resolve(),confirm:false});
 cancelled.fire();await tick();
 assert.equal(cancelled.clipboardClears(),0,'a cancelled quit must not clear the clipboard');
 assert.equal(cancelled.downloadSaves(),0);
 assert.equal(cancelled.quits(),0);
 console.log('PASS ordinary quit flush: independent failures, existing timeouts and one continuation');
})().catch(error=>{console.error(error);process.exitCode=1});
