'use strict';
// KINAN's security gate and its warning pages, in Arabic or English with the interface.
//
// gate(details)   main-frame requests only, called from the ad blocker's onBeforeRequest (one listener per session):
//   - https://kinan-proceed.invalid/go?t=<token>: a button of a warning page. The token (random, single use, 10 min)
//     names what it does: proceed past a harmful-site, certificate or http warning for this session, or go back.
//   - a site on the uBlock Badware list (whole site, $doc) is cancelled before anything is sent to it, even with ad
//     blocking off; the failure then shows the red page. A frame of such a site is cancelled too, without a page.
//   - HTTPS first: an http address (not localhost, an IP, or a one-word intranet name) is tried as https first; if
//     that fails the http page offers "Continue to site". store.httpsFirst===false turns it off. A form submit is
//     never upgraded: the redirect would reissue it as GET and lose what was typed, so a sign-in would fail.
// page(failure)   {kind, markup} for a failed main-frame load, or null to keep the plain network page.
// certificateError({session,url,error,fingerprint,isMainFrame})   Electron's certificate-error event: true only for the
//   exact certificate (and error) the person chose to continue past, for that host, in that session.
// isFlagged(url)   true while the site is on the harmful list, whether or not the person proceeded: the password
// manager and the field memory save nothing from it.
// Nothing here is remembered across restarts: every "continue anyway" holds for the session only, as in Chrome.
const crypto=require('node:crypto');
const {safeErrorCode,categoryForError}=require('./network-error-page.js');
const {escapeHtml}=require('./html-text.js');
const PROCEED_HOST='kinan-proceed.invalid',TOKEN_MS=10*60*1000;
const hostOf=url=>{try{return new URL(url).hostname.toLowerCase()}catch{return ''}};
// A page's block is remembered and matched by this key: the request comes without the #fragment, the failure with it.
const keyOf=url=>{try{const u=new URL(String(url||''));u.hash='';return u.href}catch{return String(url||'').replace(/#.*$/,'')}};
const isIp=host=>/^\d{1,3}(\.\d{1,3}){3}$/.test(host)||host.includes(':')||/^\[.*\]$/.test(host);
function upgradeable(url){
 try{const u=new URL(url);if(u.protocol!=='http:'||u.port&&u.port!=='80')return false;const h=u.hostname.toLowerCase();
  return !!h&&h.includes('.')&&!isIp(h)&&!/(^|\.)(localhost|local|lan|home|internal|intranet|test|example|invalid)$/.test(h)}catch{return false}
}
const CERT=/CERT|SSL/;
// Connection cut during the TLS handshake on an https page: how provider blocks usually look (no answer page).
const BLOCK_LIKE=new Set([-101,-100]);

const ICONS={
 shield:'<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M12 8v4.5M12 16h.01"/>',
 globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/><path d="M5 5l14 14"/>',
 lock:'<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/><path d="M12 14.5v2.5"/><path d="M4 4l16 16"/>',
 warn:'<path d="M12 3.5L21 19H3z"/><path d="M12 10v4M12 16.8h.01"/>'
};
const STYLE=`*{box-sizing:border-box}html,body{margin:0;min-height:100%}
body{font-family:"Segoe UI","IBM Plex Sans Arabic",Tahoma,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;padding:clamp(24px,6vw,64px);min-height:100vh}
main{width:min(100%,640px)}
.sign{width:64px;height:64px;border-radius:18px;display:flex;align-items:center;justify-content:center;margin-bottom:26px}.sign svg{width:34px;height:34px}
h1{font-size:clamp(24px,3.6vw,30px);line-height:1.35;margin:0 0 12px;font-weight:700}
.lead{font-size:16px;line-height:1.85;margin:0 0 6px}
.host{display:inline-block;direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere;font-weight:600;font-size:14px;padding:4px 12px;border-radius:999px;margin:10px 0 22px}
.box{border-radius:16px;padding:16px 20px;line-height:1.8;font-size:14px;margin-bottom:22px}
.box b{display:block;margin-bottom:4px}.box p{margin:0}.box ul{margin:4px 0 0;padding-inline-start:20px}
.actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.btn{font-size:14px;font-weight:600;border-radius:10px;padding:10px 22px;border:1px solid transparent;text-decoration:none;display:inline-block}
.btn:focus-visible,.link:focus-visible,summary:focus-visible{outline:3px solid currentColor;outline-offset:3px}
details{margin-top:18px;font-size:13.5px;line-height:1.8}summary{cursor:pointer;text-decoration:underline;text-underline-offset:4px;width:max-content;list-style:none}summary::-webkit-details-marker{display:none}
details[open] .more{display:none}details:not([open]) .less{display:none}
.link{text-decoration:underline;text-underline-offset:4px}
.code{direction:ltr;text-align:start;font:12px Consolas,ui-monospace,monospace;opacity:.7;margin-top:22px}
.small{font-size:12.5px;opacity:.85;margin-top:16px;line-height:1.8}
.danger{background:#b4233c;color:#fff}.danger .sign{background:rgba(255,255,255,.16)}
.danger .host{background:rgba(255,255,255,.16)}.danger .box{background:rgba(0,0,0,.16)}
.danger .btn.primary{background:#fff;color:#b4233c}.danger .link,.danger summary{color:#fff}
.warning{background:#fbf8f3;color:#2a2219}.warning .sign{background:#fbecd3;color:#b0650b}.warning .host{background:#f3e7d4;color:#7b4a0e}
.warning .box{background:#fff;border:1px solid #ecdfcc}.warning .btn.primary{background:#5848e8;color:#fff}.warning .btn.ghost{background:#fff;color:#2a2219;border-color:#dfd3c2}.warning .link,.warning summary{color:#6b5a45}
.cert .sign{background:#fde3e7;color:#c33c52}.cert .host{background:#fbe1e5;color:#9c2238}
.neutral{background:#f7f8fb;color:#1e2430}.neutral .sign{background:#eeecff;color:#5848e8}.neutral .host{background:#eceef3;color:#4338ca}
.neutral .box{background:#fff;border:1px solid #dfe2e8}.neutral .btn.primary{background:#5848e8;color:#fff}.neutral .btn.ghost{background:#fff;color:#1e2430;border-color:#cfd4dd}.neutral .link,.neutral summary{color:#6f7683}
@media(prefers-color-scheme:dark){.warning{background:#1d1914;color:#f1e9df}.warning .box{background:#28221b;border-color:#3d3328}.warning .btn.ghost{background:#28221b;color:#f1e9df;border-color:#4a3f33}.warning .link,.warning summary{color:#c9b9a5}
.neutral{background:#12151c;color:#e9ecf2}.neutral .box{background:#1b1f28;border-color:#2c3240}.neutral .btn.ghost{background:#1b1f28;color:#e9ecf2;border-color:#3a4150}.neutral .host{background:#232836;color:#b3adff}.neutral .link,.neutral summary{color:#a3aab8}}`;

function render({kind,url,code,description,lang,translate,proceed='',back='',retry=''}){
 const locale=lang==='en'?'en':'ar',dir=locale==='ar'?'rtl':'ltr';
 const t=key=>escapeHtml((typeof translate==='function'?translate:(_l,k)=>k)(locale,key));
 const host=escapeHtml(hostOf(url));
 const name=escapeHtml(safeErrorCode(description));
 const icon=n=>'<div class="sign" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+ICONS[n]+'</svg></div>';
 const a=(href,cls,label)=>'<a class="'+cls+'" href="'+escapeHtml(href)+'">'+label+'</a>';
 const proceedLink=label=>proceed?'<details><summary><span class="more">'+t('secDetails')+'</span><span class="less">'+t('secHideDetails')+'</span></summary>'+
  '<p>'+t('secProceedLead')+' '+a(proceed,'link',label)+' · '+t('secSessionOnly')+'</p></details>':'';
 let body='',cls='',title='';
 if(kind==='badware'){
  cls='danger';title=t('secMalwareTitle');
  body=icon('shield')+'<h1>'+title+'</h1><p class="lead">'+t('secMalwareLead')+'</p><span class="host">'+host+'</span>'+
   '<div class="box"><b>'+t('secMalwareWhy')+'</b><p>'+t('secMalwareWhyBody')+'</p></div>'+
   '<div class="actions">'+a(back,'btn primary',t('secBack'))+'</div>'+proceedLink(t('secProceed').replace(/{host}|{الموقع}/g,host))+
   '<p class="code">KINAN_BADWARE · ublock-badware</p>';
 }else if(kind==='cert'){
  cls='warning cert';title=t('secCertTitle');
  const why=/DATE/.test(name)?'secCertExpired':/COMMON_NAME|NAME_INVALID/.test(name)?'secCertName':/AUTHORITY|SELF_SIGNED|UNKNOWN_ISSUER/.test(name)?'secCertAuthority':'secCertGeneric';
  body=icon('lock')+'<h1>'+title+'</h1><p class="lead">'+t('secCertLead')+'</p><span class="host">'+host+'</span>'+
   '<div class="box"><b>'+t('secDetails')+'</b><p>'+t(why)+'</p></div>'+
   '<div class="actions">'+a(back,'btn primary',t('secBack'))+'</div>'+proceedLink(t('secProceed').replace(/{host}|{الموقع}/g,host))+
   '<p class="code">NET::'+name+'</p>';
 }else if(kind==='http'){
  cls='warning';title=t('secHttpTitle');
  body=icon('warn')+'<h1>'+title+'</h1><p class="lead">'+t('secHttpLead')+'</p><span class="host">'+host+'</span>'+
   '<div class="actions">'+a(proceed,'btn primary',t('secHttpProceed'))+a(back,'btn ghost',t('secBackPlain'))+'</div>'+
   '<p class="code">'+name+' · HTTPS-First</p>';
 }else if(kind==='country'){
  cls='neutral';title=t('secCountryTitle');
  body=icon('globe')+'<h1>'+title+'</h1><p class="lead">'+t('secCountryLead')+'</p><span class="host">'+host+'</span>'+
   '<div class="box"><b>'+t('secCountryWhat')+'</b><ul><li>'+t('secCountryTry')+'</li><li>'+t('secCountryReview')+'</li></ul></div>'+
   '<div class="actions">'+a(back,'btn primary',t('secBackPlain'))+a(retry,'btn ghost',t('secRetry'))+'</div>'+
   '<p class="small">'+t('secCountryLegal')+'</p><p class="code">'+name+' ('+Number(code)+')</p>';
 }else throw Error('security-page-kind');
 return `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${cls==='danger'?'only light':'light dark'}"><title>${title}</title><style>${STYLE}</style></head>
<body class="${cls}" data-kinan-security="${kind}"><main>${body}</main></body></html>`;
}

function createSecurityGate({badware=()=>'',getStore=()=>({}),onBack=()=>{},now=Date.now}={}){
 const tokens=new Map(),passedBadware=new Set(),passedCert=new WeakMap(),seenCert=new WeakMap(),plainHttp=new Set(),upgraded=new Map(),blockedBadware=new Map();
 const flaggedHost=url=>{try{return badware(String(url||''))||''}catch{return ''}};
 const certKey=(host,cert)=>host+'|'+cert.error+'|'+cert.fingerprint;
 function token(action,host,target,cert){
  const t=crypto.randomBytes(16).toString('hex');tokens.set(t,{action,host,target,cert,at:now()});
  if(tokens.size>200)tokens.delete(tokens.keys().next().value);
  return 'https://'+PROCEED_HOST+'/go?t='+t;
 }
 function gate(details){
  let u;try{u=new URL(details.url)}catch{return null}
  const host=u.hostname.toLowerCase();
  if(host===PROCEED_HOST){
   const entry=tokens.get(u.searchParams.get('t')||'');tokens.delete(u.searchParams.get('t')||'');
   if(!entry||now()-entry.at>TOKEN_MS)return {cancel:true};
   if(entry.action==='back'){setTimeout(()=>{try{onBack(details.webContentsId)}catch{}},0);return {cancel:true}}
   if(entry.action==='badware')passedBadware.add(entry.host);
   if(entry.action==='cert'){const passed=passedCert.get(entry.cert.session)||new Set();passed.add(certKey(entry.host,entry.cert));passedCert.set(entry.cert.session,passed)}
   if(entry.action==='http')plainHttp.add(entry.host);
   return {redirectURL:entry.target};
  }
  if(!/^https?:$/.test(u.protocol))return null;
  const flagged=flaggedHost(u.href);
  // An embedded frame of a harmful site is cancelled like the page itself, inside a page that is not on the list;
  // only a page gets KINAN's warning, because that is the only place the person can be told what happened.
  if(details.resourceType==='subFrame')return flagged&&!passedBadware.has(host)?{cancel:true}:null;
  if(flagged&&!passedBadware.has(host)){blockedBadware.set(keyOf(u.href),flagged);if(blockedBadware.size>100)blockedBadware.delete(blockedBadware.keys().next().value);return {cancel:true}}
  // A form submit to an http site is left alone: this redirect would reissue it as GET and lose what was typed, so
  // a sign-in would fail with no reason. The page helper still warns under a password field on an http page.
  if((details.method||'GET')!=='GET')return null;
  if(getStore()?.httpsFirst!==false&&upgradeable(u.href)&&!plainHttp.has(host)){
   const secure='https://'+u.host+u.pathname+u.search+u.hash;
   upgraded.set(keyOf(secure),u.href);if(upgraded.size>100)upgraded.delete(upgraded.keys().next().value);
   return {redirectURL:secure};
  }
  return null;
 }
 // failure: {url, code, description, lang, translate, session}
 function page({url,code,description,lang,translate,session}){
  const host=hostOf(url),name=safeErrorCode(description),num=Number(code),bare=keyOf(url);
  const back=token('back',host,'');
  // Asked again from the list when the record is gone (the block map keeps the last 100), so a harmful site keeps
  // its own page instead of a bare "blocked" network page.
  const recorded=blockedBadware.get(bare);
  const blockedByGate=num===-20||name==='ERR_BLOCKED_BY_CLIENT'?recorded||flaggedHost(bare)
    // An aborted navigation is ordinary, so it only becomes the harmful page when the gate cancelled that address.
    :(num===-3||name==='ERR_ABORTED')?recorded:'';
  if(recorded)blockedBadware.delete(bare);
  if(blockedByGate)
   return {kind:'badware',markup:render({kind:'badware',url,code,description,lang,translate,back,proceed:token('badware',host,url)})};
  const original=upgraded.get(bare);
  if(original&&num!==-3){
   upgraded.delete(bare);
   return {kind:'http',markup:render({kind:'http',url:original,code,description,lang,translate,back,proceed:token('http',host,original)})};
  }
  if(CERT.test(name)||num<=-200&&num>-300){
   // Without the certificate that failed there is nothing to make an exception for, so no continue link is offered.
   const cert=session&&seenCert.get(session)?.get(host);
   return {kind:'cert',markup:render({kind:'cert',url,code,description,lang,translate,back,proceed:cert?token('cert',host,url,{session,...cert}):''})};
  }
  if(BLOCK_LIKE.has(num)&&/^https:/.test(url)&&categoryForError(num,name)!=='networkErrorOffline')
   return {kind:'country',markup:render({kind:'country',url,code,description,lang,translate,back,retry:url})};
  return null;
 }
 function certificateError({session,url,error,fingerprint,isMainFrame}){
  const host=hostOf(url);if(!session||!host||!fingerprint)return false;
  const cert={error:String(error||''),fingerprint:String(fingerprint)};
  if(passedCert.get(session)?.has(certKey(host,cert)))return true;
  if(isMainFrame!==false){
   const seen=seenCert.get(session)||new Map();seen.delete(host);seen.set(host,cert);if(seen.size>100)seen.delete(seen.keys().next().value);seenCert.set(session,seen);
  }
  return false;
 }
 // Every page channel that would remember or offer back what a form holds asks this first (password manager, form
 // candidates, field memory): a harmful site collects nothing, even after the person proceeded for the session.
 const isFlagged=url=>!!flaggedHost(url);
 // A "back" link for KINAN's other pages (the network and status pages in network-error-page.js): the same single-use
 // token, so one mechanism decides where a button on a KINAN page takes the person.
 const backLink=url=>token('back',hostOf(url),'');
 return {gate,page,certificateError,isFlagged,backLink,PROCEED_HOST};
}
module.exports={createSecurityGate,upgradeable,PROCEED_HOST};
