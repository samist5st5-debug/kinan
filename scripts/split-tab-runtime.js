'use strict';
// Live check of the split-view tab in the real shell: the two pages are ONE tab built like a site-accounts tab (a square
// tile at rest, opening in place with a mini tab per page), strip, list and icon rail, Arabic and English, in a crowded strip,
// pinned (sami's screenshot: a pinned split was squeezed into one tile with both halves and the x on top of each other),
// in a tab group, and with a page that belongs to an accounts tab. Input goes through sendInputEvent; the window sits off-screen.
// Run: npm run check:split-tab
const {app,BrowserWindow,Menu}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-split-tab-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(`<!doctype html><title>Page ${req.url.slice(1)}</title><body>${req.url}</body>`)}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x),y:Math.round(p.y)});
const mouse=(type,p,button='left')=>win.webContents.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),button,clickCount:1});
async function click(p,button){move(p);await pause(80);mouse('mouseDown',p,button);await pause(50);mouse('mouseUp',p,button);await pause(300)}
const key=async(keyCode,modifiers=[])=>{win.webContents.focus();for(const type of ['rawKeyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers});await pause(400)};
const box=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,l:r.left,r:r.right,t:r.top,b:r.bottom}})()`);
const state=()=>js('({ids:browser.tabs.map(t=>t.id),active:browser.activeId,split:browser.split&&browser.split.ids,tabs:browser.tabs.map(t=>({id:t.id,g:t.siteGroup,tg:t.groupId,p:!!t.pinned,u:t.url}))})');
const TILE='#tabs .tab.split-group';
const deadline=setTimeout(()=>{console.error('FAIL split tab runtime deadline');app.exit(1)},900000); // a full run takes about 400 s (many crowded strips are built tab by tab)
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.unmaximize();win.setBounds({x:process.platform==='linux'?0:-4000,y:40,width:1280,height:820});await pause(600);
 // The keyboard steps must not depend on which program holds the Windows focus (as in theme-contrast-runtime.js).
 win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 const url=n=>`http://127.0.0.1:${server.address().port}/${n}`;
 const menus=require('./account-menu-driver.js')(Menu,js,pause);
 assert((await js('kinan.accountCreate("Work")')).ok);
 const idOf=async name=>(await state()).tabs.find(t=>t.u.endsWith('/'+name))?.id;
 // Fresh tabs t1..tN, so the strip is crowded.
 async function build(n=30){
  await js(`kinan.splitView('close')`);
  const old=(await state()).ids;
  for(let i=1;i<=n;i++)await js(`kinan.newTab(${JSON.stringify(url('t'+i))})`);
  for(const id of old)await js(`kinan.closeTab(${id})`);
  await until('tabs',async()=>(await state()).ids.length===n);await pause(700);
 }
 let currentPlain=null;
 async function split(a,b,rtl){
  const A=await idOf(a),B=await idOf(b);await js(`kinan.activate(${A})`);await pause(600);
  // The open tab's own size in this mode before it becomes a split (the strip's current tab is wider than an icon tile:
  // it carries the × - tab anatomy 0.9.165), so the split tab is compared with the tab it replaced, not with an icon tile.
  currentPlain=await js(`(()=>{const t=document.querySelector('#tabs .tab.current:not(.split-group):not(.site-group)');return t?{w:t.offsetWidth,h:t.offsetHeight}:null})()`);
  assert((await js(`kinan.splitView('open',${B},${rtl})`)).ok,'split');await pause(800);return[A,B];
 }
 const away=async()=>{await js(`document.activeElement?.blur()`);move({x:640,y:600});await pause(700)};
 const opened=()=>js(`!!document.querySelector('${TILE}.accounts-open')`);
 const openTile=async()=>{for(let k=0;k<8&&!await opened();k++){const b=await box(TILE+' .site-symbol');move({x:b.x+k%2,y:b.y+300});await pause(80);move({x:b.x+k%2,y:b.y});await pause(500)}await until('the split tab opens in place',opened,3000);await pause(250)};
 // Every drawn part of the tab is inside it, and the two mini tabs do not overlap.
 const layoutOf=()=>js(`(()=>{const tile=document.querySelector('${TILE}'),T=tile.getBoundingClientRect(),shown=e=>e.offsetWidth>0&&getComputedStyle(e).visibility!=='hidden';
  const parts=[...tile.querySelectorAll('.site-symbol,.tabname,.site-acc,.site-acc-add')].filter(shown).map(e=>e.getBoundingClientRect());
  const minis=[...tile.querySelectorAll('.site-acc')].filter(shown).map(e=>({id:+e.dataset.activateMember,r:e.getBoundingClientRect()}));
  const sc=tile.closest('.tabs-scroll,.tabs-pins')?.getBoundingClientRect()||T,probe=document.querySelector('#tabs .tab:not(.split-group):not(.site-group):not(.current):not(.pinned)');
  const hit=(a,b)=>a.left<b.right-.5&&b.left<a.right-.5&&a.top<b.bottom-.5&&b.top<a.bottom-.5;
  return{w:tile.offsetWidth,h:tile.offsetHeight,current:tile.classList.contains('current'),plain:probe?{w:probe.offsetWidth,h:probe.offsetHeight}:null,
   inside:parts.every(r=>r.left>=T.left-1&&r.right<=T.right+1&&r.top>=T.top-1&&r.bottom<=T.bottom+1),
   apart:minis.length<2||!hit(minis[0].r,minis[1].r),visible:T.left>=sc.left-2&&T.right<=sc.right+2,
   minis:minis.map(m=>({id:m.id,x:m.r.left,y:m.r.top}))}})()`);
 const setMode=async(vertical,icons)=>{await js(`pref.verticalTabs=${vertical};pref.verticalTabsIcons=${icons};pref.verticalTabsHoverExpand=false;save();kex.appearance();refresh()`);
  await until('mode',()=>js(`document.body.classList.contains('kx-vertical-tabs')===${vertical}&&document.body.classList.contains('kx-vertical-icons')===${vertical&&icons}`));await pause(700)};
 for(const lang of ['ar','en']){
  await js(`kinan.setLanguage(${JSON.stringify(lang)})`);await until('language',()=>js(`document.documentElement.lang===${JSON.stringify(lang)}`));await pause(500);
  const rtl=lang==='ar';
  for(const [mode,vertical,icons] of [['strip',false,false],['list',true,false],['rail',true,true]]){
   await setMode(vertical,icons);
   for(const pinned of [false,true]){
    const tag=s=>`[${lang} ${mode}${pinned?' pinned':''}] ${s}`;
    await build();const [A,B]=await split('t3','t7',rtl);
    if(pinned){await js(`kinan.pinTab(${A},true)`);await pause(700)}
    await away();
    assert.deepEqual(await js(`[document.querySelectorAll('#tabs .split-tab,#tabs .split-half').length,document.querySelectorAll('${TILE}.site-group').length,document.querySelectorAll('${TILE} .site-acc').length,document.querySelectorAll('${TILE} .tab-pair>:is(img,svg)').length]`),[0,1,2,2],tag('one accounts-style tab holds the two pages'));
    // At rest: the same size as its neighbours, nothing hanging out.
    let L=await layoutOf();
    assert(L.inside,tag('at rest every part is inside the tab ')+JSON.stringify(L));
    const same=L.current&&!vertical&&currentPlain?currentPlain:L.plain;
    if(!pinned&&same)assert(Math.abs(L.h-same.h)<3&&(vertical||Math.abs(L.w-same.w)<3),tag('at rest it is the size of any tab ')+JSON.stringify({...L,same}));
    const rest=L;
    // Hover: it widens in the strip, grows downward in the list and the rail.
    await openTile();await until(tag('the open tab is in view'),async()=>{L=await layoutOf();return L.visible||pinned},2000);
    assert(L.inside&&L.apart&&L.minis.length===2,tag('open: two separate mini tabs inside the tab ')+JSON.stringify(L));
    assert(vertical?L.h>rest.h+20:L.w>rest.w+30,tag('it grows ')+JSON.stringify({rest,L}));
    // The mini tabs stand as the pages do: reading start first (top first in a list).
    const first=L.minis.find(m=>m.id===A),second=L.minis.find(m=>m.id===B);
    assert(vertical?first.y<second.y:(rtl?first.x>second.x:first.x<second.x),tag('the start pane is first ')+JSON.stringify(L.minis));
    const names=await js(`[...document.querySelectorAll('${TILE} .site-acc')].map(b=>[b.dataset.name,b.dataset.kTip||'',b.querySelector('.site-acc-name').offsetWidth>0,!!b.querySelector('.site-acc-icon').firstElementChild])`);
    assert.deepEqual(names.map(n=>n[0]).sort(),['Page t3','Page t7'],tag('each mini tab is named after its page'));
    const rows=vertical&&!icons&&!pinned;
    assert(names.every(n=>n[3]&&(rows?n[2]:n[1]===n[0])),tag('icon, and the name in the list or in the tip ')+JSON.stringify(names));
    // A press on a mini tab shows its page.
    await click(await box(`${TILE} [data-activate-member="${A}"]`));
    await until(tag('a mini tab activates its pane'),async()=>(await state()).active===A,3000);
    // Right click on a mini tab: the split menu, with «End split view».
    await openTile();await click(await box(`${TILE} [data-activate-member="${B}"]`),'right');
    await until(tag('right click on a mini tab opens the split menu'),()=>js(`!document.getElementById('tabContext').hidden&&!!document.querySelector('#tabContext > [data-tab-action="split-separate"]')`),3000);
    assert.equal(await js(`document.querySelector('#tabContext > [data-tab-action="split-separate"]').textContent.trim()`),await js(`t('kxSplitSeparate')`));
    await js('closeTabContext(true)');await away();
    // «End split view»: the row button in the list, the button after the mini tabs elsewhere. Both pages stay.
    await openTile();
    const end=rows?`${TILE} [data-activate-member="${A}"]`:null;
    if(end){move(await box(end));await pause(300)}
    const endButton=await box(end?`${TILE} .site-acc-detach[data-end-split="${A}"]`:`${TILE} .site-acc-add[data-end-split]`);
    assert(endButton&&endButton.w>4,tag('there is an «end split» button'));
    await click(endButton);
    await until(tag('end split: both pages are ordinary tabs again'),async()=>{const s=await state();return !s.split&&s.ids.includes(A)&&s.ids.includes(B)&&await js(`!document.querySelector('${TILE}')&&!!document.querySelector('#tabs [data-activate="${A}"]')&&!!document.querySelector('#tabs [data-activate="${B}"]')`)},4000);
    // The x of a mini tab closes its page; the other stays as an ordinary tab and is the one shown.
    for(const [victim,kept] of [['t7','t3'],['t3','t7']]){
     await build(pinned?8:30);const pair=await split('t3','t7',rtl),ids={t3:pair[0],t7:pair[1]};
     if(pinned){await js(`kinan.pinTab(${pair[0]},true)`);await pause(500)}
     await js(`kinan.activate(${ids[victim]})`);await away();await openTile();
     move(await box(`${TILE} [data-activate-member="${ids[victim]}"]`));await pause(300);
     await click(await box(`${TILE} [data-close-member="${ids[victim]}"]`));
     await until(tag('x on '+victim+' closes it and shows its partner'),async()=>{const s=await state();return !s.ids.includes(ids[victim])&&!s.split&&s.active===ids[kept]},4000)
      .catch(async e=>{throw Error(e.message+' '+JSON.stringify({s:await state(),ids}))});
     assert.equal(await js(`document.querySelectorAll('${TILE}').length`),0);
    }
    console.log('ok '+tag('one tab, opens in place, activate, menu, end split, close'));await away();
   }
   // Ctrl+W on the end pane (the next tab in order is NOT its partner) shows the partner.
   await build(8);let [A,B]=await split('t3','t7',rtl);await js(`kinan.activate(${B})`);await pause(300);
   await key('W',['control']);
   await until(`[${lang} ${mode}] Ctrl+W on a pane shows its partner`,async()=>{const s=await state();return !s.ids.includes(B)&&s.active===A},4000);
   // Closing a pane while another tab is shown leaves that tab shown.
   await build(8);[A,B]=await split('t3','t7',rtl);const other=await idOf('t1');await js(`kinan.activate(${other})`);await pause(300);await js(`kinan.closeTab(${B})`);await pause(500);
   assert.equal((await state()).active,other,'closing a hidden pane keeps the shown tab');
   // Keyboard: focus opens it, ArrowDown enters, Delete closes the page, Escape folds.
   await build(8);[A,B]=await split('t3','t7',rtl);await away();
   win.webContents.focus();await js(`document.querySelector('${TILE}').focus({focusVisible:true})`);await until('keyboard focus opens it',opened,3000);
   await key('Down');assert(await js(`document.activeElement.classList.contains('site-acc')`),'ArrowDown reaches a mini tab');
   await key('Escape');assert.equal(await opened(),false,'Escape folds it');
   await key('Down');for(let i=0;i<8&&!await js('document.activeElement.hasAttribute("data-end-split")');i++){win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});await pause(350)}
   assert(await js('document.activeElement.hasAttribute("data-end-split")'),'the keyboard reaches "end split"');const shown=(await state()).active;
   for(const type of ['keyDown','char','keyUp'])win.webContents.sendInputEvent({type,keyCode:type==='char'?'\r':'Enter'});await until('Enter on «end split» ends it',async()=>!(await state()).split,3000);assert.equal((await state()).active,shown,'and activates nothing else');
   // A split in a tab group stays one tab under the group's heading.
   await build(8);[A,B]=await split('t3','t7',rtl);await js(`kinan.splitView('group')`);await pause(700);
   let s=await state();assert(s.tabs.find(t=>t.id===A).tg&&s.tabs.find(t=>t.id===A).tg===s.tabs.find(t=>t.id===B).tg);
   assert.equal(await js(`document.querySelectorAll('#tabs .tab-group-heading').length+document.querySelectorAll('${TILE}.grouped').length`),2,'grouped split');
   // Dragging: the pair moves as one, and a tab dropped before it lands before BOTH pages (also when the end pane is shown).
   await build(8);[A,B]=await split('t3','t7',rtl);
   for(const shown of [A,B]){
    await js(`kinan.activate(${shown})`);await pause(300);
    const t1=await idOf('t1'),t8=await idOf('t8');
    await js(`kinan.reorderTab(${t8},${shown},false)`);await pause(300);
    let o=(await state()).ids;assert(o.indexOf(A)+1===o.indexOf(B)&&o.indexOf(t8)+1===o.indexOf(A),'dropped before the split tab '+JSON.stringify({o,A,B,t8}));
    await js(`kinan.reorderTab(${t8},${shown},true)`);await pause(300);
    o=(await state()).ids;assert(o.indexOf(A)+1===o.indexOf(B)&&o.indexOf(B)+1===o.indexOf(t8),'dropped after the split tab '+JSON.stringify({o,A,B,t8}));
    await js(`kinan.reorderTab(${shown},${t1},false)`);await pause(300);
    o=(await state()).ids;assert(o.indexOf(A)+1===o.indexOf(B)&&o.indexOf(B)+1===o.indexOf(t1),'the split tab dragged before t1 '+JSON.stringify({o,A,B,t1}));
   }
   // A pane that belongs to an accounts tab: the split tab holds the two pages, the other accounts keep their own tab.
   await build(8);const base=await idOf('t3');
   assert(await menus.add(base,'Work'),'add Work');await pause(600);
   const mate=(await state()).tabs.find(t=>t.g&&t.id!==base).id;
   await js(`kinan.activate(${base})`);await pause(200);assert((await js(`kinan.splitView('open',${await idOf('t7')},${rtl})`)).ok);await pause(800);
   assert.deepEqual(await js(`[document.querySelectorAll('${TILE}').length,[...document.querySelectorAll('${TILE} .site-acc')].map(b=>+b.dataset.activateMember).includes(${mate}),!!document.querySelector('#tabs .tab[data-activate="${mate}"]:not(.split-group)')]`),[1,false,true],`[${lang} ${mode}] split with an account tab`);
   await js(`kinan.splitView('close')`);
   await until('the accounts tab is whole again',()=>js(`document.querySelectorAll('#tabs .tab.site-group:not(.split-group) .site-acc').length===2`),3000);
   console.log(`ok [${lang} ${mode}] Ctrl+W, hidden pane, keyboard, group, drag order, accounts member`);
  }
  await setMode(false,false);
 }
 // Reopening a closed pane brings the page back as a tab; the private window draws the same tab.
 await build(6);const [A]=await split('t3','t5',false);await js(`kinan.closeTab(${A})`);await pause(400);await js('kinan.restoreTab()');
 await until('the closed pane reopens',async()=>(await state()).tabs.some(t=>t.u.endsWith('/t3')),4000);
 const first=win;await js('kinan.private()');
 await until('private window',async()=>{win=BrowserWindow.getAllWindows().find(w=>w!==first&&w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&browser.private&&!!browser.activeId')},20000);
 await js(`kinan.newTab(${JSON.stringify(url('p1'))})`);await pause(500);await js(`kinan.newTab(${JSON.stringify(url('p2'))})`);await pause(500);
 assert((await js(`kinan.splitView('open',${await idOf('p1')},false)`)).ok);
 await until('private split tab',()=>js(`document.querySelectorAll('${TILE} .site-acc').length===2`),4000);
 console.log('PASS split tab runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e);clearTimeout(deadline);server.close();app.exit(1)}})();
