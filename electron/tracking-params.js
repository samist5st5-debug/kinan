'use strict';
// "Remove tracking from links" (store.stripTracking, on unless turned off): a page address loses the known
// campaign / click-id parameters before it is requested, as Firefox's and Brave's query stripping do.
// Only a fixed list (never a guess), only the page itself (main frame, GET), and never on sign-in, payment or
// redirect flows, where a parameter may be part of what the site checks. A link's ping= is dropped by the page
// helper under the same setting (page-preload.js recordGesture).
const PREFIXES=['utm_'];
const NAMES=new Set(['fbclid','gclid','dclid','gbraid','wbraid','gclsrc','msclkid','yclid','ysclid','twclid','ttclid','igshid','igsh',
 'li_fat_id','mc_eid','_hsenc','_hsmktg','__hssc','__hstc','__hsfp','hsctatracking','mkt_tok','oly_anon_id','oly_enc_id','vero_id','vero_conv',
 'wickedid','rb_clickid','s_cid','ss_email_id','epik','pk_campaign','pk_kwd','pk_source','pk_medium','mtm_campaign','mtm_source','mtm_medium']);
// Hosts whose own ad or measurement flows read these parameters (an ad click passes through them on purpose).
const KEEP_HOSTS=/(^|\.)(google\.[a-z.]+|googleadservices\.com|doubleclick\.net|googlesyndication\.com|facebook\.com|instagram\.com|bing\.com|microsoft\.com|live\.com|microsoftonline\.com|apple\.com|icloud\.com|paypal\.com|stripe\.com|klarna\.com|tabby\.ai|tamara\.co)$/i;
// Paths of sign-in, payment and redirect steps; a query that carries a return address is a redirect flow too.
const KEEP_PATH=/(^|\/)(oauth2?|auth|authorize|login|signin|sign-in|logon|sso|saml|callback|redirect|checkout|payment|pay|3ds)(\/|$|\.)/i;
const KEEP_PARAMS=/^(redirect|redirect_uri|redirect_url|return|returnto|return_to|returnurl|continue|next|callback|state|code|nonce|token|session|sig|signature|hmac|x-amz-[a-z-]+)$/i;
function isTracking(name){
 const key=String(name||'').toLowerCase();
 return NAMES.has(key)||PREFIXES.some(prefix=>key.startsWith(prefix));
}
// The address without tracking parameters, or '' when nothing would change (or it must stay as it is).
function stripTracking(value){
 let url;try{url=new URL(value)}catch{return ''}
 if(!/^https?:$/.test(url.protocol)||!url.search||KEEP_HOSTS.test(url.hostname)||KEEP_PATH.test(url.pathname))return '';
 const names=[...url.searchParams.keys()];
 if(!names.some(isTracking)||names.some(name=>KEEP_PARAMS.test(name)))return '';
 // Only the listed names leave; the order, spelling and encoding of everything else stay as the site wrote them.
 const kept=url.search.slice(1).split('&').filter(part=>{
  const name=part.split('=')[0];let decoded=name;try{decoded=decodeURIComponent(name.replace(/\+/g,' '))}catch{}
  return !isTracking(decoded);
 });
 const next=url.origin+url.pathname+(kept.length?'?'+kept.join('&'):'')+url.hash;
 return next===url.href?'':next;
}
// A request the strip applies to: the page itself (main frame), fetched with GET, in a browser tab.
function trackingGate(details,enabled){
 if(!enabled||details?.resourceType!=='mainFrame'||String(details.method||'GET').toUpperCase()!=='GET')return null;
 const next=stripTracking(details.url);
 return next?{redirectURL:next}:null;
}
module.exports={stripTracking,trackingGate,isTracking};
