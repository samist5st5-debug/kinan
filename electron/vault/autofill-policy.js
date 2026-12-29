'use strict';
const FIELDS=Object.freeze({
 password:['username','password'],payment:['cardholder','cardNumber','expiry'],
 contact:['fullName','firstName','lastName','email','phone','organization'],
 // An address entry is a whole profile: a form with both contact details and an address is saved once, here,
 // and filled in one pick. Entries saved before (contact and address apart) still work as they were.
 address:['fullName','firstName','lastName','address','address2','city','region','postalCode','country','email','phone','organization'],
 travel:['fullName','passportNumber','frequentFlyer','country']
});
const {webOrigin}=require('../web-origin.js'); // shared with external-links.js and popup-policy.js
function valuesFor(category,raw={}){
 return Object.fromEntries((FIELDS[category]||[]).map(key=>[key,String(raw[key]??'').slice(0,512)]).filter(([,value])=>value));
}
function label(entry){
 if(entry.category==='password')return entry.username||new URL(entry.origin).hostname;
 if(entry.category==='payment')return [entry.cardholder,'•••• '+String(entry.cardNumber||'').slice(-4)].filter(Boolean).join(' · ');
 if(entry.category==='travel')return [entry.fullName,'•••• '+String(entry.passportNumber||entry.frequentFlyer||'').slice(-4)].filter(Boolean).join(' · ');
 return entry.fullName||entry.email||entry.address||entry.phone||entry.title;
}
// Sites where the user chose "Never" for saving logins: exact web origins, newest first, at most 500.
function normalizeNeverSites(list){
 const out=[];
 for(const value of Array.isArray(list)?list:[]){const origin=webOrigin(value);if(origin&&origin===value&&!out.includes(origin))out.push(origin);if(out.length>=500)break}
 return out;
}
// Same site for saved logins: same scheme and port, host equal once a leading "www." is dropped
// (www.example.com and example.com are one site; login.example.com is not).
function sameSite(a,b){
 try{const x=new URL(a),y=new URL(b);
  return /^https?:$/.test(x.protocol)&&x.protocol===y.protocol&&x.port===y.port&&x.hostname.replace(/^www\./,'')===y.hostname.replace(/^www\./,'')}
 catch{return false}
}
const neverSave=(list,origin)=>Array.isArray(list)&&!!origin&&list.some(x=>sameSite(x,origin));
// Values to fill: a full name made from first + last name, or first / last name taken from the full name.
function fillValues(category,entry){
 const values=valuesFor(category,entry);
 if(category==='contact'||category==='address'){
  const parts=String(values.fullName||'').trim().split(/\s+/).filter(Boolean);
  if(!values.firstName&&parts.length)values.firstName=parts[0];
  if(!values.lastName&&parts.length>1)values.lastName=parts.slice(1).join(' ');
  if(!values.fullName&&(values.firstName||values.lastName))values.fullName=[values.firstName,values.lastName].filter(Boolean).join(' ');
 }
 return values;
}
// The saved entry a submission belongs to, across all sites: identical data, or the same email / phone
// (contact), street line (address), card number (payment) or passport (travel) — then it is an update.
const digits=value=>String(value||'').replace(/\D/g,'');
const IDENTITY={contact:[['email',v=>String(v||'').trim().toLowerCase()],['phone',digits]],address:[['address',v=>String(v||'').trim().toLowerCase()]],
 payment:[['cardNumber',digits]],travel:[['passportNumber',v=>String(v||'').replace(/\s/g,'').toUpperCase()]]};
function sameEntry(entries,category,values){
 const list=(Array.isArray(entries)?entries:[]).filter(e=>e&&e.category===category);
 const exact=list.find(e=>unchanged(e,values));if(exact)return exact;
 for(const [field,norm] of IDENTITY[category]||[]){
  const wanted=norm(values[field]);if(!wanted)continue;
  const found=list.find(e=>norm(e[field])===wanted);if(found)return found;
 }
 return null;
}
function unchanged(existing,values){return !!existing&&Object.entries(values).every(([key,value])=>String(existing[key]||'')===value)}
// Duplicate logins require the exact web origin and exact credentials. Independent
// hosted tenants, ports, schemes and case-sensitive accounts must stay separate.
// Other data uses identical normalized values. No secret leaves this function.
// Legacy display helper only; credential identity below uses exact web origins.
const SECOND_LEVEL=new Set(['com','net','org','gov','edu','co','ac','sch','med']);
function parentDomain(origin){
 let host='';try{host=new URL(origin).hostname.toLowerCase().replace(/^www\./,'')}catch{return ''}
 if(/^[\d.]+$/.test(host)||!host.includes('.'))return host;
 const parts=host.split('.'),take=parts.length>2&&parts.at(-1).length===2&&SECOND_LEVEL.has(parts.at(-2))?3:2;
 return parts.slice(-take).join('.');
}
const newest=x=>Math.max(x.lastUsedAt||0,x.updatedAt||0,x.createdAt||0);
function duplicateGroups(entries){
 const groups=new Map();
 for(const entry of Array.isArray(entries)?entries:[]){
  if(!entry||!FIELDS[entry.category])continue;
  let key;
  if(entry.category==='password'){
   if(!entry.password)continue;
   const origin=webOrigin(entry.origin);if(!origin)continue;
   key=JSON.stringify(['password',origin,String(entry.username||''),entry.password]);
  }else{
   const values=valuesFor(entry.category,fillValues(entry.category,entry));
   const clean=Object.entries(values).map(([k,v])=>[k,String(v).trim().toLowerCase().replace(/\s+/g,' ')]).filter(([,v])=>v).sort();
   if(!clean.length)continue;
   key=entry.category+'\u0000'+JSON.stringify(clean);
  }
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(entry);
 }
 return [...groups.values()].filter(list=>list.length>1).map(list=>{
  const sorted=[...list].sort((a,b)=>newest(b)-newest(a)),keep=sorted[0];
  return {category:keep.category,keepId:keep.id,removeIds:sorted.slice(1).map(x=>x.id),count:list.length,
   domain:keep.category==='password'?new URL(keep.origin).hostname:'',label:label(keep)};
 }).sort((a,b)=>b.count-a.count);
}
module.exports={parentDomain,duplicateGroups,FIELDS,webOrigin,valuesFor,fillValues,sameEntry,label,unchanged,normalizeNeverSites,neverSave,sameSite};
