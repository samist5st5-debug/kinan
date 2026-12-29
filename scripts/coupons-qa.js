'use strict';
/* Coupons QA (electron/coupons.js): pure logic, a simulated checkout page (the trial must keep the best code,
   restore the field when none works, and never touch the order button), and the IPC surface with a signed
   list update. Node only; no network, no Electron. */
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const coupons=require('../electron/coupons.js');
const {signManifest}=require('../electron/update-manifest.js');

// Pure logic.
assert.equal(coupons.checkoutUrl('https://shop.example/checkout'),true);
assert.equal(coupons.checkoutUrl('https://shop.example/cart?x=1'),true);
assert.equal(coupons.checkoutUrl('https://shop.example/product/123'),false);
assert.equal(coupons.checkoutUrl('https://shop.example/checkoutique'),false);
assert.equal(coupons.parseMoney('المجموع ١٬٢٣٤٫٥٠ ر.س'),1234.5);
assert.equal(coupons.parseMoney('Total: $1,299.99'),1299.99);
assert.equal(coupons.parseMoney('no amount'),null);
assert.deepEqual(coupons.bestTrial(500,[{code:'A',total:500},{code:'B',total:450},{code:'C',total:460}]),
 {code:'B',total:450,saving:50});
assert.equal(coupons.bestTrial(500,[{code:'A',total:500},{code:'B',total:null}]),null);
const bundled=coupons.effectiveList(coupons.normalize(null));
assert.ok(bundled.version>=1&&bundled.generic.length>0,'bundled list ships');
const noon=coupons.codesForHost(bundled,'www.noon.com');
assert.equal(noon[0],'WELCOME10','no source and no store entry: the generic candidates, last resort');
const sourcedFirst=coupons.codesForHost(bundled,'www.noon.com',['NA40','na40','CZ620']);
assert.deepEqual(sourcedFirst,['NA40','CZ620'],'codes the coupon sites publish come first, de-duplicated without case, and the generic guesses are not added');
assert.ok(noon.length<=coupons.MAX_CODES,'one run is capped');
assert.equal(coupons.normalizeList({version:'x'}),null,'a malformed list is refused');
assert.equal(coupons.normalizeList({version:2,generic:['ok10','bad code!','<script>'],stores:{'bad host':['A1']}}).generic.length,1);
assert.equal(coupons.siteDisabled({disabledSites:['example.com']},'shop.example.com'),true);
assert.equal(coupons.siteDisabled({disabledSites:['example.com']},'other.example'),false);

// A simulated checkout page. The total line, a subtotal and a shipping line that must never be read as the
// total, a coupon field with its apply button, a remove button that appears once a discount lands, and an
// order button that must never be clicked.
function fakeCheckout(){
 const state={total:499,orderClicked:false,applied:''};
 class El{
  constructor(tag,text='',props={}){
   this.tagName=tag.toUpperCase();this.innerText=text;this.textContent=text;this.value=props.value||'';
   this.type=props.type||'';this.name=props.name||'';this.id=props.id||'';this.placeholder=props.placeholder||'';
   this.className=props.className||'';this.disabled=false;this.readOnly=false;this.children=[];
   this.attrs=props.attrs||{};this.form=props.form||null;this.onClick=props.onClick||null;this.hidden=!!props.hidden;
  }
  getAttribute(name){return this.attrs[name]??null}
  getClientRects(){return this.hidden?[]:[{}]}
  closest(selector){return selector==='form'?this.form:null}
  dispatchEvent(){return true}
  click(){if(this.onClick)this.onClick()}
 }
 const form=new El('form');
 const field=new El('input','',{type:'text',name:'coupon_code',placeholder:'كوبون الخصم',form});
 const totalEl=new El('div','المجموع الكلي 499 ر.س');
 const subtotalEl=new El('div','المجموع الفرعي 520 ر.س');
 const shippingEl=new El('div','الشحن 25 ر.س');
 const discounts={WELCOME10:474,SAVE15:424};
 const removeBtn=new El('button','إزالة الكوبون',{hidden:true,onClick:()=>{
  state.total=499;state.applied='';field.value='';removeBtn.hidden=true;
  totalEl.innerText='المجموع الكلي 499 ر.س';totalEl.textContent=totalEl.innerText;
 }});
 const applyBtn=new El('button','تطبيق',{form,onClick:()=>{
  const code=String(field.value||'').trim().toUpperCase();
  state.applied=discounts[code]?code:'';
  state.total=discounts[code]||499;
  removeBtn.hidden=!state.applied;
  totalEl.innerText='المجموع الكلي '+state.total+' ر.س';totalEl.textContent=totalEl.innerText;
 }});
 const orderBtn=new El('button','إتمام الشراء',{onClick:()=>{state.orderClicked=true}});
 form.querySelectorAll=()=>[applyBtn,orderBtn];
 const bySelector=selector=>{
  if(selector==='input')return[field];
  if(selector.startsWith('button, input'))return[applyBtn,orderBtn];
  if(selector==='button, a')return[applyBtn,orderBtn,removeBtn];
  if(selector.includes('cc-'))return[];
  return[subtotalEl,shippingEl,totalEl];
 };
 global.document={querySelectorAll:bySelector};
 global.window={getComputedStyle:()=>({display:'block',visibility:'visible'}),HTMLInputElement:undefined};
 global.Event=class Event{constructor(type,init){this.type=type;Object.assign(this,init)}};
 return{state,field,totalEl,applyBtn,orderBtn};
}
(async()=>{
 const page=fakeCheckout();
 const probe=eval(coupons.PROBE);
 assert.equal(probe.checkout,true,'coupon field plus total reads as checkout');
 assert.equal(probe.total,499,'the grand total wins over subtotal and shipping');
 assert.equal(probe.currency,'SAR');
 const result=await coupons.couponsPageTry(coupons.couponsPageTools,['NOPE1','WELCOME10','SAVE15','BAD2']);
 assert.equal(result.ok,true);
 assert.equal(result.original,499);
 assert.deepEqual(result.best,{code:'SAVE15',total:424,saving:75},'the best code is kept');
 assert.equal(page.field.value,'SAVE15','the best code stays in the field');
 assert.equal(page.state.total,424);
 assert.equal(page.state.orderClicked,false,'the order button is never clicked');

 const page2=fakeCheckout();
 const none=await coupons.couponsPageTry(coupons.couponsPageTools,['NOPE1','BAD2']);
 assert.equal(none.ok,true);
 assert.equal(none.best,null,'no working code keeps nothing');
 assert.equal(none.restored,true,'the total is restored');
 assert.equal(page2.field.value,'','the field is restored empty');
 assert.equal(page2.state.total,499);
 assert.equal(page2.state.orderClicked,false);

 const page3=fakeCheckout();
 page3.field.value='MYOWN10';
 const kept=await coupons.couponsPageTry(coupons.couponsPageTools,['SAVE15']);
 assert.equal(kept.ok,false);
 assert.equal(kept.error,'already-applied','a person\'s own coupon is never removed to test others');
 assert.equal(page3.field.value,'MYOWN10');

 // IPC surface: state, probe, try, per-site disable, and the signed list update.
 const page4=fakeCheckout();
 const wc={isDestroyed:()=>false,executeJavaScriptInIsolatedWorld:async(_world,scripts)=>eval(scripts[0].code)};
 // The page's contents sit where the main process keeps them (tab.view.webContents, read by page-state.js liveContents).
 const profile={tabs:[{id:1,url:'https://noon.com/checkout',view:{webContents:wc}}],activeId:1,private:false};
 let store={};
 const storeWriter={update:({apply})=>{
  const draft=JSON.parse(JSON.stringify(store));
  if(apply(draft)===false)return{ok:false,error:'unchanged'};
  store=draft;return{ok:true};
 }};
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const keyFile=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'kinan-coupons-')),'key.pem');
 fs.writeFileSync(keyFile,publicKey.export({type:'spki',format:'pem'}));
 const newList=JSON.stringify({version:99,updatedAt:'2026-12-12',generic:['NEW99'],stores:{'noon.com':['SAVE15']}});
 const signature=signManifest(Buffer.from(newList),privateKey);
 const fetchStub=async url=>url.endsWith('.sig')
  ?{ok:true,text:async()=>signature}
  :{ok:true,arrayBuffer:async()=>Buffer.from(newList)};
 const channels={};
 coupons.registerCouponsIpc({handle:(name,fn)=>{channels[name]=fn},getStore:()=>store,storeWriter,
  fetch:fetchStub,publicKeyFile:keyFile,getFeedUrl:()=>'https://updates.example/latest.json',
  // The coupon sites' codes (coupon-sources.js; its own check is check:coupon-sources): noon's published SAVE15. The
  // generic guesses are no longer tried for a store the sources or the list know (owner 2026-12-12).
  sources:{stale:()=>false,refresh:async()=>null,meta:()=>({sources:[]}),codesFor:()=>[{code:'SAVE15',rank:3,sources:['ahlacode']}]}});
 assert.deepEqual(Object.keys(channels).sort(),
  ['coupons-probe','coupons-settings','coupons-state','coupons-try','coupons-update']);
 const before=channels['coupons-state'](profile);
 assert.equal(before.enabled,true);
 assert.equal(before.canUpdate,true);
 const probed=await channels['coupons-probe'](profile);
 assert.equal(probed.checkout,true);
 assert.equal(probed.host,'noon.com');
 const tried=await channels['coupons-try'](profile);
 assert.equal(tried.ok,true);
 assert.equal(tried.best.code,'SAVE15');
 assert.deepEqual(tried.best.sources,['ahlacode'],'the winning code names the coupon site that published it');
 assert.equal(page4.state.orderClicked,false);
 const disabled=channels['coupons-settings'](profile,{disableSite:'noon.com'});
 assert.equal(disabled.ok,true);
 const probedOff=await channels['coupons-probe'](profile);
 assert.equal(probedOff.checkout,false,'a disabled site shows no bar');
 assert.equal((await channels['coupons-try'](profile)).error,'site-disabled');
 channels['coupons-settings'](profile,{enableSite:'noon.com'});
 const updated=await channels['coupons-update'](profile);
 assert.equal(updated.ok,true);
 assert.equal(updated.updated,true,'a signed newer list replaces the bundled one');
 assert.equal(channels['coupons-state'](profile).list.version,99);
 const again=await channels['coupons-update'](profile);
 assert.equal(again.updated,false,'the same list is not applied twice');
 const privateState=channels['coupons-state']({...profile,private:true});
 assert.deepEqual(privateState.disabledSites,[],'a private window never sees the saved disable list');
 console.log('coupons-qa: PASS');
})().catch(error=>{console.error(error);process.exit(1)});
