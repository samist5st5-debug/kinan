'use strict';
// Preserve the actual Chromium version and OS; remove application product
// tokens which cause browser compatibility gates to reject Electron apps.
function browserAgent(raw,chromeVersion){
 let value=String(raw||'').replace(/\s+(?:Electron|kinan-browser|KINANBrowser)\/[^\s]+/gi,'');
 if(/^\d+(?:\.\d+){1,3}$/.test(chromeVersion||''))value=value.replace(/Chrome\/[\d.]+/,'Chrome/'+chromeVersion);
 return value.trim();
}
// Client Hints must agree with the User-Agent: Electron adds an "Electron"
// brand that Google's sign-in treats as an embedded, "not secure" browser.
function clientHints(chromeVersion){
 const full=/^\d+(?:\.\d+){1,3}$/.test(chromeVersion||'')?chromeVersion:'0.0.0.0',major=full.split('.')[0];
 const list=version=>`"Chromium";v="${version}", "Google Chrome";v="${version}", "Not?A_Brand";v="24"`;
 return{brands:list(major),fullVersionList:list(full)};
}
const GOOGLE_HINT_URLS=['https://*.google.com/*','https://*.gstatic.com/*','https://*.googleusercontent.com/*','https://*.youtube.com/*'];
const privateSessions=new WeakSet();
function normalizeClientHints(ses,chromeVersion,privateCookies=null){
 if(!ses?.webRequest?.onBeforeSendHeaders)return;
 if(privateSessions.has(ses))return;
 if(privateCookies)privateSessions.add(ses);
 const hints=clientHints(chromeVersion);
 if(privateCookies)ses.webRequest.onHeadersReceived((details,callback)=>{
  privateCookies.strip(ses,details,details.responseHeaders,'set-cookie');
  callback({responseHeaders:details.responseHeaders});
 });
 ses.webRequest.onBeforeSendHeaders({urls:privateCookies?['<all_urls>']:GOOGLE_HINT_URLS},(details,callback)=>{
  const headers=details.requestHeaders;
  if(privateCookies){
   privateCookies.strip(ses,details,headers,'cookie');
   let google=false;
   try{const url=new URL(details.url);google=url.protocol==='https:'&&GOOGLE_HINT_URLS.some(rule=>{
    const domain=rule.slice(10,-2);return url.hostname===domain||url.hostname.endsWith('.'+domain);
   })}catch{}
   if(!google)return callback({requestHeaders:headers});
  }
  // A custom User-Agent makes Chromium stop sending Client Hints altogether,
  // yet every real Chrome request carries them: add them back, consistently.
  const wanted={'sec-ch-ua':hints.brands,'sec-ch-ua-mobile':'?0','sec-ch-ua-platform':'"Windows"',
   'sec-ch-ua-full-version-list':hints.fullVersionList};
  for(const name of Object.keys(headers)){
   const key=name.toLowerCase();
   if(key in wanted){headers[name]=wanted[key];delete wanted[key]}
  }
  const named={'sec-ch-ua':'Sec-CH-UA','sec-ch-ua-mobile':'Sec-CH-UA-Mobile','sec-ch-ua-platform':'Sec-CH-UA-Platform',
   'sec-ch-ua-full-version-list':'Sec-CH-UA-Full-Version-List'};
  for(const key of Object.keys(wanted))headers[named[key]]=wanted[key];
  callback({requestHeaders:headers});
 });
}
module.exports={browserAgent,normalizeClientHints};
