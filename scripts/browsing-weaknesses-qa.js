'use strict';
// fix/browsing-weaknesses: the popup-only ($popup) rules and KINAN's own popup list, the tracking-parameter strip,
// the vault's real protection state, and the popup policy for clicks inside frames and on plain page space.
// Pure modules only (no Electron); the live behaviour was checked on a local fixture site under Xvfb.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createFilterEngine,popupRules,KINAN_POPUP_RULES}=require('../electron/adblock/adblock-engine.js');
const TRACKING=require('../electron/tracking-params.js');
const VAULT=require('../electron/vault/secure-vault.js');
const policy=require('../electron/popup-policy.js');

(async()=>{
 // --- $popup rules -----------------------------------------------------------------------------------------------
 assert.deepEqual(popupRules('||ads.example^$popup,third-party\n||page.example^$script\n! comment\nexample.com##.ad\n@@||ok.example^$popup'),
  ['||ads.example^$document,third-party','@@||ok.example^$document'],'only $popup rules, turned into document rules');
 assert.deepEqual(popupRules('||x.example^$popup,domain=a.com|b.com'),['||x.example^$document,domain=a.com|b.com'],'domain= is kept');
 assert.equal(popupRules('||plain.example^').length,0,'a rule without options is not a popup rule');
 for(const domain of ['cjgelphjcvfzdd.com','balesi.com'])assert(KINAN_POPUP_RULES.some(rule=>rule.includes(domain)),'KINAN popup list has '+domain);

 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popup-qa-'));
 try{
  const engine=createFilterEngine({directory:dir,fetchImpl:()=>Promise.reject(Error('offline'))});
  await engine.initialize();
  const page='https://streams.example/watch';
  assert.equal(engine.popup('https://11x11.com/x',page),true,'an EasyList $popup-only domain is a popup ad');
  assert.equal(engine.popup('https://cjgelphjcvfzdd.com/a',page),true,'KINAN local popup rule');
  assert.equal(engine.popup('https://sub.balesi.com/a',page),true,'KINAN local popup rule covers subdomains');
  assert.equal(engine.popup('https://example.org/article',page),false,'an ordinary site is not a popup ad');
  assert.equal(engine.popup('about:blank',page),false,'only web addresses');
  assert.equal(engine.popup('not a url',page),false,'bad input is not blocked and does not throw');
  // $popup rules never block the page's own requests (the network engine ignores that option).
  for(const resourceType of ['mainFrame','subFrame','image'])
   assert.equal(!!engine.match({url:'https://11x11.com/x',resourceType,initiator:page}).match,false,'$popup does not block '+resourceType);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}

 // --- tracking parameters ----------------------------------------------------------------------------------------
 assert.equal(TRACKING.stripTracking('https://shop.example/p?id=7&utm_source=x&utm_medium=y&fbclid=A&gclid=B#top'),'https://shop.example/p?id=7#top');
 assert.equal(TRACKING.stripTracking('https://shop.example/p?utm_campaign=a'),'https://shop.example/p');
 assert.equal(TRACKING.stripTracking('https://shop.example/p?id=7'),'','nothing to strip');
 assert.equal(TRACKING.stripTracking('https://shop.example/p?q=a%20b&msclkid=1&b=c+d'),'https://shop.example/p?q=a%20b&b=c+d','other parameters keep their encoding and order');
 assert.equal(TRACKING.stripTracking('https://site.example/oauth/authorize?utm_source=x&state=1'),'','sign-in flows are left alone');
 assert.equal(TRACKING.stripTracking('https://site.example/landing?utm_source=x&redirect_uri=https://a'),'','a redirect flow is left alone');
 assert.equal(TRACKING.stripTracking('https://www.google.com/aclk?gclid=1'),'','ad networks keep their own parameters');
 assert.equal(TRACKING.stripTracking('ftp://x.example/?utm_source=1'),'','web addresses only');
 assert.deepEqual(TRACKING.trackingGate({resourceType:'mainFrame',method:'GET',url:'https://a.example/?gclid=1'},true),{redirectURL:'https://a.example/'});
 assert.equal(TRACKING.trackingGate({resourceType:'mainFrame',method:'GET',url:'https://a.example/?gclid=1'},false),null,'off when the setting is off');
 assert.equal(TRACKING.trackingGate({resourceType:'mainFrame',method:'POST',url:'https://a.example/?gclid=1'},true),null,'POST is never touched');
 assert.equal(TRACKING.trackingGate({resourceType:'subFrame',method:'GET',url:'https://a.example/?gclid=1'},true),null,'the page itself only');
 assert(TRACKING.isTracking('UTM_Source')&&TRACKING.isTracking('fbclid')&&!TRACKING.isTracking('id'));

 // --- vault protection state -------------------------------------------------------------------------------------
 // The async safeStorage API (owner 2026-12-07): availability is the async answer, primed once.
 const {fakeSafeStorage}=require('./fake-safe-storage.js'),CHECK=require('../electron/safe-storage-check.js');
 const storage=async(available,backend)=>{const s=fakeSafeStorage({available,backend});await CHECK.prepareEncryption(s);return s};
 assert.equal(VAULT.protectionState(await storage(true,'gnome_libsecret'),'linux'),'os','a Linux keyring');
 assert.equal(VAULT.protectionState(await storage(true,'basic_text'),'linux'),'plain','Linux without a keyring is not reported as protected (encode writes development-plain)');
 assert.equal(VAULT.protectionState(await storage(false,''),'linux'),'plain');
 assert.equal(VAULT.protectionState(await storage(true,''),'win32'),'os','DPAPI');
 assert.equal(VAULT.protectionState(await storage(false,''),'win32'),'unavailable');
 assert.equal(VAULT.protectionState({isAsyncEncryptionAvailable:()=>{throw Error('x')}},'darwin'),'plain','a throwing safeStorage is not protection');
 assert.equal(VAULT.protectionState(null,'win32'),'unavailable');

 // --- popup policy: frames and plain clicks -----------------------------------------------------------------------
 const now=100000,page='https://movies.example/watch',player='https://player.example';
 const allow=(target,click,extra={})=>policy.allowPopup({blocking:true,controlAt:now-500,click,target,sourceURL:page,now,...extra});
 // A third-party iframe (a player, a payment sheet) opening a third site: a real link to exactly that address, or a
 // real control the person pressed. A click-catcher overlay (clickable/plain) stays refused.
 assert.equal(allow('https://ads.example/x',{frame:player,top:false,kind:'clickable'}),false,'click-catcher overlay in a player');
 assert.equal(allow('https://ads.example/x',{frame:player,top:false,kind:'plain'}),false);
 assert.equal(allow('https://ads.example/x',{frame:player,top:false,kind:'control'}),true,'a payment sheet\'s «Confirm and pay» in an iframe opens the bank\'s page');
 assert.equal(allow('https://ads.example/x',{frame:player,top:false,kind:'control'},{controlAt:now-6000}),false,'but not long after the press');
 assert.equal(allow('https://ads.example/x',{frame:player,top:false,kind:'control'},{intent:{url:'https://ads.example/x',at:now-200}}),true,'a real link to that address goes');
 assert.equal(allow(player+'/full',{frame:player,top:false,kind:'control'}),true,'the player may open its own site');
 assert.equal(allow('https://movies.example/next',{frame:player,top:false,kind:'control'}),true,'or the page\'s site');
 assert.equal(allow('about:blank',{frame:player,top:false,kind:'control'}),true,'a document the frame builds itself');
 assert.equal(allow('https://cdn.movies.example/x',{frame:'https://www.movies.example',top:false,kind:'control'}),true,'a same-site iframe is the page');
 // Plain page space (no control, nothing clickable): only the clicked site's own pages.
 assert.equal(allow('https://other.example/x',{frame:page,top:true,kind:'plain'}),false,'plain click to a third site');
 assert.equal(allow('https://movies.example/x',{frame:page,top:true,kind:'plain'}),true,'plain click to the same site');
 assert.equal(allow('https://other.example/x',{frame:page,top:true,kind:'clickable'}),true,'a card with its own onclick');
 assert.equal(allow('https://other.example/x',{frame:page,top:true,kind:'control'}),true,'a real control');
 // Timing: Chrome's 5 seconds for addresses; up to 10 s only for a page-built document after a real control.
 assert.equal(allow('https://movies.example/x',{frame:page,top:true,kind:'control'},{controlAt:now-6000}),false,'same-site window 6 s after the click');
 assert.equal(allow('about:blank',{frame:page,top:true,kind:'control'},{controlAt:now-6000}),true,'a slow report document');
 assert.equal(allow('about:blank',{frame:page,top:true,kind:'plain'},{controlAt:now-6000}),false,'not after a plain click');
 assert.equal(allow('https://movies.example/x',{frame:page,top:true,kind:'control'},{controlAt:0}),false,'no click, no window');
 assert.equal(allow('https://ads.example/x',{frame:player,top:false,kind:'plain'},{policy:'allow'}),true,'"Always allow on this site" wins');
 assert.equal(policy.siteOf('https://a.b.example.co.uk/x'),'example.co.uk');
 assert.equal(policy.siteOf('http://127.0.0.1:8766/x'),'127.0.0.1');

 // --- wiring ------------------------------------------------------------------------------------------------------
 const channels=fs.readFileSync(path.join(__dirname,'../electron/page-channels-ipc.js'),'utf8');
 const handler=channels.slice(channels.indexOf("onPage('kinan:page-control-click'"),channels.indexOf("onPage('kinan:page-link-intent'"));
 assert(/finally\{event\.returnValue=reply\}/.test(handler),'the synchronous control-click reply is always set (a throw never hangs the page)');
 const tabs=fs.readFileSync(path.join(__dirname,'../electron/tabs-controller.js'),'utf8');
 assert(tabs.includes('nodeIntegrationInSubFrames:true')&&tabs.includes('scriptRedirectBlocked'),'frames report clicks; script redirects to ad addresses are checked');
 console.log('browsing-weaknesses qa: ok');
})().catch(error=>{console.error(error);process.exit(1)});
