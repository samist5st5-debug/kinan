'use strict';
// Page behavior settings (electron/page-behavior.js): defaults keep the browser
// as it is, a saved domain covers its subdomains, the exact host wins, private
// windows read no per-site choice, and nothing invalid is kept.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const B=require('../electron/page-behavior.js');

// Defaults: no global block; copy/right-click allowed on every site (owner decision 2026-12-11), also for a profile
// saved before the global switch existed (no allowCopy field).
assert.deepEqual(B.normalize(null),{autoplay:'default',allowCopy:true,sites:{}});
assert.deepEqual(B.normalize('junk'),{autoplay:'default',allowCopy:true,sites:{}});
assert.deepEqual(B.normalize({autoplay:'block',sites:{}}),{autoplay:'block',allowCopy:true,sites:{}});
assert.deepEqual(B.resolve(null,'https://news.example.com/a'),
 {host:'news.example.com',globalAutoplay:'default',siteAutoplay:'default',globalAllowCopy:true,autoplay:'default',allowCopy:true,ownMenus:false,inherited:false,savedHost:''});
// The global switch off: no site allows it until a site turns it on.
let copyOff=B.setGlobalCopy(null,false);
assert.equal(copyOff.allowCopy,false);assert.equal(B.resolve(copyOff,'https://example.com/').allowCopy,false);
copyOff=B.setSite(copyOff,'https://example.com/',{allowCopy:true});
assert.deepEqual(copyOff.sites,{'example.com':{allowCopy:true}});assert.equal(B.resolve(copyOff,'https://example.com/').allowCopy,true);
assert.equal(B.setGlobalCopy(null,'yes'),null);
assert.equal(B.resolve(null,'about:blank').host,'');
assert.equal(B.resolve(null,'file:///tmp/x.html').host,'');

// Hosts: www. folds away, ports/paths never enter the key, junk is refused.
assert.equal(B.hostOf('https://www.Example.com:8443/a?b=1'),'example.com');
assert.equal(B.hostOf('http://localhost:3000/'),'localhost');
assert.equal(B.hostOf('http://127.0.0.1:8080/'),'127.0.0.1');
assert.equal(B.cleanHost('example.com/path'),'');
assert.equal(B.cleanHost('-bad.example.com'),'');
assert.equal(B.cleanHost('com'),'');
assert.equal(B.cleanHost('999.1.1.1'),'');

// Normalization keeps only known choices and caps the saved sites.
assert.deepEqual(B.normalize({autoplay:'allow',sites:{'www.example.com':{autoplay:'block',allowCopy:true,extra:1},
 'bad host':{allowCopy:true},'empty.example.com':{},'x.example.com':{autoplay:'loud'}}}),
 {autoplay:'default',allowCopy:true,sites:{'example.com':{autoplay:'block',allowCopy:true}}});
const many={sites:{}};
for(let i=0;i<B.MAX_SITES+25;i++)many.sites['s'+i+'.example.com']={allowCopy:true};
assert.equal(Object.keys(B.normalize(many).sites).length,B.MAX_SITES);

// Global block, a site's allow returning to the browser policy, inheritance.
let settings=B.setGlobal(null,'block');
assert.equal(B.resolve(settings,'https://example.com/').autoplay,'block');
settings=B.setSite(settings,'https://www.example.com/watch',{autoplay:'allow'});
assert.equal(B.resolve(settings,'https://example.com/').autoplay,'default');
const sub=B.resolve(settings,'https://news.example.com/');
assert.equal(sub.autoplay,'default');
assert.equal(sub.inherited,true);
assert.equal(sub.savedHost,'example.com');
// The exact host wins over its parent, and clearing it falls back again.
settings=B.setSite(settings,'https://news.example.com/',{autoplay:'block'});
assert.equal(B.resolve(settings,'https://news.example.com/').autoplay,'block');
settings=B.setSite(settings,'https://news.example.com/',{autoplay:'default'});
assert.equal(B.resolve(settings,'https://news.example.com/').autoplay,'default');
assert.equal(B.resolve(settings,'https://news.example.com/').inherited,true);
// A bare suffix is never a saved host: co.uk choices do not leak by walking up.
assert.equal(B.resolve({allowCopy:false,sites:{'example.co.uk':{allowCopy:true}}},'https://news.example.co.uk/').allowCopy,true);
assert.equal(B.resolve({allowCopy:false,sites:{'example.co.uk':{allowCopy:true}}},'https://other.co.uk/').allowCopy,false);

// Copy per site: off for a site (saved, covers its subdomains), on again equals the default and leaves nothing saved;
// a private window reads the global switch only.
settings=B.setSite(null,'https://example.com/article',{allowCopy:false});
assert.deepEqual(settings.sites,{'example.com':{allowCopy:false}});
assert.equal(B.resolve(settings,'https://blog.example.com/').allowCopy,false);
assert.equal(B.resolve(settings,'https://blog.example.com/',{private:true}).allowCopy,true);
assert.equal(B.resolve(settings,'https://other.example.org/').allowCopy,true);
settings=B.setSite(settings,'https://example.com/',{allowCopy:true});
assert.deepEqual(settings.sites,{});
// Private windows still get the global autoplay choice (a browser preference),
// but no per-site allow can lift it there.
const priv=B.resolve({autoplay:'block',sites:{'example.com':{autoplay:'allow',allowCopy:true}}},
 'https://example.com/',{private:true});
assert.equal(priv.autoplay,'block');
assert.equal(priv.allowCopy,true);
assert.equal(B.resolve({allowCopy:false,sites:{'example.com':{allowCopy:true}}},'https://example.com/',{private:true}).allowCopy,false);

// Each choice inherits on its own: saving one for a subdomain keeps the other
// from the parent, and switching copy off there beats the parent's on.
settings=B.setSite(B.setGlobalCopy(null,false),'https://example.com/',{allowCopy:true,autoplay:'block'});
settings=B.setSite(settings,'https://news.example.com/',{autoplay:'allow'});
assert.equal(B.resolve(settings,'https://news.example.com/').allowCopy,true);
assert.equal(B.resolve(settings,'https://news.example.com/').autoplay,'default');
settings=B.setSite(settings,'https://news.example.com/',{allowCopy:false});
assert.equal(B.resolve(settings,'https://news.example.com/').allowCopy,false);
assert.equal(B.resolve(settings,'https://blog.example.com/').allowCopy,true);

// Web apps with right-click menus of their own (owner 2026-12-11): with the global switch on they are not
// forced (their menus and their own copy handling stay), a saved choice for the site wins, turning it on is
// saved and turning it back off leaves nothing; with the global switch off nothing is forced anyway.
for(const url of ['https://docs.google.com/document/d/1/edit','https://www.youtube.com/watch?v=1','https://m.youtube.com/',
 'https://www.figma.com/file/x','https://contoso.sharepoint.com/sites/a','https://www.google.com/maps/@24.7,46.6,12z',
 'https://maps.google.com/','https://www.notion.so/page','https://outlook.office.com/mail/']){
 const r=B.resolve(null,url);assert.equal(r.allowCopy,false,url+' keeps its own menus');assert.equal(r.ownMenus,true,url+' marked');
}
for(const url of ['https://www.google.com/search?q=maps','https://www.google.com/mapsx','https://notyoutube.com/',
 'https://example.com/','https://youtube.com.evil.example/']){
 const r=B.resolve(null,url);assert.equal(r.allowCopy,true,url+' is forced like any site');assert.equal(r.ownMenus,false,url);
}
assert.equal(B.ownMenuApp('https://docs.google.com/spreadsheets/d/1'),'docs.google.com');
assert.equal(B.ownMenuApp('file:///tmp/a.html'),'');
let apps=B.setSite(null,'https://www.youtube.com/watch',{allowCopy:true});
assert.deepEqual(apps.sites,{'youtube.com':{allowCopy:true}},'turning it on for an app is saved');
assert.equal(B.resolve(apps,'https://www.youtube.com/watch').allowCopy,true);assert.equal(B.resolve(apps,'https://www.youtube.com/').ownMenus,false);
apps=B.setSite(apps,'https://www.youtube.com/watch',{allowCopy:false});
assert.deepEqual(apps.sites,{},'off again equals the app default: nothing saved');
assert.deepEqual(B.setSite(null,'https://docs.google.com/document/d/1',{allowCopy:false}).sites,{},'off on an app is its default');
const appsOff=B.setGlobalCopy(null,false);
assert.equal(B.resolve(appsOff,'https://www.youtube.com/').ownMenus,false,'global off: nothing to explain');
assert.equal(B.resolve(appsOff,'https://www.youtube.com/').allowCopy,false);
// A private window reads no saved choice but still leaves the apps their menus.
assert.equal(B.resolve(apps,'https://docs.google.com/document/d/1',{private:true}).allowCopy,false);
// Shift+right-click always reaches the browser: the page layer stops the site's handlers for that press only.
{
 const pre=fs.readFileSync(path.join(__dirname,'..','electron/page-preload.js'),'utf8');
 assert.ok(/addEventListener\('contextmenu',event=>\{if\(event\.isTrusted&&event\.shiftKey\)event\.stopImmediatePropagation\(\)\},true\)/.test(pre),'Shift+right-click guard');
 const shift=pre.indexOf("event.isTrusted&&event.shiftKey"),copyBlock=pre.indexOf("if(pageBehavior.allowCopy===true)");
 assert.ok(shift>0&&shift<copyBlock,'Shift+right-click guard does not depend on the copy switch');
 const pan=require('./ui-source.js').partSource('app-panels.js');
 assert.ok(pan.includes("behavior.ownMenus")&&pan.includes("t('pageBehaviorOwnMenus')"),'the popover explains an app left with its menus');
}

// Invalid writes are refused whole, never half-saved.
assert.equal(B.setGlobal(null,'allow'),null);
assert.equal(B.setSite(null,'https://example.com/',{autoplay:'loud'}),null);
assert.equal(B.setSite(null,'https://example.com/',{allowCopy:'yes'}),null);
assert.equal(B.setSite(null,'about:blank',{allowCopy:true}),null);
const full={sites:{}};
for(let i=0;i<B.MAX_SITES;i++)full.sites['s'+i+'.example.com']={allowCopy:true};
assert.equal(B.setSite(full,'https://new.example.org/',{allowCopy:false}),null);
assert.ok(B.setSite(full,'https://s0.example.com/',{autoplay:'block'}));

// Wiring: the channel is declared everywhere a channel must be, saving goes
// through the store writer, and enforcement stays in the isolated preload
// (no main-world execution added for this feature).
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
assert.ok(read('electron/preload.js').includes("'page-behavior-set'"),'preload method');
assert.ok(read('electron/channel-policy.js').includes("'page-behavior-set':{private:'deny'"),'channel policy');
// The settings page reads site-permissions-reset's answer as true/false (kinan-experience.js): a private window's
// refusal must stay false, never a truthy [] that reports «saved» (hark/page-behavior had changed it by mistake).
assert.ok(read('electron/channel-policy.js').includes("'site-permissions-reset':{private:'deny',refuse:false,"),'site-permissions-reset refuses with false');
const contract=JSON.parse(read('scripts/contracts/private-channels.json'));
assert.deepEqual(contract['page-behavior-set'],{module:'main.js',writesProfile:true});
const main=read('electron/main.js');
assert.ok(main.includes("handle('page-behavior-set'"),'main handler');
assert.ok(main.includes("source:'page-behavior-set'"),'saved through the store writer');
const preload=read('electron/page-preload.js');
assert.ok(preload.includes("sendSync('kinan:page-behavior')"),'page layer asks main synchronously');
const block=preload.slice(preload.indexOf('// Page behavior enforcement'),preload.indexOf('// END page behavior'));
assert.ok(block.length>500,'page behavior block present');
assert.ok(!block.includes('executeInMainWorld'),'copy/autoplay enforcement never touches the page world');
assert.ok(!block.includes('innerHTML'),'no innerHTML in the page layer');
const panels=require('./ui-source.js').partSource('app-panels.js');
assert.ok(panels.includes('data-page-behavior-autoplay')&&panels.includes('data-page-behavior-copy'),'site-info controls');
const experience=read('ui/kinan-experience.js');
assert.ok(experience.includes('data-kx-autoplay-global'),'global setting in Settings');
assert.ok(experience.includes('data-kx-copy-global')&&experience.includes("api.pageBehaviorSet('global-copy'"),'global copy switch in Settings');
assert.ok(main.includes("kind==='global-copy'"),'main saves the global copy switch');
const i18n=read('ui/i18n.js');
for(const key of ['pageBehaviorTitle','pageBehaviorAutoplay','pageBehaviorAllowCopy','pageBehaviorNote','pageBehaviorGlobalAutoplay','pageBehaviorOwnMenus'])
 assert.ok(i18n.split('"'+key+'"').length>=3,key+' in both languages');
console.log('page-behavior-qa: ok');
