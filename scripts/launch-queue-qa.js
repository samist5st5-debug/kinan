'use strict';
// Run just the real second-instance wiring, without creating windows or reading user profiles.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../electron/main.js'),'utf8');
const before=source.indexOf('// A second launch'),after=source.indexOf('// Web addresses and files',before);
const handler=source.indexOf("app.on('second-instance'"),end=source.indexOf('let deferredSession=',handler);
const flush=source.indexOf('// Launches that arrived while starting'),mark=source.indexOf("startupTiming.mark('launches')",flush);
assert(before>=0&&after>before&&handler>after&&end>handler&&flush>end&&mark>flush);
assert(source.indexOf('profileReady=true')>handler&&source.indexOf('profileReady=true')<flush);
let fire,quits=0;
const calls=[],warnings=[];
const context=vm.createContext({
 app:{on(name,fn){assert.equal(name,'second-instance');fire=fn},quit(){quits++}},
 console:{warn(...args){warnings.push(args)}},
 require:require('node:module').createRequire(require.resolve('../electron/main.js')),
 handleSecondInstance(argv,data,cwd){
  calls.push([argv[0],data,cwd]);
  if(argv[0]==='entry3')throw Error('test failure');
 }
});
vm.runInContext(source.slice(before,after)+source.slice(handler,end),context);
fire({},['--kinan-quit']);assert.equal(quits,1);
for(let i=0;i<66;i++){
 if(i===1)vm.runInContext('profileReady=true',context);
 fire({},['entry'+i],'dir'+i,i);
}
assert.equal(calls.length,0);
assert.equal(warnings.length,1,'warn once on overflow');
vm.runInContext(source.slice(flush,mark),context);
assert.equal(warnings.length,2);
assert(!JSON.stringify(warnings).includes('test failure'),'avoid logging launch arguments from raw errors');
assert.deepEqual(calls,Array.from({length:64},(_,i)=>['entry'+i,i,'dir'+i]));
fire({},['now'],'here',true);
assert.deepEqual(calls.at(-1),['now',true,'here']);
assert.equal(calls.length,65);
console.log('PASS launch queue: quit, both startup phases, bounded FIFO, error isolation and immediate handoff');
