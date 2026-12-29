'use strict';
// No network, real user state, updater execution or VPN route changes. Real signed
// manifests, production update/VPN controllers and actual isolated-world translation
// queue code, with a deliberately minimal synthetic DOM and deterministic clock.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const {createUpdateService}=require('../electron/update-service.js');
const {signManifest}=require('../electron/update-manifest.js');
const {createBrowserVpn}=require('../electron/vpn/browser-vpn.js');
const {createPageTranslation}=require('../electron/translation/page-translation.js');

async function updateCheck(){
 const payload=Buffer.from('synthetic fixture not an executable'.repeat(3)),dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-update-no-length-'));
 const base='https://fixture.invalid',file='KINAN-Browser-Setup-v0.9.58-x64.exe',url=base+'/'+file;
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519'),key=path.join(dir,'public.pem');
 fs.writeFileSync(key,publicKey.export({type:'spki',format:'pem'}));
 try{
  const bytes=Buffer.from(JSON.stringify({schema:1,app:'kinan-browser',channel:'stable',version:'0.9.58',arch:'x64',file,url,size:payload.length,sha256:crypto.createHash('sha256').update(payload).digest('hex')}));
  const signature=signManifest(bytes,privateKey);
  for(const [name,artifact,header,error] of [
   ['absent valid',payload,undefined,null],['absent wrong hash',Buffer.alloc(payload.length,88),undefined,'update-feed-hash'],
   ['absent short',payload.subarray(0,-2),undefined,'update-feed-size'],['absent oversized',Buffer.concat([payload,Buffer.from('!')]),undefined,'update-feed-size'],
   ['present valid',payload,String(payload.length),null],['present wrong length',payload,String(payload.length+1),'update-feed-size'],
   ['present zero',payload,'0','update-feed-size'],['present malformed',payload,'oops','update-feed-size'],
   ['present blank',payload,'','update-feed-size']
  ]){
   const sub=path.join(dir,name);fs.mkdirSync(sub);
   const fetchImpl=async target=>{
    if(target===base+'/latest.json')return new Response(bytes);
    if(target===base+'/latest.json.sig')return new Response(signature);
    assert.equal(target,url);
    const body=new ReadableStream({start(c){c.enqueue(artifact.subarray(0,5));c.enqueue(artifact.subarray(5));c.close()}});
    return new Response(body,{headers:header===undefined?{}:{'content-length':header}});
   };
   const service=createUpdateService({currentVersion:'0.9.57',arch:'x64',getFeedUrl:()=>base,fetchImpl,userData:sub,publicKeyFile:key});
   assert.equal((await service.check()).phase,'available');
   const downloaded=await service.download();
   if(error){assert.equal(downloaded.error,error,name);assert.equal(await service.verifiedInstaller(),null);assert(!fs.existsSync(path.join(sub,'updates',file)));assert(!fs.existsSync(path.join(sub,'updates',file+'.part')))}
   else{assert.equal(downloaded.phase,'ready',name);const installed=await service.verifiedInstaller();assert(installed);assert.deepEqual(fs.readFileSync(installed.file),payload)}
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
async function vpnCheck(){
 const old={id:'fixture'};let account=old,kind='false',saves=0,stops=0,release;
 const tunnel={available:()=>true,start:async()=>({port:1,username:'test',password:'test'}),stop:async()=>{stops++}};
 const vpn=createBrowserVpn({tunnel,register:async()=>old,loadAccount:()=>account,saveAccount:async next=>{saves++;if(kind==='false')return false;if(kind==='throw')throw Error('synthetic persistence failure');if(kind==='pending')await new Promise(r=>release=r);account=next;return true},sessions:()=>[],contents:()=>[],confirmTerms:async()=>true,verify:async()=>true});
 for(const mode of ['false','throw']){
  kind=mode;const result=await vpn.reset();
  assert.deepEqual(result,{ok:false,error:'protection'},'failed reset must not report success: '+mode);
  assert.equal(vpn.state().registered,true);assert.equal(vpn.state().status,'disconnected');
 }
 assert.equal((await vpn.connect({primary:'fixture'})).ok,true);
 kind='false';assert.deepEqual(await vpn.reset(),{ok:false,error:'protection'});assert.equal(stops,1);assert.equal(vpn.state().status,'disconnected');assert.equal(vpn.state().registered,true);
 kind='pending';const pending=vpn.reset();assert.equal(vpn.busy(),true);assert.deepEqual(await vpn.connect({primary:'fixture'}),{ok:false,error:'busy'});
 assert.deepEqual(await vpn.reset(),{ok:false,error:'busy'});release();assert.deepEqual(await pending,{ok:true});assert.equal(vpn.state().registered,false);assert.equal(saves,4);
 // Exercise the actual setup adapter's clearing path in isolation, without loading Electron/tunnel modules.
 const source=fs.readFileSync(path.join(__dirname,'../electron/vpn/browser-vpn-setup.js'),'utf8');
 const start=source.indexOf('async function saveBrowserVpnAccount(account)'),end=source.indexOf('async function confirmWarpTerms()',start);assert(start>=0&&end>start);
 // Verify actual production main wiring, not merely a fake direct save callback. The
 // production durable queue is extracted from the exact source; only its underlying
 // disk writer is a synthetic fixture (fsync before returning true).
 const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
 const binding=main.match(/createBrowserVpnSetup\(\{getStore:\(\)=>store,persist,persistAccountReset:(profile=>[^\r\n]+?),safeStorage,/);
 assert(binding,'main supplies a separate account-reset writer');
 assert(binding[1].includes('!SAFE_MODE&&persistNow('),'safe mode cannot report a durable reset');
 assert.match(source,/persistAccountReset=persist/,'fallback is only for injected fixture compatibility');
 assert.match(source,/store\.browserVpnAccount=blob;return persist\(\);/,'registration retains scheduling contract');
 const persistStart=main.indexOf('function persistNow('),persistEnd=main.indexOf('// The first uncaught exception',persistStart);
 assert(persistStart>=0&&persistEnd>persistStart);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vpn-reset-durable-')),file=path.join(dir,'profile-fixture.json');
 let scheduleCalls=0,diskWrites=0,failures=0,mode='false',entered,releaseDisk;
 const mainContext=vm.createContext({store:{browserVpnAccount:'encrypted-fixture'},SAFE_MODE:false,profileReady:true,persistTimer:null,persistTimerDue:0,saveSequence:0,backgroundSave:null,backgroundFailures:0,durableSave:Promise.resolve(true),durablePending:0,persistenceErrorNotified:false,
  storePath:file,safeStorage:{},saveFailed:()=>{failures++},persistSoon:()=>{scheduleCalls++},
  saveProfileStoreAsync:async (target,current,_validate,stillCurrent)=>{
   diskWrites++;entered();await new Promise(r=>releaseDisk=r);
   if(!stillCurrent()||mode==='false')return false;
   if(mode==='throw')throw Error('synthetic disk failure');
   const fd=fs.openSync(target,'w');try{fs.writeFileSync(fd,JSON.stringify(current));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}return true
  }});
 const durableReset=vm.runInContext(main.slice(persistStart,persistEnd)+';('+binding[1]+')',mainContext);
 const {liveStore}=require('../electron/live-store.js');
 const save=vm.runInNewContext(source.slice(start,end)+';saveBrowserVpnAccount',{getStore:()=>mainContext.store,persist:()=>{scheduleCalls++;return true},persistAccountReset:durableReset,store:liveStore(()=>mainContext.store),SAFE:{encrypt:async ()=>'encrypted-registration'},safeStorage:{}});
 const disk=()=>JSON.parse(fs.readFileSync(file,'utf8'));
 const beginReset=async (outcome,mutate)=>{
  mode=outcome;let settled=false;
  const requested=new Promise(r=>entered=r);
  const result=save(null).then(value=>{settled=true;return value});
  await requested;assert.equal(settled,false,'reset must await the durable writer');
  assert.equal(disk().browserVpnAccount,'encrypted-fixture','no completed disk reset yet');
  mutate?.();releaseDisk();return result;
 };
 try{
  fs.writeFileSync(file,JSON.stringify(mainContext.store));
  assert.equal(await beginReset('false'),false);assert.equal(mainContext.store.browserVpnAccount,'encrypted-fixture');assert.equal(disk().browserVpnAccount,'encrypted-fixture');
  assert.equal(await beginReset('throw'),false);assert.equal(failures,1);assert.equal(mainContext.store.browserVpnAccount,'encrypted-fixture');assert.equal(disk().browserVpnAccount,'encrypted-fixture');
  // A profile replacement or intervening registration cannot be overwritten by this pending reset, either on disk or in memory.
  assert.equal(await beginReset('ok',()=>{mainContext.store={browserVpnAccount:'replacement-profile'}}),false);
  assert.equal(mainContext.store.browserVpnAccount,'replacement-profile');assert.equal(disk().browserVpnAccount,'encrypted-fixture');
  mainContext.store={browserVpnAccount:'encrypted-fixture'};
  assert.equal(await beginReset('ok',()=>{mainContext.store.browserVpnAccount='intervening-account'}),false);
  assert.equal(mainContext.store.browserVpnAccount,'intervening-account');assert.equal(disk().browserVpnAccount,'encrypted-fixture');
  mainContext.store={browserVpnAccount:'encrypted-fixture'};
  const writesBefore=diskWrites;mainContext.SAFE_MODE=true;
  assert.equal(await save(null),false);assert.equal(diskWrites,writesBefore);assert.equal(mainContext.store.browserVpnAccount,'encrypted-fixture');
  mainContext.SAFE_MODE=false;mainContext.profileReady=false;
  assert.equal(await save(null),false);assert.equal(diskWrites,writesBefore);assert.equal(mainContext.store.browserVpnAccount,'encrypted-fixture');
  mainContext.profileReady=true;
  assert.equal(await beginReset('ok'),true);assert(!Object.prototype.hasOwnProperty.call(mainContext.store,'browserVpnAccount'));assert.deepEqual(disk(),{});
  assert.equal(scheduleCalls,0,'explicit reset never uses the background scheduler');
  assert.equal(await save({id:'fixture'}),true);assert.equal(scheduleCalls,1);assert.equal(diskWrites,writesBefore+1,'ordinary registration still schedules its write');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}

function domFixture(){
 let clock=10000,observer;
 const attributes=new WeakMap();
 const element=(parent=null)=>({nodeType:1,tagName:'P',parentElement:parent,isConnected:true,childNodes:[],closest:()=>null,matches:()=>false,querySelector:()=>null,querySelectorAll:()=>[],getElementsByTagName:()=>[],getBoundingClientRect:()=>({width:10,height:10,top:1,bottom:11}),
  contains(n){for(let x=n;x;x=x.parentElement)if(x===this)return true;return false},
  getAttribute(name){return attributes.get(this)?.[name]??null},setAttribute(name,value){attributes.set(this,{...attributes.get(this),[name]:value})},removeAttribute(name){delete (attributes.get(this)||{})[name]}
 });
 const html=element();html.lang='en';const body=element(html);body.innerText='The library opens every morning at nine and closes in the evening';html.childNodes.push(body);
 const flat=root=>root.nodeType===3?[root]:root.childNodes.flatMap(flat);
 const document={body,documentElement:html,createTreeWalker(root){const nodes=flat(root);return {nextNode:()=>nodes.shift()||null}}};
 const window={innerHeight:600};
 const context=vm.createContext({document,window,Date:{now:()=>clock},NodeFilter:{SHOW_TEXT:4},getComputedStyle:()=>({display:'block'}),MutationObserver:class{
  constructor(callback){this.callback=callback;observer=this}observe(){}takeRecords(){return []}
 }});
 const wc=new EventEmitter();wc.id=15;wc.isDestroyed=()=>false;wc.getURL=()=> 'https://fixture.invalid/';
 let failApply=false;
 wc.executeJavaScriptInIsolatedWorld=async (_world,[{code}])=>{if(failApply&&code.startsWith('window.__kinanTranslate.apply(')){failApply=false;throw Error('synthetic IPC apply failure')}return vm.runInContext(code,context)};
 const add=value=>{const p=element(body),n={nodeType:3,nodeValue:value,parentElement:p,isConnected:true};p.childNodes.push(n);body.childNodes.push(p);observer?.callback([{type:'childList',addedNodes:[p]}]);return n};
 return {wc,add,advance(ms){clock+=ms},failApply(){failApply=true},change(n,value){n.nodeValue=value;observer.callback([{type:'characterData',target:n}])},get state(){return window.__kinanTranslate}};
}

async function translationCheck(failure){
 const oldSet=global.setInterval,oldClear=global.clearInterval,oldNow=Date.now;let timer,now=10000;
 global.setInterval=fn=>{timer=fn;return {unref(){}}};global.clearInterval=()=>{};Date.now=()=>now;
 const fixture=domFixture(),original=fixture.add('Initial text'),calls=[];
 let fail=0,late;
 const translator={available:()=>true,lanes:1,async translate(items,_from,_to,batch){
  calls.push(items.slice());const result=items.map(x=>'Translated '+x);
  if(fail){fail--;
   if(failure==='partial'){await batch(0,result.slice(0,1));throw Error('engine failure after first batch')}
   if(failure==='apply'){fixture.failApply();await batch(0,result);return result}
   if(failure==='inside'){const setText=fixture.state.setText;fixture.state.setText=(...args)=>{fixture.state.setText=setText;throw Error('synthetic DOM write failure')};await batch(0,result);return result}
   if(failure==='cancel'||failure==='navigate'){await new Promise(r=>late=r);await batch(0,result);return result}
   throw Error('engine failure before first batch');
  }
  await batch(0,result);return result
 }};
 const noExternal=()=>{throw Error('no remote call')};
 const control=createPageTranslation({translator,fallbackUrl:noExternal,openTab:noExternal,safeWebURL:()=>true});
 const tab={view:{webContents:fixture.wc},url:fixture.wc.getURL()};
 const tick=async(ms=30000)=>{now+=ms;fixture.advance(ms);timer();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r))};
 try{
  assert.equal(await control.toggle(null,tab,'ar'),'translated');assert.equal(original.nodeValue,'Translated Initial text');
  const a=fixture.add('Later first'),b=fixture.add('Later second');fail=failure==='persistent'?8:1;
  await tick();
  if(failure==='cancel'||failure==='navigate'){
   assert.equal(typeof late,'function');if(failure==='cancel')assert.equal(await control.toggle(null,tab,'ar'),'restored');else fixture.wc.emit('did-navigate');late();
   for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
   assert.equal(a.nodeValue,'Later first');assert.equal(b.nodeValue,'Later second');assert(!control.isTranslated(fixture.wc));return;
  }
  assert.equal(a.nodeValue,failure==='partial'?'Translated Later first':'Later first');assert.equal(b.nodeValue,'Later second');
  assert(control.isTranslated(fixture.wc));
  const n=calls.length;
  await tick(350);assert.equal(calls.length,n,'backoff prevents an immediate retry');
  if(failure==='persistent'){
   await tick(650);assert.equal(calls.length,n+1,'retry after 1s');
   for(const [i,delay] of [2000,4000,8000,16000,30000,30000].entries()){
    const before=calls.length;await tick(delay-1);assert.equal(calls.length,before,'persistent failure backoff '+i);
    await tick(1);assert.equal(calls.length,before+1);
   }
   assert.equal(b.nodeValue,'Later second');await tick(30000);
  }else{
   if(failure==='stale')fixture.change(b,'Fresh changed text');
   await tick(30000);
  }
  assert(calls.length>n,'failed followup must wake/requeue without new DOM changes: '+failure);
  assert.equal(a.nodeValue,'Translated Later first');assert.equal(b.nodeValue,failure==='stale'?'Translated Fresh changed text':'Translated Later second');
  if(failure==='partial')assert(!calls[n].includes('Later first'),'already applied result not replayed');
  assert.equal(await control.toggle(null,tab,'ar'),'restored');assert.equal(original.nodeValue,'Initial text');assert.equal(a.nodeValue,'Later first');assert.equal(b.nodeValue,failure==='stale'?'Fresh changed text':'Later second');
 }finally{await control.restore(fixture.wc);global.setInterval=oldSet;global.clearInterval=oldClear;Date.now=oldNow}
}
async function translationTwoLane(){
 const oldSet=global.setInterval,oldClear=global.clearInterval,oldNow=Date.now;let timer,now=10000;
 global.setInterval=fn=>{timer=fn;return {unref(){}}};global.clearInterval=()=>{};Date.now=()=>now;
 const fixture=domFixture(),original=fixture.add('Initial two lane text'),applied=new Set();
 let fail=false,active=0,parallel=0,failures=0;
 const translator={available:()=>true,lanes:2,async translate(items,_from,_to,batch){
  active++;parallel=Math.max(parallel,active);
  try{
   await new Promise(r=>setImmediate(r));
   const results=items.map(x=>'Translated '+x);
   const count=fail?1:items.length;
   const shouldFail=fail;fail=false;
   for(const item of items.slice(0,count)){assert(!applied.has(item),'successful batch must never be sent again');applied.add(item)}
   await batch(0,results.slice(0,count));
   if(shouldFail){failures++;throw Error('synthetic lane failure after partial result')}
   return results;
  }finally{active--}
 }};
 const noExternal=()=>{throw Error('no remote call')};
 const control=createPageTranslation({translator,fallbackUrl:noExternal,openTab:noExternal,safeWebURL:()=>true});
 const tab={view:{webContents:fixture.wc},url:fixture.wc.getURL()};
 const tick=async(ms)=>{now+=ms;fixture.advance(ms);timer();for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r));assert.equal(active,0)};
 try{
  assert.equal(await control.toggle(null,tab,'ar'),'translated');assert.equal(original.nodeValue,'Translated Initial two lane text');
  const nodes=Array.from({length:220},(_,i)=>fixture.add('Later parallel text '+i));
  fail=true;await tick(30000);assert.equal(failures,1);assert(parallel>=2,'both lanes must actually run');
  assert(nodes.some(n=>!n.nodeValue.startsWith('Translated ')),'failure leaves untranslated work');
  await tick(30000);
  for(let i=0;i<nodes.length;i++)assert.equal(nodes[i].nodeValue,'Translated Later parallel text '+i);
  assert.equal(applied.size,221,'all original items applied exactly once');
  assert.equal(await control.toggle(null,tab,'ar'),'restored');for(let i=0;i<nodes.length;i++)assert.equal(nodes[i].nodeValue,'Later parallel text '+i);
 }finally{await control.restore(fixture.wc);global.setInterval=oldSet;global.clearInterval=oldClear;Date.now=oldNow}
}
const tasks={update:updateCheck,vpn:vpnCheck,translation:async()=>{for(const mode of ['engine','partial','apply','inside','stale','persistent','cancel','navigate'])await translationCheck(mode);await translationTwoLane()}};
(async()=>{let failed=0;for(const [name,run] of Object.entries(tasks)){if(process.argv[2]&&process.argv[2]!==name)continue;try{await run();console.log('PASS',name)}catch(error){failed++;console.error('FAIL',name,error)}}if(failed)process.exitCode=1})().catch(error=>{console.error(error);process.exitCode=1});
