'use strict';
// A private window leaves nothing behind: its loads stay out of the performance figures, its addresses stay out of
// the error log on disk, and it cannot switch the ad blocker for every window. Node only (reads the sources).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..','electron',f),'utf8').replace(/\r\n/g,'\n');
const tabs=read('tabs-controller.js'),actions=read('page-actions.js');
assert(tabs.includes('if(!p.private)LOAD_TIMINGS.record('),'private loads are not timed');
assert.equal((tabs.match(/LOAD_TIMINGS\.record\(/g)||[]).length,1,'one place records loads');
assert(tabs.includes("errorLog.write('tab-renderer-gone',details?.reason,details?.exitCode,p.private?'[private]':t.url)"),'a private crash logs no address');
assert(actions.includes("errorLog.write('tab-unresponsive',p.private?'[private]':t.url)"),'a private hang logs no address');
for(const [name,src] of [['tabs-controller.js',tabs],['page-actions.js',actions]])
 for(const m of src.matchAll(/errorLog\.write\(([^;]*)\);/g))assert(!/\bt\.url\b/.test(m[1])||m[1].includes("p.private?'[private]':t.url"),name+': every logged tab address is hidden in private windows');
assert.equal(require('../electron/channel-policy.js').POLICY['adblock-set-enabled'].private,'custom','private switch has scoped handling');
console.log('PASS private isolation: no load timings, no logged addresses, scoped private ad blocker switch.');
