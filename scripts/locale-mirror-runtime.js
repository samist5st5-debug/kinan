'use strict';
/* English is the mirror of Arabic (the reference layout). This runs the real shell (ui/index.html) in Electron,
   measures the bars, Home and the toolbar customization in Arabic and in English, and fails unless every English
   box sits where the Arabic one would be after a left-right flip of the window:
     en.left ≈ width - ar.right   (and the same width)
   It also checks that directional icons follow the language (back/forward flip once, never twice), that the
   customization lists the next-to-back/forward place first in both languages with the right headings, that every icon
   tile is mirrored and none overlaps or leaves its place, and that no heading is clipped or wrapped.
   `--screenshots <dir>` saves small PNGs of Home, the customization panel and Settings in both languages (label with
   `--label before|after`); `--measure-only` prints the boxes without asserting (to record a "before" state). */
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const argv=process.argv,arg=name=>{const i=argv.indexOf(name);return i>=0?argv[i+1]:null};
const shotDir=arg('--screenshots'),label=arg('--label')||'after',measureOnly=argv.includes('--measure-only');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-mirror-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const W=1440,H=900,TOL=2;
let win;const errors=[];
app.on('web-contents-created',(_e,w)=>w.on('console-message',e=>{if(e.level==='error'||/\[KinanIcons\] unknown/.test(String(e.message)))errors.push(e.message)}));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const js=async code=>{
 const result=await win.webContents.executeJavaScript('Promise.resolve().then(()=>('+code+')).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))',true);
 if(!result.ok)throw Error(result.error+'\nFixture: '+code);
 return result.value;
};
async function until(what,code){for(let i=0;i<120;i++){try{if(await js(code))return}catch{}await wait(50)}throw Error('Timed out: '+what)}
const frame=()=>new Promise(r=>setTimeout(r,120));
// Bars and Home: selector -> box, read in one call.
const SHELL=['.window-controls','#back','#forward','#reload','#home','#bookmark','#harkToggle','#mainmenu','#downloadsToolbar','#addressForm','.address-search','#bookmarkBar .bookmark-bar-manage','#quickSidebar','.tabstrip .tab','#newtab',
 '#homeDailyCard','#homeSports','#quickSearch','#homeCustomizeFloating','#harkHome'];
const boxes=list=>js('(()=>{const out={};for(const s of '+JSON.stringify(list)+'){const n=document.querySelector(s);if(!n)continue;const r=n.getBoundingClientRect();if(r.width&&r.height)out[s]={left:Math.round(r.left),right:Math.round(r.right),top:Math.round(r.top),width:Math.round(r.width)}}out.innerWidth=innerWidth;return out})()');
async function shot(name){
 if(!shotDir)return;
 fs.mkdirSync(shotDir,{recursive:true});
 await wait(400);
 const image=await win.webContents.capturePage();
 fs.writeFileSync(path.join(shotDir,label+'-'+name+'.png'),image.resize({width:960,quality:'good'}).toPNG());
}
async function measure(lang){
 await js('kinan.setLanguage('+JSON.stringify(lang)+')');
 await until('language '+lang,'document.documentElement.lang==='+JSON.stringify(lang));
 await js('(pref.sidebarVisible=true,save(),kex.sync(),render())');
 await until('sidebar '+lang,'document.querySelectorAll("#quickSidebar button").length>=6');
 await frame();
 const shell=await boxes(SHELL);
 await shot(lang+'-home');
 // Directional icons: back/forward carry ki-flip and are mirrored by the document direction only. A language switch
 // turns the flip over with a spring, so they are read once that has played.
 await js('Promise.all(document.getAnimations().filter(a=>a.effect?.target?.closest?.("#back,#forward,#reload,#home")&&Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{}))).then(()=>true)');
 const icons=await js('(()=>{const t=s=>getComputedStyle(document.querySelector(s)).transform;return{back:t("#back svg"),forward:t("#forward svg"),reload:t("#reload svg"),home:t("#home svg")}})()');
 // Main menu opens on its button's side.
 await js('document.getElementById("mainmenu").click()');await until('menu','!document.getElementById("menu").hidden');await frame();await until('menu at rest','document.getElementById("menu").getAnimations().every(a=>a.playState!=="running")');
 const menu=(await boxes(['#menu']))['#menu'];await js('closeAllPopups(false)');
 // A toolbar popover opens next to its button.
 await js('document.getElementById("downloadsToolbar").click()');await until('downloads popover','!document.getElementById("downloadsPopover").hidden');await frame();
 const downloads=(await boxes(['#downloadsPopover']))['#downloadsPopover'];await js('closeAllPopups(false)');
 // Toolbar customization: icons are placed by dragging between four places (all, the two sides, the extensions card).
 await js('kex.openCustomize("sidebar")');await until('customize','!!document.querySelector("#customizeModal [data-kx-zone] [data-kx-icon]")');
 await js('Promise.all(document.querySelector("#customizeModal .modal").getAnimations({subtree:true}).filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{}))).then(()=>true)');await frame();
 const custom=await js(`(()=>{
  const box=n=>{const r=n.getBoundingClientRect();return{left:Math.round(r.left),right:Math.round(r.right),top:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height)}};
  const zones=[...document.querySelectorAll('#customizeModal [data-kx-zone]')],outside=[],overlap=[],unnamed=[],headingsCut=[],tiles={},ids={},headings={};
  for(const zone of zones){
   const key=zone.dataset.kxZone,title=zone.querySelector('.kx-sub'),area=zone.querySelector('.kx-zone-tiles').getBoundingClientRect(),list=[...zone.querySelectorAll('[data-kx-icon]')];
   headings[key]=title.textContent.trim();ids[key]=list.map(n=>n.dataset.kxIcon);
   const lh=parseFloat(getComputedStyle(title).lineHeight)||parseFloat(getComputedStyle(title).fontSize)*1.6;
   if(title.scrollWidth>title.clientWidth+1||title.getBoundingClientRect().height>lh*1.5)headingsCut.push(key);
   const rects=list.map(n=>n.getBoundingClientRect());
   list.forEach((n,i)=>{const r=rects[i],id=n.dataset.kxIcon;tiles[id]=box(n);if(!n.getAttribute('aria-label'))unnamed.push(id);
    if(r.left<area.left-1||r.right>area.right+1||r.top<area.top-1||r.bottom>area.bottom+1)outside.push(id);
    for(let j=i+1;j<rects.length;j++)if(Math.min(r.right,rects[j].right)-Math.max(r.left,rects[j].left)>1&&Math.min(r.bottom,rects[j].bottom)-Math.max(r.top,rects[j].top)>1)overlap.push(id+'/'+list[j].dataset.kxIcon)});
  }
  return{order:zones.map(z=>z.dataset.kxZone),headings,ids,tiles,outside,overlap,unnamed,headingsCut,
   sizes:[...new Set(Object.values(tiles).map(b=>b.width+'x'+b.height))],panel:box(document.querySelector('#customizeModal .modal'))};
 })()`);
 await shot(lang+'-customize');
 await js('closeAllPopups(false)');
 return{shell,icons,menu,downloads,custom};
}
// Boxes whose width follows their translated text are compared by their starting edge only.
const TEXT_WIDTH=new Set(['#bookmarkBar .bookmark-bar-manage']);
function mirrored(name,ar,en,width){
 assert(ar&&en,name+' is measured in both languages');
 if(TEXT_WIDTH.has(name)){assert(Math.abs(en.left-(width-ar.right))<=TOL,name+' starts on the mirrored edge ('+ar.right+' / '+en.left+')');return}
 assert(Math.abs(en.width-ar.width)<=TOL,name+' keeps its width ('+ar.width+' vs '+en.width+')');
 assert(Math.abs(en.left-(width-ar.right))<=TOL,name+' is mirrored: Arabic right edge '+ar.right+' -> English left edge '+en.left+' (expected '+(width-ar.right)+')');
}
(async()=>{try{
 await app.whenReady();
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 win.setBounds({x:0,y:0,width:W,height:H});
 await until('shell boot','typeof kex!=="undefined"&&typeof render==="function"&&!document.getElementById("homeView").hidden');
 const ar=await measure('ar'),en=await measure('en');
 // Settings, for the screenshots only, after every measurement (it opens as a page of its own).
 if(shotDir)for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language '+lang,'document.documentElement.lang==='+JSON.stringify(lang));
  await js('kex.openSettings("profile")');await until('settings '+lang,'!document.getElementById("settingsView").hidden');await frame();
  await shot(lang+'-settings');
 }
 if(measureOnly){console.log(JSON.stringify({ar,en},null,1));app.exit(0);return}
 const width=ar.shell.innerWidth;
 assert.equal(en.shell.innerWidth,width);
 // 1. Bars and Home: every box flips.
 for(const s of SHELL)mirrored(s,ar.shell[s],en.shell[s],width);
 // Arabic keeps its reference layout: back on the right, window buttons and the sidebar on the left.
 assert(ar.shell['#back'].right>ar.shell['#addressForm'].right&&ar.shell['#mainmenu'].left<ar.shell['#addressForm'].left,'Arabic: back right of the address, menu left of it');
 assert(en.shell['#back'].right<en.shell['#addressForm'].left&&en.shell['#mainmenu'].left>en.shell['#addressForm'].right,'English: back left of the address, menu right of it');
 assert(ar.shell['.window-controls'].left===0&&en.shell['.window-controls'].right===width,'Window buttons: top-left in Arabic, top-right in English');
 assert(ar.shell['#quickSidebar'].left===0&&en.shell['#quickSidebar'].right===width,'Quick sidebar: left in Arabic, right in English');
 assert(ar.shell['#homeDailyCard'].left<ar.shell['#homeSports'].left&&en.shell['#homeDailyCard'].left>en.shell['#homeSports'].left,'Home cards swap sides (today card and sports card)');
 // 2. Menus and popovers open on their button's side.
 assert(Math.abs(ar.menu.left-(width-en.menu.right))<=TOL,'Main menu mirrored ('+ar.menu.left+' / '+en.menu.right+')');
 assert(ar.menu.left<width/2&&en.menu.right>width/2,'Main menu opens by its button');
 mirrored('downloads popover',ar.downloads,en.downloads,width);
 // 3. Directional icons: flipped exactly once in Arabic, never in English; others never.
 assert(/^matrix\(-1, 0, 0, 1/.test(ar.icons.back)&&/^matrix\(-1, 0, 0, 1/.test(ar.icons.forward),'Arabic back/forward are mirrored');
 assert.equal(en.icons.back,'none','English back icon is not flipped');assert.equal(en.icons.forward,'none','English forward icon is not flipped');
 for(const lang of [ar,en])assert(lang.icons.reload==='none'&&lang.icons.home==='none','Non-directional icons never flip');
 // 4/5. Customization: the next-to-back/forward place first, mirrored panel and tiles, nothing clipped or overlapping.
 const a=ar.custom,b=en.custom;
 assert.deepEqual(a.order,['pool','right','left','pack'],'Arabic: the right side, next to back/forward, comes first');
 assert.deepEqual(b.order,['pool','left','right','pack'],'English: the left side, next to back/forward, comes first');
 for(const [name,c] of [['ar',a],['en',b]]){
  assert.deepEqual(c.outside,[],name+': every icon tile stays inside its place');
  assert.deepEqual(c.overlap,[],name+': icon tiles never overlap');
  assert.deepEqual(c.unnamed,[],name+': every tile has a name');
  assert.deepEqual(c.headingsCut,[],name+': headings stay on one line and whole');
  assert.equal(c.sizes.length,1,name+': every tile is the same size ('+c.sizes+')');
 }
 assert.deepEqual([a.headings.right,a.headings.left],['الجانب الأيمن','الجانب الأيسر']);
 assert.deepEqual([b.headings.left,b.headings.right],['Left side','Right side']);
 assert(a.ids.right.length&&a.ids.left.length,'both sides hold icons');
 assert.deepEqual(b.ids,{pool:a.ids.pool,left:a.ids.right,right:a.ids.left,pack:a.ids.pack},'Same icons in the same order on the mirrored side');
 mirrored('customization panel',a.panel,b.panel,width);
 assert.deepEqual(Object.keys(b.tiles).sort(),Object.keys(a.tiles).sort());
 for(const id of Object.keys(a.tiles))mirrored('icon tile '+id,a.tiles[id],b.tiles[id],width);
 // Dragging an icon to the other side in English stores the logical side and moves the button next to back/forward.
 await js('kex.openCustomize("sidebar")');await until('customize again','!!document.querySelector("#customizeModal [data-kx-icon=downloads]")');
 assert.notEqual(await js('pref.toolbarSides.downloads'),'nav','downloads starts away from back/forward');
 await js(`(()=>{const tile=document.querySelector('#customizeModal [data-kx-icon=downloads]'),to=document.querySelector('#customizeModal [data-kx-zone=left]'),r=to.getBoundingClientRect(),dt=new DataTransfer();
  const fire=(n,type)=>n.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.right-4,clientY:r.bottom-4}));
  fire(tile,'dragstart');fire(to,'dragover');fire(to,'drop');fire(tile,'dragend')})()`);
 await until('downloads moved','pref.toolbarSides.downloads==="nav"&&document.getElementById("downloadsToolbar").parentElement.id==="toolbarNavigation"');
 const moved=await boxes(['#downloadsToolbar','#addressForm']);
 assert(moved['#downloadsToolbar'].right<=moved['#addressForm'].left,'English: a nav-side icon sits left of the address bar');
 await js('closeAllPopups(false)');
 assert.deepEqual(errors,[],'Console errors during the run');
 console.log('PASS locale mirror: '+SHELL.length+' bar/Home boxes, main menu, downloads popover and the customization panel are mirrored between Arabic and English, every icon tile included; back/forward flip once; the place next to back/forward is first ("'+en.custom.headings.left+'" / "'+ar.custom.headings.right+'"); nothing clipped or overlapping.');
 app.exit(0);
}catch(e){console.error(e.stack||e);app.exit(1)}})();
