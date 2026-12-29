'use strict';
/* Settings › Startup: «صفحة بحث جوجل» opens the chosen search engine's page (electron/floating/floating-search.js searchHome),
   so its label names that engine: «صفحة بحث بينج» after picking Bing (owner 2026-12-12). */
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const {ENGINES}=require('../electron/floating/floating-search.js');
const i18n=require('../ui/i18n.js');
const src=fs.readFileSync(path.join(root,'ui/kinan-experience.js'),'utf8');
assert.match(src,/label==='kxGoogleHome'\?engineHomeLabel\(b\.searchEngine\):tr\(label\)/,'Startup options name the chosen engine');
const fn=/function engineHomeLabel\(engine\)\{[\s\S]*?\n  return [^\n]*\}/.exec(src);assert.ok(fn,'engineHomeLabel');
for(const lang of ['ar','en']){const t=i18n.translations[lang];const tr=k=>t[k];
  const label=new Function('tr',fn[0]+';return engineHomeLabel')(tr);
  for(const id of Object.keys(ENGINES)){const name=t['kxEngineName_'+id];assert.ok(name,lang+' name for '+id);
    const text=label(id);assert.ok(text.includes(name)&&!text.includes('{0}'),lang+' '+id+': '+text);
    if(lang==='ar')assert.doesNotMatch(text,/[A-Za-z]/,'Arabic label has no Latin letters: '+text);}
  assert.equal(label('nonsense'),label('google'),'unknown engine reads as Google, as searchEngine() does');}
assert.equal(i18n.translations.ar.kxEngineName_bing,'بينج');
console.log('startup-engine-label-qa: PASS (new tab and startup name the chosen engine, ar+en, every engine)');
