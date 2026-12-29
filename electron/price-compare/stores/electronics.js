'use strict';
// Electronics stores. eXtra and Jarir answer from their public search services (the keys their own pages ship), which
// carry the barcode and model number; Saco's search page embeds its listings; the rest are read in a compare window.
const {getJson,enc,listing,valid,pageSearch}=require('./common.js');

// eXtra: Unbxd search. Stock is per city ("SA-jeddah_inStock").
const EXTRA_KEY='8fb45132f31d81ab46966cc135c24430',EXTRA_SITE='ss-unbxd-auk-extra-saudi-ar-prod11541714990564';
const EXTRA_CITY={riyadh:'riyadh',jeddah:'jeddah',dammam:'dammam',makkah:'makkah',madinah:'madinah',khobar:'alkhobar',taif:'attaif',
 tabuk:'tabuk',abha:'abha',qassim:'buraidah',hail:'hail',jazan:'jazan',ahsa:'alhafuf'};
const extra={
 id:'extra',host:'extra.com',groups:['electronics','home'],method:'api',barcode:true,
 async search(ctx){
  const data=await getJson(ctx,`https://search.unbxd.io/${EXTRA_KEY}/${EXTRA_SITE}/search?q=${enc(ctx.q)}&rows=12&start=0&fields=*&variants=false`);
  const city=EXTRA_CITY[ctx.city]||'jeddah';
  return valid((data?.response?.products||[]).map(p=>{
   const stock=Array.isArray(p.inStock)?p.inStock.includes('SA-'+city+'_inStock'):String(p.inStockFlag)==='true';
   return listing({title:p.nameAr||p.nameEn,url:p.urlAr?'https://www.extra.com/ar-sa'+p.urlAr:p.productUrl,price:p.sellingPrice??p.price,
    currency:p.currency||'SAR',available:stock&&String(p.isDiscontinued)!=='true',image:Array.isArray(p.imageUrl)?p.imageUrl[0]:p.imageUrl,
    gtin:Array.isArray(p.barCode)?p.barCode[0]:p.barCode,brand:p.brandEn,mpn:p.modelNumber,sku:p.productCode});
  }));
 }
};
// Jarir: Constructor.io; metadata holds the barcode and the maker's part number. The Arabic catalogue answers first; a
// query it finds nothing for (Latin model words often) is asked of the English catalogue, whose links are the same.
const jarir={
 id:'jarir',host:'jarir.com',groups:['electronics'],method:'api',barcode:true,
 async search(ctx){
  let results=[];
  for(const key of ['key_g0Gi7pKaE5cyqDGl','key_KcSYfmQTEwRpBnd9']){
   const data=await getJson(ctx,`https://ac.cnstrc.com/search/${enc(ctx.q)}?key=${key}&num_results_per_page=12`);
   results=data?.response?.results||[];
   if(results.length)break;
  }
  return valid(results.map(r=>{
   const d=r.data||{},m=d.metadata||{};
   return listing({title:m.name||r.value,url:d.url?'https://www.jarir.com/sa-ar/'+String(d.url).replace(/^\/+/,''):'',price:d.price??m.price,
    available:d.is_in_stock??m.is_in_stock??null,image:d.image_url,gtin:m.bar_code1||m.bar_code2,brand:m.brand,mpn:m.mpn,sku:d.sku});
  }));
 }
};
// Saco: the search page embeds its Algolia hits; a product link is /ar/product/<url_key>.
const saco={
 id:'saco',host:'saco.sa',groups:['electronics','home'],method:'page',
 search:ctx=>pageSearch(ctx,'https://www.saco.sa/products-search?q='+enc(ctx.q),{link:o=>o.url_key?'https://www.saco.sa/ar/product/'+o.url_key:''})
};
const virgin={id:'virgin',host:'virginmegastore.sa',groups:['electronics'],method:'window',
 search:ctx=>pageSearch(ctx,'https://www.virginmegastore.sa/ar/search/?text='+enc(ctx.q),{windowOnly:true})};
const sharafdg={id:'sharafdg',host:'ksa.sharafdg.com',groups:['electronics'],method:'window',
 search:ctx=>pageSearch(ctx,'https://ksa.sharafdg.com/?q='+enc(ctx.q)+'&post_type=product',{windowOnly:true})};
const blackbox={id:'blackbox',host:'blackbox.com.sa',groups:['electronics'],method:'window',
 search:ctx=>pageSearch(ctx,'https://www.blackbox.com.sa/ar/catalogsearch/result/?q='+enc(ctx.q),{windowOnly:true})};
module.exports=[extra,jarir,saco,virgin,sharafdg,blackbox];
