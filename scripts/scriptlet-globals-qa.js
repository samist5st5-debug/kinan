'use strict';
// The scriptlet bundle shares one helper cache (scriptletGlobals -> safeSelf) across all scriptlets, as uBlock does.
// Without it each scriptlet captured JSON.parse/JSON.stringify already wrapped by the scriptlets before it, and with the
// current uBlock YouTube rules (json-prune on JSON.parse, trusted-edit-inbound-object on JSON.stringify) one
// JSON.stringify call cost hundreds of native calls: the YouTube watch page spent 15-25 s in script.
const assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path'),fs=require('node:fs');
const {FiltersEngine}=require('@ghostery/adblocker');
const {bundleScriptlets}=require('../electron/adblock/scriptlet-bundle.js');
const resources=fs.readFileSync(path.join(__dirname,'../assets/adblock/ubo-resources.json'),'utf8');
const prune=['playerResponse.adPlacements playerResponse.playerAds','entries.[-].command.reelWatchEndpoint.adClientParams.isAd','adPlacements adSlots'];
const edits=Array.from({length:9},(_,i)=>'%5B%3F..playbackContext.contentPlaybackContext%5D%5B%3F!.k'+i+'%5D..client%5B%3F.clientName%3D%3D%22WEB%22%5D%2B%3D%7B%22clientScreen%22%3A%22CHANNEL%22%7D');
const filters=[...prune.map(p=>'example.com##+js(json-prune, '+p.replace(/ /g,'%20')+')'),...edits.map(e=>'example.com##+js(trusted-edit-inbound-object, JSON.stringify, 0, '+e+')')].join('\n');
const engine=FiltersEngine.parse(filters,{loadCosmeticFilters:true,loadNetworkFilters:false,enableHtmlFiltering:false});
engine.updateResources(resources,'qa');
const {scripts=[]}=engine.getCosmeticsFilters({url:'https://example.com/',hostname:'example.com',domain:'example.com',getBaseRules:false,getInjectionRules:true,getExtendedRules:false,getRulesFromDOM:false,getRulesFromHostname:true});
assert(scripts.length>=10,'the test rules produce scriptlets ('+scripts.length+')');
function run(bundle){
 const ctx=vm.createContext({console:{log(){},error(){}}});vm.runInContext('globalThis.self=globalThis;globalThis.window=globalThis;globalThis.location={href:"https://example.com/",hostname:"example.com"};globalThis.document={currentScript:null,location:globalThis.location};class R{};globalThis.Request=R;globalThis.XMLHttpRequest=class extends R{};globalThis.EventTarget=class{addEventListener(){}};globalThis.fetch=function fetch(){};',ctx);
 // Count calls of the native JSON.stringify/parse that the page started with.
 vm.runInContext('globalThis.__n={s:0,p:0};{const s=JSON.stringify,p=JSON.parse;JSON.stringify=function stringify(...a){__n.s++;return s.apply(JSON,a)};JSON.parse=function parse(...a){__n.p++;return p.apply(JSON,a)}}',ctx);
 vm.runInContext(bundle,ctx);
 vm.runInContext('__n.s=0;__n.p=0;globalThis.__out=JSON.stringify({context:{client:{clientName:"WEB"}},playbackContext:{contentPlaybackContext:{}}});',ctx);
 return {calls:ctx.__n.s+ctx.__n.p,out:ctx.__out};
}
// Old bundling: every scriptlet in its own scope with its own helper cache.
const old='(function(){'+scripts.map(c=>'try{(function(){'+c+'\n})()}catch(e){}').join('\n')+'\n})();';
const before=run(old),after=run(bundleScriptlets(scripts));
assert.equal(after.out,before.out,'the same output either way');
assert(after.calls<=40,'one JSON.stringify costs a few native calls, got '+after.calls);
assert((bundleScriptlets(scripts).match(/var scriptletGlobals/g)||[]).length===1,'one shared scriptletGlobals');
console.log('PASS scriptlet globals: one JSON.stringify through '+scripts.length+' scriptlets costs '+after.calls+' native JSON calls (was '+before.calls+').');
