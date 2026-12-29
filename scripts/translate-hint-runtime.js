'use strict';
// Translation hint, end to end in the real window: a French page offers the pack with its size, the download shows
// progress, then the same hint turns into a green check at once (before a long page is done translating) and closes
// by itself while the page is translated; an English page offers "Translate"; an Arabic
// page offers nothing; "Don't ask for this site" is kept. Needs the network (the French pack comes from Mozilla).
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('fs'),path=require('path'),os=require('os'),http=require('http'),assert=require('assert');
const {app,dialog}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-thint-'));app.setPath('userData',profile);app.disableHardwareAcceleration();
let win;app.on('browser-window-created',(_e,w)=>{if(!win)win=w});dialog.showErrorBox=()=>{};
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const js=async code=>{const d=win.webContents.debugger;if(!d.isAttached())d.attach('1.3');const r=await d.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value};
async function until(test,ms=20000){const end=Date.now()+ms;for(;;){try{const v=await test();if(v)return v}catch{}if(Date.now()>end)throw Error('timeout: '+test);await sleep(150)}}
const PAGES={
 fr:'<html lang="fr"><body><h1>Le Monde des livres</h1><p>La bibliothèque ouvre chaque matin à neuf heures et ferme le soir, sauf le dimanche.</p><p>Lisez ce guide avant d\'emprunter un livre. Les nouveaux lecteurs peuvent s\'inscrire gratuitement.</p></body></html>',
 en:'<html lang="en"><body><h1>The library</h1><p>The library opens every morning at nine and closes in the evening, except on Sundays and holidays.</p><p>Read this short guide before you borrow a book from the shelves.</p></body></html>',
 frlong:'<html lang="fr"><body><h1>Le Monde des livres</h1>'+Array.from({length:600},(_,i)=>'<p>Paragraphe '+i+' : la bibliothèque ouvre chaque matin à neuf heures et ferme le soir, sauf le dimanche. Les nouveaux lecteurs peuvent s\'inscrire gratuitement et emprunter trois livres.</p>').join('')+'</body></html>',
 ar:'<html lang="ar" dir="rtl"><body><h1>المكتبة</h1><p>تفتح المكتبة كل صباح في التاسعة وتغلق في المساء، ما عدا يوم الأحد والعطل الرسمية.</p><p>اقرأ هذا الدليل القصير قبل أن تستعير كتاباً.</p></body></html>'};
(async()=>{
 await until(async()=>win&&await js('!!window.kinan&&!!browser.activeId'),30000);
 const server=http.createServer((q,s)=>{s.setHeader('Content-Type','text/html; charset=utf-8');s.end('<!doctype html>'+(PAGES[q.url.split('/')[1]]||''))}).listen(0);
 await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port+'/';
 const go=async name=>{await js(`window.kinan.navigate(browser.activeId,${JSON.stringify(base+name)})`);await until(()=>js(`(current()?.url||'').endsWith('/${name}')&&!current().loading`))};
 const shot=async(name,sel)=>{const dir=process.env.KINAN_SHOT_DIR;if(!dir)return;await sleep(400);
  const pv=win.contentView.children.find(v=>v.webContents&&/127\.0\.0\.1/.test(v.webContents.getURL()));
  fs.writeFileSync(path.join(dir,name+'-ui.png'),(await win.capturePage()).toPNG());fs.writeFileSync(path.join(dir,name+'-page.png'),(await pv.webContents.capturePage()).toPNG());
  fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify({page:pv.getBounds(),box:await js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)}))};
 const hint=()=>js(`(()=>{const p=document.getElementById('translateHint');return p.hidden?null:p.innerText})()`);
 // Audit 2026-12-06: the offer waits behind a mark on the translate button; a press on it opens the offer.
 const offered=async()=>{await until(()=>js(`document.getElementById('translateButton').classList.contains('kx-translate-offer')`));assert.equal(await hint(),null,'the offer does not open by itself');await js(`document.getElementById('translateButton').click(),true`);return until(hint)};
 const page=()=>win.contentView.children.find(v=>v.webContents&&/127\.0\.0\.1/.test(v.webContents.getURL())).webContents;
 // Arabic: nothing to offer.
 await go('ar');await sleep(1800);assert.equal(await hint(),null,'no hint on an Arabic page');
 // French: the pack is offered with its size.
 await go('frlong');const offer=await offered();
 assert.match(offer,/الفرنسية/);assert.match(offer,/تنزيل وترجمة · \d+ ميجا/);assert.match(offer,/لا تسأل لهذا الموقع/);await shot('1-offer','#translateHint');
 let t0=Date.now();await js(`document.querySelector('[data-translate-hint="download"]').click(),true`);
 const progress=await until(async()=>{const h=await hint();return h&&/من \d+ ميجا/.test(h)&&/[1-9]\d* من/.test(h)&&h},60000);
 assert.match(progress,/إلغاء التنزيل/);await shot('2-downloading','#translateHint');
 // Done: the same hint shows the check and the language, with no cancel button, while the long page still translates.
 const done=await until(async()=>{const h=await hint();return h&&h.includes('اكتمل تنزيل الفرنسية')&&h},180000);const doneAt=Date.now();
 assert.doesNotMatch(done,/إلغاء التنزيل/);assert.match(done,/تُترجم الصفحة الآن/);
 assert.ok(await js(`document.getElementById('translateHint').classList.contains('kx-hint-is-done')`),'done look');
 await shot('3-done','#translateHint');
 await until(async()=>await hint()===null,4000);const closedAt=Date.now();
 assert.ok(closedAt-doneAt>=900,'the check stays about two seconds ('+(closedAt-doneAt)+' ms)');
 await until(async()=>{const t=await page().executeJavaScript('document.body.innerText');return /\p{Script=Arabic}/u.test(t.slice(-400))},120000);
 const text=await page().executeJavaScript('document.body.innerText');assert.match(text,/\p{Script=Arabic}/u,'the French page is in Arabic now');
 const downloadMs=Date.now()-t0;
 // English: built in, so "Translate".
 await go('en');const en=await offered();assert.match(en,/الإنجليزية/);assert.match(en,/ترجمة/);assert.doesNotMatch(en,/ميجا/);
 await js(`document.querySelector('[data-translate-hint="translate"]').click(),true`);
 await until(async()=>/\p{Script=Arabic}/u.test(await page().executeJavaScript('document.body.innerText')),30000);
 // French again: the pack is in, so only "Translate"; then "Don't ask for this site" keeps it away.
 await go('fr');const again=await offered();await shot('4-ready','#translateHint');assert.doesNotMatch(again,/ميجا/);
 await js(`document.querySelector('[data-translate-hint="never"]').click(),true`);await sleep(300);
 assert.deepEqual(await js(`window.kinan.translateHint().then(x=>x)`),null,'main offers nothing for that host now');
 await go('en');await sleep(1800);assert.equal(await hint(),null,'same host: no hint');assert.equal(await js(`document.getElementById('translateButton').classList.contains('kx-translate-offer')`),false,'same host: no mark');
 console.log('PASS translate hint: none on Arabic; French offers the pack with its size, shows progress, turns into the green check at once on a 600-paragraph page, closes by itself, and translates ('+downloadMs+' ms); English offers Translate and translates; a downloaded pack offers Translate; "Don\'t ask for this site" holds.');
 server.close();app.exit(0);
})().catch(e=>{console.error('FAIL',e);app.exit(1)});
