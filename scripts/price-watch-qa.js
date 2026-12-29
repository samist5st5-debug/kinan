'use strict';
// Price watcher (electron/price-watch.js, ui/app-price-watch.js, Settings > Add-ons > مراقب الأسعار), Node only:
// price parsing, the three page sources and product availability, the profile channels (saved through the store
// writer, private refused, rolled back on a failed save), targets, history, out-of-stock and restock, per-item
// alerts, the smallest drop worth an alert, failure backoff, add-by-link, the toolbar/defaults/Add-ons wiring and
// the strings in both languages.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const PW=require('../electron/price-watch.js');
const {makeEnv}=require('./contracts/env.js');
const {translations}=require('../ui/i18n.js');
const HOUR=3600000;
const withoutCatalog=value=>{const copy={...value};delete copy.catalog;delete copy.country;return copy};

// Parsing: grouped thousands and decimal commas, bounded and positive.
assert.equal(PW.priceValue(12.345),12.35);
assert.equal(PW.priceValue('1,234.50'),1234.5);
assert.equal(PW.priceValue('1.234,50'),1234.5);
assert.equal(PW.priceValue('12,50'),12.5);
assert.equal(PW.priceValue('1,234'),1234);
assert.equal(PW.priceValue('$ 99.00'),99);
// A currency label with its own dots (ر.س, Rs.) is never part of the number: in all three copies of the parser.
{
 const scan=require('../electron/price-compare/scan.js');
 const {parseHTML}=require('linkedom'),vm=require('node:vm');
 const inPage=raw=>{const {document}=parseHTML('<html><head><title>t</title></head><body></body></html>');
  const script=document.createElement('script');script.setAttribute('type','application/ld+json');script.textContent=JSON.stringify({offers:{price:raw}});document.head.appendChild(script);
  return vm.runInNewContext(PW.EXTRACT,{document,location:{href:'https://shop.test/p'}}).price};
 for(const [raw,value] of [['ر.س 250',250],['Rs. 450',450],['ر.س. 1,299.00',1299],['250 ر.س.',250],['1,299.50 ر.س',1299.5],['EUR 1.234,50.',1234.5]]){
  assert.equal(PW.priceValue(raw),value,'node: '+raw);
  assert.equal(inPage(raw),value,'in page: '+raw);
  assert.equal(scan.priceValue(raw),value,'compare scan: '+raw);
 }
}
for(const bad of [null,undefined,'',0,-3,'abc',1e9])assert.equal(PW.priceValue(bad),null,String(bad)+' is not a price');
assert.equal(PW.availability('https://schema.org/OutOfStock'),false);
assert.equal(PW.availability('Sold out'),false);
assert.equal(PW.availability('https://schema.org/InStock'),true);
assert.equal(PW.availability('PreOrder'),true);
assert.equal(PW.availability(''),null);

// The three page sources, and availability from JSON-LD, meta and itemprop.
const ld=`<html><head><title>Old title</title><script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","price":"80.50","priceCurrency":"usd","availability":"https://schema.org/InStock"}}</script></head><body></body></html>`;
assert.deepEqual(PW.priceFromHtml(ld),{price:80.5,currency:'USD',available:true});
assert.deepEqual(PW.priceFromHtml('<meta property="product:price:amount" content="45.00"><meta property="product:price:currency" content="EUR">'),{price:45,currency:'EUR',available:true});
assert.deepEqual(PW.priceFromHtml('<span itemprop="price" content="19.99"></span>'),{price:19.99,currency:'',available:true});
assert.deepEqual(PW.priceFromHtml('<meta property="product:price:amount" content="45"><meta property="product:availability" content="https://schema.org/OutOfStock">'),{price:45,currency:'',available:false});
assert.deepEqual(PW.priceFromHtml('<script type="application/ld+json">{"@type":"Product","offers":{"price":"12","availability":"https://schema.org/SoldOut"}}</script>'),{price:12,currency:'',available:false});
assert.deepEqual(PW.priceFromHtml('<meta property="product:availability" content="OutOfStock">'),{price:null,currency:'',available:false});
assert.equal(PW.priceFromHtml('<p>no price here</p>'),null);
assert.equal(PW.pageTitle('<meta property="og:title" content="Nice &amp; clean"><title>Old</title>'),'Nice & clean');
assert.equal(PW.pageTitle('<title>  A   title </title>'),'A title');

// A saved list is normalized, capped, de-duplicated and never keeps an invalid URL.
const item={url:'https://shop.test/p/1#reviews',title:'  A   product ',price:100,currency:'usd',low:120,status:'ok',addedAt:5};
const one=PW.normalize({items:[item,item,{url:'javascript:alert(1)'}],intervalMinutes:999,minDrop:4,enabled:false});
assert.equal(one.items.length,1);
assert.equal(one.items[0].url,'https://shop.test/p/1');
assert.equal(one.items[0].title,'A product');
assert.equal(one.items[0].site,'shop.test');
assert.equal(one.items[0].low,100,'The lowest price never sits above the current price');
assert.equal(one.items[0].currency,'USD');
assert.equal(one.intervalMinutes,360,'An unknown interval falls back to six hours');
assert.equal(one.minDrop,0,'An unknown minimum drop falls back to any drop');
assert.equal(one.enabled,false);
assert.equal(one.notify,true);
assert.deepEqual(PW.normalize(null),{enabled:true,notify:true,minDrop:0,intervalMinutes:360,lastCheck:0,compare:{enabled:true,stores:{}},items:[]});
assert.equal(PW.normalize({items:Array.from({length:PW.MAX_ITEMS+8},(_,i)=>({...item,url:'https://shop.test/p/'+i}))}).items.length,PW.MAX_ITEMS);
assert.equal(PW.normalize({minDrop:3}).minDrop,3);
assert.equal(PW.normalize({minDrop:4}).minDrop,0);
assert.equal(PW.MIN_DROPS.join(','),'0,1,2,3,5,10');
assert.equal(PW.HISTORY_MAX,48);

const rich=PW.normalizeItem({url:'https://shop.test/p/9',price:'75,50',target:'70',currency:'eur',available:false,status:'ok',
 notify:false,failures:99,targetHitAt:8,history:[{at:1,price:'80'},{at:2,price:'bad'},{at:3,price:'75,50'}]});
assert.equal(rich.price,75.5);
assert.equal(rich.target,70);
assert.equal(rich.status,'outofstock','availability wins over a stale ok status');
assert.equal(rich.available,false);
assert.equal(rich.notify,false);
assert.equal(rich.failures,10);
assert.equal(rich.targetHitAt,8);
assert.equal(rich.history.length,2,'Invalid history points are dropped');
assert.equal(rich.history[rich.history.length-1].price,75.5);
assert.equal(PW.normalizeItem({url:'https://shop.test/p/9',price:50,status:'outofstock'}).status,'outofstock');
assert.equal(PW.normalizeItem({url:'https://shop.test/p/9',price:50,status:'bogus'}).status,'ok');
assert.equal(PW.normalizeItem({url:'https://shop.test/p/9'}).status,'unavailable');
assert.equal(PW.normalizeItem({url:'not a url'}),null);
assert.equal(PW.normalize({items:[{url:'https://shop.test/p/1',history:Array.from({length:80},(_,i)=>({at:i+1,price:10+i}))}]}).items[0].history.length,PW.HISTORY_MAX);

// Price compare (electron/price-compare/): the matcher on real store titles, every adapter on a recorded reply from its
// store, the comparer (kind routing, own store skipped, global stores off, sure before likely, cooldown after two
// failures), and the watcher's compare channels (search on add, merge, reject, offers re-checked and alerting).
async function priceCompareChecks(){
 const match=require('../electron/price-compare/match.js');
 const cases=require('./fixtures/price-compare/match-cases.js');
 for(const c of cases){
  const result=match.match(c.a,c.b);
  assert(c.expect==='match'?result.match!=='reject':result.match===c.expect,'match: '+c.why+' → '+JSON.stringify(result));
 }
 const registry=require('../electron/price-compare/stores/index.js');
 const {createComparer,kindOf}=require('../electron/price-compare/index.js');
 const replies=require('./fixtures/price-compare/store-replies.json');
 // Adapters on recorded replies: the reply a store's search URL gets, with no network.
 const route=url=>{
  const map=[[/unbxd\.io/,'api','extra'],[/key_g0Gi7pKaE5cyqDGl/,'api','jarir'],[/key_nx6GIIy1DgcBsOjt/,'api','tamimi'],[/1D2IEWLQAD/,'api','danube'],
   [/H9X4IH7M99/,'api','nahdi'],[/cdtapps\.com/,'api','ikea'],[/panda\.sa\/ar\/plp/,'pages','panda'],[/saco\.sa\/products-search/,'pages','saco'],
   [/niceonesa\.com\/ar\/search/,'pages','niceone'],[/luluhypermarket\.com\/ar-sa\/list/,'pages','lulu'],[/amazon\.sa\/s\?/,'pages','amazon']];
  const hit=map.find(([re])=>re.test(url));
  return hit?replies[hit[1]][hit[2]]:null;
 };
 const recorded=async url=>{const body=route(String(url));if(body==null)return{ok:false,status:404,json:async()=>({}),text:async()=>''};
  return{ok:true,status:200,json:async()=>body,text:async()=>typeof body==='string'?body:JSON.stringify(body)}};
 const expectAdapter={extra:{gtin:true,price:true},jarir:{gtin:true,price:true},tamimi:{gtin:true,price:false},danube:{price:true},nahdi:{price:false},
  ikea:{price:true},panda:{gtin:true,price:true},saco:{gtin:true,price:true},niceone:{price:true},lulu:{price:true},amazon:{price:true}};
 for(const [id,want] of Object.entries(expectAdapter)){
  const store=registry.byId.get(id);
  const list=await store.search({fetch:recorded,q:'test',city:'jeddah',priceFromHtml:PW.priceFromHtml});
  assert(list.length>=(id==='nahdi'?1:2),id+' reads its recorded reply ('+list.length+')');
  for(const entry of list){
   assert(/^https:\/\//.test(entry.url)&&entry.title.length>3,id+' gives a link and a title');
   assert(new URL(entry.url).hostname.endsWith(store.host.replace(/^www\./,'')),id+' links to its own shop: '+entry.url);
   if(want.price)assert(entry.price>0,id+' gives a price');
  }
  if(want.gtin)assert(list.some(entry=>/^\d{8,14}$/.test(entry.gtin)),id+' carries the barcode');
 }
 const extra=await registry.byId.get('extra').search({fetch:recorded,q:'x',city:'riyadh'});
 assert(extra.every(entry=>typeof entry.available==='boolean'),'eXtra stock is read for the chosen city');
 // Tamimi and Nahdi price the matched product from its own page.
 const tamimi=registry.byId.get('tamimi'),nahdi=registry.byId.get('nahdi');
 const pricePage='<script type="application/ld+json">{"@type":"Product","offers":{"price":"6.95","priceCurrency":"SAR","availability":"InStock"}}</script>';
 const pageFetch=async()=>({ok:true,status:200,text:async()=>pricePage,json:async()=>({})});
 assert.equal((await tamimi.price({fetch:pageFetch,priceFromHtml:PW.priceFromHtml},{url:'https://www.tamimimarkets.com/products/x'})).price,6.95);
 assert.equal((await nahdi.price({fetch:pageFetch,priceFromHtml:PW.priceFromHtml},{url:'https://www.nahdionline.com/ar-sa/pdp/1'})).price,6.95);
 const drawn=await tamimi.price({fetch:async()=>({ok:true,status:200,text:async()=>'<p>drawn later</p>'}),priceFromHtml:PW.priceFromHtml,product:async()=>({price:7.5,currency:'SAR',available:true})},{url:'https://www.tamimimarkets.com/products/y'});
 assert.equal(drawn.price,7.5,'A price drawn in the browser is read in a compare window');

 // Registry: kinds, defaults, cities, the settings card's city list.
 assert(registry.STORES.length>=26,'Every planned store is registered ('+registry.STORES.length+')');
 for(const store of registry.STORES){
  assert(['api','page','window'].includes(store.method),store.id+' has a method');
  assert(typeof store.search==='function',store.id+' can search');
  assert(translations.ar['priceWatchStore_'+store.id]&&translations.en['priceWatchStore_'+store.id],store.id+' has a name in both languages');
 }
 assert(registry.STORES.every(store=>registry.defaultOn(store)),'Every store is on (no store switches)');
 assert.equal(registry.DEFAULT_CITY,'jeddah');
 const kxSource=read('ui/kinan-experience.js');
 assert.equal(registry.cityOf('Jeddah'),'jeddah');assert.equal(registry.cityOf('الرياض'),'riyadh');assert.equal(registry.cityOf('Cairo'),'','A city abroad has no store city');
 const ids=list=>list.map(store=>store.id);
 assert(!ids(registry.storesFor('grocery')).includes('extra')&&ids(registry.storesFor('grocery')).includes('panda')&&ids(registry.storesFor('grocery')).includes('amazon'),'Grocery: supermarkets and general stores, not electronics');
 assert(!ids(registry.storesFor('electronics')).includes('panda')&&ids(registry.storesFor('electronics')).includes('jarir'),'Electronics: no supermarket-only store');
 {const M=require('../electron/price-compare/match.js'),chicken={title:'ساديا صدور دجاج طرية 2 كج'};assert.notEqual(M.match(chicken,{title:'ساديا صدور دجاج طرية مجمدة ٢٠٠٠غرام'}).match,'reject','2 كج is 2000 g');assert.equal(M.match(chicken,{title:'ساديا صدور دجاج طرية ١٠٠٠غرام'}).match,'reject','1 kg is another size');assert.equal(M.match(chicken,{title:'وفرة صدور دجاج طرية 2 كيلو',brand:'وفرة'}).match,'reject','Another Arabic brand');}
 {const n=PW.productName;assert.equal(n('تسوق ساديا صدور دجاج طرية 2 كج أون لاين | كارفور السعودية'),'ساديا صدور دجاج طرية 2 كج');assert.equal(n('نادك حليب 12×1لتر - تسوق حليب في بنده السعودية'),'نادك حليب 12×1لتر');assert.equal(n('Apple iPhone 15 - 128GB Blue'),'Apple iPhone 15 - 128GB Blue','A plain dash stays');}
 {const sa=ids(registry.storesFor('general')),ae=ids(registry.storesFor('general','AE'));
 assert(sa.includes('aliexpress')&&sa.indexOf('amazon')<sa.indexOf('amazonae')&&sa.indexOf('noon')<sa.indexOf('aliexpress'),'Saudi Arabia: Saudi stores first, then abroad');
 assert(ae[0]==='amazonae'&&ae.includes('amazon'),'UAE: Amazon UAE first, Saudi stores after');}
 assert.equal(kindOf({title:'المراعي حليب طازج كامل الدسم 1 لتر'}),'grocery');
 assert.equal(kindOf({title:'Apple iPhone 15 128GB'}),'electronics');
 assert.equal(kindOf({title:'بنادول اكسترا 24 قرص'}),'pharmacy');
 assert.equal(kindOf({title:'Something',url:'https://www.nahdionline.com/ar-sa/pdp/1'}),'pharmacy');

 // The comparer with three fake stores: a sure match, a likely one, a store that fails.
 const listingsBy={
  one:[{title:'Apple iPhone 15 128GB Blue',url:'https://one.test/a',price:3100,currency:'SAR',available:true,gtin:'195949035319'},
   {title:'Apple iPhone 15 128GB Blue',url:'https://one.test/b',price:2999,currency:'SAR',available:true,gtin:'195949035319'},
   {title:'Spigen case for iPhone 15 Blue',url:'https://one.test/case',price:59,currency:'SAR',available:true}],
  two:[{title:'ابل ايفون 15 بسعة 128 جيجا ازرق',url:'https://two.test/x',price:2950,currency:'SAR',available:true}],
  bad:null
 };
 let calls={};
 const fake=(id,groups)=>({id,host:id+'.test',groups,group:groups[0],region:'sa',country:'SA',barcode:true,method:'api',
  search:async ctx=>{calls[id]=(calls[id]||0)+1;if(!listingsBy[id])throw Error('blocked');return listingsBy[id].filter(()=>ctx.q)}});
 const fakes=[fake('one',['general']),fake('two',['general']),fake('bad',['general'])];
 const savedStores=registry.STORES.splice(0,registry.STORES.length,...fakes);
 try{
  for(const store of fakes)registry.byId.set(store.id,store);
  let clock=1000;
  const comparer=createComparer({fetch:recorded,now:()=>clock,gapMs:0});
  const identity={title:'Apple iPhone 15 128GB Blue',brand:'Apple',gtin:'195949035319',url:'https://own.test/p'};
  const first=await comparer.compare(identity,{});
  const one=first.offers.find(offer=>offer.store==='one'),two=first.offers.find(offer=>offer.store==='two');
  assert.equal(one.url,'https://one.test/b','The cheapest sure listing is the store offer');
  assert.equal(one.match,'sure');
  assert(two&&two.match!=='reject','Arabic title matched');
  assert(!first.offers.some(offer=>offer.url==='https://one.test/case'),'A case is never an offer');
  assert.equal(first.results.find(entry=>entry.store==='bad').status,'error');
  assert.deepEqual(first.offers.map(offer=>offer.price),[...first.offers.map(offer=>offer.price)].sort((a,b)=>a-b),'Offers sorted by price');
  assert.equal(calls.one,1,'A sure barcode match ends the store search');
  await comparer.compare(identity,{});
  const failedCalls=calls.bad;
  await comparer.compare(identity,{});
  assert.equal(calls.bad,failedCalls,'After two failed searches a store cools down');
  clock+=31*60000;
  await comparer.compare(identity,{});
  assert(calls.bad>failedCalls,'The cooldown ends');
  const rejected=await comparer.compare(identity,{rejected:['https://one.test/b']});
  assert.equal(rejected.offers.find(offer=>offer.store==='one').url,'https://one.test/a','A rejected listing is skipped next time');
  const own=await comparer.compare({...identity,url:'https://www.one.test/p'},{});
  assert(!own.searched.includes('one')&&own.searched.includes('two'),'The product\'s own store is not searched');
  // Each store's answer is reported as it comes (the panel shows prices before the slowest store), and the stores
  // that did not answer are counted apart from "not found".
  const streamed=[];
  const live=await comparer.compare(identity,{onResult:(entry,offers)=>streamed.push({store:entry.store,offers:offers.length})});
  assert.equal(streamed.length,live.searched.length,'onResult once per store');
  assert(streamed.some(entry=>entry.offers>0),'Offers reported before the search ends');
  assert(Number.isFinite(live.failed),'The failed stores are counted');
  // A sure match in one language teaches the next store the name in the other (an Arabic title finds nothing in an
  // English catalogue).
  const asked=[];
  listingsBy.one=[{title:'Apple iPhone 15 128GB Blue',url:'https://one.test/en',price:3000,currency:'SAR',available:true,mpn:'MTP43AA/A'}];
  fakes[1].search=async ctx=>{asked.push(ctx.q);return []};
  await comparer.compare({title:'ابل ايفون 15 128 جيجابايت ازرق',brand:'Apple',url:'https://own.test/q'},{});
  assert(asked.some(q=>/iPhone 15/.test(q)),'The English name found at one store is searched at the next: '+JSON.stringify(asked));
 }finally{
  registry.STORES.splice(0,registry.STORES.length,...savedStores);
  for(const store of fakes)registry.byId.delete(store.id);
 }

 // Identity from a product page.
 const identityPage='<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Apple iPhone 15","gtin13":"0195949035319","mpn":"MTML3AH/A","sku":"623512","brand":{"@type":"Brand","name":"Apple"},"image":["https://shop.test/i.jpg"],"offers":{"price":"3279","priceCurrency":"SAR"}}</script>'+
  '<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[{"name":"Home"},{"name":"Phones"},{"name":"Apple"},{"name":"iPhone 15"}]}</script>';
 assert.deepEqual(PW.identityFromHtml(identityPage),{gtin:'0195949035319',mpn:'MTML3AH/A',sku:'623512',brand:'Apple',model:'',image:'https://shop.test/i.jpg',category:'Phones / Apple',kind:''});
 assert.equal(PW.identityFromHtml('<meta property="product:brand" content="Almarai"><meta itemprop="gtin13" content="6281007120800">').gtin,'6281007120800');
 assert(PW.EXTRACT.includes('identityFactory')||PW.EXTRACT.includes('crumbs'),'The page reader returns the identity too');

 // Migration: an item saved before price compare loads with empty offers and identity.
 const old=PW.normalize({items:[{url:'https://shop.test/old',title:'Old',price:10}]}).items[0];
 assert.deepEqual(old.offers,[]);assert.deepEqual(old.rejected,[]);assert.equal(old.compare.status,'idle');assert.equal(old.identity.gtin,'');
 const kept=PW.normalize({compare:{city:'riyadh',stores:{aliexpress:true,unknown:true,jarir:'x'}},items:[{url:'https://shop.test/o',price:5,
  offers:[{store:'jarir',url:'https://www.jarir.com/sa-ar/x.html',price:'4',match:'likely',history:[{at:1,price:4}]},{store:'nope',url:'https://x.test/'},{store:'extra',url:'https://shop.test/o',price:3}],
  compare:{status:'searching',at:1}}]});
 assert.deepEqual(kept.compare,{enabled:true,stores:{}},'Old store switches and the old city are dropped');
 assert.equal(kept.items[0].offers.length,1,'Unknown stores and the product itself are not offers');
 assert.equal(kept.items[0].offers[0].price,4);
 assert.equal(kept.items[0].compare.status,'error','A search cut short by closing the app is not still running');

 // The watcher's channels with a fake comparer and a fake compare window.
 const env2=makeEnv();
 const shop=new Map([['https://own.test/p','<script type="application/ld+json">{"@type":"Product","name":"Apple iPhone 15 128GB Blue","gtin13":"195949035319","brand":"Apple","offers":{"price":"3279","priceCurrency":"SAR"}}</script><title>Apple iPhone 15 128GB Blue</title>'],
  ['https://www.jarir.com/sa-ar/a.html','<script type="application/ld+json">{"@type":"Product","offers":{"price":"3199","priceCurrency":"SAR"}}</script>'],
  ['https://www.extra.com/ar-sa/b','<p>price drawn by script</p>']]);
 const seenIdentity=[];let compareResult=null;
 const fakeComparer={kindOf,compare:async(identity,options)=>{seenIdentity.push({identity,options});return compareResult}};
 const notices2=[];
 class Note2{static isSupported(){return true}constructor(o){notices2.push(o)}show(){}}
 let windowPrice=2899;
 const watch=PW.registerPriceWatchIpc(env2.deps({nativeText:key=>key,NotificationImpl:Note2,comparer:fakeComparer,
  readCompareProduct:async url=>url.includes('extra.com')?{price:windowPrice,currency:'SAR',available:true}:null,
  fetch:async url=>{const html=shop.get(url);return html==null?{ok:false,text:async()=>''}:{ok:true,text:async()=>html}}}));
 const ch=env2.channels;
 const at=Date.now();
 compareResult={kind:'electronics',searched:['jarir','extra','amazon'],results:[{store:'jarir',status:'found'},{store:'extra',status:'found'},{store:'amazon',status:'none'}],
  offers:[{store:'extra',url:'https://www.extra.com/ar-sa/b',title:'آيفون 15 128 جيجا أزرق',price:2999,currency:'SAR',available:true,match:'likely',score:.7,checkedAt:at,history:[{at,price:2999}]},
   {store:'jarir',url:'https://www.jarir.com/sa-ar/a.html',title:'ابل آيفون 15، 128 جيجابايت، ازرق',price:3279,currency:'SAR',available:true,match:'sure',score:1,checkedAt:at,history:[{at,price:3279}]}]};
 const added=await ch['price-watch-add'](env2.normal,{url:'https://own.test/p'});
 assert.equal(added.ok,true);
 assert.equal(added.item.identity.gtin,'195949035319','The identity is read on add');
 assert.equal(added.item.identity.kind,'electronics');
 assert.equal(added.item.compare.status,'searching','Adding a product starts its search');
 await watch.compared(added.item.id);
 assert.equal(seenIdentity[0].identity.title,'Apple iPhone 15 128GB Blue');
 assert.equal(seenIdentity[0].options.country,'SA');assert.equal(seenIdentity[0].options.city,'','No known place: country SA, no city');
 let item=env2.disk().priceWatch.items[0];
 assert.equal(item.compare.status,'done');assert.equal(item.compare.searched,3);
 assert.deepEqual(item.offers.map(offer=>offer.store),['extra','jarir'],'Offers saved by price');
 // Private windows cannot search or answer.
 for(const name of ['price-watch-compare','price-watch-offer']){
  const reply=await ch[name](env2.private,{itemId:item.id,url:item.offers[0].url,action:'reject'});
  assert.equal(reply.error,'private',name+' refused in a private window');
 }
 // Confirm a likely match; reject removes and remembers.
 assert.equal((await ch['price-watch-offer'](env2.normal,{itemId:item.id,url:'https://www.extra.com/ar-sa/b',action:'confirm'})).error,'invalid','No confirmation step any more');
 assert.equal(env2.disk().priceWatch.items[0].offers.find(offer=>offer.url==='https://www.extra.com/ar-sa/b').match,'likely');
 assert.equal((await ch['price-watch-offer'](env2.normal,{itemId:item.id,url:'https://nowhere.test/',action:'reject'})).ok,false);
 // Re-check: Jarir's page gives a lower price (alert names the store); eXtra's price is drawn in the browser (compare window).
 windowPrice=2899;
 const recheck=await ch['price-watch-check'](env2.normal,item.id);
 item=recheck.state.items[0];
 const jarirOffer=item.offers.find(offer=>offer.store==='jarir'),extraOffer=item.offers.find(offer=>offer.store==='extra');
 assert.equal(jarirOffer.price,3199);assert.equal(jarirOffer.previous,3279);
 assert.equal(extraOffer.price,2899,'A price drawn by script is read in a compare window');
 assert(recheck.events.some(event=>event.type==='drop'),'A lower price at another store alerts');
 assert.match(notices2[0].title,/priceWatchStore_/,'The alert names the store');
 // A second search keeps the history, keeps the offer of a store that failed, drops a store's gone offer.
 compareResult={kind:'electronics',searched:['jarir','extra'],results:[{store:'jarir',status:'error'},{store:'extra',status:'found'}],
  offers:[{store:'extra',url:'https://www.extra.com/ar-sa/b',title:'آيفون 15 128 جيجا أزرق',price:2850,currency:'SAR',available:true,match:'likely',score:.7,checkedAt:Date.now(),history:[{at:Date.now(),price:2850}]}]};
 assert.equal((await ch['price-watch-compare'](env2.normal,item.id)).ok,true);
 await watch.compared(item.id);
 item=env2.disk().priceWatch.items[0];
 assert.equal(item.offers.find(offer=>offer.store==='extra').match,'likely','A likely match found again stays likely');
 assert(item.offers.find(offer=>offer.store==='extra').history.length>=2,'Its price history continues');
 assert(item.offers.some(offer=>offer.store==='jarir'),'A store that failed this time keeps its last offer');
 assert.deepEqual(await ch['price-watch-offer'](env2.normal,{itemId:item.id,url:'https://www.jarir.com/sa-ar/a.html',action:'reject'}),{ok:true});
 item=env2.disk().priceWatch.items[0];
 assert(!item.offers.some(offer=>offer.store==='jarir')&&item.rejected.includes('https://www.jarir.com/sa-ar/a.html'),'A rejected offer is removed and remembered');
 await ch['price-watch-compare'](env2.normal,item.id);await watch.compared(item.id);
 assert.deepEqual(seenIdentity[seenIdentity.length-1].options.rejected,['https://www.jarir.com/sa-ar/a.html'],'The next search skips it');
 // A failing comparer ends in the error state, never stuck searching.
 compareResult=null;
 await ch['price-watch-compare'](env2.normal,item.id);await watch.compared(item.id);
 assert.equal(env2.disk().priceWatch.items[0].compare.status,'error');
 // Settings: compare switch and city; a store switch is ignored (every store is searched).
 assert.deepEqual(await ch['price-watch-settings'](env2.normal,{compareEnabled:false,city:'riyadh',store:{id:'aliexpress',on:false}}),{ok:true});
 assert.deepEqual(env2.disk().priceWatch.compare,{enabled:false,stores:{}},'A city from the panel is ignored: it comes from the weather card or the IP');
 const listed=await ch['price-watch-state'](env2.normal);
 assert(listed.catalog.length===registry.STORES.length&&listed.catalog.every(entry=>entry.id&&entry.group),'The panel gets the store list');
 // Compare off: adding a product does not search.
 const before2=seenIdentity.length;
 shop.set('https://own.test/q',shop.get('https://own.test/p'));
 const quietAdd=await ch['price-watch-add'](env2.normal,{url:'https://own.test/q'});
 assert.equal(quietAdd.item.compare.status,'idle');assert.equal(seenIdentity.length,before2);
 env2.cleanup();

 // Wiring and the panel.
 const POLICY2=require('../electron/channel-policy.js').POLICY;
 for(const name of ['price-watch-compare','price-watch-offer'])assert.equal(POLICY2[name]?.private,'deny',name+' denied in private windows');
 assert(/'price-watch-compare',\s*'price-watch-offer'/.test(read('electron/preload.js')),'compare and offer share the shell API regardless of line wrapping');
 const mainSource=read('electron/main.js');
 assert(mainSource.includes('createComparePool({BrowserWindow,session})')&&mainSource.includes('comparer:createComparer(')&&mainSource.includes('readCompareProduct:url=>priceComparePool.product('),'main.js wires the comparer and the compare windows');
 const pool=read('electron/price-compare/window-pool.js');
 assert(pool.includes("PARTITION='persist:kinan-compare'")&&pool.includes('MAX_WINDOWS=2')&&pool.includes('TIMEOUT=20000')&&pool.includes('win.destroy()')&&pool.includes("action:'deny'"),'Compare windows: own partition, two at most, 20 s, destroyed, no popups');
 const ui=read('ui/app-price-watch.js');
 for(const part of ['function offersHTML(','data-kx-price-compare=','data-kx-price-offer-reject','priceWatchCompareCheapest','priceWatchCompareSearching','priceWatchOfferAbroadHint','priceWatchCompareCheaperAt','priceWatchCompareFootnote','api.priceWatchCompare(','api.priceWatchOffer(','function schedulePoll('])
  assert(ui.includes(part),'Price compare UI: '+part);
 assert(ui.includes("kinanConfirm(t('priceWatchMatchRejectAsk')"),'Removing an offer asks through kinanConfirm');
 assert(kxSource.includes('data-kx-price-compare-enabled')&&!kxSource.includes('kxPriceWatchStores')&&!kxSource.includes('data-kx-price-city'),'The settings card has the compare switch, no city list and no store switches');
 const css2=read('ui/experience-v2.css');
 for(const selector of ['.pw-offers{','.pw-offer{','.pw-offer.is-cheapest','.pw-match.is-likely','.pw-offer-ask'])assert(css2.includes(selector),'Price compare style '+selector);
 const block=css2.slice(css2.indexOf('/* Price compare:'),css2.indexOf('/* Empty list. */'));
 assert(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(block),'Price compare colours come from the theme variables');
}

(async()=>{
 const pages=new Map([
  ['https://shop.test/p/1','<script type="application/ld+json">{"@type":"Product","offers":{"price":"80.50","priceCurrency":"USD","availability":"https://schema.org/InStock"}}</script><title>New title</title>']
 ]);
 const fetched=[],notices=[];
 class FakeNotification{static isSupported(){return true}constructor(options){notices.push(options)}show(){}}
 const labels={priceWatchNotifyDrop:'DROP',priceWatchNotifyTarget:'TARGET',priceWatchNotifyRestock:'RESTOCK'};
 const env=makeEnv();
 let activePage={ok:true,url:'https://shop.test/p/1',title:'First product',price:100,currency:'USD',available:true};
 const wc={isDestroyed:()=>false,executeJavaScriptInIsolatedWorld:async()=>activePage};
 const pageProfile={...env.normal,tabs:[{id:1,view:{webContents:wc}}],activeId:1};
 const instance=PW.registerPriceWatchIpc(env.deps({
  nativeText:key=>labels[key]||key,
  fetch:async url=>{fetched.push(url);const html=pages.get(url);if(html==null)return{ok:false,text:async()=>''};return{ok:true,text:async()=>html}},
  // A shop a plain request cannot read (blocked, or no machine-readable price): the hidden page answers instead.
  readPage:async url=>url.startsWith('https://shop.test/rendered')?{ok:true,title:'Rendered product',price:12.5,currency:'SAR',available:true}:null,
  NotificationImpl:FakeNotification,comparer:null,readCompareProduct:null
 }));
 const settings=(patch)=>env.channels['price-watch-settings'](env.normal,patch);
 const check=(id)=>env.channels['price-watch-check'](env.normal,id);
 const add=(profile,payload)=>env.channels['price-watch-add'](profile||env.normal,payload);

 // Empty state, then add from the active page.
 assert.deepEqual(withoutCatalog(await env.channels['price-watch-state'](env.normal)),{enabled:true,notify:true,minDrop:0,intervalMinutes:360,lastCheck:0,compare:{enabled:true,stores:{}},items:[]});
 const first=await add(pageProfile);
 assert.equal(first.ok,true);assert.equal(first.item.price,100);assert.equal(first.updated,false);
 assert.equal(first.state.items.length,1);
 assert.equal(first.item.history.length,1);
 assert.equal(first.item.status,'ok');
 assert.equal(env.disk().priceWatch.items[0].title,'First product','Saved in the profile file');
 const id=first.item.id;

 // A target survives adding the same product again, and the new price joins the history.
 assert.deepEqual(await settings({itemId:id,target:90}),{ok:true});
 activePage={...activePage,price:95};
 const again=await add(pageProfile);
 assert.equal(again.updated,true);
 assert.equal(again.state.items.length,1,'The same link updates one product');
 assert.equal(again.item.target,90);
 assert.equal(again.item.previous,100);
 assert.equal(again.item.price,95);
 assert.equal(again.item.low,95);
 assert.equal(again.item.history.length,2);
 assert.equal(again.item.history[1].price,95);
 assert.equal(again.item.targetHitAt,0);

 // The hidden page reads what the request could not (fetch refused), and a product neither can read is still reported.
 const rendered=await add(env.normal,{url:'https://shop.test/rendered/1'});
 assert.equal(rendered.ok,true,'A shop that refuses the plain request is read in the hidden page');
 assert.equal(rendered.item.price,12.5);assert.equal(rendered.item.currency,'SAR');assert.equal(rendered.item.title,'Rendered product');
 assert.deepEqual(await add(env.normal,{url:'https://shop.test/never-loads'}),{ok:false,error:'fetch-failed'},'Neither way loads: fetch-failed');
 await env.channels['price-watch-remove'](env.normal,rendered.item.id);

 // A private window sees an empty list and cannot call any write channel.
 assert.deepEqual(withoutCatalog(await env.channels['price-watch-state'](env.private)),{enabled:true,notify:true,minDrop:0,intervalMinutes:360,lastCheck:0,compare:{enabled:true,stores:{}},items:[],private:true});
 const before=JSON.stringify(env.disk());
 for(const name of ['price-watch-add','price-watch-remove','price-watch-settings','price-watch-check']){
  const reply=await env.channels[name](env.private,'all');
  assert.equal(reply.ok,false,name+' refused for a private window');
  assert.equal(reply.error,'private',name+' reports the private refusal');
 }
 assert.equal(JSON.stringify(env.disk()),before,'A private window changes nothing');

 // A check reads the page HTML again: a lower price is saved, reaches the target and raises one notification.
 const targetCheck=await check(id);
 assert.equal(targetCheck.ok,true);
 assert.equal(targetCheck.changed,1);
 assert.equal(targetCheck.drops,1);
 assert.equal(targetCheck.targets,1);
 assert.equal(targetCheck.state.items[0].price,80.5);
 assert.equal(targetCheck.state.items[0].previous,95);
 assert.equal(targetCheck.state.items[0].low,80.5);
 assert.equal(targetCheck.state.items[0].title,'New title');
 assert(targetCheck.state.items[0].targetHitAt>0);
 assert.equal(targetCheck.events[0].type,'target');
 assert(targetCheck.state.lastCheck>0);
 assert.equal(notices.length,1);
 assert.match(notices[0].body,/TARGET/);assert.match(notices[0].body,/80\.5/);
 assert.match(notices[0].title,/shop\.test/);

 // The same price again is not a new drop, a new target hit or another notification.
 const repeat=await check(id);
 assert.equal(repeat.changed,0);
 assert.equal(repeat.drops,0);
 assert.equal(repeat.targets,0);
 assert.equal(repeat.events.length,0);
 assert.equal(repeat.state.items[0].history.length,3,'History does not repeat an unchanged price');
 assert.equal(repeat.state.items[0].history[2].price,80.5);
 assert.equal(notices.length,1);

 // Notifications off: the drop is still recorded, but nothing is raised.
 assert.deepEqual(await settings({notify:false}),{ok:true});
 pages.set('https://shop.test/p/1','<script type="application/ld+json">{"@type":"Product","offers":{"price":"70","priceCurrency":"USD"}}</script><title>New title</title>');
 const quiet=await check(id);
 assert.equal(quiet.drops,1);assert.equal(quiet.state.items[0].price,70);
 assert.equal(notices.length,1,'A switched-off notification is not raised');

 // Smallest drop worth an alert: a 1% drop is quiet, a 13% drop alerts.
 assert.deepEqual(await settings({notify:true,minDrop:5}),{ok:true});
 pages.set('https://shop.test/p/1','<script type="application/ld+json">{"@type":"Product","offers":{"price":"69","priceCurrency":"USD"}}</script><title>New title</title>');
 const small=await check(id);
 assert.equal(small.drops,1);assert.equal(notices.length,1,'A drop below the chosen minimum is quiet');
 pages.set('https://shop.test/p/1','<script type="application/ld+json">{"@type":"Product","offers":{"price":"60","priceCurrency":"USD"}}</script><title>New title</title>');
 const big=await check(id);
 assert.equal(big.drops,1);
 assert.equal(notices.length,2);
 assert.match(notices[1].body,/DROP/);assert.match(notices[1].body,/60/);

 // Per-item alerts: one product can stay quiet while the global setting is on.
 assert.deepEqual(await settings({itemId:id,notify:false}),{ok:true});
 pages.set('https://shop.test/p/1','<script type="application/ld+json">{"@type":"Product","offers":{"price":"50","priceCurrency":"USD"}}</script><title>New title</title>');
 const muted=await check(id);
 assert.equal(muted.drops,1);assert.equal(notices.length,2,'An item with its alert off is quiet');
 assert.equal(env.disk().priceWatch.items[0].notify,false);
 assert.deepEqual(await settings({itemId:id,notify:true}),{ok:true});

 // Out of stock adds no alert; the product coming back adds one restock alert.
 pages.set('https://shop.test/p/1','<script type="application/ld+json">{"@type":"Product","offers":{"price":"50","priceCurrency":"USD","availability":"https://schema.org/OutOfStock"}}</script><title>New title</title>');
 const out=await check(id);
 assert.equal(out.state.items[0].status,'outofstock');
 assert.equal(out.state.items[0].available,false);
 assert.equal(out.drops,0);
 assert.equal(out.events.length,0);
 assert.equal(notices.length,2,'Going out of stock is not a price alert');
 pages.set('https://shop.test/p/1','<script type="application/ld+json">{"@type":"Product","offers":{"price":"49","priceCurrency":"USD","availability":"https://schema.org/InStock"}}</script><title>New title</title>');
 const restock=await check(id);
 assert.equal(restock.state.items[0].status,'ok');
 assert.equal(restock.state.items[0].available,true);
 assert.equal(restock.events[0].type,'restock');
 assert.equal(restock.drops,1);
 assert.equal(notices.length,3);
 assert.match(notices[2].body,/RESTOCK/);

 // No repeat alert at the same price; a genuinely lower price alerts again.
 assert.deepEqual(await settings({minDrop:0}),{ok:true});
 const same=await check(id);
 assert.equal(same.events.length,0);assert.equal(notices.length,3);
 pages.set('https://shop.test/p/1','<script type="application/ld+json">{"@type":"Product","offers":{"price":"45","priceCurrency":"USD"}}</script><title>New title</title>');
 const lower=await check(id);
 assert.equal(lower.drops,1);
 assert.equal(lower.events[0].type,'drop');
 assert.equal(notices.length,4);

 // A failing shop backs off: 12h, then 24h, capped at 24h, and the scheduler skips a future retry.
 pages.delete('https://shop.test/p/1');
 const fail1=await check(id);
 assert.equal(fail1.state.items[0].status,'error');
 assert.equal(fail1.state.items[0].failures,1);
 assert(fail1.state.items[0].nextCheckAt-Date.now()>11*HOUR&&fail1.state.items[0].nextCheckAt-Date.now()<13*HOUR);
 const fail2=await check(id);
 assert.equal(fail2.state.items[0].failures,2);
 assert(fail2.state.items[0].nextCheckAt>fail1.state.items[0].nextCheckAt);
 const fail3=await check(id);
 assert.equal(fail3.state.items[0].failures,3);
 const wait=fail3.state.items[0].nextCheckAt-Date.now();
 assert(wait>23*HOUR&&wait<=24*HOUR+5000,'Backoff is capped at a day');
 const fetchesBefore=fetched.length;
 instance.tick();
 await new Promise(resolve=>setTimeout(resolve,25));
 assert.equal(fetched.length,fetchesBefore,'A future retry is not fetched by the scheduler');

 // Changing the interval clears every next check, so the new rhythm starts at once.
 assert.deepEqual(await settings({intervalMinutes:60}),{ok:true});
 assert.equal(env.disk().priceWatch.intervalMinutes,60);
 assert(env.disk().priceWatch.items.every(entry=>entry.nextCheckAt===0),'The new interval replans every product');

 // Add by link reads the page, then re-adding updates it in place and keeps its target and alert.
 pages.set('https://shop.test/link','<script type="application/ld+json">{"@type":"Product","offers":{"price":"25.50","priceCurrency":"USD"}}</script><title>Linked product</title>');
 const linked=await add(env.normal,{url:'https://shop.test/link'});
 assert.equal(linked.ok,true);assert.equal(linked.updated,false);
 assert.equal(linked.item.price,25.5);assert.equal(linked.item.title,'Linked product');assert.equal(linked.item.site,'shop.test');
 assert.equal(linked.state.items.length,2);
 assert.deepEqual(await settings({itemId:linked.item.id,target:20,notify:false}),{ok:true});
 const linkedAgain=await add(env.normal,{url:'https://shop.test/link'});
 assert.equal(linkedAgain.updated,true);
 assert.equal(linkedAgain.state.items.length,2);
 assert.equal(linkedAgain.item.target,20);
 assert.equal(linkedAgain.item.notify,false);

 // A bad link, an unreachable link and a page without a price are refused with their own reason.
 assert.deepEqual(await add(env.normal,{url:'javascript:alert(1)'}),{ok:false,error:'no-page'});
 assert.deepEqual(await add(env.normal,{url:'https://shop.test/missing'}),{ok:false,error:'fetch-failed'});
 pages.set('https://shop.test/no-price','<p>quiet page</p>');
 assert.deepEqual(await add(env.normal,{url:'https://shop.test/no-price'}),{ok:false,error:'no-price'});
 pages.set('https://shop.test/sold-out','<script type="application/ld+json">{"@type":"Product","offers":{"availability":"https://schema.org/OutOfStock"}}</script><title>Sold out item</title>');
 const soldOut=await add(env.normal,{url:'https://shop.test/sold-out'});
 assert.equal(soldOut.ok,true);
 assert.equal(soldOut.item.price,null);
 assert.equal(soldOut.item.status,'outofstock');
 assert.equal(soldOut.item.available,false);
 assert.equal(soldOut.state.items.length,3);

 // Remove one product.
 assert.deepEqual(await env.channels['price-watch-remove'](env.normal,linked.item.id),{ok:true});
 assert.equal(env.disk().priceWatch.items.length,2);

 // The 30-product ceiling refuses a new link but keeps the list intact.
 const seeded=Array.from({length:PW.MAX_ITEMS},(_,i)=>({url:'https://limit.test/p/'+i,title:'Product '+i,price:10+i,currency:'USD'}));
 env.store.priceWatch={enabled:true,notify:true,minDrop:0,intervalMinutes:60,lastCheck:0,items:seeded};
 pages.set('https://shop.test/another','<script type="application/ld+json">{"@type":"Product","offers":{"price":"9.99","priceCurrency":"USD"}}</script>');
 assert.deepEqual(await add(env.normal,{url:'https://shop.test/another'}),{ok:false,error:'limit'});
 assert.equal(env.store.priceWatch.items.length,PW.MAX_ITEMS);
 assert.deepEqual(await env.channels['price-watch-remove'](env.normal,'all'),{ok:true});
 assert.equal(env.disk().priceWatch.items.length,0);

 // A full disk is refused and rolled back in memory.
 activePage={ok:true,url:'https://shop.test/p/1',title:'First product',price:100,currency:'USD',available:true};
 const readded=await add(pageProfile);
 assert.equal(readded.ok,true);
 assert.deepEqual(await settings({notify:false}),{ok:true});
 env.setFault('ENOSPC');
 assert.deepEqual(await settings({notify:true}),{ok:false,error:'saveFailed'});
 assert.equal(env.store.priceWatch.notify,false,'A failed save is rolled back in memory');
 env.setFault(null);
 assert.deepEqual(await env.channels['price-watch-remove'](env.normal,'all'),{ok:true});
 assert.equal(env.disk().priceWatch.items.length,0);
 env.cleanup();

 // A target changed while a check is running: the check never judges the new target by the old one.
 for(const during of ['https://shop.test/t','https://www.jarir.com/sa-ar/t.html'])for(const [next,hit] of [[60,false],[85,true],[null,false]]){
  const e=makeEnv(),ld=price=>`<script type="application/ld+json">{"@type":"Product","offers":{"price":"${price}","priceCurrency":"USD"}}</script>`;
  e.store.priceWatch={items:[{id:'item1',url:'https://shop.test/t',title:'T',price:100,target:90,offers:[{store:'jarir',url:'https://www.jarir.com/sa-ar/t.html',price:99}]}]};
  let edit=null;
  const raised=[];class N{static isSupported(){return true}constructor(o){raised.push(o)}show(){}}
  PW.registerPriceWatchIpc(e.deps({nativeText:k=>k,NotificationImpl:N,comparer:null,
   fetch:async url=>{if(edit&&url===during){const change=edit;edit=null;await e.channels['price-watch-settings'](e.normal,{itemId:'item1',target:change.target})}
    return{ok:true,text:async()=>ld(url.includes('jarir')?99:80)}}}));
  edit={target:next};
  const done=await e.channels['price-watch-check'](e.normal,'item1');
  const saved=done.state.items[0],when=(during.includes('jarir')?'during the offers':'during the product')+', new target '+next;
  assert.equal(saved.target,next,when);assert.equal(saved.price,80,when);
  // While the product is still being read, the new target is the one judged; after it was judged, the next check does it.
  const hitNow=hit&&!during.includes('jarir');
  assert.equal(saved.targetHitAt>0,hitNow,'targetHitAt '+when);
  assert.equal(done.events.some(event=>event.type==='target'),hitNow,'target alert '+when);
  assert(!raised.some(n=>/\(90 USD\)/.test(n.body)),'no alert names the old target '+when);
  const again=await e.channels['price-watch-check'](e.normal,'item1');
  assert.equal(again.state.items[0].targetHitAt>0,next!=null&&80<=next,'the next check judges the new target '+when);
  assert.equal(again.events.some(event=>event.type==='target'),!!(hit&&!hitNow),'the new target alerts once '+when);
  e.cleanup();
 }

 // Policy, preload and main registration.
 const POLICY=require('../electron/channel-policy.js').POLICY;
 assert.equal(POLICY['price-watch-state'].private,'custom');
 for(const name of ['price-watch-add','price-watch-remove','price-watch-settings','price-watch-check']){
  assert.equal(POLICY[name].private,'deny',name+' must be denied in a private window');
  assert.equal(POLICY[name].writes,'store',name+' writes the profile');
 }
 const preload=read('electron/preload.js');
 for(const name of ['price-watch-state','price-watch-add','price-watch-remove','price-watch-settings','price-watch-check'])assert(preload.includes("'"+name+"'"),name+' missing from preload.js');
 const main=read('electron/main.js');
 // 0.9.94: the check used to hand Electron's `session` module to sessionFetch ("session should be an instance of the
 // Session class"), so EVERY check ended as «تعذّر الوصول». It reads through serviceFetch now, and a hidden page is the fallback.
 assert(!/registerPriceWatchIpc\(\{[^}]*sessionFetch\(session,/.test(main)&&main.includes('fetch:(url,init)=>serviceFetch(url,init)')&&main.includes("require('./price-watch-page.js').createPageReader"),'The price watcher reads through serviceFetch with the hidden-page fallback');
 const pageReader=read('electron/price-watch-page.js');
 for(const flag of ['sandbox:true','contextIsolation:true','nodeIntegration:false','show:false'])assert(pageReader.includes(flag),'The hidden price page keeps '+flag);
 assert(pageReader.includes("setWindowOpenHandler(()=>({action:'deny'}))")&&pageReader.includes('setPermissionRequestHandler')&&pageReader.includes('will-download'),'The hidden price page refuses popups, permissions and downloads');
 assert(main.includes("require('./price-watch.js')")&&main.includes('store.priceWatch=normalizePriceWatch(store.priceWatch)')&&main.includes("registerPriceWatchIpc({handle,getStore:()=>store,storeWriter,nativeText"),'The main process registers the watcher with native notification text');

 // Add-ons order and Settings navigation.
 const kx=read('ui/kinan-experience.js'),app=read('ui/app.js'),html=read('ui/index.html');
 const ext=kx.slice(kx.indexOf("if(key==='extensions'){"),kx.indexOf("if(key==='shortcuts')"));
 // The sticky notes moved to a Settings page of their own, so the add-on cards start at the screenshot. The cards follow
 // the one add-ons registry (electron/internal-addons.js, split plan phase 5; scripts/addons-registry-qa.js).
 const ADDONS=require('../electron/internal-addons.js');
 assert.deepEqual(ADDONS.onPage('extensions').map(a=>a.card).slice(0,5),['screenshot','vpn','adblock','video','priceWatch'],'Add-ons order: screenshot, VPN, ad blocker, video skip, price watcher');
 assert(ext.includes("return window.KINAN_ADDONS.onPage('extensions').map(a=>cards[a.card](a)).join('');"),'Settings › Add-ons draws its cards in the registry order');
 for(const part of ["screenshot:a=>addonCard(a.card","vpn:()=>settingsBody('vpn')","adblock:a=>addonCard(a.card",'video:()=>\'<div id="kxExtensionList"','priceWatch:()=>priceWatchSettings()'])assert(ext.includes(part),'Add-ons card: '+part);
 assert(kx.includes("['kxNavGroupBrowsing',['privacy','autofill','search','startup','downloads','printing','performance','siteApps','default']]"),'Printing follows Downloads, Performance and Default browser follow it');
 assert(kx.includes("'kxNavGroupPersonal',['profile','appearance','siteStyles','extensions','stickyNotes'"),'Sticky notes are a Personal navigation page after Add-ons, and site styles sits after Appearance');
 assert(kx.includes("if(key==='downloads')return group('kxDownloads'")&&!kx.includes(')+performanceBody()+defaultBody()'),'Downloads holds no Performance or Default browser cards');
 // (the editor's start page gear opens the KINAN Editor card on the same page, Sami 2026-12-12)
 assert(kx.includes("const SECTION_ALIAS={vpn:'extensions',priceWatch:'extensions',pdfEditor:'extensions'}"),'The price watcher (and VPN, and the KINAN Editor card) open on the Add-ons page; site apps have their own page');
 assert(kx.includes("groupState.set('extensions:priceWatch',true)"));
 assert(kx.includes('function priceWatchSettings()')&&kx.includes("addonCard('priceWatch','priceWatchTitle'"));
 assert(kx.includes('data-kx-price-enabled')&&kx.includes('data-kx-price-clear="1"'));
 assert(kx.includes('data-kx-price-mindrop'),'The smallest drop is a setting');
 assert(kx.includes('data-kx-price-link-form')&&kx.includes("linkRow('priceWatchCustomize'"),'The card adds by link and links to Customize');
 assert(kx.includes("if(name==='price-watch-icons')return openCustomize('sidebar')"),'The Customize row opens the Icons page');
 assert(kx.includes(")['priceWatch','priceWatchTitle',\"price-watch\"]")||/priceWatch','priceWatchTitle',"price-watch"/.test(kx),'The Icons settings lists the price watcher');
 assert(kx.includes("if(x.hasAttribute('data-kx-price-icon'))"),'The card icon switch changes the toolbar');
 assert(kx.includes('window.KINAN_PRICE_WATCH?.mountSettings()'),'Add-ons fills the price card');

 // Toolbar: default, known, side, node, migration and the button itself.
 {
  // Other add-ons (the PDF editor) may follow it, so read the list rather than pin its tail.
  const def=(app.match(/const DEFAULT_TOOLBAR_ITEMS=\[([^\]]*)\]/)||[])[1]||'';
  const items=[...def.matchAll(/'([A-Za-z]+)'/g)].map(m=>m[1]);
  assert(items.includes('priceWatch')&&items.indexOf('screenshot')<items.indexOf('priceWatch')&&items.indexOf('priceWatch')<items.indexOf('hark'),'Price watcher in the default toolbar, after the screenshot and before Hark');
 }
 assert(require('../electron/internal-addons.js').toolbarIds().includes('priceWatch')&&/const DEFAULT_TOOLBAR_SIDES=\{[^}]*KINAN_ADDONS\.toolbarIds\(\)/.test(app),'The price watcher starts in the add-ons launcher (the add-ons registry)');
 assert(app.includes("priceWatch:$('priceWatchToolbar')"));
 assert(app.includes('kinan-price-watch-toolbar-v1'));
 assert(html.includes('id="priceWatchToolbar"')&&html.includes('data-icon="price-watch"'));
 assert(html.indexOf('app.js')<html.indexOf('app-price-watch.js'),'The price watcher shell loads after the core');
 assert(html.includes('id="priceWatchPopover"'));
 const build=read('scripts/build-web-preview.js');
 assert(build.includes("'app-price-watch.js'"),'The preview ships the price watcher shell');
 const preview=read('web-preview/preview-bridge.js');
 assert(preview.includes('priceWatchState')&&preview.includes('priceWatchAdd')&&preview.includes('priceWatchCheck'),'The preview mocks the five calls');
 assert(preview.includes('priceWatchCompare:')&&preview.includes('priceWatchOffer:')&&preview.includes('previewCompareCatalog'),'The preview mocks the two compare calls and the store catalog');
 {
  const registry=require(path.join(root,'electron/price-compare/stores/index.js'));
  const listed=[...preview.matchAll(/\["([a-z]+)","([a-z]+)",([01])\]/g)].map(m=>m[1]+':'+m[2]+':'+(m[3]==='1'));
  assert.deepEqual(listed,registry.STORES.map(store=>store.id+':'+store.group+':'+registry.defaultOn(store)),'The preview store catalog matches the registry');
 }
 const css=read('ui/experience-v2.css');
 for(const selector of ['.kx-price-watch-row','.price-watch-popover-body','#priceWatchPopover','.pw-summary','.pw-item','.pw-spark','.pw-target-form','.pw-empty']){
  assert(css.includes(selector),'The price watcher styles include '+selector);
 }
 assert(css.includes('#priceWatchPopover[hidden]{display:none}'),'The popover stays hidden when it is closed');
 assert(css.includes('section[data-kx-addon="priceWatch"] .pw-item{'),'The settings list is flat inside the card, not a box in a box');

 // The shell: one delegated handler, no native dialogs, target/history/stock and per-item controls.
 const shell=read('ui/app-price-watch.js');
 for(const part of ['priceWatchState','priceWatchAdd','priceWatchCheck','priceWatchRemove','priceWatchSettings']){
  assert(shell.includes(part),part+' is called by the UI');
 }
 assert(shell.includes('function sparkline(')&&shell.includes('pw-spark-line'),'The UI draws a price history sparkline');
 assert(shell.includes('data-kx-price-target-form')&&shell.includes('data-kx-price-target-edit'),'The UI edits a target price');
 assert(shell.includes('data-kx-price-item-notify')&&shell.includes('data-kx-price-link-form'),'The UI has per-item alerts and add-by-link');
 assert(shell.includes("item.status==='outofstock'")&&shell.includes('priceWatchStatusOutOfStock'),'The UI shows out of stock');
 assert(!shell.includes("document.addEventListener('click',")||shell.split("document.addEventListener('click',").length===2,'One delegated click handler');
 assert(!/\b(confirm|alert|prompt)\(/.test(shell.replace(/kinanConfirm\(/g,'')),'No native dialogs in the price watcher');
 assert(shell.includes('window.KINAN_PRICE_WATCH=KINAN_PRICE_WATCH;')&&shell.includes('function openPriceWatchPopover()')&&shell.includes('function closePriceWatchPopover()'),'The shell exposes the popover to Settings and closeAllPopups');

 // Strings and the icon.
 const ar=translations.ar,en=translations.en,keys=Object.keys(ar).filter(k=>/^priceWatch[A-Z]/.test(k));
 assert(keys.length>=60,'Price watcher strings ('+keys.length+')');
 for(const key of keys){
  assert(typeof en[key]==='string'&&en[key],key+' missing in English');
  assert(!/[A-Za-z]{2,}/.test(ar[key]),key+' has Latin letters in Arabic');
  assert(!/[\u0600-\u06ff]/.test(en[key]),key+' has Arabic letters in English');
 }
 for(const key of ['kxSub_priceWatchTitle'])assert(ar[key]&&en[key],key+' missing');
 assert(!/[A-Za-z]{2,}/.test(ar.kxSub_priceWatchTitle));
 for(const key of ['priceWatchNotifyDrop','priceWatchNotifyTarget','priceWatchNotifyRestock']){
  assert(ar[key]&&en[key],key+' must exist for the native notification');
 }
 global.window=global;require('../ui/kinan-icons.js');assert(global.KINAN_ICONS?.has?.('price-watch')||global.KinanIcons.has('price-watch'),'A3 price-watch icon');
 assert(global.KINAN_ICONS?.has?.('target')||global.KinanIcons.has('target'),'The target icon exists');
 // The watcher's switch drives its toolbar icon switch (Customize › Icons): off turns the icon off, on turns it back on.
 assert(read('ui/app-price-watch.js').includes("querySelector('[data-kx-price-icon]')")&&read('ui/app-price-watch.js').includes('icon.checked=next'),'Price watcher off turns the toolbar icon off');
 await priceCompareChecks();
 console.log('PASS price watcher: parsing and availability, targets/history/stock/backoff/hysteresis/min-drop, add by page and link, per-item alerts, profile save/rollback, private refusal, Add-ons/toolbar/Customize wiring, preview mocks, strings ('+keys.length+') and icons; price compare: match cases, recorded store replies, comparer, compare channels, offers re-check and panel.');
})().catch(error=>{console.error(error);process.exit(1)});
