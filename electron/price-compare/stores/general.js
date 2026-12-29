'use strict';
// General stores (searched for every product), fashion and home stores, and the global stores (off until the user turns
// them on). Amazon's search page is read from its result cards; IKEA answers from its search service; the rest are read in
// a compare window.
const {getJson,getText,enc,listing,valid,pageSearch,scan}=require('./common.js');

// Amazon result cards: data-asin, the title in <h2>, the first price that is not the list price, the card's image.
function amazonCards(html,origin){
 const out=[];
 const parts=String(html||'').split('data-component-type="s-search-result"');
 for(let i=1;i<parts.length&&out.length<24;i++){
  const card=parts[i].slice(0,40000);
  const before=[...parts[i-1].slice(-800).matchAll(/data-asin="([A-Z0-9]{10})"/g)].pop();
  const asin=before?.[1]||card.match(/\/dp\/([A-Z0-9]{10})/)?.[1];
  const title=(card.match(/<h2[^>]*aria-label="([^"]+)"/)||card.match(/<h2[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span>/)||[])[1];
  if(!asin||!title)continue;
  const offscreen=[...card.matchAll(/class="a-offscreen">([^<]+)</g)].map(m=>m[1]).filter(text=>!/[:：]/.test(text));
  const whole=card.match(/a-price-whole">([^<]+)</)?.[1];
  const price=scan.priceValue(offscreen[0]||whole);
  if(!price)continue;
  const image=card.match(/<img[^>]+class="s-image"[^>]+src="([^"]+)"/)?.[1]||'';
  out.push(listing({title:scan.clean(title),url:origin+'/dp/'+asin,price,currency:scan.currencyCode(offscreen[0])||'',
   available:!/غير متوفر حالي|Currently unavailable/i.test(card),image,sku:asin}));
 }
 return out;
}
const amazonStore=(id,origin,currency,region,country,query)=>({
 id,host:new URL(origin).hostname.replace(/^www\./,''),groups:['general'],method:'page',region,country,
 async search(ctx){
  const url=origin+'/s?k='+enc(ctx.q)+(query||'');
  let items=[];
  try{items=amazonCards(await getText(ctx,url),origin)}catch(error){if(!ctx.page)throw error}
  if(!items.length&&ctx.page)items=await pageSearch(ctx,url,{windowOnly:true,currency});
  return valid(items.map(entry=>({...entry,currency:entry.currency||currency})));
 }
});
const amazon=amazonStore('amazon','https://www.amazon.sa','SAR','sa','SA','&language=ar_AE');
const noon={id:'noon',host:'noon.com',groups:['general'],method:'window',
 search:ctx=>pageSearch(ctx,'https://www.noon.com/saudi-ar/search/?q='+enc(ctx.q),{windowOnly:true})};

const ikea={
 id:'ikea',host:'ikea.com',groups:['home'],method:'api',
 async search(ctx){
  const data=await getJson(ctx,'https://sik.search.blue.cdtapps.com/sa/ar/search-result-page?q='+enc(ctx.q)+'&size=12&types=PRODUCT');
  const found=[];
  const walk=node=>{
   if(!node||typeof node!=='object'||found.length>=24)return;
   if(Array.isArray(node)){node.forEach(walk);return}
   if(typeof node.pipUrl==='string'&&node.salesPrice){
    found.push(listing({title:[node.name,node.typeName,node.itemMeasureReferenceText,node.colors?.[0]?.name||node.validDesignText].filter(Boolean).join(' '),
     url:node.pipUrl,price:node.salesPrice.numeral??node.salesPrice.current?.wholeNumber,currency:node.salesPrice.currencyCode||'SAR',
     available:node.onlineSellable===false?false:null,image:node.mainImageUrl,brand:'IKEA',mpn:node.itemNo,sku:node.itemNo}));
    return;
   }
   for(const value of Object.values(node))walk(value);
  };
  walk(data);
  return valid(found);
 }
};
const namshi={id:'namshi',host:'namshi.com',groups:['fashion'],method:'window',
 search:ctx=>pageSearch(ctx,'https://www.namshi.com/saudi-ar/search?q='+enc(ctx.q),{windowOnly:true})};
const centrepoint={id:'centrepoint',host:'centrepointstores.com',groups:['fashion','home'],method:'window',
 search:ctx=>pageSearch(ctx,'https://www.centrepointstores.com/sa/ar/search?q='+enc(ctx.q),{windowOnly:true})};

const aliexpress={id:'aliexpress',host:'aliexpress.com',groups:['general'],method:'window',region:'global',country:'any',
 search:ctx=>pageSearch(ctx,'https://ar.aliexpress.com/w/wholesale-'+enc(String(ctx.q).replace(/\s+/g,'-'))+'.html',{windowOnly:true,currency:'SAR'})};
const shein={id:'shein',host:'shein.com',groups:['fashion','home'],method:'window',region:'global',country:'any',
 search:ctx=>pageSearch(ctx,'https://ar.shein.com/pdsearch/'+enc(ctx.q)+'/',{windowOnly:true})};
const trendyol={id:'trendyol',host:'trendyol.com',groups:['fashion','home'],method:'window',region:'global',country:'any',
 search:ctx=>pageSearch(ctx,'https://www.trendyol.com/ar/sr?q='+enc(ctx.q),{windowOnly:true})};
const ebay={id:'ebay',host:'ebay.com',groups:['general'],method:'window',region:'global',country:'any',
 search:ctx=>pageSearch(ctx,'https://www.ebay.com/sch/i.html?_nkw='+enc(ctx.q),{windowOnly:true,currency:'USD'})};
const amazonAe=amazonStore('amazonae','https://www.amazon.ae','AED','global','AE','&language=ar_AE');
const amazonUs=amazonStore('amazonus','https://www.amazon.com','USD','global','US','');
module.exports={stores:[amazon,noon,ikea,namshi,centrepoint,aliexpress,shein,trendyol,ebay,amazonAe,amazonUs],amazonCards};
