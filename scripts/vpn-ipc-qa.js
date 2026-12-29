'use strict';
// The VPN channel glue on its own (moved out of main.js, code unchanged): every state-changing channel refuses private windows,
// one provider at a time (a connected provider blocks selecting or connecting another), the shared busy lock, the selection
// must name a real provider, and the Windows VPN channels pass straight through. No tunnel is opened by this test.
const assert=require('node:assert/strict');
const {registerVpnIpc}=require('../electron/vpn/vpn-ipc.js');
(async()=>{
 const channels={},events=[];
 let store={kinanVpn:null},state={profiles:[{id:'p1',status:'disconnected'}],supported:true,runtimeAvailable:true},warp={status:'disconnected'},warpInstalled=true,browserActive=false,answer=1,changes=[];
 const kinanVpn={state:async()=>state,importProfile:()=>({ok:true}),change:async(s,a,id)=>{changes.push(a+':'+id);return{ok:true}},removeProfile:async()=>({ok:true})};
 const freeWarp={status:async()=>({...warp}),installed:()=>warpInstalled,change:async a=>{changes.push('warp:'+a);return{ok:true}},guiPath:()=>null,downloadUrl:'https://warp.example/download'};
 const browserVpn={active:()=>browserActive,state:()=>({status:'disconnected',available:true}),busy:()=>vpnBusy,
  setSplitRules:async rules=>{splitApplied=rules;return{ok:true,changed:true,applied:browserActive,reloaded:browserActive?1:0}}};
 let vpnBusy=false,splitApplied=null;
 registerVpnIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,storeWriter:require('../electron/store-writer.js').createStoreWriter({getStore:()=>store,persist:()=>true}),getBrowserTunnel:()=>({available:()=>true}),getBrowserVpn:()=>browserVpn,getKinanVpn:()=>kinanVpn,
  dialog:{showMessageBox:async()=>({response:answer}),showOpenDialog:async()=>({canceled:true,filePaths:[]})},shell:{openExternal:async u=>{events.push('open:'+u)},openPath:async()=>''},freeWarp,nativeText:x=>x,notify:()=>events.push('notify'),persist:()=>true,
  profiles:new Map([[1,{}]]),windowsVpn:{list:()=>['a'],change:(a,n)=>a+':'+n}});
 const expected='warp-status warp-open-download warp-open-client warp-action encrypted-status encrypted-select encrypted-toggle browser-vpn-state browser-vpn-reset kinan-vpn-free-config kinan-vpn-state kinan-vpn-import kinan-vpn-action kinan-vpn-remove vpn-profiles vpn-action vpn-open-settings vpn-split-state vpn-split-set'.split(' ');
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the same '+expected.length+' channels as before the move');
 const priv={private:true,win:{}},normal={private:false,win:{},networkSession:{clearHostResolverCache:async()=>{},closeAllConnections:async()=>{},cookies:{get:async()=>[]}}};
 // Private windows are refused.
 assert.equal((await channels['warp-action'](priv,'connect')).error,'unsupported');assert.equal(await channels['encrypted-select'](priv,'warp'),false);assert.equal((await channels['kinan-vpn-action'](priv,'connect','p1')).error,'unsupported');assert.equal((await channels['kinan-vpn-import'](priv)).error,'unsupported');assert.equal((await channels['kinan-vpn-remove'](priv,'p1')).error,'unsupported');assert.equal((await channels['kinan-vpn-state'](priv)).supported,false);
 assert.deepEqual(await channels['vpn-split-set'](priv,'a.example','direct'),{ok:false,error:'private'},'a private window cannot change split rules');
 assert.deepEqual(await channels['vpn-split-state'](priv),{supported:true,provider:'kinan',active:false,rules:[],maxRules:500},'reading split rules is harmless');
 assert.equal((await channels['warp-action'](normal,'explode')).error,'unsupported','only connect and disconnect');
 warpInstalled=false;assert.equal((await channels['warp-action'](normal,'connect')).error,'missing');warpInstalled=true;
 // One provider at a time.
 state={...state,profiles:[{id:'p1',status:'connected'}]};assert.equal((await channels['warp-action'](normal,'connect')).error,'other-provider-active','WARP will not connect over a connected profile');assert.equal(await channels['encrypted-select'](normal,'warp'),false,'selecting is refused while one is connected');
 state={...state,profiles:[{id:'p1',status:'disconnected'}]};warp={status:'connected'};assert.equal((await channels['kinan-vpn-action'](normal,'connect','p1')).error,'other-provider-active');assert.equal(changes.length,0,'nothing was changed');warp={status:'disconnected'};
 browserActive=true;assert.equal((await channels['kinan-vpn-action'](normal,'connect','p1')).error,'other-provider-active');browserActive=false;
 // Selection names a real provider; the confirmation is the default-refuse one.
 assert.equal(await channels['encrypted-select'](normal,'nonsense'),false);assert.equal(await channels['encrypted-select'](normal,5),false);events.length=0;assert.equal(await channels['encrypted-select'](normal,'wireguard:p1'),true);assert.equal(store.vpnSelection,'wireguard:p1');assert(events.includes('notify'));
 answer=0;assert.equal((await channels['warp-action'](normal,'connect')).error,'cancelled');assert.equal(changes.length,0,'declining the confirmation connects nothing');
 // Split tunnelling: validation first, then store, then sessions; a busy
 // VPN refuses before anything is written.
 assert.deepEqual(await channels['vpn-split-set'](normal,'https://a.example/page','direct'),{ok:false,error:'invalid-host'});
 assert.deepEqual(await channels['vpn-split-set'](normal,'www.cloudflare.com','direct'),{ok:false,error:'trace-host'});
 assert.deepEqual(await channels['vpn-split-set'](normal,'a.example','sideways'),{ok:false,error:'invalid-route'});
 assert.deepEqual(await channels['vpn-split-set'](normal,'a.example','direct'),{ok:true,host:'a.example',route:'direct',changed:true,applied:false,reloaded:0});
 assert.deepEqual(store.vpnSplitRules,{'a.example':'direct'},'the rule is stored in the profile');
 assert.deepEqual(splitApplied,{'a.example':'direct'},'the sessions are told after the store');
 assert.deepEqual(await channels['vpn-split-state'](normal),{supported:true,provider:'kinan',active:false,rules:[{host:'a.example',route:'direct'}],maxRules:500});
 assert.deepEqual(await channels['vpn-split-set'](normal,'a.example','direct'),{ok:true,host:'a.example',route:'direct',changed:false,applied:false,reloaded:0},'an identical rule writes nothing');
 assert.deepEqual(await channels['vpn-split-set'](normal,'A.Example','tunnel'),{ok:true,host:'a.example',route:'tunnel',changed:true,applied:false,reloaded:0});
 assert.deepEqual(store.vpnSplitRules,{},'removing the rule empties the map');
 vpnBusy=true;assert.deepEqual(await channels['vpn-split-set'](normal,'b.example','direct'),{ok:false,error:'busy'});
 assert.deepEqual(store.vpnSplitRules,{},'a refused change writes nothing');vpnBusy=false;
 browserActive=true;assert.deepEqual(await channels['vpn-split-set'](normal,'c.example','direct'),{ok:true,host:'c.example',route:'direct',changed:true,applied:true,reloaded:1});browserActive=false;
 const config=store.vpnSplitRules;
 browserVpn.setSplitRules=async()=>({ok:false,error:'split-route-unknown',rollbackFailed:true});
 assert.deepEqual(await channels['vpn-split-set'](normal,'new.example','direct'),
  {ok:false,error:'split-route-unknown',stored:false,rollbackFailed:true});
 assert.deepEqual(store.vpnSplitRules,config,'profile rollback is visible separately from native routing failure');
 browserVpn.state=()=>({status:'connected',splitSafety:'split-route-unknown'});
 assert.equal((await channels['vpn-split-state'](normal)).splitSafety,'split-route-unknown');
 assert.deepEqual(await channels['vpn-split-set'](normal,'new.example','direct'),{ok:false,error:'split-route-unknown'});
 assert.deepEqual(store.vpnSplitRules,config,'unknown routing stops new rule writes');
 // Keep the same lock across the preflight, pending prompt, other provider actions,
 // and profile/selection writes. A rejected prompt must release it.
 browserVpn.state=()=>({status:'disconnected',available:true});
 const originalWarpStatus=freeWarp.status;
 let statusStarted,releaseStatus;
 const started=new Promise(resolve=>{statusStarted=resolve});
 freeWarp.status=()=>{statusStarted();return new Promise((_,reject)=>{releaseStatus=reject})};
 const prior=channels['kinan-vpn-action'](normal,'connect','p1');
 await started;
 assert.deepEqual(await channels['warp-action'](normal,'connect'),{ok:false,error:'busy'});
 assert.deepEqual(await channels['vpn-action'](normal,'connect','Work'),{ok:false,error:'busy'});
 assert.deepEqual(await channels['vpn-split-set'](normal,'work.example','direct'),{ok:false,error:'busy'});
 assert.equal(await channels['encrypted-select'](normal,'warp'),false);
 assert.deepEqual(await channels['kinan-vpn-remove'](normal,'p1'),{ok:false,error:'busy'});
 releaseStatus(Error('fixture provider status failed'));
 await assert.rejects(prior,/fixture provider status failed/);
 freeWarp.status=originalWarpStatus;
 // Plain actions and passthrough.
 assert.deepEqual(await channels['kinan-vpn-action'](normal,'disconnect','p1'),{ok:true});assert.deepEqual(changes,['disconnect:p1']);
 // Unlike the private-window settings mutations, this user-facing toggle may route private sessions.
 store.vpnSelection='kinan';let primary;
 browserVpn.connect=async opts=>{primary=opts.primary;return {ok:true}};
 priv.networkSession={label:'private isolated test session'};
 assert.deepEqual(await channels['encrypted-toggle'](priv),{ok:true});
 assert.equal(primary,priv.networkSession,'the private toggle passes its own network session to the VPN');
 assert.deepEqual(channels['vpn-profiles'](),['a']);assert.equal(await channels['vpn-action']({},'connect','Work'),'connect:Work');
 events.length=0;await channels['kinan-vpn-free-config']();assert.deepEqual(events,['open:https://protonvpn.com/support/wireguard-configurations'],'a fixed support page, nothing from a page');
 console.log('PASS VPN IPC glue: all '+expected.length+' channels as before, private windows refused, one provider at a time, selection must name a provider, declined confirmation connects nothing, Windows VPN passthrough, fixed support page, split rules validated, stored then applied, busy refused before writing.');
})().catch(error=>{console.error(error);process.exitCode=1});
