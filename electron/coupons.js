'use strict';
// Discount coupons at checkout (ui/app-price-watch.js, the address-bar button and its bar; Settings › Add-ons ›
// Price watcher holds the switch). Integrated with the price watcher: the same card, the same popover family, and
// the store a page belongs to is read the same way (host against the known stores). Nothing here is magic: the
// codes come from a list shipped with the browser (electron/coupons-list.json), replaced only by a newer list
// published next to the browser update feed and verified with the same Ed25519 public key (coupons.json +
// coupons.json.sig). A code is kept only when the order total the page itself shows goes down; otherwise the
// field is restored exactly as it was. The trial runs in an isolated world on the tab the person is looking at,
// clicks nothing but the coupon field's own apply button, and never places an order. No cart data leaves the
// device: the only network request this feature ever makes is the signed list download, which sends nothing
// about the page. A private window may try codes (nothing is read from or written to the profile for it), but
// it cannot save the switch, a per-site disable, or an updated list.
const {liveContents}=require('./page-state.js');
const {createCouponSources}=require('./coupon-sources.js');
const {verifyDetached,readPublicKey}=require('./update-manifest.js');
const BUNDLED=require('./coupons-list.json');

const WORLD=1979; // price-watch reads pages in 1977, site-dark injects in 7413; coupons keep their own world
const MAX_CODES=12; // one run tries at most this many codes, so a checkout is never held hostage
const MAX_HOSTS=500,MAX_PER_HOST=40,MAX_GENERIC=40,MAX_DISABLED=400;
const CODE_OK=/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/;
const HOST_OK=/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

const cleanCode=value=>{
 const code=String(value==null?'':value).trim().toUpperCase();
 return CODE_OK.test(code)?code:'';
};
const cleanHost=value=>{
 const host=String(value==null?'':value).trim().toLowerCase().replace(/^www\./,'').replace(/\.$/,'');
 return HOST_OK.test(host)?host:'';
};
const cleanCodes=(raw,cap)=>{
 const out=[];
 for(const value of Array.isArray(raw)?raw:[]){
  const code=cleanCode(value);
  if(code&&!out.includes(code))out.push(code);
  if(out.length>=cap)break;
 }
 return out;
};
// A list is trusted only in this exact shape, whether it came bundled or from the signed update: bounded hosts,
// bounded codes, no free text carried into the page.
function normalizeList(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const version=Number(raw.version);
 if(!Number.isSafeInteger(version)||version<1)return null;
 const stores={};
 const source=raw.stores&&typeof raw.stores==='object'&&!Array.isArray(raw.stores)?raw.stores:{};
 for(const key of Object.keys(source).slice(0,MAX_HOSTS)){
  const host=cleanHost(key);
  if(host)stores[host]=cleanCodes(source[key],MAX_PER_HOST);
 }
 return{version,updatedAt:typeof raw.updatedAt==='string'?raw.updatedAt.slice(0,32):'',
  generic:cleanCodes(raw.generic,MAX_GENERIC),stores};
}
function normalize(raw){
 const value=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
 const disabled=[];
 for(const entry of Array.isArray(value.disabledSites)?value.disabledSites:[]){
  const host=cleanHost(entry);
  if(host&&!disabled.includes(host))disabled.push(host);
  if(disabled.length>=MAX_DISABLED)break;
 }
 return{enabled:value.enabled!==false,disabledSites:disabled,
  list:normalizeList(value.list),listCheckedAt:Number.isFinite(value.listCheckedAt)?value.listCheckedAt:0};
}
// The list in force: the saved signed update when it is newer than the bundled one, else the bundled one.
function effectiveList(saved){
 const bundled=normalizeList(BUNDLED);
 const updated=saved&&saved.list;
 return updated&&bundled&&updated.version>bundled.version?updated:bundled;
}
function listMeta(list){
 let codes=list.generic.length;
 for(const host of Object.keys(list.stores))codes+=list.stores[host].length;
 return{version:list.version,updatedAt:list.updatedAt,stores:Object.keys(list.stores).length,codes};
}
// Codes for one host from the bundled/signed list: the store's own first (a parent domain's entry covers its
// subdomains, like site styles), then the generic candidates, deduplicated and capped for one run. `sourced` (codes the
// coupon sites publish for this store, coupon-sources.js) go first; the generic guesses (WELCOME10…) are tried only when
// no source and no list entry knows this store (owner 2026-12-12: real codes, not guesses).
function codesForHost(list,host,sourced){
 const clean=cleanHost(host);
 if(!list||!clean)return[];
 const own=[];
 for(const key of Object.keys(list.stores)){
  if(clean===key||clean.endsWith('.'+key))own.push(...list.stores[key]);
 }
 const out=[];
 for(const code of Array.isArray(sourced)?sourced:[]){
  const value=String(code||'').trim();
  if(/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(value)&&!out.some(x=>x.toUpperCase()===value.toUpperCase()))out.push(value);
  if(out.length>=MAX_CODES)return out;
 }
 const fallback=out.length||own.length?own:[...own,...list.generic];
 for(const code of cleanCodes(fallback,MAX_CODES)){
  if(!out.some(x=>x.toUpperCase()===code))out.push(code);
  if(out.length>=MAX_CODES)break;
 }
 return out;
}
const siteDisabled=(saved,host)=>{
 const clean=cleanHost(host);
 return !!clean&&(saved?.disabledSites||[]).some(entry=>clean===entry||clean.endsWith('.'+entry));
};
// Checkout detection, first signal: the address itself. Documented heuristic, deliberately narrow: a path or
// query segment naming checkout/cart/payment/order (English or Arabic). The page probe below is the second
// signal and the one that decides: a coupon field plus an order total, or payment fields with a total.
const CHECKOUT_WORDS=/(^|[\/_.\-?&=])(checkout|check-out|cart|basket|payment|pay|order|orders|confirm|الدفع|السلة|سلة|إتمام|اتمام|طلب)([\/_.\-?&=]|$)/i;
function checkoutUrl(url){
 try{
  const parsed=new URL(String(url||''));
  if(parsed.protocol!=='https:'&&parsed.protocol!=='http:')return false;
  return CHECKOUT_WORDS.test(decodeURIComponent(parsed.pathname+parsed.search));
 }catch{return false}
}
const hostOf=url=>{
 try{return cleanHost(new URL(String(url||'')).hostname)}catch{return ''}
};
// Money as pages write it: Latin or Arabic-Indic digits, thousands separators, a decimal part. Returns null
// when there is no believable amount, so a stray number is never read as a total.
function parseMoney(raw){
 let text=String(raw==null?'':raw)
  .replace(/[٠-٩]/g,digit=>'٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
  .replace(/[۰-۹]/g,digit=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))
  .replace(/٬/g,',').replace(/٫/g,'.');
 const match=text.match(/\d[\d.,]*/);
 if(!match)return null;
 text=match[0].replace(/^[.,]+|[.,]+$/g,'');
 if(!text)return null;
 const dot=text.lastIndexOf('.'),comma=text.lastIndexOf(',');
 if(dot>=0&&comma>=0){if(dot>comma)text=text.replace(/,/g,'');else text=text.replace(/\./g,'').replace(',','.')}
 else if(comma>=0){const after=text.length-comma-1;text=after===3&&comma>0&&text.indexOf('.')<0?text.replace(/,/g,''):text.replace(',','.')}
 const value=parseFloat(text);
 return Number.isFinite(value)&&value>0&&value<1e9?Math.round(value*100)/100:null;
}
// The decision after a run: the lowest total that is really below the original wins; ties keep the first code
// tried. Anything else means restore the field as it was.
function bestTrial(original,trials){
 if(original==null)return null;
 let best=null;
 for(const trial of Array.isArray(trials)?trials:[]){
  if(!trial||trial.total==null||trial.total>=original-0.005)continue;
  if(!best||trial.total<best.total-0.005)best={code:trial.code,total:trial.total,
   saving:Math.round((original-trial.total)*100)/100};
 }
 return best;
}

// ---- What runs inside the page (isolated world) -------------------------------------------------------------
// One shared finder for the probe and the trial, stringified into the page like price-watch's EXTRACT. It reads
// only what the decision needs: is there a coupon field, an apply button, an order total, payment fields. It
// never reads cart items, names, addresses or card values, and returns numbers only.
// Owner 2026-12-12, real checkouts (amazon.sa, aliexpress.com/p/trade/confirm.html, noon): the probe found the
// coupon field, then the trial gave up with «لم أجد حقل كوبون» because (1) the store's «تطبيق» button is disabled
// until a code is typed (AliExpress, noon), and a disabled button was treated as no button at all; (2) Amazon's
// button is an <input type="submit"> with no value whose word «تطبيق» sits in a sibling <span> (aria-labelledby),
// so it had no readable label; (3) a coupon box that is still closed («أدخل الكود هنا», Amazon's switch beside
// «إضافة بطاقة هدايا أو رمزًا ترويجيًا أو قسيمة») has no visible field until it is opened. The finder now also looks
// inside open shadow roots and same-origin frames; a cross-origin frame is reached from the main process.
function couponsPageTools(){
 var clean=function(value,limit){return String(value==null?'':value).replace(/\s+/g,' ').trim().slice(0,limit||240)};
 // Every document this world can read (the page and its same-origin frames) and every open shadow root in them.
 var docs=function(){
  var out=[document];
  for(var i=0;i<out.length&&out.length<12;i++){
   var frames=[];try{frames=out[i].querySelectorAll('iframe, frame')}catch{}
   for(var j=0;j<frames.length;j++){
    try{var d=frames[j].contentDocument;if(d&&d.documentElement&&out.indexOf(d)<0)out.push(d)}catch{}
   }
  }
  return out;
 };
 var roots=function(){
  var list=docs(),out=[];
  for(var i=0;i<list.length;i++){
   var queue=[list[i]];
   while(queue.length&&out.length<300){
    var root=queue.shift();out.push(root);
    var every=[];try{every=root.querySelectorAll('*')}catch{}
    for(var k=0;k<every.length;k++)if(every[k]&&every[k].shadowRoot)queue.push(every[k].shadowRoot);
   }
  }
  return out;
 };
 var all=function(selector){
  var out=[],list=roots();
  for(var i=0;i<list.length;i++){
   var found=[];try{found=list[i].querySelectorAll(selector)}catch{}
   for(var j=0;j<found.length;j++)out.push(found[j]);
  }
  return out;
 };
 var parentOf=function(node){
  if(!node)return null;
  if(node.parentElement)return node.parentElement;
  var up=node.parentNode;
  return up&&up.host?up.host:null; // out of a shadow root, to its host
 };
 var viewOf=function(el){return el&&el.ownerDocument&&el.ownerDocument.defaultView||window};
 // Drawn on screen (a disabled control still counts: the store's «تطبيق» waits disabled until a code is typed).
 var shown=function(el){
  if(!el)return false;
  try{
   var rects=el.getClientRects&&el.getClientRects();
   if(rects&&!rects.length)return false;
   var view=viewOf(el),style=view.getComputedStyle?view.getComputedStyle(el):null;
   if(style&&(style.display==='none'||style.visibility==='hidden'))return false;
  }catch{}
  return true;
 };
 var visible=function(el){return !!el&&!el.disabled&&!el.readOnly&&shown(el)};
 var ready=function(el){
  return !!el&&!el.disabled&&!(el.getAttribute&&el.getAttribute('aria-disabled')==='true')&&shown(el);
 };
 var money=function(raw){
  var text=String(raw==null?'':raw)
   .replace(/[٠-٩]/g,function(d){return '٠١٢٣٤٥٦٧٨٩'.indexOf(d)})
   .replace(/٬/g,',').replace(/٫/g,'.');
  var match=text.match(/\d[\d.,]*/);
  if(!match)return null;
  text=match[0].replace(/^[.,]+|[.,]+$/g,'');
  if(!text)return null;
  var dot=text.lastIndexOf('.'),comma=text.lastIndexOf(',');
  if(dot>=0&&comma>=0){if(dot>comma)text=text.replace(/,/g,'');else text=text.replace(/\./g,'').replace(',','.')}
  else if(comma>=0){var after=text.length-comma-1;text=after===3&&comma>0&&text.indexOf('.')<0?text.replace(/,/g,''):text.replace(',','.')}
  var value=parseFloat(text);
  return isFinite(value)&&value>0&&value<1e9?Math.round(value*100)/100:null;
 };
 var currencyOf=function(text){
  var value=String(text||'');
  if(/ر\.?\s?س|﷼|SAR/i.test(value))return 'SAR';
  if(/د\.?\s?إ|AED/i.test(value))return 'AED';
  if(/د\.?\s?ك|KWD/i.test(value))return 'KWD';
  if(/ج\.?\s?م|EGP/i.test(value))return 'EGP';
  if(/\$|USD/i.test(value))return 'USD';
  if(/€|EUR/i.test(value))return 'EUR';
  if(/£|GBP/i.test(value))return 'GBP';
  return '';
 };
 var FIELD_WORDS=/coupon|promo|discount|voucher|gift.?card|claim|redeem|كوبون|قسيمة|خصم|رمز|كود|ترويجي/i;
 // The field's own attributes often say nothing («أدخل الكود هنا», Amazon's «ppw-claimCode» under «إدخال رمز»), so its
 // label and the words around it count too. A postal code, a phone or a one-time code field is never the coupon field.
 var NOT_COUPON=/postal|zip|post.?code|otp|one.?time|verif|sms|phone|mobile|captcha|البريدي|التحقق|الجوال|الهاتف|رمز التحقق/i;
 var byId=function(el,id){
  try{var root=el.getRootNode?el.getRootNode():el.ownerDocument||document;
   return root.getElementById?root.getElementById(id):(el.ownerDocument||document).getElementById(id)}catch{return null}
 };
 var labelledBy=function(el){
  var parts=[];
  try{var ids=String(el.getAttribute&&el.getAttribute('aria-labelledby')||'').split(/\s+/);
   for(var j=0;j<ids.length;j++){var n=ids[j]&&byId(el,ids[j]);if(n)parts.push(n.innerText||n.textContent)}}catch{}
  return clean(parts.join(' '),200);
 };
 var labelText=function(el){
  var parts=[];
  try{if(el.labels)for(var i=0;i<el.labels.length;i++)parts.push(el.labels[i].innerText||el.labels[i].textContent)}catch{}
  parts.push(labelledBy(el));
  return clean(parts.join(' '),200);
 };
 var nearText=function(el){
  var node=parentOf(el);
  for(var up=0;node&&up<4;up++,node=parentOf(node)){
   var text=clean(node.innerText||node.textContent,260);
   if(text&&text.length<=260&&FIELD_WORDS.test(text))return text;
  }
  return '';
 };
 var field=function(){
  var inputs=all('input');
  var best=null,bestScore=0;
  for(var i=0;i<inputs.length;i++){
   var el=inputs[i],type=String(el.type||'text').toLowerCase();
   if(['text','search',''].indexOf(type)<0||!visible(el))continue;
   var own=clean([el.name,el.id,el.placeholder,el.getAttribute&&el.getAttribute('aria-label'),
    el.getAttribute&&el.getAttribute('autocomplete'),typeof el.className==='string'?el.className:''].join(' '),200);
   var label=labelText(el),near=nearText(el),hint=own+' '+label;
   if(NOT_COUPON.test(hint))continue;
   var score=0;
   if(/coupon|promo|voucher|claim|كوبون|قسيمة|ترويجي/i.test(hint))score=4;
   else if(/discount|خصم|redeem/i.test(hint))score=3;
   else if(/كود|رمز|\bcode\b/i.test(hint)&&/coupon|promo|voucher|claim|gift|كوبون|قسيمة|ترويجي|خصم|هدايا|عرض/i.test(near))score=3;
   else if(FIELD_WORDS.test(hint))score=2;
   else if(/coupon|promo|voucher|كوبون|قسيمة|ترويجي/i.test(near)&&!NOT_COUPON.test(near))score=1;
   if(score>bestScore){best=el;bestScore=score}
  }
  return best;
 };
 // Codes the store itself lists next to the field (noon's «عروض الأكواد»: LAPTOPS200 with its own «تطبيق»): tried
 // first, because the store published them. Only short single tokens inside a code/coupon/voucher element.
 var pageCodes=function(){
  var out=[],seen={};
  var nodes=all('[class*="code" i], [class*="coupon" i], [class*="voucher" i], [class*="promo" i], [data-code], [data-coupon]');
  for(var i=0;i<nodes.length&&out.length<8;i++){
   var el=nodes[i];
   if(el.tagName==='INPUT'||(el.children&&el.children.length>1))continue;
   var text=clean(el.getAttribute&&(el.getAttribute('data-code')||el.getAttribute('data-coupon'))||el.innerText||el.textContent,30);
   if(!/^[A-Za-z0-9\u0621-\u064A_-]{4,20}$/.test(text)||!/[0-9]|[A-Z]{3}/.test(text))continue;
   var key=text.toUpperCase();if(seen[key])continue;seen[key]=1;out.push(text);
  }
  return out;
 };
 var APPLY_WORDS=/^(apply|redeem|use|add|تطبيق|استخدم|استخدام|تفعيل|إضافة|اضافة)(?=$|[\s:：-])/i;
 var ORDER_WORDS=/place order|pay now|complete (order|purchase)|checkout|إتمام الشراء|اتمام الشراء|إكمال الطلب|اكمال الطلب|ادفع|الدفع الآن|تأكيد الطلب|استخدم طريقة الدفع/i;
 var BUTTONS='button, input[type="submit"], input[type="button"], [role="button"]';
 // What a button says: its text, its value, its aria label, the element naming it (Amazon: aria-labelledby on a
 // value-less <input type="submit">), else the short text of its own wrapper (Amazon's «a-button-inner»).
 var buttonLabel=function(el){
  var text=clean(el.innerText||el.textContent||(el.tagName==='INPUT'?el.value:'')||
   el.getAttribute&&el.getAttribute('aria-label'),80);
  if(!text)text=labelledBy(el);
  if(!text){var up=parentOf(el);var wrap=up?clean(up.innerText||up.textContent,40):'';if(wrap&&wrap.length<=20)text=wrap}
  return text;
 };
 var applyIn=function(nodes){
  for(var i=0;i<nodes.length;i++){
   var el=nodes[i];
   if(!shown(el))continue;
   var label=buttonLabel(el);
   if(ORDER_WORDS.test(label))continue; // never the order button, whatever else it says
   if(APPLY_WORDS.test(label))return el;
  }
  return null;
 };
 // The coupon field's own apply button: nearest first (walking up from the field, out of a shadow root too), then
 // its form, then anywhere. A disabled one is still the one; the trial waits for it to wake up.
 var applyButton=function(input){
  var node=parentOf(input);
  for(var up=0;node&&up<5;up++,node=parentOf(node)){
   var near=[];try{near=node.querySelectorAll(BUTTONS)}catch{}
   var hit=applyIn(near);if(hit)return hit;
  }
  var form=input&&input.closest?input.closest('form'):null;
  if(form&&form.querySelectorAll){var inForm=applyIn(form.querySelectorAll(BUTTONS));if(inForm)return inForm}
  return applyIn(all(BUTTONS));
 };
 var removeButton=function(){
  var nodes=all('button, a');
  for(var i=0;i<nodes.length;i++){
   var el=nodes[i];
   if(!visible(el))continue;
   var label=clean(el.innerText||el.textContent||el.getAttribute&&el.getAttribute('aria-label'),80);
   if(/^(remove|delete|إزالة|حذف)(?=$|[\s:：-])/i.test(label)&&/coupon|promo|discount|كوبون|خصم/i.test(
    label+' '+clean(el.className,80)))return el;
  }
  return null;
 };
 // A coupon box that is still closed: AliExpress «كود العرض الترويجي … أدخل الكود هنا», Amazon's switch beside «إضافة
 // بطاقة هدايا أو رمزًا ترويجيًا أو قسيمة», noon «أدخل رمز القسيمة», "Have a promo code?". Found by its words; what
 // gets clicked is its switch, button or row, never a link that leaves the page, a radio or the order button.
 var EXPAND_WORDS=/(أدخل|ادخل|إدخال|ادخال|أضف|اضف|إضافة|اضافة|استخدم|لديك).{0,30}(كود|رمز|كوبون|قسيمة|بطاقة هدايا)|(كود|رمز)\s*(ال)?(عرض|خصم|ترويجي|قسيمة|كوبون)|رمزًا ترويجيًا|رمز ترويجي|كوبون|قسيمة|(enter|add|have|use|apply)\b.{0,25}\b(code|coupon|promo|voucher|gift card)|promo(tion(al)?)?\s*code|coupon|voucher|discount code|gift card/i;
 var CLICKABLE='button, summary, [role="button"], [role="switch"], [aria-expanded], label, a';
 var toggleNear=function(el){
  var node=el;
  for(var up=0;node&&up<4;up++,node=parentOf(node)){
   var found=[];try{found=node.querySelectorAll('input[type="checkbox"], [role="switch"]')}catch{}
   var live=[];for(var i=0;i<found.length;i++)if(shown(found[i])||found[i].tagName==='INPUT')live.push(found[i]);
   if(live.length===1)return live[0];
   if(live.length>1)return null;
  }
  return null;
 };
 var expanders=function(){
  var nodes=all('button, a, summary, label, [role="button"], [role="switch"], [aria-expanded], span, div, p, h2, h3, h4, dt, li');
  var out=[];
  for(var i=0;i<nodes.length&&out.length<12;i++){
   var el=nodes[i];
   if(el.children&&el.children.length>3)continue;
   var raw=String(el.textContent||'');if(!raw||raw.length>300)continue;
   var text=clean(raw,90);
   if(text.length<3||text.length>70||!EXPAND_WORDS.test(text)||NOT_COUPON.test(text)||ORDER_WORDS.test(text))continue;
   if(!shown(el))continue;
   try{if(el.querySelector&&el.querySelector('input[type="text"], input:not([type])'))continue}catch{}
   var target=toggleNear(el);
   var score=0;
   if(target){
    if(target.checked===true||target.getAttribute&&target.getAttribute('aria-checked')==='true')continue; // already on
    score=3;
   }else{
    target=el.closest?el.closest(CLICKABLE):null;
    if(target&&target.tagName==='LABEL'&&target.control&&target.control.type==='radio')continue;
    if(target)score=target.getAttribute&&target.getAttribute('aria-expanded')==='false'?3:2;
    else{
     target=el;
     try{score=viewOf(el).getComputedStyle(el).cursor==='pointer'?1:0}catch{score=0}
    }
   }
   if(target.tagName==='A'){
    var href=String(target.getAttribute&&target.getAttribute('href')||'');
    if(href&&!/^(#|javascript:)/i.test(href)&&target.getAttribute('role')!=='button')continue; // a link would leave the checkout
   }
   if(target.tagName==='INPUT'&&target.type==='radio')continue;
   if(ORDER_WORDS.test(buttonLabel(target)))continue;
   var dup=false;for(var d=0;d<out.length;d++)if(out[d].target===target)dup=true;
   if(!dup)out.push({target:target,score:score,length:text.length});
  }
  out.sort(function(a,b){return b.score-a.score||a.length-b.length});
  return out;
 };
 // Amazon.sa writes its grand total «إجمالي الطلب:» (no «ال»), next to «الإجمالي قبل ضريبة القيمة المضافة»; the order line wins.
 var TOTAL_WORDS=/grand total|order total|total due|amount due|المجموع الكلي|إجمالي الطلب|اجمالي الطلب|الإجمالي|الاجمالي|المبلغ المستحق|المجموع/i;
 var SKIP_WORDS=/subtotal|المجموع الفرعي|shipping|delivery|الشحن|التوصيل|discount|خصم|tax|الضريبة|vat/i;
 var total=function(){
  var nodes=all('[class*="total" i], [id*="total" i], td, th, dt, dd, li, p, span, div');
  var best=null,bestScore=-1,seen=0;
  for(var i=0;i<nodes.length&&seen<1500;i++){
   var el=nodes[i];
   var text=clean(el.innerText||el.textContent,140);
   if(!text||text.length>140)continue;
   seen++;
   if(!TOTAL_WORDS.test(text)||SKIP_WORDS.test(text))continue;
   var value=money(text.replace(TOTAL_WORDS,' '));
   if(value==null)continue;
   var score=/grand|due|order total|الكلي|المستحق|إجمالي الطلب|اجمالي الطلب/i.test(text)?3:2;
   if(el.children&&el.children.length>4)score-=1; // a summary box, not the total line itself
   if(score>bestScore||(score===bestScore&&best&&value>best.value)){
    best={value:value,currency:currencyOf(text)};bestScore=score;
   }
  }
  return best;
 };
 var paymentFields=function(){
  var nodes=all('input[autocomplete^="cc-"], input[name*="card" i], input[id*="card" i]');
  var count=0;
  for(var i=0;i<nodes.length;i++)if(visible(nodes[i]))count++;
  return count;
 };
 var orderButton=function(){
  var nodes=all('button, input[type="submit"], a');
  for(var i=0;i<nodes.length;i++){
   if(!visible(nodes[i]))continue;
   var label=clean(nodes[i].innerText||nodes[i].textContent||nodes[i].value,80);
   if(ORDER_WORDS.test(label))return true;
  }
  return false;
 };
 return{clean:clean,visible:visible,shown:shown,ready:ready,money:money,field:field,applyButton:applyButton,
  pageCodes:pageCodes,removeButton:removeButton,expanders:expanders,total:total,paymentFields:paymentFields,
  orderButton:orderButton,all:all};
}
const PROBE=`(function(){
 var tools=(${couponsPageTools.toString()})();
 var input=tools.field();
 var opener=input?null:tools.expanders()[0]||null;
 var found=tools.total();
 var payment=tools.paymentFields();
 var order=tools.orderButton();
 var score=(input||opener?2:0)+(found?2:0)+(payment?2:0)+(order?1:0);
 // A closed box («أدخل الكود هنا») counts towards a checkout only on a checkout address; the main process decides.
 return{checkout:!!(input&&found)||!!(payment&&found),score:score,hasField:!!input,hasOpener:!!opener,
  total:found?found.value:null,currency:found?found.currency:'',pageCodes:input?tools.pageCodes():[]};
})()`;
// The trial's page half. Codes arrive as data, never as code. It opens a closed coupon box when it has to, fills
// the field, waits for the store's apply button to wake up, clicks only that button, reads the total the page
// shows, and at the end either re-applies the best code or restores the field (and a box it opened) exactly as it
// was. A field that already holds a code is left untouched: removing a person's own coupon to test others could
// lose it for good. `options.noTotal` runs it where the field is but the total is not (a cross-origin frame): it
// then only opens the box and reports, and the main process drives the codes with couponsPageStep.
function couponsPageTry(toolsFactory,codes,options){
 var tools=toolsFactory();
 options=options||{};
 var wait=function(ms){return new Promise(function(resolve){setTimeout(resolve,ms)})};
 // Owner 2026-12-12, amazon.sa: «تطبيق» is not on the page at all until something is typed, and stores built on key
 // handlers (Amazon's a-declarative) wake it on a key, not on «input». So typing ends with the last character's keys.
 var keys=function(input,value){
  var ch=String(value||'').slice(-1)||'Backspace';
  try{['keydown','keyup'].forEach(function(type){
   input.dispatchEvent(new KeyboardEvent(type,{key:ch,code:ch.length===1?'Key'+ch.toUpperCase():ch,bubbles:true}));
  })}catch{}
 };
 var setValue=function(input,value){
  try{if(input.focus)input.focus()}catch{}
  try{
   var view=input.ownerDocument&&input.ownerDocument.defaultView||window;
   var proto=view.HTMLInputElement&&view.HTMLInputElement.prototype;
   var setter=proto&&Object.getOwnPropertyDescriptor(proto,'value');
   if(setter&&setter.set)setter.set.call(input,value);else input.value=value;
  }catch{input.value=value}
  try{input.dispatchEvent(new Event('input',{bubbles:true}))}catch{}
  keys(input,value);
  try{input.dispatchEvent(new Event('change',{bubbles:true}))}catch{}
 };
 var readTotal=function(){
  var found=tools.total();
  return found?found.value:null;
 };
 var settle=async function(before){
  var last=readTotal(),stable=0;
  for(var i=0;i<10;i++){
   await wait(220);
   var now=readTotal();
   if(now!==last){last=now;stable=0;continue}
   stable++;
   if(stable>=2&&(now!==before||i>=4))break;
  }
  return last;
 };
 // Open a closed coupon box: click the best opener, wait up to 2 s for the field, try the next one if nothing came.
 var open=async function(){
  var list=tools.expanders();
  for(var i=0;i<list.length&&i<3;i++){
   var target=list[i].target;
   var wasOn=target.checked===true||target.getAttribute&&(target.getAttribute('aria-checked')==='true'||target.getAttribute('aria-expanded')==='true');
   try{target.click()}catch{}
   for(var t=0;t<10;t++){
    await wait(200);
    var input=tools.field();
    if(input)return{input:input,opened:{target:target,wasOn:wasOn}};
   }
  }
  return{input:null,opened:null};
 };
 // Put a box we opened back the way it was (a switch or a disclosure that says it is open now).
 var close=async function(opened){
  if(!opened||!opened.target||opened.wasOn)return;
  var t=opened.target;
  var onNow=t.checked===true||t.getAttribute&&(t.getAttribute('aria-checked')==='true'||t.getAttribute('aria-expanded')==='true');
  if(onNow&&(t.isConnected!==false)){try{t.click()}catch{}await wait(200)}
 };
 // Press the field's apply button once it is enabled (it wakes up when the store sees the typed code); Enter in the
 // field when it never does.
 var press=async function(input,apply){
  var button=apply;
  for(var i=0;i<20;i++){
   button=tools.applyButton(input)||button;
   if(tools.ready(button))break;
   await wait(100);
  }
  if(tools.ready(button)){try{button.click()}catch{}clicked++;return button}
  try{
   ['keydown','keypress','keyup'].forEach(function(type){
    input.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
   });
  }catch{}
  return button;
 };
 var clicked=0;
 return (async function(){
  var input=tools.field(),opened=null;
  if(!input){var got=await open();input=got.input;opened=got.opened}
  if(!input)return{ok:false,error:'no-field'};
  var originalField=String(input.value||'').trim();
  if(originalField){await close(opened);return{ok:false,error:'already-applied',code:originalField.slice(0,40)}}
  // The apply button may not exist yet (amazon.sa draws «تطبيق» only once a code is typed), so a missing one is not a
  // failure here: each code is typed first and the button looked for after. «no-apply» is said only at the end, when no
  // apply button ever showed for any code and no code changed the total.
  var apply=tools.applyButton(input);
  if(options.noTotal)return{ok:true,ready:true,opened:!!opened};
  var found=tools.total();
  if(!found){await close(opened);return{ok:false,error:'no-total'}}
  var original=found.value,currency=found.currency||'';
  var trials=[];
  for(var i=0;i<codes.length;i++){
   var code=codes[i];
   setValue(input,code);
   apply=await press(input,apply);
   var value=await settle(original);
   trials.push({code:code,total:value});
   var remove=tools.removeButton();
   if(remove&&value!=null&&value<original-0.005){
    try{remove.click()}catch{}
    await settle(value);
   }
   var again=tools.field();
   if(again&&again!==input){input=again;apply=tools.applyButton(input)||apply}
   if(input)setValue(input,'');
  }
  var best=null;
  for(var j=0;j<trials.length;j++){
   var trial=trials[j];
   if(trial.total==null||trial.total>=original-0.005)continue;
   if(!best||trial.total<best.total-0.005)best={code:trial.code,total:trial.total,
    saving:Math.round((original-trial.total)*100)/100};
  }
  var restored=true;
  if(best){
   setValue(input,best.code);
   apply=await press(input,apply);
   var kept=await settle(original);
   if(kept==null||Math.abs(kept-best.total)>0.01){best=null}
  }
  if(!best){
   var remove2=tools.removeButton();
   if(remove2){try{remove2.click()}catch{}await settle(null)}
   if(input)setValue(input,'');
   await close(opened);
   var back=readTotal();
   restored=back==null||Math.abs(back-original)<=0.01;
  }
  if(!best&&!clicked&&restored){
   var moved=false;for(var m=0;m<trials.length;m++)if(trials[m].total!=null&&Math.abs(trials[m].total-original)>0.005)moved=true;
   if(!moved)return{ok:false,error:'no-apply',tried:trials.length};
  }
  return{ok:true,original:original,currency:currency,best:best,tried:trials.length,restored:restored};
 })();
}
// One step of a trial driven from the main process, for a coupon field in a cross-origin frame whose total sits in
// the top page: 'fill' types the code and presses apply, 'clear' empties the field, 'close' shuts a box the step
// opened earlier in this frame.
function couponsPageStep(toolsFactory,action,code){
 var tools=toolsFactory();
 var wait=function(ms){return new Promise(function(resolve){setTimeout(resolve,ms)})};
 var input=tools.field();
 if(!input)return Promise.resolve({ok:false,error:'no-field'});
 var setValue=function(value){
  try{if(input.focus)input.focus()}catch{}
  try{var proto=window.HTMLInputElement&&window.HTMLInputElement.prototype;
   var setter=proto&&Object.getOwnPropertyDescriptor(proto,'value');
   if(setter&&setter.set)setter.set.call(input,value);else input.value=value}catch{input.value=value}
  try{input.dispatchEvent(new Event('input',{bubbles:true}))}catch{}
  try{var ch=String(value||'').slice(-1)||'Backspace';['keydown','keyup'].forEach(function(type){
   input.dispatchEvent(new KeyboardEvent(type,{key:ch,bubbles:true}))})}catch{}
  try{input.dispatchEvent(new Event('change',{bubbles:true}))}catch{}
 };
 return (async function(){
  if(action==='clear'){setValue('');return{ok:true}}
  setValue(String(code||''));
  var button=tools.applyButton(input);
  for(var i=0;i<20&&!tools.ready(button);i++){await wait(100);button=tools.applyButton(input)||button}
  if(tools.ready(button)){try{button.click()}catch{}}
  else{try{input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,bubbles:true}))}catch{}}
  return{ok:true};
 })();
}

function registerCouponsIpc({handle,getStore,storeWriter,fetch,publicKeyFile,getFeedUrl,sourcesFile,sources:givenSources}){
 const saved=()=>normalize(getStore().coupons);
 // The coupon sites' catalogues (coupon-sources.js): downloaded whole, never with anything about the page.
 const sources=givenSources||createCouponSources({fetch,file:sourcesFile||''});
 // A refresh in a private window keeps its result in memory only (nothing written to the profile).
 const refreshSources=(p,wait)=>{
  const run=sources.refresh({persist:!p?.private}).catch(()=>null);
  if(!wait)return run;
  return Promise.race([run,new Promise(resolve=>setTimeout(()=>resolve(null),wait))]);
 };
 const save=next=>{
  const result=storeWriter.update({source:'coupons',apply:s=>{
   const value=normalize(next);
   if(JSON.stringify(normalize(s.coupons))===JSON.stringify(value)&&s.coupons)return false;
   s.coupons=value;
  }});
  return result.ok||result.error==='unchanged'?{ok:true}:{ok:false,error:result.error||'saveFailed'};
 };
 const activePage=p=>{
  const tab=p?.tabs?.find(entry=>entry.id===p.activeId);
  const wc=liveContents(tab);
  return{wc,url:String(tab?.url||''),host:hostOf(tab?.url)};
 };
 const runInPage=async(wc,code)=>{
  try{return await wc.executeJavaScriptInIsolatedWorld(WORLD,[{code}])}catch{return null}
 };
 // Frames of another origin (a store's payment widget): the page's own world cannot reach into them, so the main
 // process runs the same finder in each one. Same-origin frames and open shadow roots are read by the finder itself.
 const crossFrames=wc=>{
  try{
   const main=wc.mainFrame;
   if(!main||!Array.isArray(main.framesInSubtree))return[];
   return main.framesInSubtree.filter(frame=>frame&&frame!==main&&frame.origin&&frame.origin!==main.origin
    &&!(typeof frame.isDestroyed==='function'&&frame.isDestroyed())).slice(0,8);
  }catch{return[]}
 };
 const runInFrame=async(frame,code,ms=8000)=>{
  let timer;
  try{return await Promise.race([frame.executeJavaScript(code),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms)})])}
  catch{return null}finally{clearTimeout(timer)}
 };
 const findFrame=async wc=>{
  for(const frame of crossFrames(wc)){
   const found=await runInFrame(frame,PROBE,4000);
   if(found&&(found.hasField||found.hasOpener))return{frame,found};
  }
  return null;
 };
 const TOTAL=`(function(){var f=(${couponsPageTools.toString()})().total();return f?f.value:null})()`;
 const state=p=>{
  const value=saved(),list=effectiveList(value);
  return{enabled:value.enabled,disabledSites:p?.private?[]:value.disabledSites,
   list:listMeta(list),listCheckedAt:value.listCheckedAt,private:!!p?.private,
   canUpdate:!!(getFeedUrl&&getFeedUrl()),sources:sources.meta()};
 };
 handle('coupons-state',p=>state(p));
 // The shell asks every few seconds; a page is scanned once per address, and re-scanned only while its address
 // itself says checkout (a multi-step checkout changes under one address) or when asked deep (manual open).
 let probeCache={key:'',result:null};
 handle('coupons-probe',async(p,arg)=>{
  const value=saved();
  const{wc,url,host}=activePage(p);
  if(!wc||!host)return{ok:false,error:'no-page'};
  const base={ok:true,host,enabled:value.enabled,disabled:siteDisabled(value,host),
   checkoutUrl:checkoutUrl(url)};
  if(!value.enabled||base.disabled)return{...base,checkout:false,hasField:false,hasOpener:false};
  const key=(p?.activeId||'')+'|'+url;
  // Owner 2026-12-12 (AliExpress «طلع بس متأخر» and kept saying «لم أجد حقل»): a checkout draws its coupon box late,
  // and the first scan's answer was kept for the whole address. Only a finished answer (field and total both found,
  // or no checkout at all) is kept; a half-found checkout is scanned again on every poll.
  if(!arg?.deep&&!base.checkoutUrl&&probeCache.key===key&&probeCache.result)
   return{...base,...probeCache.result};
  const found=await runInPage(wc,PROBE);
  // Owner 2026-12-12: nothing in the page itself, so look in its cross-origin frames before saying so.
  const inFrame=found&&(found.hasField||found.hasOpener)?null:await findFrame(wc);
  const frameFound=inFrame?.found||null;
  const total=found?.total??frameFound?.total??null;
  const hasField=!!(found?.hasField||frameFound?.hasField);
  const hasOpener=!hasField&&!!(found?.hasOpener||frameFound?.hasOpener);
  // A closed coupon box («أدخل الكود هنا», Amazon's switch) makes a checkout only on a checkout address, so a product
  // page that mentions a coupon never shows the button.
  const checkout=!!found?.checkout||!!frameFound?.checkout||(hasField&&total!=null)||(hasOpener&&total!=null&&base.checkoutUrl);
  const result={checkout,hasField,hasOpener,total,currency:found?.currency||frameFound?.currency||''};
  probeCache=result.checkout&&!(result.hasField&&result.total!=null)?{key:'',result:null}:{key,result};
  // A checkout: have the coupon sites' codes ready by the time «جرّب الأكواد» is pressed (background, at most every 12 h).
  if(result.checkout&&sources.stale())void refreshSources(p,0);
  return{...base,...result};
 });
 // A field in a cross-origin frame whose total is only in the top page: the main process types each code there,
 // reads the top page's total until it settles, and keeps the best code or empties the field again.
 const tryAcrossFrames=async(wc,frame,codes)=>{
  const toolsSrc=couponsPageTools.toString();
  const prep=await runInFrame(frame,`(${couponsPageTry.toString()})(${toolsSrc},[],{noTotal:true})`,15000);
  if(!prep||!prep.ok)return prep&&typeof prep==='object'?prep:{ok:false,error:'page-changed'};
  const readTotal=async()=>{const value=await runInPage(wc,TOTAL);return typeof value==='number'?value:null};
  const original=await readTotal();
  if(original==null)return{ok:false,error:'no-total'};
  const topTools=await runInPage(wc,PROBE);
  const currency=topTools?.currency||'';
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const settle=async before=>{
   let last=await readTotal(),stable=0;
   for(let i=0;i<10;i++){
    await pause(220);
    const now=await readTotal();
    if(now!==last){last=now;stable=0;continue}
    stable++;
    if(stable>=2&&(now!==before||i>=4))break;
   }
   return last;
  };
  const step=(action,code)=>runInFrame(frame,`(${couponsPageStep.toString()})(${toolsSrc},${JSON.stringify(action)},${JSON.stringify(code||'')})`,6000);
  const trials=[];
  for(const code of codes){
   await step('fill',code);
   trials.push({code,total:await settle(original)});
   await step('clear');
  }
  let best=bestTrial(original,trials);
  if(best){
   await step('fill',best.code);
   const kept=await settle(original);
   if(kept==null||Math.abs(kept-best.total)>0.01)best=null;
  }
  let restored=true;
  if(!best){await step('clear');const back=await settle(null);restored=back==null||Math.abs(back-original)<=0.01}
  return{ok:true,original,currency,best,tried:trials.length,restored};
 };
 handle('coupons-try',async p=>{
  const value=saved();
  if(!value.enabled)return{ok:false,error:'disabled'};
  const{wc,host,url}=activePage(p);
  if(!wc||!host)return{ok:false,error:'no-page'};
  if(siteDisabled(value,host))return{ok:false,error:'site-disabled',host};
  if(sources.stale()||sources.busy?.())await refreshSources(p,8000); // joins a refresh in flight; never holds the trial more than 8 s
  const sourced=sources.codesFor(url,host,MAX_CODES);
  const top=await runInPage(wc,PROBE);
  const inFrame=top&&(top.hasField||top.hasOpener)?null:await findFrame(wc);
  // The store's own listed codes first (owner 2026-12-12, noon), then the list's.
  const pageCodes=inFrame?inFrame.found.pageCodes:top?.pageCodes;
  const listed=(Array.isArray(pageCodes)?pageCodes:[]).map(x=>String(x).trim()).filter(x=>/^[A-Za-z0-9\u0621-\u064A_-]{4,20}$/.test(x));
  const codes=[...new Set([...listed,...codesForHost(effectiveList(value),host,sourced.map(x=>x.code))])].slice(0,MAX_CODES+listed.length);
  if(!codes.length)return{ok:false,error:'no-codes',host};
  const code=`(${couponsPageTry.toString()})(${couponsPageTools.toString()},${JSON.stringify(codes)})`;
  let result;
  if(!inFrame)result=await runInPage(wc,code);
  else if(inFrame.found.total!=null)result=await runInFrame(inFrame.frame,code,120000); // field and total in that frame
  else result=await tryAcrossFrames(wc,inFrame.frame,codes);
  if(!result||typeof result!=='object')return{ok:false,error:'page-changed',host};
  // Which coupon sites published the code that won (their names are credited in the popover, CC BY 4.0).
  if(result.best){const from=sourced.find(x=>x.code.toUpperCase()===String(result.best.code).toUpperCase());
   result.best={...result.best,sources:from?from.sources:[]}}
  return{...result,host,inFrame:!!inFrame,sourced:sourced.length};
 });
 handle('coupons-settings',(_p,patch)=>{
  const value=saved();
  if(patch&&typeof patch.enabled==='boolean')value.enabled=patch.enabled;
  const disable=cleanHost(patch?.disableSite),enable=cleanHost(patch?.enableSite);
  if(disable&&!value.disabledSites.includes(disable))value.disabledSites.push(disable);
  if(enable)value.disabledSites=value.disabledSites.filter(host=>host!==enable);
  if(patch?.clearDisabled)value.disabledSites=[];
  const result=save(value);
  return result.ok?{ok:true,state:state(_p)}:result;
 });
 // The signed list update, on the browser update feed's pattern: coupons.json sits next to latest.json in the
 // same published folder, coupons.json.sig is its detached Ed25519 signature, verified with the same public
 // key before anything is saved. No feed configured means the bundled list stays; nothing is sent either way.
 handle('coupons-update',async p=>{
  const feed=getFeedUrl?getFeedUrl():'';
  // «تحديث قائمة الأكواد» also fetches the coupon sites' catalogues again; either one succeeding is an update.
  const fresh=await refreshSources(p,20000);
  const sourcesOk=!!fresh?.sources?.some(s=>s&&s.ok);
  if(!feed)return sourcesOk?{ok:true,updated:true,state:state(p)}:{ok:false,error:'fetch-failed'};
  let listUrl,sigUrl;
  try{
   listUrl=new URL('coupons.json',feed).href;
   sigUrl=new URL('coupons.json.sig',feed).href;
   if(new URL(listUrl).protocol!=='https:')return{ok:false,error:'no-feed'};
  }catch{return{ok:false,error:'no-feed'}}
  try{
   const [listResponse,sigResponse]=await Promise.all([fetch(listUrl),fetch(sigUrl)]);
   if(!listResponse?.ok||!sigResponse?.ok)return sourcesOk?{ok:true,updated:true,state:state(p)}:{ok:false,error:'fetch-failed'};
   const bytes=Buffer.from(await listResponse.arrayBuffer());
   if(bytes.length>1024*1024)return{ok:false,error:'too-large'};
   const signature=await sigResponse.text();
   if(!verifyDetached(bytes,signature,readPublicKey(publicKeyFile)))return{ok:false,error:'bad-signature'};
   const list=normalizeList(JSON.parse(bytes.toString('utf8')));
   if(!list)return{ok:false,error:'bad-list'};
   const value=saved(),current=effectiveList(value);
   value.listCheckedAt=Date.now();
   if(list.version<=current.version){
    save(value);
    return{ok:true,updated:sourcesOk,state:state(p)};
   }
   value.list=list;
   const result=save(value);
   return result.ok?{ok:true,updated:true,state:state(p)}:result;
  }catch{return sourcesOk?{ok:true,updated:true,state:state(p)}:{ok:false,error:'fetch-failed'}}
 });
 return{state,sources};
}
module.exports={normalize,normalizeList,effectiveList,codesForHost,siteDisabled,checkoutUrl,
 parseMoney,bestTrial,registerCouponsIpc,PROBE,couponsPageTools,couponsPageTry,MAX_CODES};
