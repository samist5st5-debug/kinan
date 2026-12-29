'use strict';
// Live check: a site tile with several accounts shows one arc per account round its icon (strip, icon rail) and a split bar on
// list rows; plain tabs show nothing; the loading ring keeps its own colours. Run: npm run check:tab-account-arcs
const {app,BrowserWindow,Menu}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tab-arcs-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
// Off-screen and behind other windows it must still paint and take input.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');{if(req.url.startsWith('/hang'))return;res.end(`<!doctype html><title>Page ${req.url.slice(1)}</title><body>${req.url}</body>`)}}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x),y:Math.round(p.y)});
const state=()=>js('({ids:browser.tabs.map(t=>t.id),active:browser.activeId,tabs:browser.tabs.map(t=>({id:t.id,g:t.siteGroup,a:t.accountId,p:!!t.pinned,u:t.url}))})');
const deadline=setTimeout(()=>{console.error('FAIL tab account arcs runtime deadline');app.exit(1)},240000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kinan.accountMenu==="function"')},30000);
 win.unmaximize();win.setBounds({x:process.platform==='linux'?0:-4000,y:40,width:1280,height:820});await pause(600);
 const port=server.address().port,url=n=>`http://127.0.0.1:${port}/${n}`;
 const menus=require('./account-menu-driver.js')(Menu,js,pause);
 for(const name of ['Work','Home'])assert((await js('kinan.accountCreate('+JSON.stringify(name)+')')).ok);
 // One site, three accounts (main, Work, Home); another tab is current so the tile is closed (not hovered, not open).
 const old=(await state()).ids;
 for(const n of ['a','b','c'])await js(`kinan.newTab(${JSON.stringify(url(n))})`);
 for(const id of old)await js(`kinan.closeTab(${id})`);
 await until('tabs',async()=>(await state()).ids.length===3);await pause(400);
 const base=(await state()).tabs.find(t=>t.u.endsWith('/b')).id;
 assert(await menus.add(base,'Work'),'add Work');await pause(400);
 assert(await menus.add(base,'Home'),'add Home');await pause(600);
 const other=(await state()).tabs.find(t=>t.u.endsWith('/c')).id;await js(`kinan.activateTab?kinan.activateTab(${other}):browser.activate(${other})`).catch(()=>{});
 await js(`(()=>{const e=document.querySelector('#tabs [data-activate="${other}"]');e&&e.click()})()`);await pause(500);
 move({x:5,y:600});await pause(400);
 const tile=`#tabs .tab.site-group:not(.split-group):not(.accounts-open)`;
 const read=()=>js(`(()=>{const t=document.querySelector(${JSON.stringify(tile)});if(!t)return null;const s=t.querySelector('.site-symbol'),a=getComputedStyle(s,'::after'),bar=t.querySelector('.tab-account-bar'),b=bar&&getComputedStyle(bar);
  return{segs:t.style.getPropertyValue('--segs'),segsV:t.style.getPropertyValue('--segs-v'),ringContent:a.content,ringImage:a.backgroundImage,ringPos:a.position,ringW:parseFloat(a.width),symW:s.getBoundingClientRect().width,barDisplay:b&&b.display,barImage:b&&b.backgroundImage,barW:b&&parseFloat(b.width),tabBg:getComputedStyle(t).backgroundColor}})()`);
 const setMode=async(vertical,icons)=>{await js(`pref.verticalTabs=${vertical};pref.verticalTabsIcons=${icons};save();kex.appearance();refresh()`);await pause(700);move({x:640,y:700});await pause(300)};
 const shotDir=process.env.ARCS_SHOTS;if(shotDir)fs.mkdirSync(shotDir,{recursive:true});
 const snap=async name=>{if(!shotDir)return;const b=await js(`(()=>{const e=document.querySelector('#tabs');const r=e.getBoundingClientRect();return{x:Math.max(0,Math.floor(r.left)),y:Math.max(0,Math.floor(r.top)),width:Math.min(640,Math.ceil(r.width)),height:Math.min(260,Math.ceil(r.height))}})()`);fs.writeFileSync(path.join(shotDir,name+'.png'),(await win.webContents.capturePage(b)).toPNG())};
 const conic=s=>/conic-gradient/.test(s),linear=s=>/linear-gradient/.test(s);
 // Horizontal strip: the arcs ring the site icon; the bar stays hidden; the tile's own fill is untouched.
 await setMode(false,false);
 let r=await until('closed site tile in the strip',read);
 assert(conic(r.segs),'the tile carries --segs '+r.segs);
 assert(r.ringContent!=='none'&&conic(r.ringImage),'strip: the site icon wears one arc per account '+JSON.stringify(r));
 assert.equal(new Set((r.ringImage.match(/(?:rgb|oklch)\([^)]*\)/g)||[])).size,3,'strip: three coloured arcs '+r.ringImage);
 assert.equal(r.ringPos,'absolute','strip: the ring is out of the flow');
 assert.equal(r.barDisplay,'none','strip: no bar on the tile');await snap('strip');
 // Vertical list: the bar on the start edge, split per account; no ring.
 await setMode(true,false);
 r=await until('closed site tile in the list',read);
 assert.equal(r.barDisplay,'block','list: the account bar shows '+JSON.stringify(r));
 assert(linear(r.barImage),'list: the bar is split per account '+r.barImage);
 assert(r.ringContent==='none'||r.ringContent==='normal','list: no ring round the icon');await snap('list');
 // Icon rail: the ring again, no bar.
 await setMode(true,true);
 r=await until('closed site tile in the rail',read);
 assert(r.ringContent!=='none'&&conic(r.ringImage),'rail: the icon wears the arcs');
 assert.equal(r.barDisplay,'none','rail: no bar');await snap('rail');
 // A plain tab (one account) wears nothing.
 await setMode(false,false);
 assert.equal(await js(`(()=>{const t=document.querySelector('#tabs .tab:not(.site-group)');return getComputedStyle(t.querySelector('.tab-symbol'),'::after').content})()`),'none','a plain tab has no ring');
 // Loading: the ring of a loading site tile is the same as a plain loading tab's (account colours never reach it).
 await js(`kinan.newTab(${JSON.stringify(url('hang1'))})`);await pause(300);
 await js(`kinan.newTab(${JSON.stringify(url('hang2'))})`);
 const ring=()=>js(`(()=>{const out=[];for(const t of document.querySelectorAll('#tabs .tab.is-loading')){const i=t.querySelector('.tab-loading-ring .ring-sweep'),o=t.querySelector('.tab-loading-ring');if(!i)continue;const c=getComputedStyle(i),d=getComputedStyle(o);out.push({site:t.classList.contains('site-group'),img:c.stroke,head:getComputedStyle(o.querySelector('.ring-head')).stroke,ink:d.getPropertyValue('--ring-ink')})}return out})()`);
 const rings=await until('two loading rings',async()=>{const x=await ring();return x.length>=2&&x},10000);
 assert.equal(JSON.stringify(rings[0]),JSON.stringify(rings[1]),'loading rings match each other');
 for(const x of rings)for(const c of ['29, 158, 117','127, 119, 221','216, 90, 48'])assert(!x.img.includes(c),'no account colour in the loading ring '+x.img);
 console.log('PASS tab account arcs: one arc per account round a multi-account site icon (strip and icon rail), the split bar on the list rows, nothing on plain tabs, loading ring unchanged.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e);clearTimeout(deadline);server.close();app.exit(1)}})();
