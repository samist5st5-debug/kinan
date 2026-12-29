'use strict';
// The web origin of an address (scheme, host and port) or '' when it is not an http(s) page. One helper for autofill
// (autofill-policy.js), links to other programs (external-links.js) and popups (popup-policy.js) — audit 2026-12-06,
// it was three copies; downloads (download-state.js siteOf) use it too. {blob:true}: a page-made blob: address counts as
// the web page that made it (popups and downloads).
// This is an origin, not a "site": password matching keeps its own exact-host rule (autofill-policy.js sameSite).
function webOrigin(value,{blob=false}={}){
 try{
  const url=new URL(String(value));
  if(url.protocol==='http:'||url.protocol==='https:')return url.origin;
  return blob&&url.protocol==='blob:'&&/^https?:\/\//.test(url.origin)?url.origin:'';
 }catch{return ''}
}
module.exports={webOrigin};
