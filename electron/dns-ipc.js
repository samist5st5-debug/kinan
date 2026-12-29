'use strict';
// Encrypted DNS channels (electron/dns-privacy.js owns the resolver; this module owns the profile write).
//   dns-state  the saved setting, the provider template, the local-name exceptions and the live state
//   dns-set    a patch of known keys only; nothing changes and nothing is written unless a known key
//              actually changes, so a stray call can never flip the setting
//   dns-test   one real DoH question to the selected provider; it never writes the profile
// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
function registerDnsIpc({handle,storeWriter,dnsPrivacy}){
 // The behaviour contract registers this module with a stub for dnsPrivacy: every handler must answer
 // without it and without writing. A missing module is 'unavailable', never a crash.
 const privacy=dnsPrivacy&&typeof dnsPrivacy.state==='function'?dnsPrivacy:null;
 handle('dns-state',()=>privacy?privacy.state():
  {enabled:false,provider:'cloudflare',customTemplate:'',template:'',exceptions:[],effective:'off',vpnActive:false,appliedMode:'off',lastTest:null,error:'unavailable'});
 handle('dns-set',async(_p,patch)=>{
  if(!privacy)return {ok:false,error:'unavailable'};
  const merged=privacy.normalizePatch?privacy.normalizePatch(patch,privacy.settings?privacy.settings():null):null;
  if(!merged)return {ok:false,error:'unavailable'};
  if(merged.error)return {ok:false,error:merged.error};
  if(!merged.changed)return {ok:true,changed:false,state:privacy.state()};
  const saved=storeWriter.update({apply:draft=>{draft.dns=merged.settings},source:'dns-set'});
  if(!saved.ok)return {ok:false,error:saved.error||'saveFailed'};
  privacy.applySettings(merged.settings);
  return {ok:true,changed:true,state:privacy.state()};
 });
 handle('dns-test',async()=>privacy&&typeof privacy.test==='function'?privacy.test():{ok:false,error:'unavailable',ms:0});
}
module.exports={registerDnsIpc};
