'use strict';
// Live check of a multi-account site tile in the real shell, strip and vertical list, Arabic and English. Input goes through
// webContents.sendInputEvent (it never moves the system pointer) and the window sits off-screen, so it does not disturb anyone.
//  - drag: with the tile open in place (hover), a press on the tile keeps it and the shell as they are, and while a
//    tab is dragged the shell is never raised or lowered: either one re-parents the shell's view, which ends the OS drag (the
//    tile could not be dragged). The drop itself (synthetic drag events, the OS drag loop cannot be driven) moves the whole
//    group as one block, and another tab dropped on the tile's edge lands beside it;
//  - the x of the shown account's mini tab closes only that account; the rest stay one tile; Ctrl+Shift+T brings that account back into the tile;
//  - Ctrl+W closes only the shown account; with one account left the tile is a plain tab;
//  - the tab menu's "close all accounts" closes every account of the tile (a plain tab has no such row).
// Run: npm run check:site-tile
const {app,BrowserWindow,Menu}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-site-tile-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
// Off-screen and behind other windows it must still paint and take input.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(`<!doctype html><title>Page ${req.url.slice(1)}</title><body>${req.url}</body>`)}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x),y:Math.round(p.y)});
const mouse=(type,p)=>win.webContents.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),button:'left',clickCount:1});
async function click(p){move(p);await pause(80);mouse('mouseDown',p);await pause(50);mouse('mouseUp',p);await pause(150)}
const key=async(keyCode,modifiers)=>{win.webContents.focus();for(const type of ['rawKeyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers});await pause(400)};
const box=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height}})()`);
const state=()=>js('({ids:browser.tabs.map(t=>t.id),active:browser.activeId,tabs:browser.tabs.map(t=>({id:t.id,g:t.siteGroup,a:t.accountId,p:!!t.pinned,u:t.url}))})');
const deadline=setTimeout(()=>{console.error('FAIL site tile runtime deadline');app.exit(1)},240000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kinan.accountMenu==="function"')},30000);
 win.unmaximize();win.setBounds({x:process.platform==='linux'?0:-4000,y:40,width:1280,height:820});await pause(600);
 const port=server.address().port,url=n=>`http://127.0.0.1:${port}/${n}`;
 const menus=require('./account-menu-driver.js')(Menu,js,pause);
 for(const name of ['Work','Home'])assert((await js('kinan.accountCreate('+JSON.stringify(name)+')')).ok);
 // Fresh tabs t1..t6; t3 gets Work and Home, so the site has three accounts.
 async function build(){
  const old=(await state()).ids;
  for(let i=1;i<=6;i++)await js(`kinan.newTab(${JSON.stringify(url('t'+i))})`);
  for(const id of old)await js(`kinan.closeTab(${id})`);
  await until('tabs',async()=>(await state()).ids.length===6);await pause(400);
  const base=(await state()).tabs.find(t=>t.u.endsWith('/t3')).id;
  assert(await menus.add(base,'Work'),'add Work');await pause(400);
  assert(await menus.add(base,'Home'),'add Home');await pause(600);
  const gid=(await state()).tabs.find(t=>t.id===base).g;assert(gid,'the site group exists');
  return gid;
 }
 const membersOf=async gid=>(await state()).tabs.filter(t=>t.g===gid).map(t=>t.id);
 const idOf=async name=>(await state()).tabs.find(t=>t.u.endsWith('/'+name)).id;
 const span=(order,ids)=>{const at=ids.map(id=>order.indexOf(id)).sort((a,b)=>a-b);return{first:at[0],last:at.at(-1),whole:at.at(-1)-at[0]===ids.length-1}};
 // Synthetic drag: dragstart on the tile, then dragover/drop inside tile `onto`, 8px from its edge facing `toward` (measured after
 // the drag began, which shows the pin place). Returns the shell's overlay state sent to the main process before and during the drag.
 const dnd=(id,onto,toward)=>js(`(async()=>{const q=x=>document.querySelector('#tabs [data-activate="'+x+'"]'),A=q(${id}),dt=new DataTransfer(),v=document.getElementById('tabs').getAttribute('aria-orientation')==='vertical';
  const fire=(el,type,p)=>el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:p.x,clientY:p.y}));
  const before=lastOverlayOpen,r=A.getBoundingClientRect();fire(A,'dragstart',{x:r.left+r.width*.4,y:r.top+r.height/2});
  await new Promise(r=>setTimeout(r,250));const during=lastOverlayOpen,folded=!document.querySelector('#tabs .accounts-open');
  const T=q(${onto}).getBoundingClientRect(),B=q(${toward}).getBoundingClientRect();
  const pt=v?{x:(T.left+T.right)/2,y:B.top<T.top?T.top+8:T.bottom-8}:{x:B.left<T.left?T.left+8:T.right-8,y:(T.top+T.bottom)/2};
  const tgt=document.elementFromPoint(pt.x,pt.y)||document.body;fire(tgt,'dragover',pt);fire(tgt,'drop',pt);fire(A,'dragend',pt);
  return{before,during,folded}})()`);
 const opened=()=>js(`!!document.querySelector('#tabs .tab.site-group.accounts-open')`);
 const openTile=async sel=>{const b=await box(sel+' .site-symbol');for(let k=0;k<6&&!await opened();k++){move({x:b.x+k%2,y:b.y+300});await pause(80);move({x:b.x,y:b.y});await pause(450)}await until('the tile opens in place',opened,3000);await pause(250)};
 for(const lang of ['ar','en']){
  await js(`kinan.setLanguage(${JSON.stringify(lang)})`);await until('language',()=>js(`document.documentElement.lang===${JSON.stringify(lang)}`));await pause(400);
  for(const [mode,vertical] of [['strip',false],['list',true]]){
   await js(`pref.verticalTabs=${vertical};pref.verticalTabsIcons=false;save();kex.appearance();refresh()`);
   await until('mode',()=>js(`document.body.classList.contains('kx-vertical-tabs')===${vertical}`));await pause(600);
   const tag=s=>`[${lang} ${mode}] ${s}`;
   const gid=await build();let members=await membersOf(gid);
   const id1=await idOf('t1'),id5=await idOf('t5'),id6=await idOf('t6');
   await js(`kinan.activate(${id6})`);await pause(600);
   const rep=+await js(`document.querySelector('#tabs .tab.site-group').dataset.activate`),tileSel='#tabs .tab.site-group';
   // 1. Hover the tile: it opens in place, the shell is not raised. A press on the tile keeps it as it is.
   await openTile(tileSel);
   const press=await box(tileSel+' .site-symbol');move(press);await pause(100);mouse('mouseDown',press);await pause(250);
   assert.deepEqual(await js(`[!!document.querySelector('#tabs .accounts-open'),lastOverlayOpen===true]`),[true,false],tag('a press on the tile keeps it open and raises nothing'));
   // 2. The drag: the tile folds, the shell stays put until the drag ends, and the group moves as one block between t5 and t6.
   const d=await dnd(rep,id6,id5);mouse('mouseUp',press);move({x:640,y:600});
   assert(d.before===d.during&&d.before!==true&&d.folded,tag('during the drag the tile is folded and the shell is not re-parented ')+JSON.stringify(d));
   // after the drop the shell follows what is open again (a rail tip may still be up beside the list)
   await until(tag('after the drop the shell is synced again'),()=>js(`(()=>{const o=hasOpenOverlay()||!!document.getElementById('kinanSetup');return lastOverlayOpen===(o&&passiveOverlayOnly()?'passive':o)})()`),3000);
   await until(tag('the multi-account tile drags as one block between t5 and t6'),async()=>{const o=(await state()).ids,s=span(o,members);return s.whole&&o.indexOf(id5)+1===s.first&&s.last+1===o.indexOf(id6)},5000)
    .catch(async e=>{throw Error(e.message+' '+JSON.stringify({order:(await state()).ids,members,id5,id6}))});
   await pause(400);
   // 3. t1 dropped on the tile's edge that faces t5: it lands between t5 and the tile.
   await dnd(id1,rep,id5);
   await until(tag('a tab dropped on the tile edge lands right beside it'),async()=>{const o=(await state()).ids,s=span(o,members);return s.whole&&o.indexOf(id5)+1===o.indexOf(id1)&&o.indexOf(id1)+1===s.first},5000)
    .catch(async e=>{throw Error(e.message+' '+JSON.stringify({order:(await state()).ids,members,id1,id5}))});
   await pause(400);
   // 4. The x of the shown account's mini tab closes only that account.
   const shown=members[1],shownAcc=(await state()).tabs.find(t=>t.id===shown).a;await js(`kinan.activate(${shown})`);await pause(500);
   move({x:640,y:600});await pause(600);await openTile(tileSel);
   const mini=await box(tileSel+' [data-activate-member="'+shown+'"]');move(mini);await pause(300);
   const close=await box(tileSel+' [data-close-member="'+shown+'"]');
   assert(close&&close.w>4,tag('the mini tab has a close button'));
   await click(close);
   await until(tag('x closes only the shown account'),async()=>{const s=await state(),m=await membersOf(gid);return !s.ids.includes(shown)&&m.length===2&&m.every(id=>members.includes(id))},4000)
    .catch(async e=>{throw Error(e.message+' '+JSON.stringify(await state()))});
   await until(tag('the other two accounts are still one tile'),()=>js(`document.querySelectorAll('#tabs .tab.site-group').length===1&&document.querySelectorAll('#tabs .tab.site-group .site-acc').length===2`),3000);
   // 4b. Closing the shown account shows the site's other account (sami, 2026-11-25).
   {const s=await state(),now=s.tabs.find(t=>t.id===s.active);assert(now&&now.g===gid,tag('after closing an account the same site shows its other account ')+JSON.stringify({active:s.active,gid}))}
   move({x:600,y:500});await pause(700);
   // 5. Ctrl+Shift+T brings that account back, into the tile.
   await key('T',['control','shift']);
   await until(tag('reopening brings the closed account back into the tile'),async()=>{const m=await membersOf(gid);return m.length===3&&(await state()).tabs.find(t=>t.id===m.find(x=>!members.includes(x)))?.a===shownAcc},5000)
    .catch(async e=>{throw Error(e.message+' '+JSON.stringify(await state()))});
   await until(tag('drawn as one tile of three'),()=>js(`document.querySelectorAll('#tabs .tab.site-group').length===1&&document.querySelectorAll('#tabs .tab.site-group .site-acc').length===3`),3000);
   members=await membersOf(gid);
   // 6. Ctrl+W closes only the shown account; once more leaves one plain tab.
   await js(`kinan.activate(${members[0]})`);await pause(400);
   await key('W',['control']);
   await until(tag('Ctrl+W closes only the shown account'),async()=>{const m=await membersOf(gid);return m.length===2&&!m.includes(members[0])},4000);
   const left=await membersOf(gid);await js(`kinan.activate(${left[0]})`);await pause(400);
   await key('W',['control']);
   await until(tag('with one account left the tile is a plain tab'),async()=>{const s=await state();return(await membersOf(gid)).length===0&&s.ids.includes(left[1])&&!s.tabs.find(t=>t.id===left[1]).g},4000);
   await until(tag('no site tile is drawn'),()=>js(`document.querySelectorAll('#tabs .tab.site-group').length===0`),3000);
   // 7. The tab menu offers "close all accounts" on a tile, and it closes every account.
   const gid2=await build();
   // 7a. «Add an account» inside the open tile opens the native menu of free accounts under the button.
   if(!(await js(`(browser.accounts||[]).some(a=>a.name==='Extra')`)))assert((await js('kinan.accountCreate("Extra")')).ok);await pause(300);
   move({x:640,y:600});await pause(600);await openTile(tileSel);
   const menu=await menus.watch(async()=>click(await box(tileSel+' .site-acc-add')));
   const picks=menu.items.filter(x=>x.click).map(x=>x.label);
   assert.deepEqual(picks,['Extra'],tag('the menu offers exactly the free account'));
   menu.items.find(x=>x.click).click();menu.close();
   await until(tag('picking it adds the account to the tile'),async()=>(await membersOf(gid2)).length===4,4000);
   const all=await membersOf(gid2);
   const repId=+await js(`document.querySelector('#tabs .tab.site-group').dataset.activate`);
   const row=await js(`(()=>{showTabContext(${repId},300,300);const b=document.querySelector('#tabContext [data-tab-action="close-all-accounts"]');return b?b.textContent.trim():''})()`);
   assert.equal(row,await js(`t('accountCloseAll')`),tag('the tile menu has "close all accounts"'));
   await js(`document.querySelector('#tabContext [data-tab-action="close-all-accounts"]').click()`);
   await until(tag('"close all accounts" closes every account of the tile'),async()=>{const s=await state();return all.every(id=>!s.ids.includes(id))},4000);
   const plain=(await state()).ids[0];
   assert.equal(await js(`(()=>{showTabContext(${plain},300,300);const has=!!document.querySelector('#tabContext [data-tab-action="close-all-accounts"]');closeTabContext(true);return has})()`),false,tag('a plain tab has no "close all accounts"'));
   console.log('OK '+lang+' '+mode+': press keeps the tile open, no shell re-parent during a drag, tile moves as a block and takes a drop beside it, the mini tab x and Ctrl+W close the shown account, reopen rejoins, close all accounts');
  }
 }
 console.log('PASS site tile runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e);clearTimeout(deadline);server.close();app.exit(1)}})();
