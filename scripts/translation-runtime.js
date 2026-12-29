'use strict';
// Electron check for on-device page translation (npm run check:translate). Needs build/translation, made by
// `node scripts/build-translation.js`. Loads local fixture pages in a real window and drives the same controller
// main.js uses: English -> Arabic, Arabic -> English, show original, text a page adds later, untouched code and
// notranslate parts, page listeners still working, direction (dir/lang on the nearest block, exact restore, reset on
// navigation, a Latin word kept in its logical place inside Arabic), a selection both ways, and the Google fallback for a French page
// (a French selection is reported as unsupported, so the menu opens Google), and both directions from a copy of the
// component in a folder named "KINAN Browser" (a path with a space, like every installed copy).
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createLocalTranslator,componentRoot}=require('../electron/translation/local-translate.js');
const {createPageTranslation}=require('../electron/translation/page-translation.js');
const GOOGLE=require('../electron/page-translate.js');

app.disableHardwareAcceleration();
const root=componentRoot({app:{isPackaged:false},appRoot:path.join(__dirname,'..')});
const fixtures=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-translate-'));
const page=(name,lang,body)=>{const file=path.join(fixtures,name+'.html');fs.writeFileSync(file,'<!doctype html><html lang="'+lang+'"><meta charset="utf-8"><body>'+body+'</body></html>');return file};
const EN=page('en','en','<h1>Welcome to the library</h1><p id="p1">The library opens every morning at nine and closes in the evening.</p>'+
 '<p>Read <a id="link" href="#">this short guide</a> before you borrow a book.</p><pre id="code">const value = read("the book");</pre>'+
 '<p id="keep" class="notranslate">Brand Name Stays</p><div id="box" dir="ltr" lang="en-GB"><span id="hours">Opening hours are posted at the main entrance.</span></div>'+
 '<div id="form"><label>Your name for the reading list</label> <input id="name" value="Sami"></div><script>window.clicks=0;document.getElementById("link").addEventListener("click",e=>{e.preventDefault();window.clicks++})</script>');
const AR=page('ar','ar','<p id="p1">تفتح المكتبة كل صباح في الساعة التاسعة وتغلق في المساء.</p><p>اقرأ هذا الدليل القصير قبل أن تستعير كتاباً.</p>');
const MIX=page('mix','en','<p id="m" style="font:20px sans-serif;width:600px">The Kingdom of Saudi Arabia is a country in West Asia.</p>');
const FR=page('fr','fr','<p>La bibliothèque ouvre chaque matin à neuf heures et ferme le soir, sauf le dimanche et les jours fériés.</p>');

const failures=[];let checks=0;
const check=(ok,message)=>{checks++;if(!ok)failures.push(message)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));

const arabic=s=>/\p{Script=Arabic}/u.test(s);
app.whenReady().then(async()=>{
 const started=Date.now();
 try{
  if(!fs.existsSync(path.join(root,'manifest.json')))throw Error('build/translation is missing: run node scripts/build-translation.js');
  // The installed app lives in "...\\KINAN Browser\\resources\\translation": a folder with a space. The engine used
  // to build its .wasm path by hand (/C:/.../KINAN%20Browser/...), so translation only worked from paths without
  // one. Both directions run here from a copy of the component inside a folder named "KINAN Browser".
  {
   const spaced=path.join(fixtures,'KINAN Browser','resources','translation');
   fs.cpSync(root,spaced,{recursive:true});
   const copy=createLocalTranslator({root:spaced,idleMs:60000});
   check(copy.available('en','ar')&&copy.available('ar','en'),'component in "KINAN Browser" is not available');
   try{
    const [ar]=await copy.translate(['The library opens every morning at nine.'],'en','ar');
    check(arabic(ar),'English -> Arabic from "KINAN Browser" gave: '+ar);
    const [en]=await copy.translate(['تفتح المكتبة كل صباح في الساعة التاسعة.'],'ar','en');
    check(!arabic(en)&&/library/i.test(en),'Arabic -> English from "KINAN Browser" gave: '+en);
   }catch(error){check(false,'translation from a folder with a space failed: '+(error.message||error))}
   copy.stop();
  }
  const translator=createLocalTranslator({root,idleMs:60000});
  const opened=[];
  const control=createPageTranslation({translator,fallbackUrl:GOOGLE.pageUrl,openTab:(_p,url)=>opened.push(url),safeWebURL:url=>/^file:/.test(url)});
  const win=new BrowserWindow({show:false,width:900,height:700,webPreferences:{sandbox:true,contextIsolation:true}});
  const wc=win.webContents,tab={view:{webContents:wc},url:''};
  const text=sel=>wc.executeJavaScript('document.querySelector('+JSON.stringify(sel)+').textContent');

  const attr=(sel,name)=>wc.executeJavaScript('document.querySelector('+JSON.stringify(sel)+').getAttribute('+JSON.stringify(name)+')');
  const bodyHTML=()=>wc.executeJavaScript('document.body.innerHTML');
  await win.loadFile(EN);tab.url=wc.getURL();
  const original=await text('#p1'),originalBody=await bodyHTML();
  let t0=Date.now(),result=await control.toggle(null,tab,'ar');
  const ms=Date.now()-t0;
  check(result==='translated','English page: toggle answered '+result);
  check(arabic(await text('#p1')),'English paragraph was not translated to Arabic');
  check(arabic(await text('h1')),'English heading was not translated');
  check(arabic(await text('#link')),'link text was not translated');
  check(await text('#code')==='const value = read("the book");','code block changed');
  check(await text('#keep')==='Brand Name Stays','notranslate part changed');
  await wc.executeJavaScript('document.getElementById("link").click()');
  check(await wc.executeJavaScript('window.clicks')===1,'page listener on a translated link stopped working');
  check(control.isTranslated(wc),'controller does not report the page as translated');
  check(await attr('#p1','dir')==='rtl'&&await attr('#p1','lang')==='ar','translated paragraph did not get dir="rtl" lang="ar"');
  check(await attr('h1','dir')==='rtl','translated heading did not get dir="rtl"');
  check(await attr('#box','dir')==='rtl'&&await attr('#box','lang')==='ar','block with its own dir/lang did not take the target direction');
  check(await attr('html','dir')===null&&await attr('html','lang')==='en'&&await attr('body','dir')===null,'<html>/<body> direction changed');
  check(await attr('#code','dir')===null&&await attr('#keep','dir')===null,'code or notranslate direction changed');
  check(await attr('#form','dir')===null&&await attr('#name','dir')===null,'a block holding a form field changed direction');
  await wc.executeJavaScript('{const p=document.createElement("p");p.id="later";p.textContent="The museum is closed on public holidays.";document.body.append(p)}');
  await wait(4000);
  check(arabic(await text('#later')),'text added after translation was not translated');
  result=await control.toggle(null,tab,'ar');
  check(result==='restored','second toggle answered '+result);
  check(await text('#p1')===original,'original text did not come back');
  await wc.executeJavaScript('document.getElementById("later").remove()');
  check(await bodyHTML()===originalBody,'restore is not byte-exact (text, dir or lang)');
  check(await attr('#box','dir')==='ltr'&&await attr('#box','lang')==='en-GB'&&await attr('#p1','dir')===null,'original dir/lang attributes not restored');
  check(!control.isTranslated(wc),'page still reported as translated after restore');

  await win.loadFile(AR);tab.url=wc.getURL();
  result=await control.toggle(null,tab,'ar');
  check(result==='translated','Arabic page: toggle answered '+result);
  const english=await text('#p1');
  check(!arabic(english)&&/library/i.test(english),'Arabic paragraph was not translated to English: '+english);
  check(await attr('#p1','dir')==='ltr'&&await attr('#p1','lang')==='en','English output did not get dir="ltr" lang="en"');
  await control.toggle(null,tab,'ar');

  await win.loadFile(EN);tab.url=wc.getURL();
  await control.toggle(null,tab,'ar');
  check(await attr('#p1','dir')==='rtl','second English pass did not set the direction');
  await win.loadFile(EN);tab.url=wc.getURL();
  check(!control.isTranslated(wc),'a new document kept the translated state');
  check(await bodyHTML()===originalBody&&await attr('#p1','dir')===null,'dir/lang left over after navigation');

  // A Latin word the model leaves in Arabic output keeps its logical place: first, so rightmost in an RTL line.
  const fake={available:()=>true,translate:async(texts,_f,_t,onBatch)=>{const r=texts.map(()=>'kingdom العربية السعودية، دولة.');if(onBatch)await onBatch(0,r);return r}};
  const mixed=createPageTranslation({translator:fake,fallbackUrl:GOOGLE.pageUrl,openTab:()=>{},safeWebURL:url=>/^file:/.test(url)});
  await win.loadFile(MIX);tab.url=wc.getURL();
  result=await mixed.toggle(null,tab,'ar');
  const layout=await wc.executeJavaScript(`(()=>{const node=document.getElementById('m').firstChild,v=node.nodeValue,rect=(word)=>{const i=v.indexOf(word),r=document.createRange();r.setStart(node,i);r.setEnd(node,i+word.length);return r.getBoundingClientRect()};
   const k=rect('kingdom'),a=rect('العربية'),c=rect('دولة');return {value:v,dir:getComputedStyle(node.parentElement).direction,k:[k.left,k.right],a:[a.left,a.right],c:[c.left,c.right]}})()`);
  check(result==='translated'&&layout.value==='\u2068kingdom\u2069 العربية السعودية، دولة.','Latin run was not isolated: '+JSON.stringify(layout.value));
  check(layout.dir==='rtl'&&layout.k[0]>=layout.a[1]&&layout.a[0]>=layout.c[1],'mixed sentence order is wrong (kingdom must be rightmost, Arabic after it): '+JSON.stringify(layout));
  await mixed.toggle(null,tab,'ar');

  // A long page (2026-11-29, «ترجمة المواقع تتأخر»): what is on screen goes first, wherever the reader is, a scroll
  // moves the queue, and text added while it runs does not wait for the rest of the page.
  {
   const LONG=page('long','en',Array.from({length:600},(_,i)=>'<div style="height:30px">The library row number '+i+' is open today.</div>').join(''));
   const order=[];let after=null;
   const slow={available:()=>true,translate:async(texts,_f,_t,onBatch)=>{order.push(texts.map(x=>Number((/number (\d+)/.exec(x.text||x)||[])[1])));
    if(after){const f=after;after=null;await f()}await wait(15);const r=texts.map(x=>'مكتبة');if(onBatch)await onBatch(0,r);return r}};
   const control2=createPageTranslation({translator:slow,fallbackUrl:()=>'',openTab:()=>{},safeWebURL:url=>/^file:/.test(url)});
   await win.loadFile(LONG);tab.url=wc.getURL();
   // Ozone headless may assign a hidden window a 1x1 viewport despite the requested size.
   if(await wc.executeJavaScript('innerHeight<=1')){
    wc.enableDeviceEmulation({screenPosition:'desktop',screenSize:{width:900,height:700},viewPosition:{x:0,y:0},deviceScaleFactor:1,viewSize:{width:900,height:700},scale:1});
    await wait(100);
    check(await wc.executeJavaScript('innerHeight===700'),'long page viewport not applied');
   }
   await wc.executeJavaScript('scrollTo(0,300*30)');await wait(300);
   after=async()=>{
    after=async()=>{await wc.executeJavaScript('scrollTo(0,500*30);const d=document.createElement("div");d.id="mid";d.style.cssText="position:fixed;top:0";d.textContent="The new museum number 999 is closed.";document.body.append(d)');await wait(1200)};
   };
   await control2.toggle(null,tab,'ar');
   const flat=order.flat(),at=n=>flat.indexOf(n);
   check(order[0].every(n=>n>=299&&n<=323),'the first batch is not what is on screen: '+order[0]);
   check(order[0].length<=8,'the first batch is not small: '+order[0].length);
   check(at(505)>=0&&at(505)<80,'after a scroll the new screen did not jump the queue: position '+at(505));
   check(at(999)>=0&&at(999)<150,'text added during the translation waited for the whole page: position '+at(999));
   check(new Set(flat).size===601&&flat.length===601,'every row once: '+flat.length);
   check(await wc.executeJavaScript('[...document.querySelectorAll("div")].every(d=>d.textContent==="مكتبة")'),'a row was left untranslated');
   await wc.executeJavaScript('const e=document.createElement("div");e.id="feed";e.textContent="Another article about the museum.";document.body.append(e)');
   const from=Date.now();while(Date.now()-from<4000&&!await wc.executeJavaScript('document.getElementById("feed").textContent==="مكتبة"'))await wait(50);
   check(Date.now()-from<1500,'new text after translation took '+(Date.now()-from)+' ms');
   await control2.toggle(null,tab,'ar');
   check(await text('#feed')==='Another article about the museum.','the long page was not restored');
  }

  await win.loadFile(FR);tab.url='https://example.org/fr';
  result=await control.toggle(null,tab,'ar');
  check(result==='fallback'&&opened.length===1&&opened[0].startsWith('https://translate.google.com/')&&!control.isTranslated(wc),'French page did not fall back to Google Translate: '+result);

  let sel=await control.translateText('The museum is closed on public holidays.');
  check(sel.status==='translated'&&sel.to==='ar'&&arabic(sel.text),'English selection was not translated: '+JSON.stringify(sel));
  sel=await control.translateText('المتحف مغلق في العطل الرسمية.');
  check(sel.status==='translated'&&sel.to==='en'&&/museum/i.test(sel.text),'Arabic selection was not translated: '+JSON.stringify(sel));
  sel=await control.translateText('Le musée est fermé les jours fériés et le dimanche matin.');
  check(sel.status==='unsupported'&&opened.length===1,'French selection was not left to Google: '+JSON.stringify(sel));

  translator.stop();
  console.log('translation-runtime: '+checks+' checks, first English page in '+ms+' ms (engine start + model load included), total '+(Date.now()-started)+' ms');
 }catch(error){failures.push(error.stack||String(error))}
 fs.rmSync(fixtures,{recursive:true,force:true});
 if(failures.length){console.error('translation-runtime FAILED:\n- '+failures.join('\n- '));app.exit(1)}else app.exit(0);
});
