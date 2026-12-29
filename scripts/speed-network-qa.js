'use strict';
/* Speed & network (features 100 + 133): hover prefetch eligibility and
   cancellation, and the diagnostics classification. Node only; the network
   is a fake, so nothing leaves the machine. */
const assert=require('node:assert/strict');
const {prefetchEligibility,createLinkPrefetch}=require('../electron/link-prefetch.js');
const {normalizeTarget,classifyError,runNetworkDiagnostics}=require('../electron/network-diagnostics.js');

const page='https://example.com/articles/one';
// Ordinary links pass; the fragment is dropped so one document is one entry.
assert.equal(prefetchEligibility('https://example.com/articles/two#top',{currentUrl:page}).url,
 'https://example.com/articles/two');
assert.equal(prefetchEligibility('https://other.example/x',{currentUrl:page}).ok,true);
// Schemes, credentials, the open page and plain http are refused.
assert.equal(prefetchEligibility('mailto:a@example.com',{currentUrl:page}).reason,'scheme');
assert.equal(prefetchEligibility('javascript:alert(1)',{currentUrl:page}).reason,'scheme');
assert.equal(prefetchEligibility('https://user:pass@example.com/',{currentUrl:page}).reason,'credentials');
assert.equal(prefetchEligibility(page+'#part',{currentUrl:page}).reason,'same-document');
assert.equal(prefetchEligibility('http://other.example/',{currentUrl:page}).reason,'insecure');
assert.equal(prefetchEligibility('http://example.com/two',{currentUrl:'http://example.com/one'}).ok,true);
// Downloads: attribute, type and extension.
assert.equal(prefetchEligibility('https://example.com/file',{currentUrl:page,download:true}).reason,'download');
assert.equal(prefetchEligibility('https://example.com/file',{currentUrl:page,type:'application/pdf'}).reason,'download');
assert.equal(prefetchEligibility('https://example.com/setup.exe',{currentUrl:page}).reason,'download');
assert.equal(prefetchEligibility('https://example.com/report.PDF?x=1',{currentUrl:page}).reason,'download');
// Actions: verbs in the path, an /api/ path and generic action keys.
for(const url of ['https://example.com/logout','https://example.com/account/delete',
 'https://example.com/confirm-email?token=abc','https://example.com/checkout/pay',
 'https://example.com/api/items','https://example.com/page?action=delete'])
 assert.equal(prefetchEligibility(url,{currentUrl:page}).reason,'action',url);
// Words that merely contain a verb are ordinary pages.
assert.equal(prefetchEligibility('https://example.com/payment-guide',{currentUrl:page}).ok,false);
assert.equal(prefetchEligibility('https://example.com/ordering-lunch',{currentUrl:page}).ok,true);

async function controllerChecks(){
 const calls=[];
 const fetchImpl=(session,url,init)=>{
  calls.push({session,url,init});
  return new Promise((_resolve,reject)=>{
   init.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
  });
 };
 const prefetch=createLinkPrefetch({fetchImpl,maxConcurrent:2});
 const session={id:'tab-session'};
 assert.equal(prefetch.hover(1,session,'https://example.com/two',{currentUrl:page}).ok,true);
 // The request goes through the tab's own session, with its cookies.
 assert.equal(calls[0].session,session);
 assert.equal(calls[0].init.credentials,'include');
 assert.equal(calls[0].init.headers['Sec-Purpose'],'prefetch');
 // Hovering the same link again does not start a second request.
 assert.equal(prefetch.hover(1,session,'https://example.com/two',{currentUrl:page}).already,true);
 assert.equal(calls.length,1);
 // Leaving cancels; a later hover may start again.
 assert.equal(prefetch.leave(1,'https://example.com/two'),true);
 assert.equal(prefetch.activeCount(),0);
 // One per tab, two at once: the third tab is dropped, not queued.
 prefetch.hover(1,session,'https://example.com/a',{currentUrl:page});
 prefetch.hover(2,session,'https://example.com/b',{currentUrl:page});
 assert.equal(prefetch.hover(3,session,'https://example.com/c',{currentUrl:page}).reason,'busy');
 // A new link in the same tab replaces the old request.
 prefetch.hover(1,session,'https://example.com/d',{currentUrl:page});
 assert.equal(prefetch.activeCount(),2);
 prefetch.cancelAll();
 assert.equal(prefetch.activeCount(),0);
 // A finished document is not fetched again at once.
 const done=createLinkPrefetch({fetchImpl:async()=>new Response('<html></html>',
  {status:200,headers:{'content-type':'text/html'}})});
 done.hover(1,session,'https://example.com/two',{currentUrl:page});
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(done.hover(1,session,'https://example.com/two',{currentUrl:page}).recent,true);
 // A non-HTML answer is cut off, not read whole.
 let cancelled=false;
 const binary=createLinkPrefetch({fetchImpl:async()=>({status:200,
  headers:new Headers({'content-type':'application/zip'}),
  body:{cancel:async()=>{cancelled=true}}})});
 binary.hover(1,session,'https://example.com/file',{currentUrl:page});
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(cancelled,true);
}

async function diagnosticsChecks(){
 assert.deepEqual(normalizeTarget('example.com/path?q=secret#x'),
  {url:'https://example.com/',origin:'https://example.com',host:'example.com',secure:true});
 assert.equal(normalizeTarget('ftp://example.com/'),null);
 assert.equal(normalizeTarget('not a host'),null);
 assert.equal(classifyError(Object.assign(new Error('x'),{code:'ERR_NAME_NOT_RESOLVED'})),'dns');
 assert.equal(classifyError(Object.assign(new Error('x'),{code:'ERR_CERT_AUTHORITY_INVALID'})),'cert');
 assert.equal(classifyError(Object.assign(new Error('x'),{code:'ERR_CONNECTION_REFUSED'})),'refused');
 assert.equal(classifyError(Object.assign(new Error('x'),{code:'ERR_INTERNET_DISCONNECTED'})),'offline');

 const session={id:'window-session'};
 const base={input:'https://example.com/private?token=abc',session,
  resolveHost:async()=>({endpoints:[]}),
  vpnState:async()=>({provider:'kinan',status:'connected',verified:true,error:''})};
 // A healthy site: only the origin is requested, without cookies.
 let seen=null;
 const healthy=await runNetworkDiagnostics({...base,fetchImpl:async(ses,url,init)=>{
  seen={ses,url,init};
  return new Response('<html></html>',{status:200,headers:{'content-type':'text/html'}});
 }});
 assert.equal(seen.ses,session);
 assert.equal(seen.url,'https://example.com/');
 assert.equal(seen.init.credentials,'omit');
 assert.equal(seen.init.redirect,'manual');
 assert.equal(healthy.summary,'ok');
 assert.equal(healthy.certificate.state,'ok');
 assert.equal(healthy.vpn.provider,'kinan');
 // A bad certificate is its own answer, never a generic failure.
 const cert=await runNetworkDiagnostics({...base,fetchImpl:async()=>{
  throw Object.assign(new Error('ERR_CERT_DATE_INVALID'),{code:'ERR_CERT_DATE_INVALID'});
 }});
 assert.equal(cert.summary,'cert');
 assert.equal(cert.certificate.state,'invalid');
 // Name resolution failing explains the failure; the certificate stays unknown.
 const dns=await runNetworkDiagnostics({...base,
  resolveHost:async()=>{throw Object.assign(new Error('ERR_NAME_NOT_RESOLVED'),{code:'ERR_NAME_NOT_RESOLVED'})},
  fetchImpl:async()=>{throw Object.assign(new Error('ERR_NAME_NOT_RESOLVED'),{code:'ERR_NAME_NOT_RESOLVED'})}});
 assert.equal(dns.summary,'dns');
 assert.equal(dns.certificate.state,'unknown');
 // A 5xx answer is the server's fault, and the certificate was fine.
 const server=await runNetworkDiagnostics({...base,
  fetchImpl:async()=>new Response('err',{status:503})});
 assert.equal(server.summary,'server-error');
 assert.equal(server.server.status,503);
 assert.equal(server.certificate.state,'ok');
 // Plain http has no certificate row to judge.
 const plain=await runNetworkDiagnostics({...base,input:'http://example.com/',
  fetchImpl:async()=>new Response('<html></html>',{status:200})});
 assert.equal(plain.certificate.state,'not-applicable');
 assert.equal((await runNetworkDiagnostics({...base,input:'::'})).ok,false);
}

(async()=>{
 await controllerChecks();
 await diagnosticsChecks();
 console.log('speed-network-qa: ok');
})().catch(error=>{console.error(error);process.exit(1)});
