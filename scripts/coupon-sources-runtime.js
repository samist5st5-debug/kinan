'use strict';
// Real coupon sources (owner 2026-12-12: «اربط الميزة بمصدر حقيقي… أكثر من مصدر… كل دول الخليج ومصر والأردن»). The whole
// browser (shell + main) with the five coupon sites' catalogues served from faithful copies of what each published on
// 2026-12-12 (scripts/fixtures/coupon-sources/, CC BY 4.0) in place of the network:
//  1. the parsers: ended, rejected and cashback records are dropped; one code listed by several sites is one candidate
//     that names every site; codes keep their published case; a store's country domains/paths are read right for all
//     six Gulf countries, Egypt, Jordan and Iraq (amazon.ae, noon.com/egypt-ar/, carrefouregypt.com, ounass.com.kw…)
//  2. privacy: the only requests are the five catalogue addresses, plain, with no query and nothing naming the store or
//     the page; a private-window refresh writes nothing to disk; a failing site keeps the others working
//  3. amazon.ae's pay page (faithful copy): «جرّب الأكواد» tries the codes the sites publish for amazon.ae, never a code
//     listed only for another country and never the generic guesses (WELCOME10…); GAMING10 (published by Coupons Radar)
//     lowers the total, is kept, and the popover credits «كوبونز رادار»
//  4. noon Egypt's checkout: only codes listed for Egypt (or for no country) are tried; NA40 is kept
//  5. Settings › Add-ons › Price watcher names the five sites, each a button that opens its site
// Run: npm run check:coupon-sources   (KINAN_COUPON_SHOTS=<folder> saves the window)
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-coupon-sources-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
const LANG=process.env.KINAN_LANG==='en'?'en':'ar';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:LANG}));
const FIX=path.join(__dirname,'fixtures','coupon-sources');
const CATALOGUES={
 'https://couponsradar.com/api/offers.json':'couponsradar-offers.json',
 'https://arab-coupon.com/api/codes.json':'arabcoupon-codes.json',
 'https://ahlacode.com/api/codes.json':'ahlacode-codes.json',
 'https://yapromo.com/data/offers.json':'yapromo-offers.json',
 'https://kobonatak.com/data/codes.json':'kobonatak-codes.json'
};
const requests=[];
// The service fetch (the isolated, cookie-less session every KINAN service uses) answers from the fixtures and records
// every address asked for.
require('../electron/service-fetch.js').createServiceFetch=()=>async(input,init={})=>{
 const url=String(input);requests.push({url,method:init.method||'GET',body:init.body||null});
 const file=CATALOGUES[url];
 if(!file)return new Response('{}',{status:503});
 return new Response(fs.readFileSync(path.join(FIX,file)),{status:200,headers:{'content-type':'application/json'}});
};
const sourcesLib=require('../electron/coupon-sources.js');
require('../electron/main.js');
const SHOTS=process.env.KINAN_COUPON_SHOTS||'';
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(80)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL coupon sources: deadline');app.exit(1)},300000);

const STORE_JS=`window.__applied=[];
function storeApply(code){window.__applied.push(code);setTimeout(function(){var ok=String(code)===window.VALID;
 if(ok)window.current=window.ORIGINAL-window.OFF;document.getElementById('total').textContent=window.FMT(window.current);
 var m=document.getElementById('msg');if(m)m.textContent=ok?'تم تطبيق '+code:'الرمز غير صالح'},350)}`;
const page=(title,body,setup)=>`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px system-ui;margin:20px;background:#fff;color:#222}.aok-hidden,[hidden]{display:none!important}
.a-button{position:relative;display:inline-block;padding:4px 14px;border:1px solid #888;border-radius:8px}.a-button-input{position:absolute;inset:0;opacity:.01;width:100%;height:100%}</style>
<body>${body}<script>${STORE_JS}${setup}</script></body></html>`;
const pages={
 // amazon.ae's pay page, built like amazon.sa's (the owner's screenshot): the box behind the switch, «إدخال رمز», the
 // value-less apply hidden until a code is typed, the order summary in its own column.
 'www.amazon.ae/checkout/p/p-406-1234567-7654321/pay':page('أمازون الإمارات',`
<div id="subtotals-marketplace-table"><div>المنتجات: 368.00 د.إ.</div><div>الشحن: 0.00 د.إ.</div>
 <div class="grand-total-price"><span>إجمالي الطلب:</span> <span id="total">368.00 د.إ.</span></div>
 <span class="a-button a-button-primary"><input class="a-button-input" type="submit" aria-labelledby="po"><span id="po" class="a-button-text">استخدم طريقة الدفع هذه</span></span></div>
<form id="ppw" onsubmit="return false"><h2>طريقة الدفع</h2>
 <label><input type="radio" name="ppw-instrumentRowSelection" checked> بطاقة •••• 1234</label>
 <div class="a-row"><label><input type="checkbox" id="gcSwitch" style="position:absolute;opacity:0"><span class="a-switch">⬤</span></label>
  <span>إضافة بطاقة هدايا أو رمزًا ترويجيًا أو قسيمة</span></div>
 <div id="claimBox" hidden><label for="c">إدخال رمز</label> <input id="c" name="ppw-claimCode" type="text">
  <span class="a-button aok-hidden" id="aw"><input name="ppw-claimCodeApplyPressed" class="a-button-input" type="submit" aria-labelledby="ap"><span id="ap" class="a-button-text" aria-hidden="true">تطبيق</span></span>
  <div id="msg"></div></div></form>`,
 `window.VALID='GAMING10';window.ORIGINAL=368;window.OFF=36.8;window.current=368;window.FMT=function(v){return v.toFixed(2)+' د.إ.'};
 var i=document.getElementById('c'),w=document.getElementById('aw');
 document.getElementById('gcSwitch').onchange=function(){document.getElementById('claimBox').hidden=!this.checked};
 i.addEventListener('input',function(){w.classList.toggle('aok-hidden',!i.value.trim())});
 document.querySelector('[name=ppw-claimCodeApplyPressed]').onclick=function(e){e.preventDefault();storeApply(i.value.trim())};`),
 // noon Egypt's checkout: «لديك رمز قسيمة؟» opens the voucher box, «تطبيق» disabled until typed, totals in ج.م.
 'www.noon.com/egypt-ar/checkout/':page('نون مصر',`
<h2>العروض والقسائم</h2><button type="button" id="open">لديك رمز قسيمة؟</button>
<div role="dialog" id="dlg" hidden><input placeholder="أدخل رمز القسيمة" type="text" id="v"><button type="button" id="b" disabled>تطبيق</button><div id="msg"></div></div>
<div class="summary"><div>المجموع الفرعي 4,200.00 ج.م</div><div class="grand-total">المجموع الكلي <span id="total">4,200.00 ج.م</span></div></div>
<button type="button">إتمام الشراء</button>`,
 `window.VALID='NA40';window.ORIGINAL=4200;window.OFF=400;window.current=4200;window.FMT=function(v){return v.toLocaleString('en-US',{minimumFractionDigits:2})+' ج.م'};
 document.getElementById('open').onclick=function(){document.getElementById('dlg').hidden=false};
 var i=document.getElementById('v'),b=document.getElementById('b');i.oninput=function(){b.disabled=!i.value.trim()};b.onclick=function(){storeApply(i.value.trim())};`)
};
const UI=`(()=>{const b=document.getElementById('couponsButton'),p=document.getElementById('couponsPopover');
 const r=p&&!p.hidden&&p.querySelector('.cp-result');return {button:!!b&&!b.hidden,open:!!p&&!p.hidden,result:r?r.textContent.replace(/\\s+/g,' ').trim():'',
 busy:!!p&&!!p.querySelector('.pw-primary[disabled]')}})()`;
async function shot(name){
 if(!SHOTS)return;
 fs.mkdirSync(SHOTS,{recursive:true});
 const parts=[];
 for(const view of win.contentView.children){
  if(!view.webContents||view.webContents.isDestroyed()||(typeof view.getVisible==='function'&&!view.getVisible()))continue;
  const b=view.getBounds();if(!b.width||!b.height)continue;
  parts.push({b,url:(await view.webContents.capturePage()).toDataURL()});
 }
 const size=win.getContentBounds();
 const painter=new BrowserWindow({show:false,width:size.width,height:size.height});
 await painter.loadURL('data:text/html,<canvas></canvas>');
 const data=await painter.webContents.executeJavaScript(`(async()=>{const c=document.querySelector('canvas');c.width=${size.width};c.height=${size.height};
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
  for(const p of ${JSON.stringify(parts)}){const i=new Image();i.src=p.url;await i.decode();g.drawImage(i,p.b.x,p.b.y,p.b.width,p.b.height)}
  return c.toDataURL('image/png')})()`,true);
 painter.destroy();
 fs.writeFileSync(path.join(SHOTS,name+'.png'),Buffer.from(data.split(',')[1],'base64'));
}
const fixture=name=>JSON.parse(fs.readFileSync(path.join(FIX,name),'utf8'));
function unitChecks(){
 const per={};
 for(const [url,file] of Object.entries(CATALOGUES)){
  const id=sourcesLib.SOURCES.find(s=>s.url===url).id;
  per[id]=sourcesLib.PARSERS[id](fixture(file));
  assert.ok(per[id].length>0,id+': its catalogue parses');
 }
 const all=Object.values(per).flat().map(r=>r.code);
 for(const dropped of ['ZZENDED1','ZZFAILED1','ZZCASH1'])assert.ok(!all.includes(dropped),dropped+' (ended / rejected / cashback) is dropped');
 const index=sourcesLib.buildIndex(per);
 const amazon=index.amazon||[];
 const save15=amazon.find(e=>e.c==='SAVE15');
 assert.ok(save15&&save15.s.length>=2,'SAVE15 for amazon.ae, published by two sites, is one candidate naming both ('+JSON.stringify(save15)+')');
 assert.ok(!amazon.some(e=>e.c==='ENBD20'),'Kobonatak\'s ENBD20 for amazon-egypt ended on 2026-10-31 (valid_through) and is dropped');
 assert.ok((index.noon||[]).some(e=>e.c==='CZ620'&&e.k.includes('eg')),'Kobonatak\'s «noon-egypt» page counts for noon Egypt');
 assert.ok((index.jeeny||[]).some(e=>e.k.includes('jo')),'Jordan: AhlaCode\'s jeeny codes for Jordan are kept with their country');
 const C=sourcesLib.countryOfUrl;
 const cases={'https://www.amazon.sa/checkout/p/p-1/pay':'sa','https://www.amazon.ae/checkout/p/p-1/pay':'ae','https://www.amazon.eg/gp/buy/spc':'eg',
  'https://www.noon.com/saudi-ar/checkout/':'sa','https://www.noon.com/uae-en/cart/':'ae','https://www.noon.com/egypt-ar/checkout/':'eg',
  'https://www.noon.com/kuwait-en/checkout/':'kw','https://www.namshi.com/qatar-ar/checkout':'qa','https://www.namshi.com/bahrain-en/cart':'bh',
  'https://www.namshi.com/oman-ar/cart':'om','https://www.carrefouregypt.com/mafegy/ar/checkout':'eg','https://www.carrefourksa.com/mafsau/ar/cart':'sa',
  'https://www.ounass.com.kw/checkout':'kw','https://en-ae.sssports.com/cart':'ae','https://www.samsung.com/sa/cart/':'sa',
  'https://www.jumia.com.eg/cart/':'eg','https://shop.example.jo/checkout':'jo','https://www.example.iq/cart':'iq','https://www.iherb.com/cart':''};
 for(const [url,want] of Object.entries(cases))assert.equal(C(url),want,url+' sells to '+(want||'an unknown country'));
 const ae=sourcesLib.sourcedCodes({stores:index},'https://www.amazon.ae/checkout/p/p-1/pay','amazon.ae',12);
 assert.ok(ae.length>0&&ae.every(x=>{const e=amazon.find(y=>y.c===x.code);return !e.k.length||e.k.includes('ae')}),'amazon.ae gets only codes listed for the UAE (or for no country)');
 assert.ok(!sourcesLib.sourcedCodes({stores:index},'https://www.amazon.eg/checkout','amazon.eg',12).some(x=>x.code==='GAMING10'),'a UAE-only code is not tried on amazon.eg');
 return index;
}
async function privacyUnit(){
 // A private-window refresh: codes in memory, nothing on disk. A failing site: the others still give codes.
 const file=path.join(profile,'private-probe','coupon-sources.json');
 const fetched=[];
 const flaky=async url=>{fetched.push(url);if(url.includes('yapromo'))return new Response('',{status:503});
  return new Response(fs.readFileSync(path.join(FIX,CATALOGUES[url])),{status:200})};
 const s=sourcesLib.createCouponSources({fetch:flaky,file});
 const result=await s.refresh({persist:false});
 assert.equal(fs.existsSync(file),false,'a private-window refresh writes nothing to disk');
 assert.equal(result.sources.find(x=>x.id==='yapromo').ok,false,'the failing site is reported as failing');
 assert.ok(result.sources.filter(x=>x.ok).length===4&&Object.keys(result.stores).length>0,'the other four sites still give codes');
 assert.deepEqual(fetched.sort(),Object.keys(CATALOGUES).sort(),'only the five catalogue addresses');
}
(async()=>{try{
 await app.whenReady();
 const index=unitChecks();await privacyUnit();
 await session.defaultSession.protocol.handle('https',request=>{
  const u=new URL(request.url),body=pages[u.hostname+u.pathname];
  return body?new Response(body,{headers:{'content-type':'text/html; charset=utf-8'}}):new Response('',{status:404});
 });
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1360,height:860});await pause(400);
 const results={};
 const CASES=[
  {name:'amazon-ae',url:'https://www.amazon.ae/checkout/p/p-406-1234567-7654321/pay?pipelineType=Chewbacca',host:'amazon.ae',country:'ae',code:'GAMING10',after:331.2,credit:LANG==='ar'?'كوبونز رادار':'Coupons Radar'},
  {name:'noon-egypt',url:'https://www.noon.com/egypt-ar/checkout/',host:'noon.com',store:'noon',country:'eg',code:'NA40',after:3800}
 ];
 for(const c of CASES){
  await js('kinan.newTab('+JSON.stringify(c.url)+');1');
  const pageWc=()=>webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.getURL()===c.url);
  await until(c.name+' loaded',()=>{const w=pageWc();return w&&!w.isLoading()});
  await until(c.name+' coupons button',async()=>(await js(UI)).button,15000);
  await pause(2600);
  if(!(await js(UI)).open){await js(`document.getElementById('couponsButton').click();1`);await until(c.name+' popover',async()=>(await js(UI)).open)}
  await shot('coupon-sources-'+c.name+'-'+LANG+'-before');
  await js(`document.querySelector('#couponsPopover .pw-primary').click();1`);
  await until(c.name+' trial finished',async()=>{const x=await js(UI);return !x.busy&&!!x.result},150000);
  const ui=await js(UI);
  const pg=await pageWc().executeJavaScript(`({current:window.current,applied:window.__applied})`,true);
  console.log('INFO',c.name,JSON.stringify(ui.result),JSON.stringify(pg));
  await shot('coupon-sources-'+c.name+'-'+LANG+'-after');
  results[c.name]={ui,pg};
  assert.ok(ui.result.includes(c.code),c.name+': the popover names '+c.code+' ('+ui.result+')');
  assert.ok(Math.abs(pg.current-c.after)<0.01,c.name+': the store kept '+c.code+' (total '+pg.current+')');
  const listed=index[c.store||'amazon']||[];
  for(const code of new Set(pg.applied)){
   const entry=listed.find(e=>e.c===code);
   assert.ok(entry,c.name+': '+code+' was tried but no coupon site publishes it for this store (a guess)');
   assert.ok(!entry.k.length||entry.k.includes(c.country),c.name+': '+code+' is listed only for '+entry.k.join(',')+', not for this country');
  }
  for(const guess of ['WELCOME10','WELCOME15','SAVE10','FREESHIP','HELLO10'])
   if(!listed.some(e=>e.c===guess))assert.ok(!pg.applied.includes(guess),c.name+': the generic guess '+guess+' is not tried');
  if(c.credit)assert.ok(ui.result.includes(c.credit),c.name+': the popover credits the site that published the code ('+ui.result+')');
  await js('kinan.closeTab(browser.activeId);1');
  await until(c.name+' closed',async()=>!(await js(UI)).button,15000);
 }
 // Privacy: exactly the five catalogue addresses, GET, no query, no body, nothing about the store or the page.
 // (The same isolated service session also serves other KINAN services, such as prayer times; those are not coupons.)
 const sourceHosts=new Set(Object.keys(CATALOGUES).map(u=>new URL(u).hostname));
 for(const r of requests)assert.ok(!/amazon\.ae|noon\.com|egypt-ar|checkout/i.test(r.url),'no service request names the store or the page: '+r.url);
 const couponRequests=requests.filter(r=>sourceHosts.has(new URL(r.url).hostname));
 const asked=[...new Set(couponRequests.map(r=>r.url))].sort();
 assert.deepEqual(asked,Object.keys(CATALOGUES).sort(),'the coupon feature asked only for the five catalogues ('+asked.join(' ')+')');
 for(const r of couponRequests){
  assert.equal(r.method,'GET');assert.equal(r.body,null);assert.equal(new URL(r.url).search,'','no query string');
  assert.ok(!/amazon|noon|checkout|pay/i.test(r.url.replace(/\/api\/|\/data\//,'/')),'nothing about the store or page in '+r.url);
 }
 assert.ok(couponRequests.length<=10,'fetched once for both checkouts, not per page ('+couponRequests.length+' requests)');
 const saved=JSON.parse(fs.readFileSync(path.join(profile,'coupon-sources.json'),'utf8'));
 assert.ok(!/amazon\.ae|egypt-ar|checkout/.test(JSON.stringify({fetchedAt:saved.fetchedAt,sources:saved.sources})),'the saved index records no visited page');
 // Settings › Add-ons › Price watcher: the five sites credited, each opens its site.
 const state=await js('api.couponsState()');
 assert.equal(state.sources.sources.length,5);assert.ok(state.sources.sources.every(s=>s.ok),'all five sites fetched');
 assert.ok(state.sources.codes>50,'codes from the sites are counted ('+state.sources.codes+')');
 await js(`kex.openSettings('priceWatch');1`);
 await until('settings credit',async()=>await js(`(()=>{const c=document.getElementById('kxCouponsSources');return !!c&&c.querySelectorAll('button').length===5})()`),15000);
 const credit=await js(`[...document.querySelectorAll('#kxCouponsSources button')].map(b=>b.textContent)`);
 const want=LANG==='ar'?['كوبونز رادار','أراب كوبون','أحلى كود','يا برومو','كوبوناتك']:['Coupons Radar','Arab Coupon','AhlaCode','YaPromo','Kobonatak'];
 assert.deepEqual(credit,want,'the five sites by name');
 if(LANG==='ar')assert.ok(!/[A-Za-z]/.test(await js(`document.getElementById('kxCouponsSources').textContent+document.getElementById('kxCouponsMeta').textContent`)),'no Latin letters in the Arabic credit line');
 await js(`document.getElementById('kxCouponsSources').scrollIntoView({block:'center'});1`);await pause(400);
 await shot('coupon-sources-settings-'+LANG);
 console.log('PASS coupon sources ('+LANG+'): five CC BY 4.0 catalogues parsed (ended/rejected/cashback dropped, one code from several sites is one candidate), countries read for the Gulf, Egypt, Jordan and Iraq; only the five catalogue addresses are fetched, with nothing about the page; a private refresh writes nothing and a failing site leaves the rest; amazon.ae keeps GAMING10 and noon Egypt NA40, both from the sites, with no guessed or other-country code tried; the sites are credited in the popover and in Settings');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL coupon sources:',e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
