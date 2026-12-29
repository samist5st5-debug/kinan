'use strict';
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-caption-fixture-')));
const baseline=process.argv.includes('--baseline');
const tick=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await app.whenReady();
 const win=new BrowserWindow({width:860,height:620,frame:false,show:false,webPreferences:{sandbox:true,contextIsolation:true}});
 win.webContents.session.webRequest.onBeforeRequest((details,cb)=>cb({cancel:details.resourceType==='script'||!details.url.startsWith('file:')}));
 await win.loadFile(path.join(__dirname,'../ui/index.html'));
 const js=s=>win.webContents.executeJavaScript(s);
 win.webContents.debugger.attach('1.3');
 const cdp=(method,params)=>win.webContents.debugger.sendCommand(method,params);
 await cdp('DOM.enable');await cdp('CSS.enable');
 const {root}=await cdp('DOM.getDocument');
 const {nodeId}=await cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'#windowClose'});
 await js(`window.captionClicks=[];for(const b of document.querySelectorAll('.window-controls button')){
 b.innerHTML='<svg class="ki" viewBox="0 0 16 16"><path d="M2 2L14 14"></path></svg>';
 b.onclick=()=>window.captionClicks.push(b.id)
 };true`);
 for(const density of ['normal','compact','comfortable'])for(const appearance of ['light','dark','contrast'])for(const lang of ['ltr','rtl'])for(const mode of ['horizontal','vertical','popup']){
  await js(`document.documentElement.dir='${lang}';document.body.classList.toggle('kx-vertical-tabs',${mode==='vertical'});document.body.classList.toggle('popup-window',${mode==='popup'});window.captionClicks=[];true`);
  const rects=await js(`[...document.querySelectorAll('.window-controls button')].map(b=>{
    const r=b.getBoundingClientRect(), icon=b.firstElementChild.getBoundingClientRect();
    const x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
    return {id:b.id,w:Math.round(r.width),h:Math.round(r.height),icon:Math.round(icon.width),x,y,top:r.top,edge:document.documentElement.dir==='rtl'?r.left:innerWidth-r.right,centered:Math.abs((icon.left+icon.right-r.left-r.right)/2)<1&&Math.abs((icon.top+icon.bottom-r.top-r.bottom)/2)<1,noDrag:getComputedStyle(b).webkitAppRegion==='no-drag',hit:document.elementFromPoint(x,y)?.closest('button')?.id}
  })`);
  assert.deepEqual(rects.map(r=>r.id),['windowClose','windowMaximize','windowMinimize']);
  for(const r of rects){
    assert.equal(r.w,baseline?(mode==='popup'?48:36):40);
    assert.equal(r.h,baseline?(mode==='popup'?40:32):34);
    assert.equal(r.icon,baseline?(mode==='popup'?20:14):16);
    assert.equal(r.hit,r.id);
  }
  assert.equal(rects[0].x<rects[2].x,lang==='rtl');
  if(!baseline){
   const close=rects[0];
   assert(Math.abs(close.top)<0.5,lang+' '+mode+' reaches the literal top edge: '+close.top);
   assert(Math.abs(close.edge)<0.5,lang+' '+mode+' reaches the mirrored side edge: '+close.edge);
   assert(rects.every(r=>r.centered&&r.noDrag),'centered icons and no-drag buttons');
   const edge=lang==='rtl'?1:await js('innerWidth-2');
   assert.equal(await js(`document.elementFromPoint(${edge},1)?.closest('button')?.id`),'windowClose');
   await cdp('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:['hover']});
   await tick(160);
   assert.equal(await js("getComputedStyle(document.getElementById('windowClose')).backgroundColor"),'rgb(232, 17, 35)',lang+' '+mode+' red hover at the top corner');
   await js(`document.elementFromPoint(${edge},1).closest('button').click()`);
   assert.deepEqual(await js('window.captionClicks'),['windowClose'],'synthetic edge click hits close');
   assert.equal(await js("getComputedStyle(document.querySelector('#windowClose svg')).color"),'rgb(255, 255, 255)','white close glyph');
   if(process.env.KINAN_CAPTION_PREVIEW&&density==='normal'&&lang==='rtl'&&appearance!=='contrast'){
    const image=await win.webContents.capturePage({x:0,y:0,width:860,height:mode==='horizontal'?100:76});
    if(image.isEmpty())throw Error('empty preview frame');
    fs.writeFileSync(path.join(process.env.KINAN_CAPTION_PREVIEW,appearance+'-'+mode+'.png'),image.toPNG());
   }
   await cdp('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
   await js('window.captionClicks=[]');
  }
  for(const r of rects){
   await js(`document.elementFromPoint(${r.x},${r.y}).closest('button').click()`);
  }
  assert.deepEqual(await js('window.captionClicks'),rects.map(r=>r.id));await tick(20);
  console.log('PASS '+lang+' '+mode+' '+rects.map(r=>r.w+'x'+r.h+'/'+r.icon).join(', '));
 }
 win.destroy();app.exit(0);
})().catch(e=>{console.error(e);app.exit(1)});
