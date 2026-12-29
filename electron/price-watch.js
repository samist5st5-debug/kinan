'use strict';
// Price watcher (ui/app-price-watch.js, Settings › Add-ons › Price watcher). One list of products per profile:
// a product is added from the page the user is reading or from a link, and every check reads its price again
// (JSON-LD offers, product meta tags, then the visible itemprop=price). Checks run when asked and, while the
// add-on is on, on each product's own schedule; the base interval is the user's choice and a shop that keeps
// failing backs off up to a day. A lower price, a reached target price, or a product back in stock updates the
// entry and raises one desktop notification per check.
// Price compare (electron/price-compare/): when a product is added, its identity (barcode, part number, brand, model,
// image, kind) is read from the page and other stores are searched for the same product; each store's offer is kept on
// the item (item.offers), checked again with the product on its schedule, and a lower price at any store alerts like the
// product's own. The country and city (stock, Extra's prices) come from the weather card or the IP, never a setting.
// A private window never reads nor writes the saved list: its toolbar shows the empty state and every write is
// refused (the channel policy denies them as well).
const {liveContents}=require('./page-state.js');
const compareRegistry=require('./price-compare/stores/index.js');
const scan=require('./price-compare/scan.js');
const MAX_ITEMS=30;
const INTERVALS=[60,180,360,720,1440];
const MIN_DROPS=[0,1,2,3,5,10];
const HISTORY_MAX=48;
const HISTORY_GAP=6*60*60000;
const CHECK_TIMEOUT=9000;
const TICK_MS=60000;
const BACKOFF_MAX=24*60*60000;
const OFFERS_MAX=24;
const REJECTED_MAX=40;
const SEARCH_STALE=10*60000;
const MATCHES=new Set(['sure','likely','confirmed']);
const COMPARE_STATUS=new Set(['idle','searching','done','error']);
const COMPARE_DEFAULTS=Object.freeze({enabled:true,stores:{}});
const DEFAULTS=Object.freeze({enabled:true,notify:true,minDrop:0,intervalMinutes:360,lastCheck:0,compare:COMPARE_DEFAULTS,items:[]});
const STATUS=new Set(['ok','unavailable','error','outofstock']);

const round2=value=>Math.round(value*100)/100;
function priceValue(raw){
 if(typeof raw==='number')return Number.isFinite(raw)&&raw>0&&raw<1e9?round2(raw):null;
 const text=String(raw==null?'':raw).replace(/[^0-9.,]/g,'').replace(/^[.,]+|[.,]+$/g,'');
 if(!text)return null;
 let normalized=text;
 const dot=text.lastIndexOf('.'),comma=text.lastIndexOf(',');
 if(dot>=0&&comma>=0){
  normalized=dot>comma?text.replace(/,/g,''):text.replace(/\./g,'').replace(',','.');
 }else if(comma>=0){
  const after=text.length-comma-1;
  normalized=after===3&&comma>0&&text.indexOf('.')<0?text.replace(/,/g,''):text.replace(',','.');
 }
 const value=parseFloat(normalized);
 return Number.isFinite(value)&&value>0&&value<1e9?round2(value):null;
}
function text(value,limit){
 const clean=String(value==null?'':value).replace(/\s+/g,' ').trim();
 return clean.slice(0,limit);
}
function httpURL(value){
 try{
  const url=new URL(String(value||''));
  if(url.protocol!=='http:'&&url.protocol!=='https:')return null;
  url.hash='';
  return url.href;
 }catch{return null}
}
function currency(value){
 const code=String(value||'').toUpperCase().replace(/[^A-Z]/g,'').slice(0,3);
 return code.length===3?code:'';
}
function itemId(value){
 if(typeof value==='string'&&/^[A-Za-z0-9_-]{4,64}$/.test(value))return value;
 return 'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
}
function stamp(value){return Number.isFinite(value)&&value>0?Math.trunc(value):0}
// schema.org/OutOfStock, "Sold out" and the common shop labels read as out of stock; InStock, preorder and
// backorder are still buyable. "unavailable" contains "available", so the out-of-stock test runs first.
function availability(value){
 const label=String(value==null?'':value).toLowerCase();
 if(!label)return null;
 if(/out.?of.?stock|sold.?out|discontinued|unavailable|\boos\b/.test(label))return false;
 if(/in.?stock|instock|limitedavailability|onlineonly|preorder|back.?order|available/.test(label))return true;
 return null;
}
function normalizeHistory(raw,price,fallbackAt){
 const history=[];
 for(const point of Array.isArray(raw)?raw:[]){
  const value=priceValue(point&&point.price);
  if(value==null)continue;
  history.push({at:stamp(point.at)||fallbackAt,price:value});
  if(history.length>=HISTORY_MAX)break;
 }
 if(!history.length&&price!=null&&fallbackAt)history.push({at:fallbackAt,price});
 return history;
}
function normalizeIdentity(raw){
 const value=raw&&typeof raw==='object'?raw:{};
 const gtin=String(value.gtin==null?'':value.gtin).replace(/\D/g,'');
 return{gtin:gtin.length>=8&&gtin.length<=14?gtin:'',mpn:text(value.mpn,60),sku:text(value.sku,60),brand:text(value.brand,60),
  model:text(value.model,80),image:httpURL(value.image)||'',category:text(value.category,160),
  kind:compareRegistry.KINDS.includes(value.kind)?value.kind:''};
}
// One store's offer for the product. A store the registry no longer knows is dropped; its history is kept like the item's.
function normalizeOffer(raw){
 if(!raw||typeof raw!=='object'||!compareRegistry.byId.has(raw.store))return null;
 const url=httpURL(raw.url);
 if(!url)return null;
 const price=priceValue(raw.price);
 const checkedAt=stamp(raw.checkedAt);
 return{store:raw.store,url,title:text(raw.title,220),price,previous:priceValue(raw.previous),currency:currency(raw.currency),
  available:raw.available!==false,match:MATCHES.has(raw.match)?raw.match:'likely',reason:text(raw.reason,24).replace(/[^a-z-]/g,''),
  score:Number.isFinite(raw.score)?Math.max(0,Math.min(1,Math.round(raw.score*100)/100)):0,image:httpURL(raw.image)||'',
  status:raw.status==='error'?'error':'ok',failures:Number.isFinite(raw.failures)?Math.min(10,Math.max(0,Math.trunc(raw.failures))):0,
  notifiedPrice:priceValue(raw.notifiedPrice),checkedAt,history:normalizeHistory(raw.history,price,checkedAt)};
}
function normalizeCompareState(raw,now){
 const value=raw&&typeof raw==='object'?raw:{};
 let status=COMPARE_STATUS.has(value.status)?value.status:'idle';
 const at=stamp(value.at);
 // A search the app was closed in the middle of is not still running.
 if(status==='searching'&&(!at||now-at>SEARCH_STALE))status='error';
 return{status,at,searched:Number.isFinite(value.searched)?Math.max(0,Math.min(99,Math.trunc(value.searched))):0,
  found:Number.isFinite(value.found)?Math.max(0,Math.min(99,Math.trunc(value.found))):0,
  failed:Number.isFinite(value.failed)?Math.max(0,Math.min(99,Math.trunc(value.failed))):0,kind:compareRegistry.KINDS.includes(value.kind)||value.kind==='general'?value.kind:''};
}
function normalizeItem(raw){
 if(!raw||typeof raw!=='object')return null;
 const url=httpURL(raw.url);
 if(!url)return null;
 const price=priceValue(raw.price);
 const target=priceValue(raw.target);
 let host='';
 try{host=new URL(url).hostname.replace(/^www\./,'')}catch{return null}
 const out=raw.status==='outofstock'||raw.available===false;
 const available=!out;
 const status=out?'outofstock':STATUS.has(raw.status)&&raw.status!=='outofstock'?raw.status:(price!=null?'ok':'unavailable');
 const addedAt=stamp(raw.addedAt)||Date.now();
 const checkedAt=stamp(raw.checkedAt);
 const low=priceValue(raw.low);
 return{
  id:itemId(raw.id),
  url,
  site:text(host||raw.site,80),
  title:productName(text(raw.title||host,200))||host,
  price,
  previous:priceValue(raw.previous),
  low:low!=null?(price!=null?Math.min(low,price):low):price,
  currency:currency(raw.currency),
  target,
  targetHitAt:target!=null?stamp(raw.targetHitAt):0,
  notifiedPrice:priceValue(raw.notifiedPrice),
  available,
  status,
  notify:raw.notify!==false,
  addedAt,
  checkedAt,
  failures:Number.isFinite(raw.failures)?Math.min(10,Math.max(0,Math.trunc(raw.failures))):0,
  nextCheckAt:stamp(raw.nextCheckAt),
  history:normalizeHistory(raw.history,price,checkedAt||addedAt),
  identity:normalizeIdentity(raw.identity),
  offers:normalizeOffers(raw.offers,url),
  rejected:(Array.isArray(raw.rejected)?raw.rejected:[]).map(httpURL).filter(Boolean).slice(-REJECTED_MAX),
  compare:normalizeCompareState(raw.compare,Date.now())
 };
}
function normalizeOffers(raw,own){
 const seen=new Set([own]),out=[];
 for(const entry of Array.isArray(raw)?raw:[]){
  const offer=normalizeOffer(entry);
  if(!offer||seen.has(offer.url))continue;
  seen.add(offer.url);out.push(offer);
  if(out.length>=OFFERS_MAX)break;
 }
 return out;
}
function normalizeCompare(raw){
 const value=raw&&typeof raw==='object'?raw:{};
 // Store switches are gone (every store is searched); older saved ones are dropped on read.
 return{enabled:value.enabled!==false,stores:{}};
}
function normalize(value){
 const raw=value&&typeof value==='object'?value:{};
 const seen=new Set(),urls=new Set(),items=[];
 for(const entry of Array.isArray(raw.items)?raw.items:[]){
  const item=normalizeItem(entry);
  if(!item||seen.has(item.id)||urls.has(item.url))continue;
  seen.add(item.id);urls.add(item.url);items.push(item);
  if(items.length>=MAX_ITEMS)break;
 }
 return{
  enabled:raw.enabled!==false,
  notify:raw.notify!==false,
  minDrop:MIN_DROPS.includes(Number(raw.minDrop))?Number(raw.minDrop):DEFAULTS.minDrop,
  intervalMinutes:INTERVALS.includes(Number(raw.intervalMinutes))?Number(raw.intervalMinutes):DEFAULTS.intervalMinutes,
  lastCheck:stamp(raw.lastCheck),
  compare:normalizeCompare(raw.compare),
  items
 };
}

// Last resort for shops that publish no JSON-LD or product meta (Amazon, most grocery and marketplace sites): the price
// the shopper sees. It runs inside the page, so it is a real function whose source is spliced into EXTRACT.
// Candidates are visible-looking price elements outside struck-through / "was" / unit / instalment / discount nodes, and
// only text that carries a currency marker counts (so a bare "4" or a rating is never taken for a price).
function domPriceFallback(price,clean){
 var digits={'٠':0,'١':1,'٢':2,'٣':3,'٤':4,'٥':5,'٦':6,'٧':7,'٨':8,'٩':9};
 var latin=function(s){return String(s).replace(/[٠-٩]/g,function(d){return digits[d]}).replace(/٫/g,'.').replace(/٬/g,',')};
 var CUR=[['SAR',/SAR|\bSR\b|ر\.?\s?س|ريال/i],['AED',/AED|د\.?\s?إ|درهم/i],['KWD',/KWD|\bKD\b|د\.?\s?ك/i],
  ['QAR',/QAR|\bQR\b|ر\.?\s?ق/i],['BHD',/BHD|\bBD\b/i],['OMR',/OMR|ر\.?\s?ع/i],['EGP',/EGP|ج\.\s?م|جنيه|\bLE\b/i],['JOD',/JOD|\bJD\b/i],
  ['USD',/USD|US\$|\$/],['EUR',/EUR|€/],['GBP',/GBP|£/],['CNY',/CNY|RMB|¥|￥|元/],['INR',/INR|₹|\bRs\.?\b/i],['TRY',/TRY|₺/],['MAD',/MAD|د\.\s?م/]];
 var skip='del,s,strike,[class*="old" i],[class*="was" i],[class*="original" i],[class*="strike" i],[class*="compare" i],[class*="before" i],[class*="cross" i],[class*="instal" i],[class*="tabby" i],[class*="tamara" i],[class*="unit" i],[class*="save" i],[class*="discount" i],[class*="coupon" i],[class*="shipping" i],[class*="delivery" i],[class*="bundle" i],[class*="related" i],[class*="similar" i],[class*="recommend" i],[class*="carousel" i]';
 var sels=['#corePrice_feature_div .a-offscreen','.priceToPay .a-offscreen','.a-price:not(.a-text-price) .a-offscreen','#priceblock_ourprice','#priceblock_dealprice',
  '[data-testid*="price" i]','[data-test*="price" i]','[data-qa*="price" i]','[itemprop*="price" i]','[class*="price" i]','[id*="price" i]'];
 var best=null;
 for(var s=0;s<sels.length&&!best;s++){
  var nodes=document.querySelectorAll(sels[s]);
  for(var n=0;n<nodes.length&&n<80&&!best;n++){
   var el=nodes[n];
   // Only the node and its next few parents are checked: a far ancestor's class (a whole page layout) must not hide the price.
   var struck=false;
   try{for(var up=el,depth=0;up&&up.matches&&depth<4;up=up.parentElement,depth++)if(up.matches(skip)){struck=true;break}}catch{}
   if(struck)continue;
   var raw=clean(el.textContent,80);
   if(!raw||raw.length>60)continue;
   var text=latin(raw).replace(/[‎‏ ]/g,' '),code='';
   for(var c=0;c<CUR.length;c++)if(CUR[c][1].test(text)){code=CUR[c][0];break}
   // A label such as "Price 12.95" with no currency sign still counts; the currency is then left empty.
   var label=text.match(/(?:price|السعر)\s*:?\s*(\d[\d.,]*)\s*$/i);
   if(!code&&!label)continue;
   // With no currency the number is the one after the label ("Size 1L Price 12.95" is 12.95, not 1).
   var m=!code&&label?[label[1]]:text.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?/);
   var value=m&&price(m[0]);
   if(value)best={price:value,currency:code};
  }
 }
 return best;
}
// The product's identity for price compare, from the page's structured data: the schema.org Product (barcode, maker part
// number, SKU, brand, model, image, category), its breadcrumbs, and the product meta tags. Self-contained: it runs both
// here (on fetched HTML) and inside the page (EXTRACT below), given the parsed JSON-LD blocks and a meta reader.
function identityFactory(blobs,meta){
 var out={gtin:'',mpn:'',sku:'',brand:'',model:'',image:'',category:''},crumbs=[],seen=[];
 var str=function(v){if(v==null)return '';if(Array.isArray(v))return str(v[0]);if(typeof v==='object')return str(v.name||v['@value']||v.url||v.contentUrl||'');return String(v).replace(/\s+/g,' ').trim()};
 var isType=function(node,name){var t=node['@type'];return Array.isArray(t)?t.some(function(x){return String(x).indexOf(name)>=0}):String(t||'').indexOf(name)>=0};
 var walk=function(node,depth){
  if(!node||typeof node!=='object'||depth>12||seen.indexOf(node)>=0||seen.length>400)return;
  seen.push(node);
  if(Array.isArray(node)){for(var i=0;i<node.length;i++)walk(node[i],depth+1);return}
  if(isType(node,'Product')||isType(node,'ProductGroup')){
   var keys=['gtin13','gtin','gtin12','gtin14','gtin8','isbn'];
   for(var k=0;k<keys.length&&!out.gtin;k++){var g=str(node[keys[k]]).replace(/\D/g,'');if(g.length>=8&&g.length<=14)out.gtin=g}
   var offer=Array.isArray(node.offers)?node.offers[0]:node.offers;
   if(!out.gtin&&offer&&typeof offer==='object'){var og=str(offer.gtin13||offer.gtin||offer.gtin12).replace(/\D/g,'');if(og.length>=8&&og.length<=14)out.gtin=og}
   out.mpn=out.mpn||str(node.mpn);out.sku=out.sku||str(node.sku||node.productID);
   out.brand=out.brand||str(node.brand||node.manufacturer);out.model=out.model||str(node.model);
   out.image=out.image||str(node.image);out.category=out.category||str(node.category);
  }
  if(isType(node,'BreadcrumbList')&&Array.isArray(node.itemListElement)&&!crumbs.length){
   for(var b=0;b<node.itemListElement.length;b++){var el=node.itemListElement[b];var name=str(el&&(el.name||el.item&&el.item.name));if(name)crumbs.push(name)}
  }
  for(var key in node)if(node[key]&&typeof node[key]==='object')walk(node[key],depth+1);
 };
 for(var i=0;i<blobs.length;i++)walk(blobs[i],0);
 if(!out.gtin){var mg=String(meta('gtin13')||meta('gtin')||meta('product:upc')||meta('product:ean')||'').replace(/\D/g,'');if(mg.length>=8&&mg.length<=14)out.gtin=mg}
 out.mpn=out.mpn||meta('mpn')||meta('product:mfr_part_no');
 out.sku=out.sku||meta('sku')||meta('product:retailer_item_id');
 out.brand=out.brand||meta('product:brand')||meta('brand')||meta('og:brand');
 out.image=out.image||meta('og:image');
 out.category=out.category||meta('product:category')||crumbs.slice(1,-1).join(' / ')||crumbs.join(' / ');
 for(var f in out)out[f]=String(out[f]||'').slice(0,f==='category'||f==='image'?400:80);
 return out;
}
function identityFromHtml(html){
 const blobs=[];
 for(const block of String(html||'').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
  try{blobs.push(JSON.parse(block[1].trim()))}catch{}
 }
 const tags=String(html||'').match(/<meta\b[^>]*>/gi)||[];
 const meta=name=>{
  for(const tag of tags){
   const attr=key=>{const match=tag.match(new RegExp('\\b'+key+'\\s*=\\s*("([^"]*)"|\'([^\']*)\')','i'));return match?(match[2]??match[3]??''):''};
   if((attr('property')||attr('itemprop')||attr('name')).toLowerCase()===name)return scan.clean(attr('content'),400);
  }
  const itemprop=String(html||'').match(new RegExp('itemprop=["\']'+name+'["\'][^>]*content=["\']([^"\']+)["\']','i'));
  return itemprop?scan.clean(itemprop[1],400):'';
 };
 return normalizeIdentity(identityFactory(blobs,meta));
}

// Runs inside the page (isolated world): the price the reader already sees, never a second request.
const EXTRACT=`(function(){
 var clean=function(value,limit){return String(value==null?'':value).replace(/\\s+/g,' ').trim().slice(0,limit||240)};
 var price=function(raw){
  if(typeof raw==='number')return isFinite(raw)&&raw>0&&raw<1e9?Math.round(raw*100)/100:null;
  var text=String(raw==null?'':raw).replace(/[^0-9.,]/g,'').replace(/^[.,]+|[.,]+$/g,'');
  if(!text)return null;
  var dot=text.lastIndexOf('.'),comma=text.lastIndexOf(',');
  if(dot>=0&&comma>=0){if(dot>comma)text=text.replace(/,/g,'');else text=text.replace(/\\./g,'').replace(',','.')}
  else if(comma>=0){var after=text.length-comma-1;text=after===3&&comma>0&&text.indexOf('.')<0?text.replace(/,/g,''):text.replace(',','.')}
  var value=parseFloat(text);
  return isFinite(value)&&value>0&&value<1e9?Math.round(value*100)/100:null;
 };
 var out=/out.?of.?stock|sold.?out|discontinued|unavailable|\\boos\\b/i,stocky=/in.?stock|instock|limitedavailability|onlineonly|preorder|back.?order|available/i;
 var stock=null;
 var noteStock=function(value){var label=String(value==null?'':value);if(!label)return;if(out.test(label))stock=false;else if(stocky.test(label)&&stock!==false)stock=true};
 var found=null,seen=[];
 var walk=function(node){
  if(found||!node||typeof node!=='object'||seen.indexOf(node)>=0||seen.length>300)return;
  seen.push(node);
  var offers=node.offers||node.Offers;
  if(offers){
   var list=Array.isArray(offers)?offers:[offers];
   for(var i=0;i<list.length&&!found;i++){
    var offer=list[i];if(!offer||typeof offer!=='object')continue;
    noteStock(offer.availability);
    var value=price(offer.price!=null?offer.price:(offer.lowPrice!=null?offer.lowPrice:offer.highPrice));
    if(value)found={price:value,currency:clean(offer.priceCurrency||offer.currency,'3').toUpperCase()};
   }
  }
  for(var key in node)walk(node[key]);
 };
 var scripts=document.querySelectorAll('script[type="application/ld+json"]');
 for(var i=0;i<scripts.length&&!found;i++){
  try{walk(JSON.parse(scripts[i].textContent||''))}catch(e){}
 }
 var names=['product:price:amount','og:price:amount','price','product:price:currency'];
 var metas=document.querySelectorAll('meta[property],meta[itemprop],meta[name]');
 for(var m=0;m<metas.length&&!found;m++){
  var name=String(metas[m].getAttribute('property')||metas[m].getAttribute('itemprop')||metas[m].getAttribute('name')||'').toLowerCase();
  if(names.indexOf(name)<0)continue;
  var content=metas[m].getAttribute('content');
  if(name==='product:price:currency'||name==='currency')continue;
  var value=price(content);
  if(value){
   var code=document.querySelector('meta[property="product:price:currency"],meta[itemprop="priceCurrency"]');
   found={price:value,currency:clean(code&&(code.getAttribute('content')||code.getAttribute('value'))||'','3').toUpperCase()};
  }
 }
 var stockMeta=document.querySelector('meta[property="product:availability"],meta[property="og:availability"],meta[itemprop="availability"],meta[name="availability"]');
 if(stockMeta)noteStock(stockMeta.getAttribute('content')||stockMeta.getAttribute('value'));
 for(var e=0;e<3&&!found;e++){
  var items=document.querySelectorAll('[itemprop="price"],[data-price]');
  for(var n=0;n<items.length&&!found;n++){
   var node=items[n],raw=node.getAttribute('content')||node.getAttribute('data-price')||node.textContent;
   var value2=price(raw);
   if(value2){
    var cur=document.querySelector('[itemprop="priceCurrency"]');
    found={price:value2,currency:clean(cur&&(cur.getAttribute('content')||cur.textContent)||'','3').toUpperCase()};
   }
  }
 }
 if(!found){try{found=(${domPriceFallback.toString()})(price,clean)}catch(e){}}
 // No price and no schema.org availability: a "Sold out" label beside the product title still says it is out of stock.
 if(!found&&stock==null){
  var heading=document.querySelector('h1'),scope=heading&&heading.parentElement&&heading.parentElement.parentElement;
  if(scope&&/out of stock|sold out|غير متوفر|نفد/i.test(String(scope.innerText||'').slice(0,1500)))stock=false;
 }
 var og=document.querySelector('meta[property="og:title"]');
 var blobs=[];
 for(var j=0;j<scripts.length;j++){try{blobs.push(JSON.parse(scripts[j].textContent||''))}catch(e){}}
 var metaOf=function(name){
  var node=document.querySelector('meta[property="'+name+'"],meta[name="'+name+'"],meta[itemprop="'+name+'"],[itemprop="'+name+'"]');
  return node?clean(node.getAttribute('content')||node.getAttribute('value')||node.textContent||'',400):'';
 };
 var identity=null;
 try{identity=(${identityFactory.toString()})(blobs,metaOf)}catch(e){}
 var named=document.getElementById('productTitle');
 return{ok:!!found||stock===false,title:clean((named&&named.textContent)||(og&&og.getAttribute('content'))||document.title,200),url:location.href,
  price:found?found.price:null,currency:found?found.currency:'',available:stock!==false,identity:identity};
})()`;

// Background checks read the product page's HTML (no renderer): the same three sources, in the same order.
function priceFromHtml(html){
 if(typeof html!=='string'||!html)return null;
 let stock=null;
 const note=value=>{const state=availability(value);if(state!=null&&stock==null)stock=state};
 const walk=(node,seen)=>{
  if(!node||typeof node!=='object'||seen.has(node)||seen.size>300)return null;
  seen.add(node);
  const offers=node.offers||node.Offers;
  if(offers){
   for(const offer of(Array.isArray(offers)?offers:[offers])){
    if(!offer||typeof offer!=='object')continue;
    note(offer.availability);
    const value=priceValue(offer.price!=null?offer.price:(offer.lowPrice!=null?offer.lowPrice:offer.highPrice));
    if(value)return{price:value,currency:currency(offer.priceCurrency||offer.currency),available:availability(offer.availability)??true};
   }
  }
  for(const key of Object.keys(node)){
   const found=walk(node[key],seen);
   if(found)return found;
  }
  return null;
 };
 for(const block of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
  try{
   const found=walk(JSON.parse(block[1]),new Set());
   if(found)return found;
  }catch{}
 }
 const meta=(name)=>{
  for(const tag of html.match(/<meta\b[^>]*>/gi)||[]){
   const attr=key=>{
    const match=tag.match(new RegExp(key+'\\s*=\\s*("([^"]*)"|\'([^\']*)\')','i'));
    return match?(match[2]??match[3]??''):'';
   };
   const key=(attr('property')||attr('itemprop')||attr('name')).toLowerCase();
   if(key===name)return attr('content');
  }
  return'';
 };
 note(meta('product:availability')||meta('og:availability')||meta('availability'));
 const amount=priceValue(meta('product:price:amount')||meta('og:price:amount'));
 if(amount)return{price:amount,currency:currency(meta('product:price:currency')),available:stock!==false};
 const itemprop=html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i)?.[1]||
  html.match(/content=["']([^"']+)["'][^>]*itemprop=["']price["']/i)?.[1];
 const value=priceValue(itemprop);
 if(value!=null)return{price:value,currency:'',available:stock!==false};
 return stock===false?{price:null,currency:'',available:false}:null;
}
// A shop's page title wraps the product name in its slogan ("تسوق … أون لاين | كارفور السعودية", "… - تسوق … في بنده",
// "اشتري اونلاين … - امازون السعودية: … : سوبر ماركت"). Only the name is kept: it is shown, and it is what other stores are
// searched for. A " - " part without shop words ("iPhone 15 - 128GB") stays.
const SHOP_WORDS=/تسوق|اشتر|متجر|السعودية|أون ?لاين|اون ?لاين|online|shop|buy|store/i;
function productName(title){
 let name=String(title||'');
 const amazon=name.match(/(?:amazon|امازون|أمازون)[^:]{0,30}:\s*(.+)$/i);
 if(amazon)name=amazon[1].replace(/\s:\s[^:]*$/,'');
 name=name.split(/\s[|｜]\s/)[0];
 const parts=name.split(/\s[-–]\s/);
 while(parts.length>1&&SHOP_WORDS.test(parts[parts.length-1]))parts.pop();
 name=parts.join(' - ').replace(/^(?:تسوق|اشتري|اشتر|shop|buy)\s+/i,'').replace(/\s+(?:أون ?لاين|اون ?لاين|online)\s*$/i,'').trim();
 return name||String(title||'').trim();
}
function pageTitle(html){
 // Amazon's own product name first: its <title> wraps it in a site slogan that also spoils the search in other stores.
 const title=String(html||'').match(/<span[^>]+id=["']productTitle["'][^>]*>([^<]+)</i)?.[1]?.trim()||
  String(html||'').match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1]||
  String(html||'').match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'';
 return text(title.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'"),200);
}

async function readActivePage(p){
 const wc=liveContents(p?.tabs?.find(tab=>tab.id===p.activeId));
 if(!wc)return null;
 try{return await wc.executeJavaScriptInIsolatedWorld(1977,[{code:EXTRACT}])}catch{return null}
}

function pushHistory(item,at,price){
 if(price==null)return;
 const history=Array.isArray(item.history)?item.history:[];
 const last=history[history.length-1];
 if(last&&last.price===price&&at-last.at<HISTORY_GAP)return;
 history.push({at,price});
 if(history.length>HISTORY_MAX)history.splice(0,history.length-HISTORY_MAX);
 item.history=history;
}

// The fields a check owns: written back onto the item as it is in the store when the check ends, so a compare that
// finished meanwhile (its offers) or a target set meanwhile is never overwritten by the check's older copy.
const CHECK_FIELDS=['price','previous','low','currency','available','status','title','checkedAt','failures','nextCheckAt','history','targetHitAt','notifiedPrice'];
const OFFER_CHECK_FIELDS=['price','previous','currency','available','status','failures','checkedAt','history','notifiedPrice'];

// comparer: electron/price-compare/index.js createComparer(); readCompareProduct(url): a product page read in a hidden compare
// window (window-pool.js product() with EXTRACT), used when a store's page shows its price only in the browser.
function registerPriceWatchIpc({handle,getStore,storeWriter,fetch,readPage=null,NotificationImpl,nativeText,comparer=null,readCompareProduct=null,place=async()=>({country:'SA',city:''})}){
 const word=key=>{
  try{return nativeText?nativeText(key):key}catch{return key}
 };
 // The panel's store switches are drawn from the registry: every store's group and whether it is on by default.
 const catalog=compareRegistry.STORES.map(store=>({id:store.id,group:store.group,country:store.country,defaultOn:compareRegistry.defaultOn(store)}));
 // The person's country and city as last read (main.js: weather card, else IP), so the panel lists local stores first and
 // marks the rest as abroad, and a search knows the city for stock.
 let lastCountry='SA',lastCity='';
 const readPlace=()=>Promise.resolve().then(place).catch(()=>null).then(found=>{
  if(/^[A-Z]{2}$/.test(found?.country||''))lastCountry=found.country;
  lastCity=compareRegistry.cityOf(found?.city)||'';
  return{country:lastCountry,city:lastCity};
 });
 readPlace();
 const state=p=>{
  const saved=normalize(getStore().priceWatch);
  return p?.private?{...saved,items:[],private:true,catalog,country:lastCountry}:{...saved,catalog,country:lastCountry};
 };
 const save=next=>{
  const result=storeWriter.update({source:'price-watch',apply:s=>{
   const value=normalize(next);
   if(JSON.stringify(normalize(s.priceWatch))===JSON.stringify(value)&&s.priceWatch)return false;
   s.priceWatch=value;
  }});
  return result.ok||result.error==='unchanged'?{ok:true}:{ok:false,error:result.error||'saveFailed'};
 };
 const change=apply=>{
  const next=normalize(getStore().priceWatch);
  apply(next);
  return save(next);
 };
 const intervalOf=saved=>Math.max(1,Number(saved.intervalMinutes)||DEFAULTS.intervalMinutes)*60000;
 const fetchText=async url=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),CHECK_TIMEOUT);
  try{
   const response=await fetch(url,{headers:{accept:'text/html,application/xhtml+xml'},signal:controller.signal});
   if(!response?.ok)throw Error('http');
   return await response.text();
  }finally{clearTimeout(timer)}
 };
 // A plain request first (cheap); a shop that refuses it or publishes no machine-readable price is read in a hidden page.
 // failed is set only when neither way could load the product at all.
 const readProduct=async url=>{
  let found=null,title='',failed=null,html='';
  try{html=await fetchText(url);found=priceFromHtml(html);title=pageTitle(html)}catch(error){failed=error}
  if(!found&&readPage){
   const page=await readPage(url).catch(()=>null);
   if(page){failed=null;title=title||text(page.title,200);found=page.ok?{price:page.price,currency:page.currency||'',available:page.available}:null}
  }
  return{found,title,failed,html};
 };
 const notifyEvents=(events,saved)=>{
  if(!events.length||!saved.notify||!NotificationImpl?.isSupported?.())return;
  const first=events[0];
  const code=first.offer?first.offer.currency||first.item.currency:first.item.currency;
  const money=value=>value==null?'':String(value)+(code?' '+code:'');
  const label=word(first.type==='target'?'priceWatchNotifyTarget':first.type==='restock'?'priceWatchNotifyRestock':'priceWatchNotifyDrop');
  let body;
  if(first.type==='drop')body=`${label}: ${first.item.title} · ${money(first.before)} → ${money(first.price)}`;
  else if(first.type==='target')body=`${label}: ${first.item.title} · ${money(first.price)} (${money(first.target)})`;
  else body=`${label}: ${first.item.title} · ${money(first.price)}`;
  if(events.length>1)body+=`  +${events.length-1}`;
  const where=first.offer?word('priceWatchStore_'+first.offer.store):first.item.site||'';
  try{new NotificationImpl({title:`KINAN · ${where}`.trim(),body,silent:false}).show()}catch{}
 };
 // One store offer read again: its page's HTML, then (a page that draws its price in the browser) a compare window.
 const readOffer=async url=>{
  let found=null;
  try{found=priceFromHtml(await fetchText(url))}catch{}
  if((!found||(found.price==null&&found.available!==false))&&readCompareProduct){
   const page=await readCompareProduct(url).catch(()=>null);
   if(page&&(page.price!=null||page.available===false))found={price:priceValue(page.price),currency:currency(page.currency),available:page.available!==false};
  }
  return found;
 };
 const checkOffers=async(item,saved,events)=>{
  let drops=0;
  for(const offer of item.offers){
   const at=Date.now();
   const found=await readOffer(offer.url);
   offer.checkedAt=at;
   if(!found){offer.status='error';offer.failures=Math.min(10,(offer.failures||0)+1);continue}
   offer.status='ok';offer.failures=0;
   if(found.available===false){offer.available=false;continue}
   if(found.price==null)continue;
   const before=offer.price,wasOut=offer.available===false;
   offer.available=true;offer.currency=found.currency||offer.currency;
   if(before!==found.price){offer.previous=before;offer.price=found.price}
   pushHistory(offer,at,found.price);
   const drop=before!=null&&found.price<before;
   const percent=drop?Math.round((before-found.price)/before*1000)/10:0;
   const fresh=offer.notifiedPrice==null||found.price<offer.notifiedPrice;
   if(drop)drops++;
   if(drop&&percent>=saved.minDrop&&fresh){
    if(saved.notify&&item.notify!==false&&!wasOut)events.push({type:'drop',item,offer,before,price:found.price});
    offer.notifiedPrice=offer.notifiedPrice==null?found.price:Math.min(offer.notifiedPrice,found.price);
   }
  }
  return drops;
 };
 const writeChecked=(targets,at)=>change(next=>{
  for(const item of targets){
   const live=next.items.find(entry=>entry.id===item.id);
   if(!live)continue;
   // A target changed since this check judged it keeps its own reached mark (and what it was last told).
   const stale=live.target!==item.target;
   for(const field of CHECK_FIELDS)if(!stale||field!=='targetHitAt'&&field!=='notifiedPrice')live[field]=item[field];
   for(const offer of item.offers){
    const liveOffer=live.offers.find(entry=>entry.url===offer.url);
    if(liveOffer)for(const field of OFFER_CHECK_FIELDS)liveOffer[field]=offer[field];
   }
  }
  next.lastCheck=at;
 });
 const doCheck=async(onlyId,options={})=>{
  const saved=normalize(getStore().priceWatch);
  const now=Date.now(),base=intervalOf(saved);
  let targets=saved.items.filter(item=>!onlyId||item.id===onlyId);
  if(options.dueOnly)targets=targets.filter(item=>item.nextCheckAt>0?item.nextCheckAt<=now:
   !item.checkedAt||now-item.checkedAt>=base);
  if(!targets.length)return{ok:true,state:saved,changed:0,drops:0,targets:0,events:[]};
  const events=[];
  let changed=0,drops=0,targetHits=0;
  for(const item of targets){
   const at=Date.now();
   try{
    const {found,title,failed}=await readProduct(item.url);
    if(failed)throw failed;
    // The target may have been changed while the page was being read: judge the one set now.
    const current=normalize(getStore().priceWatch).items.find(entry=>entry.id===item.id);
    if(current){item.target=current.target;item.targetHitAt=current.targetHitAt;item.notifiedPrice=current.notifiedPrice}
    item.checkedAt=at;
    if(found&&found.available===false){
     item.status='outofstock';item.available=false;
     if(found.price!=null&&item.price==null){
      item.price=found.price;item.currency=found.currency||item.currency;
      item.low=item.low!=null?Math.min(item.low,found.price):found.price;
     }
     item.failures=0;item.nextCheckAt=at+base;
    }else if(found&&found.price!=null){
     const wasOut=item.status==='outofstock'||item.available===false;
     const before=item.price;
     item.available=true;item.status='ok';
     item.currency=found.currency||item.currency;
     item.price=found.price;
     item.low=item.low!=null?Math.min(item.low,found.price):found.price;
     item.failures=0;item.nextCheckAt=at+base;
     if(title)item.title=title;
     if(before!==found.price){item.previous=before;changed++}
     pushHistory(item,at,found.price);
     const targetHit=item.target!=null&&found.price<=item.target;
     const firstHit=targetHit&&!item.targetHitAt;
     if(firstHit){item.targetHitAt=at;targetHits++}
     else if(!targetHit&&item.target!=null&&found.price>item.target)item.targetHitAt=0;
     const drop=before!=null&&found.price<before;
     const percent=drop?Math.round((before-found.price)/before*1000)/10:0;
     if(drop)drops++;
     const fresh=item.notifiedPrice==null||found.price<item.notifiedPrice;
     if(saved.notify&&item.notify!==false){
      if(wasOut)events.push({type:'restock',item,before,price:found.price});
      else if(firstHit)events.push({type:'target',item,before,price:found.price,target:item.target});
      else if(drop&&percent>=saved.minDrop&&fresh)events.push({type:'drop',item,before,price:found.price});
     }
     if(firstHit||(drop&&percent>=saved.minDrop&&fresh))
      item.notifiedPrice=item.notifiedPrice==null?found.price:Math.min(item.notifiedPrice,found.price);
    }else{
     item.status='unavailable';item.available=true;
     item.failures=0;item.nextCheckAt=at+base;
    }
   }catch{
    item.checkedAt=at;item.status='error';
    item.failures=Math.min(10,(item.failures||0)+1);
    item.nextCheckAt=at+Math.min(base*2**item.failures,BACKOFF_MAX);
   }
   if(item.offers.length)drops+=await checkOffers(item,saved,events);
  }
  // A target alert for a target that is no longer set is dropped, along with its count.
  const set=new Map(normalize(getStore().priceWatch).items.map(entry=>[entry.id,entry.target]));
  for(let i=events.length-1;i>=0;i--)if(events[i].type==='target'&&set.get(events[i].item.id)!==events[i].target){events.splice(i,1);targetHits--}
  writeChecked(targets,Date.now());
  notifyEvents(events,saved);
  return{ok:true,state:normalize(getStore().priceWatch),changed,drops,targets:targetHits,
   events:events.map(event=>({type:event.type,id:event.item.id,price:event.price,before:event.before??null}))};
 };
 // Checks are queued: a scheduled tick and a manual "check now" never read or write the list at the same time.
 // A check asked for again while the same one still waits its turn joins it: twenty quick "check now" presses used to
 // queue twenty full checks (every store offer read again each time), so the last answer came minutes later (stress 0.9.119).
 let chain=Promise.resolve();
 const waiting=new Map();
 const check=(onlyId,options)=>{
  const key=(onlyId||'*')+'|'+(options?.dueOnly?'due':'all');
  if(waiting.has(key))return waiting.get(key);
  const run=chain.then(()=>{waiting.delete(key);return doCheck(onlyId,options)});
  waiting.set(key,run);
  chain=run.catch(()=>{});
  return run;
 };

 // The scheduler wakes every minute and checks only the products whose own next check is due.
 let timer=null;
 const tick=()=>{
  const saved=normalize(getStore().priceWatch);
  if(!saved.enabled||!saved.items.length)return;
  void check('',{dueOnly:true}).catch(()=>{});
 };
 timer=setInterval(tick,TICK_MS);
 timer.unref?.();

 // Price compare: one search per product at a time, run in the background; the item shows 'searching' meanwhile and the
 // panel reads the list again until it is done. Offers found again keep their history (and an older 'confirmed' mark); a
 // store that failed this time keeps its last offer; a listing the user said is not this product is never offered again.
 const searching=new Map();
 const mergeOffers=(live,result,only)=>{
  const merged=[];
  for(const offer of result.offers){
   const old=live.offers.find(entry=>entry.url===offer.url);
   if(!old){merged.push(offer);continue}
   const next={...offer,match:old.match==='confirmed'?'confirmed':offer.match,history:old.history.slice(),notifiedPrice:old.notifiedPrice,
    previous:old.price!=null&&old.price!==offer.price?old.price:old.previous};
   pushHistory(next,offer.checkedAt,offer.price);
   merged.push(next);
  }
  const kept=new Set(result.results.filter(entry=>entry.status==='error'||entry.status==='cooldown').map(entry=>entry.store));
  for(const old of live.offers){
   if(merged.some(entry=>entry.store===old.store))continue;
   if(kept.has(old.store)||(Array.isArray(only)&&!only.includes(old.store)))merged.push(old);
  }
  return merged.sort((a,b)=>(a.price??Infinity)-(b.price??Infinity)).slice(0,OFFERS_MAX);
 };
 const startCompare=(id,options={})=>{
  if(!comparer)return{ok:false,error:'unsupported'};
  const saved=normalize(getStore().priceWatch);
  const item=saved.items.find(entry=>entry.id===id);
  if(!item)return{ok:false,error:'missing'};
  if(searching.has(id))return{ok:true,state:saved,running:true};
  const at=Date.now();
  const marked=change(next=>{const live=next.items.find(entry=>entry.id===id);if(live)live.compare={...live.compare,status:'searching',at}});
  if(!marked.ok)return marked;
  const identity={...item.identity,title:item.title,url:item.url};
  // Each store's offer joins the list as it answers, so the first prices show within seconds; the full merge (offers a
  // store no longer has go, a store that failed keeps its last one) runs when every store has answered.
  const partial=entry=>{
   if(entry?.status!=='found'||!entry.offer)return;
   change(next=>{
    const live=next.items.find(row=>row.id===id);
    if(!live||live.compare?.status!=='searching')return;
    live.offers=mergeOffers(live,{offers:[entry.offer],results:[]},[entry.store]); // only this store's row changes
   });
  };
  const run=readPlace().then(where=>comparer.compare(identity,{country:where.country,city:where.city,rejected:item.rejected,only:options.only,onResult:partial}))
   .then(result=>{if(!result||!Array.isArray(result.offers)||!Array.isArray(result.results))throw Error('compare');return result})
   .then(result=>change(next=>{
    const live=next.items.find(entry=>entry.id===id);
    if(!live)return;
    live.offers=mergeOffers(live,result,options.only);
    live.compare={status:'done',at:Date.now(),searched:result.searched.length,found:live.offers.length,
     failed:Number.isFinite(result.failed)?result.failed:result.results.filter(entry=>entry.status==='error'||entry.status==='cooldown').length,kind:result.kind};
   }),()=>change(next=>{
    const live=next.items.find(entry=>entry.id===id);
    if(live)live.compare={...live.compare,status:'error',at:Date.now()};
   })).finally(()=>searching.delete(id));
  searching.set(id,run);
  return{ok:true,state:normalize(getStore().priceWatch)};
 };

 handle('price-watch-state',p=>state(p));
 handle('price-watch-add',async(p,payload)=>{
  const link=payload&&typeof payload==='object'&&typeof payload.url==='string'?payload.url:'';
  let url='',title='',price=null,code='',available=true,identity=null;
  if(link){
   url=httpURL(link);
   if(!url)return{ok:false,error:'no-page'};
   const read=await readProduct(url);
   if(read.failed)return{ok:false,error:'fetch-failed'};
   const found=read.found;
   if(!found)return{ok:false,error:'no-price'};
   title=read.title;price=found.price;code=found.currency;available=found.available!==false;
   identity=read.html?identityFromHtml(read.html):null;
   if(price==null&&available)return{ok:false,error:'no-price'};
  }else{
   const page=await readActivePage(p);
   if(!page?.url)return{ok:false,error:'no-page'};
   url=httpURL(page.url);
   if(!url)return{ok:false,error:'no-page'};
   title=page.title;price=priceValue(page.price);code=page.currency;available=page.available!==false;
   identity=normalizeIdentity(page.identity);
   if(price==null&&available)return{ok:false,error:'no-price'};
  }
  if(identity&&comparer)identity.kind=comparer.kindOf({...identity,title,url});
  let item=normalizeItem({url,title,price,currency:code,available,identity,status:available?'ok':'outofstock',
   addedAt:Date.now(),checkedAt:Date.now(),nextCheckAt:Date.now()+intervalOf(normalize(getStore().priceWatch))});
  if(!item)return{ok:false,error:'no-page'};
  let updated=false,limit=false;
  const result=change(next=>{
   const at=next.items.findIndex(entry=>entry.url===url);
   if(at>=0){
    const old=next.items[at];
    item={...item,id:old.id,target:old.target,targetHitAt:old.targetHitAt,notifiedPrice:old.notifiedPrice,
     notify:old.notify,addedAt:old.addedAt,previous:old.price!=null&&old.price!==price?old.price:old.previous,
     history:old.history.slice(),offers:old.offers,rejected:old.rejected,compare:old.compare,
     identity:identity&&Object.values(identity).some(Boolean)?{...old.identity,...Object.fromEntries(Object.entries(identity).filter(([,v])=>v))}:old.identity,
     low:old.low!=null?(price!=null?Math.min(old.low,price):old.low):item.low};
    if(price!=null)pushHistory(item,Date.now(),price);
    next.items[at]=item;updated=true;
   }else if(next.items.length>=MAX_ITEMS){limit=true}
   else next.items=[item,...next.items].slice(0,MAX_ITEMS);
  });
  if(limit)return{ok:false,error:'limit'};
  if(!result.ok)return result;
  let saved=normalize(getStore().priceWatch);
  const added=saved.items.find(entry=>entry.url===url);
  if(added&&comparer&&saved.compare.enabled&&(!updated||!added.offers.length)){startCompare(added.id);saved=normalize(getStore().priceWatch)}
  return{ok:true,state:saved,item:saved.items.find(entry=>entry.url===url)||item,updated};
 });
 handle('price-watch-compare',(_p,id)=>typeof id==='string'?startCompare(id):{ok:false,error:'invalid'});
 // "Not the same product" on one store's offer: 'reject' removes it and remembers the link so the next search skips it.
 // Likely matches need no confirmation; an offer an older version saved as 'confirmed' stays valid.
 handle('price-watch-offer',(_p,payload)=>{
  const itemId=payload&&typeof payload.itemId==='string'?payload.itemId:'';
  const link=httpURL(payload?.url);
  if(!itemId||!link||payload.action!=='reject')return{ok:false,error:'invalid'};
  const saved=normalize(getStore().priceWatch);
  const item=saved.items.find(entry=>entry.id===itemId);
  if(!item||!item.offers.some(offer=>offer.url===link))return{ok:false,error:'missing'};
  return change(next=>{
   const live=next.items.find(entry=>entry.id===itemId);
   if(!live)return;
   live.offers=live.offers.filter(offer=>offer.url!==link);
   live.rejected=[...live.rejected.filter(url=>url!==link),link].slice(-REJECTED_MAX);
  });
 });
 handle('price-watch-remove',(_p,id)=>id==='all'?change(next=>{next.items=[]}):change(next=>{next.items=next.items.filter(item=>item.id!==id)}));
 handle('price-watch-settings',(_p,patch)=>{
  if(!patch||typeof patch!=='object')return{ok:false,error:'invalid'};
  if(typeof patch.itemId==='string'){
   const saved=normalize(getStore().priceWatch);
   if(!saved.items.some(item=>item.id===patch.itemId))return{ok:false,error:'missing'};
  }
  return change(next=>{
   if(typeof patch.itemId==='string'){
    const item=next.items.find(entry=>entry.id===patch.itemId);
    if(!item)return;
    if(Object.hasOwn(patch,'target')){
     const target=priceValue(patch.target);
     if(target!==item.target){item.target=target;item.targetHitAt=0}
    }
    if(typeof patch.notify==='boolean')item.notify=patch.notify;
    return;
   }
   if(typeof patch.enabled==='boolean')next.enabled=patch.enabled;
   if(typeof patch.notify==='boolean')next.notify=patch.notify;
   if(typeof patch.compareEnabled==='boolean')next.compare.enabled=patch.compareEnabled;
   if(MIN_DROPS.includes(Number(patch.minDrop)))next.minDrop=Number(patch.minDrop);
   if(INTERVALS.includes(Number(patch.intervalMinutes))){
    if(next.intervalMinutes!==Number(patch.intervalMinutes))for(const item of next.items)item.nextCheckAt=0;
    next.intervalMinutes=Number(patch.intervalMinutes);
   }
  });
 });
 handle('price-watch-check',async(_p,id)=>check(typeof id==='string'&&id!=='all'?id:''));
 return{tick,compared:id=>searching.get(id)||Promise.resolve()};
}
module.exports={productName,normalize,normalizeItem,identityFromHtml,priceValue,priceFromHtml,pageTitle,availability,registerPriceWatchIpc,EXTRACT,
 MAX_ITEMS,INTERVALS,MIN_DROPS,HISTORY_MAX,DEFAULTS};
