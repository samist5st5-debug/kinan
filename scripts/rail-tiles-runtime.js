'use strict';
// Measured check of the vertical icon rail tiles (npm run check:rail-tiles; Electron, any OS; on Linux use
// --ozone-platform=headless or Xvfb). The static half is scripts/rail-tiles-qa.js (npm run check).
// 1. The dashed pin drop slot lies inside the pinned group with the pinned tiles' 4px inset.
// 2. Folded tab groups are 48x48 folder tiles with the tab tiles' corner and the favicon grid (1 / 2x2 / 3x3 / 8 + "+N").
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),zlib=require('node:zlib');
const assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-rail-tiles-')));
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
const timer=setTimeout(()=>{console.error('FAIL rail tiles: timed out');app.exit(2)},150000);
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
  const port=server.address().port;
  for(const lang of ['ar','en']){
    await js(`(()=>{setLanguage('${lang}');pref.verticalTabs=true;pref.verticalTabsIcons=true;save();kex.appearance();refresh();return 1})()`);
    await pause(400);
  }
  for(let i=0;i<23;i++){await js(`kinan.newTab('http://127.0.0.1:${port}/p${i}')`);await pause(150)}
  await pause(2500);
  // Groups of 1, 3, 6 and 11 tabs, all folded; one tab pinned and a drag of an unpinned tab in progress (the drop slot shows).
  await js(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms));const ids=browser.tabs.filter(t=>/^http/.test(t.url)).map(t=>t.id);let at=1;
    for(const n of [1,3,6,11]){const first=ids[at];await api.groupTab(first,'new');await sleep(200);const g=browser.tabs.find(t=>t.id===first).groupId;
      for(const id of ids.slice(at+1,at+n)){await api.groupTab(id,g);await sleep(60)}await api.updateGroup(g,{collapsed:true,name:'G'+n});at+=n}
    await api.pinTab(ids.at(-1),true);await api.activate(ids[0]);return 1})()`);
  await pause(1500);
  await js("document.body.classList.add('kinan-drag-unpinned');true");await pause(400);
  const m=JSON.parse(await js(`JSON.stringify((()=>{const r=e=>{const b=e.getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height}};
    const pins=document.querySelector('#verticalTabs .tabs-pins'),zone=pins.querySelector('.pin-zone');
    const tab=document.querySelector('#verticalTabs .tabs-scroll .tab');
    return{pins:r(pins),zone:r(zone),tabR:getComputedStyle(tab).borderRadius,groups:[...document.querySelectorAll('#verticalTabs .tab-group-heading')].map(h=>({box:r(h),
      radius:getComputedStyle(h).borderRadius,grid:h.querySelector('.group-faces')?.dataset.grid,cells:h.querySelectorAll('.group-face').length,
      imgs:h.querySelectorAll('.group-face img').length,more:h.querySelector('.group-face-more')?.textContent||'',faceW:h.querySelector('.group-face')?.getBoundingClientRect().width,
      folder:getComputedStyle(h.querySelector('.group-folder')).display,tip:h.querySelector('.tab-group-toggle').dataset.kTip,expanded:h.querySelector('.tab-group-toggle').getAttribute('aria-expanded')}))}})())`));
  const inset=4;
  assert(m.zone.x>=m.pins.x+inset-0.5&&m.zone.x+m.zone.w<=m.pins.x+m.pins.w-inset+0.5&&m.zone.y>=m.pins.y+inset-0.5,'pin drop slot inside the pinned group with its 4px inset: '+JSON.stringify(m));
  assert.equal(m.groups.length,4,'four group tiles');
  const want=[[1,1,1,''],[3,2,3,''],[6,3,6,''],[11,3,9,'+3']];
  m.groups.forEach((g,i)=>{
    const [n,grid,cells,more]=want[i];
    assert(Math.abs(g.box.w-48)<0.5&&Math.abs(g.box.h-48)<0.5,'group of '+n+' is a 48x48 tile: '+JSON.stringify(g.box));
    assert.equal(g.radius,m.tabR,'group of '+n+' has the tab tiles\u2019 corner');
    assert.equal(g.grid,String(grid),'group of '+n+': '+grid+'x'+grid);assert.equal(g.cells,cells,'group of '+n+': '+cells+' cells');assert.equal(g.more,more,'group of '+n+': +N cell');
    assert.equal(g.folder,'none','the folder glyph gives way to the favicons');assert.equal(g.expanded,'false','still a folded group toggle');
    assert(g.tip.includes('G'+n)&&g.tip.includes(n===1?'1':String(n)),'tip names the group and count: '+g.tip);
  });
  assert(Math.abs(m.groups[2].faceW-10)<0.5,'3x3 faces are 10px');
  console.log('PASS rail tiles (measured): pin drop slot inside the pinned group; folded groups are 48x48 favicon folder tiles (1, 2x2, 3x3, 8 + "+N").');
  clearTimeout(timer);app.exit(0);
})().catch(error=>{console.error('FAIL rail tiles:',error&&error.stack||error);app.exit(1)});
