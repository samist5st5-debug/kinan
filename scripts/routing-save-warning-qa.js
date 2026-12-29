'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createLinkRouting}=require('../electron/link-routing');
const {createPageActions}=require('../electron/page-actions');

for(const [code,expected] of [['EACCES','EACCES'],['PRIVATE_UNKNOWN','UNKNOWN']]){
 test('Link routing and page save warnings keep only '+expected,async context=>{
  const url='https://fixture.invalid/private',calls=[],warnings=[],tab={accountId:'fixture'};
  const page={tabs:[tab],win:{isDestroyed:()=>false,webContents:{send:(...args)=>calls.push(args)}}};
  const fail=()=>{throw Object.assign(Error('C:/private/fixture '+url),{code})};
  context.mock.method(console,'warn',(...args)=>warnings.push(args));
  const route=createLinkRouting({
   getStore:()=>({get accountRoutes(){return fail()}}),
   attachView:(p,t,address)=>{
    assert.equal(p,page);
    assert.equal(t,tab);
    assert.equal(address,url);
    calls.push('attach');
   },
   showTab:()=>calls.push('show')
  });
  await route.routeAndAttach(page,tab,url);
  assert.deepEqual(tab,{accountId:'fixture'});
  const actions=createPageActions({getStore:()=>({})});
  const wc={isDestroyed:()=>false,executeJavaScript:fail};
  assert.equal(await actions.recoverForcedDownload(page,wc,'blob:'+url),false);
  assert.deepEqual(calls,['attach','show',['kinan:media-save-error']]);
  assert.deepEqual(warnings,[
   ['Choosing an account for a link failed:',expected],
   ['Save from page failed:',expected]
  ]);
 });
}
