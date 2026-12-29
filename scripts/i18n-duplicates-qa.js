'use strict';
// i18n.js: every key is defined once per language. The file is two tables followed by Object.assign blocks, and the
// last definition wins, so a second copy of a key leaves an earlier one dead (editing it changes nothing on screen).
// Empty blocks are refused too. Each block is recorded as the file runs, so keys inside the tables and the blocks count.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync(path.join(__dirname,'..','ui','i18n.js'),'utf8').replace(/\r\n/g,'\n');
const first=src.indexOf("for(const l of ['ar','en'])Object.assign");
assert(first>0,'i18n.js has its Object.assign blocks');
const ctx={window:{},console};ctx.self=ctx.window;
vm.createContext(ctx);
vm.runInContext("var __log=[];var __orig=Object.assign;Object.assign=function(t,...s){if(t&&t.__lang)__log.push({lang:t.__lang,keys:Object.keys(s[0]||{})});return __orig(t,...s)};",ctx);
const marker="Object.defineProperty(translations.ar,'__lang',{value:'ar'});Object.defineProperty(translations.en,'__lang',{value:'en'});__base={ar:Object.keys(translations.ar),en:Object.keys(translations.en)};";
vm.runInContext('var __base;'+src.slice(0,first)+marker+src.slice(first),ctx);
const problems=[];
for(const lang of ['ar','en']){
 const seen=new Set(ctx.__base[lang]);
 const blocks=ctx.__log.filter(entry=>entry.lang===lang);
 assert(blocks.length>0,lang+': blocks recorded');
 blocks.forEach((entry,i)=>{
  if(!entry.keys.length)problems.push(lang+': empty Object.assign block #'+(i+1));
  for(const key of entry.keys){if(seen.has(key))problems.push(lang+': '+key+' is defined more than once');seen.add(key)}
 });
}
assert.deepEqual(problems,[],'i18n.js keys defined once:\n'+problems.join('\n'));
console.log('PASS i18n keys: every key defined once per language, no empty block.');