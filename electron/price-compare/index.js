'use strict';
// Price compare: finds the product the user watches in other stores. The product's identity (barcode, maker part
// number, brand, model, title, kind) decides the search words (barcode first, then brand + model, then a short title) and
// which stores are asked (the stores that sell its kind, plus the general ones). Every listing a store returns is checked
// by match.js; the store's offer is its cheapest sure match, or else its best likely match (the panel asks the user to
// confirm it). Nothing leaves the user's machine except the searches themselves, made on the user's own connection.
const {match,queries,fold}=require('./match.js');
const registry=require('./stores/index.js');
const {priceValue}=require('./scan.js');

// A store's search answers in about a second over its service or page; one read in a compare window waits for a free
// window first (window-pool.js: two at a time, 20 s each), so its time limit covers the wait in the queue as well, or
// a store still queued behind two slow ones counted as failed and cooled down.
const STORE_TIMEOUT=15000;
const WINDOW_TIMEOUT=75000;
const PARALLEL=8; // the windows are capped by the pool; the service stores all go at once
const GAP_MS=1000;
const COOLDOWN_MS=30*60000;
const FAIL_LIMIT=2;
const QUERY_LIMIT=4; // barcode/model, the title, the other store's name for it, the name without sizes (match.js queries)
const WINDOW_QUERY_LIMIT=2; // a window read costs up to 20 s: the two best queries only
const CACHE_MS=30*60000; // a store's answer to the same words is reused for half an hour
const METHOD_ORDER={api:0,page:1,window:2};
const isArabic=text=>/[\u0600-\u06ff]/.test(String(text||''));

// The product's kind from its category/breadcrumbs, its title and the store it came from.
const KIND_WORDS={
 grocery:/\b(milk|laban|yogh?urt|cheese|juice|water|rice|flour|sugar|oil|coffee|tea|biscuit|chocolate|snack|cereal|dates|chicken|meat|eggs?|grocery|food|beverages?)\b|حليب|لبن|زبادي|جبن|عصير|مياه|ماء|رز|ارز|دقيق|سكر|زيت|قهوه|شاي|بسكويت|شوكولاته|حبوب|تمر|دجاج|لحم|بيض|اغذيه|مواد غذائيه|مشروبات|بقاله/,
 pharmacy:/\b(tablets?|capsules?|syrup|vitamins?|supplements?|panadol|cream|serum|lotion|shampoo|perfume|makeup|mascara|lipstick|skin ?care|pharmacy|health|beauty|cosmetics?|diapers?)\b|اقراص|قرص|كبسولات|شراب|فيتامين|مكمل|بنادول|كريم|سيروم|لوشن|شامبو|عطر|مكياج|ماسكرا|احمر شفاه|العنايه|صيدليه|صحه|جمال|حفاضات|حفاض/,
 fashion:/\b(shirt|t-shirt|dress|jeans|trousers|pants|shoes?|sneakers?|abaya|thobe|jacket|hoodie|bag|handbag|fashion|clothing|apparel)\b|قميص|تيشيرت|فستان|جينز|بنطلون|حذاء|احذيه|عبايه|ثوب|جاكيت|شنطه|حقيبه|ازياء|ملابس/,
 home:/\b(sofa|chair|table|desk|shelf|wardrobe|bed|mattress|lamp|curtain|rug|carpet|furniture|kitchen|cookware|pan|pot|drill|tools?|home)\b|كنب|كرسي|طاوله|مكتب|رف|دولاب|خزانه|سرير|مرتبه|اباجوره|ستاره|سجاده|زوليه|اثاث|مطبخ|قدر|مقلاه|مثقاب|دريل|عده|ادوات|المنزل/,
 electronics:/\b(iphone|ipad|macbook|galaxy|laptop|notebook|tablet pc|smartphone|phone|tv|television|monitor|headphones?|earbuds|airpods|camera|playstation|ps5|xbox|console|router|ssd|hdd|printer|smart ?watch|charger|speaker|electronics?|mobiles?|computers?)\b|ايفون|ايباد|ماك بوك|جالكسي|لابتوب|حاسب|جوال|هاتف|تلفزيون|شاشه|سماعه|سماعات|كاميرا|بلايستيشن|راوتر|طابعه|ساعه ذكيه|شاحن|مكبر صوت|الكترونيات|اجهزه/
};
const KIND_ORDER=['electronics','pharmacy','grocery','fashion','home'];
function kindOf(identity){
 if(registry.KINDS.includes(identity?.kind))return identity.kind;
 const source=registry.storeOfUrl(identity?.url||'');
 if(source&&source.groups.length===1&&registry.KINDS.includes(source.groups[0]))return source.groups[0];
 for(const text of [identity?.category,identity?.title]){
  const folded=fold(text||'');
  if(!folded)continue;
  for(const kind of KIND_ORDER)if(KIND_WORDS[kind].test(folded))return kind;
 }
 if(source&&registry.KINDS.includes(source.groups[0]))return source.groups[0];
 return 'general';
}
const rank={sure:2,confirmed:2,likely:1};
// The store's one offer: its cheapest sure listing (in stock first), or its best likely listing.
function bestOf(scored){
 const sure=scored.filter(entry=>entry.result.match==='sure');
 const pool=sure.length?sure:scored.filter(entry=>entry.result.match==='likely');
 if(!pool.length)return null;
 return pool.slice().sort((a,b)=>(a.listing.available===false)-(b.listing.available===false)||
  (sure.length?0:b.result.score-a.result.score)||(a.listing.price??Infinity)-(b.listing.price??Infinity))[0];
}

function createComparer({fetch,page=null,product=null,priceFromHtml=()=>null,now=Date.now,stores=registry.STORES,gapMs=GAP_MS}){
 const health=new Map();
 const lastHit=new Map();
 const cache=new Map();
 const state=id=>{if(!health.has(id))health.set(id,{failures:0,until:0});return health.get(id)};
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const within=(promise,ms)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('timeout')),ms);
  promise.then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)});
 });
 async function searchStore(store,identity,options){
  const own=state(store.id);
  if(own.until>now())return{store:store.id,status:'cooldown'};
  const ctx={fetch,page,product,city:options.city||registry.DEFAULT_CITY,priceFromHtml,q:''};
  // A store read only in a compare window costs up to 20 s a query: it gets no extra name-only search (the search took minutes).
  const windowed=store.method==='window';
  const list=queries(identity).filter(entry=>(entry.kind!=='gtin'||store.barcode)&&(entry.kind!=='name'||!windowed)).slice(0,windowed?WINDOW_QUERY_LIMIT:QUERY_LIMIT);
  let best=null,errors=0,tried=0;
  for(const query of list){
   tried++;
   const key=store.id+'|'+fold(query.q);
   const cached=cache.get(key);
   let listings;
   if(cached&&now()-cached.at<CACHE_MS)listings=cached.listings;
   else{
    const wait=(lastHit.get(store.id)||0)+gapMs-now();
    if(wait>0)await sleep(wait);
    lastHit.set(store.id,now());
    try{listings=await within(store.search({...ctx,q:query.q}),windowed?WINDOW_TIMEOUT:STORE_TIMEOUT)}catch{errors++;continue}
    if(!Array.isArray(listings))listings=[];
    cache.set(key,{at:now(),listings});
    if(cache.size>400)cache.delete(cache.keys().next().value);
   }
   const rejected=new Set(options.rejected||[]);
   const scored=listings.filter(listing=>!rejected.has(listing.url)).map(listing=>({listing,result:match(identity,listing)}))
    .filter(entry=>entry.result.match!=='reject');
   const found=bestOf(scored);
   if(found&&(!best||rank[found.result.match]>rank[best.result.match]))best=found;
   if(best&&best.result.match==='sure')break;
  }
  if(errors&&errors===tried){
   own.failures++;
   if(own.failures>=FAIL_LIMIT){own.until=now()+COOLDOWN_MS;own.failures=0}
   return{store:store.id,status:'error'};
  }
  own.failures=0;
  if(!best)return{store:store.id,status:'none'};
  const listing={...best.listing};
  if((listing.price==null||store.pagePrice)&&typeof store.price==='function'){
   try{
    const priced=await within(store.price(ctx,listing),STORE_TIMEOUT);
    if(priced&&priceValue(priced.price)!=null){listing.price=priceValue(priced.price);if(priced.available===false)listing.available=false;if(priced.currency)listing.currency=priced.currency}
   }catch{}
  }
  if(listing.price==null)return{store:store.id,status:'none'};
  const at=now();
  return{store:store.id,status:'found',listing:{gtin:listing.gtin||'',mpn:listing.mpn||'',brand:listing.brand||'',title:listing.title||''},offer:{store:store.id,url:listing.url,title:listing.title,price:listing.price,
   currency:listing.currency||'',available:listing.available!==false,match:best.result.match,score:best.result.score,
   reason:best.result.reason,image:listing.image||'',checkedAt:at,history:[{at,price:listing.price}]}};
 }
 // options: {country, city, rejected:[urls], only:[store ids]}. Answers every store's outcome and the offers found.
 // options.onResult(result, offers so far): called as each store answers, so the panel shows prices as they come in
 // instead of after the slowest store.
 async function compare(source,options={}){
  const identity={...source};
  const kind=kindOf(identity);
  const own=registry.storeOfUrl(identity.url||'');
  let list=registry.storesFor(kind,options.country).filter(store=>store!==own&&stores.includes(store));
  if(Array.isArray(options.only))list=list.filter(store=>options.only.includes(store.id));
  // Fast stores first (their services answer in a second), the compare windows last; the country order stays within.
  const local=store=>store.country===(options.country||'SA')?0:1;
  list=list.map((store,index)=>({store,index})).sort((a,b)=>local(a.store)-local(b.store)||
   (METHOD_ORDER[a.store.method]??1)-(METHOD_ORDER[b.store.method]??1)||a.index-b.index).map(entry=>entry.store);
  const results=[];
  // A sure match teaches the stores still to be searched: its barcode (most product pages show none), its model number,
  // and its name in the other language (an Arabic title finds nothing in an English catalogue and the reverse).
  const learn=result=>{
   if(result.status!=='found'||result.offer.match!=='sure'||!result.listing)return;
   const found=result.listing;
   // Learned values only shape the searches (searchGtin, searchMpn): the matcher keeps judging by the product's own page.
   if(!identity.gtin&&!identity.searchGtin&&/^\d{8,14}$/.test(found.gtin||''))identity.searchGtin=found.gtin;
   if(!identity.mpn&&!identity.searchMpn&&found.mpn&&/\d/.test(found.mpn))identity.searchMpn=found.mpn;
   if(!identity.altTitle&&found.title&&isArabic(found.title)!==isArabic(identity.title))identity.altTitle=found.title;
  };
  let next=0;
  const worker=async()=>{
   while(next<list.length){
    const store=list[next++];
    let result;
    try{result=await searchStore(store,identity,options)}catch{result={store:store.id,status:'error'}}
    learn(result);
    const {listing:_listing,...entry}=result;
    results.push(entry);
    if(typeof options.onResult==='function'){
     try{options.onResult(entry,results.filter(item=>item.offer).map(item=>item.offer).sort((a,b)=>a.price-b.price))}catch{}
    }
   }
  };
  await Promise.all(Array.from({length:Math.min(PARALLEL,list.length)},worker));
  // Second pass: what a sure match taught (the barcode, the model, the other language's name) is asked of the stores
  // that found nothing, except those read in a compare window, which cost too much to ask twice. Their earlier queries
  // come from the cache, so only the new words reach the store.
  const taught=identity.searchGtin||identity.searchMpn||identity.altTitle;
  if(taught){
   const again=results.filter(entry=>entry.status==='none').map(entry=>registry.byId.get(entry.store)||list.find(store=>store.id===entry.store))
    .filter(store=>store&&store.method!=='window');
   await Promise.all(again.map(async store=>{
    let result;
    try{result=await searchStore(store,identity,options)}catch{return}
    if(result.status!=='found')return;
    const {listing:_listing,...entry}=result;
    const at=results.findIndex(item=>item.store===store.id);
    if(at>=0)results[at]=entry;else results.push(entry);
    if(typeof options.onResult==='function'){
     try{options.onResult(entry,results.filter(item=>item.offer).map(item=>item.offer).sort((x,y)=>x.price-y.price))}catch{}
    }
   }));
  }
  const offers=results.filter(entry=>entry.offer).map(entry=>entry.offer).sort((a,b)=>a.price-b.price);
  return{kind,searched:list.map(store=>store.id),results,offers,
   failed:results.filter(entry=>entry.status==='error'||entry.status==='cooldown').length};
 }
 return{compare,kindOf,health};
}
module.exports={createComparer,kindOf,registry};
