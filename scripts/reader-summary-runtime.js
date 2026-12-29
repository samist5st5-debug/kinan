'use strict';
// «أبرز الجمل» in reader mode, in a real Electron with KINAN's own main.js (owner 2026-12-11, item 16). An Arabic
// article on a local server is opened in a tab and reader mode is entered. Owner 2026-12-11 (mockup A + the chip of C):
// the reader settings (Aa) open on a full-width labelled «أبرز الجمل» button with its hint, the bottom row keeps only
// print and exit; and a chip «أبرز الجمل» above the article's title, seen without opening Aa, runs the same summary.
// Both are pressed with real clicks (never a button of its own in the address bar, item 4): the reader page's panel
// must show the title, the honest note and 1–5 sentences each found word for word in the article. The chip is clicked
// after the reader's theme is changed to dark, and must not move the page: same address, same history, same scroll.
// Then the English interface (KRS_LANG=en). Screenshots with SHOTS=<dir>. Not run on Windows.
// Run: npm run check:reader-summary (Linux: xvfb-run -a)
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const LANG=process.env.KRS_LANG==='en'?'en':'ar';
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-reader-summary-'));app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(error){last=error}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const SENT=['أعلنت وكالة الفضاء عن اكتشاف جديد يتعلق بكوكب المريخ بعد سنوات من البحث والتحليل الدقيق للبيانات القادمة من المركبات الفضائية.',
 'وأوضحت الوكالة أن المركبة الجوالة عثرت على آثار لمياه سائلة قديمة في منطقة لم تكن تخضع للدراسة من قبل.',
 'ويقول العلماء إن هذا الاكتشاف قد يغير فهمهم لتاريخ الكوكب الأحمر وإمكانية وجود حياة عليه في الماضي البعيد.',
 'وقد استغرق تحليل العينات أكثر من عامين، وشارك فيه باحثون من عدة دول حول العالم.',
 'وتخطط الوكالة لإرسال مهمة جديدة خلال السنوات المقبلة لجمع عينات إضافية من المنطقة نفسها.',
 'وقال مدير المهمة إن النتائج الأولية فاقت كل التوقعات، وإن الفريق يعمل الآن على تأكيدها بتجارب مستقلة.',
 'وتشير البيانات إلى أن المياه كانت تتدفق على سطح الكوكب قبل مليارات السنين، عندما كان مناخه أكثر دفئا.',
 'ويرى بعض الباحثين أن هذه النتائج تدعم فرضية وجود محيطات قديمة غطت مساحات واسعة من المريخ.',
 'أما الفريق الآخر فيرى أن الأدلة ما زالت غير حاسمة، وأن هناك حاجة إلى مزيد من القياسات المباشرة.',
 'وستنشر الدراسة كاملة في مجلة علمية محكمة خلال الأشهر المقبلة، بعد مراجعة الأقران.',
 'ويأمل العلماء أن يساعد هذا الاكتشاف في تحديد مواقع الهبوط للمهام البشرية المستقبلية إلى المريخ.',
 'وقد رحبت الأوساط العلمية بالنتائج، ووصفتها بأنها خطوة مهمة في استكشاف الكواكب.'];
const ARTICLE='<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>اكتشاف على المريخ</title><body><header><nav><a href="/">الرئيسية</a></nav></header><main><article><h1>اكتشاف على المريخ</h1>'+
 SENT.map((s,i)=>'<p>'+s+(i%3===2?' '+SENT[(i+4)%SENT.length]:'')+'</p>').join('')+'</article></main><footer>حقوق النشر</footer></body></html>';
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(ARTICLE)});
require('../electron/main.js');
let win;const js=code=>win.webContents.executeJavaScript(code,true);
const EXPECT={ar:{label:'أبرز الجمل',hint:'ملخّص سريع لأهم ما في المقال'},en:{label:'Key sentences',hint:"A quick summary of the article's key points"}}[LANG];
const squash=v=>String(v).replace(/\s+/g,' ').trim();
(async()=>{
 const deadline=setTimeout(()=>{console.error('FAIL reader summary: deadline');app.exit(1)},110000);
 await app.whenReady();await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/mars';
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,860);
 const steps=[];const ok=s=>{steps.push(s);console.log('  ok   '+s)};
 await js('kinan.newTab('+JSON.stringify(url)+').then(id=>kinan.activate(id))');
 const page=await until('article tab',()=>webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.getURL()===url),8000);
 await until('loaded',()=>!page.isLoading(),8000);
 await until('readerable',()=>js('(()=>{const t=browser.tabs.find(x=>x.id===browser.activeId);return !!(t&&t.readerable)})()'),8000);
 const inBar=()=>js('document.querySelectorAll("#addressForm #readerSummarize,#addressForm [data-reader-summary],#addressForm [data-icon=\\"summarize\\"]").length');
 if(await inBar())throw Error('the address bar has a summary button of its own');
 ok('the address bar has no summary button');
 await js('$("readerToggle").click(),1');
 await until('reader page',()=>/^data:text\/html/.test(page.getURL())&&!page.isLoading(),8000);
 await until('Aa shown',()=>js('!$("readerSettings").hidden'),8000);
 if(await inBar())throw Error('reader mode added a summary button to the address bar');
 ok('in reader mode the address bar still has no summary button');
 const zoom0=win.webContents.getZoomFactor()||1;
 const realClick=async p=>{for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:Math.round(p.x*zoom0),y:Math.round(p.y*zoom0),button:'left',clickCount:1});await pause(150)};
 const centreOf=sel=>js('(()=>{const b=document.querySelector('+JSON.stringify(sel)+');if(!b||b.hidden)return null;const r=b.getBoundingClientRect();return r.width>0?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()');
 const shoot=async name=>{if(!process.env.SHOTS)return;fs.mkdirSync(process.env.SHOTS,{recursive:true});const base=path.join(process.env.SHOTS,'reader-summary-'+LANG+'-'+name);
  const view=win.contentView.children.find(v=>v.webContents===page);const pop=await js('(()=>{const p=$("readerPopover");if(!p||p.hidden)return null;const r=p.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()');
  fs.writeFileSync(base+'-win.png',(await win.webContents.capturePage()).toPNG());fs.writeFileSync(base+'-page.png',(await page.capturePage()).toPNG());
  fs.writeFileSync(base+'.json',JSON.stringify({pop,zoom:zoom0,view:view?view.getBounds():null,size:win.getContentSize()}))};
 // The chip, in the reader page, before Aa is opened. Its colour is read against the page's own background.
 const chipLook=()=>page.executeJavaScript(`(()=>{const c=document.querySelector("[data-reader-summary-chip]");if(!c)return null;const r=c.getBoundingClientRect(),h=document.querySelector("h1.title").getBoundingClientRect();
  const probe=document.createElement("canvas").getContext("2d");const rgb=v=>{probe.fillStyle="#000";probe.fillStyle=v;probe.fillRect(0,0,1,1);return [...probe.getImageData(0,0,1,1).data].slice(0,3)};
  const lum=a=>{const f=x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4};return .2126*f(a[0])+.7152*f(a[1])+.0722*f(a[2])};
  const fg=rgb(getComputedStyle(c).color),bg=rgb(getComputedStyle(document.documentElement).backgroundColor),L=[lum(fg),lum(bg)].sort((a,b)=>b-a);
  return {text:c.textContent.trim(),icon:!!c.querySelector("svg.ki-summarize"),above:r.bottom<=h.top,visible:r.width>0&&r.height>0&&getComputedStyle(c).visibility!=="hidden",
   size:parseFloat(getComputedStyle(c).fontSize),contrast:Math.round((L[0]+.05)/(L[1]+.05)*100)/100,fg:fg.join(","),bg:bg.join(","),x:r.left+r.width/2,y:r.top+r.height/2}})()`,true);
 const chip=await until('the chip above the title',chipLook,5000);
 if(chip.text!==EXPECT.label||!chip.icon||!chip.above||!chip.visible||chip.size<11||chip.contrast<4.5)throw Error('the chip: labelled, the library icon, above the title, ≥11px, contrast ≥4.5: '+JSON.stringify(chip));
 ok('a chip «'+chip.text+'» sits above the title (contrast '+chip.contrast+' on the light page)');
 // Aa: the labelled button with its hint comes first, the bottom row is print and exit only.
 await realClick(await centreOf('#readerSettings'));
 await until('reader popover settled',()=>js('(()=>{const p=$("readerPopover");return !!p&&!p.hidden&&!p.getAnimations().some(a=>a.playState==="running")})()'),5000);
 const btn=await until('summary button in the reader settings',()=>js(`(()=>{const p=$("readerPopover");if(!p||p.hidden)return null;const b=p.querySelector("[data-reader-summary]");if(!b)return null;const r=b.getBoundingClientRect(),body=p.querySelector(".reader-settings");
  return r.width>0?{x:r.left+r.width/2,y:r.top+r.height/2,w:Math.round(r.width),bodyW:Math.round(body.clientWidth-parseFloat(getComputedStyle(body).paddingLeft)-parseFloat(getComputedStyle(body).paddingRight)),first:body.firstElementChild===b,lead:b.classList.contains("reader-summary-lead"),label:b.querySelector(".rs-label")?.textContent,aria:b.getAttribute("aria-label"),
   hint:b.querySelector("small")?.textContent,icon:!!b.querySelector("svg.ki-summarize"),pressed:b.getAttribute("aria-pressed"),hintPx:parseFloat(getComputedStyle(b.querySelector("small")).fontSize),
   row:[...p.querySelectorAll(".reader-actions button")].map(x=>x.hasAttribute("data-reader-print")?"print":x.hasAttribute("data-reader-exit")?"exit":"other")}:null})()`),8000);
 if(!btn.first||!btn.lead||!btn.icon||btn.label!==EXPECT.label||btn.aria!==EXPECT.label||btn.hint!==EXPECT.hint||btn.hintPx<11||btn.pressed!=='false'||btn.w<btn.bodyW-2)throw Error('the first control: full width, labelled, with its hint: '+JSON.stringify(btn));
 if(btn.row.join()!=='print,exit')throw Error('the bottom row keeps only print and exit: '+btn.row.join());
 ok('Aa opens on «'+btn.label+'» — «'+btn.hint+'», full width; the bottom row is '+btn.row.join(' + '));
 await shoot('light');
 for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:Math.round(btn.x*zoom0),y:Math.round(btn.y*zoom0),button:'left',clickCount:1});
 const summaryDone=()=>until('summary panel',()=>page.executeJavaScript('(()=>{const b=document.getElementById("reader-summary");if(!b||b.hidden||b.dataset.state!=="done")return null;return {title:b.querySelector(".rs-title").textContent,note:b.querySelector(".rs-note").textContent,items:[...b.querySelectorAll("li")].map(li=>li.textContent),top:Math.round(b.getBoundingClientRect().top)}})()',true),20000);
 const article=squash(SENT.join(' '));
 const checkPanel=panel=>{
  if(!(panel.items.length>=1&&panel.items.length<=5))throw Error('1 to 5 sentences: '+panel.items.length);
  for(const s of panel.items)if(!article.includes(squash(s).replace(/[.؟!]+$/,'')))throw Error('a sentence not in the article: '+s);
  if(!panel.title||!panel.note)throw Error('title and note: '+JSON.stringify(panel));
 };
 let panel=await summaryDone();checkPanel(panel);
 ok('the Aa button: '+panel.items.length+' sentences, each word for word from the article, under «'+panel.title+'» — «'+panel.note+'»');
 if(!(await js('$("readerPopover").hidden')))throw Error('the settings close when the action runs');
 await realClick(await centreOf('#readerSettings'));
 const after=await until('settings again',()=>js('(()=>{const b=$("readerPopover").hidden?null:$("readerPopover").querySelector("[data-reader-summary]");return b?{pressed:b.getAttribute("aria-pressed"),label:b.getAttribute("aria-label")}:null})()'),5000);
 if(after.pressed!=='false')throw Error('the action is released when done: '+JSON.stringify(after));
 ok('the action is released when the sentences are in');
 // The reader's colours change (paper, then dark, from Aa): the chip follows them and still works.
 await realClick(await centreOf('#readerPopover [data-reader-pref="theme"][data-reader-value="sepia"]'));
 await until('paper reader page',()=>page.executeJavaScript('getComputedStyle(document.documentElement).backgroundColor==="rgb(246, 239, 225)"',true),5000);
 const paper=await chipLook();
 if(!paper?.visible||paper.contrast<4.5||paper.fg===chip.fg)throw Error('the chip in the paper reader: '+JSON.stringify(paper));
 ok('on the paper look the chip follows it (contrast '+paper.contrast+')');
 await realClick(await centreOf('#readerPopover [data-reader-pref="theme"][data-reader-value="dark"]'));
 await until('dark reader page',()=>page.executeJavaScript('getComputedStyle(document.documentElement).backgroundColor==="rgb(23, 25, 29)"',true),5000);
 const dark=await chipLook();
 if(!dark?.visible||dark.contrast<4.5||dark.fg===chip.fg)throw Error('the chip in the dark reader: '+JSON.stringify(dark));
 ok('after the reader turns dark the chip follows it (contrast '+dark.contrast+')');
 if(process.env.SHOTS){await js('(()=>{setTheme("midnight");applyTheme();return 1})()');await pause(400);await js('closeReaderSettings(),1');await realClick(await centreOf('#readerSettings'));
  await until('Aa open (dark)',()=>js('!$("readerPopover").hidden'),5000);await pause(500);await js('document.activeElement&&document.activeElement.blur(),1');await shoot('dark')}
 await js('closeReaderSettings(),1');
 // A real click on the chip: the summary runs again, and the page does not move.
 await page.executeJavaScript('(()=>{const b=document.getElementById("reader-summary");b.hidden=true;delete b.dataset.state;b.querySelector(".rs-list").replaceChildren();return 1})()',true);
 const where=async()=>({url:page.getURL(),index:page.navigationHistory.getActiveIndex(),length:page.navigationHistory.length(),back:page.navigationHistory.canGoBack(),forward:page.navigationHistory.canGoForward(),
  scroll:await page.executeJavaScript('Math.round(scrollY)',true),tabs:await js('browser.tabs.length')});
 const before=await where();
 const pz=page.getZoomFactor()||1;
 page.sendInputEvent({type:'mouseMove',x:Math.round(dark.x*pz),y:Math.round(dark.y*pz)});await pause(60);
 for(const type of ['mouseDown','mouseUp'])page.sendInputEvent({type,x:Math.round(dark.x*pz),y:Math.round(dark.y*pz),button:'left',clickCount:1});
 panel=await summaryDone();checkPanel(panel);
 await pause(300);
 const now=await where();
 if(JSON.stringify(now)!==JSON.stringify(before))throw Error('the chip moved the page: '+JSON.stringify({before,now}));
 ok('a real click on the chip: '+panel.items.length+' sentences; same address, history ('+now.length+' entries, back '+now.back+') and scroll');
 await shoot('result');
 // A Ctrl+click on the chip opens no tab.
 page.sendInputEvent({type:'mouseMove',x:Math.round(dark.x*pz),y:Math.round(dark.y*pz)});
 for(const type of ['mouseDown','mouseUp'])page.sendInputEvent({type,x:Math.round(dark.x*pz),y:Math.round(dark.y*pz),button:'left',clickCount:1,modifiers:['control']});
 await pause(600);
 if((await js('browser.tabs.length'))!==before.tabs)throw Error('a Ctrl+click on the chip opened a tab');
 await until('summary settles',()=>page.executeJavaScript('document.getElementById("reader-summary").dataset.state==="done"',true),20000);
 ok('a Ctrl+click on the chip opens no tab');
 await js('$("readerToggle").click(),1');
 await until('left reader',()=>page.getURL()===url&&!page.isLoading(),8000);
 await until('Aa hidden again',()=>js('$("readerSettings").hidden'),5000);
 if(await inBar())throw Error('a summary button is left in the address bar');
 ok('leaving reader mode hides the reader settings, and with them the action');
 console.log('PASS reader summary ('+LANG+'): '+steps.length+' steps');
 clearTimeout(deadline);server.close();app.exit(0);
})().catch(error=>{console.error('FAIL reader summary:',error?.message||error);app.exit(1)});
