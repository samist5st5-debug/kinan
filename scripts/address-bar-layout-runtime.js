'use strict';
// Live check (owner 2026-12-12, Sami's address bar like Chrome): the address field shows only what is temporary, the
// site's own controls live in «معلومات الموقع» (the first button in the field), and the address text keeps its room.
//  - Start of the field: «معلومات الموقع» alone. End of the field: temporary states by priority (blocked pop-ups,
//    translate, open in the app / in KINAN Editor, reader mode and its «Aa» while reading, coupons, saving a password),
//    then the clipboard, «install as an app» and the bookmark star last — each only when it was offered before.
//  - Folding by room, as in Chrome (Sami 2026-12-12, replaces the fixed 1200px line): the temporary icons show in
//    priority order while the address text keeps at least AB_MIN_TEXT (200px); the lowest priority moves into
//    «معلومات الموقع» first. At most 9 icons. Site info, the clipboard, «install as an app» and the star never move —
//    the clipboard shows in every normal window however narrow the field (Sami 2026-12-12).
//  - The address text: >=150px in the worst case at 1100px with vertical tabs, >=200px on a normal page there.
//  - A field resized a pixel at a time folds and unfolds monotonically (no icon flips in and out), and a layout does
//    not trigger itself again.
//  - Every control that moved works from the window: it opens the same panel or does the same thing.
//  - A narrow row (review fix 2026-12-12: 500, 620 and 800 with vertical tabs): no toolbar button overlaps another or
//    the field, nothing leaves the row or the field; install, the clipboard and then the star fold into «معلومات الموقع»
//    only for want of room, the star last (it stays at 620 and 800); site info always shows. 500 is under the window
//    minimum (560) and set on purpose.
// The worst case is every icon offered at once (set on the buttons and laid out in the same task, so no state push can
// undo it between setting and measuring). Works on the code before the change too (KINAN_MEASURE_ONLY=1, numbers only).
// Screenshots: SHOTS=<dir> NAME=<before|after>. Run: npm run check:address-bar-layout
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-address-layout-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
const SHOTS=process.env.SHOTS||'',NAME=process.env.NAME||'after',ONLY=!!process.env.KINAN_MEASURE_ONLY;
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL address bar layout: deadline');app.exit(1)},300000);
// Offered on a normal article page (the reference's «8 icons»): the lock, a separate account, the site note, site
// styles, install as an app, the clipboard and the star (and, before the change, the reader's reserved slot).
const NORMAL=['secure','accountAdd','siteNoteButton','siteDarkButton','siteAppButton','clipboardButton','bookmark'];
// Everything the field can hold at once (the reference's «13 icons + the lens»): a PDF tab has no reader, so «open in
// KINAN Editor» stands in for the site app's «open in the app» (one slot, the same priority).
const WORST=[...NORMAL,'popupBlockedKey','translateButton','readerToggle','readerSettings','couponsButton','passwordKey'];
const PRIORITY=['popupBlockedKey','translateButton','pdfOpenEditor','readerToggle','readerSettings','couponsButton','passwordKey'];
const MIN_TEXT=200,HYST=12; // AB_MIN_TEXT and AB_HYSTERESIS in app-panels.js
const ALL=['secure','popupBlockedKey','accountAdd','siteNoteButton','readerToggle','readerSettings','translateButton','siteAppButton','pdfOpenEditor','siteDarkButton','couponsButton','passwordKey','clipboardButton','bookmark'];
// Sets the offered buttons, lays the field out (the new code's own function when it is there) and measures, in one task.
const STATE=(ids,extra='')=>`(()=>{const ids=${JSON.stringify(ids)};
 for(const id of ${JSON.stringify(ALL)}){const b=document.getElementById(id);if(!b)continue;b.hidden=!ids.includes(id);b.classList.remove('is-idle-slot');b.disabled=false}
 const app=document.getElementById('siteAppButton');if(app){app.dataset.siteApp='install';app.setAttribute('aria-label','تثبيت الموقع كتطبيق')}
 ${extra}
 // Before the change a web page kept an empty slot for the reader button (is-idle-slot): keep it, as the bar was.
 if(typeof layoutAddressIcons!=='function'&&!ids.includes('readerToggle')){const r=document.getElementById('readerToggle');if(r){r.hidden=false;r.classList.add('is-idle-slot')}}
 if(typeof layoutAddressIcons==='function')layoutAddressIcons();
 return ${MEASURE}})()`;
const MEASURE=`(()=>{const form=document.getElementById('addressForm'),input=document.getElementById('address');
 const vis=e=>e&&!e.hidden&&e.getClientRects().length&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden'&&e.offsetWidth>0;
 const kids=[...form.children].filter(e=>e!==input&&vis(e)),f=form.getBoundingClientRect(),ir=input.getBoundingClientRect();
 const rects=kids.map(e=>({id:e.id||e.className,r:e.getBoundingClientRect()})).sort((a,b)=>a.r.left-b.r.left);
 const touching=[];for(let i=1;i<rects.length;i++)if(rects[i].r.left-rects[i-1].r.right<2)touching.push(rects[i-1].id+'|'+rects[i].id);
 const clipped=rects.filter(x=>x.r.left<f.left-.5||x.r.right>f.right+.5).map(x=>x.id);
 const overInput=rects.filter(x=>x.r.right>ir.left+.5&&x.r.left<ir.right-.5).map(x=>x.id);
 const rtl=document.documentElement.dir==='rtl',side=x=>{const c=x.r.left+x.r.width/2;return (rtl?c>ir.right:c<ir.left)?'start':'end'};
 const start=rects.filter(x=>side(x)==='start').map(x=>x.id),end=rects.filter(x=>side(x)==='end').map(x=>x.id);
 if(rtl)end.reverse();else start.reverse();
 const cx=id=>{const e=document.getElementById(id);if(!vis(e))return NaN;const r=e.getBoundingClientRect();return r.left+r.width/2};
 // The whole toolbar row (review fix 2026-12-12): no toolbar button overlaps another or the field, and the field stays
 // inside its own slot (a 620px window with vertical tabs drew the menu-side buttons over the field).
 const row=document.querySelector('#browserChrome .navigation'),rowBoxes=[...row.querySelectorAll('.toolbar-cluster>button,.toolbar-cluster>.toolbar-cluster>button')].filter(e=>vis(e)&&e.offsetWidth>8).map(e=>({id:e.id,r:e.getBoundingClientRect()})).concat([{id:'addressForm',r:f}]);
 const rowOverlap=[];for(let i=0;i<rowBoxes.length;i++)for(let j=i+1;j<rowBoxes.length;j++){const a=rowBoxes[i].r,b=rowBoxes[j].r;if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5)rowOverlap.push(rowBoxes[i].id+'|'+rowBoxes[j].id)}
 const nr=row.getBoundingClientRect(),rowOut=rowBoxes.filter(x=>x.r.left<nr.left-.5||x.r.right>nr.right+.5).map(x=>x.id);
 return {rowOverlap,rowOut,step:Math.abs(cx('bookmark')-cx('siteAppButton')),field:Math.round(f.width),input:Math.round(ir.width),icons:kids.length,ids:kids.map(e=>e.id||e.className),start,end,touching,clipped,overInput,vw:innerWidth,
  folded:[...form.querySelectorAll('.ab-folded')].map(e=>e.id)}})()`;
const report=[];
async function setWidth(width,vertical,height=820){
 const on=await js('document.body.classList.contains("kx-vertical-tabs")');
 if(on!==vertical){await js('receiveCommand("verticalTabs")');await until('vertical tabs '+vertical,async()=>(await js('document.body.classList.contains("kx-vertical-tabs")'))===vertical)}
 // The window's own minimum is 560px (WINDOW_MIN); 500 is below it on purpose: the field must still degrade cleanly.
 win.setMinimumSize(Math.min(400,width),300);win.unmaximize();win.setBounds({x:0,y:0,width,height});await until('width '+width,async()=>(await js('innerWidth'))===width);await pause(450);
}
async function shotRow(file){if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});
 win.webContents.invalidate();await pause(260);
 const r=await js(`(()=>{const n=document.querySelector('.navigation').getBoundingClientRect(),v=document.getElementById('verticalTabs'),vt=document.body.classList.contains('kx-vertical-tabs')&&v?v.getBoundingClientRect():null;
  const top=Math.max(0,Math.floor(Math.min(n.top,vt?vt.top:n.top))-4),bottom=Math.ceil(vt?Math.min(innerHeight,n.bottom+150):n.bottom+6);return {x:0,y:top,width:innerWidth,height:bottom-top}})()`);
 fs.writeFileSync(path.join(SHOTS,file),(await win.webContents.capturePage(r)).toPNG())}
async function shotField(file){if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});win.webContents.invalidate();await pause(260);
 const r=await js(`(()=>{const b=document.getElementById('addressForm').getBoundingClientRect();return {x:Math.floor(b.left)-8,y:Math.floor(b.top)-6,width:Math.ceil(b.width)+16,height:Math.ceil(b.height)+12}})()`);
 fs.writeFileSync(path.join(SHOTS,file),(await win.webContents.capturePage(r)).toPNG())}
async function shotPanel(file,sel){if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});win.webContents.invalidate();await pause(400);
 const r=await js(`(()=>{const p=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(),f=document.getElementById('addressForm').getBoundingClientRect();
  const x=Math.max(0,Math.floor(Math.min(p.left,f.right-460))-12),right=Math.min(innerWidth,Math.ceil(Math.max(p.right,f.right))+12),y=Math.max(0,Math.floor(f.top)-8);return {x,y,width:right-x,height:Math.min(innerHeight-y,Math.ceil(p.bottom)-y+14)}})()`);
 fs.writeFileSync(path.join(SHOTS,file),(await win.webContents.capturePage(r)).toPNG())}
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>new Response('<!doctype html><html lang="ar" dir="rtl"><meta charset=utf-8><title>الصفحة الرئيسية</title><body style="font:16px sans-serif;margin:24px"><article><h1>ويكيبيديا</h1><p>'+'نص المقالة. '.repeat(80)+'</p></article><script>window.clicks=0;addEventListener("click",()=>clicks++)</script>',{headers:{'content-type':'text/html; charset=utf-8'}}));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 const pageUrl='https://ar.wikipedia.org/wiki/الصفحة_الرئيسية';
 await js('kinan.newTab('+JSON.stringify(pageUrl)+')');
 await until('page shown',async()=>!(await js(`document.getElementById('secure').hidden`)));await pause(1200);
 const isNew=await js('typeof layoutAddressIcons==="function"');
 // Reader mode on a real readable page (Sami 2026-12-12: as before, whenever there is room): the article check itself
 // offers it, nothing set by hand, and it stays in the bar at 1366 and 1920; it folds only where the text would drop
 // under 200px (1100 with vertical tabs), and then it is in «معلومات الموقع».
 if(isNew&&!ONLY){
  await setWidth(1366,false);
  await until('the article check offers reader mode',()=>js(`(()=>{const b=document.getElementById('readerToggle');return !b.hidden&&!b.classList.contains('is-idle-slot')})()`),20000);
  for(const [width,vertical] of [[1366,false],[1920,false],[1366,true],[1100,false],[1100,true]]){
   await setWidth(width,vertical);
   const r=await js(`(()=>{const b=document.getElementById('readerToggle'),i=document.getElementById('address').getBoundingClientRect();return {offered:!b.hidden,folded:b.classList.contains('ab-folded'),shown:b.getClientRects().length>0,input:Math.round(i.width)}})()`);
   assert(r.offered,'reader mode offered on the article '+width);
   if(r.folded)assert(r.input-32<MIN_TEXT+HYST,'reader mode folds only for want of room '+width+(vertical?' vtabs ':' ')+JSON.stringify(r));
   else assert(r.shown&&r.input>=MIN_TEXT,'reader mode shows in the bar with room for the text '+width+JSON.stringify(r));
   if(width>=1366&&!vertical)assert(!r.folded,'reader mode in the bar at '+width);
   console.log(`INFO reader mode on the article at ${width}${vertical?' vtabs':''}: ${r.folded?'in «معلومات الموقع»':'in the bar'}, text ${r.input}px`);
  }
 }
 for(const theme of ['soft','midnight']){
  await js(`(()=>{setTheme(${JSON.stringify(theme)});applyTheme&&applyTheme();return 1})()`);await pause(300);
  for(const [width,vertical] of [[500,true],[620,true],[800,true],[1100,true],[1100,false],[1366,false],[1366,true],[1920,false],[1920,true]]){
   await setWidth(width,vertical);
   for(const mode of ['normal','worst']){
    const ids=mode==='normal'?NORMAL:WORST;
    let m=await js(STATE(ids));await pause(120);m=await js(STATE(ids));
    const tag=`${theme==='soft'?'light':'dark'} ${width}${vertical?' vtabs':''} ${mode}`;
    if(theme==='soft')report.push(`${tag}: input=${m.input}px icons=${m.icons} field=${m.field}px touching=[${m.touching}] clipped=[${m.clipped}] over=[${m.overInput}] start=[${m.start}] end=[${m.end}]${m.folded.length?' folded=['+m.folded+']':''}`);
    if(SHOTS&&(width<=800&&vertical&&mode==='normal'||width===1100&&vertical||width===1366&&!vertical||width===1920&&!vertical)){
     await js(STATE(ids));await shotRow(`${NAME}-${theme==='soft'?'light':'dark'}-${width}${vertical?'-vtabs':''}-${mode}.png`);
     await js(STATE(ids));await shotField(`${NAME}-${theme==='soft'?'light':'dark'}-field-${width}${vertical?'-vtabs':''}-${mode}.png`);
    }
    if(ONLY||!isNew)continue;
    assert.deepEqual(m.rowOverlap,[],'no toolbar button overlaps another or the address field '+tag+' '+JSON.stringify(m));
    assert.deepEqual(m.rowOut,[],'nothing leaves the toolbar row '+tag);
    assert.deepEqual(m.touching,[],'icons do not touch each other '+tag+' '+JSON.stringify(m));
    assert.deepEqual(m.clipped,[],'no icon leaves the field '+tag);
    assert.deepEqual(m.overInput,[],'no icon over the address text '+tag);
    assert(m.icons<=9,'at most 9 icons '+tag+' '+m.icons);
    if(m.field>=40)assert.deepEqual(m.start,['secure'],'«معلومات الموقع» alone at the start of the field '+tag+' '+JSON.stringify(m.start));
    if(width<1100){
     // A field too short for its fixed icons (500, 620 and 800 with vertical tabs): site info stays, and what shows of
     // install, the clipboard and the star keeps that order with the star last; the rest is in «معلومات الموقع».
     const fixedShown=m.end.filter(id=>['clipboardButton','siteAppButton','bookmark'].includes(id));
     assert.deepEqual(m.end.slice(-fixedShown.length||m.end.length),fixedShown,'the fixed icons end the field '+tag+' '+JSON.stringify(m.end));
     assert.deepEqual(['clipboardButton','siteAppButton','bookmark'].filter(id=>fixedShown.includes(id)),fixedShown,'their order '+tag);
     if(fixedShown.length)assert(fixedShown.at(-1)==='bookmark','the star is the last fixed icon to fold '+tag+' '+JSON.stringify(fixedShown));
     if(fixedShown.length<3)assert(m.input-28<102,'a fixed icon folds only for want of room '+tag+' input='+m.input);
     if(width>=620)assert(fixedShown.includes('bookmark'),'the star stays at '+tag+' '+JSON.stringify(m));
     assert(m.field<40||m.start[0]==='secure','site info shows whenever the field has room for it '+tag+' '+JSON.stringify(m));
     console.log(`INFO ${tag}: field ${m.field}px, text ${m.input}px, in the field [${m.start.concat(m.end)}]`);
     continue;
    }
    assert.deepEqual(m.end.slice(-3),['clipboardButton','siteAppButton','bookmark'],'the clipboard, install and the star always end the field '+tag+' '+JSON.stringify(m.end));
    for(const id of ['accountAdd','siteNoteButton','siteDarkButton'])assert(!m.ids.includes(id),id+' moved into «معلومات الموقع» '+tag);
    // Room-based folding: what shows is a prefix of the offered temporary icons by priority (the lowest folds first),
    // the text keeps 200px whenever a temporary icon shows, and one more would have cost it that room.
    const temps=PRIORITY.filter(id=>ids.includes(id)),shown=m.end.slice(0,-3),cap=Math.max(0,9-4);
    assert.deepEqual(shown,temps.slice(0,shown.length),'the temporary icons in the bar are the highest priorities, in order '+tag+' '+JSON.stringify(shown));
    assert.deepEqual([...m.folded].sort(),temps.slice(shown.length).sort(),'every other offered temporary icon is in «معلومات الموقع» '+tag);
    if(shown.length)assert(m.input>=MIN_TEXT,'with temporary icons shown the text keeps >='+MIN_TEXT+'px '+tag+' '+m.input);
    if(shown.length<Math.min(temps.length,cap))assert(m.input-m.step<MIN_TEXT+HYST,'an icon folded only for want of room '+tag+' input='+m.input);
    if(width===1100&&vertical&&mode==='worst')assert(m.input>=150,'worst case at 1100 with vertical tabs keeps >=150px of address text: '+m.input);
    if(width===1100&&vertical&&mode==='normal')assert(m.input>=MIN_TEXT,'normal page at 1100 with vertical tabs keeps >=200px of address text: '+m.input);
    if(width===1366&&!vertical&&mode==='worst')assert(shown.length>=4&&m.input>=MIN_TEXT,'1366 worst case shows most temporary icons with >=200px of text '+JSON.stringify(m));
   }
  }
 }
 console.log(report.join('\n'));
 if(ONLY||!isNew){
  // Before the change: the site info window as it was, for the side-by-side preview.
  if(SHOTS){for(const theme of ['soft','midnight']){await js(`setTheme(${JSON.stringify(theme)});1`);await setWidth(1366,false);await js(STATE(NORMAL));
   await js('openSiteInfo();1');await until('site info',()=>js('!document.getElementById("siteInfoPopover").hidden'));await pause(700);
   await shotPanel(`${NAME}-${theme==='soft'?'light':'dark'}-siteinfo.png`,'#siteInfoPopover');await js('closeSiteInfo();1')}}
  console.log('MEASURED address bar layout ('+(isNew?'new':'before the change')+')');clearTimeout(deadline);return app.exit(0);
 }
 const openInfo=async(ids=WORST)=>{await js('closeAllPopups?.(true);1');await js(STATE(ids));await js('document.getElementById("secure").click();1');await until('site info open',()=>js('!document.getElementById("siteInfoPopover").hidden'));await pause(150)};
 // Screenshots of the window, light and dark, and of a sub page (before the switches are pressed: no notices over it).
 if(SHOTS)for(const theme of ['soft','midnight']){await js(`setTheme(${JSON.stringify(theme)});1`);await pause(250);
  await setWidth(1366,false);await openInfo(NORMAL);await pause(500);await shotPanel(`${NAME}-${theme==='soft'?'light':'dark'}-siteinfo.png`,'#siteInfoPopover');
  await js(`document.querySelector('#siteInfoPopover [data-site-info-go="settings"]').click();1`);await pause(500);await shotPanel(`${NAME}-${theme==='soft'?'light':'dark'}-siteinfo-settings.png`,'#siteInfoPopover');
  await js('closeAllPopups?.(true);1');
  // A narrow field: the temporary icons in the window.
  await setWidth(1100,true,1150);await openInfo();await pause(500);await shotPanel(`${NAME}-${theme==='soft'?'light':'dark'}-siteinfo-1100.png`,'#siteInfoPopover');await js('closeAllPopups?.(true);1');
 }
 // The window: what moved from the bar, and every moved control works from it.
 await js('setTheme("soft");1');
 // Resizing: the field narrowed and widened 2px at a time (the shell's own ResizeObserver lays it out). Folding moves
 // one way only in each direction, the text keeps its room at every step, an icon comes back only a little wider than
 // where it left (hysteresis), and a layout does not call itself again once the field is still.
 await setWidth(1366,false);await js(STATE(WORST));
 const sweep=await js(`(async()=>{const form=document.getElementById('addressForm'),frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const shown=()=>${JSON.stringify(PRIORITY)}.filter(id=>{const b=document.getElementById(id);return b&&!b.hidden&&!b.classList.contains('ab-folded')}).length;
  const text=()=>document.getElementById('address').getBoundingClientRect().width,steps=[];
  for(let w=760;w>=300;w-=2){form.style.maxWidth=w+'px';await frame();steps.push({w,n:shown(),t:Math.round(text()),dir:'in'})}
  for(let w=300;w<=760;w+=2){form.style.maxWidth=w+'px';await frame();steps.push({w,n:shown(),t:Math.round(text()),dir:'out'})}
  let calls=0;const real=window.layoutAddressIcons;window.layoutAddressIcons=function(){calls++;return real.apply(this,arguments)};
  await new Promise(r=>setTimeout(r,800));window.layoutAddressIcons=real;form.style.maxWidth='';await frame();
  return {steps,idleCalls:calls}})()`);
 for(let i=1;i<sweep.steps.length;i++){const a=sweep.steps[i-1],b=sweep.steps[i];if(a.dir!==b.dir)continue;
  assert(b.dir==='in'?b.n<=a.n:b.n>=a.n,'resizing '+(b.dir==='in'?'narrower never unfolds':'wider never folds')+' '+JSON.stringify([a,b]))}
 for(const x of sweep.steps)if(x.n)assert(x.t>=MIN_TEXT,'the text keeps >='+MIN_TEXT+'px at every step '+JSON.stringify(x));
 const foldAt=n=>sweep.steps.find(x=>x.dir==='in'&&x.n<n)?.w,unfoldAt=n=>sweep.steps.find(x=>x.dir==='out'&&x.n>=n)?.w;
 assert(foldAt(1)&&unfoldAt(1)>foldAt(1),'an icon comes back only a little wider than where it left '+foldAt(1)+' → '+unfoldAt(1));
 // A layout that set off its own observer would run without end; a state push from the page may still lay out once.
 assert(sweep.idleCalls<=3,'a layout does not set off another one while the field is still: '+sweep.idleCalls);
 console.log('INFO resize: last temporary icon folds at field '+foldAt(1)+'px, comes back at '+unfoldAt(1)+'px; all five at '+unfoldAt(5)+'px');
 // The clipboard stays at the end of a field narrower than 380px (it used to give its room away there).
 await setWidth(1100,true);const narrow=await js(STATE(NORMAL));
 assert(narrow.ids.includes('clipboardButton')&&narrow.field<380,'the clipboard shows in a 1100 field with vertical tabs '+JSON.stringify(narrow));
 // The window lists the moved temporary icons: a narrow field, where all of them fold.
 await setWidth(1100,true,1150);
 await openInfo();
 const rows=await js(`[...document.querySelectorAll('#siteInfoPopover [data-site-info-go],#siteInfoPopover [data-site-info-tool],#siteInfoPopover [data-site-info-sound],#siteInfoPopover [data-site-info-dark]')].map(e=>e.dataset.siteInfoGo||e.dataset.siteInfoTool||(e.hasAttribute('data-site-info-sound')?'sound':'dark'))`);
 console.log('INFO window rows: '+rows.join(' '));
 for(const want of ['connection','sound','dark','look','note','account','data','settings'])assert(rows.includes(want),'the window has «'+want+'»: '+rows.join(' '));
 assert(await js(`!document.querySelector('#siteInfoPopover .site-info-moved')`),'«هذا الموقع» is a plain header: no «moved from the address bar» chip (owner 2026-12-14)');
 // Each moved control does what its button did.
 const cases=[
  ['note','#notePopover',"!document.getElementById('notePopover').hidden"],
  ['look','#siteDarkPopover',"!document.getElementById('siteDarkPopover').hidden"],
  ['tool:translateButton','#translatePopover',"!document.getElementById('translatePopover').hidden"],
  ['tool:readerSettings','#readerPopover',"!document.getElementById('readerPopover').hidden"],
  ['tool:couponsButton','#couponsPopover',"!document.getElementById('couponsPopover').hidden"],
 ];
 for(const [go,sel,open] of cases){
  await openInfo();
  if(go.startsWith('tool:')){const id=go.slice(5);
   // The real button's own handler is what runs: count its presses.
   await js(`(()=>{const b=document.getElementById(${JSON.stringify(id)});b.dataset.qaPress='0';b.addEventListener('click',()=>b.dataset.qaPress=String(+b.dataset.qaPress+1));return 1})()`);
   // Offered again and drawn in the same task as the press (a state push may have hidden it meanwhile).
   assert(await js(`(()=>{${STATE(WORST)};drawSiteInfo();const row=document.querySelector('#siteInfoPopover [data-site-info-tool="${id}"]');if(!row)return false;row.click();return true})()`),id+' is listed in the window');
   await until(id+' pressed from the window',()=>js(`document.getElementById(${JSON.stringify(id)}).dataset.qaPress==='1'`),3000);
  }else await js(`document.querySelector('#siteInfoPopover [data-site-info-go="${go}"]').click();1`);
  let ok=true;try{await until(go+' opens '+sel,()=>js(open),4000)}catch{ok=false}
  if(go==='tool:couponsButton'&&!ok){console.log('INFO coupons: no checkout here, the button\'s own handler ran (pressed once) and showed nothing, as from the bar');}
  else assert(ok,go+' opens '+sel+' from the window');
  if(ok){const place=await js(`(()=>{const p=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(),s=document.getElementById('secure').getBoundingClientRect(),f=document.getElementById('addressForm').getBoundingClientRect();return {top:Math.round(p.top-f.bottom),inside:p.left>=0&&p.right<=innerWidth+.5}})()`);
   assert(place.top>=0&&place.top<40&&place.inside,go+' hangs under the field, inside the window '+JSON.stringify(place));
   if(SHOTS&&go==='tool:translateButton')await shotPanel('after-light-from-siteinfo-translate.png',sel);}
  assert(await js('document.getElementById("siteInfoPopover").hidden'),'the window closes when '+go+' opens');
  await js('closeAllPopups?.(true);1');await pause(150);
 }
 // Sound: the switch mutes and unmutes this tab.
 await openInfo();
 const muted0=await js('!!current().muted');
 await js(`document.querySelector('#siteInfoPopover [data-site-info-sound]').click();1`);
 await until('sound switch mutes the tab',async()=>(await js('!!current().muted'))!==muted0,5000);
 const wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://ar.wikipedia.org'));if(wc)assert.equal(wc.isAudioMuted(),!muted0,'the page itself is muted');
 await js(`document.querySelector('#siteInfoPopover [data-site-info-sound]').click();1`);
 await until('sound switch unmutes',async()=>(await js('!!current().muted'))===muted0,5000);
 // Site look switch: the same save as the switch in «مظهر الموقع».
 const dark0=await js('!!current().siteDark?.darken');
 await js(`document.querySelector('#siteInfoPopover [data-site-info-dark]').click();1`);
 await until('site look switch darkens the site',async()=>(await js('!!current().siteDark?.darken'))!==dark0,8000);
 await js(`document.querySelector('#siteInfoPopover [data-site-info-dark]').click();1`);
 await until('site look switch back',async()=>(await js('!!current().siteDark?.darken'))===dark0,8000);
 // Another account: the same account menu as the bar's button, drawn by the shell beside the row with the window still
 // open (owner 2026-12-14; it opened under «معلومات الموقع» before). Its placement in every case: check:site-info-account-menu.
 await openInfo();
 await js(`document.querySelector('#siteInfoPopover [data-site-info-go="account"]').click();1`);
 await until('account menu shown',()=>js(`!$('tabContext').hidden&&$('tabContext').classList.contains('kx-themed-menu')`),3000);
 const beside=await js(`(()=>{const m=$('tabContext').getBoundingClientRect(),r=document.querySelector('#siteInfoPopover [data-site-info-go="account"]').getBoundingClientRect();
  return{rows:$('tabContext').querySelectorAll('button').length,gap:Math.max(0,r.left-m.right,m.left-r.right),overlap:Math.min(m.bottom,r.bottom)-Math.max(m.top,r.top),open:!$('siteInfoPopover').hidden}})()`);
 assert(beside.rows>1&&beside.gap<=16&&beside.overlap>0&&beside.open,'the account menu opens beside its row '+JSON.stringify(beside));
 // Subpages: the connection, the site's data and its settings (permissions and page behaviour, as before).
 await js('closeAllPopups?.(true);1');await pause(300);
 for(const [go,check] of [['connection','.site-info-status'],['data','[data-site-info-clear]'],['settings','[data-site-info-permission]']]){
  await openInfo();await js(`document.querySelector('#siteInfoPopover [data-site-info-go="${go}"]').click();1`);
  await until(go+' page',()=>js(`!!document.querySelector('#siteInfoPopover ${check}')`),3000);
  assert(await js(`!!document.querySelector('#siteInfoPopover [data-site-info-back]')`),go+' page has a back button');
  if(go==='settings')assert.equal(await js('document.querySelectorAll("#siteInfoPopover [data-site-info-permission]").length'),6,'six permissions on «إعدادات الموقع»');
  await js(`document.querySelector('#siteInfoPopover [data-site-info-back]').click();1`);
  await until(go+' back',()=>js(`!!document.querySelector('#siteInfoPopover [data-site-info-go="${go}"]')`),3000);
 }
 // English mirrors it: site info at the start (left), the star last (right).
 await js('setTheme("soft");kinan.setLanguage("en");1');await pause(400);await setWidth(1920,false);
 const en=await js(STATE(WORST));assert.deepEqual(en.start,['secure'],'English: site info alone at the start');assert.equal(en.end.at(-1),'bookmark','English: star last');
 assert(await js(`(()=>{const s=document.getElementById('secure').getBoundingClientRect(),i=document.getElementById('address').getBoundingClientRect();return s.right<=i.left})()`),'English: site info on the left');
 await setWidth(1100,true);const enNarrow=await js(STATE(WORST));
 assert.deepEqual(enNarrow.end.slice(-3),['clipboardButton','siteAppButton','bookmark'],'English, 1100 with vertical tabs: clipboard, install and star at the end '+JSON.stringify(enNarrow.end));
 await js('kinan.setLanguage("ar");1');
 console.log('PASS address bar layout: site info alone at the start, temporary icons by priority, clipboard/install/star at the end, at most 9 icons, temporary icons fold by room (text >=200px), the clipboard always shows, resizing folds one way with hysteresis, every moved control works from it; '+report.filter(x=>/^light 1100 vtabs/.test(x)).map(x=>x.split(':')[0]+' '+x.match(/input=\d+px/)[0]).join(', '));
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL address bar layout:',e&&e.stack||e);console.error(report.join('\n'));clearTimeout(deadline);app.exit(1)}})();
