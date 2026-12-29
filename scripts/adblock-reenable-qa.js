'use strict';
// Stress 0.9.119: switching the ad blocker off and on must not compile the filter lists again (that held the main
// process ~0.8 s per switch-on), and blocking must still work after the switch.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createAdBlocker}=require('../electron/adblock/ad-blocker.js');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-adreenable-'));
 const engine=createAdBlocker({cachePath:path.join(dir,'hosts.txt'),fetchImpl:async()=>({ok:false})});
 const t0=Date.now();await engine.initialize({cookies:false});const first=Date.now()-t0;
 assert.ok(engine.status().ready&&engine.status().networkRules>0,'lists compiled');
 assert.equal(engine.isBlocked('https://ad.doubleclick.net/x.gif'),true,'blocks before the switch');
 engine.setEnabled(false);assert.equal(engine.isBlocked('https://ad.doubleclick.net/x.gif'),false,'lets through while off');
 engine.setEnabled(true);
 const t1=Date.now();await engine.initialize({cookies:false});const second=Date.now()-t1;
 assert.ok(second<Math.max(50,first/4),'switch-on does not compile again ('+second+' ms vs '+first+' ms)');
 assert.equal(engine.isBlocked('https://ad.doubleclick.net/x.gif'),true,'blocks after the switch');
 assert.ok(engine.cosmetics('https://example.com/',{classes:['ad_banner'],ids:[]}).includes('ad_banner'),'cosmetic rules after the switch');
 fs.rmSync(dir,{recursive:true,force:true});
 console.log('PASS ad blocker switch-on: no second compile ('+first+' ms first, '+second+' ms again), network and cosmetic rules still apply.');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
