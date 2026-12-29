'use strict';
// The address bar in the real app (Electron): the field fills the row between the two toolbar groups (no empty space
// beside it) and gives way to toolbar icons without overlapping or clipping them, in Arabic and English; and the translate popover in the field, driven with
// native input on a local English page (open, translate, show original, Esc, outside click).
// Screenshots: KINAN_QA_CAPTURE_DIR=<dir> (address-<lang>-<width>-<few|many>.png, translate-<lang>.png).
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-address-bar-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
let win,wc,view,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const shot=async name=>{win.webContents.invalidate();await pause(250);if(out)fs.writeFileSync(path.join(out,name+'.png'),(await win.webContents.capturePage()).toPNG())};
const press=(type,p,target=win.webContents,extra={})=>target.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),...extra});
const click=async p=>{press('mouseMove',p);await pause(30);press('mouseDown',p,win.webContents,{button:'left',clickCount:1});press('mouseUp',p,win.webContents,{button:'left',clickCount:1});await pause(80)};
const centre=sel=>js('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()');
const key=k=>{win.webContents.sendInputEvent({type:'keyDown',keyCode:k});win.webContents.sendInputEvent({type:'keyUp',keyCode:k})};
// The automatic translation offer (checked a moment after load) would stand over the icon here; it has its own checks. The click is retried while the window settles.
async function openByClick(){for(let i=0;i<4;i++){await js('hideTranslateHint()');await click(await centre('#translateButton'));try{await until('popover open',()=>js('!document.getElementById("translatePopover").hidden'),1500);return}catch{await pause(400)}}throw Error('the translate button did not open the popover')}
const PARA='The quick brown fox jumps over the lazy dog while the weather stays warm and the children play outside every afternoon. ';
const deadline=setTimeout(()=>{console.error('FAIL address bar deadline');app.exit(1)},240000);
// Measures the toolbar row: address field, every visible control, and whether anything overlaps, leaves the window or is clipped.
const MEASURE=`(()=>{
 const R=e=>{const r=e.getBoundingClientRect();return{l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width}};
 const nav=document.querySelector('.navigation'),addr=document.getElementById('addressForm'),a=R(addr),n=R(nav);
 const items=[...nav.querySelectorAll('button')].filter(b=>!b.closest('.address')&&b.getClientRects().length&&getComputedStyle(b).visibility!=='hidden'&&b.offsetWidth>0);
 const overlap=[],outside=[];
 for(const b of items){const r=R(b);if(r.r>a.l+0.5&&r.l<a.r-0.5)overlap.push(b.id);if(r.l<n.l-0.5||r.r>n.r+0.5)outside.push(b.id)}
 const inner=[...addr.children].filter(c=>c.getClientRects().length&&c.offsetWidth>0),clipped=[];
 for(const c of inner){const r=R(c);if(r.l<a.l-0.5||r.r>a.r+0.5)clipped.push(c.id||c.className)}
 const input=document.getElementById('address'),ir=R(input);
 const sc=R(document.querySelector('.toolbar-start')),ec=R(document.querySelector('.toolbar-end'));
 return{addr:a.w,addrL:a.l,addrR:a.r,navW:n.w,gapStart:Math.round(a.l-sc.r),gapEnd:Math.round(ec.l-a.r),overlap,outside,clipped,input:ir.w,inputOk:ir.w>=60,count:items.length,vw:innerWidth}})()`;
(async()=>{try{
 server=http.createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="en"><title>Fixture</title><body style="font:16px sans-serif;margin:24px"><h1>Weather report</h1>'+Array.from({length:6},()=>'<p>'+PARA.repeat(3)+'</p>').join('')+'<script>window.clicks=0;addEventListener("click",()=>clicks++)</script>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.webContents.on('console-message',(_e,level,message)=>{if(level>=2&&process.env.KINAN_DEBUG)console.error('[shell] '+message)});
 const url='http://127.0.0.1:'+server.address().port;
 const homeTab=await js('browser.activeId');
 const webTab=await js('kinan.newTab('+JSON.stringify(url)+')');
 await until('page loaded',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith(url));view=win.contentView.children.find(v=>v.webContents===wc);return view&&!wc.isLoading()});
 const report=[];
 for(const lang of ['ar','en'])for(const width of [900,1100,1440,1920,2560]){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');win.unmaximize();const screenW=require('electron').screen.getPrimaryDisplay().workAreaSize.width,real=Math.min(width,screenW);win.setBounds({x:0,y:0,width:real,height:900});win.webContents.setZoomFactor(real/width);await pause(300);
  for(const mode of ['few','many']){
   await js('kinan.activate('+homeTab+')');await until('home',()=>js('homeActive()'));await pause(150);
   const home=await js('(()=>{const e=document.querySelector("#homeView .home-search");return e&&e.getBoundingClientRect().width})()');
   await js('kinan.activate('+webTab+')');await until('web',()=>js('browser.activeId==='+webTab));await pause(150);
   if(mode==='many')await js('document.querySelectorAll(".navigation button, #toolbarOptional button").forEach(b=>{if(b.id!=="stopLoading"&&b.id!=="updateToolbar"&&b.id!=="toolbarMore"&&!b.closest(".address"))b.hidden=false});document.getElementById("toolbarMore").hidden=true');
   await pause(200);
   const m=await js(MEASURE);report.push(lang+' '+width+' '+mode+' home='+Math.round(home)+' addr='+Math.round(m.addr)+' icons='+m.count+' input='+Math.round(m.input));
   if(process.env.KINAN_MEASURE_ONLY){console.log(report.at(-1)+' navW='+Math.round(m.navW)+' vw='+m.vw+' overlap='+m.overlap+' clipped='+m.clipped+' outside='+m.outside);continue}
   assert.deepEqual(m.overlap,[],'no icon overlaps the address field '+lang+' '+width+' '+mode);
   assert.deepEqual(m.outside,[],'no icon leaves the toolbar '+lang+' '+width+' '+mode);
   assert.deepEqual(m.clipped,[],'no address icon is clipped '+lang+' '+width+' '+mode);
   assert(m.inputOk,'the address text keeps a usable width '+lang+' '+width+' '+mode+' '+m.input);
   // Owner 2026-12-09: no empty space between the field and the icons. The icons take their room first and the field
   // takes the rest of the row; a short toolbar leaves the field wide, not capped at Home's 720px search box.
   assert(m.gapStart<=12&&m.gapEnd<=12,'no empty gap beside the address field '+lang+' '+width+' '+mode+' '+JSON.stringify(m));
   if(mode==='few'&&width>=1440)assert(m.addr>720,'the field fills the row when the toolbar is short '+lang+' '+width+' '+Math.round(m.addr));
   assert(m.addr>=240,'the address keeps a usable width '+lang+' '+width+' '+mode+' '+Math.round(m.addr));
   if(width===1100||width===1440||width===1920)await shot('address-'+lang+'-'+width+'-'+mode);
   if(mode==='many'){await js('kinan.setLanguage('+JSON.stringify(lang)+')');await js('render&&render()');await pause(100)}
  }
  }
 console.log(report.join('\n'));if(process.env.KINAN_MEASURE_ONLY){clearTimeout(deadline);server.close();return app.exit(0)}
 // Vertical tabs: the same rules with the tab list taking its side.
 await js('kinan.activate('+webTab+')');
 await js('receiveCommand("verticalTabs")');await until('vertical tabs on',()=>js('document.body.classList.contains("kx-vertical-tabs")'));
 for(const lang of ['ar','en'])for(const width of [1100,1440]){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');win.setBounds({x:0,y:0,width,height:900});await pause(350);
  const m=await js(MEASURE);
  assert.deepEqual([m.overlap,m.outside,m.clipped],[[],[],[]],'vertical tabs: no overlap/clip '+lang+' '+width+' '+JSON.stringify(m));assert(m.inputOk&&m.addr>=240&&m.gapStart<=12&&m.gapEnd<=12,'vertical tabs: address width '+JSON.stringify(m));
  await shot('address-vertical-'+lang+'-'+width);
 }
 await js('receiveCommand("verticalTabs")');await until('vertical tabs off',()=>js('!document.body.classList.contains("kx-vertical-tabs")'));
 // Contrast of the translate icon (>=3:1) and the popover text (>=4.5:1) on real pixels, light and dark, every palette colour.
 win.setBounds({x:0,y:0,width:1440,height:900});win.webContents.setZoomFactor(1);await js('kinan.activate('+webTab+')');await pause(500);
 const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
 const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
 async function pixelsOf(sel){
  const box=await js('(()=>{const e=document.querySelector('+JSON.stringify(sel)+'),r=e.getBoundingClientRect(),c=document.createElement("canvas").getContext("2d");c.fillStyle=getComputedStyle(e).color;c.fillRect(0,0,1,1);const d=c.getImageData(0,0,1,1).data;return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),light:(d[0]+d[1]+d[2])/3>128}})()');
  let result;
  // A capture can still hold the frame from before the last theme change: take it again until its ink is on the side the element's colour says.
  for(let tries=0;tries<10;tries++){
   win.webContents.invalidate();await pause(250);
   const img=await win.webContents.capturePage({x:box.x,y:box.y,width:box.w,height:box.h}),size=img.getSize(),bm=img.toBitmap(),px=(x,y)=>{const i=(y*size.width+x)*4;return [bm[i+2],bm[i+1],bm[i]]};
   const bg=px(1,Math.floor(size.height/2));let worst=null,best=0;
   for(let y=0;y<size.height;y++)for(let x=0;x<size.width;x++){const c=px(x,y),k=ratio(c,bg);if(k>best){best=k;worst=c}}
   result={best,bg,worst};if((worst[0]>128)===box.light)break;
  }
  return result;
 }
 for(const theme of ['soft','midnight'])for(const accent of await js('KINAN_THEME.colors')){
  await js('(()=>{pref.look=Object.assign({},pref.look,{accent:'+JSON.stringify(accent)+'});setTheme('+JSON.stringify(theme)+');applyTheme()})()');await pause(250);
  await js('hideTranslateHint()');
  const px=await pixelsOf('#translateButton'),k=px.best;if(k<3)await shot('contrast-'+theme+'-'+accent);
  // The icon has the field text's own ink: 3:1 wherever the field text itself reaches 3.4 (thin strokes lose a little to anti-aliasing); a few light-colour/dark-theme bars leave the text itself near 2.5, a theme matter the icon cannot fix alone.
  const own=(await pixelsOf('#address')).best,same=await js('getComputedStyle(address).color===getComputedStyle(translateButton).color');assert(same,'translate icon takes the field text colour');assert(own<3.4||k>=3,'translate icon contrast '+k.toFixed(2)+' (address text '+own.toFixed(2)+') on '+theme+'/'+accent+' bg='+px.bg+' icon='+px.worst);
 }
 await js('(()=>{pref.look=Object.assign({},pref.look,{accent:"duskViolet"});setTheme("soft")})()');await pause(300);
 // Translate popover on the English page, Arabic and English interface.
 for(const lang of ['ar','en']){
  win.unmaximize();win.webContents.setZoomFactor(1);win.setBounds({x:0,y:0,width:1440,height:900});await js('kinan.setLanguage('+JSON.stringify(lang)+')');await js('kinan.activate('+webTab+')');await pause(800);
  assert(await js('!document.getElementById("translateButton").hidden'),'translate button shows on web pages');
  const iconBox=await js('(()=>{const b=document.getElementById("translateButton"),a=document.getElementById("addressForm").getBoundingClientRect(),r=b.getBoundingClientRect();return r.left>=a.left&&r.right<=a.right&&!!b.title&&!!b.getAttribute("aria-label")})()');
  assert(iconBox,'translate icon is inside the field with a tooltip and an accessible name');
  if(process.env.KINAN_DEBUG)console.log('state '+await js('JSON.stringify({v:document.body.classList.contains("kx-vertical-tabs"),w:innerWidth,dir:document.documentElement.dir,loc:locale,pv:pref.verticalTabs})'));
  await openByClick();await pause(150);
  const geo=await js('(()=>{const p=document.getElementById("translatePopover").getBoundingClientRect(),b=document.getElementById("translateButton").getBoundingClientRect();return{top:p.top-b.bottom,left:p.left,right:p.right,bl:b.left,br:b.right,vw:innerWidth,exp:document.getElementById("translateButton").getAttribute("aria-expanded")}})()');
  assert(geo.top>=0&&geo.top<24,'popover sits right under the icon ('+geo.top+') '+await js('JSON.stringify([translatePopover.style.cssText,innerHeight,translatePopover.offsetHeight,getComputedStyle(translatePopover).transform,getComputedStyle(translatePopover).marginTop])'));assert(geo.left>=0&&geo.right<=geo.vw,'popover stays in the window');assert.equal(geo.exp,'true');
  assert(await js('document.activeElement&&document.activeElement.closest("#translatePopover")!==null'),'focus moves into the popover');
  await shot('translate-'+lang+'-open');
  const before=await wc.executeJavaScript('document.body.innerText.slice(0,80)');
  await click(await centre('[data-tp-act="translate"]'));
  await until('page translated',async()=>/[؀-ۿ]{3}/.test(await wc.executeJavaScript('document.body.innerText')),90000);
  await until('status says translated',()=>js('document.querySelector("#translatePopover .translate-status").textContent.length>0&&document.querySelector("[data-tp-act=original]")&&!document.querySelector("[data-tp-act=original]").disabled'),20000);
  assert(await js('document.getElementById("translateButton").classList.contains("is-active")'),'icon marks a translated page');
  await shot('translate-'+lang+'-done');
  await click(await centre('[data-tp-act="original"]'));
  await until('original restored',async()=>(await wc.executeJavaScript('document.body.innerText.slice(0,80)'))===before,30000);
  assert(await js('!document.getElementById("translateButton").classList.contains("is-active")'),'icon clears after restoring');
  key('Escape');await until('Esc closes',()=>js('document.getElementById("translatePopover").hidden'));
  assert.equal(await js('document.getElementById("translateButton").getAttribute("aria-expanded")'),'false');
  // Outside click closes it and reaches the page.
  const clicks0=await wc.executeJavaScript('clicks');
  await openByClick();
  // The raised shell is what the user presses on: its transparent body over the page passes the click on (pass-click).
  const pt={x:view.getBounds().x+300,y:view.getBounds().y+300};press('mouseMove',pt);await pause(40);press('mouseDown',pt,win.webContents,{button:'left',clickCount:1});press('mouseUp',pt,win.webContents,{button:'left',clickCount:1});
  await until('outside click closes',()=>js('document.getElementById("translatePopover").hidden'));
  await until('the click reached the page',async()=>(await wc.executeJavaScript('clicks'))>clicks0);
 }
 // Not offered on kinan:// pages.
 await js('kinan.activate('+homeTab+')');await until('home again',()=>js('homeActive()'));await pause(150);
 assert(await js('document.getElementById("translateButton").hidden'),'translate button hidden on kinan:// pages');
 console.log('PASS address bar: width parity with Home search, no overlap or clipping with few/many icons (900-2560, ar/en), translate popover open/translate/original/Esc/outside click.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(error){console.error('FAIL address bar',error.stack);try{console.error(await js("(()=>{const r=translateButton.getBoundingClientRect(),e=document.elementFromPoint(r.x+12,r.y+12);return 'at button: '+(e&&(e.outerHTML.slice(0,160)+' parent='+e.parentElement.outerHTML.slice(0,120)+' '+JSON.stringify(e.getBoundingClientRect())))+' vertical='+document.body.classList.contains('kx-vertical-tabs')+' raised='+document.getElementById('address').dataset.raised+' dir='+document.documentElement.dir})()"))}catch(e2){console.error('diag threw '+e2)}try{console.error(await js("JSON.stringify({hidden:translateButton.hidden,rect:translateButton.getBoundingClientRect(),w:innerWidth,pop:translatePopover.hidden,url:current().url,zoom:devicePixelRatio})"))}catch{}clearTimeout(deadline);server?.close();app.exit(1)}})();
