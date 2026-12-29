'use strict';
// The picture editor's tools panel layout (owner 2026-12-13, «نفذ المقترح»: the approved layout proposal):
// 1. the two modes «صورة» / «محرر كنان» are in the editor's header, at its start (the right in Arabic, the left in
//    English), as a tab list that the keyboard can walk; the header has no visible «تحرير اللقطة» title any more, and
//    the panel has no header row of its own («أدوات الصورة» and the tabs above the sections are gone);
// 2. one grid of six named tiles: rotate right, rotate left, flip horizontal, flip vertical, resize, frame; no crop
//    tile (crop is the rail's tool), and «إدراج صورة» is in the rail beside the shapes;
// 3. «إزالة الخلفية» comes right after «التدوير والمقاس», before the filters and the adjustments;
// 4. a compact export bar: the format and «تصدير نسخة» on one row, the quality only for JPG and WebP (PNG has none), the
//    size line under them, the bar always in view;
// and with it the tools get their room back: at 1280x720 (1080p at 150%) the scrolling tools are at least 380px high
// (225px before). Changing the format does not change the panel's size or the picture's zoom.
// Real Electron, real keys, Arabic and English, at 1440x900, 1366x768, 1280x720 and 1280x660.
// Run: npm run check:picture-panel-layout (xvfb-run -a … on Linux).
const {app,BrowserWindow,dialog,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-picture-layout-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});dialog.showSaveDialog=async()=>({canceled:true});dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,400)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const deadline=setTimeout(()=>{console.error('FAIL picture panel layout: deadline');app.exit(1)},300000);
const key=async code=>{win.webContents.sendInputEvent({type:'keyDown',keyCode:code});win.webContents.sendInputEvent({type:'keyUp',keyCode:code});await pause(120)};
const TEXT={ar:{image:'صورة',pdf:'محرر كنان',frame:'إطار',titles:['تحرير اللقطة','تحرير الصورة']},en:{image:'Picture',pdf:'KINAN Editor',frame:'Frame',titles:['Edit the screenshot','Edit picture']}};
const TILES=['rotate-right','rotate-left','flip-h','flip-v','resize','frame'];
async function openPicture(){
 await js('KinanEditor.state().open?KinanEditor.close():0');await pause(200);
 const W=1600,H=1000,b=Buffer.alloc(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;const c=((x>>6)+(y>>6))&1;b[i]=c?230:60;b[i+1]=c?200:120;b[i+2]=c?150:200;b[i+3]=255}
 win.webContents.send('kinan:open-image-editor',{dataUrl:nativeImage.createFromBitmap(b,{width:W,height:H}).toDataURL(),name:'layout.png'});
 await until('picture editor',()=>js('KinanEditor.state().open&&KinanEditor.state().width>0'),15000);await pause(500);
 // every folded section open (the fold is kept per section in localStorage), the tools scrolled to the top
 await js(`for(const b of document.querySelectorAll('#captureEditor [data-acc-toggle][aria-expanded="false"]'))b.click();document.querySelector('#captureEditor .capture-editor-scroll').scrollTop=0;true`);await pause(200);
}
const setFormat=f=>js(`(()=>{const s=document.querySelector('#captureEditorFormat');s.value=${JSON.stringify(f)};s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 for(const lang of ['ar','en']){
  const T=TEXT[lang];
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  win.setContentSize(1440,900);await pause(400);await openPicture();
  await row(lang+': the two modes are a tab list at the start of the editor header, with no visible title',async()=>{
   const r=await js(`(()=>{const bar=document.querySelector('#captureEditor .capture-editor-bar'),list=bar&&bar.querySelector('[role="tablist"]');if(!list)return null;
    const rtl=getComputedStyle(bar).direction==='rtl',b=bar.getBoundingClientRect(),l=list.getBoundingClientRect(),pad=parseFloat(getComputedStyle(bar).paddingInlineStart)||0;
    const tabs=[...list.querySelectorAll('[role="tab"]')].map(t=>({id:t.id,sel:t.getAttribute('aria-selected'),ti:t.tabIndex,text:t.textContent.trim()}));
    const first=[...bar.children].find(c=>c.getClientRects().length&&c.getBoundingClientRect().width>2);
    const title=document.querySelector('#captureEditorTitle'),tr=title&&title.getBoundingClientRect();
    const seen=[...bar.querySelectorAll('*')].filter(e=>e.children.length===0&&e.getClientRects().length&&e.getBoundingClientRect().width>2).map(e=>e.textContent.trim()).join(' ');
    const dialog=document.querySelector('#captureEditor'),named=dialog.getAttribute('aria-label')||(document.getElementById(dialog.getAttribute('aria-labelledby')||'')||{}).textContent||'';
    return {rtl,gap:Math.round(rtl?b.right-l.right:l.left-b.left)-Math.round(pad),first:first===list,tabs,label:list.getAttribute('aria-label')||'',
     titleSeen:!!tr&&tr.width>2&&tr.height>2,seen,named:named.trim()}})()`);
   must(r,'no tab list in the editor header');
   must(r.rtl===(lang==='ar'),'the header direction is '+(r.rtl?'rtl':'ltr'));
   must(r.first&&r.gap<=6,'the tab list is not at the header start (gap '+r.gap+'px, first '+r.first+')');
   must(r.tabs.length===2&&r.tabs[0].id==='captureEditorModeImage'&&r.tabs[1].id==='captureEditorModePdf','tabs: '+JSON.stringify(r.tabs));
   must(r.tabs[0].sel==='true'&&r.tabs[1].sel==='false','aria-selected: '+r.tabs.map(t=>t.sel).join('/'));
   must(r.tabs[0].ti===0&&r.tabs[1].ti===-1,'roving tabindex: '+r.tabs.map(t=>t.ti).join('/'));
   must(r.tabs[0].text===T.image&&r.tabs[1].text===T.pdf,'tab names: «'+r.tabs.map(t=>t.text).join('», «')+'»');
   must(r.label.length>0,'the tab list has no accessible name');
   must(!r.titleSeen,'the header still shows a title');
   must(!T.titles.some(t=>r.seen.includes(t)),'the header shows «'+r.seen+'»');
   must(r.named.length>0,'the editor dialog lost its accessible name');
   return (r.rtl?'right':'left')+' edge, «'+r.label+'», dialog «'+r.named+'»';
  });
  await row(lang+': the arrow keys walk the mode tabs (mirrored in RTL), Home and End jump, and nothing switches without Enter',async()=>{
   await js(`document.querySelector('#captureEditorModeImage').focus();true`);
   const next=lang==='ar'?'Left':'Right',prev=lang==='ar'?'Right':'Left';
   const at=()=>js('document.activeElement&&document.activeElement.id');
   await key(next);const a=await at();await key(prev);const b=await at();await key('End');const c=await at();await key('Home');const d=await at();
   const open=await js('KinanEditor.state().open');
   must(a==='captureEditorModePdf','«'+next+'» from «'+T.image+'» went to '+a);must(b==='captureEditorModeImage','«'+prev+'» went to '+b);
   must(c==='captureEditorModePdf'&&d==='captureEditorModeImage','End/Home: '+c+'/'+d);must(open,'a key left the picture editor');
   return [a,b,c,d].map(x=>x.replace('captureEditorMode','')).join(' → ');
  });
  await row(lang+': the panel has no header row of its own: the folding tools start at its top',async()=>{
   const r=await js(`(()=>{const p=document.querySelector('#captureEditorProps'),kids=[...p.children].filter(c=>c.getClientRects().length);
    return {kids:kids.map(c=>c.id||c.className),tabs:!!p.querySelector('[role="tablist"],.capture-editor-tabs,.capture-editor-mode'),h3:[...p.querySelectorAll('h3')].filter(h=>h.getClientRects().length).map(h=>h.textContent.trim())}})()`);
   must(!r.tabs,'the mode tabs are still in the panel');must(!r.h3.length,'the panel still has a title: «'+r.h3.join('», «')+'»');
   must(r.kids.length===2&&/capture-editor-scroll/.test(r.kids[0])&&r.kids[1]==='captureEditorExportBar','panel rows: '+r.kids.join(' | '));
   return r.kids.join(' | ');
  });
  await row(lang+': one grid of six named tiles in order, the frame named, no crop tile',async()=>{
   const r=await js(`(()=>{const p=document.querySelector('#captureEditorProps'),grids=[...p.querySelectorAll('.kx-tiles')].filter(g=>g.getClientRects().length);
    const g=grids[0],tiles=g?[...g.children].filter(t=>t.getClientRects().length):[];
    const stray=[...document.querySelector('#captureEditorArrangeBody').querySelectorAll('button')].filter(b=>b.getClientRects().length&&!(g&&g.contains(b))).map(b=>b.id||b.className);
    return {grids:grids.length,acts:tiles.map(t=>t.dataset.editorAction||t.dataset.editorTool||'?'),names:tiles.map(t=>(t.querySelector('span')||{}).textContent||''),
     crop:!!p.querySelector('[data-editor-tool="crop"]'),stray,frameTip:(document.querySelector('#captureEditorFrame')||{}).dataset?.kTip||'',
     rtlFirst:tiles.length>1?Math.round(tiles[0].getBoundingClientRect().left-tiles[1].getBoundingClientRect().left):0}})()`);
   must(r.grids===1,r.grids+' tile grids');
   must(JSON.stringify(r.acts)===JSON.stringify(TILES),'tiles: '+r.acts.join(', '));
   must(r.names.every(n=>n.trim().length>0),'an unnamed tile: '+JSON.stringify(r.names));
   must(r.names[5].trim()===T.frame,'the frame tile is named «'+r.names[5]+'»');
   must(r.frameTip.length>T.frame.length,'the frame tile lost its full tip');
   must(!r.crop,'a crop tile is still in the panel (crop is the rail\'s tool)');
   must(!r.stray.length,'buttons outside the grid in «rotate and size»: '+r.stray.join(', '));
   must(lang==='ar'?r.rtlFirst>0:r.rtlFirst<0,'the first tile is not at the reading start ('+r.rtlFirst+')');
   if(lang==='ar')must(r.names.every(n=>!/[A-Za-z]/.test(n)),'Latin in an Arabic tile name');
   return r.names.join(' · ');
  });
  await row(lang+': «insert picture» is in the rail beside the shapes, and the crop tool is still there',async()=>{
   const r=await js(`(()=>{const b=document.querySelector('#captureEditorInsertImage'),s=document.querySelector('#captureEditorShapes');if(!b)return null;
    const prev=b.previousElementSibling,next=b.nextElementSibling,q=b.getBoundingClientRect(),hit=document.elementFromPoint(q.left+q.width/2,q.top+q.height/2);
    return {inRail:!!b.closest('#captureEditorRail'),group:b.closest('.kx-rail-group')===s.closest('.kx-rail-group'),prev:prev&&(prev.className||prev.id),next:next&&next.id,
     shown:q.width>0,hit:!!hit&&!!hit.closest('#captureEditorInsertImage'),name:b.getAttribute('aria-label')||'',ib:b.classList.contains('k-ib'),crop:!!document.querySelector('#captureEditorRail [data-editor-tool="crop"]')}})()`);
   must(r,'no «insert picture» button');
   must(r.inRail&&r.group,'«insert picture» is not in the shapes group of the rail');
   must(/capture-editor-shape-wrap/.test(r.prev||''),'«insert picture» is not right after the shapes (after '+r.prev+')');
   must(r.ib&&r.shown&&r.hit&&r.name.length>0,'«insert picture» is not a named, pressable rail icon');
   must(r.crop,'the rail lost its crop tool');
   return 'after the shapes, before '+r.next;
  });
  await row(lang+': «remove background» follows «rotate and size», before the filters and the adjustments',async()=>{
   const order=await js(`[...document.querySelectorAll('#captureEditorProps .kx-acc[data-acc]')].map(s=>s.dataset.acc)`);
   must(JSON.stringify(order)===JSON.stringify(['arrange','bg','filters','adjust']),'sections: '+order.join(', '));
   // Solid colour is the only method since the AI method was removed (owner 2026-12-14): no chooser, the «إزالة» tile,
   // the sensitivity slider and the hint are shown.
   const bg=await js(`(()=>{const s=document.querySelector('#captureEditorProps .kx-acc[data-acc="bg"]'),seen=e=>!!e&&e.getClientRects().length>0&&!e.closest('[hidden]');
    return {select:!!s.querySelector('select'),tile:seen(s.querySelector('#captureEditorBgRemove.kx-tile')),slider:seen(s.querySelector('#captureEditorBgTolerance')),hint:seen(s.querySelector('#captureEditorBgHintShort'))&&s.querySelector('#captureEditorBgHintShort').textContent.trim().length>0}})()`);
   must(!bg.select,'«remove background» still has a method chooser');
   must(bg.tile&&bg.slider&&bg.hint,'«remove background» is missing its tile, slider or hint: '+JSON.stringify(bg));
   return order.join(' → ')+'; tile, slider and hint, no chooser';
  });
  for(const [w,h] of [[1440,900],[1366,768],[1280,720],[1280,660]]){
   win.setContentSize(w,h);await pause(400);await openPicture();
   await row(lang+' '+w+'x'+h+': the export bar is one row (format and «export a copy»), quality only for JPG and WebP, the size under them, always in view',async()=>{
    const look=()=>js(`(()=>{const bar=document.querySelector('#captureEditorExportBar'),fmt=document.querySelector('#captureEditorFormat'),btn=document.querySelector('#captureEditorExport'),
     q=document.querySelector('#captureEditorQuality'),size=document.querySelector('#captureEditorSize'),props=document.querySelector('#captureEditorProps');
     const R=e=>{const r=e.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width,h:r.height}};
     const f=R(fmt),b=R(btn),s=R(size),p=R(props),a=R(bar),qs=q.getClientRects().length>0&&!q.closest('[hidden]');
     const hit=document.elementFromPoint(b.l+b.w/2,b.t+b.h/2),label=btn.querySelector('span');
     const c=document.querySelector('#captureEditorCanvas'),panel=document.querySelector('#captureEditor .capture-editor-panel').getBoundingClientRect();
     return {f,b,s,p,a,qs,qt:qs?R(q).t:0,hit:!!hit&&!!hit.closest('#captureEditorExport'),clip:label?label.scrollWidth>label.clientWidth+1:false,btnText:btn.textContent.trim(),
      fmtName:fmt.getAttribute('aria-label')||(fmt.labels&&fmt.labels[0]&&fmt.labels[0].textContent)||'',
      view:c.dataset.scale+'|'+Math.round(panel.width)+'x'+Math.round(panel.height)+'|'+Math.round(p.w)}})()`);
    await setFormat('png');await pause(150);const png=await look();
    await setFormat('jpeg');await pause(150);const jpg=await look();
    await setFormat('webp');await pause(150);const webp=await look();
    await setFormat('png');await pause(150);const back=await look();
    must(Math.abs((png.f.t+png.f.b)/2-(png.b.t+png.b.b)/2)<=2,'format and export are not on one row: '+Math.round(png.f.t)+' / '+Math.round(png.b.t));
    must(png.f.l>=png.a.l-1&&png.b.r<=png.a.r+1&&png.f.r<=png.a.r+1&&png.b.l>=png.a.l-1,'the export row runs out of the bar');
    must(!png.clip,'«'+png.btnText+'» is cut');
    must(png.fmtName.length>0,'the format has no accessible name');
    must(!png.qs&&!back.qs,'quality is shown for PNG');must(jpg.qs&&webp.qs,'quality is hidden for '+(jpg.qs?'WebP':'JPG'));
    must(jpg.qt>=jpg.f.b-1&&jpg.s.t>=jpg.qt,'quality is not under the export row and over the size line');
    must(png.s.t>=png.b.b-1,'the size line is not under the export row');
    must(png.a.b<=png.p.b+1&&png.hit,'the export bar is not whole in view ('+Math.round(png.a.b)+' > '+Math.round(png.p.b)+')');
    must(png.view===jpg.view&&png.view===webp.view&&png.view===back.view,'changing the format moved the view: '+[png.view,jpg.view,webp.view,back.view].join(' → '));
    return 'row '+Math.round(png.f.w)+'+'+Math.round(png.b.w)+'px, «'+png.btnText+'»';
   });
   await row(lang+' '+w+'x'+h+': the tools have their room',async()=>{
    const r=await js(`(()=>{const s=document.querySelector('#captureEditor .capture-editor-scroll');return {h:s.clientHeight,all:s.scrollHeight}})()`);
    const floor={'1440x900':540,'1366x768':420,'1280x720':380,'1280x660':320}[w+'x'+h];
    must(r.h>=floor,'only '+r.h+'px of tools in view (at least '+floor+')');
    return r.h+'px of '+r.all+'px';
   });
  }
 }
 await js('KinanEditor.close()');
 const bad=rows.filter(r=>!r.ok);
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name+(r.note?' — '+r.note:''));
 console.log((bad.length?'FAIL':'PASS')+' picture panel layout: '+(rows.length-bad.length)+'/'+rows.length);
 clearTimeout(deadline);app.exit(bad.length?1:0);
}catch(error){console.error('FAIL picture panel layout: '+(error&&error.stack||error));app.exit(1)}})();
