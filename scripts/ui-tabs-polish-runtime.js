'use strict';
// Measured check of the UI tabs polish (npm run check:ui-tabs-polish; Electron, any OS; on Linux --ozone-platform=headless
// or Xvfb). The static half is scripts/ui-tabs-polish-qa.js (npm run check). Arabic and English, horizontal strip:
// 1. toolbar and caption buttons keep a square-cornered hover fill (never a circle);
// 2. with a pinned tab, a group and the open tile last, the last tile lies whole inside the strip's visible box, and a
//    strip that scrolls loses its soft end edge once scrolled to the end;
// 3. the spatial canvas button's tip opens below it like the toolbar's other tips;
// 4. a tab group is a tab-tile-sized container of its tabs' favicons (2x2 for 4 tabs), folded or not.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),zlib=require('node:zlib');
const assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-ui-tabs-polish-')));
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
const timer=setTimeout(()=>{console.error('FAIL ui tabs polish: timed out');app.exit(2)},150000);
// A 16x16 one-colour PNG per page, so each tab has a real favicon.
function png(r,g,b){
  const n=16,raw=Buffer.concat(Array.from({length:n},()=>Buffer.concat([Buffer.from([0]),Buffer.from(Array.from({length:n},()=>[r,g,b]).flat())])));
  const crcTable=Array.from({length:256},(_,k)=>{let c=k;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
  const crc=buf=>{let c=0xffffffff;for(const x of buf)c=crcTable[(c^x)&255]^(c>>>8);return(c^0xffffffff)>>>0};
  const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);const c=Buffer.alloc(4);c.writeUInt32BE(crc(body));return Buffer.concat([len,body,c])};
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(n,0);ihdr.writeUInt32BE(n,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const server=http.createServer((q,r)=>{
  const m=/^\/ico\/(\d+)\.png/.exec(q.url);
  if(m){const k=Number(m[1]);r.writeHead(200,{'content-type':'image/png'});r.end(png((k*67)%256,(k*131)%256,(k*29+90)%256));return}
  const k=Number((/p(\d+)/.exec(q.url)||[0,0])[1]);
  r.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  r.end('<!doctype html><title>Page '+k+'</title><link rel=icon href="/ico/'+k+'.png"><body></body>');
}).listen(0,'127.0.0.1');
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));let w;
const js=c=>w.webContents.executeJavaScript(c,true);
async function waitFor(test,label,ms=40000){const end=Date.now()+ms;while(Date.now()<end){try{if(await js(test))return}catch{}await pause(100)}throw Error('timeout: '+label)}
(async()=>{
  await app.whenReady();
  for(let n=0;n<400&&!w;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(!w)await pause(50)}
  assert(w,'KINAN window');w.setBounds({x:0,y:0,width:1400,height:800});
  await waitFor("typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'",'shell ready');
  await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
  const port=server.address().port;const results=[];
  const measure=()=>js(`JSON.stringify((()=>{const r=e=>{const b=e.getBoundingClientRect();return{l:b.left,r:b.right,w:b.width,h:b.height}};
    const tabs=document.getElementById('tabs'),sc=tabs.querySelector('.tabs-scroll'),last=[...sc.children].filter(e=>e.getBoundingClientRect().width>0).at(-1);
    const cs=getComputedStyle(sc),pl=parseFloat(cs.paddingLeft),pr=parseFloat(cs.paddingRight),box=sc.getBoundingClientRect();
    const tile=[...sc.querySelectorAll('.tab:not(.current)')][0];
    return{cls:tabs.className,last:r(last),view:{l:box.left,r:box.right},mask:cs.maskImage||cs.webkitMaskImage,scrollW:sc.scrollWidth,clientW:sc.clientWidth,
      tileR:tile&&getComputedStyle(tile).borderRadius,tile:tile&&r(tile),
      heads:[...document.querySelectorAll('#tabs .tab-group-heading')].map(h=>({box:r(h),radius:getComputedStyle(h).borderRadius,folder:getComputedStyle(h.querySelector('.group-folder')).display,
        faces:getComputedStyle(h.querySelector('.group-faces')).display,grid:h.querySelector('.group-faces').dataset.grid,cells:h.querySelectorAll('.group-face').length,
        faceW:h.querySelector('.group-face')?.getBoundingClientRect().width,tip:h.querySelector('.tab-group-toggle').dataset.kTip,expanded:h.querySelector('.tab-group-toggle').getAttribute('aria-expanded')}))}})())`).then(JSON.parse);
  const radiusOf=sel=>js(`getComputedStyle(document.querySelector('${sel}')).borderRadius`);
  for(const lang of ['ar','en']){
    await js(`(()=>{setLanguage('${lang}');pref.verticalTabs=false;pref.verticalTabsIcons=false;save();kex.appearance();refresh();return 1})()`);
    await pause(500);
    if(lang==='ar'){
      for(let i=0;i<9;i++){await js(`kinan.newTab('http://127.0.0.1:${port}/p${i}')`);await pause(150)}
      await pause(2000);
      await js(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms));const ids=browser.tabs.filter(t=>/^http/.test(t.url)).map(t=>t.id);
        await api.groupTab(ids[1],'new');await sleep(200);const g=browser.tabs.find(t=>t.id===ids[1]).groupId;for(const id of ids.slice(2,5)){await api.groupTab(id,g);await sleep(60)}
        await api.updateGroup(g,{name:'G4'});await api.pinTab(ids[0],true);await api.activate(ids.at(-1));return 1})()`);
      await pause(1500);
    }
    // 1. square-cornered fills (hover is a background on the same box, so the box's radius is the fill's).
    for(const sel of ['#mainmenu','#downloadsToolbar','#canvasToolbar','#windowClose','#windowMaximize','#windowMinimize']){
      const v=await radiusOf(sel);assert(!/50%|9{3,}px/.test(v)&&parseFloat(v)<=17,lang+' '+sel+' corner '+v+' is not a circle');
    }
    // 2. the last tile whole (open group, then folded group).
    for(const fold of [false,true]){
      await js(`(async()=>{const g=browser.groups[0];await api.updateGroup(g.id,{collapsed:${fold}});return 1})()`);await pause(900);
      const m=await measure();
      assert(m.last.l>=m.view.l-0.5&&m.last.r<=m.view.r+0.5,lang+(fold?' folded':' open')+' group: last tile inside the strip ('+JSON.stringify({last:m.last,view:m.view,cls:m.cls})+')');
      // 4. the group container.
      assert.equal(m.heads.length,1,'one group heading');const h=m.heads[0];
      assert(Math.abs(h.box.w-m.tile.w)<0.5&&Math.abs(h.box.h-m.tile.h)<0.5,lang+': group tile is a tab tile '+JSON.stringify([h.box,m.tile]));
      assert.equal(h.radius,m.tileR,lang+': group tile has the tab tiles\u2019 corner');
      assert.equal(h.folder,'none',lang+': no folder glyph');assert.equal(h.faces,'grid',lang+': favicon grid');
      assert.equal(h.grid,'2');assert.equal(h.cells,4);assert(Math.abs(h.faceW-14)<0.5,lang+': 14px faces in 2x2');
      assert.equal(h.expanded,String(!fold));assert(h.tip.includes('G4'),'name on the tip');
    }
    await js(`(async()=>{await api.updateGroup(browser.groups[0].id,{collapsed:false});return 1})()`);await pause(500);
    // 3. tips.
    const tips={};
    for(const id of ['canvasToolbar','mainmenu','downloadsToolbar','splitToolbar','home','reload']){
      await js(`(()=>{KINAN_HINT.hide(0);document.getElementById('${id}').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));return 1})()`);await pause(120);
      tips[id]=await js(`document.getElementById('kHintTip').dataset.side`);
      await js(`(()=>{document.getElementById('${id}').dispatchEvent(new PointerEvent('pointerout',{bubbles:true,relatedTarget:document.getElementById('address')}));KINAN_HINT.hide(0);return 1})()`);
    }
    assert(Object.values(tips).every(s=>s==='below'),lang+': toolbar tips open below: '+JSON.stringify(tips));
    results.push(lang);
  }
  // 2b. a strip with more tabs than room scrolls; scrolled to its end, the soft end edge goes and the last tile is whole.
  for(let i=9;i<34;i++){await js(`kinan.newTab('http://127.0.0.1:${port}/p${i}')`);await pause(60)}
  await pause(1500);
  for(const lang of ['ar','en']){
    await js(`(()=>{setLanguage('${lang}');refresh();return 1})()`);await pause(700);
    const dir=lang==='ar'?'rtl':'ltr';
    let m=await measure();assert(/is-scrolling/.test(m.cls),lang+': a full strip scrolls ('+m.cls+')');
    await js(`(()=>{const sc=document.querySelector('#tabs .tabs-scroll');sc.scrollLeft=${dir==='rtl'?'-1e5':'1e5'};return 1})()`);await pause(300);
    m=await measure();assert(/at-end/.test(m.cls)&&(!m.mask||m.mask==='none'),lang+': scrolled to the end, no fade over the last tile ('+m.cls+' '+m.mask+')');
    assert(m.last.l>=m.view.l-0.5&&m.last.r<=m.view.r+0.5,lang+': scrolled to the end, the last tile is whole '+JSON.stringify({last:m.last,view:m.view}));
    await js(`(()=>{const sc=document.querySelector('#tabs .tabs-scroll');sc.scrollLeft=0;return 1})()`);await pause(300);
    m=await measure();assert(!/at-end/.test(m.cls)&&m.mask&&m.mask!=='none',lang+': at the start the soft end edge shows ('+m.cls+')');
  }
  console.log('PASS ui tabs polish (measured, '+results.join(' + ')+'): square-cornered toolbar/caption fills; last tile whole (open and folded group, scrolled to the end); toolbar tips below; group tiles are favicon containers.');
  clearTimeout(timer);app.exit(0);
})().catch(error=>{console.error('FAIL ui tabs polish:',error&&error.stack||error);app.exit(1)});
