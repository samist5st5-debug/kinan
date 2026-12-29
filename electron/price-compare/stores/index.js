'use strict';
// The store registry. Each store says which kinds of product it sells (groups), whether it is a Saudi store or a global
// one, and how it is searched (method): 'api' (its public search service), 'page' (its search page's embedded data, read
// over the network and, when that fails, in a compare window) or 'window' (only a compare window reads it, since it
// answers plain requests with a block page). General stores are searched for every product; the others only when the
// product's kind is one they sell. Global stores are off until the user turns them on.
const electronics=require('./electronics.js');
const grocery=require('./grocery.js');
const health=require('./health-beauty.js');
const general=require('./general.js');

const KINDS=['electronics','grocery','pharmacy','fashion','home'];
const GROUPS=['general',...KINDS,'global'];
const CITIES=['riyadh','jeddah','dammam','makkah','madinah','khobar','taif','tabuk','abha','qassim','hail','jazan','ahsa'];
const DEFAULT_CITY='jeddah';
const STORES=[...general.stores,...electronics,...grocery,...health].map(store=>Object.freeze({region:'sa',country:'SA',barcode:false,...store,
 group:store.region==='global'?'global':store.groups.includes('general')?'general':store.groups[0]}));
const byId=new Map(STORES.map(store=>[store.id,store]));
// The city id for a place name from the weather card or the IP (English or Arabic); '' when it is none of these.
const CITY_NAMES={riyadh:['riyadh','الرياض'],jeddah:['jeddah','jiddah','جدة'],dammam:['dammam','الدمام'],makkah:['makkah','mecca','مكة'],
 madinah:['madinah','medina','المدينة'],khobar:['khobar','الخبر'],taif:['taif','الطائف'],tabuk:['tabuk','تبوك'],abha:['abha','أبها','ابها'],
 qassim:['qassim','buraidah','buraydah','القصيم','بريدة'],hail:['hail','حائل'],jazan:['jazan','jizan','جازان'],ahsa:['ahsa','hofuf','hufuf','الأحساء','الهفوف']};
const cityOf=name=>{const n=String(name||'').toLowerCase();return CITIES.find(id=>CITY_NAMES[id].some(word=>n.includes(word)))||''};
// Every store is searched (Sami, 2026-11-16: no store switches for the user; global stores carry a tax and shipping hint).
const defaultOn=()=>true;

// The stores to search for a product of this kind, the person's country first (weather city, else IP; Sami 2026-11-16:
// local stores first, then abroad). Older saved switches are ignored.
function storesFor(kind,country='SA'){
 const local=store=>store.country===country?0:1;
 return STORES.filter(store=>(store.groups.includes('general')||!kind||store.groups.includes(kind)||(kind==='general'&&store.group==='electronics'))).sort((a,b)=>local(a)-local(b));
}
// A link's own store (so a product is never compared with itself).
function storeOfUrl(url){
 let host='';
 try{host=new URL(url).hostname.replace(/^www\./,'')}catch{return null}
 return STORES.find(store=>host===store.host||host.endsWith('.'+store.host))||null;
}
module.exports={STORES,KINDS,GROUPS,DEFAULT_CITY,byId,storesFor,storeOfUrl,defaultOn,cityOf};
