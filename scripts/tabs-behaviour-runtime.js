'use strict';
// Live check that the tab strip is dependable with many tabs, in both layouts (top strip, side list, side icons) and both
// languages, driven with REAL input (sendInputEvent mouse and keys) so a lost click or an unreachable tab shows up:
//  - the side list scrolls (computed overflow-y auto, wheel works) with 60+ tabs;
//  - the current tab is brought into view on switch, Ctrl+1/9, Ctrl+Tab, a new tab, a mode switch and a group collapse;
//  - the side list shows names, and a group header shows its name, count and chevron;
//  - a click lands on the intended tab (close button, middle-click) even when the strip repaints between press and release;
//  - drag reorder, edge auto-scroll while dragging (the drag events are dispatched; the OS drag loop cannot be driven);
//  - pinned tiles never scroll (strip and list) and tiles never overlap; the new-tab button stays reachable;
//  - no scroll arrows anywhere; the rail's head holds tab search, + follows the last tab and stays whole at the rail's bottom once the list scrolls;
//  - round 8: + is one tile in strip and rail, one separator under pinned tiles, rail tips open beside the rail in one line (the × too, with its shortcut),
//    the accounts card (compact, hover, row preview, count badge in the rail), drag and drop by the pointer's place (gap, end, pin, unpin, account block),
//    tab-search rows (one active row for hover and keys), right-click coverage of the whole strip, and the speaker in the rail;
//  - right-click on an empty spot of the strip or the list opens the tab-strip menu, on a tab its own menu;
//  - the saved-groups popover shows names and a small square delete button;
//  - every loading tab wears the sweeping gradient outline (no spinner, no line), still under reduced motion;
//  - Ctrl+W closes every selected tab at once and Ctrl+Shift+T brings them back together.
// Run: npm run check:tabs-behaviour
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tabs-behaviour-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
// Native menus are recorded, not shown (a real popup would wait for a person): the tab-strip menu is the one with four or more rows.
const {Menu}=require('electron'),popped=[];Menu.prototype.popup=function(o){popped.push(this.items.map(i=>i.label||'-'));try{o&&o.callback&&o.callback()}catch{}};
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');const n=decodeURIComponent(req.url.slice(1))||'0';if(n.startsWith('hang'))return;if(n==='delay'){setTimeout(()=>res.end('<!doctype html><title>Delayed</title>ok'),2500);return}
 res.end(`<!doctype html><title>Tab ${n}</title><body style="margin:0;font:bold 30px sans-serif">Page ${n}</body>`)}).listen(0,'127.0.0.1');
// A window covered by another one stops painting on Windows: pixel reads then return the previous frame.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true).catch(e=>{throw Error(String(e&&e.message||e)+' in: '+code.trim().slice(0,160))});
const stripMenu=()=>js(`!!document.querySelector('#tabContext:not([hidden]) [data-strip-command]')`),closeStripMenu=()=>js('closeTabContext();true');
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v){if(process.env.TABS_VERBOSE)console.log('  ok',label);return v}}catch{}await pause(40)}throw Error('Timeout: '+label)}
const mouse=(type,p,button='left',modifiers=[])=>win.webContents.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),button,clickCount:1,modifiers});
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x),y:Math.round(p.y)});
async function click(p,button='left',modifiers=[]){move(p);await pause(60);mouse('mouseDown',p,button,modifiers);await pause(40);mouse('mouseUp',p,button,modifiers);await pause(120)}
const key=async(keyCode,modifiers=['control'])=>{win.webContents.focus();for(const type of ['rawKeyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers});await pause(250)};
const centre=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height}})()`);
// The current tab lies inside the list's visible box (the strip's, or the side list's).
const currentInView=()=>js(`(()=>{const c=document.querySelector('#tabs .tab.current'),box=(c&&c.closest('.tabs-scroll')||document.getElementById('tabs')).getBoundingClientRect();if(!c)return false;
 const r=c.getBoundingClientRect();return r.width>0&&r.left>=box.left-3&&r.right<=box.right+3&&r.top>=Math.max(0,box.top-6)&&r.bottom<=box.bottom+6})()`);
// Twice: the second scroll runs after the strip's width transition, so the layout is final when the next click is aimed.
const mustSee=async label=>{await until(label+': the current tab is in view',currentInView,3000).catch(async e=>{console.log('geometry',await js(`JSON.stringify([document.querySelector('#tabs .tab.current')?.getBoundingClientRect(),document.querySelector('#tabs .tabs-scroll').getBoundingClientRect(),document.querySelector('#tabs .tabs-scroll').scrollTop])`));throw e});await pause(400);await until(label+': and still in view once settled',currentInView,3000)};
// A close button only exists on screen while its tab is hovered; a 0x0 box would send the click to the window corner.
const closeBtn=async tabSel=>{for(let k=0;k<8;k++){const t=await centre(tabSel);move({x:t.x,y:t.y+120+k});await pause(100);move({x:t.x-3+k,y:t.y});await pause(250);const c=await centre(tabSel+' [data-close]');if(c&&c.w>4&&!(c.y<40&&(c.x<160||c.x>win.getContentBounds().width-160)))return c}throw Error('no close button on hover: '+tabSel+' '+await js(`JSON.stringify((()=>{const t=document.querySelector(${JSON.stringify(tabSel)}),c=t.querySelector('[data-close]'),r=t.getBoundingClientRect();return{rect:[r.left,r.top,r.width,r.height],hover:t.matches(':hover'),disp:c&&getComputedStyle(c).display,cr:c&&c.getBoundingClientRect().width,under:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.className,cur:t.className,body:document.body.className.slice(0,200),hov:[...document.querySelectorAll(':hover')].map(n=>n.id||n.className).slice(-3)}})())`))};
// A tab in the middle of the group (the earlier closes and drags may have changed which ids those are), keeping five members.
const member=async()=>js(`(async()=>{const g=browser.groups[0];const m=()=>browser.tabs.filter(t=>t.groupId===g.id);for(const t of browser.tabs.filter(t=>!t.pinned&&!t.groupId&&t.id!==browser.activeId).slice(0,Math.max(0,5-m().length)))await kinan.groupTab(t.id,g.id);await new Promise(r=>setTimeout(r,400));return m()[2].id})()`);
const state=()=>js('({n:browser.tabs.length,active:browser.activeId,ids:browser.tabs.map(t=>t.id),pinned:browser.tabs.filter(t=>t.pinned).map(t=>t.id)})');
const scrollerJs="document.querySelector('#tabs .tabs-scroll')";
// The strip's tiles as clipped by their scrolling part: none may overlap another where it can be seen (the pile-up at the strip's start).
const overlaps=()=>js(`(()=>{const sc=${scrollerJs},sb=sc.getBoundingClientRect();const seen=[];
 for(const e of document.querySelectorAll('#tabs .tab,#tabs .tab-group-heading')){const r=e.getBoundingClientRect();if(!(r.width>0&&r.height>0))continue;let L=r.left,R=r.right,T=r.top,B=r.bottom;
  if(sc.contains(e)){L=Math.max(L,sb.left);R=Math.min(R,sb.right);T=Math.max(T,sb.top);B=Math.min(B,sb.bottom)}
  if(R-L>1&&B-T>1)seen.push({L,R,T,B,id:e.dataset.activate||e.dataset.groupId})}
 const bad=[];for(let i=0;i<seen.length;i++)for(let j=i+1;j<seen.length;j++){const a=seen[i],b=seen[j];if(Math.min(a.R,b.R)-Math.max(a.L,b.L)>1&&Math.min(a.B,b.B)-Math.max(a.T,b.T)>1)bad.push(a.id+'/'+b.id)}return bad})()`);
const pinRects=()=>js(`[...document.querySelectorAll('#tabs .tabs-pins .tab')].map(e=>{const r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top)]})`);
const scrollTo=(vertical,end)=>js(`(()=>{const s=${scrollerJs},max=${vertical?'s.scrollHeight-s.clientHeight':'s.scrollWidth-s.clientWidth'},rtl=${!vertical}&&getComputedStyle(s).direction==='rtl';s.${vertical?'scrollTop':'scrollLeft'}=${end}?(rtl?-max:max):0;return Math.round(max)})()`);
const setMode=async(vertical,icons)=>{await js(`pref.verticalTabs=${vertical};pref.verticalTabsIcons=${icons};save();kex.appearance();refresh()`);
 await until('mode '+vertical+'/'+icons,()=>js(`document.body.classList.contains('kx-vertical-tabs')===${vertical}&&document.body.classList.contains('kx-vertical-icons')===${vertical&&icons}`));await pause(500)};
// Screenshots of the real window (BrowserWindow.capturePage) when TABS_SHOTS names a folder.
const shotDir=process.env.TABS_SHOTS;if(shotDir)fs.mkdirSync(shotDir,{recursive:true});
const snap=async(name,rect)=>{if(!shotDir)return;const img=await win.webContents.capturePage(rect);fs.writeFileSync(path.join(shotDir,name+'.png'),img.toPNG())};
// WCAG contrast of a control's ink (its computed colour, resolved to sRGB by a canvas) against what is really behind it: the most common
// colour of the real pixels in its box (anti-aliased hairlines never reach the full ink colour, so the pixels alone would understate it).
const lum=(r,g,b)=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
async function contrastOf(sel){
 const r=await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const b=e.getBoundingClientRect(),cv=document.createElement('canvas');cv.width=cv.height=1;const cx=cv.getContext('2d',{willReadFrequently:true});cx.fillStyle=getComputedStyle(e).color;cx.fillRect(0,0,1,1);const ink=[...cx.getImageData(0,0,1,1).data];return{x:Math.floor(b.left+3),y:Math.floor(b.top+3),width:Math.floor(b.width-6),height:Math.floor(b.height-6),ink}})()`);
 if(!r||r.width<4||r.height<4)return null;
 const ink=r.ink,img=await win.webContents.capturePage({x:r.x,y:r.y,width:r.width,height:r.height}),bmp=img.toBitmap(),votes=new Map();
 for(let i=0;i<bmp.length;i+=4){const k=(bmp[i+2]>>3)+','+(bmp[i+1]>>3)+','+(bmp[i]>>3);votes.set(k,(votes.get(k)||0)+1)}
 const [bk]=[...votes.entries()].sort((a,b)=>b[1]-a[1])[0],[br,bg,bb]=bk.split(',').map(v=>v*8+4),bl=lum(br,bg,bb);const far=lum(ink[0],ink[1],ink[2]);
 contrastOf.last='ink '+ink.slice(0,3)+' on '+[br,bg,bb];return (Math.max(bl,far)+.05)/(Math.min(bl,far)+.05);
}
// The tab strip's tiles that are loading: each has the outline ring, its sweep is a running animation, and no spinner or line remains.
const loadingState=()=>js(`(()=>{const out={ring:0,loading:0,anim:0,old:document.querySelectorAll('.tab-loading-wheel,.tab-loading-track,.tab-loading-bar').length,name:''};
 for(const t of document.querySelectorAll('#tabs .tab.is-loading')){out.loading++;const i=t.querySelector('.tab-loading-ring .ring-sweep');if(i){out.ring++;out.name=getComputedStyle(i).animationName;if(i.getAnimations().length)out.anim++}}return out})()`);
async function checkLoading(label,snapName,rect){
 const port=server.address().port,url=n=>`http://127.0.0.1:${port}/${n}`;
 await js(`kinan.newTab(${JSON.stringify(url('hang1'))})`);await js(`kinan.newTab(${JSON.stringify(url('hang2'))})`);   // the second is the current tab, the first stays in the background
 await until(label+': every loading tile wears the ring and its sweep runs',async()=>{const l=await loadingState();return l.loading>=2&&l.ring===l.loading&&l.anim===l.loading},10000);
 let l=await loadingState();assert.equal(l.old,0,label+': no spinner and no progress line any more');assert.equal(l.name,'kx-ring-turn',label+': the ring sweeps along its outline');
 assert.equal(await js(`!!(document.querySelector('#tabs .tab.current.is-loading .tab-loading-ring')&&document.querySelector('#tabs .tab.is-loading:not(.current) .tab-loading-ring'))`),true,label+': the current tab and a background tab both wear it');
 // No layout shift: a loading tile is the size of a quiet one, and the ring is out of the flow.
 const sizes=await js(`(()=>{const q=s=>document.querySelector(s).getBoundingClientRect();const a=q('#tabs .tab.is-loading:not(.current)'),b=q('#tabs .tab:not(.is-loading):not(.current):not(.pinned)'),ring=document.querySelector('.tab-loading-ring');return{dw:Math.abs(a.width-b.width),dh:Math.abs(a.height-b.height),pos:getComputedStyle(ring).position}})()`);
 assert(sizes.dw<1.5&&sizes.dh<1.5&&sizes.pos==='absolute',label+': the ring causes no layout shift '+JSON.stringify(sizes));
 if(snapName)await snap(snapName,rect);
 // Still under reduced motion: the ring stays as a static outline.
 await js(`document.body.classList.add('kx-reduced-motion')`);await until(label+': reduced motion keeps a still outline',async()=>{l=await loadingState();return l.ring===l.loading&&l.name==='none'&&l.anim===0},4000).catch(e=>{throw Error(e.message+' '+JSON.stringify(l))});
 await js(`document.body.classList.remove('kx-reduced-motion')`);await pause(100);
 // It stops cleanly when loading ends (a page that answers after 2.5 s), while the hanging pages keep theirs.
 await js(`kinan.newTab(${JSON.stringify(url('delay'))})`);
 await until(label+': the delayed page is loading too',async()=>(await loadingState()).loading>=3,6000);
 await until(label+': its ring is gone once it has loaded',async()=>{const x=await loadingState();return x.loading===2&&x.ring===2},9000);
 for(const id of await js(`browser.tabs.filter(t=>/\\/(hang|delay)/.test(t.url)).map(t=>t.id)`))await js(`kinan.closeTab(${id})`);
 await until(label+': no loading tile is left after closing them',async()=>(await loadingState()).loading===0,6000);
}
const deadline=setTimeout(()=>{console.error('FAIL tabs behaviour deadline');app.exit(1)},560000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(500);
 const port=server.address().port,W=win.getContentBounds().width,H=win.getContentBounds().height;
 // ---------- a few tabs, side list and side icons: arrows hidden, search and + right after the last tab, right-click on empty room ----------
 for(const n of [1,2])await js(`kinan.newTab(${JSON.stringify('http://127.0.0.1:'+port+'/'+n)})`);
 await until('three tabs',async()=>(await state()).n>=3,15000);
 for(const icons of [false,true]){
  const mode=icons?'icons':'list';await setMode(true,icons);
  assert.equal(await js(`!document.querySelector('.vtabs-arrows,#vtabsUp,#vtabsDown,#tabScrollLeft,#tabScrollRight')`),true,mode+': no scroll arrows anywhere');
  const g=await js(`(()=>{const R=s=>document.querySelector(s).getBoundingClientRect(),tabs=[...document.querySelectorAll('#verticalTabs .tabs-scroll .tab')],last=tabs[tabs.length-1].getBoundingClientRect(),plus=R('#newtab'),rail=R('#verticalTabs');
   return{gap:plus.top-last.bottom,searchInHead:!!document.querySelector('.vtabs-head #tabSearchButton'),plusInRail:!!document.querySelector('#verticalTabs #newtab'),railFree:rail.bottom-plus.bottom}})()`);
  assert(g.searchInHead&&g.plusInRail,mode+': tab search is back in the rail head and + is in the rail '+JSON.stringify(g));
  // The icon rail keeps 14px under its last tile for the current tile's corner speaker disc (owner 2026-12-06), so its gap is 6px more.
  assert(g.gap>=2&&g.gap<=(icons?30:24),mode+': + sits right after the last tab with a small gap '+JSON.stringify(g));
  assert(g.railFree>150,mode+': it is not pinned to the bottom of the rail while the list fits '+JSON.stringify(g));
  // A real right-click on the empty room below + opens the tab-strip menu (the shell's own menu).
  const free=await js(`(()=>{const t=document.getElementById('tabs').getBoundingClientRect(),plus=document.getElementById('newtab').getBoundingClientRect();return{x:t.left+t.width/2,y:(plus.bottom+t.bottom)/2}})()`);
  assert.equal(await js(`document.elementFromPoint(${free.x},${free.y}).id==='tabs'`),true,mode+': the spot below + is the list area itself');
  await click(free,'right');await until(mode+': right-click on empty room opens the tab-strip menu',stripMenu);
  await closeStripMenu();
  // On a tab the tab's own menu opens instead, not the strip's.
  const tile=await centre('#verticalTabs .tabs-scroll .tab');await click(tile,'right');
  await until(mode+': right-click on a tab opens the tab menu',()=>js(`!document.getElementById('tabContext').hidden`));assert.equal(await stripMenu(),false,mode+': the strip menu stays closed');
  await js(`closeTabContext(true)`);await pause(200);
  // The group is visible in Chrome's way as well: a head row keeps collapse and saved groups, nothing else.
  assert.equal(await js(`!!document.querySelector('.vtabs-head #tabSearchButton')`),true,mode+': the head row holds the search button');
 }
 await setMode(false,false);
 // 60 tabs: the first two pinned, five in a named group.
 for(let i=1;i<=60;i++){await js(`kinan.newTab(${JSON.stringify('http://127.0.0.1:'+port+'/'+i)})`);if(i%10===0)await pause(300)}
 await until('60 tabs',async()=>(await state()).n>=61,30000);
 let s=await state();
 await js(`kinan.pinTab(${s.ids[0]},true).then(()=>kinan.pinTab(${s.ids[1]},true))`);
 await js(`kinan.groupTab(${s.ids[20]},'new')`);await until('group',()=>js('(browser.groups||[]).length===1'));
 const gid=await js('browser.groups[0].id');
 for(const i of [21,22,23,24])await js(`kinan.groupTab(${s.ids[i]},${JSON.stringify(gid)})`);
 await pause(600);
 for(const lang of ['ar','en']){
  await js(`kinan.setLanguage(${JSON.stringify(lang)})`);await until('language',()=>js(`document.documentElement.lang===${JSON.stringify(lang)}`));
  await js('(browser.groups[0]&&kinan.updateGroup(browser.groups[0].id,{collapsed:false,name:"Group"}))');await pause(400);
  const tag=m=>lang+' '+m;
  s=await state();const last=s.ids[s.ids.length-1];
  // ---------- top strip ----------
  await setMode(false,false);
  assert.equal(await js(`document.getElementById('tabs').classList.contains('is-scrolling')&&${scrollerJs}.scrollWidth>${scrollerJs}.clientWidth+40`),true,tag('the top strip scrolls once tabs overflow'));
  assert.deepEqual(await overlaps(),[],tag('top: no tiles overlap at rest'));
  await js(`kinan.activate(${last})`);await mustSee(tag('top: last tab'));
  await key('1');await until(tag('Ctrl+1'),async()=>(await state()).active===s.ids[0]);await mustSee(tag('top: Ctrl+1'));
  await key('9');await until(tag('Ctrl+9'),async()=>(await state()).active===last);await mustSee(tag('top: Ctrl+9'));
  await key('Tab');await until(tag('Ctrl+Tab wraps'),async()=>(await state()).active!==last);await mustSee(tag('top: Ctrl+Tab'));
  // Pinned tiles stay put while the strip is scrolled to the end.
  await js(`kinan.activate(${last})`);await mustSee(tag('top: end'));
  assert.equal(await js(`(()=>{const p=document.querySelector('#tabs .tab.pinned'),b=document.getElementById('tabs').getBoundingClientRect();if(!p)return false;const r=p.getBoundingClientRect();return r.left>=b.left-1&&r.right<=b.right+1})()`),true,tag('a pinned tile stays in view at the scrolled end'));
  // Pinned tiles never move while the rest scrolls from one end to the other, and nothing overlaps at either end or in the middle.
  {await scrollTo(false,false);await pause(150);const startRects=await pinRects();assert(startRects.length>=2,tag('the pinned tiles are there'));
   assert.deepEqual(await overlaps(),[],tag('top: no overlap, scrolled to the start'));
   const max=await scrollTo(false,true);await pause(150);assert(max>200,tag('the strip really scrolls ('+max+'px)'));
   assert.deepEqual(await pinRects(),startRects,tag('top: pinned tiles stay put while the strip scrolls to its end'));
   assert.deepEqual(await overlaps(),[],tag('top: no overlap, scrolled to the end'));
   await js(`${scrollerJs}.scrollLeft=${scrollerJs}.scrollLeft/2`);await pause(150);
   assert.deepEqual(await pinRects(),startRects,tag('top: pinned tiles stay put mid-way'));assert.deepEqual(await overlaps(),[],tag('top: no overlap mid-way'));
   // The pinned block and the scrolling part are side by side, never one over the other.
   assert.equal(await js(`(()=>{const p=document.querySelector('#tabs .tabs-pins').getBoundingClientRect(),s=${scrollerJs}.getBoundingClientRect();return Math.min(p.right,s.right)-Math.max(p.left,s.left)<=14})()`),true,tag('the scrolling part starts where the pinned block ends'));
   await js(`kinan.activate(${s.ids[3]})`);await pause(300);await js(`kinan.activate(${last})`);await mustSee(tag('top: end again'))}
  // The window buttons are counted once: the free drag area is small, not 150px wider.
  const spacer=await js(`document.querySelector('#browserChrome .tabstrip .window-drag-spacer')?.getBoundingClientRect().width||0`);
  assert(spacer<110,tag('drag spacer is not inflated by a double count of the window buttons ('+spacer+'px)'));
  // New-tab button: reachable and a real click opens a tab, in view.
  const nb=await centre('#newtab');assert(nb&&nb.x>0&&nb.x<W&&nb.y>0&&nb.y<120,tag('new tab button is inside the window'));
  const before=(await state()).n;await click(nb);await until(tag('new tab by click'),async()=>(await state()).n===before+1);await mustSee(tag('top: new tab'));
  // Group collapse keeps the current tab and its header in view.
  s=await state();await js(`kinan.activate(${await member()})`);await mustSee(tag('top: group member'));
  await click(await centre('[data-group-toggle]'));await until(tag('collapsed'),()=>js('browser.groups[0].collapsed===true'));await pause(500);await mustSee(tag('top: after collapse'));
  assert.equal(await js(`(()=>{const h=document.querySelector('.tab-group-heading'),b=${scrollerJs}.getBoundingClientRect();if(!h)return false;const r=h.getBoundingClientRect();return r.left>=b.left-1&&r.right<=b.right+1})()`),true,tag('the group header stays in view after collapse'));
  await click(await centre('[data-group-toggle]'));await until(tag('expanded'),()=>js('browser.groups[0].collapsed===false'));await pause(500);await mustSee(tag('top: after expand'));
  // A click lands on the intended tab: hover a visible background tab, press its close button.
  const visibleBg=()=>js(`(()=>{const b=${scrollerJs}.getBoundingClientRect(); // the scrolling part only: pinned tiles are not in it
  const n=[...document.querySelectorAll('#tabs .tab:not(.current):not(.pinned)')].filter(t=>{const r=t.getBoundingClientRect();return r.left>b.left+10&&r.right<b.right-10});return n.map(t=>+t.dataset.activate)})()`);
  let vis=await visibleBg();assert(vis.length>=3,tag('several background tabs are visible'));
  let target=vis[1],n0=(await state()).n;
  await click(await centre(`#tabs [data-activate="${target}"]`).then(c=>({x:c.x,y:c.y})));  // press on the tile = activate it
  await until(tag('click activates'),async()=>(await state()).active===target);
  await js(`kinan.activate(${s.ids[2]})`);await pause(300);vis=await visibleBg();target=vis[Math.floor(vis.length/2)];
  move(await centre(`#tabs [data-activate="${target}"]`));await pause(200);
  // Tab anatomy: a background icon tile has no × (the whole tile opens the tab; middle-click, Ctrl+W or the menu close it).
  // Its × is the current tab's END slot, and the click guard ignores it for 400ms after the tab becomes current.
  assert.equal(await js(`getComputedStyle(document.querySelector('#tabs [data-activate="${target}"] [data-close]')).display`),'none',tag('a hovered background tile shows no ×'));
  await click(await centre(`#tabs [data-activate="${target}"]`));await until(tag('click activates the tile'),async()=>(await state()).active===target);await pause(500);
  await click(await closeBtn(`#tabs [data-activate="${target}"]`));
  await until(tag('close click hit the intended tab'),async()=>{const t=await state();return t.n===n0-1&&!t.ids.includes(target)});
  // Middle-click closes.
  await pause(300);vis=await visibleBg();target=vis[1];n0=(await state()).n;
  await click(await centre(`#tabs [data-activate="${target}"]`),'middle');
  await until(tag('middle-click closes'),async()=>{const t=await state();return t.n===n0-1&&!t.ids.includes(target)});
  // A repaint between press and release must not lose the click.
  await pause(300);vis=await visibleBg();target=vis[0];
  const pc=await centre(`#tabs [data-activate="${target}"]`);move(pc);await pause(60);mouse('mouseDown',pc);await pause(60);
  await js('lastTabPaintSignature=null;renderBrowser()');await pause(60);mouse('mouseUp',pc);
  await until(tag('a repaint between press and release keeps the click'),async()=>(await state()).active===target);
  // Drag reorder (drag events dispatched on the real elements) and edge auto-scroll.
  await pause(300);vis=await visibleBg();
  const moved=await js(`(async()=>{const a=${vis[0]},b=${vis[2]},ids=()=>browser.tabs.map(t=>t.id);const before=ids().indexOf(a)<ids().indexOf(b);
   const A=document.querySelector('#tabs [data-activate="'+a+'"]'),B=document.querySelector('#tabs [data-activate="'+b+'"]'),dt=new DataTransfer(),r=B.getBoundingClientRect();
   const fire=(el,type,x)=>el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:x,clientY:r.top+r.height/2}));
   fire(A,'dragstart',r.left);const R=B.getBoundingClientRect(); // starting a drag shows the pin zone and shifts the strip, so measure again
   const far=getComputedStyle(document.getElementById('tabs')).direction==='rtl'?R.left+1:R.right-1;fire(B,'dragover',far);fire(B,'drop',far);fire(A,'dragend',far);
   for(let i=0;i<40&&!(ids().indexOf(a)>ids().indexOf(b));i++)await new Promise(r=>setTimeout(r,100));return before&&ids().indexOf(a)>ids().indexOf(b)})()`);
  assert.equal(moved,true,tag('dropping a tab after another reorders it'));
  const scrolled=await js(`(()=>{const t=${scrollerJs},r=t.getBoundingClientRect(),a=document.querySelector('#tabs .tab:not(.pinned)'),dt=new DataTransfer();
   const x0=t.scrollLeft;a.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
   // The strip may already sit at one end: whichever edge still has room must scroll it.
   let best=0;for(const x of [r.left+4,r.right-4]){const s0=t.scrollLeft;for(let i=0;i<5;i++)t.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:x,clientY:r.top+10}));best=Math.max(best,Math.abs(t.scrollLeft-s0))}
   a.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}));return best})()`);
  assert(scrolled>20,tag('hovering at the edge while dragging scrolls the strip ('+scrolled+'px)'));
  // Right-click on the gap between two tiles (empty room of the strip) opens the tab-strip menu; on a tile, the tab menu.
  {await js(`kinan.activate(${s.ids[2]})`);await pause(300);
   const gap=await js(`(()=>{const sc=${scrollerJs},b=sc.getBoundingClientRect(),t=[...sc.querySelectorAll('.tab')].map(e=>e.getBoundingClientRect()).filter(r=>r.left>b.left+20&&r.right<b.right-20).sort((a,b)=>a.left-b.left);
    const x=(t[1].right+t[2].left)/2,y=t[1].top+t[1].height/2;return{x,y,hit:document.elementFromPoint(x,y)===sc}})()`);
   assert.equal(gap.hit,true,tag('the gap between two tiles is the strip itself'));
   await click(gap,'right');await until(tag('top: right-click on the strip opens the tab-strip menu'),stripMenu);await closeStripMenu();
   await click(await centre(`#tabs .tabs-scroll .tab`),'right');await until(tag('top: right-click on a tab opens the tab menu'),()=>js(`!document.getElementById('tabContext').hidden`));assert.equal(await stripMenu(),false,tag('top: the strip menu stays closed over a tab'));
   await js(`closeTabContext(true)`);await pause(200)}
  // Ctrl+W with several tabs picked (Ctrl+click) closes them all in one action; Ctrl+Shift+T brings them back together.
  {await pause(300);const pick=await js(`(()=>{const sc=${scrollerJs},b=sc.getBoundingClientRect();return [...sc.querySelectorAll('.tab:not(.current)')].filter(t=>{const r=t.getBoundingClientRect();return r.left>b.left+10&&r.right<b.right-10}).map(t=>+t.dataset.activate)})()`);
   assert(pick.length>=3,tag('three background tabs to pick'));
   const [A,B]=[pick[1],pick[2]];const st0=await state();
   await click(await centre(`#tabs [data-activate="${A}"]`),'left',['control']);await click(await centre(`#tabs [data-activate="${B}"]`),'left',['control']);
   const sel=await js('[...selectedTabs]');assert.equal(sel.length,3,tag('Ctrl+click picks tabs ('+sel+')'));assert(sel.includes(A)&&sel.includes(B)&&sel.includes(st0.active),tag('the picked tabs are the two clicked and the current one'));
   const urls=await js(`browser.tabs.filter(t=>${JSON.stringify(sel)}.includes(t.id)).map(t=>t.url).sort()`);
   await key('W');await until(tag('one Ctrl+W closes all three picked tabs'),async()=>{const t=await state();return t.n===st0.n-3&&sel.every(id=>!t.ids.includes(id))});
   const st1=await state();assert.deepEqual(st1.ids,st0.ids.filter(id=>!sel.includes(id)),tag('the other tabs are untouched and in order'));assert(st1.ids.includes(st1.active),tag('a remaining tab is current'));
   assert.equal(await js('selectedTabs.size'),0,tag('the selection is cleared'));
   await key('T',['control','shift']);await until(tag('one Ctrl+Shift+T reopens all three'),async()=>(await state()).n===st0.n);
   assert.deepEqual(await js(`browser.tabs.filter(t=>!${JSON.stringify(st1.ids)}.includes(t.id)).map(t=>t.url).sort()`),urls,tag('the reopened tabs are the closed ones'));
   // With nothing picked, Ctrl+W closes just the current tab and Ctrl+Shift+T reopens it.
   const st2=await state();await key('W');await until(tag('Ctrl+W alone closes the current tab only'),async()=>(await state()).n===st2.n-1);
   await key('T',['control','shift']);await until(tag('and it comes back'),async()=>(await state()).n===st2.n);s=await state()}
  // Loading tabs wear the sweeping outline, current or not.
  await checkLoading(tag('top'),'loading-'+lang+'-top',{x:0,y:0,width:W,height:60});
  // ---------- side list and side icons ----------
  for(const icons of [false,true]){
   const mode=icons?'icons':'list';
   s=await state();await js(`kinan.activate(${s.ids[s.ids.length-1]})`);await pause(300);
   await setMode(true,icons);await mustSee(tag(mode+': mode switch with the last tab current'));
   const css=await js(`(()=>{const t=document.querySelector('#verticalTabs .tabs-scroll');return{oy:getComputedStyle(t).overflowY,scroll:t.scrollHeight>t.clientHeight+20}})()`);
   assert.equal(css.oy,'auto',tag(mode+': the side list computes overflow-y auto'));assert(css.scroll,tag(mode+': the list is taller than its box'));
   // Pinned tiles stay at the top while the rest scrolls; nothing overlaps; the active tab is never under them.
   {await scrollTo(true,false);await pause(150);const top0=await pinRects();assert(top0.length>=2,tag(mode+': pinned tiles on top'));assert.deepEqual(await overlaps(),[],tag(mode+': no overlap at the top'));
    const max=await scrollTo(true,true);await pause(150);assert(max>200,tag(mode+': the list scrolls ('+max+'px)'));
    assert.deepEqual(await pinRects(),top0,tag(mode+': pinned tiles stay put while the list scrolls to its end'));assert.deepEqual(await overlaps(),[],tag(mode+': no overlap at the end'));
    assert.equal(await js(`(()=>{const p=document.querySelector('#tabs .tabs-pins').getBoundingClientRect(),s=${scrollerJs}.getBoundingClientRect();return s.top>=p.bottom-1})()`),true,tag(mode+': the scrolling part starts below the pinned block'));
    // + never leaves the rail: with the list scrolled to either end it is still whole inside the rail, right under the list, and no arrow exists.
    const plusGeo=()=>js(`(()=>{const R=e=>e.getBoundingClientRect(),rail=R(document.getElementById('verticalTabs')),sc=R(${scrollerJs}),p=R(document.getElementById('newtab'));
     return{inRail:p.width>20&&p.height>20&&p.left>=rail.left-1&&p.right<=rail.right+1&&p.top>=rail.top&&p.bottom<=rail.bottom+1,below:p.top>=sc.bottom-1,railFree:rail.bottom-p.bottom,over:${scrollerJs}.scrollHeight>${scrollerJs}.clientHeight}})()`);
    for(const at of [false,true]){await scrollTo(true,at);await pause(250);const pg=await plusGeo();assert(pg.over&&pg.inRail&&pg.below,tag(mode+': with the list scrolled to its '+(at?'end':'start')+' + is reachable, in the rail, under the list '+JSON.stringify(pg)))}
    assert.equal(await js(`!document.querySelector('.vtabs-arrows,#vtabsUp,#vtabsDown')`),true,tag(mode+': no scroll arrows'));
    // The controls read on every theme: search (head), + and the strip's own buttons against what is behind them (WCAG 3:1 for an icon).
    for(const [dark,accent] of [[false,'duskViolet'],[true,'duskViolet'],[false,'goldenHour'],[true,'goldenHour'],[false,'highNoon'],[true,'highNoon']]){
     await js(`pref.theme=${dark?"'midnight'":"'soft'"};pref.look.accent=${JSON.stringify(accent)};save();applyTheme();render()`);await pause(500);
     for(const sel of ['#tabSearchButton','#newtab']){const c=await contrastOf(sel);assert(c!=null&&c>=3,tag(mode+': '+sel+' contrast '+(c&&c.toFixed(2))+' ['+contrastOf.last+'] in '+(dark?'dark':'light')+' '+accent))}
    }
    await js(`pref.theme='soft';pref.look.accent='duskViolet';save();applyTheme();render()`);await pause(400);await scrollTo(true,true);await pause(200);
    await snap('rail-'+lang+'-'+mode+'-end',await js(`(()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect();return{x:Math.floor(r.left),y:0,width:Math.ceil(r.width),height:innerHeight}})()`));
   }
   // Tooltips of the rail open OUTSIDE it, toward the page: one line, the whole name, never clipped; and no «close tab» tip anywhere.
   {await js(`kinan.activate(${s.ids[s.ids.length-1]})`);await pause(300);await scrollTo(true,true);await pause(250);
    const tipOf=async()=>js(`(()=>{const t=document.getElementById('kHintTip'),r=document.getElementById('verticalTabs').getBoundingClientRect();if(!t||t.hidden)return null;const b=t.getBoundingClientRect();return{text:t.textContent,outside:document.documentElement.dir==='ltr'?b.left>=r.right-0.5:b.right<=r.left+0.5,inWindow:b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight,lines:Math.round((b.height-parseFloat(getComputedStyle(t).paddingTop)-parseFloat(getComputedStyle(t).paddingBottom))/parseFloat(getComputedStyle(t).lineHeight)),h:Math.round(b.height),ws:getComputedStyle(t).whiteSpace}})()`);
    const rows=await js(`(()=>{const sc=${scrollerJs},b=sc.getBoundingClientRect();return [...sc.querySelectorAll('.tab:not(.current)')].filter(t=>{const r=t.getBoundingClientRect();return r.top>b.top+30&&r.bottom<b.bottom-30}).map(t=>+t.dataset.activate)})()`);
    const sel=`#verticalTabs [data-activate="${rows[Math.floor(rows.length/2)]}"]`,full=await js(`document.querySelector(${JSON.stringify(sel)}).dataset.kTip`);
    let ti=null;for(let k=0;k<4&&!ti;k++){const c=await centre(sel);move({x:c.x-6,y:c.y});await pause(120);move(c);await pause(700);ti=await tipOf();if(!ti){move({x:W/2,y:H/2});await pause(400)}}
    assert(ti&&ti.text===full&&full.length>0&&ti.outside&&ti.inWindow,tag(mode+': the name tip shows the whole name outside the rail '+JSON.stringify(ti)+' '+full));
    assert(ti.ws==='nowrap'&&ti.lines<=1,tag(mode+': the tip is one line '+JSON.stringify(ti)));
    await snap('tooltip-'+lang+'-'+mode,await js(`(()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect();return{x:Math.max(0,Math.floor(r.left)-240),y:100,width:Math.ceil(r.width)+480,height:500}})()`));
    // It stays while the pointer rests (raising the shell must not make it blink away).
    await pause(900);assert(await tipOf(),tag(mode+': the tip stays while the pointer rests'));
    // The × names itself and its shortcut in a tip (B8 0cf7d4b7: «إغلاق التبويب (Ctrl+W)»), as every other button; it keeps its aria-label for screen readers.
    // An icon tile of the rail has no × (tab anatomy): the current tile's × is the one to check.
    const xSel=await js(`getComputedStyle(document.querySelector(${JSON.stringify(sel)}+' [data-close]')).display==='none'`)?'#verticalTabs .tab.current':sel;
    const cb=await closeBtn(xSel);move({x:cb.x-2,y:cb.y});await pause(100);move(cb);await pause(800);
    const tc=await tipOf();assert(tc&&/إغلاق التبويب|Close tab|إغلاق هذا|Close this/i.test(tc.text)&&tc.inWindow&&tc.lines<=1,tag(mode+': the × shows its «close tab» tip, whole, in one line '+JSON.stringify(tc)));
    assert.equal(await js(`[...document.querySelectorAll('#tabs .tabclose')].every(b=>!b.getAttribute('title')&&!!b.dataset.kTip&&!!b.getAttribute('aria-label'))`),true,tag(mode+': the × carries its tip (no native title) and its aria-label'));
    move({x:W/2,y:H/2});await pause(300)}
   // Right-click on the gap between two tiles of the list (empty room) opens the tab-strip menu.
   {const gap=await js(`(()=>{const sc=${scrollerJs},b=sc.getBoundingClientRect(),t=[...sc.querySelectorAll('.tab')].map(e=>e.getBoundingClientRect()).filter(r=>r.top>b.top+20&&r.bottom<b.bottom-20).sort((a,b)=>a.top-b.top),x=b.left+b.width/2,y=(t[1].bottom+t[2].top)/2;return{x,y,hit:document.elementFromPoint(x,y)===sc}})()`);
    assert.equal(gap.hit,true,tag(mode+': the gap between two rows is the list itself'));
    await click(gap,'right');await until(tag(mode+': right-click on the list opens the tab-strip menu'),stripMenu);await closeStripMenu()}
   // Loading tabs wear the sweeping outline in the list and on the icon rail too.
   await checkLoading(tag(mode),'loading-'+lang+'-'+mode,await js(`(()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect();return{x:Math.floor(r.left),y:0,width:Math.ceil(r.width),height:innerHeight}})()`));
   // The wheel scrolls it.
   // Real wheel input at the middle of the list: it must scroll in either direction from the middle.
   const list=await centre('#verticalTabs .tabs-scroll');const top=()=>js(`document.querySelector('#verticalTabs .tabs-scroll').scrollTop`);
   await js(`document.querySelector('#verticalTabs .tabs-scroll').scrollTop=500;window.__w=[];addEventListener('wheel',e=>window.__w.push(e.deltaY+':'+e.defaultPrevented+':'+(e.target.id||e.target.className)+':'+document.querySelector('#verticalTabs .tabs-scroll').scrollTop),{passive:true})`);await pause(400);const t0=await top();
   win.focus();win.webContents.focus();move(list);await pause(200);
   for(let k=0;k<8&&Math.abs((await top())-t0)<5;k++){move({x:list.x+(k%3),y:list.y+(k%2)});await pause(150);win.webContents.sendInputEvent({type:'mouseWheel',x:Math.round(list.x+(k%3)),y:Math.round(list.y+(k%2)),deltaX:0,deltaY:-300,wheelTicksY:-3,accelerationRatioY:1,hasPreciseScrollingDeltas:true,canScroll:true});await pause(500)}
   // A synthetic wheel is not always honoured by Chromium on this machine; then the check is that the wheel events arrive uncancelled and the list scrolls when told to (what the old clipped list refused).
   const wheelled=Math.abs((await top())-t0)>=5,seen=JSON.parse(await js('JSON.stringify(window.__w)'));
   await js(`document.querySelector('#verticalTabs .tabs-scroll').scrollTop=900`);await pause(200);const t1=await top();
   assert(wheelled||(seen.length>0&&seen.every(x=>x.split(':')[1]==='false')),tag(mode+': the wheel scrolls the side list '+JSON.stringify(seen)));
   assert(t1>=800,tag(mode+': the side list keeps a scroll position set from code ('+t1+')'));
   s=await state();
   await js(`kinan.activate(${s.ids[3]})`);await mustSee(tag(mode+': a tab near the top'));
   await js(`kinan.activate(${s.ids[s.ids.length-1]})`);await mustSee(tag(mode+': last'));
   await key('1');await until(tag(mode+' Ctrl+1'),async()=>(await state()).active===s.ids[0]);await mustSee(tag(mode+': Ctrl+1'));
   await key('9');await until(tag(mode+' Ctrl+9'),async()=>(await state()).active===s.ids[s.ids.length-1]);await mustSee(tag(mode+': Ctrl+9'));
   await key('Tab');await until(tag(mode+' Ctrl+Tab'),async()=>(await state()).active!==s.ids[s.ids.length-1]);await mustSee(tag(mode+': Ctrl+Tab'));
   await scrollTo(true,true);await pause(250);const nb2=await centre('#newtab');assert(nb2&&nb2.x>0&&nb2.x<W&&nb2.y>0&&nb2.y<H,tag(mode+': new tab button is inside the window'));
   const n1=(await state()).n;await click(nb2);await until(tag(mode+' new tab by click'),async()=>(await state()).n===n1+1);await mustSee(tag(mode+': new tab'));
   if(!icons){
    const named=await js(`(()=>{const c=document.querySelector('#verticalTabs #tabs .tab:not(.pinned)');const n=c.querySelector('.tabname');return n&&getComputedStyle(n).display!=='none'&&n.getBoundingClientRect().width>20&&n.textContent.trim().length>0})()`);
    assert.equal(named,true,tag('side list rows show the tab name'));
    await js(`kinan.activate(${await member()})`);await mustSee(tag('list: group member'));
    const head=await js(`(()=>{const h=document.querySelector('#verticalTabs .tab-group-heading');if(!h)return null;const o={};for(const k of ['.group-name','small','.group-chevron']){const e=h.querySelector(k);o[k]=!!e&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().width>0}return o})()`);
    assert(head&&head['.group-name']&&head['small']&&head['.group-chevron'],tag('group header shows name, count and chevron: '+JSON.stringify(head)));
    await click(await centre('#verticalTabs [data-group-toggle]'));await until(tag('list collapsed'),()=>js('browser.groups[0].collapsed===true'));await pause(500);await mustSee(tag('list: after collapse'));
    await click(await centre('#verticalTabs [data-group-toggle]'));await until(tag('list expanded'),()=>js('browser.groups[0].collapsed===false'));await pause(500);await mustSee(tag('list: after expand'));
    // Saved groups: a row shows the group's name and tab count, a click opens it, and × is a small square button.
    {await js(`saveGroupSession(browser.groups[0].id)`);await pause(700);
     const openMenu=async()=>{await click(await centre('#vtabsSaved'));await until(tag('the saved groups popover lists a group'),()=>js(`!document.getElementById('tabOverflowMenu').hidden&&document.querySelectorAll('#tabOverflowMenu .tab-saved-group').length>0`));await pause(300)};
     await openMenu();
     const row=await js(`(()=>{const g=document.querySelector('#tabOverflowMenu .tab-saved-group'),R=e=>e.getBoundingClientRect(),o=g.querySelector('[data-saved-group-open]'),n=g.querySelector('.tab-saved-name'),c=g.querySelector('.tab-saved-count'),d=g.querySelector('[data-saved-group-delete]');
      return{name:n.textContent.trim(),count:c.textContent.trim(),nameW:R(n).width,openW:R(o).width,total:R(g).width,dw:R(d).width,dh:R(d).height,rows:document.querySelectorAll('#tabOverflowMenu .tab-saved-group').length}})()`);
     assert(row.name==='Group'&&/\d/.test(row.count)&&row.nameW>30&&row.openW>row.total*.6,tag('a saved group shows its name and tab count: '+JSON.stringify(row)));
     assert(row.dw<=36&&row.dh<=36&&Math.abs(row.dw-row.dh)<=2,tag('its delete button is a small square: '+JSON.stringify(row)));
     const cd=await contrastOf('#tabOverflowMenu .tab-saved-delete');assert(cd!=null&&cd>=3,tag('the delete icon is readable ('+(cd&&cd.toFixed(2))+')'));
     await snap('saved-groups-'+lang,await js(`(()=>{const r=document.getElementById('tabOverflowMenu').getBoundingClientRect();return{x:Math.max(0,Math.floor(r.left)-10),y:Math.max(0,Math.floor(r.top)-10),width:Math.ceil(r.width)+20,height:Math.ceil(r.height)+20}})()`));
     const w0=BrowserWindow.getAllWindows().length;await click(await centre('#tabOverflowMenu [data-saved-group-open]'));await until(tag('clicking the row opens the saved group (in a window of its own)'),()=>BrowserWindow.getAllWindows().length>w0,8000);
     await pause(800);for(const w of BrowserWindow.getAllWindows())if(w!==win&&!w.isDestroyed())w.destroy();await pause(500);win.focus();win.webContents.focus();await openMenu();
     await click(await centre('#tabOverflowMenu [data-saved-group-delete]'));await until(tag('the × deletes the saved group'),()=>js(`document.querySelectorAll('#tabOverflowMenu .tab-saved-group').length===${row.rows-1}`));
     await js('closeTabOverflow()');await pause(300)}
    // Close click on the intended row.
    await js(`kinan.activate(${s.ids[5]})`);await pause(400);
    const row=await js(`(()=>{const b=document.querySelector('#verticalTabs .tabs-scroll').getBoundingClientRect();const n=[...document.querySelectorAll('#verticalTabs #tabs .tab:not(.current):not(.pinned)')].filter(t=>{const r=t.getBoundingClientRect();return r.top>b.top+10&&r.bottom<b.bottom-10});return +n[2].dataset.activate})()`);
    await js(`document.querySelector('#verticalTabs [data-activate="${row}"]').scrollIntoView({block:'center'})`);await pause(400);
    const n2=(await state()).n;move(await centre(`#verticalTabs [data-activate="${row}"]`));await pause(200);
    await click(await closeBtn(`#verticalTabs [data-activate="${row}"]`));
    await until(tag('list: close click hit the intended row'),async()=>{const t=await state();return t.n===n2-1&&!t.ids.includes(row)});
   }
  }
  await setMode(false,false);await mustSee(tag('back to the top strip'));
  console.log('OK tab strip '+lang+': scroll, active tab in view (switch, Ctrl+1/9, Ctrl+Tab, new, mode, group), names, group header, close/middle/lost click, drag reorder and edge scroll, pinned, new-tab button');
 }
 // ---------- round 8 (sami, 2026-11-25): + like the rail's, the accounts card and its row preview, tab drag and drop, tab-search rows, right-click everywhere on the strip, the speaker in the rail ----------
 {
  const build0=Menu.buildFromTemplate,{screen}=require('electron');
  // The OS cursor is where Chromium re-reads the pointer from when the shell is raised over the page: park it on the target too, or a hover card closes for a pointer that "left".
  const realMove=async p=>{const b=win.getContentBounds(),sp=screen.dipToScreenPoint({x:Math.round(b.x+p.x),y:Math.round(b.y+p.y)});require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-Command','Add-Type -Name W -Namespace K -MemberDefinition \'[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);\';[K.W]::SetCursorPos('+sp.x+','+sp.y+')']);move(p)};
  const order=()=>js('browser.tabs.map(t=>t.id)');
  // Leave a small, known set of tabs: the first six, then enough new ones for the rail to overflow.
  {const keep=(await state()).ids.slice(0,6);for(const id of (await state()).ids)if(!keep.includes(id))await js(`kinan.closeTab(${id})`);await pause(600);
   for(let i=1;i<=26;i++)await js(`kinan.newTab(${JSON.stringify('http://127.0.0.1:'+port+'/r8-'+i)})`);await until('r8 tabs',async()=>(await state()).n>=32,20000);await pause(500)}
  // Three accounts of one site: tab «r8-3» with Work and Home.
  const menus=require('./account-menu-driver.js')(Menu,js,pause);
  for(const name of ['Work','Home'])assert((await js('kinan.accountCreate('+JSON.stringify(name)+')')).ok);
  const base=await js(`browser.tabs.find(t=>t.url.endsWith('/r8-3')).id`);
  assert(await menus.add(base,'Work'),'add Work');await pause(500);
  const gid=await js(`browser.tabs.find(t=>t.id===${base}).siteGroup`);
  assert(await menus.add(await js(`browser.tabs.find(t=>t.siteGroup===${JSON.stringify(gid)}).id`),'Home'),'add Home');await pause(700);
  Menu.buildFromTemplate=build0; // the strip menu is recorded again
  const members=()=>js(`browser.tabs.filter(t=>t.siteGroup===${JSON.stringify(gid)}).map(t=>t.id)`);
  assert.equal((await members()).length,3,'the site has three accounts');
  const s8=await state();const pinnedId=s8.pinned[0];assert(pinnedId,'a pinned tab exists');
  await js(`kinan.activate(${s8.ids.filter(id=>!s8.pinned.includes(id)).at(-1)})`);await pause(400);
  // The synthetic drag: dragstart on the tile, dragover and drop at a point computed AFTER the drag began (it shows the pin place and shifts the strip).
  const dnd=(fromSel,ptCode)=>js(`(async()=>{const A=document.querySelector(${JSON.stringify(fromSel)}),dt=new DataTransfer();
   const fire=(el,type,p)=>el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:p.x,clientY:p.y}));
   const r=A.getBoundingClientRect();fire(A,'dragstart',{x:r.left+5,y:r.top+5});await new Promise(r=>setTimeout(r,80));
   const pt=(()=>{${ptCode}})();const tgt=document.elementFromPoint(pt.x,pt.y)||document.body;fire(tgt,'dragover',pt);
   const m=document.getElementById('tabDropMark'),mark=m&&!m.hidden?(b=>[Math.round(b.width),Math.round(b.height)])(m.getBoundingClientRect()):null;
   fire(tgt,'drop',pt);fire(A,'dragend',pt);return mark})()`);
  const pairOf=async()=>{const p=new Set(await plainTiles()),o=await order();for(let i=0;i<o.length-1;i++)if(p.has(o[i])&&p.has(o[i+1]))return[o[i],o[i+1]];return null};
  const plainTiles=()=>js(`[...document.querySelectorAll('#tabs .tabs-scroll .tab:not(.site-group):not(.grouped):not(.current)')].map(e=>+e.dataset.activate)`);
  const sel=id=>`#tabs [data-activate="${id}"]`;
  for(const lang of ['ar','en']){
   await js(`kinan.setLanguage(${JSON.stringify(lang)})`);await until('language',()=>js(`document.documentElement.lang===${JSON.stringify(lang)}`));await pause(400);
   const tag=m=>lang+' r8 '+m;
   // ---- the + button is one tile: the strip's looks exactly like the rail's ----
   await setMode(false,false);
   const plusProps=()=>js(`(()=>{const c=getComputedStyle(document.getElementById('newtab'));const px=v=>Math.round(parseFloat(v))+'px';return{h:px(c.height),w:px(c.width),radius:c.borderRadius,bg:c.backgroundColor,shadow:c.boxShadow,border:c.borderTopWidth}})()`);
   const hp=await plusProps();await setMode(true,false);const vp=await plusProps();
   // In the strip + and tab search are the two small 32px buttons (c275b45); in the rail + is a tile-high row. Both stay the same material.
   const sp=await (async()=>{await setMode(false,false);return js(`(()=>{const c=getComputedStyle(document.getElementById('tabSearchButton'));const px=v=>Math.round(parseFloat(v))+'px';return{h:px(c.height),w:px(c.width),radius:c.borderRadius}})()`)})();await setMode(true,false);
   assert.deepEqual({h:hp.h,w:hp.w,radius:hp.radius},{h:'32px',w:'32px',radius:'9px'},tag('+ in the strip is the small button '+JSON.stringify(hp)));
   assert.deepEqual(sp,{h:hp.h,w:hp.w,radius:hp.radius},tag('+ and tab search are the same button in the strip '+JSON.stringify([hp,sp])));
   assert.deepEqual({h:vp.h,radius:vp.radius},{h:'40px',radius:'12px'},tag('+ in the rail is a tile-high row '+JSON.stringify(vp)));
   for(const k of ['bg','shadow','border'])assert.equal(hp[k],vp[k],tag('+ has the same '+k+' in the strip and the rail '+JSON.stringify([hp,vp])));
   // ---- the open tab is whole in the rail: it is lifted (scaled), and the scrolling part must not cut its rim ----
   const openBefore=await js('browser.activeId');
   for(const [v,i] of [[true,false],[true,true]]){await setMode(v,i);
    await js(`kinan.activate(browser.tabs.filter(t=>!t.pinned)[1].id)`);await pause(700);
    const cut=await js(`(()=>{const n=document.querySelector('#verticalTabs #tabs .tabs-scroll .tab.current'),r=n.getBoundingClientRect(),a=n.closest('.tabs-scroll').getBoundingClientRect(),rail=document.getElementById('verticalTabs').getBoundingClientRect();return{left:r.left-a.left,right:a.right-r.right,railLeft:r.left-rail.left,railRight:rail.right-r.right,w:r.width}})()`);
    assert(cut.w>0&&Math.min(cut.left,cut.right,cut.railLeft,cut.railRight)>=-0.1,tag('the open tab is not cut at the sides of the '+(i?'icon ':'')+'rail '+JSON.stringify(cut)));}
   await js(`kinan.activate(${openBefore})`);await pause(400);
   // ---- the pinned tiles sit in their own quiet rounded container (no separator line), in the strip and in both rails ----
   for(const [v,i] of [[false,false],[true,false],[true,true]]){await setMode(v,i);
    const box=await js(`(()=>{const pins=document.querySelector('#tabs .tabs-pins'),cs=getComputedStyle(pins),a=getComputedStyle(pins,'::after'),row=document.querySelector('#tabs .tabs-scroll .tab'),pr=pins.getBoundingClientRect(),rr=row&&row.getBoundingClientRect();return{has:!!pins.querySelector('.tab.pinned'),line:a.content!=='none',shade:cs.backgroundColor!=='rgba(0, 0, 0, 0)',radius:parseFloat(cs.borderRadius)>0,width:rr?Math.abs(pr.width-rr.width):0}})()`);
    assert(box.has&&box.shade&&box.radius&&!box.line&&(!v||box.width<=1),tag((v?(i?'icons':'list'):'strip')+': pinned tiles sit in a shaded rounded container, no separator '+JSON.stringify(box)))}
   // ---- the open tab took the room for its own controls: a pill in the strip; in the icon rail one tile with the × on its corner (G5) ----
   const pillOf=()=>js(`(()=>{const t=document.querySelector('#tabs .tab.current'),r=t.getBoundingClientRect(),c=t.querySelector('.tabclose'),cr=c&&c.getBoundingClientRect(),a=t.querySelector('.tab-audio'),ar=a&&a.getBoundingClientRect(),tile=parseFloat(getComputedStyle(document.getElementById('tabs')).getPropertyValue('--tab-tile'))||40;const inside=b=>!!b&&b.left>=r.left-1&&b.right<=r.right+1&&b.top>=r.top-1&&b.bottom<=r.bottom+1;return{tile,wide:r.width/tile,tall:r.height/tile,close:c?getComputedStyle(c).display!=='none'&&inside(cr):false,audio:!a||inside(ar),corner:c&&getComputedStyle(c).display!=='none'?Math.round(Math.hypot(cr.left+cr.width/2-(document.documentElement.dir==='rtl'?r.left:r.right),cr.top+cr.height/2-r.top)*10)/10:null}})()`);
   await setMode(false,false);await js(`kinan.activate(browser.tabs.filter(t=>!t.pinned)[0].id)`);await pause(700);
   const hp2=await pillOf();
   assert(hp2.wide>1.6&&hp2.wide<2&&hp2.close&&hp2.audio,tag('strip: the open tab is a pill with its speaker and × inside '+JSON.stringify(hp2)));
   await setMode(true,true);await pause(500);
   const ip2=await pillOf();
   // UI audit G5 (ui/tab-anatomy.css): the rail's current tile keeps the size of the others; its × sits over the tile's corner.
   // Owner 2026-12-06: its × is an 18px disc centred on the top END corner (half outside the tile), the speaker on the bottom one (check:rail-corner-controls).
   assert(ip2.tall>0.9&&ip2.tall<1.1&&ip2.corner!=null&&ip2.corner<=2&&ip2.audio,tag('icon rail: the open tab keeps the tile size, its × centred on the top end corner '+JSON.stringify(ip2)));
   // ---- right-click on ANY empty spot of the strip: every point that is not a drag region and not a control is handled by the page, the drag regions by the window's system menu ----
   await setMode(false,false);await js(`kinan.activate(${s8.ids[2]})`);await pause(300);
   const cov=await js(`(()=>{const regions=[...document.querySelectorAll('*')].filter(e=>{const v=getComputedStyle(e).webkitAppRegion;return v==='drag'||v==='no-drag'});
    const isDrag=(x,y)=>{let d=false;for(const e of regions){const r=e.getBoundingClientRect();if(x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom)d=getComputedStyle(e).webkitAppRegion==='drag'}return d};
    const strip=document.querySelector('#browserChrome .tabstrip').getBoundingClientRect(),bad=[];let drag=0,page=0;
    for(let y=Math.ceil(strip.top)+3;y<strip.bottom-1;y+=9)for(let x=2;x<innerWidth-2;x+=17){const el=document.elementFromPoint(x,y);if(!el)continue;if(isDrag(x,y)){drag++;continue}
     if(el.closest('button,input,.tab,.tab-group-heading,.window-controls'))continue;
     const ev=new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:x,clientY:y});el.dispatchEvent(ev);closeTabContext(true);if(ev.defaultPrevented)page++;else bad.push([x,y,el.className||el.id].join(':'))}
    return{drag,page,bad:bad.slice(0,8),nbad:bad.length}})()`);
   await pause(300);
   assert(cov.nbad===0&&cov.page>20,tag('every empty page-handled point of the strip opens the strip menu '+JSON.stringify(cov)));
   {await closeStripMenu();win.emit('system-context-menu',{preventDefault(){}});await until(tag('the window system menu on a drag region opens the strip menu'),stripMenu);await closeStripMenu()}
   // Real right-clicks: before the first tile, after the last, and on the spacer (drag region: the OS delivers it as the system menu, emitted above).
   {const geo=await js(`(()=>{const sc=${scrollerJs}.getBoundingClientRect(),t=document.getElementById('tabs').getBoundingClientRect(),sp=document.querySelector('.window-drag-spacer').getBoundingClientRect();return{t:[t.left,t.right],spacer:sp.width}})()`);assert(geo.spacer>20,tag('the drag spacer exists '+JSON.stringify(geo)))}
   // ---- a site tile: it opens in place on hover instead of the preview ----
   for(const [mode,v,ic] of [['strip',false,false],['list',true,false],['icons',true,true]]){
    await setMode(v,ic);await js(`pref.tabHoverPreview=true;save();syncTabPictures()`);await js(`kinan.activate(${s8.ids.filter(id=>!s8.pinned.includes(id)).at(-1)})`);await pause(400);
    const m8=tag(mode);
    const tileSel='#tabs .tab.site-group';await js(`document.querySelector('${tileSel}').scrollIntoView({block:'center',inline:'center'})`);await pause(300);
    // (b) the site's accounts: since the tab anatomy (0.9.165, check:tab-anatomy) the tile carries no count bubble, it draws one
    // arc of its edge per account; the tile stands for the site's three account tabs.
    const badge=await js(`(()=>{const t=document.querySelector('${tileSel}'),g=browser.tabs.find(x=>x.id===+t.dataset.activate)?.siteGroup;return{bubble:!!t.querySelector('.site-count'),members:g?browser.tabs.filter(x=>x.siteGroup===g).length:0}})()`);
    assert(!badge.bubble&&badge.members===3,m8+': the multi-account tile stands for its three accounts, with no count bubble '+JSON.stringify(badge));
    // (d) hover opens the tab in place (its geometry: check:account-expand), and the ordinary preview never shows with it
    const sg=await centre(tileSel+' .site-symbol');await realMove({x:sg.x+3,y:sg.y});await pause(80);await realMove(sg);
    await until(m8+': hovering the tile opens it in place',()=>js(`!!document.querySelector('#tabs .tab.accounts-open')`),4000);
    await pause(700);assert.equal(await js(`!!document.querySelector('#tabs .tab.accounts-open')&&!document.getElementById('tabPreview')?.checkVisibility?.()`),true,m8+': the tab stays open and the hover preview is not shown with it');
    await snap('accounts-'+lang+'-'+mode,await js(`(()=>{const t=document.querySelector('#tabs .accounts-open').getBoundingClientRect(),l=Math.max(0,Math.floor(t.left-12)),tp=Math.max(0,Math.floor(t.top-12));return{x:l,y:tp,width:Math.min(innerWidth,Math.ceil(t.right+12))-l,height:Math.min(innerHeight,Math.ceil(t.bottom+12))-tp}})()`));
    await realMove({x:W/2,y:H*.7});await until(m8+': the tab folds when the pointer leaves',()=>js(`!document.querySelector('#tabs .tab.accounts-open')`),4000);
    // after the tab folds the ordinary preview waits about a second
    const other=await centre('#tabs .tab:not(.site-group):not(.current):not(.pinned)');await realMove({x:other.x+2,y:other.y});await pause(100);await realMove(other);await pause(750);
    assert.equal(await js(`!document.getElementById('tabPreview')||document.getElementById('tabPreview').hidden`),true,m8+': the hover preview waits after a card closed');
    await realMove({x:W/2,y:H*.7});await pause(300);await js(`pref.tabHoverPreview=false;save();syncTabPictures()`);
   }
   // ---- drag and drop: the slot comes from the pointer's place, in all three layouts ----
   for(const [mode,v,ic] of [['strip',false,false],['list',true,false],['icons',true,true]]){
    await setMode(v,ic);const d8=tag('dnd '+mode);
    await js(`kinan.activate(${s8.ids.filter(id=>!s8.pinned.includes(id)).at(-1)})`);await pause(400);
    await scrollTo(v,false);await pause(250);
    // A tile dropped on the gap between two others lands exactly between them (it used to go to the end).
    let t=await plainTiles();let [B,C]=await pairOf(),A=t.filter(x=>x!==B&&x!==C)[3];
    // In the strip the two may stand in either screen order; the gap between their facing edges is what the code reads.
    const faceGap=(a,b)=>`const A=document.querySelector('#tabs [data-activate="${a}"]').getBoundingClientRect(),B=document.querySelector('#tabs [data-activate="${b}"]').getBoundingClientRect();return ${v}?{x:(A.left+A.right)/2,y:(Math.min(A.bottom,B.bottom)+Math.max(A.top,B.top))/2}:{x:(Math.min(A.right,B.right)+Math.max(A.left,B.left))/2,y:(A.top+A.bottom)/2}`;
    const mk=await dnd(sel(A),faceGap(B,C));
    assert(mk&&(v?mk[1]===3:mk[0]===3),d8+': a clear drop bar shows between the two tiles '+JSON.stringify(mk));
    await until(d8+': dropped on the gap lands between the two tiles',async()=>{const o=await order();return o.indexOf(B)+1===o.indexOf(A)&&o.indexOf(A)+1===o.indexOf(C)},4000);
    assert.equal(await js(`document.getElementById('tabDropMark').hidden`),true,d8+': the bar is gone after the drop');
    // Dropped on the empty room past the last tile (the strip's spacer, or the + under a scrolled list): the end of the unpinned tabs.
    await pause(300);await scrollTo(v,true);await pause(300);t=await plainTiles();A=t[1];
    const endPt=v?`const p=document.getElementById('newtab').getBoundingClientRect();return{x:(p.left+p.right)/2,y:(p.top+p.bottom)/2}`:`const p=document.querySelector('#browserChrome .window-drag-spacer').getBoundingClientRect();return{x:(p.left+p.right)/2,y:(p.top+p.bottom)/2}`;
    await dnd(sel(A),endPt);
    await until(d8+': dropped past the last tile goes to the end',async()=>{const o=await order(),un=(await state()).ids.filter(id=>!s8.pinned.includes(id));return o.at(-1)===A||un.at(-1)===A},4000);
    // Pinned -> out of the pinned block unpins and lands on the gap; unpinned -> into the pinned block pins.
    await scrollTo(v,false);await pause(300);[B,C]=await pairOf();
    await dnd(sel(pinnedId),faceGap(B,C));
    await until(d8+': a pinned tile dropped among the others is unpinned there',async()=>{const o=await order(),p=await js(`browser.tabs.find(t=>t.id===${pinnedId}).pinned`);return !p&&o.indexOf(B)+1===o.indexOf(pinnedId)&&o.indexOf(pinnedId)+1===o.indexOf(C)},4000);
    await pause(300);
    await dnd(sel(pinnedId),`const p=document.querySelector('#tabs .tabs-pins').getBoundingClientRect();return{x:(p.left+p.right)/2,y:(p.top+p.bottom)/2}`);
    await until(d8+': an unpinned tile dropped on the pin place is pinned',()=>js(`browser.tabs.find(t=>t.id===${pinnedId}).pinned===true`),4000);
    await pause(300);
    // A multi-account tile moves as one block, like any other tab.
    await scrollTo(v,false);await pause(300);[B,C]=await pairOf();
    const rep=await js(`document.querySelector('#tabs .tab.site-group').dataset.activate`);
    await dnd(`#tabs .tab.site-group`,faceGap(B,C));
    await until(d8+': the multi-account tile moves as one block to the gap',async()=>{const o=await order(),m=(await members()).map(id=>o.indexOf(id)).sort((a,b)=>a-b);return m[2]-m[0]===2&&m[0]===o.indexOf(B)+1&&m[2]+1===o.indexOf(C)},4000);
    assert(rep,d8+': the multi-account tile exists');
    await setMode(v,ic);
   }
   // ---- tab search: ONE active row for pointer and keyboard ----
   for(const [mode,v,ic] of [['strip',false,false],['list',true,false]]){
    await setMode(v,ic);await js(`kinan.activate(${s8.ids[2]})`);await pause(300);const q8=tag('search '+mode);
    const cur=(await state()).active;
    await click(await centre('#tabSearchButton'));await until(q8+': the tab search opens',()=>js(`!document.getElementById('tabOverflowMenu').hidden&&document.querySelectorAll('#tabOverflowMenu [data-overflow-tab]').length>5`));await pause(300);
    const act=()=>js(`[...document.querySelectorAll('#tabOverflowMenu .is-active')].map(e=>e.dataset.overflowTab||e.dataset.overflowClosed||e.dataset.savedGroupOpen)`);
    let a=await act();assert.equal(a.length,1,q8+': one active row to begin with '+JSON.stringify(a));assert.equal(String(a[0]),String(cur),q8+': it starts on the current tab');
    const box=await js(`(()=>{const m=document.getElementById('tabOverflowMenu').getBoundingClientRect();return{l:m.left,r:m.right,t:m.top,b:m.bottom,sh:document.getElementById('tabOverflowMenu').scrollHeight,ch:document.getElementById('tabOverflowMenu').clientHeight,iw:innerWidth,ih:innerHeight}})()`);
    assert(box.l>=0&&box.r<=box.iw&&box.t>=0&&box.b<=box.ih+0.5,q8+': the whole popover is inside the window '+JSON.stringify(box));
    assert(box.sh>box.ch,q8+': a long list scrolls inside the popover '+JSON.stringify(box));
    const rowsNow=await js(`[...document.querySelectorAll('#tabOverflowMenu [data-overflow-tab]')].map(e=>e.dataset.overflowTab)`);
    const third=rowsNow[3];const r3=await centre(`#tabOverflowMenu [data-overflow-tab="${third}"]`);move({x:r3.x-4,y:r3.y});await pause(80);move(r3);
    await until(q8+': hovering a row makes it the active one',async()=>{const x=await act();return x.length===1&&x[0]===third},3000);
    const fld=await centre('#tabSearchInput');move(fld);await pause(200);a=await act();assert.deepEqual(a,[],q8+': leaving the hovered row clears the pointer preview');
    move(r3);await until(q8+': returning to the row restores hover',async()=>(await act())[0]===third,3000);
    await key('Down',[]);await until(q8+': ArrowDown moves the active row',async()=>{const x=await act();return x.length===1&&x[0]===rowsNow[4]},3000);
    await key('Up',[]);await key('Up',[]);await until(q8+': ArrowUp moves it back and further',async()=>{const x=await act();return x.length===1&&x[0]===rowsNow[2]},3000);
    await key('Return',[]);await until(q8+': Enter opens the active row',async()=>(await state()).active===+rowsNow[2]&&await js(`document.getElementById('tabOverflowMenu').hidden`),4000);
    // Typing filters and the first match becomes the active row.
    await click(await centre('#tabSearchButton'));await until(q8+': opens again',()=>js(`!document.getElementById('tabOverflowMenu').hidden`));await pause(200);
    await js(`(()=>{const i=document.getElementById('tabSearchInput');i.value='r8-1';i.dispatchEvent(new Event('input',{bubbles:true}))})()`);await pause(200);
    a=await act();assert.equal(a.length,1,q8+': one active row after filtering '+JSON.stringify(a));
    assert.equal(await js(`document.querySelector('#tabOverflowMenu .is-active').closest('[hidden]')===null&&document.querySelector('#tabOverflowMenu .is-active').dataset.search.includes('r8-1')`),true,q8+': the active row is the first match');
    await js('closeTabOverflow()');await pause(200);
   }
   // ---- the speaker in the rail mutes (the hover × used to sit on top of it and close the tab) ----
   for(const [mode,v,ic] of [['strip',false,false],['list',true,false],['icons',true,true]]){
    await setMode(v,ic);const sp8=tag('speaker '+mode);
    // Tab anatomy (0.9.165): a background tile of the top strip has the sound pip only (status, never a target); there the
    // speaker is the open tab's (the pill's LEAD), so the strip case plays it on the current tab.
    // Owner 2026-12-06: in the icon rail too only the current tile has a speaker, the disc on its bottom end corner (a
    // sounding background tile is selected by a click), so the icons case plays it on the current tab as well.
    const idm=(await plainTiles())[3];if(mode!=='list'){await js(`kinan.activate(${idm})`);await pause(500)}
    const spk=`#tabs ${mode==='icons'?'.tab-sound':''}[data-tab-audio="${idm}"]`;
    await js(`document.querySelector('#tabs [data-activate="${idm}"]').scrollIntoView({block:'center'})`);await pause(200);
    await js(`browser.tabs.find(x=>x.id===${idm}).audible=true;browser.tabs.find(x=>x.id===${idm}).muted=false;lastTabPaintSignature=null;renderBrowser();0`);await until(sp8+': the speaker shows',()=>js(`!!document.querySelector('${spk}')`));if(mode==='icons')await pause(450); // armed 400ms after it appears
    const n0=(await state()).n;
    const sc=await centre(spk);move({x:sc.x-8,y:sc.y});await pause(120);move(sc);await pause(200);
    const hit=await js(`(()=>{const b=document.querySelector('${spk}').getBoundingClientRect(),e=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return !!e.closest('[data-tab-audio]')})()`);
    assert(hit,sp8+': the speaker is the topmost thing at its centre while the tile is hovered');
    await click(await centre(spk));
    await until(sp8+': a click on the speaker mutes the tab',()=>js(`browser.tabs.find(t=>t.id===${idm}).muted===true`),4000);
    assert.equal((await state()).n,n0,sp8+': and closes nothing');
    await js(`kinan.muteTab(${idm},false)`);await pause(200);
   }
   await setMode(false,false);
   console.log('OK round 8 '+lang+': + tile, one separator, right-click coverage, accounts card and preview, drag and drop, tab-search rows, speaker');
  }
 }
 console.log('PASS tabs behaviour runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e);clearTimeout(deadline);server.close();app.exit(1)}})();
