'use strict';
// Audit 2026-12-06: a tab showing KINAN's Home was titled «New tab» (ui/app.js displayTab mapped the Home title
// «الرئيسية» to newTab). Home is «الرئيسية» / "Home"; an old new-tab title stays «New tab»; a real web page keeps its
// own title even when that title is «الرئيسية». Run: node scripts/home-tab-title-qa.js
const assert=require('node:assert/strict'),vm=require('node:vm');
const {appSource}=require('./ui-source.js');
const I18N=require('../ui/i18n.js');
const src=appSource();
const grab=name=>{const i=src.indexOf('function '+name+'(');assert.ok(i>=0,name);let d=0,j=src.indexOf('{',i);for(;j<src.length;j++){if(src[j]==='{')d++;else if(src[j]==='}'&&!--d)break}return src.slice(i,j+1)};
for(const locale of ['ar','en']){
 const ctx={t:k=>I18N.t(locale,k)};vm.createContext(ctx);
 vm.runInContext(grab('localText')+'\n'+grab('displayTab'),ctx);
 const show=tab=>ctx.displayTab(tab);
 const home=I18N.t(locale,'home'),newTab=I18N.t(locale,'newTab');
 assert.equal(show({url:'kinan://home',title:'الرئيسية'}),home,locale+': Home tab');
 assert.equal(show({url:'',title:'الرئيسية'}),home,locale+': Home title before the address is known is Home, not New tab');
 assert.equal(show({url:'about:blank',title:'Home'}),home,locale+': English Home title too');
 assert.equal(show({url:'',title:'علامة تبويب جديدة'}),newTab,locale+': an old new-tab title stays New tab');
 assert.equal(show({url:'https://news.example.sa/',title:'الرئيسية'}),'الرئيسية',locale+': a web site titled «الرئيسية» keeps its own title');
}
console.log('PASS home tab title: Home shows «الرئيسية» / "Home", never «New tab»; web pages keep their titles.');
