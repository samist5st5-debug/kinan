'use strict';
// Privacy / terms / licences as settings-style cards: one card per section, its sentences as points, nothing
// of the text lost or reworded (the points join back into the original), both languages. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const I=require('../ui/i18n.js'),kx=fs.readFileSync(path.join(__dirname,'..','ui/kinan-experience.js'),'utf8').replace(/\r\n/g,'\n');
const src=kx.match(/const legalPoints=(text=>[^;]+);/)[1],legalPoints=eval(src);
const legal=eval('('+kx.match(/const LEGAL=(\{[\s\S]*?\n \});/)[1]+')');
assert.deepEqual(Object.keys(legal),['privacy','terms','licenses']);
let cards=0;
for(const [page,x] of Object.entries(legal)){
 for(const lang of ['ar','en']){assert(I.translations[lang]['legalSummary_'+page],'summary '+page+' '+lang);assert(I.translations[lang][x.label])}
 for(const [id] of x.sections){cards++;
  for(const lang of ['ar','en']){
   const text=I.translations[lang][id],points=legalPoints(text);
   assert(I.translations[lang][id+'Title'],id+'Title '+lang);
   assert(points.length>=1,id+' '+lang);
   assert.equal(points.join(' ').replace(/\s+/g,' '),text.trim().replace(/\s+/g,' '),'no text lost: '+id+' '+lang);
  }
 }
}
assert.equal(cards,17,'every section has its card');
// Every outside service the code contacts on its own or for a feature is named in the policy, in both languages
// (video-skip.js, hark-panel.js, language-packs.js, widevine.js, the spellchecker set in main.js).
for(const [lang,names] of [['ar',['سبونسر بلوك','أربع خانات','هارك','موزيلا','قبل أن يسألك','الإملاء','وايدفاين']],['en',['SponsorBlock','first four characters','Hark','Mozilla','before it asks you','spelling dictionary','Widevine']]])
 for(const name of names)assert(I.translations[lang].privacyNetwork.includes(name),lang+' policy names '+name);
assert(I.translations.ar.legalDate.includes('١٥ ديسمبر ٢٠٢٦')&&I.translations.en.legalDate.includes('15 December 2026'),'the policy date');
assert(I.translations.ar.licenseComponents.includes('سبونسر بلوك')&&I.translations.ar.licenseComponents.includes('المشاع الإبداعي'),'SponsorBlock is credited (Arabic)');
assert(/SponsorBlock[^.]*CC BY-NC-SA 4\.0/.test(I.translations.en.licenseComponents),'SponsorBlock is credited with its license');
assert(/\['SponsorBlock[^']*CC BY-NC-SA 4\.0','https:\/\/sponsor\.ajay\.app'\]/.test(kx),'and linked');
assert(kx.includes("['licenseComponents',")&&kx.includes('MPL-2.0')&&kx.includes('GPL-3.0'),'bundled components and their licenses are named');
assert(legalPoints('Uses Node.js and Electron. Second.').length===2,'"Node.js" is not a sentence end');
assert(kx.includes("'<li>'+esc(x)+'</li>'"),'points are escaped');
assert(kx.includes('class="legal-switch" role="tablist"')&&kx.includes('aria-selected="'),'one switch between the three pages');
console.log('OK legal pages: header card, page switch, one card per section with its sentences as points, no text lost.');
