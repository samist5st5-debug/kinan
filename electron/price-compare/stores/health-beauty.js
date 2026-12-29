'use strict';
// Pharmacies and beauty. Nahdi's Algolia index finds the product (a product page is /ar-sa/pdp/<sku>) but its prices and
// stock run behind the shop, so the matched product's own page gives the price; Nice One embeds its listings in the
// search page; Al-Dawaa and Sephora are read in a compare window.
const {getJson,enc,listing,valid,pageSearch,productPrice}=require('./common.js');
const nahdi={
 id:'nahdi',host:'nahdionline.com',groups:['pharmacy'],method:'api',barcode:false,
 async search(ctx){
  const data=await getJson(ctx,'https://H9X4IH7M99-dsn.algolia.net/1/indexes/prod_ar_products/query',{method:'POST',
   headers:{'content-type':'application/json','x-algolia-api-key':'2bbce1340a1cab2ccebe0307b1310881','x-algolia-application-id':'H9X4IH7M99'},
   body:JSON.stringify({query:ctx.q,hitsPerPage:12})});
  return valid((data?.hits||[]).map(h=>listing({title:[h.name,h.quantity&&String(h.name||'').indexOf(h.quantity)<0?h.quantity:''].filter(Boolean).join(' '),
    url:h.sku?'https://www.nahdionline.com/ar-sa/pdp/'+h.sku:'',price:null,
    image:/nahdi\.loc|placeholder/.test(h.image_url||'')?'':h.image_url,brand:h.manufacturer,sku:h.sku})));
 },
 price:(ctx,entry)=>productPrice(ctx,entry.url)
};
const niceone={
 id:'niceone',host:'niceonesa.com',groups:['pharmacy'],method:'page',
 search:ctx=>pageSearch(ctx,'https://niceonesa.com/ar/search?q='+enc(ctx.q))
};
const dawaa={id:'dawaa',host:'al-dawaa.com',groups:['pharmacy'],method:'window',
 search:ctx=>pageSearch(ctx,'https://www.al-dawaa.com/arabic/catalogsearch/result/?q='+enc(ctx.q),{windowOnly:true})};
const sephora={id:'sephora',host:'sephora.me',groups:['pharmacy'],method:'window',
 search:ctx=>pageSearch(ctx,'https://www.sephora.me/sa-ar/search?q='+enc(ctx.q),{windowOnly:true})};
module.exports=[nahdi,niceone,dawaa,sephora];
