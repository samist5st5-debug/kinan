'use strict';
// Live check of a site tab that opens in place: the horizontal strip, the expanded vertical list and the icon rail, in Arabic
// and English. Input goes through webContents.sendInputEvent (it never moves the system pointer) and the window sits off-screen.
// Run: npm run check:account-expand (KINAN_ACCT_SHOTS=<folder> saves accts-<mode>-<lang>.png while a tab is open).
const {app,BrowserWindow,Menu}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-account-expand-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(`<!doctype html><title>Page ${req.url.slice(1)}</title><body style="background:#fff">${req.url}</body>`)}).listen(0,'127.0.0.1');
require('../electron/main.js');
const shots=process.env.KINAN_ACCT_SHOTS||'';
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(50)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const at=p=>({x:Math.round(p.x),y:Math.round(p.y)});
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',...at(p)});
const mouse=(type,p,button='left')=>win.webContents.sendInputEvent({type,...at(p),button,clickCount:1});
async function click(p,button){move(p);await pause(80);mouse('mouseDown',p,button);await pause(50);mouse('mouseUp',p,button);await pause(200)}
const key=async(keyCode,modifiers=[])=>{win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode,modifiers});if(keyCode==='Return')win.webContents.sendInputEvent({type:'char',keyCode:'\r',modifiers});win.webContents.sendInputEvent({type:'keyUp',keyCode,modifiers});await pause(350)};
const state=()=>js('({active:browser.activeId,tabs:browser.tabs.map(t=>({id:t.id,g:t.siteGroup,a:t.accountId,u:t.url,m:!!t.muted}))})');
// Boxes of a tile and its parts, as the screen shows them.
const tile=g=>js(`(()=>{const e=document.querySelector('#tabs .tab[data-site="${g}"]');if(!e)return null;
 const B=n=>{if(!n)return null;const r=n.getBoundingClientRect(),s=getComputedStyle(n);return{x:r.left,y:r.top,w:r.width,h:r.height,r:r.right,b:r.bottom,cx:r.left+r.width/2,cy:r.top+r.height/2,shown:s.display!=='none'&&s.visibility!=='hidden'&&r.width>0&&+s.opacity>0}};
 const cells=[...e.querySelectorAll('.site-acc-cell')].map(c=>{const b=c.querySelector('.site-acc'),s=getComputedStyle(b);return{id:+b.dataset.activateMember,name:b.dataset.name,label:b.getAttribute('aria-label'),on:b.getAttribute('aria-pressed')==='true',box:B(b),ring:s.borderTopColor,ringWidth:parseFloat(s.borderTopWidth),radius:parseFloat(s.borderTopLeftRadius),
   acc:b.dataset.accColor,close:B(c.querySelector('.site-acc-close')),detach:B(c.querySelector('.site-acc-detach')),closeLabel:c.querySelector('.site-acc-close')?.getAttribute('aria-label'),nameBox:B(c.querySelector('.site-acc-name'))}});
 return{open:e.classList.contains('accounts-open'),box:B(e),symbol:B(e.querySelector('.site-symbol')),tileClose:B(e.querySelector('.tabclose')),count:B(e.querySelector('.tab-account-bar.is-segmented')),gradient:getComputedStyle(e.querySelector('.tab-account-bar.is-segmented')).backgroundImage,add:B(e.querySelector('.site-acc-add')),cells,rep:+e.dataset.activate}})()`);
const openGroups=()=>js(`[...document.querySelectorAll('#tabs .tab.accounts-open')].map(e=>e.dataset.site)`);
const others=g=>js(`[...document.querySelectorAll('#tabs .tab:not([data-site="${g}"])')].map(e=>{const r=e.getBoundingClientRect();return{id:+e.dataset.activate,x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}})`);
const rest=()=>({x:600,y:500});
async function leave(){move(rest());await until('it folds when the pointer leaves',async()=>!(await openGroups()).length,2500);await pause(250)}
async function hover(g,label){const t=await tile(g),p={x:t.symbol.cx,y:t.symbol.cy};move({x:p.x+1,y:p.y});await pause(40);move(p);
 await until(label+': hovering the tile opens it in place',async()=>(await tile(g)).open,2500);await pause(350);return p}
const inside=(p,b,pad=0)=>p.x>=b.x-pad&&p.x<=b.r+pad&&p.y>=b.y-pad&&p.y<=b.b+pad;
const within=(child,parent,pad=1)=>child.x>=parent.x-pad&&child.r<=parent.r+pad&&child.y>=parent.y-pad&&child.b<=parent.b+pad;
const overlapArea=(a,b)=>Math.max(0,Math.min(a.r,b.r)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.b,b.b)-Math.max(a.y,b.y));
async function shot(name){if(!shots)return;fs.mkdirSync(shots,{recursive:true});const img=await win.webContents.capturePage();fs.writeFileSync(path.join(shots,name+'.png'),img.toPNG())}
const deadline=setTimeout(()=>{console.error('FAIL account expand runtime deadline');app.exit(1)},420000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kinan.accountMenu==="function"')},30000);
 win.unmaximize();win.setBounds({x:process.platform==='linux'?0:-4000,y:40,width:1280,height:820});await pause(600);
 const port=server.address().port,url=(n,h='127.0.0.1')=>`http://${h}:${port}/${n}`;
 const menus=require('./account-menu-driver.js')(Menu,js,pause);
 for(const name of ['Work','Home'])assert((await js('kinan.accountCreate('+JSON.stringify(name)+')')).ok);
 // Tabs: t1, site A (three accounts), site B (two accounts), t4, t5.
 async function build(){
  const old=(await state()).tabs.map(t=>t.id);
  for(const [n,h] of [['t1'],['a'],['b','localhost'],['t4'],['t5']])await js(`kinan.newTab(${JSON.stringify(url(n,h))})`);
  for(const id of old)await js(`kinan.closeTab(${id})`);
  await until('tabs',async()=>(await state()).tabs.length===5);await pause(400);
  const id=async n=>(await state()).tabs.find(t=>t.u.endsWith('/'+n)).id;
  const a=await id('a'),b=await id('b');
  assert(await menus.add(a,'Work'));await pause(400);assert(await menus.add(a,'Home'));await pause(500);
  assert(await menus.add(b,'Work'));await pause(500);
  const s=await state(),A=s.tabs.find(t=>t.id===a).g,B=s.tabs.find(t=>t.id===b).g;assert(A&&B&&A!==B);
  await js(`kinan.activate(${await id('t5')})`);await pause(500);
  return{A,B};
 }
 const members=async g=>(await state()).tabs.filter(t=>t.g===g).map(t=>t.id);
 for(const lang of ['ar','en']){
  await js(`kinan.setLanguage(${JSON.stringify(lang)})`);await until('language',()=>js(`document.documentElement.lang===${JSON.stringify(lang)}`));await pause(400);
  for(const mode of ['horizontal','vexpanded','vicons']){
   const vertical=mode!=='horizontal',icons=mode==='vicons',rtl=lang==='ar';
   await js(`pref.verticalTabs=${vertical};pref.verticalTabsIcons=${icons};pref.verticalTabsHoverExpand=false;pref.look.density='normal';pref.look.radius='soft';save();kex.appearance();refresh()`);
   await until('mode',()=>js(`document.body.classList.contains('kx-vertical-tabs')===${vertical}&&document.body.classList.contains('kx-vertical-icons')===${icons}`));await pause(500);
   const tag=s=>`[${lang} ${mode}] ${s}`;
   move(rest());await pause(300);
   const {A,B}=await build();move(rest());await pause(600);
   // Only closed multi-account rows in the expanded vertical list show a segmented start edge.
   const idle=await tile(A);
   for(const [row,size] of [[idle,3],[await tile(B),2]]){
    assert.equal(row.cells.length,size,tag('account count'));
    assert(!row.open&&row.cells.every(c=>!c.box.shown&&!c.close.shown),tag('mini tabs hidden at rest'));
    assert.equal(row.count.shown,mode==='vexpanded',tag('segmented edge visibility'));
    if(mode==='vexpanded'){
     const bar=row.count;
     assert(within(bar,row.box)&&bar.h>0&&Math.abs(bar.w-3)<1&&Math.abs(rtl?bar.r-row.box.r:bar.x-row.box.x)<2,tag('bar at the logical start edge'));
     assert(row.gradient.startsWith('linear-gradient('),tag('account colours drawn as a segmented bar'));
    }
   }
   const plain=await js(`[...document.querySelectorAll('#tabs .tab:not(.site-group)')].filter(e=>e.getClientRects().length).map(e=>!!e.querySelector('.tab-account-bar')?.getClientRects().length)`);
   assert(plain.length&&plain.every(shown=>!shown),tag('single-account tabs have no bar'));
   if(mode==='horizontal')assert.deepEqual([Math.round(idle.box.w),Math.round(idle.box.h)],[40,40],tag('at rest the tile is the 40px square'));
   if(icons){const plain=(await others(A))[0];assert.deepEqual([Math.round(idle.box.w),Math.round(idle.box.h)],[plain.w,plain.h],tag('at rest the rail tile is like any other tile'))}
   // 1. Hover: open in place, the leading edge does not move and the pointer stays on the tile.
   const p=await hover(A,tag('open'));
   let t=await tile(A);
   assert.equal(t.cells.length,3,tag('three mini tabs'));
   assert(t.cells.every(c=>c.box.shown&&within(c.box,t.box)),tag('the mini tabs are inside the tab ')+JSON.stringify([t.box,t.cells.map(c=>c.box)]));
   assert(inside(p,t.box)&&inside(p,t.symbol,1),tag('the site icon stays under the pointer'));
   assert(Math.abs(t.box.y-idle.box.y)<=2&&Math.abs((vertical?t.box.x:rtl?t.box.r:t.box.x)-(vertical?idle.box.x:rtl?idle.box.r:idle.box.x))<=1||vertical&&Math.abs(t.box.y-idle.box.y)<=1,tag('the leading edge stays ')+JSON.stringify([idle.box,t.box]));
   if(mode==='horizontal'){assert(t.box.w>idle.box.w+60&&Math.abs(t.box.h-idle.box.h)<=1,tag('the strip tile grows sideways'));
    const xs=t.cells.map(c=>c.box.cx);assert(rtl?xs[0]>xs[2]:xs[0]<xs[2],tag('the accounts follow the reading direction'))}
   else{assert(t.box.h>idle.box.h+40&&Math.abs(t.box.w-idle.box.w)<=1,tag('the rail tab grows downward, as wide as before ')+JSON.stringify([idle.box,t.box]));
    const ys=t.cells.map(c=>c.box.cy);assert(ys[0]<ys[1]&&ys[1]<ys[2],tag('the accounts are stacked'));
    const after=(await others(A)).filter(o=>o.y>idle.box.y+10);assert(after.length&&after.every(o=>o.y>=t.box.b-1),tag('the items below are pushed down, not covered ')+JSON.stringify([t.box,after]))}
   for(const o of await others(A))assert(overlapArea(t.box,{x:o.x,y:o.y,r:o.x+o.w,b:o.y+o.h})<4,tag('no tab is covered'));
   if(mode==='vexpanded')assert(t.cells.every(c=>c.nameBox.shown&&c.box.w>t.box.w-90&&within(c.nameBox,c.box)&&Math.abs(c.nameBox.cy-c.box.cy)<=3&&c.nameBox.w>60),tag('rows fit the list width with the account name ')+JSON.stringify(t.cells.map(c=>[c.box.w,c.nameBox])));
   else assert(t.cells.every(c=>!c.nameBox?.shown),tag('icons only'));
   // Rings in the account colours.
   const colors=await js(`(()=>{const probe=document.createElement('i');document.body.append(probe);const out=[...document.querySelectorAll('#tabs .tab[data-site="${A}"] .site-acc')].map(b=>{probe.dataset.accColor=b.dataset.accColor;probe.style.color='var(--acc)';return getComputedStyle(probe).color});probe.remove();return out})()`);
   assert.deepEqual(t.cells.map(c=>c.ring),colors,tag('each ring is the account colour'));
   // At a fractional Windows scale a 2px border computes to a little under 2 (1.92 here).
   assert(t.cells.every(c=>c.ringWidth>=1.5)&&t.cells.every(c=>c.label===c.name&&c.closeLabel.includes(c.name)),tag('ring width and names ')+JSON.stringify(t.cells.map(c=>[c.ringWidth,c.label,c.name,c.closeLabel])));
   assert.equal(t.cells.filter(c=>c.on).length,0,tag('on a background tab no account is marked as the current one'));
   assert(t.cells.every(c=>!c.close.shown&&(!c.detach||!c.detach.shown)),tag('no x and no detach until a mini tab is hovered'));
   assert(!t.tileClose.shown&&!t.count.shown,tag('the tile x and the account edge give way to the mini tabs'));
   assert.equal(await js(`!!document.getElementById('tabPreview')?.checkVisibility?.()`),false,tag('no tab preview beside the open tab'));
   assert.equal(await js(`lastOverlayOpen===true`),false,tag('nothing raises the shell over the page'));
   // 2. Hover a mini tab: its x (above it), the name tip, and in the list the detach button.
   const second=t.cells[1],mini={x:second.box.cx,y:second.box.cy};move({x:mini.x+1,y:mini.y});await pause(60);move(mini);await pause(450);
   t=await tile(A);
   assert.deepEqual(t.cells.map(c=>c.close.shown),[false,true,false],tag('the x shows only on the hovered mini tab'));
   const x=t.cells[1].close;assert(within(x,t.box,1),tag('the x stays inside the tab (nothing clips it) ')+JSON.stringify([x,t.box]));
   if(mode==='vexpanded'){assert.deepEqual(t.cells.map(c=>c.detach.shown),[false,true,false],tag('a detach button on the hovered row'));assert(overlapArea(x,t.cells[1].detach)<1&&overlapArea(t.cells[1].detach,t.cells[1].nameBox)<1,tag('x, detach and name do not overlap'))}
   else{assert(x.cy<t.cells[1].box.cy,tag('the x sits above the mini tab'));assert(!t.cells[1].detach?.shown,tag('no detach button on icons'));
    await until(tag('the name shows as a tip'),()=>js(`(()=>{const h=document.getElementById('kHintTip');return !!h&&!h.hidden&&h.textContent===${JSON.stringify(t.cells[1].name)}})()`),2000)}
   assert(!inside({x:t.cells[1].box.cx,y:t.cells[1].box.cy},x),tag('the x leaves the middle of the mini tab free'));
   await shot('accts-'+mode+'-'+lang);
   // 3. Right click: the native menu with close and detach.
   {const m=await menus.watch(async()=>{await click(mini,'right')});
    assert(m&&m.items.length===2,tag('right click on a mini tab offers close and detach'));m.close()}
   await pause(300);if(!(await tile(A)).open)await hover(A,tag('again'));
   // 4. Click a mini tab: that account is shown, the tab stays open.
   t=await tile(A);const target=t.cells.find(c=>!c.on&&c.id!==t.rep)||t.cells[2];
   await click({x:target.box.cx,y:target.box.cy});
   await until(tag('a press on a mini tab shows that account'),async()=>(await state()).active===target.id);await pause(400);
   t=await tile(A);assert(t&&t.open&&t.cells.find(c=>c.id===target.id).on,tag('the tab stays open with the new account marked'));
   // 5. Moving about the strip keeps it open; leaving the strip folds it after a short delay.
   const other=(await others(A)).find(o=>o.id);const q={x:other.x+other.w/2,y:other.y+Math.min(other.h,40)/2};
   for(let i=0;i<14;i++){move({x:q.x+(i%2?4:-4),y:q.y});await pause(70)}
   assert.deepEqual(await openGroups(),[A],tag('while the pointer keeps moving in the strip nothing folds'));
   assert.equal(await js(`!!document.getElementById('tabPreview')?.checkVisibility?.()`),false,tag('and no preview shows beside it'));
   move(rest());await pause(60);assert.deepEqual(await openGroups(),[A],tag('a short delay before folding'));
   await leave();
   // 6. Switching from one open tab to another: the tab under the pointer does not move, and only one is open.
   const b0=await tile(B);
   for(const [from,to] of [[A,B],[B,A]]){
    await hover(from,tag('first'));const dst=await tile(to),pt={x:dst.symbol.cx,y:dst.symbol.cy};
    move({x:pt.x+1,y:pt.y});await pause(40);move(pt);
    const before=(await tile(to)).box;
    await until(tag('the second tab opens'),async()=>(await tile(to)).open,2500);await pause(450);
    const now=(await tile(to)).box,edge=b=>vertical?b.y:rtl?b.r:b.x;
    // 2px: the current tab rests slightly enlarged, and an open tab drops the enlargement (keeping the lift).
    assert(Math.abs(edge(now)-edge(before))<=2&&Math.abs(now.y-before.y)<=2,tag('the tab under the pointer does not move when switching ')+JSON.stringify([before,now]));
    assert.deepEqual(await openGroups(),[to],tag('one open tab at a time'));
    await leave();
   }
   const bAfter=await tile(B);assert(Math.abs(bAfter.box.x-b0.box.x)<=1&&Math.abs(bAfter.box.y-b0.box.y)<=1&&Math.abs(bAfter.box.w-b0.box.w)<=1,tag('folded again, everything is where it was'));
   // 7. Keyboard: focusing the tab opens it, Tab reaches a mini tab and its x, Enter switches, Escape folds.
   await js(`kinan.activate(${(await tile(A)).rep})`);await pause(500);
   win.webContents.focus();await pause(150);
   await js(`document.querySelector('#tabs .tab[data-site="${A}"]').focus({focusVisible:true})`);
   await until(tag('keyboard focus opens the tab'),async()=>(await tile(A)).open,2000);await pause(200);
   const focused=()=>js(`(()=>{const e=document.activeElement;return{cls:e.className,member:+(e.dataset.activateMember||e.dataset.closeMember||e.dataset.detachMember||0),shown:e.getBoundingClientRect().width>0}})()`);
   let seen=[];for(let i=0;i<8;i++){await key('Tab');const f=await focused();seen.push(f);if(/\bsite-acc\b/.test(f.cls)&&f.member!==(await state()).active)break}
   const f=seen.at(-1);assert(/\bsite-acc\b/.test(f.cls)&&f.shown,tag('Tab reaches the mini tabs ')+JSON.stringify(seen));
   assert((await tile(A)).cells.find(c=>c.id===f.member).close.shown,tag('the focused mini tab shows its x'));
   // A rebuild of the strip (here: mute) gives the keyboard back to the same mini tab.
   await js(`kinan.muteTab(${f.member},true)`);await pause(600);
   assert.equal((await focused()).member,f.member,tag('focus stays on the same mini tab after the strip repaints'));
   await js(`kinan.muteTab(${f.member},false)`);await pause(600);
   await key('Escape');await until(tag('Escape folds it'),async()=>!(await openGroups()).length,1500);
   assert.equal(await js(`document.activeElement?.dataset.site`),A,tag('and focus returns to the tab'));
   await key('Down');await until(tag('ArrowDown goes back in'),async()=>(await tile(A)).open&&/\bsite-acc\b/.test((await focused()).cls),1500);
   const first=(await focused()).member;await key(vertical?'Down':rtl?'Left':'Right');const next=(await focused()).member;
   assert(next&&next!==first,tag('arrows move between the mini tabs'));
   // Enter switches; the page takes the keyboard, as for any tab, and the tab folds.
   const wanted=(await state()).active===next?first:next;if(wanted===first)await key(vertical?'Up':rtl?'Right':'Left');
   await key('Return');await until(tag('Enter switches to the focused account'),async()=>(await state()).active===wanted);
   await until(tag('and the tab folds once the page has the keyboard'),async()=>!(await openGroups()).length,2500);
   await js(`document.activeElement?.blur()`);await pause(300);
   // 8. x on the visible account closes it and the tab shows another account.
   await hover(A,tag('close'));t=await tile(A);const shown=t.cells.find(c=>c.on);
   move({x:shown.box.cx,y:shown.box.cy});await pause(300);const cx=(await tile(A)).cells.find(c=>c.id===shown.id).close;
   await click({x:cx.cx,y:cx.cy});
   await until(tag('the x closes the visible account'),async()=>!(await state()).tabs.some(x=>x.id===shown.id));await pause(500);
   {const s=await state(),now=s.tabs.find(x=>x.id===s.active);assert(now&&now.g===A&&(await members(A)).length===2,tag('another account of the same tab is shown'))}
   // 9. Detach: the row button in the list, the native menu elsewhere.
   await leave();await hover(A,tag('detach'));t=await tile(A);const victim=t.cells[1];
   if(mode==='vexpanded'){move({x:victim.box.cx,y:victim.box.cy});await pause(300);const d=(await tile(A)).cells[1].detach;await click({x:d.cx,y:d.cy})}
   else assert(await menus.detach(victim.id));
   await until(tag('detach leaves two plain tabs'),async()=>{const s=await state();return(await members(A)).length===0&&s.tabs.some(x=>x.id===victim.id&&!x.g)});
   await until(tag('nothing stays open'),async()=>!(await openGroups()).length,2000);
   console.log('OK '+lang+' '+mode);
  }
  // The icon rail that expands on hover behaves as the expanded list.
  {const tag=s=>`[${lang} hover-expand] ${s}`;
   await js(`pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=true;save();kex.appearance();refresh()`);await pause(600);move(rest());await pause(500);
   const {A}=await build();move(rest());await pause(900);
   const idle=await tile(A);move({x:idle.symbol.cx,y:idle.symbol.cy});
   await until(tag('the rail expands and the tab opens as rows'),async()=>{const t=await tile(A);return await js(`document.body.classList.contains('kx-vtabs-peek')`)&&t.open&&t.cells.every(c=>c.nameBox.shown)},4000);
   move(rest());await until(tag('and folds with the rail'),async()=>!(await openGroups()).length&&!await js(`document.body.classList.contains('kx-vtabs-peek')`),3000);
   await js('pref.verticalTabsHoverExpand=false;save()');console.log('OK '+lang+' hover-expand');
  }
 }
 // Corners and density, reduced motion, mute, command bar.
 await js(`pref.verticalTabs=false;pref.verticalTabsIcons=false;save();kex.appearance();refresh()`);await pause(500);move(rest());await pause(300);
 const {A}=await build();move(rest());await pause(500);await hover(A,'looks');
 const look=async(radius,density)=>{await js(`pref.look.radius='${radius}';pref.look.density='${density}';applyTheme();kex.appearance()`);await pause(300);const t=await tile(A);return{r:t.cells[0].radius,w:Math.round(t.cells[0].box.w),fits:t.cells.every(c=>within(c.box,t.box))}};
 const sharp=await look('sharp','compact'),soft=await look('soft','normal'),round=await look('round','comfortable');
 assert(sharp.r<soft.r&&soft.r<round.r,'mini tabs follow the chosen corners '+JSON.stringify([sharp,soft,round]));
 assert(sharp.w<soft.w&&soft.w<round.w&&sharp.fits&&soft.fits&&round.fits,'and the chosen density '+JSON.stringify([sharp,soft,round]));
 await look('soft','normal');
 assert.notEqual(await js(`getComputedStyle(document.querySelector('#tabs .accounts-open .site-acc-cell')).animationName`),'none','mini tabs appear with a short motion');
 await js(`document.body.classList.add('kx-reduced-motion')`);
 assert.equal(await js(`getComputedStyle(document.querySelector('#tabs .accounts-open .site-acc-cell')).animationName`),'none','reduced motion: no animation');
 await js(`document.body.classList.remove('kx-reduced-motion')`);
 // Delete on a mini tab closes that account and the keyboard stays inside the site tab.
 {const rep=(await tile(A)).rep,victim=(await members(A)).find(id=>id!==rep);win.webContents.focus();await pause(150);
  await js(`document.querySelector('#tabs [data-activate-member="${victim}"]').focus({focusVisible:true})`);await key('Delete');
  await until('Delete closes the account',async()=>!(await state()).tabs.some(x=>x.id===victim));await pause(500);
  assert(await js(`!!document.activeElement?.closest('#tabs .tab[data-site="${A}"]')`),'after Delete the keyboard stays on the site tab: '+await js(`document.activeElement?.outerHTML.slice(0,80)`));
  await js(`document.activeElement.blur()`);await pause(200)}
 // A muted tab keeps its speaker (in the list and the rail: its sound pip), clear of the mini tabs.
 await leave();const rep=(await tile(A)).rep;await js(`kinan.muteTab(${rep},true)`);await pause(500);await hover(A,'mute');
 {const t=await tile(A),a=await js(`(()=>{const e=[...document.querySelectorAll('#tabs .accounts-open :is(.tab-audio,.tab-pip)')].find(n=>getComputedStyle(n).display!=='none');if(!e)return null;const r=e.getBoundingClientRect();return{x:r.left,y:r.top,r:r.right,b:r.bottom,w:r.width}})()`);
  assert(a&&a.w>8&&within(a,t.box,2)&&t.cells.every(c=>overlapArea(a,c.box)<1),'the speaker stays, clear of the mini tabs '+JSON.stringify([a,t.cells.map(c=>c.box)]))}
 await leave();
 // A full strip: the tab at its far end still shows every mini tab, with the site icon under the pointer, also after a switch.
 for(const lang of ['ar','en']){
  await js(`kinan.setLanguage(${JSON.stringify(lang)})`);await pause(500);move(rest());
  win.setBounds({x:win.getBounds().x,y:40,width:760,height:700});await pause(600);
  const keep=(await state()).tabs.map(t=>t.id);
  for(let i=0;i<14;i++)await js(`kinan.newTab(${JSON.stringify(url('crowd'+i))})`);
  const mine=await members(A);
  // Move the site tab to the end of the strip, then scroll the strip to it.
  await js(`kinan.reorderTab(${mine[0]},${(await state()).tabs.at(-1).id},true)`);await pause(500);
  await js(`kinan.activate(${(await state()).tabs[0].id})`);await pause(500);
  await js(`(()=>{const s=document.querySelector('#tabs .tabs-scroll'),t=document.querySelector('#tabs [data-site="${A}"]'),a=s.getBoundingClientRect(),b=t.getBoundingClientRect();s.scrollLeft+=document.documentElement.dir==='rtl'?b.left-a.left-6:b.right-a.right+6})()`);await pause(300);
  const p=await hover(A,lang+' crowded');
  const view=await js(`(()=>{const r=document.querySelector('#tabs .tabs-scroll').getBoundingClientRect();return{x:r.left,r:r.right,y:r.top,b:r.bottom}})()`);
  let t=await tile(A);
  assert(within(t.box,view,2)&&inside(p,t.box),'['+lang+'] crowded strip: the open tab is whole in view and still under the pointer '+JSON.stringify([p,t.box,view]));
  const before=t.box,c=t.cells.find(x=>!x.on);await click({x:c.box.cx,y:c.box.cy});await until('switch',async()=>(await state()).active===c.id);await pause(600);
  // 0.9.167 (owner 2026-12-06): the site tab here is muted, so once one of its tabs is current the open tile also draws its
  // speaker (tab-anatomy.css) and grows by the room the speaker takes (the icon's 27px end margin). That growth is the accepted design; anything
  // else (height, or growth beyond the speaker) is a jump, and the tile stays whole in view.
  t=await tile(A);const sp=await js(`(()=>{const e=[...document.querySelectorAll('#tabs .accounts-open .tab-symbol>.tab-audio')].find(n=>getComputedStyle(n).display!=='none'&&n.getBoundingClientRect().width>0);return e?parseFloat(getComputedStyle(e.parentElement).marginInlineEnd)||0:0})()`);
  assert(Math.abs(t.box.h-before.h)<=1&&Math.abs(t.box.w-before.w-sp)<=3&&within(t.box,view,2),'['+lang+'] crowded strip: nothing jumps after the switch beyond the shown speaker\'s room ('+sp+'px) '+JSON.stringify([before,t.box,view]));
  await leave();
  for(const id of (await state()).tabs.map(t=>t.id).filter(id=>!keep.includes(id)))await js(`kinan.closeTab(${id})`);
  await pause(500);
 }
 win.setBounds({x:win.getBounds().x,y:40,width:1280,height:820});await pause(600);
 // Command bar: detach the shown account.
 await js(`kinan.activate(${(await tile(A)).rep})`);await pause(500);
 const active=(await state()).active;
 assert.equal(await js(`kinan.accountDetach(${active})`),true);
 await until('the channel detaches',async()=>!(await state()).tabs.find(x=>x.id===active).g);
 assert.equal(await js(`kinan.accountDetach(${active})`),false,'a plain tab: nothing to detach');
 console.log('PASS account expand runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e);clearTimeout(deadline);server.close();app.exit(1)}})();
