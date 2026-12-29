'use strict';

// Local encrypted vault helpers. The renderer never receives the encrypted
// payload; the main process decrypts only the entry needed for a user action.
const crypto=require('node:crypto');
const SAFE=require('../safe-crypto.js');

const VERSION=1;
const CATEGORIES=new Set(['password','payment','contact','address','travel']);
const MAX_ENTRIES=2000;
const MAX_TEXT=2000;

// The shared check (async, primed in main after ready, cached; unknown = unavailable; Linux basic_text = unavailable),
// not the deprecated sync call (safe-crypto.js).
function encryptionAvailable(safeStorage){
  return SAFE.available(safeStorage);
}

// How saved entries are really kept, for the settings page: 'os' (Windows DPAPI, the macOS keychain, a Linux
// keyring), 'weak' (Linux with no keyring: Chromium's fixed "basic text" key, readable by anyone with the file),
// 'plain' (a development build off Windows with no protection at all: encode() writes 'development-plain') or
// 'unavailable' (Windows without protection: nothing sensitive is saved). Never claim more than encode() does: since the
// async safeStorage API (owner 2026-12-07) basic_text counts as no protection (safe-crypto.js), so encode() writes
// 'development-plain' there and this answers 'plain'; 'weak' is no longer answered (as with the old sync check, which
// also said no there).
function protectionState(safeStorage,platform=process.platform){
  if(SAFE.available(safeStorage))return 'os';
  return platform==='win32'?'unavailable':'plain';
}

function normalizeText(value,max=MAX_TEXT){
  return String(value??'').trim().slice(0,max);
}

function normalizeEntry(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const category=CATEGORIES.has(raw.category)?raw.category:'password';
  const origin=normalizeText(raw.origin||raw.url,512);
  if(category==='password'&&!origin)return null;
  return {
    id:normalizeText(raw.id,80)||crypto.randomUUID(),
    category,
    title:normalizeText(raw.title||raw.name||origin||category,120),
    origin,
    username:normalizeText(raw.username,512),
    password:String(raw.password??'').slice(0,512),
    cardholder:normalizeText(raw.cardholder,160),
    cardNumber:normalizeText(raw.cardNumber,80),
    expiry:normalizeText(raw.expiry,20),
    cvv:'',
    fullName:normalizeText(raw.fullName,160),
    firstName:normalizeText(raw.firstName,120),
    lastName:normalizeText(raw.lastName,120),
    organization:normalizeText(raw.organization,160),
    email:normalizeText(raw.email,240),
    phone:normalizeText(raw.phone,80),
    address:normalizeText(raw.address,400),
    address2:normalizeText(raw.address2,200),
    city:normalizeText(raw.city,120),
    region:normalizeText(raw.region,120),
    postalCode:normalizeText(raw.postalCode,20),
    country:normalizeText(raw.country,120),
    passportNumber:normalizeText(raw.passportNumber,80),
    frequentFlyer:normalizeText(raw.frequentFlyer,120),
    notes:normalizeText(raw.notes,1000),
    createdAt:Number.isFinite(raw.createdAt)?raw.createdAt:Date.now(),
    updatedAt:Date.now(),
    lastUsedAt:Number.isFinite(raw.lastUsedAt)?raw.lastUsedAt:0
  };
}

function normalizeEntries(value){
  const entries=Array.isArray(value)?value.map(normalizeEntry).filter(Boolean).slice(0,MAX_ENTRIES):[];
  return entries;
}

// Async (safeStorage.encryptStringAsync through safe-crypto.js): resolves to the container to store.
async function encode(value,safeStorage){
  const payload=JSON.stringify({version:VERSION,entries:normalizeEntries(value)});
  if(await SAFE.ready(safeStorage)){
    return {version:VERSION,method:'safeStorage',data:await SAFE.encrypt(safeStorage,payload)};
  }
  // Never create a plaintext vault in a Windows build. Electron's safeStorage
  // is backed by the Windows account protection layer and must be available
  // before sensitive data is written.
  if(process.platform==='win32')return {version:VERSION,method:'unavailable',data:''};
  // Windows builds normally take safeStorage/DPAPI. This fallback is only for
  // non-Windows development and intentionally does not pretend to be a vault.
  return {version:VERSION,method:'development-plain',data:Buffer.from(payload,'utf8').toString('base64')};
}

// A failed read is distinct from a genuinely empty vault. Callers must check
// this result before writing; ciphertext remains recoverable after a transient
// safeStorage/DPAPI failure. Synchronous: an encrypted vault reads what safe-crypto.js already decrypted (main warms
// it at start); one not decrypted yet answers KINAN_VAULT_LOCKED (not empty) and is decrypted in the background.
function read(raw,safeStorage){
  if(raw==null)return {ok:true,entries:[]};
  const failure={ok:false,entries:[],error:'KINAN_VAULT_RECOVERY_REQUIRED'};
  if(typeof raw!=='object'||Array.isArray(raw)||typeof raw.data!=='string')return failure;
  if(raw.method==='unavailable'&&raw.data==='')return {ok:true,entries:[]};
  if(!['safeStorage','development-plain'].includes(raw.method))return failure;
  if(process.platform==='win32'&&raw.method!=='safeStorage')return failure;
  if(raw.method==='safeStorage'&&!encryptionAvailable(safeStorage))return failure;
  try{
    const bytes=Buffer.from(raw.data,'base64');
    const text=raw.method==='safeStorage'?SAFE.peek(safeStorage,raw.data):bytes.toString('utf8');
    if(text===undefined)return SAFE.failed(safeStorage,raw.data)?failure:{ok:false,entries:[],error:'KINAN_VAULT_LOCKED'};
    const parsed=JSON.parse(text);
    if(!parsed||!Array.isArray(parsed.entries)||parsed.entries.length>MAX_ENTRIES||
      (parsed.version!=null&&parsed.version!==VERSION)||parsed.entries.some(entry=>!normalizeEntry(entry)))return failure;
    return {ok:true,entries:normalizeEntries(parsed.entries)};
  }catch{console.warn('KINAN vault data could not be parsed.');return failure}
}
function decode(raw,safeStorage){return read(raw,safeStorage).entries}
// The same answer once the encrypted vault is decrypted (async; a real failure still answers ok:false).
async function readAsync(raw,safeStorage){
  if(raw&&typeof raw==='object'&&raw.method==='safeStorage'&&typeof raw.data==='string'&&raw.data&&encryptionAvailable(safeStorage)){
    try{await SAFE.decrypt(safeStorage,raw.data)}catch{console.warn('KINAN vault decryption failed.')}
  }
  return read(raw,safeStorage);
}

function publicEntry(entry){
  const item={...entry};
  item.password='';item.cvv='';item.cardNumber=item.cardNumber?mask(item.cardNumber):'';
  item.passportNumber=item.passportNumber?mask(item.passportNumber):'';
  return item;
}
function mask(value){
  const text=String(value||'');
  return text.length>4?'•••• '+text.slice(-4):'••••';
}

function mergeImported(existing,imported){
  const result=[...normalizeEntries(existing)];
  // CSV records contain origins, but older saved entries may contain a complete URL.
  // Use an unambiguous tuple, exact account name and web origin; don't collapse schemes or sibling sites.
  function keyFor(entry){
    let origin=entry.origin;
    try{const parsed=new URL(origin);if(parsed.protocol==='https:'||parsed.protocol==='http:')origin=parsed.origin}catch{}
    return JSON.stringify([entry.category,origin,entry.username]);
  }
  const byKey=new Map();
  for(const entry of result){
    const key=keyFor(entry),prior=byKey.get(key);
    if(!prior||(!prior.password&&entry.password))byKey.set(key,entry);
  }
  let added=0,updated=0,skipped=0;
  for(const raw of normalizeEntries(imported)){
    const key=keyFor(raw);
    const found=byKey.get(key);
    if(found){
      // Import can fill a missing password, never replace an existing one or its metadata.
      if(raw.password&&!found.password){found.password=raw.password;found.updatedAt=Date.now();updated++}
      else skipped++;
    }else if(result.length<MAX_ENTRIES){result.push(raw);byKey.set(key,raw);added++}
    else skipped++;
  }
  return {entries:result,added,updated,skipped};
}

module.exports={VERSION,CATEGORIES,MAX_ENTRIES,encryptionAvailable,protectionState,normalizeEntry,normalizeEntries,encode,read,readAsync,decode,publicEntry,mergeImported,mask};
