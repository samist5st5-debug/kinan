'use strict';
const assert=require('node:assert/strict');
const toolbar=require('./ui-source.js').partSource('app-toolbar.js'),events=require('./ui-source.js').partSource('app-events.js'),panels=require('./ui-source.js').partSource('app-panels.js');
const match=toolbar.match(/function navigateHomeSearch\(raw\)\{[\s\S]*?\n\}/);
assert(match,'Home search navigation helper is present');
assert(events.includes("$('quickSearch').onsubmit=e=>{e.preventDefault();closeHomeSuggest();void navigateHomeSearch($('query').value)}"),'form submit uses the Home search helper');
assert(panels.includes("void navigateHomeSearch(s.kind==='search'?s.query:s.url)"),'keyboard and pointer suggestion selections use the Home search helper');
async function run(){
 let input={value:'  blue bird  '},called,notices=0;
 const makeNavigate=api=>new Function('$','api','notice','browser',match[0]+';return navigateHomeSearch;')(()=>input,api,()=>notices++,{activeId:7});
 const navigate=makeNavigate({navigate:async(id,value)=>{called=[id,value];return true}});
 assert.equal(await navigate(' blue bird '),true);assert.deepEqual(called,[7,'blue bird']);assert.equal(input.value,'','accepted search clears the field');assert.equal(notices,0);
 input.value=' keep this query ';
 const rejected=makeNavigate({navigate:async()=>{throw Error('rejected')}});
 assert.equal(await rejected(input.value),false);assert.equal(input.value,' keep this query ','rejected request preserves the field');assert.equal(notices,1);
 const refused=makeNavigate({navigate:async()=>false});
 assert.equal(await refused(input.value),false);assert.equal(input.value,' keep this query ','rejected target preserves the field');assert.equal(notices,2);
 console.log('OK Home search: submit and suggestions share success-only clearing; failed navigation preserves the query.');
}
run().catch(error=>{console.error(error);process.exitCode=1});
