'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const file = 'electron/context-menus.js'
const before = require('node:child_process').execFileSync('git',['show','53e3ef99:'+file],{encoding:'utf8'})
const after = require('node:fs').readFileSync(file,'utf8')
const original = [...before.matchAll(/const addSep=(.*);/g)]
assert.equal(original.length,2)
const shared = vm.runInNewContext('('+after.match(/function addMenuSeparator\(items\).*/)[0]+')')
const sep = {type:'separator'}
const cases = [[],[null],[undefined],[false],[0],['separator'],[{type:null}],[{type:'Separator'}],[sep],[sep,sep],[sep,{label:'A'},{label:'B'}],[{label:'A'},sep],null,undefined,0,false,'x',{},Object.freeze([1])]
function run(call,input) {
  const items = Array.isArray(input) && !Object.isFrozen(input) ? input.slice() : input
  let result
  try { result = String(call(items)) } catch (e) { result = e.name }
  return [result,JSON.stringify(items)]
}
for (const [,code] of original) {
  const old = vm.runInNewContext('items=>('+code+')()')
  for (const input of cases) assert.deepEqual(run(shared,input),run(old,input))
}
const a = [1], b = [2]
shared(a)
shared(b)
shared(a)
assert.equal(JSON.stringify([a,b]),JSON.stringify([[1,sep],[2,sep]]))
assert.notEqual(a[1],b[1])
console.log('PASS 2 x '+cases.length+' separator comparisons and interleaved arrays')
