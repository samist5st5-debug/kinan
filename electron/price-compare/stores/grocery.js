'use strict';
// Supermarkets. Danube answers from its Algolia index, Tamimi from Constructor.io (which has no prices, so each found
// product page is read for its price), Panda and LuLu embed their listings in the search page; Carrefour is read in a
// compare window. Othaim has no web shop (its site is the company's; it sells through its app and an Amazon.sa store).
const {getJson,enc,listing,valid,pageSearch,productPrice}=require('./common.js');
const danube={
 id:'danube',host:'danube.sa',groups:['grocery'],method:'api',barcode:false,
 async search(ctx){
  const data=await getJson(ctx,'https://1D2IEWLQAD-dsn.algolia.net/1/indexes/spree_products/query',{method:'POST',
   headers:{'content-type':'application/json','x-algolia-api-key':'87ca3b6b2ce56f0bb76fc194a8d170e2','x-algolia-application-id':'1D2IEWLQAD'},
   body:JSON.stringify({query:ctx.q,hitsPerPage:12})});
  return valid((data?.hits||[]).map(h=>listing({title:h.full_name_ar||h.name_ar||h.full_name_en,url:h.url_ar?'https://www.danube.sa/ar'+h.url_ar:'',
   price:h.price,available:String(h.in_stock)!=='False'&&h.in_stock!==false,image:h.image,brand:h.brand_en||h.brand_ar,sku:h.master_id})));
 },
 // The index keeps the price before offers (56.99 for a product sold at 39.99): the matched product's page has the current one.
 pagePrice:true,
 price:(ctx,entry)=>productPrice(ctx,entry.url)
};
const panda={
 id:'panda',host:'panda.sa',groups:['grocery'],method:'page',barcode:true,
 search:ctx=>pageSearch(ctx,'https://panda.sa/ar/plp?search_key='+enc(ctx.q),{link:o=>o.id?'https://panda.sa/ar/p/'+o.id:''})
};
const lulu={
 id:'lulu',host:'gcc.luluhypermarket.com',groups:['grocery','electronics','home'],method:'page',
 search:ctx=>pageSearch(ctx,'https://gcc.luluhypermarket.com/ar-sa/list/?search_text='+enc(ctx.q)).then(list=>list.map(entry=>({...entry,
  url:entry.url.replace(/^https:\/\/gcc\.luluhypermarket\.com\/(?!ar-sa\/)/,'https://gcc.luluhypermarket.com/ar-sa/')})))
};
const tamimi={
 id:'tamimi',host:'tamimimarkets.com',groups:['grocery'],method:'api',barcode:true,
 async search(ctx){
  const data=await getJson(ctx,`https://ac.cnstrc.com/search/${enc(ctx.q)}?key=key_nx6GIIy1DgcBsOjt&num_results_per_page=6`);
  const found=valid((data?.response?.results||[]).map(r=>{
   const d=r.data||{};
   return listing({title:[d.brand,r.value,d.variant].filter(Boolean).join(' '),url:String(d.url||'').replace('//ecom.tamimimarkets.com/','//www.tamimimarkets.com/'),
    price:null,image:d.image_url,gtin:d.barcode,brand:d.brand,sku:d.variation_id||d.id});
  }));
  return found;
 },
 // Prices only on the product page: the comparer reads it for the listing it matched.
 async price(ctx,entry){
  return productPrice(ctx,entry.url);
 }
};
const carrefour={id:'carrefour',host:'carrefourksa.com',groups:['grocery','electronics','home'],method:'window',
 search:ctx=>pageSearch(ctx,'https://www.carrefourksa.com/mafsau/ar/search?keyword='+enc(ctx.q),{windowOnly:true})};
module.exports=[danube,panda,lulu,tamimi,carrefour];
