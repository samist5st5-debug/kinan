'use strict';
// Execute the real main-process helpers with Electron doubles; no network or GUI.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{EventEmitter}=require('node:events');
const hark=fs.readFileSync(require('node:path').join(__dirname,'../electron/hark-controller.js'),'utf8').replace(/\r\n/g,'\n');
const HARK=require('../electron/hark-panel.js');
const partitions=new Map(),session={defaultSession:{name:'default'},fromPartition(name){if(!partitions.has(name))partitions.set(name,{name});return partitions.get(name)}};
const normal={private:false,networkSession:session.defaultSession},privateA={private:true,networkSession:{name:'private-A'}},privateB={private:true,networkSession:{name:'private-B'}};
const profiles=new Map([[1,normal],[2,privateA],[3,privateB]]),accountSessions=new Map([['account',{name:'account'}]]);
const context=vm.createContext({session,HARK,profiles,accountSessions,path:require('node:path'),__dirname:'/electron'});
vm.runInContext(hark.slice(hark.indexOf('function harkWebPreferences('),hark.indexOf('async function loadNetworkPage(')),context);
const prefs=context.harkWebPreferences;
assert.equal(prefs(normal).session,session.fromPartition('persist:hark'),'Normal Hark preserves its existing sign-in');
assert.equal(prefs(privateA).session,privateA.networkSession,'Private Hark uses a nonpersistent private session');
assert.equal(prefs(privateA).session,prefs(privateA).session,'A window and its OAuth popups share a session');
assert.notEqual(prefs(privateA).session,prefs(privateB).session,'Private windows cannot share Hark cookies');
assert.notEqual(prefs(normal).session,prefs(privateA).session);
const vpnSetup=fs.readFileSync(require('node:path').join(__dirname,'../electron/vpn/browser-vpn-setup.js'),'utf8').replace(/\r\n/g,'\n');
const sessionProvider=vpnSetup.match(/sessions:\(\)=>(\[[\s\S]*?\]),\n\s*contents:/);
assert(sessionProvider,'VPN session provider exists');
const routed=vm.runInContext(sessionProvider[1],context);
for(const expected of [session.defaultSession,privateA.networkSession,privateB.networkSession,accountSessions.get('account'),...['kinan-services','kinan-site-icons','persist:hark'].map(name=>session.fromPartition(name))])assert(routed.includes(expected),'Missing VPN session: '+expected.name);

const tracked=new Set(),policies=[],hints=[],ownedScopes=new WeakMap();
const {createResourceScope}=require('../electron/service-lifecycle.js');
const harkServiceFor=()=>({service:{ownContents:wc=>{if(!ownedScopes.has(wc)){const resources=createResourceScope();resources.on(wc,'destroyed',()=>resources.dispose());ownedScopes.set(wc,resources)}return ownedScopes.get(wc)}}});
Object.assign(context,{getBrowserVpn:()=>context.browserVpn,getAdblock:()=>context.adblock,harkHintSessions:new WeakSet(),harkContents:tracked,harkServiceFor,browserUserAgent:'test-agent',process:{versions:{chrome:'test'}},normalizeClientHints:s=>hints.push(s),browserVpn:{applyContents:w=>policies.push(w)},setImmediate, newTab(){},toggleHark(){},setupDownloads(){},adblock:{attach(){}}});
vm.runInContext(hark.slice(hark.indexOf('function configureHarkContents('),hark.indexOf('function createHarkView(')),context);
function contents(ses){return Object.assign(new EventEmitter(),{session:Object.assign(ses,{setUserAgent(){}}),isDestroyed:()=>false,setUserAgent(){},setWindowOpenHandler(handler){this.open=handler}})}
privateA.win={isDestroyed:()=>false};
const page=contents(privateA.networkSession);context.configureHarkContents(privateA,page);
const popupOptions=page.open({url:'https://accounts.google.com/signin/v2/identifier'});
assert.equal(popupOptions.action,'allow');assert.equal(popupOptions.overrideBrowserWindowOptions.webPreferences.session,privateA.networkSession);
const child=contents(privateA.networkSession);page.emit('did-create-window',{webContents:child});
const grandchild=contents(privateA.networkSession);child.emit('did-create-window',{webContents:grandchild});
assert.deepEqual([...tracked],[page,child,grandchild]);assert.deepEqual(policies,[page,child,grandchild],'Every OAuth generation receives the WebRTC policy');
assert.equal(hints.length,1,'Identity headers are installed once per session');
child.emit('destroyed');assert(!tracked.has(child),'Destroyed popups leave the VPN content registry');
ownedScopes.get(page).dispose();let lateDestroyed=false;
page.emit('did-create-window',{destroy:()=>{lateDestroyed=true}});assert(lateDestroyed,'An already accepted late OAuth popup must be destroyed after cancellation');
assert.equal(page.open({url:'https://accounts.google.com/'}).action,'deny');
page.emit('destroyed');assert.equal(page.listenerCount('did-create-window'),0,'Final native destruction releases the late-popup guard');
// A proxy operation can settle after stop; it must not start a late loadURL.
vm.runInContext(hark.slice(hark.indexOf('async function loadNetworkPage('),hark.indexOf('function configureHarkContents(')),context);


(async()=>{
 let proxyReady,loads=0;context.browserVpn={applySession:()=>new Promise(resolve=>{proxyReady=resolve})};
 const controller=new AbortController(),lateLoad=context.loadNetworkPage({session:{},isDestroyed:()=>false,loadURL:()=>loads++},'https://app.hark.com/',controller.signal);
 controller.abort();proxyReady();await lateLoad;assert.equal(loads,0,'Cancelled Hark cannot navigate after routing preparation resolves');
 let release,fetches=0,requests=0;
 const ready=new Promise(resolve=>{release=resolve}),ses={fetch:async(_url,options)=>{fetches++;assert.equal(options.credentials,'omit');return 'response'}};
 const service=require('../electron/service-fetch.js').createServiceFetch({fromPartition:()=>ses},async candidate=>{assert.equal(candidate,ses);requests++;await ready});
 const pending=[service('https://example.test/one'),service('https://example.test/two',{credentials:'include'})];
 await Promise.resolve();assert.equal(fetches,0,'Services cannot fetch before proxy setup completes');
 release();assert.deepEqual(await Promise.all(pending),['response','response']);assert.equal(fetches,2);assert.equal(requests,2);
 const blocked=require('../electron/service-fetch.js').createServiceFetch({fromPartition:()=>ses},async()=>{throw Error('route-unavailable')});
 await assert.rejects(blocked('https://example.test/'),/route-unavailable/);assert.equal(fetches,2,'Failed routing prevents a direct request');
 await assert.rejects(service('file:///private-data'));await assert.rejects(service('https://user:secret@example.test'));
 console.log('PASS network routing: Hark privacy, recursive OAuth WebRTC, all VPN sessions and service readiness.');
})().catch(error=>{console.error(error);process.exitCode=1});
