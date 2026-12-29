'use strict';
// Network diagnostics (feature 133): why a site cannot open, in plain rows —
// name resolution, the HTTPS certificate, the server's answer, and the VPN
// state read as it is. Every check runs in the caller's own session through
// session-fetch.js, so it follows the same proxy/VPN routing as browsing and
// can never bypass the tunnel or answer a proxy login for anything else.
// Nothing here changes a setting, a provider or a route, and no certificate
// verifier is installed: a bad certificate is reported from Chromium's own
// refusal, exactly as a navigation would meet it.
//
// Only the site's origin is checked (scheme, host, port and '/'): a pasted
// address may carry a path, a query or a token that must not be replayed.
// Cookies are not sent. When a proxy/VPN is active the name may be resolved
// at the tunnel exit rather than here, so the DNS row says what this session's
// resolver answered and the interface words it that way.
const {categoryForError,safeErrorCode}=require('./network-error-page.js');

function normalizeTarget(input){
 let text=String(input||'').trim();
 if(!text||text.length>2048||/\s/.test(text))return null;
 if(!/^[a-z][a-z0-9+.-]*:/i.test(text))text='https://'+text;
 let url;
 try{url=new URL(text)}catch{return null}
 if(!['http:','https:'].includes(url.protocol)||!url.hostname)return null;
 return{url:url.origin+'/',origin:url.origin,host:url.hostname,secure:url.protocol==='https:'};
}

// Chromium's error name to the row it belongs to. categoryForError already
// maps the navigation codes; this only separates the certificate from the
// rest of TLS and names the blocked-by-policy case.
function classifyError(error){
 const name=safeErrorCode(error?.code||error?.message||'');
 if(/CERT/.test(name))return'cert';
 if(name==='ERR_BLOCKED_BY_CLIENT'||name==='ERR_BLOCKED_BY_ADMINISTRATOR')return'blocked';
 const category=categoryForError(0,name);
 if(category==='networkErrorDns')return'dns';
 if(category==='networkErrorTls')return'cert';
 if(category==='networkErrorTimeout')return'timeout';
 if(category==='networkErrorOffline')return'offline';
 if(category==='networkErrorRefused')return'refused';
 if(category==='networkErrorBlocked')return'blocked';
 return'unknown';
}

const withTimeout=(promise,ms)=>{
 let timer;
 const limit=new Promise((_,reject)=>{
  timer=setTimeout(()=>{const error=new Error('ERR_TIMED_OUT');error.code='ERR_TIMED_OUT';reject(error)},ms);
  timer.unref?.();
 });
 return Promise.race([promise,limit]).finally(()=>clearTimeout(timer));
};

// session: the caller's Electron session. resolveHost(host) and
// fetchImpl(session,url,init) are injected; vpnState() only reads.
async function runNetworkDiagnostics({input,session,fetchImpl,resolveHost=null,vpnState=null,timeoutMs=8000,now=Date.now}={}){
 const target=normalizeTarget(input);
 if(!target)return{ok:false,error:'invalid-address'};
 const result={ok:true,origin:target.origin,host:target.host,secure:target.secure,
  dns:{state:'unknown',ms:null},certificate:{state:target.secure?'unknown':'not-applicable'},
  server:{state:'unknown',status:0,ms:null},vpn:null,summary:'unknown'};

 if(typeof resolveHost==='function'){
  const started=now();
  try{
   await withTimeout(Promise.resolve().then(()=>resolveHost(target.host)),timeoutMs);
   result.dns={state:'ok',ms:Math.max(0,now()-started)};
  }catch(error){
   result.dns={state:classifyError(error)==='timeout'?'timeout':'failed',ms:Math.max(0,now()-started)};
  }
 }

 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeoutMs);
 timer.unref?.();
 const started=now();
 try{
  const response=await fetchImpl(session,target.url,{
   signal:controller.signal,credentials:'omit',redirect:'manual',cache:'no-store',
   headers:{Accept:'text/html,application/xhtml+xml'}
  });
  result.server={state:response.status>=500?'server-error':'answered',status:response.status,
   ms:Math.max(0,now()-started)};
  if(target.secure)result.certificate={state:'ok'};
  try{await response.body?.cancel()}catch{}
 }catch(error){
  const kind=controller.signal.aborted?'timeout':classifyError(error);
  result.server={state:kind,status:0,ms:Math.max(0,now()-started)};
  if(target.secure)result.certificate={state:kind==='cert'?'invalid':'unknown'};
 }finally{clearTimeout(timer)}

 if(typeof vpnState==='function'){
  try{
   const state=await vpnState();
   if(state&&typeof state==='object')result.vpn={
    provider:String(state.provider||''),status:String(state.status||'disconnected'),
    verified:state.verified===true?true:state.verified===false?false:null,
    error:String(state.error||'').slice(0,80)};
  }catch{result.vpn=null}
 }

 // One sentence for the top of the window; the rows carry the detail.
 if(result.certificate.state==='invalid')result.summary='cert';
 else if(result.server.state==='answered')result.summary=result.dns.state==='failed'?'answered-despite-dns':'ok';
 else if(result.server.state==='server-error')result.summary='server-error';
 else if(result.dns.state==='failed')result.summary='dns';
 else result.summary=result.server.state;
 return result;
}
module.exports={normalizeTarget,classifyError,runNetworkDiagnostics};
