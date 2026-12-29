'use strict';
// npm run check:coupon-sources-live — reads the five coupon sites' real catalogues over the network (read-only GETs, no
// query, nothing about any page) with the same parsers the browser uses, and prints how many codes each gives for a
// handful of Arab store checkouts. Exits 1 when a site no longer answers in the expected shape, so a changed source is
// noticed. Plain Node 18+, the same on Windows. Not part of `npm run check` (it needs the internet).
const sources=require('../electron/coupon-sources.js');
const STORES=[
 ['https://www.amazon.sa/checkout/p/p-1/pay','amazon.sa'],['https://www.amazon.ae/checkout/p/p-1/pay','amazon.ae'],
 ['https://www.amazon.eg/checkout/p/p-1/pay','amazon.eg'],['https://www.noon.com/saudi-ar/checkout/','noon.com'],
 ['https://www.noon.com/uae-en/checkout/','noon.com'],['https://www.noon.com/egypt-ar/checkout/','noon.com'],
 ['https://www.noon.com/kuwait-ar/checkout/','noon.com'],['https://www.namshi.com/qatar-ar/checkout','namshi.com'],
 ['https://www.namshi.com/bahrain-en/checkout','namshi.com'],['https://www.namshi.com/oman-ar/checkout','namshi.com'],
 ['https://ar.shein.com/checkout','shein.com'],['https://www.nahdionline.com/ar-sa/checkout','nahdionline.com'],
 ['https://www.jumia.com.eg/checkout/','jumia.com.eg'],['https://www.iherb.com/cart','iherb.com']
];
(async()=>{
 const per={},status=[];
 for(const source of sources.SOURCES){
  const started=Date.now();
  try{
   const response=await fetch(source.url,{headers:{accept:'application/json','user-agent':'KINAN coupon-sources check'}});
   if(!response.ok)throw Error('HTTP '+response.status);
   const json=await response.json();
   const licence=String(json.license||json.meta?.license||'');
   per[source.id]=sources.PARSERS[source.id](json);
   status.push({id:source.id,ok:per[source.id].length>0,codes:per[source.id].length,licence,ms:Date.now()-started});
  }catch(error){status.push({id:source.id,ok:false,error:String(error.message||error)})}
 }
 for(const s of status)console.log((s.ok?'OK  ':'FAIL')+' '+s.id.padEnd(13)+(s.ok?String(s.codes).padStart(5)+' codes  licence: '+(s.licence||'(stated on the site)')+'  '+s.ms+' ms':'  '+(s.error||'no codes')));
 const index={stores:sources.buildIndex(per)};
 let codes=0;for(const list of Object.values(index.stores))codes+=list.length;
 console.log('index: '+Object.keys(index.stores).length+' stores, '+codes+' codes after merging and de-duplicating');
 for(const [url,host] of STORES){
  const list=sources.sourcedCodes(index,url,host,12);
  console.log((sources.countryOfUrl(url)||'--').padEnd(3)+url.padEnd(48)+String(list.length).padStart(3)+'  '+list.slice(0,6).map(x=>x.code+'('+x.sources.length+')').join(' '));
 }
 const failed=status.filter(s=>!s.ok);
 if(failed.length){console.error('FAIL coupon sources live: '+failed.map(s=>s.id).join(', '));process.exit(1)}
 console.log('PASS coupon sources live: all five sites answered and parsed');
})();
