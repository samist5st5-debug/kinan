'use strict';
// At-rest protection for the whole profile document through safe-crypto.js. The file keeps only a
// small envelope; every profile field (history, notes, permissions, bookmarks, vault container,
// sign-in/VPN/subtitle containers and settings) is inside the encrypted payload. sensitiveFields
// documents the private fields that made this protection necessary; they are all covered because
// the complete document is encrypted, not just a subset a future writer could forget.
const SAFE=require('./safe-crypto.js');
const HISTORY=require('./browsing-history.js');
const FORMAT='kinan-profile',VERSION=1;
// Fields already stored as safeStorage containers inside the profile.
const SECRET_CONTAINERS=Object.freeze(['vault','fieldHistory','browserVpnAccount','kinanVpn','videoSubtitles']);
// Plaintext profile fields that carry private user data; kept for the audit and the portable
// backup exclusion list. All of them live only inside the encrypted payload on disk.
const PRIVATE_FIELDS=Object.freeze([
 'history','floatingHistory','bookmarks','bookmarkFolders','downloads','savedSessions','sessionWindows',
 'siteNotes','siteIcons','clipboardHistory','captureHistory','accounts','accountRoutes','priceWatch',
 'coupons','autofillNeverSites','localProfile','wallpaperFolder','downloadFolder','printerOptions',
 'vpnSplitRules','sitePermissions','adBlockAllowedSites','siteDark','siteStyles','pageBehavior',
 'uiPreferences','translation','browserZoom','shortcuts','canvas','readerPrefs','dns','clearOnExit'
]);
const PROTECTED_FIELDS=Object.freeze([...SECRET_CONTAINERS,...PRIVATE_FIELDS]);
function profileObject(value){return !!value&&typeof value==='object'&&!Array.isArray(value)}
function isProtectedProfile(value){
 return profileObject(value)&&value.format===FORMAT;
}
// Clean credentials from old active history before it is adopted. Recovery sources are not edited.
function sanitizeProfile(value,{enabled=true}={}){
 if(!enabled||!profileObject(value))return value;
 let changed=false,next=value;
 for(const key of ['history','floatingHistory']){
  if(!Object.prototype.hasOwnProperty.call(value,key))continue;
  const cleaned=HISTORY.sanitizeLoadedHistory(value[key]);
  if(cleaned!==value[key]){if(!changed){next={...value};changed=true}next[key]=cleaned}
 }
 return next;
}
// Returns the encrypted envelope. Throws on every unavailable/failed encryption path: no plaintext
// fallback is ever returned. The memo is skipped for the whole document (large text, no sync read).
async function protectProfile(value,safeStorage){
 if(!profileObject(value))throw Error('invalid-profile');
 const clean=sanitizeProfile(value);
 const text=JSON.stringify(clean);
 let data;
 try{data=await SAFE.encrypt(safeStorage,text,{remember:false})}
 catch(error){throw Object.assign(Error('profile-protection-unavailable'),{cause:error})}
 return{format:FORMAT,version:VERSION,method:'safeStorage',data};
}
async function unprotectProfile(stored,safeStorage){
 if(!isProtectedProfile(stored))return sanitizeProfile(stored);
 if(stored.version!==VERSION||stored.method!=='safeStorage'||typeof stored.data!=='string'||!stored.data)
  throw Error('profile-protection-invalid');
 let text;
 try{text=await SAFE.decrypt(safeStorage,stored.data,{remember:false})}
 catch(error){throw Object.assign(Error('profile-protection-failed'),{cause:error})}
 let value;try{value=JSON.parse(text)}catch{throw Error('profile-protection-invalid')}
 if(!profileObject(value))throw Error('profile-protection-invalid');
 return sanitizeProfile(value);
}
module.exports={FORMAT,VERSION,PORTABLE_EXCLUDED:PROTECTED_FIELDS,SECRET_CONTAINERS,PRIVATE_FIELDS,PROTECTED_FIELDS,profileObject,isProtectedProfile,sanitizeProfile,protectProfile,unprotectProfile};
