'use strict';
/* Media panel, images tab (owner 2026-12-12, screenshot of «وسائط الصفحة»): every picture the page shows gets a preview,
   and each row names its site readably.
   Real KINAN (electron/main.js, the real shell and panel), a real page served from local servers under made-up names:
   www.site-a.test (the page), photos.cdn.site-a.test (same site, needs the page's cookie and its Referer) and
   img.site-b.test (another site, hotlink check on the Referer). The page shows WebP (two «image.webp», as on the owner's
   page), AVIF, GIF, SVG (file and data:), ICO, 20×20 icons (PNG, WebP, ICO, SVG), a srcset picture, a <picture> WebP
   source, a lazy picture, a blob: picture and a data: PNG, plus one missing picture (404).
   Fails unless, in Arabic and in English:
   - every row of a picture the page itself shows has a preview whose centre is that picture's colour;
   - the missing picture's row shows the «could not load» placeholder (and only that row);
   - the site name on each row starts with its first letter in view (not cut from its start), without «www.», and the
     picture's size is fully in view; the full address of the site is in the row's tip.
   KINAN_SHOTS=<dir> KINAN_SHOTS_LABEL=before|after saves the panel in both languages. Run: npm run check:media-panel-images */
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-media-panel-images-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar',httpsFirst:false}));
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('host-resolver-rules','MAP www.site-a.test 127.0.0.1, MAP photos.cdn.site-a.test 127.0.0.1, MAP img.site-b.test 127.0.0.1');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const FIX=path.join(__dirname,'fixtures','media-panel'),file=name=>fs.readFileSync(path.join(FIX,name));
const TYPE={'.webp':'image/webp','.avif':'image/avif','.gif':'image/gif','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon','.svg':'image/svg+xml'};
const SVG=(w,h,fill)=>'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><rect width="'+w+'" height="'+h+'" fill="'+fill+'"/></svg>';
// Path on the page server -> [fixture or svg text, colour of the picture].
const A_FILES={'/uploads/image.webp':['photo.webp','#d81b60'],'/uploads/b/image.webp':['banner.webp','#1e88e5'],'/i/green.avif':['green.avif','#43a047'],
 '/i/anim.gif':['anim.gif','#8e24aa'],'/i/icon20.png':['icon20.png','#00897b'],'/i/icon20.webp':['icon20.webp','#fdd835'],'/i/icon20.ico':['icon20.ico','#f4511e'],
 '/i/logo.svg':[SVG(20,20,'#ff9800'),'#ff9800'],'/i/wide-1x.jpg':['wide-1x.jpg','#3949ab'],'/i/wide-2x.jpg':['wide-2x.jpg','#3949ab'],
 '/i/pic.webp':['photo.webp','#d81b60'],'/i/pic.png':['private.png','#6d4c41'],'/i/lazy.webp':['banner.webp','#1e88e5'],'/i/for-blob.webp':['icon20.webp','#fdd835']};
let PA=0;
function send(res,entry){const[name]=entry;const svg=name.startsWith('<svg');
 res.writeHead(200,{'Content-Type':svg?'image/svg+xml':TYPE[path.extname(name)],'Cache-Control':'no-store'});res.end(svg?name:file(name))}
const pageHtml=()=>`<!doctype html><meta charset="utf-8"><title>محادثة</title><body style="margin:0;font:14px sans-serif">
<img src="/uploads/image.webp"><img src="/uploads/b/image.webp"><img src="/i/green.avif"><img src="/i/anim.gif">
<img src="/i/icon20.png"><img src="/i/icon20.webp"><img src="/i/icon20.ico"><img src="/i/logo.svg">
<img src="data:image/svg+xml,${encodeURIComponent(SVG(20,20,'#e91e63'))}">
<img src="data:image/png;base64,${file('icon20.png').toString('base64')}">
<img src="/i/wide-1x.jpg" srcset="/i/wide-1x.jpg 1x, /i/wide-2x.jpg 2x" width="200">
<picture><source type="image/webp" srcset="/i/pic.webp"><img src="/i/pic.png" width="120"></picture>
<img src="http://photos.cdn.site-a.test:${PB}/protected/private.png">
<img src="http://img.site-b.test:${PB}/hot/photo.webp">
<img src="/i/missing.png" alt="">
<img id="blobbed">
<div style="height:4000px"></div><img loading="lazy" src="/i/lazy.webp">
<script>fetch('/i/for-blob.webp').then(r=>r.blob()).then(b=>{document.getElementById('blobbed').src=URL.createObjectURL(b)})</script>`;
let PB=0;
const pageServer=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/chat'){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Set-Cookie':'sess=ok; Domain=site-a.test; Path=/; SameSite=Lax'});return res.end(pageHtml())}
 if(A_FILES[u.pathname])return send(res,A_FILES[u.pathname]);
 res.writeHead(404,{'Content-Type':'text/plain'});res.end('missing');
});
// The other hosts: the same-site CDN wants the page's cookie and a Referer from the page's site; the other site wants a
// Referer from the page's site (hotlink protection). A request without them gets 403, as such servers answer.
const B_FILES={'/protected/private.png':['private.png','#6d4c41'],'/hot/photo.webp':['photo.webp','#d81b60']};
const cdnServer=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x'),host=String(req.headers.host||'').split(':')[0],ref=String(req.headers.referer||'');
 const fromPage=ref.startsWith('http://www.site-a.test:'+PA+'/');
 if(host==='photos.cdn.site-a.test'&&u.pathname==='/protected/private.png'&&fromPage&&/(?:^|;\s*)sess=ok/.test(String(req.headers.cookie||'')))return send(res,B_FILES[u.pathname]);
 if(host==='img.site-b.test'&&u.pathname==='/hot/photo.webp'&&fromPage)return send(res,B_FILES[u.pathname]);
 res.writeHead(403,{'Content-Type':'text/plain'});res.end('forbidden');
});
// The colour each row's preview must show, by the picture's address (null: the picture cannot load).
function expected(url){
 if(url.startsWith('data:image/svg'))return '#e91e63';
 if(url.startsWith('data:image/png'))return '#00897b';
 if(url.startsWith('blob:'))return '#fdd835';
 const u=new URL(url);
 if(u.port===String(PB))return B_FILES[u.pathname]?.[1];
 if(u.pathname==='/i/missing.png')return null;
 return A_FILES[u.pathname]?.[1];
}
const siteOf=url=>{if(!/^https?:/.test(url))return '';const h=new URL(url).hostname;return h.endsWith('site-b.test')?'site-b.test':'site-a.test'};
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=async code=>{const r=await win.webContents.executeJavaScript('Promise.resolve().then(()=>('+code+')).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))',true);
 if(!r.ok)throw Error(r.error);return r.value};
const pjs=async(wc,code)=>{const r=await wc.executeJavaScript('Promise.resolve().then(()=>('+code+')).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))',true);
 if(!r.ok)throw Error(r.error);return r.value};
async function until(label,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(100)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL media panel images: deadline');app.exit(1)},170000);
// Reads every row of the images tab: its address, the preview (state, centre colour, size), the meta line and where
// its parts are drawn (the first letter of the site name, the last letter of the size), and the row's tip.
const ROWS=`(()=>{const out=[];const list=document.querySelector('#mediaPanelPopover .mp-list');const clip=list.getBoundingClientRect();
 for(const item of document.querySelectorAll('#mediaPanelPopover .mp-item')){
  const title=item.querySelector('.mp-title'),meta=item.querySelector('.mp-meta'),thumb=item.querySelector('.mp-thumb'),img=thumb.querySelector('img');
  const url=title.dataset.url||title.getAttribute('title')||title.dataset.kTip||'';
  let colour='',natural=0;
  if(img&&img.getAttribute('src')&&img.complete&&img.naturalWidth){natural=img.naturalWidth;
   const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const g=c.getContext('2d');g.drawImage(img,0,0);
   const p=g.getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data;colour='#'+[p[0],p[1],p[2]].map(v=>v.toString(16).padStart(2,'0')).join('')}
  const failed=thumb.dataset.state==='failed';
  const failMark=thumb.querySelector('.mp-thumb-failed');
  const box=meta.getBoundingClientRect();
  // Every character of the meta line with whether it is drawn inside the line's box (the box clips the overflow).
  const chars=[];const walker=document.createTreeWalker(meta,NodeFilter.SHOW_TEXT);let n;
  while((n=walker.nextNode())){for(let i=0;i<n.data.length;i++){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+1);const q=r.getBoundingClientRect();
   let host=n.parentElement;let hidden=false;while(host&&host!==meta.parentElement){const hb=host.getBoundingClientRect();const cs=getComputedStyle(host);
    if(cs.overflow!=='visible'&&(q.left<hb.left-0.5||q.right>hb.right+0.5))hidden=true;host=host.parentElement}
   chars.push({c:n.data[i],in:!hidden&&q.width>0})}}
  out.push({url,state:thumb.dataset.state||'',failed,failTip:failMark?(failMark.dataset.kTip||''):'' ,failVisible:!!failMark&&getComputedStyle(failMark).display!=='none'&&failMark.getBoundingClientRect().width>0,
   colour,natural,meta:meta.textContent,chars,tip:meta.dataset.kTip||meta.closest('[data-k-tip]')?.dataset.kTip||'',dir:getComputedStyle(meta).direction});
 }return out})()`;
const near=(a,b)=>{const x=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));const p=x(a),q=x(b);return p.every((v,i)=>Math.abs(v-q[i])<=40)};
async function shot(name){
 const dir=process.env.KINAN_SHOTS;if(!dir)return;fs.mkdirSync(dir,{recursive:true});
 const r=await js(`(()=>{const b=document.getElementById('mediaPanelPopover').getBoundingClientRect();return{x:Math.floor(b.left),y:Math.floor(b.top),width:Math.ceil(b.width),height:Math.ceil(b.height)}})()`);
 const image=await win.webContents.capturePage(r);
 fs.writeFileSync(path.join(dir,'media-panel-'+(process.env.KINAN_SHOTS_LABEL||'after')+'-'+name+'.png'),image.toPNG());
}
async function checkLanguage(lang,pageUrl,problems){
 await js(`(setLanguage(${JSON.stringify(lang)}),1)`);await pause(500);
 await js('(closeMediaPanel(),openMediaPanel(),1)');
 await until('panel listed ('+lang+')',()=>js(`document.querySelectorAll('#mediaPanelPopover .mp-item').length>=15`));
 // Previews come a few at a time; wait until each row has either a preview or its placeholder, or 15 s.
 const settled=`(()=>[...document.querySelectorAll('#mediaPanelPopover .mp-thumb')].every(t=>t.dataset.state==='failed'||(t.querySelector('img')?.complete&&t.querySelector('img')?.naturalWidth>0)))()`;
 try{await until('previews settled ('+lang+')',()=>js(settled),20000)}catch{}
 // The list scrolls: bring each row into view so lazily drawn parts are drawn, then read them all.
 await js(`(document.querySelector('#mediaPanelPopover .mp-list').scrollTop=0,1)`);await pause(300);
 await shot(lang);
 const rows=await js(ROWS);
 await js(`(()=>{const l=document.querySelector('#mediaPanelPopover .mp-list');l.scrollTop=l.scrollHeight;return 1})()`);await pause(300);
 await shot(lang+'-end');
 const failedText=await js(`(()=>{try{return t('mediaPanelThumbFailed')}catch{return '(no text: mediaPanelThumbFailed)'}})()`);
 console.log('INFO '+lang+' rows '+rows.length);
 const seen=new Set();
 for(const row of rows){
  const want=expected(row.url),label=lang+' '+row.url.slice(0,70);
  seen.add(row.url.startsWith('blob:')?'blob':row.url);
  console.log('INFO',label,'state='+(row.state||'-'),'colour='+(row.colour||'-'),'want='+(want===null?'placeholder':want),'meta='+JSON.stringify(row.meta),'tip='+JSON.stringify(row.tip));
  if(want===undefined){problems.push(label+': not a picture of the fixture page');continue}
  if(want===null){
   if(!row.failed||!row.failVisible)problems.push(label+': a picture that cannot load must show the «could not load» placeholder');
   else if(row.failTip!==failedText)problems.push(label+': placeholder tip «'+row.failTip+'», want «'+failedText+'»');
   continue;
  }
  if(row.failed)problems.push(label+': shows the placeholder, but the page shows this picture');
  else if(!row.colour)problems.push(label+': no preview');
  else if(!near(row.colour,want))problems.push(label+': preview colour '+row.colour+', want '+want);
  // The site name: no «www.», its first letter in view; the size (last letters) in view; the full host in the tip.
  const site=siteOf(row.url);
  if(site){
   const text=row.chars.map(c=>c.c).join(''),at=text.indexOf(site);
   if(/www\./.test(text))problems.push(label+': the site name keeps «www.»: '+text);
   if(at<0)problems.push(label+': the row does not name its site «'+site+'»: '+text);
   else if(!row.chars[at].in)problems.push(label+': the site name is cut at its start (first letter out of view): '+text);
   if(!row.tip.includes(new URL(row.url).hostname))problems.push(label+': the tip does not carry the full address of the site');
  }
  const size=/(\d+×\d+)\s*$/.exec(row.chars.map(c=>c.c).join(''));
  if(size&&!row.chars.slice(-1)[0].in)problems.push(label+': the picture size is cut: '+row.meta);
 }
 for(const need of ['http://www.site-a.test:'+PA+'/uploads/image.webp','http://www.site-a.test:'+PA+'/i/icon20.webp','http://photos.cdn.site-a.test:'+PB+'/protected/private.png','blob'])
  if(!seen.has(need))problems.push(lang+': the panel does not list '+need);
}
(async()=>{try{
 await app.whenReady();
 await new Promise(r=>pageServer.listen(0,'127.0.0.1',r));await new Promise(r=>cdnServer.listen(0,'127.0.0.1',r));
 PA=pageServer.address().port;PB=cdnServer.address().port;
 const pageUrl='http://www.site-a.test:'+PA+'/chat';
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(300);
 await js('(kinan.newTab('+JSON.stringify(pageUrl)+'),1)');
 const page=()=>require('electron').webContents.getAllWebContents().find(w=>w.getURL()===pageUrl);
 await until('page loaded',()=>page()&&!page().isLoading(),20000);
 // The fixture is right: the page itself shows every picture but the missing one.
 await until('page pictures drawn',async()=>pjs(page(),`[...document.images].filter(i=>i.loading!=='lazy').every(i=>i.complete)&&!!document.getElementById('blobbed').currentSrc`));
 const shown=await pjs(page(),`[...document.images].filter(i=>i.loading!=='lazy').map(i=>({src:(i.currentSrc||i.src).slice(0,60),w:i.naturalWidth}))`);
 const broken=shown.filter(x=>!x.w).map(x=>x.src);
 assert.deepEqual(broken.map(s=>s.replace(/:\d+/,'')),['http://www.site-a.test/i/missing.png'],'the page shows every fixture picture but the missing one: '+JSON.stringify(shown));
 await pjs(page(),'(window.scrollTo(0,document.body.scrollHeight),1)');await pause(600);
 await pjs(page(),'(window.scrollTo(0,0),1)');
 const problems=[];
 await checkLanguage('ar',pageUrl,problems);
 await checkLanguage('en',pageUrl,problems);
 // The same reading serves QR decoding and «send to the editor»: a WebP at its own size comes back as a PNG.
 const full=await js(`api.mediaPanelImageData({url:'http://www.site-a.test:${PA}/uploads/image.webp'})`);
 if(!full?.ok||!/^data:image\/png;base64,/.test(full.dataUrl||'')||full.width!==393||full.height!==325)problems.push('full-size WebP for QR/editor: '+JSON.stringify({...full,dataUrl:String(full?.dataUrl||'').slice(0,30)}));
 const none=await js(`api.mediaPanelImageData({url:'http://www.site-a.test:${PA}/i/missing.png',thumb:true})`);
 if(none?.ok)problems.push('a missing picture must not answer a preview');
 if(problems.length){console.error('FAIL media panel images:\n - '+problems.join('\n - '));clearTimeout(deadline);app.exit(1);return}
 console.log('PASS media panel images (ar, en): WebP, AVIF, GIF, SVG, ICO, 20×20 icons, srcset, <picture>, lazy, blob:, data:, a same-site picture that needs the page\'s cookie and Referer, another site\'s hotlink-checked picture all show their preview; the missing picture shows the placeholder; each row names its site from its first letter, without «www.», with the size in view and the full address in the tip');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error("FAIL media panel images:",e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
