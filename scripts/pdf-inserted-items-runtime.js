'use strict';
// The side panel's first tab «العناصر المُدرجة» / «Inserted items» (owner 2026-12-13, PDF24 image-7d3cf2296a5a): the
// items placed on the pages, grouped by page, each row with its icon, a dot in the item's colour, its name and a delete
// button; a press on a row selects the item on its page (scrolled into view); the list follows additions and deletions.
// Real Electron, real mouse, Arabic then English. Run: npm run check:pdf-inserted-items (Linux: xvfb-run -a …).
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-inserted-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();
const setId=app.setAppUserModelId.bind(app);app.setAppUserModelId=()=>setId('com.kinan.qa.pdf-inserted');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const deadline=setTimeout(()=>{console.error('FAIL pdf inserted items: deadline');app.exit(1)},300000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
let ed;
const state=()=>ed.executeJavaScript('window.__kpdfState()',true);
const mouse=(type,x,y,extra={})=>ed.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
const kb=(keyCode,mods=[])=>{for(const t of ['keyDown','keyUp'])ed.sendInputEvent({type:t,keyCode,modifiers:mods})};
async function rectOf(sel,scroll=true){return until('element '+sel,()=>ed.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;${scroll?"el.scrollIntoView({block:'nearest',inline:'nearest'});":''}const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function clickAt(x,y){mouse('mouseMove',x,y);mouse('mouseDown',x,y);await pause(30);mouse('mouseUp',x,y);await pause(150)}
async function click(sel){const r=await rectOf(sel);await clickAt(r.x+r.w/2,r.y+r.h/2)}
async function tool(name){
 const where=await ed.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click('.kpdf-rail [data-tool="'+name+'"]');else{await click('[data-group-more="'+where+'"]');await click('.kpdf-menu [data-tool="'+name+'"]')}
 await until('tool '+name,async()=>(await state()).tool===name,3000);
}
// page points of page p → window pixels; scroll=true brings the point to the middle of the view first
async function pt(x,y,p=0,scroll=true){return ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${p}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
 let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;if(${scroll}&&(py<m.top+80||py>m.bottom-80))main.scrollTop+=py-(m.top+main.clientHeight/2);
 r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true)}
async function drag(a,b,mods=[],steps=10,mid){mouse('mouseMove',a.x,a.y,{modifiers:mods});mouse('mouseDown',a.x,a.y,{modifiers:mods});await pause(40);
 for(let i=1;i<=steps;i++){mouse('mouseMove',a.x+(b.x-a.x)*i/steps,a.y+(b.y-a.y)*i/steps,{modifiers:['leftbuttondown',...mods]});await pause(30)}
 if(mid)await mid();
 mouse('mouseUp',b.x,b.y,{modifiers:mods});await pause(220)}
async function openEditor(fx){for(const e of editors())try{e.close()}catch{}await pause(400);
 await js('kinan.pdfEditorOpen({})');ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 await until('editor ready',()=>ed.executeJavaScript('typeof window.__kpdfState==="function"&&!!document.querySelector(\'[data-act="open-file"]\')',true),20000);
 nextOpen=fx.plain;await click('[data-act="open-file"]');
 await until('plain.pdf',async()=>{const s=await state();return s&&s.pages.length===3&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},45000);await pause(400)}
const q=c=>ed.executeJavaScript(c,true);
async function placeStamp(x,y){await click('.kpdf-rail [data-tool="stamp"]');await until('stamp dialog',()=>q(`!!document.querySelector('.kpdf-dialog[data-dialog="stamp"]')`),4000);
 await click('.kpdf-dialog [data-stamp="pdfStampApproved"]');const p=await pt(x,y);await clickAt(p.x,p.y);await pause(300)}
async function clear(){for(let i=0;i<40;i++){const all=await ed.executeJavaScript('window.__kpdfItems().flat().length',true);if(!all)return;kb('Escape');ed.focus();kb('Z',['control']);await pause(60)}}
async function sideTab(id){if(await q('!!document.querySelector(".kpdf-body.no-side")'))await click('.kpdf-toolbar [data-act="side-toggle"]');await click('.kpdf-seg [data-panel="'+id+'"]');await pause(200)}
async function draw(name,x,y,w,h,p=0){await tool(name);const a=await pt(x,y,p);await drag(a,{x:a.x+w*a.z,y:a.y+h*a.z});kb('Escape');await pause(150)}
const panel=()=>q(`(()=>{const b=document.querySelector('#kpdfPanelBody');if(!b)return null;const out=[];let page=null;
 for(const el of b.children){if(el.matches('.kpdf-section-title'))out.push(page={title:el.textContent,rows:[]});
  else if(el.matches('ul.kpdf-objects'))for(const li of el.querySelectorAll('li.kpdf-object')){const dot=li.querySelector('.kpdf-object-dot'),del=li.querySelector('[data-act="object-delete"]');
   page.rows.push({page:+li.dataset.page,item:+li.dataset.item,current:li.classList.contains('is-current'),name:li.querySelector('bdi')?.textContent||'',icon:!!li.querySelector('.kpdf-object-pick svg'),
    dot:dot?getComputedStyle(dot).backgroundColor:'',dotW:dot?dot.getBoundingClientRect().width:0,
    del:del?{kib:del.classList.contains('k-ib'),tip:del.dataset.kTip||'',label:del.getAttribute('aria-label')||''}:null})}}
 return out})()`);
const css=c=>'rgb('+c.map(v=>Math.round(v*255)).join(', ')+')';
const ROWSEL=(p,k)=>'#kpdfPanelBody li.kpdf-object[data-page="'+p+'"][data-item="'+k+'"]';
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,950);await pause(300);
 for(const lang of (process.env.KPDF_LANGS||'ar en').split(' ')){
  const L=lang+': ',want=lang==='ar'?'العناصر المُدرجة':'Inserted items';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await openEditor(fx);
  if(!process.argv.includes('--svg-only'))await row(L+'thin PNG drops retain visible pixels in both orientations',async()=>{
   const sheet='.kpdf-sheet[data-index="0"]';
   for(const [w,hh] of [[1,6400],[6400,1]]){
    const before=(await state()).pages[0].list.filter(item=>item.type==='image').length;
    await q(`(async()=>{
     const el=document.querySelector(${JSON.stringify(sheet)}),r=el.getBoundingClientRect();
     const c=document.createElement('canvas');c.width=${w};c.height=${hh};
     const ctx=c.getContext('2d');ctx.fillStyle='#16a34a';ctx.fillRect(0,0,c.width,c.height);
     const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
     const dt=new DataTransfer();dt.items.add(new File([blob],'thin.png',{type:'image/png'}));
     el.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt,clientX:r.left+90,clientY:r.top+90}));
    })()`);
    await until('thin dropped image placed',async()=>(await state()).pages[0].list.filter(item=>item.type==='image').length===before+1,2500);
    const got=await until('thin dropped image decoded',()=>q(`(()=>{
     const img=[...document.querySelectorAll(${JSON.stringify(sheet+' .kpdf-item img')})].at(-1);
     if(!img?.naturalWidth)return null;
     const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');
     ctx.drawImage(img,0,0,1,1);
     return {w:img.naturalWidth,h:img.naturalHeight,pixel:[...ctx.getImageData(0,0,1,1).data]};
    })()`),2500);
    must(got.w===(w===1?1:3000)&&got.h===(hh===1?1:3000),'unexpected raster dimensions '+JSON.stringify(got));
    must(got.pixel.join(',')==='22,163,74,255','drawn color was lost: '+JSON.stringify(got));
   }
   return '1x3000 and 3000x1 pixels retained';
  });
  if(process.argv.includes('--thin-only'))continue;
  await clear();
  await row(L+'SVG drops preserve relative and explicit aspect ratios',async()=>{
   const sheet='.kpdf-sheet[data-index="0"]';
   const variants=[
    ['width="100%" height="100%" viewBox="0 0 400 200"',1250,625],
    ['width="200px" height="200px" viewBox="0 0 200 200"',625,625],
    ['viewBox="0 0 8000 2000"',3000,750],
   ];
   for(const [attrs,w,hh] of variants){
    const markup='<svg xmlns="http://www.w3.org/2000/svg" '+attrs+'><rect width="100%" height="100%" fill="#16a34a"/></svg>';
    const before=(await state()).pages[0].list.filter(item=>item.type==='image').length;
    await q(`(()=>{
     const el=document.querySelector(${JSON.stringify(sheet)}),r=el.getBoundingClientRect();
     const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(markup)}],'color.svg',{type:'image/svg+xml'}));
     el.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt,clientX:r.left+90,clientY:r.top+90}));
    })()`);
    await until('SVG item placed',async()=>(await state()).pages[0].list.filter(item=>item.type==='image').length===before+1,5000);
    const got=await until('SVG-derived picture decoded',()=>q(`(()=>{
     const img=[...document.querySelectorAll('.kpdf-sheet[data-index="0"] .kpdf-item img')].at(-1);
     if(!img?.naturalWidth)return null;
     const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.drawImage(img,0,0,1,1);
     return {w:img.naturalWidth,h:img.naturalHeight,pixel:[...ctx.getImageData(0,0,1,1).data]};
    })()`),5000);
    must(got.w===w&&got.h===hh,'incorrect SVG aspect or size: '+attrs+' => '+JSON.stringify(got));
    must(Math.abs(got.pixel[0]-22)+Math.abs(got.pixel[1]-163)+Math.abs(got.pixel[2]-74)<10&&got.pixel[3]===255,'SVG color not drawn: '+JSON.stringify(got));
   }
   return 'relative 2:1, explicit 1:1, and resized 4:1 green images';
  });
  if(process.argv.includes('--svg-only'))continue;
  await clear();

  await row(L+'the first tab is «'+want+'» (name, tip and the panel title)',async()=>{
   await sideTab('objects');const r=await q(`(()=>{const b=document.querySelector('.kpdf-seg [data-panel="objects"]');return {label:b.getAttribute('aria-label'),tip:b.dataset.kTip,title:document.querySelector('#kpdfPanelTitle').textContent,first:document.querySelector('.kpdf-seg [data-panel]').dataset.panel}})()`);
   must(r.label===want&&r.tip===want&&r.title===want,'tab '+JSON.stringify(r));must(r.first==='objects','first tab '+r.first);return r.label});
  await row(L+'items placed on pages 1 and 2 show up while the tab is open, grouped by page in page order',async()=>{
   await draw('rect',120,160,140,80,0);await placeStamp(300,420);await draw('ellipse',150,200,100,70,1);await pause(300);
   const g=await panel();must(g.length===2,'groups '+g.map(x=>x.title).join('|'));
   must(/1/.test(g[0].title)&&/2/.test(g[1].title),'titles '+g.map(x=>x.title).join('|'));
   must(g[0].rows.length===2&&g[0].rows.every(r=>r.page===0)&&g[1].rows.length===1&&g[1].rows[0].page===1,'rows '+JSON.stringify(g.map(x=>x.rows.map(r=>r.page+':'+r.item))));
   return g.map(x=>x.title+' ('+x.rows.length+')').join(', ')});
  await row(L+'each row: icon, name, a dot in the item\'s own colour, and a named delete button (.k-ib, tip)',async()=>{
   const g=await panel(),it=await q('window.__kpdfItems()');
   for(const grp of g)for(const r of grp.rows){const item=it[r.page][r.item];must(r.icon&&r.name.trim(),'row without icon or name '+JSON.stringify(r));
    must(r.dotW>=6,'no dot on '+r.name);must(r.dot===css(item.color||[0,0,0]),'dot '+r.dot+' for colour '+css(item.color||[0,0,0])+' ('+item.type+')');
    must(r.del&&r.del.kib&&r.del.tip&&r.del.label===r.del.tip,'delete button '+JSON.stringify(r.del));if(lang==='ar')must(!/[A-Za-z]/.test(r.name+r.del.label),'Latin in «'+r.name+'» / «'+r.del.label+'»')}
   const dots=new Set(g.flatMap(x=>x.rows.map(r=>r.dot)));must(dots.size>=2,'every dot the same colour: '+[...dots]);
   return g.flatMap(x=>x.rows.map(r=>r.name+' '+r.dot)).join('; ')});
  await row(L+'a press on a row selects that item on its page and brings it into view; its row is marked',async()=>{
   await q(`document.querySelector('#kpdfMain').scrollTop=0`);await pause(200);
   await click(ROWSEL(1,0));await until('selected on page 2',async()=>{const s=(await state()).sel;return s&&s.page===1&&s.index===0},3000);await pause(500);
   const v=await q(`(()=>{const el=document.querySelector('.kpdf-item[data-page="1"][data-item="0"]'),m=document.querySelector('#kpdfMain').getBoundingClientRect();if(!el)return null;const r=el.getBoundingClientRect();return {sel:el.classList.contains('is-selected'),inView:r.top>=m.top&&r.bottom<=m.bottom}})()`);
   must(v&&v.sel,'not shown as selected');must(v.inView,'not brought into view');
   const g=await panel();must(g[1].rows[0].current&&!g[0].rows.some(r=>r.current),'current row '+JSON.stringify(g.map(x=>x.rows.map(r=>r.current))));
   await click(ROWSEL(0,1));await until('selected stamp',async()=>{const s=(await state()).sel;return s&&s.page===0&&s.index===1},3000);
   return 'page 2 item, then page 1 stamp'});
  await row(L+'delete on a row removes only that item; an emptied page leaves the list; one undo brings it back',async()=>{
   const before=await q('window.__kpdfItems().map(p=>p.length)');
   await click(ROWSEL(1,0)+' [data-act="object-delete"]');await pause(250);
   const after=await q('window.__kpdfItems().map(p=>p.length)');must(after[0]===before[0]&&after[1]===before[1]-1,'counts '+before+' → '+after);
   let g=await panel();must(g.length===1&&/1/.test(g[0].title),'groups after delete '+g.map(x=>x.title).join('|'));
   ed.focus();kb('Z',['control']);await pause(300);
   const back=await q('window.__kpdfItems().map(p=>p.length)');must(back[1]===before[1],'undo '+back);g=await panel();must(g.length===2,'list after undo '+g.length);
   return before+' → '+after+' → '+back});
  await clear();
  await row(L+'with nothing placed the tab says so',async()=>{await pause(200);const t=await q(`document.querySelector('#kpdfPanelBody')?.textContent||''`);must(t.trim().length>5&&!(await panel()).length,'empty text «'+t+'»');if(lang==='ar')must(!/[A-Za-z]/.test(t),'Latin');return t.slice(0,60)});
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf inserted items: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
