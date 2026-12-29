'use strict';
// Live check (owner 2026-12-11, changed 2026-12-12 with Sami's Chrome-like bar): inline-start (before the address
// text; the right in Arabic, the left in English) holds «معلومات الموقع» alone (the search lens only where there is
// no site); the site's own controls (separate account, site note, site styles) moved into it and are not in the bar.
// Inline-end (after the text), nearest the text first: blocked pop-ups, translate, «open in KINAN Editor» / open in the
// app, reader mode and its settings, coupons, saving a password, then the clipboard, «install as an app» and the
// bookmark star last at the outer edge. Checked with every bar icon shown ("busy") in both languages; the order
// comes from CSS (logical flex order), so it mirrors with the language. How many show at once: check:address-bar-layout.
// Screenshots: SHOTS=<dir> NAME=<before|after> also writes the bar, busy and quiet, per language.
// Run: npm run check:address-bar-sides   (KINAN_LANG=en for English)
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-address-sides-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
const LANG=process.env.KINAN_LANG==='en'?'en':'ar',SHOTS=process.env.SHOTS||'',NAME=process.env.NAME||'after';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:LANG}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=12000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL address bar sides: deadline');app.exit(1)},120000);
const START=['secure'],MOVED=['accountAdd','siteNoteButton','siteDarkButton'];
const END=['popupBlockedKey','translateButton','pdfOpenEditor','readerToggle','readerSettings','couponsButton','passwordKey','clipboardButton','siteAppButton','bookmark'];
const MEASURE=`(()=>{const input=document.getElementById('address').getBoundingClientRect(),rtl=document.documentElement.dir==='rtl',out={};
 for(const id of ${JSON.stringify([...START,...END,...MOVED])}){const el=document.getElementById(id);if(!el||getComputedStyle(el).display==='none'){out[id]=null;continue}
  const r=el.getBoundingClientRect(),c=r.left+r.width/2;
  out[id]={side:(rtl?c>input.right:c<input.left)?'start':(rtl?c<input.left:c>input.right)?'end':'inside',fromStart:rtl?-c:c,w:Math.round(r.width),h:Math.round(r.height)}}
 out.lens=getComputedStyle(document.querySelector('#addressForm .address-search')).display==='none'?null:'shown';
 return {rtl,out}})()`;
async function shot(file){if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});
 const r=await js(`(()=>{const b=document.getElementById('addressForm').getBoundingClientRect();return {x:Math.floor(b.left)-8,y:Math.floor(b.top)-6,width:Math.ceil(b.width)+16,height:Math.ceil(b.height)+12}})()`);
 const img=await win.webContents.capturePage(r);fs.writeFileSync(path.join(SHOTS,file),img.toPNG())}
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>new Response('<!doctype html><meta charset=utf-8><title>Article</title><article><h1>Title</h1><p>text</p></article>',{headers:{'content-type':'text/html; charset=utf-8'}}));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:800});await pause(300);
 await js('kinan.newTab("https://www.news-site.com/story");1');
 await until('page shown',async()=>!(await js(`document.getElementById('secure').hidden`)));await pause(900);
 await shot(`${NAME}-${LANG}-quiet.png`);
 // Busy: every icon the bar can show, shown at once (the order is the stylesheet's, not the page's).
 // A stylesheet, so a state update that re-renders the bar cannot hide them again mid-measure.
 await js(`(()=>{const s=document.createElement('style');s.id='kxSidesBusy';s.textContent=${JSON.stringify([...START,...END].map(id=>'#addressForm>#'+id).join(',')+'{display:grid!important;visibility:visible!important}')};document.head.append(s);return 1})()`);await pause(400);
 await shot(`${NAME}-${LANG}-busy.png`);
 const {out}=await js(MEASURE);
 console.log('INFO',LANG,JSON.stringify(Object.fromEntries(Object.entries(out).map(([k,v])=>[k,v&&v.side]))));
 const wrong=[];
 for(const id of START)if(!out[id]||out[id].side!=='start')wrong.push(id+' should be before the address (start): '+(out[id]&&out[id].side));
 for(const id of END)if(!out[id]||out[id].side!=='end')wrong.push(id+' should be after the address (end): '+(out[id]&&out[id].side));
 for(const id of MOVED)if(out[id])wrong.push(id+' moved into «معلومات الموقع», it should not be in the bar');
 if(out.lens)wrong.push('the search lens shows only where there is no site information');
 assert.deepEqual(wrong,[],'sides:\n'+wrong.join('\n'));
 // Site information alone at the start; at the end the priority order from the text out, the star last.
 const startOrder=START.slice(),endOrder=END.slice().sort((a,b)=>out[a].fromStart-out[b].fromStart);
 assert.deepEqual(endOrder,END,'the end of the field in priority order: '+endOrder.join(','));
 // One size and spacing on both sides (the address bar's own connection-button style).
 const sizes=new Set(Object.entries(out).filter(([k,v])=>v&&typeof v==='object'&&k!=='bookmark').map(([,v])=>v.w+'x'+v.h));
 assert.equal(sizes.size,1,'every icon the same size: '+[...sizes].join(' '));
 console.log('PASS address bar sides ('+LANG+'): site information alone at the start, site controls moved into it, page actions at the end by priority (star last), one size; start '+startOrder.join(' › ')+' | end '+endOrder.join(' › '));
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL address bar sides:',e&&e.message||e);clearTimeout(deadline);app.exit(1)}})();
