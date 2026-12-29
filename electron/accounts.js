'use strict';
// Accounts: named, colored, isolated browser sessions (their own cookies, logins and site storage).
// The normal browser session is the implicit "main" account and is never stored in this list.
// Everything here is pure: the main process owns the sessions, this file owns the rules.
const crypto=require('node:crypto');
const COLORS=Object.freeze(['teal','purple','coral','blue','amber','pink','green','red']);
const MAX_ACCOUNTS=12,MAX_PER_SITE=5,NAME_MAX=30;
const ID=/^[0-9a-f]{12}$/;
const isAccountId=value=>typeof value==='string'&&ID.test(value);
const isColor=value=>COLORS.includes(value);
const cleanName=value=>typeof value==='string'?value.normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g,'').replace(/\s+/g,' ').trim().slice(0,NAME_MAX):'';
const sameName=(a,b)=>a.toLocaleLowerCase()===b.toLocaleLowerCase();
const partitionFor=id=>{if(!isAccountId(id))throw Error('account-id');return 'persist:account-'+id};
// Stored data is untrusted: keep only well-formed, unique entries.
function normalizeAccounts(value){
  const out=[],ids=new Set();
  for(const item of Array.isArray(value)?value:[]){
    if(out.length>=MAX_ACCOUNTS)break;
    if(!item||typeof item!=='object'||!isAccountId(item.id)||ids.has(item.id))continue;
    const name=cleanName(item.name);
    if(!name||out.some(x=>sameName(x.name,name)))continue;
    ids.add(item.id);
    out.push({id:item.id,name,color:isColor(item.color)?item.color:COLORS[out.length%COLORS.length],createdAt:Number.isFinite(item.createdAt)?Math.round(item.createdAt):0});
  }
  return out;
}
const find=(list,id)=>list.find(x=>x.id===id)||null;
function nextColor(list){return COLORS.find(color=>!list.some(x=>x.color===color))||COLORS[list.length%COLORS.length]}
function createAccount(list,name,{color,now=Date.now(),id=crypto.randomBytes(6).toString('hex')}={}){
  list=normalizeAccounts(list);
  const clean=cleanName(name);
  if(!clean)return{ok:false,error:'name'};
  if(list.length>=MAX_ACCOUNTS)return{ok:false,error:'limit'};
  if(list.some(x=>sameName(x.name,clean)))return{ok:false,error:'duplicate'};
  if(!isAccountId(id)||find(list,id))return{ok:false,error:'id'};
  const account={id,name:clean,color:isColor(color)?color:nextColor(list),createdAt:Math.round(now)};
  return{ok:true,list:[...list,account],account};
}
function renameAccount(list,id,name){
  list=normalizeAccounts(list);
  const current=find(list,id),clean=cleanName(name);
  if(!current)return{ok:false,error:'missing'};
  if(!clean)return{ok:false,error:'name'};
  if(list.some(x=>x.id!==id&&sameName(x.name,clean)))return{ok:false,error:'duplicate'};
  return{ok:true,list:list.map(x=>x.id===id?{...x,name:clean}:x)};
}
function recolorAccount(list,id,color){
  list=normalizeAccounts(list);
  if(!find(list,id))return{ok:false,error:'missing'};
  if(!isColor(color))return{ok:false,error:'color'};
  return{ok:true,list:list.map(x=>x.id===id?{...x,color}:x)};
}
function removeAccount(list,id){
  list=normalizeAccounts(list);
  if(!find(list,id))return{ok:false,error:'missing'};
  return{ok:true,list:list.filter(x=>x.id!==id)};
}
// Link routing: which account a link should open in. Account keys are an account id or 'main'.
const MAX_ROUTES=300;
// An address is remembered by its site and first two path parts (owner/repository on a code host).
function routeKey(url){
  try{
    const parsed=new URL(url);
    if(parsed.protocol!=='https:'&&parsed.protocol!=='http:')return '';
    return parsed.origin+'/'+parsed.pathname.split('/').filter(Boolean).slice(0,2).join('/').toLowerCase();
  }catch{return ''}
}
function normalizeRoutes(value){
  const out={};
  if(!value||typeof value!=='object'||Array.isArray(value))return out;
  for(const [key,account] of Object.entries(value)){
    if(Object.keys(out).length>=MAX_ROUTES)break;
    if(typeof key==='string'&&key.length<=300&&/^https?:\/\//.test(key)&&(account==='main'||isAccountId(account)))out[key]=account;
  }
  return out;
}
// The newest answer goes last; the oldest are dropped past the limit.
function rememberRoute(routes,key,account){
  if(!key)return normalizeRoutes(routes);
  const next=normalizeRoutes(routes);
  delete next[key];next[key]=account||'main';
  const keys=Object.keys(next);
  while(keys.length>MAX_ROUTES)delete next[keys.shift()];
  return next;
}
function forgetAccount(routes,id){
  const next={};
  for(const [key,account] of Object.entries(normalizeRoutes(routes)))if(account!==id)next[key]=account;
  return next;
}
// The order in which to try accounts for a link: the one that worked for this address before, then the account of
// the page the link was on, then the others. Only accounts in `candidates` (those holding cookies for the site) are
// tried, plus a remembered one, which is trusted because it was seen to work.
function routeOrder({candidates,opener,remembered}){
  const list=[...new Set(Array.isArray(candidates)?candidates:[])],first=[];
  if(remembered)first.push(remembered);
  const from=opener||'main';
  if(list.includes(from)&&!first.includes(from))first.push(from);
  return[...first,...list.filter(key=>!first.includes(key))];
}
const publicList=list=>normalizeAccounts(list).map(({id,name,color})=>({id,name,color}));
module.exports={routeKey,normalizeRoutes,rememberRoute,forgetAccount,routeOrder,MAX_ROUTES,COLORS,MAX_ACCOUNTS,MAX_PER_SITE,NAME_MAX,cleanName,partitionFor,normalizeAccounts,find,createAccount,renameAccount,recolorAccount,removeAccount,publicList};
