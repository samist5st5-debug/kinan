'use strict';
// Shared pieces of the store adapters. An adapter answers search(ctx) with listings {title,url,price,currency,available,
// image,gtin,brand,mpn,sku}; ctx carries the query, the user's city, a fetch that goes out on the user's own connection
// (the browser session, so the VPN and the Saudi address apply), and page(url,options) that opens the store's search page
// in a hidden compare window and reads it there (electron/price-compare/window-pool.js).
const scan=require('../scan.js');
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const TIMEOUT=12000;
const HEADERS={'user-agent':UA,'accept-language':'ar-SA,ar;q=0.9,en;q=0.8'};

async function request(ctx,url,init={},kind='json'){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),init.timeout||TIMEOUT);
 try{
  const response=await ctx.fetch(url,{method:init.method||'GET',body:init.body,signal:controller.signal,credentials:'omit',
   headers:{...HEADERS,accept:kind==='json'?'application/json':'text/html,application/xhtml+xml',...(init.headers||{})}});
  if(!response?.ok){const error=Error('http '+(response?.status||0));error.status=response?.status||0;throw error}
  return kind==='json'?await response.json():await response.text();
 }finally{clearTimeout(timer)}
}
const getJson=(ctx,url,init)=>request(ctx,url,init,'json');
const getText=(ctx,url,init)=>request(ctx,url,init,'text');
const enc=value=>encodeURIComponent(String(value||'').trim());
const listing=raw=>({title:scan.clean(raw.title,220),url:raw.url||'',price:scan.priceValue(raw.price),currency:raw.currency||'SAR',
 available:raw.available==null?null:!!raw.available,image:raw.image||'',gtin:raw.gtin?String(raw.gtin).replace(/\D/g,''):'',
 brand:scan.clean(raw.brand||'',60),mpn:scan.clean(raw.mpn||'',60),sku:scan.clean(raw.sku||'',60)});
const valid=list=>(Array.isArray(list)?list:[]).filter(entry=>entry&&entry.title&&entry.url&&/^https?:/.test(entry.url));
// A server-rendered search page: read its embedded data, and when the page answers but carries nothing (a shell that
// fills itself in the browser) or the request is refused, read the same page in a hidden compare window.
async function pageSearch(ctx,url,options={}){
 let items=[];
 if(!options.windowOnly){
  try{items=scan.fromHtml(await getText(ctx,url),url,{link:options.link})}catch(error){if(!ctx.page)throw error}
 }
 if(!items.length&&ctx.page)items=await ctx.page(url,{link:options.link,wait:options.wait});
 return valid(items.map(entry=>listing({...entry,currency:entry.currency||options.currency||'SAR'})));
}
// A product page's own price (for stores whose search carries none, or a stale one): its HTML first, then the page read
// in a compare window when the price is drawn in the browser.
async function productPrice(ctx,url){
 try{
  const html=await getText(ctx,url);
  const found=ctx.priceFromHtml?.(html);
  if(found&&(found.price!=null||found.available===false))return found;
 }catch(error){if(!ctx.product)throw error}
 return ctx.product?await ctx.product(url):null;
}
module.exports={UA,getJson,getText,enc,listing,valid,pageSearch,productPrice,scan};
