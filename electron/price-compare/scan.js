/* global NodeFilter -- runs inside the store page (compare window), where NodeFilter exists */
'use strict';
// Reads product listings out of a store page, two ways from one source:
//  - in Node, from fetched HTML or JSON (an API reply, JSON-LD, __NEXT_DATA__, the Next.js app-router stream, any
//    inline JSON state), and
//  - inside a hidden compare window, where the same code also walks the page's live state objects and, when a store
//    ships no data at all, the product cards it drew (a repeated element with a link and a price).
// The factory below is self-contained on purpose: its source is injected into the compare window as a string, so it
// may not refer to anything outside its own body.
function scannerFactory(){
 const AR_DIGITS='٠١٢٣٤٥٦٧٨٩',FA_DIGITS='۰۱۲۳۴۵۶۷۸۹';
 const latinDigits=value=>String(value==null?'':value).replace(/[٠-٩]/g,d=>String(AR_DIGITS.indexOf(d))).replace(/[۰-۹]/g,d=>String(FA_DIGITS.indexOf(d))).replace(/٫/g,'.').replace(/٬/g,',');
 const clean=(value,limit)=>String(value==null?'':value).replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#0?39;|&apos;/g,"'").replace(/&nbsp;|\u00a0/g,' ').replace(/\s+/g,' ').trim().slice(0,limit||240);
 function priceValue(raw){
  if(typeof raw==='number')return isFinite(raw)&&raw>0&&raw<1e9?Math.round(raw*100)/100:null;
  let text=latinDigits(raw).replace(/[^0-9.,]/g,'').replace(/^[.,]+|[.,]+$/g,'');
  if(!text)return null;
  const dot=text.lastIndexOf('.'),comma=text.lastIndexOf(',');
  if(dot>=0&&comma>=0)text=dot>comma?text.replace(/,/g,''):text.replace(/\./g,'').replace(',','.');
  else if(comma>=0){const after=text.length-comma-1;text=after===3&&comma>0&&text.indexOf('.')<0?text.replace(/,/g,''):text.replace(',','.')}
  else if((text.match(/\./g)||[]).length>1)text=text.replace(/\.(?=.*\.)/g,'');
  const value=parseFloat(text);
  return isFinite(value)&&value>0&&value<1e9?Math.round(value*100)/100:null;
 }
 const stockOf=value=>{
  if(value===true||value===1)return true;
  if(value===false||value===0)return false;
  const label=String(value==null?'':value).toLowerCase();
  if(!label)return null;
  if(/out.?of.?stock|sold.?out|discontinued|unavailable|not.?available|\boos\b|غير متوفر|نفذ|نفدت?/.test(label))return false;
  if(/in.?stock|instock|limitedavailability|onlineonly|preorder|back.?order|available|^true$|متوفر/.test(label))return true;
  return null;
 };
 const CURRENCY=/(?:\bSAR\b|ر\.?\s?س\.?|[﷼\u20c1]|ريال|\bAED\b|د\.?\s?إ|درهم|\bUSD\b|US\s?\$|\$|\bEUR\b|€|\bTRY\b|TL|₺|\bGBP\b|£)/i;
 const currencyCode=value=>{
  const text=String(value||'');
  if(/^[A-Za-z]{3}$/.test(text.trim()))return text.trim().toUpperCase();
  if(/SAR|ر\.?\s?س|[﷼\u20c1]|ريال/i.test(text))return 'SAR';
  if(/AED|د\.?\s?إ|درهم/i.test(text))return 'AED';
  if(/USD|US\s?\$|\$/.test(text))return 'USD';
  if(/EUR|€/.test(text))return 'EUR';
  if(/TRY|TL|₺/.test(text))return 'TRY';
  if(/GBP|£/.test(text))return 'GBP';
  return '';
 };
 const pick=(obj,keys)=>{for(const key of keys){if(obj[key]!=null&&obj[key]!=='')return obj[key]}return null};
 const NAME_KEYS=['name_ar','nameAr','full_name_ar','title_ar','titleAr','displayNameAr','productNameAr','name','title','productName','product_name','displayName','display_name','full_name_en','name_en','nameEn','label','value'];
 const PRICE_KEYS=['final_price','finalPrice','sellingPrice','selling_price','salePrice','sale_price','special_price','specialPrice','offerPrice','offer_price','discountedPrice','discounted_price','display_price','displayPrice','currentPrice','current_price','priceValue','price_value','amount','price','priceAmount','salesPrice','prices_with_tax','prices','priceInfo','pricing','offers','offer','lowPrice','minPrice','min_price','regularPrice','regular_price','basePrice','base_price'];
 const URL_KEYS=['url_ar','urlAr','absolute_url','absoluteUrl','productUrl','product_url','pipUrl','pdpUrl','pdp_url','canonicalUrl','canonical_url','url','link','href','permalink','productLink','share_url','slug','url_key','urlKey','seo_url','path'];
 const GTIN_KEYS=['gtin','gtin13','gtin12','gtin14','gtin8','ean','ean13','EAN','barcode','barCode','bar_code','bar_code1','upc','UPC','gtin_code'];
 const IMAGE_KEYS=['image','image_url','imageUrl','imageURL','img','thumbnail','thumbnailUrl','mainImageUrl','picture','images','media'];
 function priceFrom(value,depth){
  if(value==null||depth>3)return null;
  if(typeof value==='number'||typeof value==='string')return{price:priceValue(value),currency:typeof value==='string'?currencyCode(value):''};
  if(Array.isArray(value)){for(const entry of value.slice(0,4)){const found=priceFrom(entry,depth+1);if(found&&found.price)return found}return null}
  if(typeof value==='object'){
   const code=value.priceCurrency||value.currency||value.currencyCode||value.currency_code||'';
   for(const key of ['SAR','sar'])if(value[key])return priceFrom(value[key],depth+1);
   const inner=pick(value,['final_price','finalPrice','sellingPrice','salePrice','sale_price','special_price','specialPrice','discounted_price','discountedPrice','offerPrice','price','value','amount','numeral','current','default','lowPrice','centAmount','formattedValue','formatted']);
   const found=priceFrom(inner,depth+1);
   if(found&&found.price){
    if(value.centAmount!=null&&inner===value.centAmount)found.price=Math.round(found.price)/100;
    return{price:found.price,currency:currencyCode(code)||found.currency}}
  }
  return null;
 }
 function brandFrom(value){
  if(!value)return '';
  if(typeof value==='string')return clean(value,60);
  if(Array.isArray(value))return brandFrom(value[0]);
  if(typeof value==='object')return clean(value.name||value.nameEn||value.name_en||value.label||value.title||'',60);
  return '';
 }
 function imageFrom(value){
  if(!value)return '';
  if(typeof value==='string')return /^(https?:)?\/\//.test(value)?value:'';
  if(Array.isArray(value))return imageFrom(value[0]);
  if(typeof value==='object')return imageFrom(value.url||value.src||value.contentUrl||value.image||'');
  return '';
 }
 function absolute(value,base){
  if(!value||typeof value!=='string')return '';
  try{
   const url=new URL(value.trim(),base||undefined);
   if(url.protocol!=='http:'&&url.protocol!=='https:')return '';
   url.hash='';
   return url.href;
  }catch{return ''}
 }
 const gtinOf=value=>{const digits=latinDigits(Array.isArray(value)?value[0]:value).replace(/\D/g,'');return digits.length>=8&&digits.length<=14?digits:''};
 // One listing object to a candidate: a name, a price or a link, and whatever identity it carries.
 function candidate(obj,base,inherit){
  if(!obj||typeof obj!=='object'||Array.isArray(obj))return null;
  const nameRaw=pick(obj,NAME_KEYS);
  const title=typeof nameRaw==='string'?clean(nameRaw,200):'';
  if(!title||title.length<3||/^https?:/.test(title))return null;
  let priced=null;
  for(const key of PRICE_KEYS){if(obj[key]==null)continue;priced=priceFrom(obj[key],0);if(priced&&priced.price)break;priced=null}
  let url=inherit&&inherit.link?absolute(inherit.link(obj)||'',base):'';
  for(const key of url?[]:URL_KEYS){
   const raw=obj[key];
   if(typeof raw!=='string'||!raw||raw.length>600)continue;
   if((key==='slug'||key==='url_key'||key==='urlKey')&&!/\//.test(raw))continue;
   if(/\.(?:jpe?g|png|webp|gif|svg)(?:\?|$)/i.test(raw))continue;
   url=absolute(raw,base);if(url)break;
  }
  if(!priced&&!url)return null;
  const offers=obj.offers&&typeof obj.offers==='object'?(Array.isArray(obj.offers)?obj.offers[0]:obj.offers):null;
  let available=null;
  for(const key of ['availability','available','inStock','in_stock','is_in_stock','isInStock','inStockFlag','stock_status','stockStatus','isAvailable','is_available','status']){
   if(obj[key]==null)continue;
   const raw=obj[key];
   const state=typeof raw==='object'&&!Array.isArray(raw)?stockOf(raw.is_in_stock!=null?raw.is_in_stock:raw.status):Array.isArray(raw)?stockOf(raw[0]&&(raw[0].status||raw[0])):stockOf(raw);
   if(state!=null){available=state;break}
  }
  if(available==null&&offers)available=stockOf(offers.availability);
  if(!url&&offers&&typeof offers.url==='string')url=absolute(offers.url,base);
  let gtin='';
  for(const key of GTIN_KEYS){if(obj[key]!=null){gtin=gtinOf(obj[key]);if(gtin)break}}
  const meta=[obj.metadata,obj.attributes,obj.data].find(entry=>entry&&typeof entry==='object'&&!Array.isArray(entry))||null;
  if(!gtin&&meta)for(const key of GTIN_KEYS){if(meta[key]!=null){gtin=gtinOf(meta[key]);if(gtin)break}}
  const brand=brandFrom(obj.brand||obj.brandEn||obj.brand_en||obj.brandName||obj.brand_name||obj.manufacturer||obj.brands_en||(meta&&meta.brand)||(inherit&&inherit.brand)||'');
  const mpn=clean(obj.mpn||obj.MPN||obj.modelNumber||obj.model_number||obj.model||(meta&&(meta.mpn||meta.model))||'',60);
  const sku=clean(obj.sku||obj.SKU||obj.productCode||obj.product_code||obj.itemNo||obj.id||'',60);
  let image='';
  for(const key of IMAGE_KEYS){if(obj[key]){image=imageFrom(obj[key]);if(image)break}}
  const currency=(priced&&priced.currency)||currencyCode(obj.currency||obj.priceCurrency||obj.currencyCode||(offers&&offers.priceCurrency)||'');
  const extra=clean(obj.size||obj.variant||obj.packSize||obj.pack_size||obj.itemMeasureReferenceText||'',40);
  return{title:extra&&title.indexOf(extra)<0?clean(title+' '+extra,220):title,url,price:priced?priced.price:null,currency,available,
   image:absolute(image,base),gtin,brand,mpn:typeof mpn==='string'?mpn:'',sku:typeof sku==='string'?sku:''};
 }
 // Walks any JSON value and keeps the objects that read as product listings; a product whose variants carry the
 // prices (pack sizes, colours) yields one candidate per variant.
 function fromJson(value,base,options){
  const out=[],seen=new Set();
  const opts=options||{};
  const stack=[[value,0,null]];
  let visited=0;
  while(stack.length&&visited<60000&&out.length<200){
   const [node,depth,parent]=stack.pop();visited++;
   if(!node||typeof node!=='object'||seen.has(node)||depth>40)continue;
   seen.add(node);
   if(Array.isArray(node)){for(let i=node.length-1;i>=0;i--)stack.push([node[i],depth+1,parent]);continue}
   const variants=['varieties','variants','variations','skus','children'].map(key=>node[key]).find(list=>Array.isArray(list)&&list.length&&list.some(entry=>entry&&typeof entry==='object'));
   const self=candidate(node,base,{brand:brandFrom(node.brand)||(parent&&parent.brand)||'',link:opts.link});
   const title=typeof node.name==='string'?node.name:typeof node.title==='string'?node.title:'';
   if(variants&&title){
    let any=false;
    for(const variant of variants.slice(0,12)){
     if(!variant||typeof variant!=='object')continue;
     const merged=candidate(Object.assign({},node,variant,{name:title,title,id:node.id,size:null,varieties:null,variants:null}),base,{brand:brandFrom(node.brand),link:opts.link});
     if(merged&&merged.price){
      const size=variant.size!=null?clean(variant.size+(variant.unit?" "+variant.unit:""),40):"";
      if(size&&merged.title.indexOf(size)<0)merged.title=clean(merged.title+' '+size,220);
      out.push(merged);any=true;
     }
    }
    if(any)continue;
   }
   if(self&&(self.price||opts.allowNoPrice)&&(self.url||opts.allowNoUrl)){out.push(self);continue}
   const keys=Object.keys(node);
   for(let i=keys.length-1;i>=0;i--){const child=node[keys[i]];if(child&&typeof child==='object')stack.push([child,depth+1,self||parent])}
  }
  return dedupe(out);
 }
 function dedupe(list){
  const seen=new Set(),out=[];
  for(const entry of list){
   const key=(entry.url||'')+'|'+entry.title+'|'+(entry.price||'');
   if(seen.has(key))continue;seen.add(key);out.push(entry);
  }
  return out;
 }
 const unescapeHtml=text=>String(text).replace(/&quot;/g,'"').replace(/&#x27;|&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
 // Pulls a balanced JSON value out of text that starts at `at` (an opening brace or bracket).
 function balanced(text,at){
   let depth=0,inString=false;
  for(let i=at;i<text.length&&i-at<3000000;i++){
   const c=text[i];
   if(inString){if(c==='\\'){i++;continue}if(c==='"')inString=false;continue}
   if(c==='"'){inString=true;continue}
   if(c==='{'||c==='[')depth++;
   else if(c==='}'||c===']'){depth--;if(depth===0)return text.slice(at,i+1)}
  }
  return '';
 }
 // Every JSON blob a server-rendered store page carries: JSON-LD, __NEXT_DATA__ and other JSON script tags, the
 // Next.js app-router stream (self.__next_f), and list-shaped arrays inside it ("products":[...] and friends).
 function jsonBlobs(html){
  const blobs=[];
  const text=String(html||'');
  for(const match of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
   const attrs=match[1]||'',body=match[2]||'';
   if(/application\/(?:ld\+)?json/i.test(attrs)||/id=["']__NEXT_DATA__["']/i.test(attrs)){
    try{blobs.push(JSON.parse(body.trim()))}catch{try{blobs.push(JSON.parse(unescapeHtml(body.trim())))}catch{}}
   }
  }
  let stream='';
  for(const match of text.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)){
   try{stream+=JSON.parse('"'+match[1]+'"')}catch{}
  }
  const lists=stream+'\n'+text.replace(/<script\b[^>]*application\/(?:ld\+)?json[^>]*>[\s\S]*?<\/script>/gi,'');
  const re=/"(products|items|hits|results|initialProducts|productList|product_list|searchResults|docs|records|data|list|catalog|entries|productsData|plpProducts)"\s*:\s*\[/g;
  let match,count=0;
  while((match=re.exec(lists))&&count<40){
   const at=match.index+match[0].length-1;
   const chunk=balanced(lists,at);
   if(chunk.length<40){continue}
   try{blobs.push(JSON.parse(chunk));count++}catch{}
   re.lastIndex=at+Math.max(1,chunk.length);
  }
  return blobs;
 }
 function fromHtml(html,base,options){
  const out=[];
  for(const blob of jsonBlobs(html))out.push(...fromJson(blob,base,options));
  return dedupe(out);
 }
 // In a compare window: the page's own state objects, then its drawn product cards.
 function fromDocument(options){
  const base=location.href,out=[];
  try{out.push(...fromHtml(document.documentElement.outerHTML,base,options))}catch{}
  for(const key of ['__NEXT_DATA__','__NUXT__','__INITIAL_STATE__','__PRELOADED_STATE__','__APOLLO_STATE__','__STATE__','__APP_STATE__','INITIAL_DATA','__remixContext']){
   try{if(window[key]&&typeof window[key]==='object')out.push(...fromJson(window[key],base,options))}catch{}
  }
  if(out.length<3)out.push(...fromCards(base));
  return dedupe(out).slice(0,80);
 }
 // A store with no data on the page: find repeated elements that each hold one product link and one price.
 function fromCards(base){
  const priceRe=/(?:(?:SAR|ر\.?\s?س\.?|[﷼\u20c1]|ريال|AED|USD|\$|€|£|TL)\s*[0-9٠-٩][0-9٠-٩.,٬٫ \u00a0]{0,12}|[0-9٠-٩][0-9٠-٩.,٬٫]{0,12}\s*(?:SAR|ر\.?\s?س\.?|[﷼\u20c1]|ريال|AED|USD|TL|₺))/i;
  const links=Array.from(document.querySelectorAll('a[href]')).filter(a=>{
   const href=a.getAttribute('href')||'';
   if(!href||href[0]==='#'||/^(javascript|mailto|tel):/i.test(href))return false;
   const r=a.getBoundingClientRect();return r.width>30||r.height>10;
  });
  const cards=new Map();
  for(const a of links.slice(0,600)){
   let node=a,card=null;
   for(let i=0;i<6&&node&&node!==document.body;i++){
    const text=node.innerText||'';
    if(priceRe.test(text)&&text.length<700){card=node;break}
    node=node.parentElement;
   }
   if(!card||cards.has(card))continue;
   const text=card.innerText||'';
   const priceMatch=text.match(priceRe);
   const img=card.querySelector('img');
   const heading=card.querySelector('h1,h2,h3,h4,[class*="title" i],[class*="name" i],[data-testid*="title" i],[data-qa*="name" i]');
   const title=clean((heading&&heading.innerText)||(img&&img.getAttribute('alt'))||a.getAttribute('title')||a.innerText||'',200);
   if(!title||title.length<4||!priceMatch)continue;
   const struck=Array.from(card.querySelectorAll('s,del,strike,[class*="old" i],[class*="was" i],[class*="strike" i]')).map(n=>n.innerText||'').join(' ');
   let price=null;
   for(const m of text.matchAll(new RegExp(priceRe.source,'gi'))){if(struck.indexOf(m[0].trim())>=0)continue;price=priceValue(m[0]);if(price)break}
   cards.set(card,{title,url:absolute(a.getAttribute('href'),base),price,currency:currencyCode(priceMatch[0]),
    available:/غير متوفر|نفذت|out of stock|sold out/i.test(text)?false:null,image:img?absolute(img.currentSrc||img.src||img.getAttribute('data-src')||'',base):'',gtin:'',brand:'',mpn:'',sku:''});
  }
  return Array.from(cards.values()).filter(entry=>entry.url&&entry.price);
 }
 // A product page with no structured price: the first amount with a currency sign drawn after the page's main heading
 // (a struck-through old price is skipped).
 function shownPrice(){
  const heading=document.querySelector('h1');
  if(!heading)return null;
  const re=new RegExp(CURRENCY.source+'\\s*[0-9٠-٩][0-9٠-٩.,٬٫]*|[0-9٠-٩][0-9٠-٩.,٬٫]*\\s*'+CURRENCY.source,'i');
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  let after=false,seen=0,node;
  while((node=walker.nextNode())&&seen<400){
   if(!after){if(heading.contains(node))after=true;continue}
   seen++;
   const holder=node.parentElement;
   if(!holder||holder.closest('s,del,strike,[class*="old" i],[class*="was" i]'))continue;
   const text=(holder.innerText||node.textContent||'').trim();
   if(text.length>40)continue;
   const m=text.match(re);
   if(m){const price=priceValue(m[0]);if(price)return{price,currency:currencyCode(m[0])}}
  }
  return null;
 }
 return{priceValue,latinDigits,clean,stockOf,currencyCode,candidate,fromJson,fromHtml,jsonBlobs,fromDocument,fromCards,shownPrice,absolute,dedupe,balanced,CURRENCY};
}
const scanner=scannerFactory();
module.exports={...scanner,scannerFactory};
