'use strict';
// Coupons on checkouts built like the real ones (owner 2026-12-12: on amazon.sa and on
// aliexpress.com/p/trade/confirm.html the coupon popover opened by itself, then «جرّب الأكواد» answered
// «لم أجد حقل كوبون في هذه الصفحة» while the box was on the page). The real cause was the trial, not the probe:
// AliExpress/noon keep «تطبيق» disabled until a code is typed and the old trial treated a disabled button as no
// button; Amazon's apply is a value-less <input type="submit"> named by aria-labelledby; a closed box must be opened
// first; every failure was shown as «لم أجد حقل». This runs the whole browser (shell + main + the real pages over
// https) and presses the real «جرّب الأكواد» on:
//  aliexpress-open — the owner's screenshot: box open, «أدخل الكود هنا», pink disabled «تطبيق» (the exact failure)
//  aliexpress  — AliExpress's own class names (#placeorder_wrap__inner, .pl-promoCode-input-wrap-pc,
//                input[aria-label="coupon code input"], button.pl-promoCode-input-button), box closed behind
//                «أدخل الكود هنا», «تطبيق» disabled until typed, a remove button after a code applies
//  amazon      — the «إضافة بطاقة هدايا أو رمزًا ترويجيًا أو قسيمة» switch, ppw-claimCode, value-less
//                ppw-claimCodeApplyPressed labelled by its span, «إجمالي الطلب:» beside «الإجمالي قبل ضريبة…»
//  noon        — «لديك رمز قسيمة؟» opens a dialog whose «تطبيق» is disabled until typed
//  shadow      — the box inside an open shadow root
//  sameframe   — the box in a same-origin frame, the total in the page
//  crossframe  — the box in a cross-origin payment frame, the total in the page
//  nobox       — a checkout with card fields and a total but no coupon box: the address-bar button shows, the
//                popover does not open by itself, and pressing «جرّب الأكواد» says there is no place for a code
// Each store accepts exactly one code from the list; the check wants that code kept and the total lowered, and the
// popover to name it. Fails on a749a102 (aliexpress: «لم أجد حقل كوبون…»), passes with the fix.
// amazon-sa-open / amazon-sa (owner 2026-12-12 batch B, screenshot image-8c8d10492533): amazon.sa shows no «تطبيق» until a code
// is typed; fails on 519bb55c with the owner's exact words «…زر «تطبيق» بجانبه لم يستجب، فلم يُجرَّب أي كود», passes with the fix.
// Run: npm run check:coupons-real-dom   (KINAN_COUPON_SHOTS=<folder> saves the browser window per store)
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-coupons-real-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
const LANG=process.env.KINAN_LANG==='en'?'en':'ar';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:LANG}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const SHOTS=process.env.KINAN_COUPON_SHOTS||'';
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(80)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL coupons real DOM: deadline');app.exit(1)},420000);

// The store's side: one valid code, a total that changes a moment after «تطبيق» like a real checkout, a remove button.
const STORE_JS=`
window.__applied=[];
function storeApply(code,input){
 window.__applied.push(code);
 setTimeout(function(){
  var ok=String(code).toUpperCase()===window.VALID;
  var t=document.getElementById('total');
  var msg=document.getElementById('msg');
  if(ok){window.current=window.ORIGINAL-window.OFF;if(msg)msg.innerHTML='<span>تم تطبيق '+code+'</span> <button type="button" class="coupon-remove" onclick="storeRemove()">إزالة</button>'}
  else if(msg)msg.textContent='الكود غير صالح';
  t.textContent=window.FMT(window.current);
 },350);
}
function storeRemove(){window.current=window.ORIGINAL;document.getElementById('total').textContent=window.FMT(window.current);var m=document.getElementById('msg');if(m)m.textContent=''}
function wake(input,button){input.addEventListener('input',function(){button.disabled=!input.value.trim()})}
`;
const page=(title,body,setup)=>`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px system-ui;margin:20px;background:#fff;color:#222}.pl-summary__item-pc{display:flex;justify-content:space-between;padding:6px 0;max-width:420px}
button[disabled]{opacity:.45}[hidden]{display:none!important}.row{cursor:pointer}</style>
<body>${body}<script>${STORE_JS}${setup}</script></body></html>`;
const pages={
 'www.aliexpress.com/p/trade/confirm.html':page('AliExpress',`
<div id="placeorder_wrap__inner"><h3>الملخص</h3>
 <div class="pl-summary__item-pc"><span class="pl-summary__item-title-pc">المجموع الفرعي</span><span class="pl-summary__item-content-pc">89.17ر.س.</span></div>
 <div class="pl-summary__item-pc row" id="promoRow"><span>كود العرض الترويجي</span><span class="pl-summary__item-content-pc">أدخل الكود هنا</span></div>
 <div class="pl-promoCode-input-wrap-pc" id="promoWrap" hidden>
  <p>يمكنك استخدام الأكواد الترويجية (يُراعى اختلاف الأحرف الكبيرة والصغيرة) وفقاً للقواعد.</p>
  <input aria-label="coupon code input" class="pl-promoCode-input-pc" placeholder="أدخل الكود هنا" type="text">
  <button class="pl-promoCode-input-button" type="button" disabled>تطبيق</button><div id="msg"></div></div>
 <div class="pl-summary__item-pc"><span>تكاليف الشحن</span><span>مجاني</span></div>
 <div class="pl-summary__item-pc"><span>الإجمالي</span><span id="total">89.17ر.س.</span></div>
 <button type="button" class="pl-btn">إكمال الطلب</button>
 <div>عنوان التسليم <input placeholder="الرمز البريدي" type="text"></div></div>`,
 `window.VALID='SAVE10';window.ORIGINAL=89.17;window.OFF=10;window.current=89.17;window.FMT=function(v){return v.toFixed(2)+'ر.س.'};
 if(/[?&]open=1/.test(location.search))document.getElementById('promoWrap').hidden=false; // as in the owner's screenshot
 document.getElementById('promoRow').onclick=function(){var w=document.getElementById('promoWrap');w.hidden=!w.hidden};
 var i=document.querySelector('input[aria-label="coupon code input"]'),b=document.querySelector('.pl-promoCode-input-button');wake(i,b);
 b.onclick=function(){storeApply(i.value.trim(),i);i.value='';b.disabled=true};`),
 'www.amazon.sa/checkout/p/p-123/pay':page('Amazon',`
<h2>طريقة الدفع</h2>
<form id="ppw" onsubmit="return false">
 <div class="a-row pmts-add-gc"><label class="a-switch-label"><input type="checkbox" id="gcSwitch" class="a-switch-input" style="position:absolute;opacity:0"><span class="a-switch"></span></label>
  <span>إضافة بطاقة هدايا أو رمزًا ترويجيًا أو قسيمة</span></div>
 <div id="claimBox" hidden><label for="pp-claim">إدخال رمز</label> <input id="pp-claim" name="ppw-claimCode" type="text">
  <span class="a-button a-button-base"><span class="a-button-inner"><input name="ppw-claimCodeApplyPressed" class="a-button-input" type="submit" aria-labelledby="pp-apply-announce"><span id="pp-apply-announce" class="a-button-text" aria-hidden="true">تطبيق</span></span></span>
  <div id="msg"></div></div>
 <span class="a-button a-button-primary"><span class="a-button-inner"><input class="a-button-input" type="submit" aria-labelledby="use-pay"><span id="use-pay" class="a-button-text">استخدم طريقة الدفع هذه</span></span></span>
</form>
<div id="subtotals"><div>المنتجات: 129.57 ر.س.</div><div>الشحن والتوصيل: 0.00 ر.س.</div>
 <div>الإجمالي قبل ضريبة القيمة المضافة: 129.57 ر.س.</div><div>ضريبة القيمة المضافة: 19.43 ر.س.</div>
 <div class="grand-total-price"><span>إجمالي الطلب:</span> <span id="total">149.00 ر.س.</span></div></div>`,
 `window.VALID='WELCOME15';window.ORIGINAL=149;window.OFF=22.35;window.current=149;window.FMT=function(v){return v.toFixed(2)+' ر.س.'};
 document.getElementById('gcSwitch').onchange=function(){document.getElementById('claimBox').hidden=!this.checked};
 document.querySelector('[name="ppw-claimCodeApplyPressed"]').onclick=function(e){e.preventDefault();var i=document.getElementById('pp-claim');storeApply(i.value.trim(),i)};`),
 'www.noon.com/saudi-ar/checkout/':page('noon',`
<h2>العروض والقسائم</h2><button type="button" id="openVoucher">لديك رمز قسيمة؟</button>
<div role="dialog" id="voucherDialog" hidden><h3>إضافة قسيمة</h3><input placeholder="أدخل رمز القسيمة" type="text" id="v"><button type="button" id="vApply" disabled>تطبيق</button><div id="msg"></div></div>
<div class="summary"><div>المجموع الفرعي 5,810.00 ر.س</div><div class="grand-total">المجموع الكلي <span id="total">5,810.00 ر.س</span></div></div>
<button type="button">إتمام الشراء</button><div><input placeholder="رمز التحقق" type="text"></div>`,
 `window.VALID='WELCOME10';window.ORIGINAL=5810;window.OFF=200;window.current=5810;window.FMT=function(v){return v.toLocaleString('en-US',{minimumFractionDigits:2})+' ر.س'};
 document.getElementById('openVoucher').onclick=function(){document.getElementById('voucherDialog').hidden=false};
 var i=document.getElementById('v'),b=document.getElementById('vApply');wake(i,b);b.onclick=function(){storeApply(i.value.trim(),i)};`),
 'shop.kinan-test.com/checkout/shadow':page('Shadow',`
<h2>Checkout</h2><promo-box></promo-box><div id="msg"></div>
<p>Order total: <span id="total">$50.00</span></p><button type="button">Place order</button>`,
 `window.VALID='SAVE15';window.ORIGINAL=50;window.OFF=7.5;window.current=50;window.FMT=function(v){return '$'+v.toFixed(2)};
 customElements.define('promo-box',class extends HTMLElement{connectedCallback(){var r=this.attachShadow({mode:'open'});
  r.innerHTML='<label>Promo code <input type="text" placeholder="Promo code"></label> <button type="button" disabled>Apply</button>';
  var i=r.querySelector('input'),b=r.querySelector('button');wake(i,b);b.onclick=function(){storeApply(i.value.trim(),i)}}});`),
 'shop.kinan-test.com/checkout/sameframe':page('Same frame',`
<h2>الدفع</h2><iframe src="/coupon-frame.html" style="width:420px;height:90px;border:1px solid #ccc"></iframe><div id="msg"></div>
<p>الإجمالي <span id="total">120.00 ر.س.</span></p><button type="button">تأكيد الطلب</button>`,
 `window.VALID='SAVE10';window.ORIGINAL=120;window.OFF=12;window.current=120;window.FMT=function(v){return v.toFixed(2)+' ر.س.'};`),
 'shop.kinan-test.com/coupon-frame.html':`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body>
<input placeholder="كود الخصم" type="text"><button type="button" disabled>تطبيق</button>
<script>var i=document.querySelector('input'),b=document.querySelector('button');i.oninput=function(){b.disabled=!i.value.trim()};
b.onclick=function(){parent.storeApply(i.value.trim(),i)}</script></body></html>`,
 'shop.kinan-test.com/checkout/crossframe':page('Cross frame',`
<h2>الدفع</h2><iframe src="https://pay.kinan-pay-test.com/coupon.html" style="width:420px;height:90px;border:1px solid #ccc"></iframe><div id="msg"></div>
<p>الإجمالي <span id="total">200.00 ر.س.</span></p><button type="button">تأكيد الطلب</button>`,
 `window.VALID='FIRST10';window.ORIGINAL=200;window.OFF=20;window.current=200;window.FMT=function(v){return v.toFixed(2)+' ر.س.'};
 addEventListener('message',function(e){if(e.origin==='https://pay.kinan-pay-test.com'&&e.data&&e.data.coupon!=null)storeApply(String(e.data.coupon),null)});`),
 'pay.kinan-pay-test.com/coupon.html':`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body>
<label>كوبون <input type="text" placeholder="أدخل الكوبون"></label><button type="button" disabled>تطبيق</button>
<script>var i=document.querySelector('input'),b=document.querySelector('button');i.oninput=function(){b.disabled=!i.value.trim()};
b.onclick=function(){parent.postMessage({coupon:i.value.trim()},'https://shop.kinan-test.com')}</script></body></html>`,
 // amazon.sa's pay page as in the owner's screenshot (12 Dec 2026, image-8c8d10492533): payment rows (mada, Tabby, Tamara
 // as radios), then a box headed «إضافة بطاقة هدايا أو رمزًا ترويجيًا أو قسيمة» with Amazon's a-switch, «إدخال رمز» and an empty
 // full-width field with NO «تطبيق» beside it: Amazon's apply (a value-less <input type="submit" name="ppw-claimCodeApplyPressed">
 // named by aria-labelledby, inside span.a-button) stays hidden (aok-hidden) until something is typed. After «تطبيق» Amazon
 // redraws the whole box (a new field, the apply hidden again). The order summary sits in its own column.
 //   …/pay?…&box=open  — the box already open, as in the screenshot; the apply wakes on «input»
 //   …/pay?…           — the switch off; the apply wakes only on «keyup» (Amazon's a-declarative handlers listen to keys)
 'www.amazon.sa/checkout/p/p-420-9876053-4383556/pay':page('أمازون',`
<style>.aok-hidden{display:none!important}.a-switch{display:inline-block;width:44px;height:24px;border-radius:12px;background:#ccc}
.a-switch-input:checked+.a-switch{background:#2162a1}#claimBox input[type=text]{width:600px;height:32px}
.pay-col{float:right;width:640px}.summary-col{float:left;width:260px;border:1px solid #ddd;padding:8px}
.a-button-input{position:absolute;inset:0;opacity:.01;width:100%;height:100%}.a-button{position:relative;display:inline-block;padding:4px 14px;border:1px solid #888;border-radius:8px}</style>
<div class="summary-col" id="subtotals-marketplace-table"><div>المنتجات: 129.57 ر.س.</div><div>الشحن والتوصيل: 0.00 ر.س.</div>
 <div>الإجمالي قبل ضريبة القيمة المضافة: 129.57 ر.س.</div><div>ضريبة القيمة المضافة: 19.43 ر.س.</div>
 <div class="grand-total-price"><span>إجمالي الطلب:</span> <span id="total">149.00 ر.س.</span></div>
 <span class="a-button a-button-primary"><input class="a-button-input" type="submit" aria-labelledby="po"><span id="po" class="a-button-text">استخدم طريقة الدفع هذه</span></span></div>
<div class="pay-col"><h2>طريقة الدفع</h2><form id="ppw" onsubmit="return false"><h3>الدفع باستخدام</h3> <a href="/cpe/addcard">+ إضافة بطاقة</a>
 <label class="pmts-row"><input type="radio" name="ppw-instrumentRowSelection" checked> <span>Mada •••• 7842</span></label><br>
 <label class="pmts-row"><input type="radio" name="ppw-instrumentRowSelection"> <span>إدفع على أقساط مع تابي</span> <a href="https://tabby.ai/">تعرف على المزيد</a></label><br>
 <label class="pmts-row"><input type="radio" name="ppw-instrumentRowSelection"> <span>ادفع على أقساط مع تمارا</span></label>
 <div class="a-box pmts-add-gc-box"><div class="a-row"><span class="a-declarative" data-action="a-switch"><label class="a-switch-label">
  <input type="checkbox" id="gcSwitch" class="a-switch-input" style="position:absolute;opacity:0"><span class="a-switch"></span></label></span>
  <span class="a-text-bold">إضافة بطاقة هدايا أو رمزًا ترويجيًا أو قسيمة</span></div>
  <div id="claimBox"></div></div>
</form></div>`,
 `window.VALID='WELCOME15';window.ORIGINAL=149;window.OFF=22.35;window.current=149;window.FMT=function(v){return v.toFixed(2)+' ر.س.'};
 var wakeOn=/[?&]box=open/.test(location.search)?'input':'keyup';
 function drawBox(){var box=document.getElementById('claimBox');
  box.innerHTML='<div class="a-row"><label for="ppw-claim" class="a-form-label">إدخال رمز</label></div>'+
   '<div class="a-row"><input type="text" id="ppw-claim" name="ppw-claimCode" class="a-input-text" autocomplete="off"></div>'+
   '<div class="a-row"><span class="a-button a-button-base aok-hidden" id="applyWrap"><span class="a-button-inner">'+
   '<input name="ppw-claimCodeApplyPressed" class="a-button-input" type="submit" aria-labelledby="ppw-apply-announce">'+
   '<span id="ppw-apply-announce" class="a-button-text" aria-hidden="true">تطبيق</span></span></span></div><div id="msg"></div>';
  var i=document.getElementById('ppw-claim'),w=document.getElementById('applyWrap');
  i.addEventListener(wakeOn,function(){w.classList.toggle('aok-hidden',!i.value.trim())});
  document.querySelector('[name="ppw-claimCodeApplyPressed"]').onclick=function(e){e.preventDefault();var c=i.value.trim();storeApply(c,i);
   setTimeout(function(){var m=document.getElementById('msg').innerHTML;drawBox();document.getElementById('msg').innerHTML=m},420)};
 }
 var sw=document.getElementById('gcSwitch'),box=document.getElementById('claimBox');
 if(wakeOn==='input'){sw.checked=true;drawBox()}
 sw.onchange=function(){if(this.checked)drawBox();else box.innerHTML=''};`),
 'shop.kinan-test.com/checkout/nobox':page('No box',`
<h2>الدفع</h2><label>رقم البطاقة <input autocomplete="cc-number" name="cardnumber" type="text"></label>
<label>الاسم على البطاقة <input autocomplete="cc-name" name="cardname" type="text"></label>
<p>الإجمالي <span id="total">75.00 ر.س.</span></p><button type="button">ادفع الآن</button>`,'window.current=75;')
};
const CASES=[
 {name:'aliexpress-open',url:'https://www.aliexpress.com/p/trade/confirm.html?objectId=1005013385588219&open=1',code:'SAVE10',before:89.17,after:79.17,autoOpen:false},
 {name:'aliexpress',url:'https://www.aliexpress.com/p/trade/confirm.html?objectId=1005013385588219',code:'SAVE10',before:89.17,after:79.17,autoOpen:false},
 {name:'amazon',url:'https://www.amazon.sa/checkout/p/p-123/pay?pipelineType=Chewbacca',code:'WELCOME15',before:149,after:126.65,autoOpen:false},
 {name:'amazon-sa-open',url:'https://www.amazon.sa/checkout/p/p-420-9876053-4383556/pay?pipelineType=Chewbacca&cartItemCount=1&referrer=pay&box=open',code:'WELCOME15',before:149,after:126.65,autoOpen:false},
 {name:'amazon-sa',url:'https://www.amazon.sa/checkout/p/p-420-9876053-4383556/pay?pipelineType=Chewbacca&cartItemCount=1&referrer=pay',code:'WELCOME15',before:149,after:126.65,autoOpen:false},
 {name:'noon',url:'https://www.noon.com/saudi-ar/checkout/',code:'WELCOME10',before:5810,after:5610,autoOpen:false},
 {name:'shadow',url:'https://shop.kinan-test.com/checkout/shadow',code:'SAVE15',before:50,after:42.5,autoOpen:false},
 {name:'sameframe',url:'https://shop.kinan-test.com/checkout/sameframe',code:'SAVE10',before:120,after:108,autoOpen:false},
 {name:'crossframe',url:'https://shop.kinan-test.com/checkout/crossframe',code:'FIRST10',before:200,after:180,autoOpen:false},
 {name:'nobox',url:'https://shop.kinan-test.com/checkout/nobox',autoOpen:false}
];
const T=LANG==='en'
 ?{oldNoField:'No coupon field was found on this page.',noField:'no place to enter a discount code',noApply:['did not respond','no Apply button appeared']}
 :{oldNoField:'لم أجد حقل كوبون في هذه الصفحة.',noField:'لا يوجد في هذه الصفحة مكان لإدخال كود خصم',noApply:['لم يستجب','لم يظهر زر «تطبيق»']};
const UI=`(()=>{const b=document.getElementById('couponsButton'),p=document.getElementById('couponsPopover');
 const r=p&&!p.hidden&&p.querySelector('.cp-result');return {button:!!b&&!b.hidden,open:!!p&&!p.hidden,result:r?r.textContent.replace(/\\s+/g,' ').trim():'',
 busy:!!p&&!!p.querySelector('.pw-primary[disabled]')}})()`;
// The window as the person sees it: every view, in order, drawn onto one picture.
async function shot(name){
 if(!SHOTS)return;
 fs.mkdirSync(SHOTS,{recursive:true});
 const parts=[];
 for(const view of win.contentView.children){
  if(!view.webContents||view.webContents.isDestroyed()||(typeof view.getVisible==='function'&&!view.getVisible()))continue;
  const b=view.getBounds();if(!b.width||!b.height)continue;
  const img=await view.webContents.capturePage();parts.push({b,url:img.toDataURL()});
 }
 const size=win.getContentBounds();
 const painter=new BrowserWindow({show:false,width:size.width,height:size.height,webPreferences:{offscreen:false}});
 await painter.loadURL('data:text/html,<canvas></canvas>');
 const data=await painter.webContents.executeJavaScript(`(async()=>{const c=document.querySelector('canvas');c.width=${size.width};c.height=${size.height};
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
  for(const p of ${JSON.stringify(parts)}){const i=new Image();i.src=p.url;await i.decode();g.drawImage(i,p.b.x,p.b.y,p.b.width,p.b.height)}
  return c.toDataURL('image/png')})()`,true);
 painter.destroy();
 fs.writeFileSync(path.join(SHOTS,name+'.png'),Buffer.from(data.split(',')[1],'base64'));
}
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>{
  const u=new URL(request.url),key=u.hostname+u.pathname,body=pages[key];
  if(!body)return new Response('',{status:404});
  return new Response(body,{headers:{'content-type':'text/html; charset=utf-8'}});
 });
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1360,height:860});await pause(400);
 const results={};
 const only=(process.env.KINAN_COUPON_CASES||'').split(',').filter(Boolean); // e.g. amazon-sa,amazon-sa-open while working
 for(const c of CASES.filter(x=>!only.length||only.includes(x.name))){
  await js('kinan.newTab('+JSON.stringify(c.url)+');1');
  const pageWc=()=>webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.getURL()===c.url);
  await until(c.name+' loaded',()=>{const w=pageWc();return w&&!w.isLoading()});
  await until(c.name+' coupons button',async()=>(await js(UI)).button,15000);
  await pause(2600); // one more probe round: the popover must still be closed (it opens only on the button, owner 2026-12-22)
  let ui=await js(UI);
  console.log('INFO',c.name,'probe',JSON.stringify(ui));
  assert.equal(ui.open,c.autoOpen,c.name+': the popover never opens by itself; only a press on the address-bar button opens it');
  if(!ui.open){await js(`document.getElementById('couponsButton').click();1`);await until(c.name+' popover',async()=>(await js(UI)).open)}
  await shot('coupons-'+c.name+'-'+LANG+'-before');
  await js(`document.querySelector('#couponsPopover .pw-primary').click();1`);
  await until(c.name+' trial finished',async()=>{const x=await js(UI);return !x.busy&&!!x.result},150000);
  ui=await js(UI);
  const page=await pageWc().executeJavaScript(`({total:(document.getElementById('total')||{}).textContent||'',current:window.current,applied:window.__applied||[]})`,true);
  console.log('INFO',c.name,'result',JSON.stringify(ui.result),'page',JSON.stringify(page));
  await shot('coupons-'+c.name+'-'+LANG+'-after');
  results[c.name]={ui,page};
  assert.ok(!ui.result.includes(T.oldNoField),c.name+': the old «no coupon field» answer must not show ('+ui.result+')');
  assert.ok(!T.noApply.some(x=>ui.result.includes(x)),c.name+': «تطبيق» was there once a code was typed; «did not respond» is wrong ('+ui.result+')');
  if(c.code){
   assert.ok(ui.result.includes(c.code),c.name+': the popover names the code that lowered the total ('+ui.result+')');
   assert.ok(Math.abs(page.current-c.after)<0.01,c.name+': the store kept the best code, total '+c.before+' → '+c.after+' (page says '+page.current+')');
   assert.ok(page.applied.includes(c.code),c.name+': the store\'s own «تطبيق» was pressed with '+c.code);
  }else{
   assert.ok(ui.result.includes(T.noField),c.name+': says there is no place for a code ('+ui.result+')');
   assert.equal(page.current,75,'nothing changed on the page');
  }
  await js('kinan.closeTab(browser.activeId);1');
  await until(c.name+' closed',async()=>!(await js(UI)).button,15000);
 }
 console.log('PASS coupons real DOM ('+LANG+'): AliExpress (closed box, disabled «تطبيق», store classes), Amazon (switch, value-less ppw apply, «إجمالي الطلب»), noon (dialog), shadow root, same-origin frame, cross-origin frame: each store\'s one good code kept and named; a checkout without a coupon box does not open the popover by itself and says so');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL coupons real DOM:',e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
