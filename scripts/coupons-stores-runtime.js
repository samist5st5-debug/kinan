'use strict';
/* Coupons on the owner's three stores (owner 2026-12-12): Amazon said «لم أجد حقل كوبون», AliExpress and noon showed
   nothing. Real Electron pages built like those checkouts: the probe must find each coupon field (by its label and the
   words around it, not only its own attributes), never a postal or verification code field, read the total, and pick up
   the codes the store lists itself; the trial then finds the store's own code first. */
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const coupons=require('../electron/coupons.js');
const pages={
 amazon:`<h2>طريقة الدفع</h2><div><div><span>إضافة بطاقة هدايا أو رمزًا ترويجيًا أو قسيمة</span></div>
  <div><label for="c">إدخال رمز</label><input id="c" name="ppw-claimCode" type="text"><input type="submit" value="تطبيق"></div></div>
  <div><span>إجمالي الطلب:</span> <span id="t">المجموع الكلي 149.00 ر.س.</span></div><button>استخدم طريقة الدفع هذه</button>`,
 aliexpress:`<div><h3>الملخص</h3><div>إجمالي الطلب 89.17ر.س.</div><div><span>كود العرض الترويجي</span>
  <div><input placeholder="أدخل الكود هنا" type="text"><button>تطبيق</button></div></div>
  <div>الشحن مجاني</div><div class="total-line">الإجمالي 89.17ر.س.</div><button>إكمال الطلب</button>
  <div>عنوان التسليم <input placeholder="الرمز البريدي" type="text"></div></div>`,
 noon:`<div><h2>العروض والقسائم</h2><div><input placeholder="أدخل رمز القسيمة" type="text"><button>تطبيق</button></div>
  <div class="coupon-card"><span class="couponCode">LAPTOPS200</span><button>تطبيق</button></div>
  <div class="coupon-card"><span class="couponCode">SUPER2</span><button>تطبيق</button></div>
  <div class="summary"><div>المجموع الفرعي 5,810.00</div><div class="grand-total">المجموع الكلي 5,810.00 ر.س</div></div>
  <div><input placeholder="رمز التحقق" type="text"></div></div>`
};
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}});
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-coupons-'));
 const results={};
 for(const [name,body] of Object.entries(pages)){
  const file=path.join(dir,name+'.html');fs.writeFileSync(file,'<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body>'+body+'</body></html>');
  await win.loadFile(file);
  results[name]=await win.webContents.executeJavaScript(coupons.PROBE,true);
  const which=await win.webContents.executeJavaScript(`(function(){var t=(${coupons.couponsPageTools.toString()})();var f=t.field();return f?(f.name||f.placeholder):''})()`,true);
  results[name].field=which;
 }
 assert.equal(results.amazon.hasField,true,'Amazon: the claim-code field under «إدخال رمز»');assert.equal(results.amazon.field,'ppw-claimCode');
 assert.equal(results.amazon.checkout,true);assert.equal(results.amazon.total,149);
 assert.equal(results.aliexpress.hasField,true,'AliExpress: «أدخل الكود هنا» under «كود العرض الترويجي»');assert.equal(results.aliexpress.field,'أدخل الكود هنا','not the postal code field');
 assert.equal(results.aliexpress.checkout,true);assert.equal(results.aliexpress.total,89.17);assert.equal(results.aliexpress.currency,'SAR');
 assert.equal(results.noon.field,'أدخل رمز القسيمة','noon: the voucher field, not the verification field');assert.equal(results.noon.checkout,true);assert.equal(results.noon.total,5810);
 assert.deepEqual(results.noon.pageCodes,['LAPTOPS200','SUPER2'],'the codes noon lists itself');
 // AliExpress drew its coupon box after the first scan, and that first «no field» answer was kept for the address.
 assert.equal(coupons.checkoutUrl('https://www.aliexpress.com/p/trade/confirm.html?objectId=1'),true,'AliExpress confirm page is a checkout address');
 const handlers={};let answers=[{checkout:true,hasField:false,total:89.17},{checkout:true,hasField:true,total:89.17},{checkout:false,hasField:false}];
 const fakeWc={isDestroyed:()=>false,executeJavaScriptInIsolatedWorld:async()=>answers.shift()};
 coupons.registerCouponsIpc({handle:(n,f)=>{handlers[n]=f},getStore:()=>({coupons:{enabled:true}}),storeWriter:{update:()=>({ok:true})},fetch:null,publicKeyFile:'',getFeedUrl:()=>''});
 const tabP={activeId:1,tabs:[{id:1,url:'https://shop.example/product/1',view:{webContents:fakeWc}}]};
 const first=await handlers['coupons-probe'](tabP);assert.equal(first.hasField,false);
 const second=await handlers['coupons-probe'](tabP);assert.equal(second.hasField,true,'a half-found checkout is scanned again: the late coupon box is found');
 const third=await handlers['coupons-probe'](tabP);assert.equal(third.hasField,true,'a finished answer is kept (no third scan)');assert.equal(answers.length,1);
 console.log('coupons-stores-runtime: PASS (Amazon, AliExpress and noon checkouts: field, total, store-listed codes; postal and verification fields ignored)');
 fs.rmSync(dir,{recursive:true,force:true});app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
