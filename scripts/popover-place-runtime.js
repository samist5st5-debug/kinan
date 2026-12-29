'use strict';
// sami (0.9.164): «one window opens against the bar and another far from it». One rule for everything the toolbar's
// buttons open (ui/app-toolbar.js, CHROME_GAP): it starts the same gap under the row of toolbar icons, never covers that row,
// lines up with its own button (the edge on the button's side of the window) or sits at the window margin, and the
// close button of a headed window sits in the same corner. A tab strip button's popover hangs right under that button, and a
// context menu opens at the pointer (real right clicks: one of its corners within 4px of the click). Measured in the real shell over a website, Arabic and
// English, horizontal and vertical tabs, and in a short window.
// Run: npm run check:popover-place   (KINAN_QA_SHOTS=<folder> also saves a picture and a table of each)
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popovers-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="fr"><title>Blue</title><body style="margin:0;background:#2563eb;height:100vh">')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const shots=process.env.KINAN_QA_SHOTS||'';
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
// name, how it opens, its panel, its button, kind: 'pop' hangs from a button, 'dialog' is a centred window under the bar.
const CASES=[
 ['downloads',"openDownloadsPopover()",'#downloadsPopover','#downloadsToolbar'],
 ['site-info',"$('secure').click()",'#siteInfoPopover','#secure'],
 ['adblock',"$('adblock').click()",'#adBlockPopover','#adblock'],
 ['video-skip',"$('videoSkip').click()",'#videoSkipPopover','#videoSkip'],
 ['screenshot',"openScreenshotPopover()",'#screenshotPopover','#screenshotToolbar'],
 ['price-watch',"openPriceWatchPopover()",'#priceWatchPopover','#priceWatchToolbar'],
 ['site-dark',"KINAN_SITE_DARK.open()",'#siteDarkPopover','#siteDarkButton'],
 ['site-note',"$('siteNoteButton').hidden=false;$('siteNoteButton').click()",'#notePopover','#siteNoteButton'],
 ['reader',"$('readerSettings').hidden=false;$('readerSettings').click()",'#readerPopover','#readerSettings'],
 ['translate',"$('translateButton').hidden=false;$('translateButton').click()",'#translatePopover','#translateButton'],
 ['extensions',"openAddonsLauncher()",'#addonsLauncher','#addons'],
 ['main-menu',"$('mainmenu').click()",'#menu','#mainmenu'],
 ['tab-search',"$('tabSearchButton').click()",'#tabOverflowMenu','#tabSearchButton','strip'],
 ['zoom',"showZoomBubble(1.1)",'#zoomBubble',''],
 ['history',"historyManager()",'#dialogRoot .modal','','dialog'],
 ['download-manager',"downloadManager()",'#dialogRoot .modal','','dialog'],
 ['bookmark-dialog',"quickBookmarkDialog()",'#dialogRoot .modal','','dialog']
];
const CLOSE="for(const f of ['closeDownloadsPopover','closeSiteInfo','closeBlockReport','closeVideoSkipPopover','closeScreenshotPopover','closePriceWatchPopover','closeReaderSettings','closeNotePanel','closeTranslatePopover','closeToolbarMore','closeTabOverflow','closeDialog','hideMenu','closeTabContext'])try{window[f]?.()}catch{};try{KINAN_SITE_DARK.close?.()}catch{};for(const id of ['addonsLauncher','zoomBubble','siteDarkPopover'])if($(id))$(id).hidden=true;overlay();true";
const measure=(panel,anchor)=>js(`(async()=>{const p=document.querySelector(${JSON.stringify(panel)});if(!p||p.hidden||!p.getClientRects().length)return null;
 // The opening motion scales and slides the panel: measure it once it has arrived.
 await Promise.race([Promise.all(p.getAnimations().map(a=>a.finished.catch(()=>0))),new Promise(r=>setTimeout(r,1500))]);
 const r=p.getBoundingClientRect(),row=document.querySelector('#browserChrome .navigation').getBoundingClientRect(),own=${JSON.stringify(anchor)}&&document.querySelector(${JSON.stringify(anchor)}),a=own&&own.classList.contains('in-launcher')?document.getElementById('addons'):own,ar=a&&a.getClientRects().length?a.getBoundingClientRect():null,cs=getComputedStyle(p);
 const x=p.querySelector('.dialog-close,.chrome-popover-heading>button:last-child'),xr=x&&x.getClientRects().length?x.getBoundingClientRect():null,rtl=document.documentElement.dir==='rtl';
 const edge=ar?(ar.left+ar.width/2<innerWidth/2?Math.abs(r.left-ar.left):Math.abs(r.right-ar.right)):null;
 return{gap:+(r.top-row.bottom).toFixed(1),under:ar?+(r.top-ar.bottom).toFixed(1):null,align:edge===null?null:+edge.toFixed(1),margin:+Math.min(r.left,innerWidth-r.right).toFixed(1),bottom:+(innerHeight-r.bottom).toFixed(1),width:Math.round(r.width),radius:cs.borderTopLeftRadius,shadow:cs.boxShadow==='none'?'none':'yes',
  closeEnd:xr?+((rtl?xr.left-r.left:r.right-xr.right)-(p.offsetWidth-p.clientWidth-parseFloat(cs.borderLeftWidth)-parseFloat(cs.borderRightWidth))).toFixed(1):null,closeTop:xr?+(xr.top-r.top).toFixed(1):null}})()`);
const GAP=6;
// Real right clicks: on a tab, on the strip's empty room, and the drag region's way (the window's system menu, which
// reads the cursor from Windows: the test answers with the point it means).
let contexts=0;
async function contextMenus(mode,failures){
 await js(CLOSE);await pause(150);
 if(await js('browser.tabs.length<3')){await js("kinan.newTab('kinan://home').then(()=>kinan.newTab('kinan://home'))");await until('tabs',()=>js('browser.tabs.length>=3'));await js('kinan.activate(browser.tabs[0].id)');await pause(600)}
 const spots=await js(`(()=>{const tile=[...document.querySelectorAll('#tabs [data-activate]')].find(e=>e.getBoundingClientRect().width>20),t=tile.getBoundingClientRect(),list=document.getElementById('tabs');
  const mid=r=>({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)});let empty=null;const b=list.getBoundingClientRect();
  for(let y=Math.ceil(b.top)+2;y<b.bottom-1&&!empty;y+=3)for(let x=Math.ceil(b.left)+2;x<b.right-1;x+=3){const el=document.elementFromPoint(x,y);if(el&&list.contains(el)&&!el.closest('[data-activate],[data-group-id],button,input,.tab')){empty={x,y};break}}
  return{tab:mid(t),empty}})()`);
 if(!spots.empty)failures.push(mode+' strip menu: no empty room to right-click');
 for(const [name,at,system] of [['tab menu',spots.tab],['strip menu',spots.empty],['strip menu (drag region)',spots.empty,true]]){
  if(!at)continue;
  await js(CLOSE);await pause(200);
  if(system){const area=win.getContentBounds();require('electron').screen.getCursorScreenPoint=()=>({x:area.x+at.x,y:area.y+at.y});win.emit('system-context-menu',{preventDefault(){}})}
  else{win.webContents.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:at.x,y:at.y,button:'right',clickCount:1})}
  try{await until(name,()=>js("!document.getElementById('tabContext').hidden"),4000)}catch{failures.push(mode+' '+name+': did not open');continue}
  await pause(300);
  const r=await js("(()=>{const r=document.getElementById('tabContext').getBoundingClientRect();return{l:r.left,t:r.top,r:r.right,b:r.bottom,W:innerWidth,H:innerHeight}})()");
  const corner=Math.min(...[[r.l,r.t],[r.r,r.t],[r.l,r.b],[r.r,r.b]].map(([x,y])=>Math.max(Math.abs(x-at.x),Math.abs(y-at.y))));
  // Too tall for the room below and above: it is held inside the window, one side edge still on the pointer.
  const held=r.b-r.t>Math.max(at.y,r.H-at.y)-8&&Math.min(Math.abs(r.l-at.x),Math.abs(r.r-at.x))<=4&&at.y>=r.t&&at.y<=r.b;
  if(process.env.KINAN_QA_SHOTS&&mode.endsWith('800'))fs.writeFileSync(path.join(process.env.KINAN_QA_SHOTS,mode.replace(/ /g,'-')+'-'+name.replace(/[ ()]+/g,'-')+'.png'),(await win.webContents.capturePage()).toPNG());
  contexts++;
  if(corner>4&&!held)failures.push(mode+' '+name+': '+corner.toFixed(1)+'px from the click at '+at.x+','+at.y+' (menu '+[r.l,r.t,r.r,r.b].map(Math.round)+')');
  if(r.l<0||r.t<0||r.r>r.W+.5||r.b>r.H+.5)failures.push(mode+' '+name+': outside the window');
 }
 await js(CLOSE);
}
const deadline=setTimeout(()=>{console.error('FAIL popover placement deadline');app.exit(1)},170000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.unmaximize();win.setBounds({x:0,y:0,width:1280,height:800});win.show();await pause(800);
 await js('document.getElementById("kinanSetup")?.remove();overlay();true');
 // Places are measured at rest: a window another one covers can leave the opening motion on its first frame.
 await win.webContents.insertCSS('*,*::before,*::after{animation:none!important;transition:none!important}');
 const url=`http://127.0.0.1:${server.address().port}/`,failures=[],table=[];
 if(shots)fs.mkdirSync(shots,{recursive:true});
 for(const lang of ['ar','en'])for(const vertical of [false,true]){
  await js(`kinan.setLanguage('${lang}')`);await js(`setLanguage('${lang}')`);await until('language',()=>js(`document.documentElement.lang==='${lang}'`));
  await js(`pref.verticalTabs=${vertical};save();kex.refresh();renderBrowser();true`);
  for(const height of [800,520]){
   win.setBounds({x:0,y:0,width:1280,height});
   await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'${url}'))`);await until('page',()=>js('browser.tabs[0].title==="Blue"'));await pause(700);
   const mode=lang+(vertical?' vertical ':' horizontal ')+height;
   for(const [name,open,panel,anchor,kind] of CASES){
    await js(CLOSE);await pause(150);
    const error=await js('(async()=>{try{'+open+';return ""}catch(e){return String(e&&e.message||e)}})()').catch(e=>e.message);
    if(error){failures.push(mode+' '+name+': did not open: '+error);continue}
    await pause(750);
    const m=await measure(panel,anchor);
    if(!m){failures.push(mode+' '+name+': no panel');continue}
    table.push({mode,name,...m});
    const bad=[];
    if(kind==='strip'){if(Math.abs(m.under-GAP)>1)bad.push('not right under its button: '+m.under)}
    else if(Math.abs(m.gap-GAP)>1)bad.push('gap '+m.gap);
    if(m.bottom<0)bad.push('runs under the window edge by '+-m.bottom);
    if(kind==='dialog'){if(Math.abs(m.margin-8)>1)bad.push('sheet margin '+m.margin)}
    else if(anchor&&m.align!==null&&m.align>1&&Math.abs(m.margin-8)>1)bad.push('not on its button ('+m.align+') nor at the margin ('+m.margin+')');
    if(m.closeEnd!==null&&(Math.abs(m.closeEnd-11)>1.5||Math.abs(m.closeTop-11)>1.5))bad.push('close at '+m.closeEnd+','+m.closeTop);
    if(bad.length)failures.push(mode+' '+name+': '+bad.join('; '));
    // The picture is of the shell alone: the website under it is a separate view.
    if(shots&&height===800)fs.writeFileSync(path.join(shots,mode.replace(/ /g,'-')+'-'+name+'.png'),(await win.webContents.capturePage()).toPNG());
   }
   await contextMenus(mode,failures);
   await js(CLOSE);
  }
 }
 if(shots)fs.writeFileSync(path.join(shots,'table.json'),JSON.stringify(table));
 console.log('measured '+table.length+' openings and '+contexts+' context menus, '+failures.length+' out of rule');
 for(const f of failures)console.log('  '+f);
 assert.equal(failures.length,0,failures.length+' openings break the placement rule');
 console.log('PASS popover placement: one gap under the toolbar, on their buttons, one close corner.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL popover placement:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
