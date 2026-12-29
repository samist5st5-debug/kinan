'use strict';
// Behaviour of the ad blocker IPC module on its own (moved out of main.js): status without an engine, the on/off choice through
// the service manager (and the pages told), the cookie setting that works without an engine, refresh, the per-page report and
// the sites where blocking is off, private windows refused.
const assert=require('node:assert/strict');
const {registerAdblockIpc}=require('../electron/adblock/adblock-ipc.js');
(async()=>{
 const channels={};let store={adBlockAllowedSites:[],adBlockCookies:false},all=0,engine=null,service=null,unsaved=7;
 const updates=[],sent=[];
 const services={updateSettings:async(id,patch)=>{updates.push([id,patch]);if(services.ok!==false){store.adBlockEnabled=patch.enabled;engine.enabled=patch.enabled}return{ok:services.ok!==false}},ok:true};
 const wc=id=>({id,isDestroyed:()=>false,send:(channel,payload)=>sent.push([id,channel,payload])});
 const pageOwners=new Map([[1,{tab:{view:{webContents:wc(1)}}}],[2,{tab:{view:{webContents:{...wc(2),isDestroyed:()=>true}}}}],[3,null]]);
 const blockReport={report:id=>id===10?{count:3,domains:['ads.example']}:{count:0,domains:[]}};
 registerAdblockIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,storeWriter:require('../electron/store-writer.js').createStoreWriter({getStore:()=>store,persist:()=>{return true}}),persist:()=>{return true},notifyAll:()=>{all++},
  getAdBlocker:()=>engine,getAdblockService:()=>service,getUnsavedBlocked:()=>unsaved,services,pageOwners,blockReport,adBlockOn:()=>!!engine&&engine.enabled!==false,
  pageUrlOf:owner=>owner.tab.url});
 const expected=['adblock-status','adblock-set-enabled','adblock-set-cookies','adblock-refresh','adblock-report','adblock-site-off','adblock-allowed-sites','adblock-allowed-remove'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the same eight channels as before the move');
 const normal={private:false,tabs:[{id:1,url:'https://news.example/article',view:{webContents:wc(10)}}],activeId:1},priv={private:true,tabs:normal.tabs,activeId:1};
 // Before any engine exists (blocking was off at start).
 assert.deepEqual(channels['adblock-status'](),{enabled:false,ready:false,rules:0,blocked:0});
 assert.deepEqual(await channels['adblock-refresh'](),{ok:false,error:'unavailable'});
 assert.equal(await channels['adblock-set-enabled'](normal,true),false,'no service, no switch');
 assert.equal(channels['adblock-set-cookies'](normal,true),true,'the cookie choice is saved even without an engine');assert.equal(store.adBlockCookies,true);
 assert.equal(channels['adblock-set-cookies'](priv,false),false);assert.equal(channels['adblock-set-cookies'](normal,'yes'),false);
 // With the service and an engine.
 service={setPrivate:async()=>true,releasePrivate:()=>{}};const calls=[];engine={enabled:true,status:()=>({enabled:engine.enabled,ready:true,rules:5}),setCookieBlocking:v=>calls.push(['cookies',v]),refresh:async force=>({ok:true,force})};
 assert.equal(channels['adblock-status']().rules,5);assert.deepEqual(await channels['adblock-refresh'](),{ok:true,force:true});
 channels['adblock-set-cookies'](normal,false);assert.deepEqual(calls,[['cookies',false]]);
 for(const bad of ['true',1,null])assert.equal(await channels['adblock-set-enabled'](normal,bad),false);
 sent.length=0;all=0;assert.equal(await channels['adblock-set-enabled'](normal,false),true);assert.deepEqual(updates.at(-1),['kinan.adblock',{enabled:false}],'the manager makes the change');
 assert.deepEqual(sent,[[1,'kinan:page-adblock-state',{enabled:false}]],'live pages are told; destroyed ones and empty owners are skipped');assert.equal(all,1,'every window is told');
 updates.length=0;assert.equal(await channels['adblock-set-enabled'](priv,true),false,'a private window cannot switch blocking for every window');assert.equal(updates.length,0);
 services.ok=false;sent.length=0;assert.equal(await channels['adblock-set-enabled'](normal,true),false,'a refused change tells nobody');assert.equal(sent.length,0);services.ok=true;
 // Report for the active page.
 await channels['adblock-set-enabled'](normal,true); const report=channels['adblock-report'](normal);assert.equal(report.enabled,true);assert.equal(report.ready,true);assert.equal(report.count,3);assert.deepEqual(report.domains,['ads.example']);assert.equal(report.siteOff,false);assert.equal(report.private,false);assert.notEqual(report.totals,null);
 assert.equal(channels['adblock-report'](priv).totals,null,'a private window gets no monthly totals');
 // Sites where blocking is off.
 assert.equal(channels['adblock-site-off'](priv,true),false);assert.equal(channels['adblock-site-off'](normal,'yes'),false);
 assert.equal(channels['adblock-site-off'](normal,true),true);assert(channels['adblock-allowed-sites'](normal).length>=1,'the active site is listed');assert.equal(channels['adblock-report'](normal).siteOff,true);
 assert.deepEqual(channels['adblock-allowed-sites'](priv),[]);
 const P=require('../electron/adblock/private-adblock.js');priv.networkSession={webRequest:{}};P.init(priv.networkSession,true);const saved=JSON.stringify(store);assert(await channels['adblock-set-enabled'](priv,false));assert.equal(channels['adblock-report'](priv).enabled,false);assert.equal(channels['adblock-report'](normal).enabled,true);assert(await channels['adblock-set-enabled'](priv,true));assert(channels['adblock-site-off'](priv,true));assert(channels['adblock-report'](priv).siteOff);assert.equal(JSON.stringify(store),saved);P.release(priv.networkSession);
 const listed=channels['adblock-allowed-sites'](normal)[0];assert.equal(channels['adblock-allowed-remove'](priv,listed),false);assert.equal(channels['adblock-allowed-remove'](normal,5),false);assert.equal(channels['adblock-allowed-remove'](normal,'not-listed.example'),false);
 assert.equal(channels['adblock-allowed-remove'](normal,listed),true);assert.deepEqual(channels['adblock-allowed-sites'](normal),[]);assert.equal(channels['adblock-report'](normal).siteOff,false);
 normal.tabs=[{id:1,url:'about:blank',view:null}];assert.equal(channels['adblock-site-off'](normal,true),false,'a page with no site cannot be excluded');
 store={adBlockAllowedSites:['x.example']};assert.deepEqual(channels['adblock-allowed-sites'](normal),['x.example'],'the handlers follow a store main replaced');
 console.log('PASS ad blocker IPC module: eight channels as before, no-engine status and cookie setting, switch through the service manager with live pages told, report and totals, excluded sites listed and removed, private settings scoped to session, replaced store followed.');
})().catch(error=>{console.error(error);process.exitCode=1});
