'use strict';
const {appSource}=require('./ui-source.js');
// Block report: per-page counts, excluded sites, monthly totals, and the wiring
// between main process, preload and shell. Node only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const R=require('../electron/adblock/block-report.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');

// Site keys: web pages only, without "www."
assert.equal(R.siteKey('https://www.Example.com/a?b=1'),'example.com');
assert.equal(R.siteKey('http://news.example.com/'),'news.example.com');
assert.equal(R.siteKey('kinan://bookmarks'),'');
assert.equal(R.siteKey('file:///C:/x.html'),'');
assert.equal(R.siteKey('not a url'),'');
assert.equal(R.siteKey(null),'');

// Saved lists are cleaned, deduplicated and bounded; damage gives an empty list.
assert.deepEqual(R.normalizeSites(null),[]);
assert.deepEqual(R.normalizeSites('example.com'),[]);
assert.deepEqual(R.normalizeSites(['WWW.Example.com','example.com',' a.org ',42,'bad host','javascript:alert(1)','x']),['example.com','a.org']);
assert.equal(R.normalizeSites(Array.from({length:900},(_,i)=>'s'+i+'.com')).length,R.MAX_ALLOWED_SITES);

// An excluded site covers its subdomains, never its parents or look-alikes.
const sites=['example.com'];
assert(R.siteAllowed(sites,'https://example.com/'));
assert(R.siteAllowed(sites,'https://www.example.com/x'));
assert(R.siteAllowed(sites,'https://news.example.com/x'));
assert(!R.siteAllowed(sites,'https://badexample.com/'));
assert(!R.siteAllowed(sites,'https://example.com.evil.net/'));
assert(!R.siteAllowed(['news.example.com'],'https://example.com/'));
assert(!R.siteAllowed([],'https://example.com/'));
assert(!R.siteAllowed(sites,'kinan://home'));

// Turning a site off and on again.
let list=R.setSiteAllowed([],'https://www.example.com/page',true);
assert.deepEqual(list,['example.com']);
assert.deepEqual(R.setSiteAllowed(list,'https://example.com/',true),['example.com'],'no duplicates');
assert.deepEqual(R.setSiteAllowed(list,'https://example.com/',false),[]);
// Re-enabling on a subdomain also removes the parent entry that covered it.
assert.deepEqual(R.setSiteAllowed(['example.com','other.org'],'https://news.example.com/',false),['other.org']);
assert.deepEqual(R.setSiteAllowed(['a.org'],'kinan://home',true),['a.org'],'internal pages are never added');

// Monthly totals reset at a new month; damaged values start from zero.
const oct=new Date(2026,9,24),nov=new Date(2026,10,1);
assert.equal(R.monthKey(oct),'2026-10');
assert.deepEqual(R.normalizeTotals(null,oct),{month:'2026-10',monthCount:0,total:0});
assert.deepEqual(R.normalizeTotals({month:'2026-10',monthCount:-5,total:'x'},oct),{month:'2026-10',monthCount:0,total:0});
let totals=R.addTotals(null,7,oct);
assert.deepEqual(totals,{month:'2026-10',monthCount:7,total:7});
totals=R.addTotals(totals,3,oct);
assert.deepEqual(totals,{month:'2026-10',monthCount:10,total:10});
assert.deepEqual(R.addTotals(totals,2,nov),{month:'2026-11',monthCount:2,total:12});
assert.deepEqual(R.addTotals(totals,0,oct),totals);
assert.deepEqual(R.addTotals(totals,-4,oct),totals);

// Per-page counts and top domains.
const report=R.createBlockReport();
assert.deepEqual(report.report(1),{count:0,domains:[]});
assert.equal(report.record('x','https://a.com/'),0,'invalid page id is ignored');
for(let i=0;i<5;i++)report.record(1,'https://ads.one.com/p'+i);
for(let i=0;i<3;i++)report.record(1,'https://two.net/x');
report.record(1,'garbage');
report.record(2,'https://ads.one.com/');
assert.equal(report.count(1),9);
assert.deepEqual(report.report(1).domains.slice(0,2),[{domain:'ads.one.com',count:5},{domain:'two.net',count:3}]);
assert.equal(report.count(2),1);
report.reset(1);
assert.equal(report.count(1),0);
assert.equal(report.count(2),1,'reset touches only its own page');
for(let i=0;i<200;i++)report.record(3,'https://d'+i+'.example/');
assert.equal(report.count(3),200);
assert.equal(report.report(3).domains.length,R.TOP_DOMAINS);

// Wiring: the shell, preload and main process agree, and nothing else changed role.
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),app=appSource(),html=read('ui/index.html'),
 kx=read('ui/kinan-experience.js'),blocker=read('electron/adblock/ad-blocker.js');
for(const name of ['adblock-report','adblock-site-off','adblock-allowed-sites','adblock-allowed-remove']){
 assert(main.includes("handle('"+name+"'"),'main handles '+name);
 assert(preload.includes("'"+name+"'"),'preload exposes '+name);
}
assert(preload.includes("'kinan:block-count'")&&main.includes("'kinan:block-count'"),'live counts reach the shell');
assert(main.includes('pageAllowed:(details,ses)=>blockingOffForPage(details.webContentsId,undefined,ses),onBlocked:blockCounts.recordBlocked'),'blocker hooks are wired');
assert(main.includes('if(owner.p.private)return;')&&main.includes("if(typeof off!=='boolean')return false;")&&require('../electron/channel-policy.js').POLICY['adblock-site-off'].private==='custom','private windows save nothing');
assert(main.includes('if(blockTotalsTimer){clearTimeout(blockTotalsTimer);saveBlockTotals()}'),'totals are saved on quit');
assert(blocker.includes("const reportBlocked=details=>{try{if(typeof onBlocked==='function')onBlocked(details)}catch{}};"),'a failing hook never breaks blocking');
assert(html.includes('id="adBlockPopover"')&&html.includes('id="adBlockCount"'),'panel and badge exist');
assert(/function hasOpenOverlay\(\)\{[\s\S]{0,300}'adBlockPopover'/.test(app),'the panel raises the shell above the page');
assert((app.match(/closeBlockReport\(\)/g)||[]).length>=8,'the panel closes with the other popovers');
assert(app.includes("$('adblock').onclick=()=>void openBlockReport();"),'the shield opens the report');
assert(app.includes('data-block-report-global')&&app.includes('setAdBlockEnabled(input.checked)'),'the global switch is still one click away');
assert(kx.includes('data-kx-adblock-site')&&kx.includes('api.adblockAllowedRemove('),'excluded sites can be removed in settings');
console.log('OK block report: per-page counts, excluded sites with subdomains, monthly totals, private windows, wiring.');
