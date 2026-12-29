'use strict';
// Site dark mode on the pages that broke in 0.9.164 (x.com): CSS from another origin without CORS, a background set on
// <html> only, a single-page app that adds rules and sheets after load under a strict script policy, and switching
// off and on again on the open page. Also what the stylesheet fetch must never do (cookies, non-CSS, private hosts).
// Run with: npx electron scripts/site-dark-live-runtime.js
const {app,BrowserWindow,net}=require('electron');
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dark-live-')));
const {createSiteDark}=require('../electron/site-dark.js');
const {createSessionFetch}=require('../electron/session-fetch.js');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const listen=handler=>new Promise(resolve=>{const s=http.createServer(handler);s.listen(0,'127.0.0.1',()=>resolve(s))});
const lum=value=>{const m=/rgba?\(([^)]+)\)/.exec(String(value||''));if(!m)return null;const p=m[1].split(/[,/ ]+/).map(Number);
 if(p.length>3&&p[3]===0)return null;
 const f=n=>{n/=255;return n<=0.03928?n/12.92:Math.pow((n+0.055)/1.055,2.4)};return 0.2126*f(p[0])+0.7152*f(p[1])+0.0722*f(p[2])};
setTimeout(()=>{console.log('FAIL site dark live: timed out');app.exit(1)},90000);
(async()=>{try{
 await app.whenReady();
 const cdnHits=[];
 const cdn=await listen((q,s)=>{
  cdnHits.push({url:q.url,cookie:q.headers.cookie||''});
  if(q.url==='/secret.css'){s.writeHead(200,{'content-type':'text/html'});s.end('.secret{background:#ffffff} /* TOKEN-123 */');return}
  s.writeHead(200,{'content-type':'text/css','set-cookie':'cdn=1; Path=/'});
  s.end(q.url==='/late.css'?'.late{background:#ffffff;color:#111111}':'.card{background:#ffffff;color:#111111;padding:20px}');
 });
 const cdnBase='http://127.0.0.1:'+cdn.address().port;
 const site=await listen((q,s)=>{
  const head='<!doctype html><meta charset="utf-8"><title>live</title><link rel="stylesheet" href="'+cdnBase+'/app.css"><link rel="stylesheet" href="'+cdnBase+'/secret.css">';
  if(q.url==='/spa'){
   // x.com in short: no inline scripts but the nonce one, the app paints after load and adds rules with insertRule.
   s.writeHead(200,{'content-type':'text/html','content-security-policy':"script-src 'nonce-k'"});
   s.end(head+'<body style="margin:0"><style id="rn"></style><div id="root"></div><script nonce="k">window.paint=()=>{'+
    'document.body.style.backgroundColor="#ffffff";const sheet=document.getElementById("rn").sheet;'+
    'sheet.insertRule(".row{background-color:#ffffff;color:#0f1419}",sheet.cssRules.length);'+
    'const l=document.createElement("link");l.rel="stylesheet";l.href="'+cdnBase+'/late.css";document.head.append(l);'+
    'for(const c of ["row","late","card"]){const d=document.createElement("div");d.className=c;d.id="spa-"+c;d.textContent=c;document.getElementById("root").append(d)}}</script>');
   return;
  }
  s.writeHead(200,{'content-type':'text/html'});
  s.end('<!doctype html><meta charset="utf-8"><title>html bg</title><style>html{background:#ffffff}p{color:#111111}</style><link rel="stylesheet" href="'+cdnBase+'/app.css"><link rel="stylesheet" href="'+cdnBase+'/secret.css"><body><div class="card" id="card">Card from the CDN sheet</div><p id="p">Text</p><div class="secret" id="secret">s</div>');
 });
 const base='http://127.0.0.1:'+site.address().port;
 let store={siteDark:{mode:'always',sites:{}}};
 const sessionFetch=createSessionFetch({net,credentialsFor:()=>null});
 const engine=createSiteDark({getStore:()=>store,persistSoon(){},notifyAll(){},themeDark:()=>false,sessionFetch});
 const win=new BrowserWindow({show:false,width:900,height:700,webPreferences:{sandbox:true,contextIsolation:true}});
 const wc=win.webContents;
 await wc.session.cookies.set({url:cdnBase,name:'session',value:'private'});
 engine.attach(wc,{});
 const css=(selector,prop='backgroundColor')=>wc.executeJavaScript('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');return e?getComputedStyle(e)['+JSON.stringify(prop)+']:""})()',true);
 const waitFor=async(selector,dark,label)=>{let last='';for(let n=0;n<70;n++){last=await css(selector).catch(()=>'');const v=lum(last);
   if(dark?v!==null&&v<0.2:v===null||v>0.6)return;await delay(100)}throw Error(label+' ('+selector+' stayed '+last+')')};
 const failures=[];
 const check=async(name,run)=>{try{await run()}catch(e){failures.push(name+': '+e.message)}};

 await wc.loadURL(base+'/');
 await check('a background on <html> only is darkened',()=>waitFor('html',true,'not darkened'));
 await check('a sheet from another origin is darkened',()=>waitFor('#card',true,'the CDN card stayed light'));
 await check('a second pass keeps the page dark',async()=>{engine.reapplyAll();await delay(900);engine.reapplyAll();await delay(900);
  await waitFor('#card',true,'the card went light');await waitFor('html',true,'html went light')});
 const set=async on=>{engine.setSite({url:base+'/',on});await delay(700)};
 for(let round=1;round<=3;round++){
  await check('switch off '+round+' restores the page with no reload',async()=>{await set(false);
   assert.equal(await css('html'),'rgb(255, 255, 255)');assert.equal(await css('#card'),'rgb(255, 255, 255)');
   assert.equal(await css('#p','color'),'rgb(17, 17, 17)');assert.notEqual(await css('html','colorScheme'),'dark')});
  await check('switch on '+round+' darkens it again',async()=>{await set(true);await waitFor('#card',true,'card');await waitFor('html',true,'html')});
 }
 // A page with no background of its own: after switching off, nothing of KINAN's dark colour may stay behind.
 store={siteDark:{mode:'never',sites:{}}};engine.reapplyAll();
 await wc.loadURL(base+'/spa');await delay(500);
 store={siteDark:{mode:'always',sites:{}}};engine.reapplyAll();await delay(1200);
 await wc.executeJavaScript('paint()',true);
 await check('a single-page app: the body painted later is darkened',()=>waitFor('body',true,'body'));
 await check('a single-page app: a rule added with insertRule is darkened',()=>waitFor('#spa-row',true,'row'));
 await check('a single-page app: a CDN sheet added later is darkened',()=>waitFor('#spa-late',true,'late'));
 await check('a single-page app: the first CDN sheet is darkened',()=>waitFor('#spa-card',true,'card'));
 await check('switching off a single-page app leaves no dark remains',async()=>{store={siteDark:{mode:'never',sites:{}}};engine.reapplyAll();await delay(900);
  for(const s of ['body','#spa-row','#spa-late','#spa-card'])assert.equal(await css(s),'rgb(255, 255, 255)',s);
  assert.equal(await css('html'),'rgba(0, 0, 0, 0)','html')});

 // The stylesheet fetch.
 await check('the stylesheet fetch sends no cookie',async()=>{
  // The page's own <link> request may carry cookies, as in any browser; KINAN's extra request never does.
  const extra=cdnHits.filter(h=>h.url==='/app.css'&&!h.cookie);assert.ok(extra.length,'no cookie-less fetch was seen')});
 await check('a response that is not text/css never reaches the page',async()=>{
  const leaked=await wc.executeJavaScript('[...document.querySelectorAll("style")].some(s=>s.textContent.includes("TOKEN-123"))',true);assert.equal(leaked,false)});
 await check('a public page cannot make KINAN read a private address',async()=>{
  const {allowedTarget}=require('../electron/site-dark-css.js');
  const resolve=async host=>({'cdn.example':['93.184.216.34'],'rebind.example':['192.168.1.1']}[host]||[host]);
  assert.equal(await allowedTarget('https://cdn.example/a.css','https://x.com/',resolve),true);
  for(const bad of ['https://192.168.1.1/a.css','https://127.0.0.1/a.css','https://localhost/a.css','https://rebind.example/a.css','https://[::1]/a.css','https://[::ffff:10.0.0.1]/a.css','https://10.0.0.5/a.css','file:///c:/a.css','http://cdn.example/a.css'])
   assert.equal(await allowedTarget(bad,'https://x.com/',resolve),false,bad)});

 engine.dispose();win.destroy();cdn.close();site.close();
 if(failures.length){console.log('FAIL site dark live:\n - '+failures.join('\n - '));app.exit(1);return}
 console.log('PASS site dark live: <html> background and CDN sheets darken, a second pass keeps them, three off/on rounds restore and darken with no reload, a single-page app stays dark and leaves nothing behind, and the fetch sends no cookie, takes only CSS and refuses private hosts.');
 app.exit(0);
}catch(error){console.log('FAIL site dark live:',error&&error.stack||error);app.exit(1)}})();
