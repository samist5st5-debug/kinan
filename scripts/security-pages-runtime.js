'use strict';
// Real Electron run of the security warning pages (electron/security-pages.js), wired the way main.js wires them:
// the gate runs in the session's request hook (pages and frames), a blocked or failed main-frame load is replaced by
// the warning page, and the page's "Continue" link is a one-use token that only lasts for this session.
//   electron scripts/security-pages-runtime.js
const assert=require('node:assert/strict');
const http=require('node:http');
const {app,BrowserWindow,session}=require('electron');
const {createSecurityGate,upgradeable}=require('../electron/security-pages.js');
const I18N=require('../ui/i18n.js');

app.commandLine.appendSwitch('no-sandbox');
const wait=ms=>new Promise(r=>setTimeout(r,ms));

app.whenReady().then(async()=>{
 const server=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  res.end(req.url==='/embed'?'<title>embed</title><iframe src="/harmful"></iframe>':'<title>target</title><p id="ok">TARGET '+req.url+'</p>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const bad=base+'/harmful';
 const gate=createSecurityGate({badware:url=>url.startsWith(bad)?'malware':'',getStore:()=>({})});
 const ses=session.fromPartition('kinan-security-runtime');
 const seen={frames:0,framesCancelled:0};
 ses.webRequest.onBeforeRequest((details,callback)=>{
  if(details.resourceType!=='mainFrame'){
   if(details.resourceType!=='subFrame')return callback({});
   seen.frames++;
   const frameVerdict=gate.gate(details);
   if(frameVerdict?.cancel)seen.framesCancelled++;
   return callback(frameVerdict?.cancel?{cancel:true}:{});
  }
  const verdict=gate.gate(details);
  callback(verdict?.cancel?{cancel:true}:verdict?.redirectURL?{redirectURL:verdict.redirectURL}:{});
 });
 const win=new BrowserWindow({show:false,width:900,height:700,webPreferences:{session:ses,sandbox:true,contextIsolation:true}});
 const wc=win.webContents;
 const js=code=>wc.executeJavaScript(code);
 // Load an address; when the main frame fails, show what KINAN would show (page-actions.js showNetworkFailure).
 async function visit(url,lang){
  let failure=null;
  const failed=(_e,code,description,validatedURL,isMain)=>{if(isMain&&code!==-3)failure={code,description,url:validatedURL}};
  wc.on('did-fail-load',failed);
  try{await wc.loadURL(url)}catch{}
  await wait(150);
  wc.removeListener('did-fail-load',failed);
  if(!failure)return null;
  const page=gate.page({url:failure.url,code:failure.code,description:failure.description,lang,translate:I18N.t});
  if(page)await wc.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(page.markup));
  return {failure,kind:page?.kind||''};
 }
 try{
  // 1) Harmful site, Arabic: blocked before the page opens, red page, right-to-left, Arabic text.
  const first=await visit(bad,'ar');
  assert.equal(first?.kind,'badware','a harmful address is replaced by the harmful-site page');
  assert.equal(await js("document.documentElement.dir"),'rtl');
  assert(/[؀-ۿ]/.test(await js("document.body.innerText")),'the Arabic interface gets an Arabic page');
  assert(await js("document.body.classList.contains('danger')||!!document.querySelector('.danger')"),'harmful sites use the red page');
  const proceed=await js("[...document.querySelectorAll('a.link')].map(a=>a.href).find(h=>h.includes('kinan-proceed.invalid/go'))");
  assert(proceed,'the page has a one-use Continue link');
  // 1b) A frame of the harmful site is cancelled by the same gate, before the person proceeded to it.
  await wc.loadURL(base+'/embed').catch(()=>{});await wait(300);
  assert.equal(seen.frames,1,'the frame request reached the gate');
  assert.equal(seen.framesCancelled,1,'a harmful site frame is cancelled');
  // 2) Continue once: the gate lets that host through for this session and opens the original address.
  await wc.loadURL(proceed).catch(()=>{});await wait(150);
  assert.equal(await js("document.getElementById('ok')?.textContent||''"),'TARGET /harmful','Continue opens the site');
  // 3) The same link a second time is refused (one use).
  let reused=null;const onFail=(_e,code,_d,_u,isMain)=>{if(isMain)reused=code};
  wc.on('did-fail-load',onFail);await wc.loadURL(proceed).catch(()=>{});await wait(150);wc.removeListener('did-fail-load',onFail);
  assert.equal(reused,-20,'a used Continue link is blocked');
  // 4) The host stays passed for the rest of the session.
  await wc.loadURL(bad).catch(()=>{});await wait(150);
  assert.equal(await js("document.getElementById('ok')?.textContent||''"),'TARGET /harmful','the harmful host stays passed in this session');
  // 4b) After the proceed the same frame loads: the allow covers the host, not only the page.
  await wc.loadURL(base+'/embed').catch(()=>{});await wait(300);
  assert.equal(seen.framesCancelled,1,'a proceeded host keeps its frames');
  // 5) English interface: same page, left-to-right, no Arabic letters. The page asks the list again, so a gate that
  // never kept a block record still names the site.
  const gateEn=createSecurityGate({badware:url=>url.startsWith(bad)?'malware':'',getStore:()=>({})});
  const enPage=gateEn.page({url:bad,code:-20,description:'ERR_BLOCKED_BY_CLIENT',lang:'en',translate:I18N.t});
  assert.equal(enPage?.kind,'badware','the list answers for a fresh gate');
  await wc.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(enPage.markup));
  assert.equal(await js("document.documentElement.dir"),'ltr');
  assert(!/[؀-ۿ]/.test(await js("document.body.innerText")),'the English page has no Arabic text');
  // 6) Certificate page; Continue makes certificate-error accept that host for this session only.
  const certUrl='https://kinan-cert-runtime.com/';
  const failed={session:wc.session,url:certUrl,error:'net::ERR_CERT_AUTHORITY_INVALID',fingerprint:'sha256/runtime',isMainFrame:true};
  gate.certificateError(failed);
  const cert=gate.page({session:wc.session,url:certUrl,code:-202,description:'ERR_CERT_AUTHORITY_INVALID',lang:'ar',translate:I18N.t});
  assert.equal(cert?.kind,'cert');
  await wc.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(cert.markup));
  const certGo=await js("[...document.querySelectorAll('a.link')].map(a=>a.href).find(h=>h.includes('kinan-proceed.invalid/go'))");
  assert.equal(gate.certificateError(failed),false,'no certificate exception before Continue');
  gate.gate({url:certGo,webContentsId:wc.id});
  assert.equal(gate.certificateError(failed),true,'Continue allows that certificate for the session');
  assert.equal(gate.certificateError({...failed,fingerprint:'sha256/other'}),false,'another certificate is still refused');
  // 7) HTTPS first: a public http address is tried as https; if that fails, the http page offers Continue.
  assert.equal(upgradeable('http://kinan-https-first.com/a'),true);
  assert.equal(upgradeable(base+'/'),false,'local addresses are never upgraded');
  const upgrade=gate.gate({url:'http://kinan-https-first.com/a?x=1'});
  assert.equal(upgrade?.redirectURL,'https://kinan-https-first.com/a?x=1');
  assert.equal(gate.gate({url:'http://kinan-https-first.com/login',method:'POST',resourceType:'mainFrame'}),null,'a form submit is never upgraded');
  const httpPage=gate.page({url:'https://kinan-https-first.com/a?x=1',code:-105,description:'ERR_NAME_NOT_RESOLVED',lang:'ar',translate:I18N.t});
  assert.equal(httpPage?.kind,'http');
  const offGate=createSecurityGate({getStore:()=>({httpsFirst:false})});
  assert.equal(offGate.gate({url:'http://kinan-https-first.com/a'}),null,'the Settings switch turns HTTPS first off');
  // 8) A reset during the TLS handshake on https looks like a provider block: retry and back only, no Continue.
  const country=gate.page({url:'https://kinan-country.com/',code:-101,description:'ERR_CONNECTION_RESET',lang:'ar',translate:I18N.t});
  assert.equal(country?.kind,'country');
  assert(!/class="link" href="https:\/\/kinan-proceed/.test(country.markup),'the block page offers retry and back, never a way around it');
  console.log('PASS security pages runtime: harmful-site page blocks before opening (Arabic RTL, red), a harmful frame is cancelled and loads after the proceed, one-use Continue opens the site and is refused when reused, the host stays passed for the session, English page LTR, certificate Continue allows that host for the session, HTTPS first upgrades public http and never a form submit, the Settings switch turns it off, provider-style block page.');
  app.exit(0);
 }catch(error){console.error(error);app.exit(1)}
 finally{server.close()}
});
