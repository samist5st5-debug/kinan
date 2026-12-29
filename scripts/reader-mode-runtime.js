'use strict';
// Real Electron check of reader mode (run on Windows: npx electron scripts/reader-mode-runtime.js).
// A hostile article page is loaded with a sandboxed, context-isolated view like a real tab; the
// article is extracted in KINAN's isolated world, then shown as the reader page. Nothing from the page
// may run there, and the page's own scripts never see the extraction.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict');
const R=require('../electron/reader-mode.js');
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const para='<p>'+'هذه فقرة طويلة من مقال تجريبي عن القراءة الهادئة بعيدًا عن الإعلانات والعناصر المشتتة. '.repeat(4)+'</p>';
const hostile='<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>مقال | موقع</title>'+
 '<script>window.Readability=function(){throw Error("page tampered")};document.cloneNode=()=>{throw Error("page tampered")}</script></head><body>'+
 '<nav><a href="/">الرئيسية</a></nav><article><h1>مقال للاختبار</h1>'+para+
 '<p><a href="javascript:window.top.pwned=1">خبيث</a> <a href="https://example.com/next" onclick="x()">عادي</a></p>'+
 '<img src="https://example.com/a.png" onerror="window.top.pwned=2"><script>window.top.pwned=3</script>'+
 '<iframe src="https://evil.example/"></iframe><svg onload="window.top.pwned=4"></svg><form action="/x"><input></form>'+para+para+para+'</article></body></html>';
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1100,height:800,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 try{
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(hostile));
  const wc=win.webContents;
  assert.equal(await wc.executeJavaScriptInIsolatedWorld(1999,[{code:await R.readerableScript()}]),true,'article detected');
  const article=await wc.executeJavaScriptInIsolatedWorld(1999,[{code:await R.extractionScript()}]);
  assert(article&&article.html.includes('مقال للاختبار'),'extracted despite the page overriding Readability and cloneNode in its own world');
  for(const bad of ['<script','onerror','onclick','onload','javascript:','<iframe','<svg','<form','<input'])assert(!article.html.includes(bad),'removed: '+bad);
  assert.equal(article.dir,'rtl');
  const page=R.renderDocument({article,url:'https://example.com/article',prefs:{theme:'sepia'},labels:{minutes:'{n}',original:'o'}});
  await wc.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(page));
  await new Promise(r=>setTimeout(r,400));
  assert.equal(await wc.executeJavaScript('window.pwned===undefined'),true,'nothing from the site ran');
  assert.equal(await wc.executeJavaScript('document.querySelectorAll("script,iframe,svg,form").length'),0);
  const key=await wc.insertCSS(':root'+R.prefsCss({theme:'dark',size:26}));
  assert.equal(await wc.executeJavaScript('getComputedStyle(document.body).fontSize'),'26px','look settings apply without reload');
  await wc.removeInsertedCSS(key);
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<article>'+para+'<img>'+para+'<p>نهاية المقال</p></article>'));
  await wc.executeJavaScript('document.querySelector("img").src="data:image/png;base64,"+"A".repeat(3100000);true');
  const large=await wc.executeJavaScriptInIsolatedWorld(1999,[{code:await R.extractionScript()}]);
  assert(large.html.includes('نهاية المقال')&&large.html.length<250000);
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<article><p>'+'هذه فقرة عربية قصيرة للاختبار. '.repeat(4)+'</p></article>'));
  assert(await wc.executeJavaScriptInIsolatedWorld(1999,[{code:await R.readerableScript()}]));
  assert((await wc.executeJavaScriptInIsolatedWorld(1999,[{code:await R.extractionScript()}])).html.includes('فقرة عربية'));
  console.log('PASS actual Electron: isolated-world extraction ignores page tampering, hostile markup removed, no-script reader page, live look settings.');
  app.exit(0);
 }catch(error){console.error(error);app.exit(1)}
});
