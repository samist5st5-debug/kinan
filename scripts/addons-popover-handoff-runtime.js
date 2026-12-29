'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const src=path.resolve(process.env.KINAN_ADDON_HANDOFF_SOURCE||path.join(__dirname,'..')),root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'kinan-addon-handoff-')),profile=path.join(root,'profile');fs.mkdirSync(profile);app.setPath('userData',profile);
const css=['kinan-motion.css','zen-sheet.css'].map(f=>fs.readFileSync(path.join(src,'ui',f),'utf8')).join('\n');
const authored=fs.readFileSync(path.join(src,'ui','app-toolbar.js'),'utf8'),start=authored.indexOf('const POPUP_MENUS='),end=authored.indexOf('function popupOrigin',start);const block=authored.slice(start,end);
assert(block.includes("popupSwapAt=t?.closest?.('#browserChrome,#verticalTabs,#bookmarkBar')"));
const launcher=fs.readFileSync(path.join(src,'ui','features/addons-launcher.js'),'utf8'),listenerStart=launcher.indexOf("m.addEventListener('click',"),listenerEnd=launcher.indexOf("m.addEventListener('keydown',",listenerStart),listener=launcher.slice(listenerStart,listenerEnd).trim();
assert(listener.includes('closeAddonsLauncher()')&&/node\??\.click\(\)/.test(listener));
const html=code=>'<!doctype html><meta charset=utf-8><style>'+css+'\nhtml,body{margin:0;width:100%;height:100%;background:#e8edf2}#browserChrome{height:80px;display:flex;gap:20px;padding:12px}#browserChrome button{width:44px;height:44px}.fixture{position:absolute;left:120px;top:90px;width:350px;height:140px;transform-origin:20px -20px;background:white;border:1px solid #aaa}.fixture[hidden]{display:none!important}</style><div id=browserChrome><button id=addons>+</button><button id=downloadsToolbar>D</button><button id=mainmenu>M</button></div><div id=addonsLauncher class="toolbar-more-menu addons-launcher fixture" hidden><div class=addon-cell><button class=addon-tile data-addon=mediaPanel>Media</button></div><div class=addon-cell><button class=addon-tile data-addon=adblock>Adblock</button></div><div class=addon-cell><button class=addon-tile data-addon=priceWatch>Price</button></div><div class=addon-cell><button class=addon-tile data-addon=nonPopup>Window</button></div></div><section id=downloadsPopover class="downloads-popover fixture" hidden>Downloads</section><section id=mediaPanelPopover class="downloads-popover site-info-popover media-panel-popover fixture" hidden>Media</section><section id=adBlockPopover class="downloads-popover site-info-popover block-report-popover fixture" hidden>Blocker</section><section id=priceWatchPopover class="downloads-popover site-info-popover price-watch-popover fixture" hidden>Price</section><div id=menu class="kinan-main-menu fixture" hidden>Menu</div><script>'+block+'\nconst m=document.getElementById("addonsLauncher");function closeAddonsLauncher(){m.hidden=true}function toolbarNodes(){return Object.assign({nonPopup:{click(){}}},Object.fromEntries([["mediaPanel","mediaPanelPopover"],["adblock","adBlockPopover"],["priceWatch","priceWatchPopover"]].map(([k,v])=>[k,{click(){document.getElementById(v).hidden=false}}]))) }'+code+'</script>';
const probe=async w=>w.webContents.executeJavaScript(`(async()=>{
 const p=id=>document.getElementById(id),all=['addonsLauncher','downloadsPopover','mediaPanelPopover','adBlockPopover','priceWatchPopover','menu'];
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const down=e=>e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,composed:true,pointerId:1,button:0}));
 const show=id=>{for(const x of all)p(x).hidden=x!==id};
 const states=[];let events=[];
 document.addEventListener('animationstart',e=>events.push({id:e.target.id,name:e.animationName,t:performance.now()}),true);
 document.addEventListener('animationend',e=>events.push({id:e.target.id,name:e.animationName,end:true,t:performance.now()}),true);
 function sample(id){const e=p(id),c=getComputedStyle(e),r=e.getBoundingClientRect();return {t:performance.now(),scale:c.scale,translate:c.translate,opacity:c.opacity,name:c.animationName,swap:e.classList.contains('kx-pop-swap'),rect:[r.x,r.y,r.width,r.height],offset:[e.offsetLeft,e.offsetTop,e.offsetWidth,e.offsetHeight],playing:e.getAnimations().map(a=>({name:a.animationName,time:a.currentTime,timing:a.effect.getTiming()}))}}
 async function run(label,initial,trigger,id,keyboard=false,delegated=false){
  show('none');await pause(20);if(initial){down(p(initial==='downloadsPopover'?'downloadsToolbar':'addons'));show(initial);await pause(350)}
  events=[];const el=trigger();if(!keyboard)down(el);if(delegated)el.click();else show(id);
  await Promise.resolve();await Promise.resolve();
  const frames=[];for(let i=0;i<24;i++){frames.push(sample(id));await pause(12)}
  states.push({label,frames,events:events.slice()});
 }
 for(const dir of ['rtl','ltr']){
  document.documentElement.dir=dir;
  await run(dir+' standalone-downloads',null,()=>p('downloadsToolbar'),'downloadsPopover');
  await run(dir+' standalone-addon',null,()=>p('addons'),'addonsLauncher');
  await run(dir+' toolbar-swap','downloadsPopover',()=>p('addons'),'addonsLauncher');
  show('none');await pause(20);down(p('addons'));show('addonsLauncher');await pause(350);events=[];
  const mediaTile=p('addonsLauncher').querySelector('[data-addon=mediaPanel]');down(mediaTile);mediaTile.click();await pause(25);
  down(p('downloadsToolbar'));show('downloadsPopover');await Promise.resolve();await Promise.resolve();const rapidFrames=[];for(let i=0;i<24;i++){rapidFrames.push(sample('downloadsPopover'));await pause(12)}
  states.push({label:dir+' rapid-next-toolbar',frames:rapidFrames,events:events.slice()});
  show('none');await pause(20);down(p('addons'));show('addonsLauncher');await pause(350);events=[];
  p('addonsLauncher').querySelector('[data-addon=nonPopup]').click();await pause(25);show('downloadsPopover');await Promise.resolve();await Promise.resolve();
  const standaloneFrames=[];for(let i=0;i<24;i++){standaloneFrames.push(sample('downloadsPopover'));await pause(12)}
  states.push({label:dir+' standalone-after-non-popup',frames:standaloneFrames,events:events.slice()});
  for(const [tool,id] of [['mediaPanel','mediaPanelPopover'],['adblock','adBlockPopover'],['priceWatch','priceWatchPopover']]){const el=()=>p('addonsLauncher').querySelector('[data-addon='+tool+']');await run(dir+' tile-'+tool,'addonsLauncher',el,id,false,true);await run(dir+' keyboard-'+tool,'addonsLauncher',el,id,true,true)}
 }
 return states
})()`,true);
app.on('window-all-closed',()=>{});
(async()=>{await app.whenReady();const output={};for(const [name,code] of [['actual',listener]]){const w=new BrowserWindow({show:false,width:1280,height:820,webPreferences:{offscreen:true,backgroundThrottling:false}});assert(!w.isVisible());w.webContents.setFrameRate(60);w.webContents.startPainting();let paint=0;w.webContents.on('paint',()=>paint++);const file=path.join(root,'offscreen-'+name+'.html');fs.writeFileSync(file,html(code));await w.loadFile(file);output[name]=await probe(w);assert(!w.isVisible());console.log(name,'offscreen paint count',paint);w.destroy()}
 if(process.env.KINAN_ADDON_HANDOFF_EVIDENCE)fs.writeFileSync(process.env.KINAN_ADDON_HANDOFF_EVIDENCE,JSON.stringify(output,null,2));
 for(const [name,rows] of Object.entries(output))for(const r of rows){const scales=r.frames.map(f=>f.scale==='none'?1:parseFloat(f.scale));console.log(name,r.label,'starts',r.events.filter(e=>!e.end).length,'min',Math.min(...scales).toFixed(5),'max',Math.max(...scales).toFixed(5),'swap',r.frames.some(f=>f.swap),'offsets',new Set(r.frames.map(f=>JSON.stringify(f.offset))).size,'samples',r.frames.length)}
 for(const row of output.actual){const starts=row.events.filter(e=>!e.end).length,expected=row.label.includes('standalone')?1:0;assert.equal(starts,expected,row.label);assert.equal(row.frames.some(f=>f.swap),!expected,row.label+' swap');assert.equal(new Set(row.frames.map(f=>JSON.stringify(f.offset))).size,1,row.label+' layout');if(!expected)assert(row.frames.every(f=>f.scale==='none'||parseFloat(f.scale)===1),row.label+' unwanted scale');}console.log('PASS actual authored offscreen animation handoff, 22 scenarios.');app.exit(0)
})().catch(e=>{console.error(e);app.exit(1)});
