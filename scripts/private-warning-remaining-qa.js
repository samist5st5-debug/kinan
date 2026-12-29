'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHomeFeeds}=require('../electron/home-feeds.js');
const {registerPageChannelsIpc}=require('../electron/page-channels-ipc.js');
const {runPick}=require('../electron/themed-menu.js');
const {registerUpdateFeedIpc}=require('../electron/update-feed-ipc.js');

const root='C:\\Users\\Private Fixture';
function fail(path,code='EACCES'){
  throw Object.assign(new Error('Access denied: '+path),{code,path});
}
function capture(t){
  const warnings=[];
  t.mock.method(console,'warn',(...args)=>warnings.push(args));
  return warnings;
}

test('prayer fetch failure keeps only the system code',async t=>{
  const warnings=capture(t);
  const feeds=createHomeFeeds({serviceFetch:async()=>{throw Object.assign(new Error('Failed https://api.aladhan.com?token=secret'),{code:'ECONNRESET'})},
    app:{getPath:()=>root},path:require('node:path'),place:async()=>({city:'Jeddah',country:'SA',timezone:'Asia/Riyadh'})});
  const result=await feeds.prayerSchedule();
  assert.equal(result.ok,false);
  assert.ok(warnings.length>0);
  for(const args of warnings)assert.deepEqual(args,['AlAdhan prayer fetch failed:','ECONNRESET']);
});

test('page adblock and control click warnings omit private details',t=>{
  const warnings=capture(t);
  const handlers=new Map();
  registerPageChannelsIpc({onPage:(name,fn)=>handlers.set(name,fn),getStore:()=>({}),
    findBrowserPageOwner:()=>fail(root+'\\page.html')});
  const event={sender:{},senderFrame:{url:'https://private.example/page'},returnValue:null};
  handlers.get('kinan:page-adblock-scripts')(event,'https://private.example');
  handlers.get('kinan:page-control-click')(event,{kind:'control'});
  assert.equal(event.returnValue,false);
  assert.deepEqual(warnings,[
    ['page-adblock-scripts failed:','EACCES'],
    ['page-control-click failed:','EACCES']
  ]);
});

test('themed menu warning hides the target path',t=>{
  const warnings=capture(t);
  const actions=[{label:'Open',click:()=>fail(root+'\\thing.exe','ENOENT')}];
  assert.equal(runPick(actions,'0'),true);
  assert.deepEqual(warnings,[['Themed menu item failed:','ENOENT']]);
});

test('update installer failure hides the installer path',async t=>{
  const warnings=capture(t);
  const handlers=new Map();
  const candidate={version:'0.9.171',file:root+'\\KINAN-Setup.exe'};
  registerUpdateFeedIpc({handle:(name,fn)=>handlers.set(name,fn),dialog:{showMessageBox:async()=>({response:0})},
    app:{on(){},removeListener(){},quit(){}},profiles:new Map(),nativeText:x=>x,
    fetchImpl:async()=>{throw Error('unused')},userData:root,publicKeyFile:root+'\\key.pub',currentVersion:'0.9.170',
    autoCheck:false,safeMode:false,getFeedUrl:()=>'',updateServiceFactory:()=>({
      state:()=>({phase:'ready'}),check:async()=>({phase:'ready'}),download:async()=>({phase:'ready'}),
      verifiedInstaller:async()=>candidate}),
    execFileImpl:()=>fail(root+'\\KINAN-Setup.exe','ENOENT')});
  const result=await handlers.get('update-feed-install')({win:{isDestroyed:()=>false}},{userInitiated:true,confirmed:true});
  assert.equal(result.ok,false);
  assert.deepEqual(warnings,[['Update installer could not be started:','ENOENT']]);
});
