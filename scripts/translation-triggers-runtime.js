'use strict';
// Message boxes are stubbed on Electron's dialog below, so KINAN's own in-shell boxes are switched off here.
process.env.KINAN_NATIVE_MESSAGE_BOXES='1';
// Real Electron check that every way into page translation reaches the on-device translator in the full app
// (npm run check:translate:triggers). Runs electron/main.js on a fresh temporary profile with the real
// build/translation component (node scripts/build-translation.js first) and a local English page:
//   1. the main menu item (the toolbar's menu button) translates the page, a second click shows the original;
//   2. the page context menu's "Translate page" item does the same;
//   3. the page context menu's "Translate selection" item translates selected English text (shown in a message box);
//   4. the keyboard shortcut (Ctrl+Q, through the same command path) translates the page;
//   5. a page in another language (French) still opens Google Translate in a new tab (fix/video-ltr merge kept it),
//      directly or from the language-pack offer's Google button.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const electron=require('electron');
const {app,dialog,Menu,webContents}=electron;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-translate-triggers-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
const I18N=require('../ui/i18n.js');
let win,server,done=false;const failures=[],passed=[];
const menus=[],boxes=[];
// Native menus and message boxes cannot be clicked in a test: keep their templates and answer the boxes.
const realBuild=Menu.buildFromTemplate.bind(Menu);
Menu.buildFromTemplate=template=>{menus.push(template);const menu=realBuild(template);menu.popup=(options={})=>{setTimeout(()=>options.callback?.(),0)};return menu};
// The language-pack offer (a French page with no pack) is answered with its Google button, so nothing is downloaded.
dialog.showMessageBox=async(_win,options)=>{const o=options||_win;boxes.push(o);const b=o?.buttons||[],g=b.findIndex(x=>/Google|جوجل/.test(x));
 return{response:b.some(x=>/تنزيل|Download/.test(x))&&g>=0?g:0}};
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);try{server?.close()}catch{}
 if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('TRANSLATION TRIGGERS FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));
 else console.log('PASS translation triggers: '+passed.join('; ')+'.');
 if(!failures.length)try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
 app.exit(failures.length?1:0);
}
const deadline=setTimeout(()=>finish(Error('translation triggers timed out')),110000);
process.on('uncaughtException',finish);
dialog.showErrorBox=(title,content)=>finish(Error(title+': '+content));
app.on('browser-window-created',(_e,created)=>{if(!win)win=created});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('./native-page-menus.js');require('../electron/main.js');
const js=async code=>{
 const dbg=win.webContents.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const result=await dbg.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});
 if(result.exceptionDetails)throw Error((result.exceptionDetails.exception?.description||result.exceptionDetails.text)+'\nFixture: '+code);
 return result.result.value;
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=20000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(100)}}
const arabic=s=>/\p{Script=Arabic}/u.test(String(s||''));
const pageOf=url=>webContents.getAllWebContents().find(wc=>wc.getURL()===url&&win.contentView.children.some(v=>v.webContents===wc));
async function step(label,fn){try{await fn();passed.push(label)}catch(error){failures.push(label+': '+(error.message||error))}}
(async()=>{
 if(!fs.existsSync(path.join(__dirname,'..','build','translation','manifest.json')))throw Error('build/translation is missing: run node scripts/build-translation.js');
 await until('initial UI',async()=>win&&await js('!!window.kinan&&!!browser.activeId'),40000);
 server=http.createServer((req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  if(req.url==='/fr')return res.end('<!doctype html><html lang="fr"><body><p>La bibliothèque ouvre chaque matin à neuf heures et ferme le soir, sauf le dimanche et les jours fériés.</p></body></html>');
  res.end('<!doctype html><html lang="en"><body><h1>Welcome to the library</h1><p id="p1">The library opens every morning at nine and closes in the evening. Read this short guide before you borrow a book from the shelves.</p></body></html>');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const site='http://127.0.0.1:'+server.address().port,url=site+'/en';
 const tab=await js('browser.activeId');
 await js(`window.kinan.navigate(${tab},${JSON.stringify(url)})`);
 const page=await until('English page',async()=>{const wc=pageOf(url);return wc&&!wc.isLoading()&&await wc.executeJavaScript('!!document.getElementById("p1")')&&wc});
 const text=()=>page.executeJavaScript('document.getElementById("p1").textContent');
 const original=await text();
 const language=await js('locale');
 const label=key=>I18N.t(language==='en'?'en':'ar',key);
 await step('main menu item translates and restores',async()=>{
  await js('kex.openMenu();document.querySelector(\'[data-kx-menu="translate"]\').click();true');
  await until('menu: translated',async()=>arabic(await text()),30000);
  await js('kex.openMenu();document.querySelector(\'[data-kx-menu="translate"]\').click();true');
  await until('menu: original back',async()=>await text()===original);
 });
 await step('Show original survives a same-document URL change',async()=>{
  try{
   await js('translateCurrentPage()');
   await until('toolbar translated',async()=>arabic(await text())&&await js('translatedNow()'));
   await page.executeJavaScript('(()=>{const input=document.createElement("input");input.id="translation-draft";input.value="unsaved draft";document.body.append(input);history.pushState({},"","#translated-section");return true})()');
   await until('new fragment in the shell',()=>js('current()?.url.endsWith("#translated-section")'));
   await js('document.querySelector("#translateButton").click();true');
   await until('Show original action enabled',()=>js('Boolean(document.querySelector("#translatePopover:not([hidden]) [data-tp-act=original]:not(:disabled)"))'),6000);
   await js('document.querySelector("#translatePopover [data-tp-act=original]").click();true');
   await until('text restored in place',async()=>await text()===original&&await js('!translatedNow()'));
   if(await page.executeJavaScript('document.querySelector("#translation-draft")?.value')!=='unsaved draft')throw Error('Show original lost the unsaved field or reloaded the page');
  }finally{
   await js('closeTranslatePopover();true');
   await page.executeJavaScript('document.querySelector("#translation-draft")?.remove();history.replaceState({},"",location.pathname);true');
   if(arabic(await text()))await js('translateCurrentPage("original")');
  }
 });
 const contextItems=async params=>{
  const before=menus.length;
  page.emit('context-menu',{preventDefault(){}},{x:40,y:40,linkURL:'',srcURL:'',mediaType:'none',selectionText:'',isEditable:false,editFlags:{},frameURL:url,pageURL:url,...params});
  await until('context menu',()=>menus.length>before);
  return menus.at(-1).flat();
 };
 await step('page context menu "Translate page" translates and restores',async()=>{
  let items=await contextItems({});
  const item=items.find(i=>i.label===label('ctxTranslatePage'));if(!item)throw Error('no Translate page item: '+items.map(i=>i.label).join(' | '));
  item.click();
  await until('context: translated',async()=>arabic(await text()),30000);
  items=await contextItems({});
  const back=items.find(i=>i.label===label('ctxShowOriginal'));if(!back)throw Error('translated page has no Show original item');
  back.click();
  await until('context: original back',async()=>await text()===original);
 });
 await step('page context menu "Translate selection" translates selected English text',async()=>{
  const before=boxes.length;
  const items=await contextItems({selectionText:'The museum is closed on public holidays.'});
  const item=items.find(i=>i.label===label('ctxTranslateSelection'));if(!item)throw Error('no Translate selection item');
  item.click();
  const box=await until('selection message box',()=>boxes.length>before&&boxes.at(-1),30000);
  if(!arabic(box.message))throw Error('selection box shows: '+JSON.stringify(box.message));
 });
 await step('keyboard shortcut command translates the page',async()=>{
  await js(`api.shortcutRun?api.shortcutRun('translate',browser.activeId):window.kinan.shortcutRun('translate',browser.activeId)`);
  await until('shortcut: translated',async()=>arabic(await text()),30000);
  await js(`api.shortcutRun?api.shortcutRun('translate',browser.activeId):window.kinan.shortcutRun('translate',browser.activeId)`);
  await until('shortcut: original back',async()=>await text()===original);
 });
 await step('a French page opens Google Translate in a new tab',async()=>{
  await js(`window.kinan.navigate(browser.activeId,${JSON.stringify(site+'/fr')})`);
  await until('French page',async()=>{const wc=pageOf(site+'/fr');return wc&&!wc.isLoading()});
  const before=(await js('window.kinan.state()')).tabs.length;
  await js('kex.openMenu();document.querySelector(\'[data-kx-menu="translate"]\').click();true');
  await until('Google tab',async()=>{const s=await js('window.kinan.state()');return s.tabs.length>before&&s.tabs.some(t=>String(t.url).startsWith('https://translate.google.com/'))});
 });
 finish();
})().catch(finish);
