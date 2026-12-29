'use strict';
// VPN lifecycle (electron/vpn/vpn-service.js through service-registry.js): one application-lifecycle owner for the
// VPNs. Runs the real browser-vpn.js on a fake tunnel and fake sessions. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createServiceManager}=require('../electron/service-lifecycle.js');
const {registerVpn,registerAdBlock}=require('../electron/service-registry.js');
const {createBrowserVpn}=require('../electron/vpn/browser-vpn.js');
(async()=>{
 let running=false,stops=0,closes=0;const proxies=[];
 const tunnel={available:()=>true,running:()=>running,start:async()=>{running=true;return{port:4100,username:'u',password:'p'}},stop:async()=>{stops++;running=false}};
 const ses={setProxy:async c=>proxies.push(c.proxyRules||'direct')};
 const vpn=createBrowserVpn({tunnel,register:async()=>({}),loadAccount:()=>({id:1}),saveAccount:()=>true,sessions:()=>[ses],contents:()=>[],confirmTerms:async()=>true,verify:async()=>true});
 const kinanVpn={close:()=>closes++};
 const states=[],m=createServiceManager({onStateChange:e=>states.push(e.id+':'+e.state)});
 registerVpn(m,{getBrowserVpn:()=>vpn,getBrowserTunnel:()=>tunnel,getKinanVpn:()=>kinanVpn,healthMs:20});
 const def=m.list().find(s=>s.id==='kinan.vpn');assert.equal(def.scope,'app');
 assert.equal((await m.start('kinan.vpn')).ok,true);assert.equal(m.getState('kinan.vpn').state,'ready');
 assert.equal(stops+closes,0,'starting the service connects nothing');
 assert.equal((await vpn.connect({primary:'https://x'})).ok,true);assert.equal(vpn.state().status,'connected');
 assert.equal(m.healthCheck('kinan.vpn').ok,true,'healthy while the tunnel runs');
 // Closing a window never stops the VPN.
 await m.disposeWindow(1);await m.disposeWindow(2);
 assert.equal(m.getState('kinan.vpn').state,'ready');assert(running&&stops===0,'disposeWindow leaves the VPN running');
 // The tunnel dies without telling anyone: the periodic health check marks it, and pages stay on the dead proxy.
 running=false;await new Promise(r=>setTimeout(r,60));
 assert.equal(vpn.state().error,'tunnel-stopped');assert.equal(vpn.state().status,'connected');assert.equal(vpn.state().verified,false);
 assert.equal(proxies.at(-1),'http://127.0.0.1:4100','fail-closed: sessions still point at the dead tunnel, never direct');
 const check=m.healthCheck('kinan.vpn');assert.equal(check.ok,false,'a stopped tunnel stays unhealthy');
 // Quitting: emergencyStop stops the tunnel and closes the system-VPN bridge at once, and leaves the proxy in place.
 running=true;const stopping=m.emergencyStop('kinan.vpn');assert.equal(closes,1,'the bridge closes synchronously');
 assert.equal((await stopping).ok,true);assert.equal(stops,1);assert.equal(m.getState('kinan.vpn').state,'stopped');
 assert.equal(proxies.at(-1),'http://127.0.0.1:4100','quitting does not switch pages to direct');
 await m.disposeAll();assert.equal(stops,1,'disposing after emergencyStop does not stop twice');
 // Only application-lifecycle services take these calls.
 const m2=createServiceManager();registerAdBlock(m2,{getSettings:()=>({enabled:true}),start:async()=>{},stop:async()=>{}});
 assert.equal(m2.healthCheck('kinan.adblock').error,'unsupported');assert.equal((await m2.emergencyStop('kinan.adblock')).error,'unsupported');
 assert.equal((await m2.emergencyStop('missing')).error,'unsupported');
 // main: registered once after the VPN setup, and quitting goes through emergencyStop.
 const main=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
 assert.equal((main.match(/registerVpn\(services,/g)||[]).length,1);
 assert(main.includes("if(services.has('kinan.vpn'))void services.emergencyStop('kinan.vpn');"),'quit stops the VPN through its lifecycle');
 console.log('PASS VPN lifecycle: application service, starts nothing, survives window closes, health check keeps a dead tunnel fail-closed, emergencyStop on quit keeps the proxy, unsupported for other services.');
})().catch(error=>{console.error(error);process.exit(1)});
