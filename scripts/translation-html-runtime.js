'use strict';
// Electron check (npm run check:translate:html): a paragraph with links and emphasis is translated as one sentence in
// Bergamot's HTML mode (an idea from Glossa, MIT), the page's own elements and listeners stay, every piece lands in
// the right element, title/alt/placeholder are translated, a paragraph whose pieces cannot line up falls back to one
// text node at a time, and "show original" restores the page byte for byte. A paragraph with an inline picture or an
// inline code span is one sentence too: the picture/code travels only as an empty placeholder span and its own text
// is never translated. Needs build/translation.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createLocalTranslator,componentRoot}=require('../electron/translation/local-translate.js');
const {createPageTranslation}=require('../electron/translation/page-translation.js');
app.disableHardwareAcceleration();
const root=componentRoot({app:{isPackaged:false},appRoot:path.join(__dirname,'..')});
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-thtml-'));
const file=path.join(dir,'p.html');
fs.writeFileSync(file,'<!doctype html><html lang="en"><meta charset="utf-8"><body>'+
 '<p id="s">Please <a id="a" href="https://example.com/help">read the guide</a> before you <b id="b">borrow a book</b> from the library.</p>'+
 '<p id="t" title="Opening hours of the library">The library opens at nine.</p><img id="i" alt="A photo of the reading room" src="data:,">'+
 '<input id="q" placeholder="Search the catalogue"><p id="n" class="notranslate" title="Brand Name">Brand <i>Name</i></p>'+
 '<p id="m">See the <img id="mi" alt="A small map icon" src="data:,"> <a id="ma" href="https://example.com/map">map of the library</a> before you visit us today.</p>'+
 '<p id="c">Use the <code id="cc">openFile</code> function to <a id="ca" href="https://example.com/open">open the file</a> from the menu.</p>'+
 '<script>window.clicks=0;document.getElementById("a").addEventListener("click",e=>{e.preventDefault();window.clicks++})</script></body></html>');
const failures=[];let checks=0;const check=(ok,m)=>{checks++;if(!ok)failures.push(m)};
const arabic=s=>/\p{Script=Arabic}/u.test(String(s||''));
app.whenReady().then(async()=>{
 try{
  const translator=createLocalTranslator({root,idleMs:60000});
  const sent=[];const spy={...translator,available:translator.available,translate:(texts,...rest)=>{sent.push(...texts);return translator.translate(texts,...rest)}};
  const control=createPageTranslation({translator:spy,fallbackUrl:()=>null,openTab:()=>{},safeWebURL:u=>/^file:/.test(u)});
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}});
  const wc=win.webContents,tab={view:{webContents:wc},url:''};
  const js=code=>wc.executeJavaScript(code);
  await win.loadFile(file);tab.url=wc.getURL();
  const before=await js('document.body.innerHTML');
  const a0=await js('document.getElementById("a")===document.querySelector("#s a")');
  check(await control.toggle(null,tab,'ar')==='translated','toggle did not translate');
  const unit=sent.find(t=>t&&t.html);
  check(unit&&/<a data-k="1">read the guide<\/a>/.test(unit.text)&&!/href/.test(unit.text),'paragraph was not sent as one HTML sentence without attributes: '+JSON.stringify(unit));
  check(!sent.some(t=>t==='read the guide'),'link text was still sent on its own');
  const s=await js('({a:document.getElementById("a").textContent,b:document.getElementById("b").textContent,p:document.getElementById("s").textContent,href:document.getElementById("a").getAttribute("href"),same:document.querySelector("#s a")===document.getElementById("a"),kids:document.getElementById("s").children.length})');
  check(arabic(s.a)&&arabic(s.b)&&arabic(s.p),'paragraph pieces not translated: '+JSON.stringify(s));
  check(s.href==='https://example.com/help'&&s.same&&a0&&s.kids===2,'page elements or link address changed: '+JSON.stringify(s));
  const imgUnit=sent.find(t=>t&&t.html&&/map of the library/.test(t.text));
  check(imgUnit&&/<span data-k="\d+"><\/span>/.test(imgUnit.text)&&/<a data-k="\d+">map of the library<\/a>/.test(imgUnit.text)&&!/<img/.test(imgUnit.text),'paragraph with an inline picture was not sent as one sentence with the picture as an empty placeholder: '+JSON.stringify(imgUnit));
  check(!sent.some(t=>t==='map of the library'),'picture paragraph link text was still sent on its own');
  const codeUnit=sent.find(t=>t&&t.html&&/open the file/.test(t.text));
  check(codeUnit&&/<span data-k="\d+"><\/span>/.test(codeUnit.text)&&/<a data-k="\d+">open the file<\/a>/.test(codeUnit.text)&&!/openFile/.test(codeUnit.text)&&!/<code/.test(codeUnit.text),'paragraph with inline code was not sent as one sentence with the code as an empty placeholder: '+JSON.stringify(codeUnit));
  check(!sent.some(t=>t==='open the file'),'code paragraph link text was still sent on its own');
  const mc=await js('({ma:document.getElementById("ma").textContent,mi:document.getElementById("mi").getAttribute("src"),mhref:document.getElementById("ma").getAttribute("href"),cc:document.getElementById("cc").textContent,ca:document.getElementById("ca").textContent,cahref:document.getElementById("ca").getAttribute("href"),mimg:!!document.querySelector("#m img"),ccode:!!document.querySelector("#c code")})');
  check(arabic(mc.ma)&&mc.mi==='data:,'&&mc.mhref==='https://example.com/map'&&mc.mimg,'picture paragraph not translated or picture changed: '+JSON.stringify(mc));
  check(mc.cc==='openFile'&&arabic(mc.ca)&&mc.cahref==='https://example.com/open'&&mc.ccode,'code paragraph: code text changed or link not translated: '+JSON.stringify(mc));
  check(arabic(await js('document.getElementById("mi").alt')),'picture alt not translated');
  await js('document.getElementById("a").click()');
  check(await js('window.clicks')===1,'link listener lost');
  check(!await js('document.querySelector("[data-k]")'),'data-k leaked into the page');
  check(arabic(await js('document.getElementById("t").title')),'title not translated');
  check(arabic(await js('document.getElementById("i").alt')),'alt not translated');
  check(arabic(await js('document.getElementById("q").placeholder')),'placeholder not translated');
  check(await js('document.getElementById("n").title')==='Brand Name'&&await js('document.getElementById("n").textContent')==='Brand Name','notranslate changed');
  // pieces that do not line up: the paragraph falls back to one text node at a time
  await control.restore(wc);
  check(await js('document.body.innerHTML')===before,'restore is not exact');
  const broken={...translator,translate:(texts,from,to,onBatch)=>translator.translate(texts.map(t=>t&&t.html?{text:t.text.replace(/<\/?b[^>]*>/g,''),html:true}:t),from,to,onBatch)};
  const c2=createPageTranslation({translator:broken,fallbackUrl:()=>null,openTab:()=>{},safeWebURL:u=>/^file:/.test(u)});
  check(await c2.toggle(null,tab,'ar')==='translated','fallback toggle failed');
  const f=await js('({a:document.getElementById("a").textContent,b:document.getElementById("b").textContent})');
  check(arabic(f.a)&&arabic(f.b),'fallback did not translate each text node: '+JSON.stringify(f));
  await c2.restore(wc);
  check(await js('document.body.innerHTML')===before,'restore after fallback is not exact');
  translator.stop();
 }catch(e){check(false,'error: '+(e.stack||e))}
 if(failures.length){console.error('FAIL translation html ('+failures.length+'/'+checks+'):\n- '+failures.join('\n- '));app.exit(1)}
 else{console.log('PASS translation html: a paragraph with a link and bold text goes as one sentence (no attributes sent), lands in the page\'s own elements with the link address and listener intact; paragraphs with an inline picture or inline code go as one sentence too (picture/code as an empty placeholder, never translated); title, alt and placeholder translated; notranslate kept; pieces that do not line up fall back to text nodes; restore exact ('+checks+' checks).');app.exit(0)}
});
