'use strict';
// Site text size (electron/site-styles.js textScale + defaultTextScale): a size of its own for a site beats the
// general size, 100 is an explicit choice of the site's own size, a switched-off rule blocks the general size,
// parent rules cover subdomains, and the general size survives every rule edit. Plus the wiring: one new channel,
// private windows isolated, the slider in «مظهر الموقع» and the general slider in Settings.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const S=require('../electron/site-styles.js');
const read=rel=>fs.readFileSync(path.join(__dirname,'..',rel),'utf8');

// Normalization: only 80..150 is a choice; the general size stores 100 as no choice.
assert.equal(S.normalizeTextScale(125),125);
assert.equal(S.normalizeTextScale('110'),110);
assert.equal(S.normalizeTextScale(79),0);
assert.equal(S.normalizeTextScale(151),0);
assert.equal(S.normalizeTextScale('junk'),0);
assert.equal(S.normalizeTextScale(null),0);
assert.equal(S.normalizeDefaultTextScale(100),0);
assert.equal(S.normalizeDefaultTextScale(90),90);
assert.equal(S.normalizeOptions({textScale:130}).textScale,130);
assert.equal(S.normalizeOptions({}).textScale,0);

// The sheet: text containers zoom in proportion, the target itself never does, 100 makes no rule.
const zoom=S.cssFromOptions('',{textScale:125});
assert.ok(zoom.includes(':is(body) :is(p,li,'),'text containers named');
assert.ok(zoom.includes('zoom: 1.25 !important'),'proportional zoom');
assert.ok(!zoom.startsWith('body,'),'the page box itself is not zoomed');
assert.equal(S.cssFromOptions('',{textScale:100}),'');
assert.ok(S.cssFromOptions('article',{textScale:80}).startsWith(':is(article) :is('),'element rule confines its own size');

// No rule: the general size alone makes a sheet; without it, nothing.
assert.equal(S.sheetFor(null,'https://example.com/'),null);
let styles=S.setDefaultTextScale(null,125);
assert.deepEqual(styles,{sites:{},defaultTextScale:125});
const general=S.sheetFor(styles,'https://www.example.com/a');
assert.equal(general.host,'example.com');
assert.ok(general.css.includes('zoom: 1.25'));
assert.equal(S.sheetFor(S.setDefaultTextScale(styles,100),'https://example.com/'),null,'general 100 is off');

// A site's own size beats the general size, and an explicit 100 beats it too.
let saved=S.saveRule(styles,{url:'https://example.com/',options:{textScale:90}});
assert.ok(saved.ok);
assert.ok(S.sheetFor(saved.styles,'https://example.com/').css.includes('zoom: 0.9'));
assert.ok(!S.sheetFor(saved.styles,'https://example.com/').css.includes('1.25'));
saved=S.saveRule(styles,{url:'https://example.com/',options:{textScale:100}});
assert.equal(S.sheetFor(saved.styles,'https://example.com/'),null,'own 100 blocks the general size');

// A switched-off rule is the site's choice: the general size does not slip back in.
saved=S.saveRule(styles,{url:'https://example.com/',options:{fontSize:20}});
assert.ok(S.sheetFor(saved.styles,'https://example.com/').css.includes('zoom: 1.25'),'general size joins another rule');
assert.equal(S.sheetFor(S.setEnabled(saved.styles,'example.com',false),'https://example.com/'),null);

// An element rule does not confine the general size to that element.
saved=S.saveRule(styles,{url:'https://example.com/',selector:'article',options:{fontSize:20}});
const mixed=S.sheetFor(saved.styles,'https://example.com/').css;
assert.ok(mixed.includes('font-size: 20px')&&mixed.includes(':is(body) :is(p,li,'),'general size stays whole-page');

// Parent rule with subdomains covers the child, as every other option does.
saved=S.saveRule(null,{url:'https://example.com/',options:{textScale:130},subdomains:true});
assert.ok(S.sheetFor(saved.styles,'https://news.example.com/x').css.includes('zoom: 1.3'));
saved=S.saveRule(null,{url:'https://example.com/',options:{textScale:130}});
assert.equal(S.sheetFor(saved.styles,'https://news.example.com/x'),null,'no subdomains, no inheritance');

// The general size survives saving, removing, switching and deleting every rule.
styles=S.setDefaultTextScale(null,115);
saved=S.saveRule(styles,{url:'https://example.com/',options:{textScale:140}});
assert.equal(saved.styles.defaultTextScale,115);
assert.equal(S.removeRule(saved.styles,'example.com').defaultTextScale,115);
assert.equal(S.setEnabled(saved.styles,'example.com',false).defaultTextScale,115);
assert.deepEqual(S.removeAll(saved.styles),{sites:{},defaultTextScale:115});

// Export carries it; import restores it only when the file has one.
const exported=S.exportStyles(saved.styles);
assert.equal(exported.defaultTextScale,115);
const restored=S.importStyles(null,JSON.stringify(exported));
assert.ok(restored.ok);
assert.equal(restored.styles.defaultTextScale,115);
const plain=S.importStyles(styles,JSON.stringify({format:S.FORMAT,version:S.VERSION,sites:{}}));
assert.ok(plain.ok);
assert.equal(plain.styles.defaultTextScale,115,'a file without a general size leaves it alone');

// A rule that is only a text size is a real rule, and junk scales are dropped on read.
assert.ok(S.saveRule(null,{url:'https://example.com/',options:{textScale:105}}).ok);
const cleaned=S.normalizeStyles({defaultTextScale:999,sites:{'example.com':{options:{textScale:999}}}});
assert.equal(cleaned.defaultTextScale,undefined);
assert.equal(cleaned.sites['example.com'],undefined,'a rule left with nothing is dropped');

// Wiring: preload, channel policy, contract, handler.
assert.ok(read('electron/preload.js').includes("'site-text-scale-set'"),'preload method');
assert.ok(read('electron/channel-policy.js').includes("'site-text-scale-set':{private:'custom'"),'private windows refused');
const contract=JSON.parse(read('scripts/contracts/private-channels.json'));
assert.deepEqual(contract['site-text-scale-set'],{module:'site-style-ipc.js',writesProfile:true});
const ipc=read('electron/site-style-ipc.js');
assert.ok(ipc.includes("handle('site-text-scale-set'"),'ipc handler');
assert.ok(ipc.includes('textScaleDefault'),'state reports the general size');
assert.ok(ipc.includes('inherited'),'state reports the applied parent rule');

// The slider in «مظهر الموقع», the general slider in Settings, the editor choice, no innerHTML in the window.
const dark=read('ui/site-dark.js');
assert.ok(dark.includes('data-site-text-slider')&&dark.includes('data-site-text-auto'),'popover slider and way back');
assert.ok(dark.includes("icon('text-tool')"),'existing icon, no new one');
assert.ok(!dark.includes('innerHTML =')&&!dark.includes('innerHTML='),'no innerHTML in the window');
const experience=read('ui/kinan-experience.js');
assert.ok(experience.includes('siteTextSizeSettings')&&experience.includes('data-kx-site-text-size')||experience.includes('kxSiteTextSizeBody'),'settings card');
assert.ok(read('ui/site-styles.js').includes("selectField('textScale','siteTextSize',TEXT_SCALES)"),'editor choice');
assert.ok(read('scripts/qa.js').includes('text-size-qa.js'),'registered in qa.js');

// i18n: both languages carry every key, and the catalogues stay in step.
const I=require('../ui/i18n.js');
for(const key of ['siteTextSize','siteTextSizeTitle','kxSub_siteTextSizeTitle','siteTextSizeNote','siteTextSizeOwnChoice','siteTextSizeFollow','siteTextSizeFailed']){
 assert.ok(I.translations.ar[key],key+' ar');
 assert.ok(I.translations.en[key],key+' en');
}
assert.deepEqual(Object.keys(I.translations.ar).sort(),Object.keys(I.translations.en).sort(),'i18n parity');
console.log('text-size-qa: ok');
