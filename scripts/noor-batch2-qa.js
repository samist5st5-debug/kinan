'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {parseProfiles}=require('../electron/vpn/windows-vpn.js');
(async()=>{
 // #9: more than 25 profiles survive; Connecting is not reported as disconnected.
 const many=Array.from({length:30},(_,i)=>({Name:'VPN'+i,ConnectionStatus:i===29?'Connected':i===1?'Connecting':i===2?'Disconnecting':'Disconnected',TunnelType:'Ikev2',SplitTunneling:false}));
 const out=parseProfiles(JSON.stringify(many));
 assert.equal(out.length,30);assert.equal(out[29].status,'connected');
 assert.equal(out[1].status,'connecting');assert.equal(out[2].status,'disconnecting');
 // #15: legacy and current lock behavior, foreign content and crash
 // orphans have dedicated coverage in vpn-publication-qa.js.
  // #9 chip + busy: transition states reach the chip; a busy reply is not a failure.
 const ui=fs.readFileSync(path.join(__dirname,'..','ui/settings/18-vpn.js'),'utf8');
 const chipStart=ui.indexOf('function paintVpnChip');const chip=ui.slice(chipStart,ui.indexOf('function drawVpn',chipStart));
 assert.match(chip,/connecting/,'chip shows connecting');assert.match(chip,/kxWarpConnecting/);
 assert.match(chip,/disconnecting/,'chip shows disconnecting');assert.match(chip,/kxBrowserVpnDisconnecting/);
 assert.match(ui,/result\?\.error!=='busy'/,'busy reply handled, not generic failure');
 console.log('PASS noor batch2: Windows VPN profiles, chip and busy states');
})().catch(error=>{console.error(error);process.exitCode=1});
