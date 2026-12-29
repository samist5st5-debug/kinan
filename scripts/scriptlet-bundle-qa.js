'use strict';
// Scriptlets that each declare the same helpers (class JSONPath, function safeSelf) must all run, and a later
// scriptlet's helpers must not replace the ones an earlier scriptlet already uses (that recursion left YouTube blank).
const assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path');
const {bundleScriptlets}=require('../electron/adblock/scriptlet-bundle.js');
const {createFilterEngine}=require('../electron/adblock/adblock-engine.js');
const helper="class JSONPath{static create(){return 1}};function safeSelf(){if(safeSelf.safe)return safeSelf.safe;safeSelf.safe={fetch:globalThis.fetch};return safeSelf.safe}";
const patch=n=>helper+";(function(){const s=safeSelf();const original=s.fetch;globalThis.fetch=function(...a){globalThis.calls.push("+n+");return original.apply(this,a)};JSONPath.create();globalThis.ran.push("+n+")})()";
const ctx={ran:[],calls:[],fetch(){return 'native'}};ctx.globalThis=ctx;vm.createContext(ctx);
const bundle=bundleScriptlets([patch(1),patch(2),'this is not javascript (',patch(3)]);
vm.runInContext(bundle,ctx);
assert.deepEqual(ctx.ran,[1,2,3],'every scriptlet runs despite duplicate helpers and a broken one');
assert.equal(ctx.fetch(),'native');assert.deepEqual(ctx.calls,[3,2,1],'patches chain once, without recursion');
assert.equal(bundleScriptlets([]),'');assert.equal(bundleScriptlets(null),'');
(async()=>{
 const engine=createFilterEngine({directory:'',bundled:path.join(__dirname,'../assets/adblock')});await engine.initialize();
 const yt=engine.scripts('https://www.youtube.com/watch?v=x');assert(yt.length>5);
 const all=bundleScriptlets(yt);new vm.Script(all);assert.equal((all.match(/try\{\(function\(\)\{/g)||[]).length,yt.length,'every bundled YouTube scriptlet is kept');
 console.log('PASS scriptlet bundle: one script, each scriptlet in its own scope, duplicate helpers and bad scriptlets isolated, all '+yt.length+' YouTube scriptlets kept.');
})().catch(e=>{console.error(e);process.exit(1)});
