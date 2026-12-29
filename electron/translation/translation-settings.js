'use strict';
// Settings › Language and translation, the part main reads (store.translation):
//   target     the language pages are translated into; '' follows the interface language
//   always     languages translated as soon as a page in them loads (when a model for them is on the device)
//   never      languages the translation offer never comes up for
//   google     Google Translate in a new tab for a language with no model on the device; off = never, anywhere
//   selection  "Translate selection" in the page menu
// Sites the offer never comes up for stay in store.translateHintNever (translate-hint.js).
const GOOGLE=require('../page-translate.js');
const LIST_MAX=200;
const safeLang=lang=>/^[a-z]{2,3}$/.test(String(lang||''));
const langList=list=>[...new Set((Array.isArray(list)?list:[]).map(x=>String(x||'').toLowerCase().trim()).filter(safeLang))].slice(0,LIST_MAX);

function normalizeTranslation(value){
 const v=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
 const target=String(v.target||'').toLowerCase();
 const always=langList(v.always),never=langList(v.never).filter(lang=>!always.includes(lang));
 return {target:safeLang(target)?target:'',always,never,google:v.google!==false,selection:v.selection!==false};
}

// patchTranslation(current,patch): the settings after one change from the Settings page. A language added to one list
// leaves the other, so a language is never both always and never translated.
function patchTranslation(current,patch){
 const now=normalizeTranslation(current),p=patch&&typeof patch==='object'&&!Array.isArray(patch)?patch:{};
 const next={...now};
 if('target' in p)next.target=p.target;
 if('google' in p)next.google=p.google!==false;
 if('selection' in p)next.selection=p.selection!==false;
 if(Array.isArray(p.always)){next.always=langList(p.always);next.never=now.never.filter(lang=>!next.always.includes(lang))}
 if(Array.isArray(p.never)){next.never=langList(p.never);next.always=next.always.filter(lang=>!next.never.includes(lang))}
 return normalizeTranslation(next);
}

// targetOf(settings,uiLanguage): the language to translate into.
const targetOf=(settings,ui)=>normalizeTranslation(settings).target||(ui==='en'?'en':'ar');

// googleTranslate(getSettings): Google Translate addresses, or '' for every one of them while the user has it off, so
// no path (page, selection, the offers after a local failure) can open Google behind the setting.
function googleTranslate(getSettings){
 const allowed=()=>{try{return normalizeTranslation(getSettings()).google}catch{return false}};
 return {allowed,pageUrl:(url,lang)=>allowed()?GOOGLE.pageUrl(url,lang):'',textUrl:(text,lang)=>allowed()?GOOGLE.textUrl(text,lang):''};
}

module.exports={normalizeTranslation,patchTranslation,targetOf,googleTranslate};
