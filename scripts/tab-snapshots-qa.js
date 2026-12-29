'use strict';
// Tab hover pictures (electron/tab-snapshots.js, review item 3): taken only once the window asked for them, kept in
// memory per window and bounded, dropped with their tab or when previews are turned off, and a page that never answers
// (capturePage on a view out of the window) gives up instead of hanging.
const assert=require('node:assert/strict');
const SNAP=require('../electron/tab-snapshots.js');
assert.ok(SNAP.WIDTH>=960,'the spatial canvas shows these pictures large: a small one is stretched and blurred');
(async()=>{
 const image={isEmpty:()=>false,resize:()=>({toJPEG:()=>Buffer.from('jpeg')})};
 const tab=(id,capture=async()=>image)=>({id,view:{webContents:{isDestroyed:()=>false,capturePage:capture}}});
 const p={tabs:[tab(1),tab(2)]};
 const bulky={tabs:[],tabSnapshotsOn:true};
 for(let i=0;i<12;i++){
  const t=tab(i,async()=>({isEmpty:()=>false,resize:()=>({toJPEG:()=>Buffer.alloc(524288)})}));
  bulky.tabs.push(t);await SNAP.take(bulky,t);
 }
 assert([...bulky.tabSnapshots.values()].reduce((sum,url)=>sum+url.length,0)<=6*1024*1024);
 assert(SNAP.get(bulky,bulky.tabs.at(-1)));
 assert.equal(await SNAP.take(p,p.tabs[0]),null,'nothing is taken before the window asks for pictures');
 p.tabSnapshotsOn=true;
 assert.equal(await SNAP.take(p,p.tabs[0]),'data:image/jpeg;base64,'+Buffer.from('jpeg').toString('base64'));
 assert(SNAP.get(p,p.tabs[0]),'the picture is kept for the hover card');
 for(let i=3;i<SNAP.MAX+8;i++){const t=tab(i);p.tabs.push(t);await SNAP.take(p,t)}
 assert.equal(p.tabSnapshots.size,SNAP.MAX,'at most MAX pictures per window');assert.equal(SNAP.get(p,p.tabs[0]),null,'the oldest goes first');
 const last=p.tabs.at(-1);SNAP.forget(p,last);assert.equal(SNAP.get(p,last),null,'a closed tab drops its picture');
 // A slow image must never replace a newer one or come back after clearing the window.
 let finish;
 const slow=tab(90,()=>new Promise(resolve=>{finish=resolve}));
 p.tabs.push(slow);
 const older=SNAP.take(p,slow);
 slow.view.webContents.capturePage=async()=>image;
 const newer=await SNAP.take(p,slow);
 finish({isEmpty:()=>false,resize:()=>({toJPEG:()=>Buffer.from('old')})});
 await older;
 assert.equal(SNAP.get(p,slow),newer,'a late capture cannot replace a newer picture');
 slow.view.webContents.capturePage=()=>new Promise(resolve=>{finish=resolve});
 const pending=SNAP.take(p,slow);
 SNAP.clear(p);p.tabSnapshotsOn=true;finish(image);await pending;
 assert.equal(SNAP.get(p,slow),null,'disabling and re-enabling pictures invalidates a pending capture');
 const stuck=tab(99,()=>new Promise(()=>{}));p.tabs.push(stuck);const started=Date.now();
 assert.equal(await SNAP.take(p,stuck),null);assert(Date.now()-started<3000,'a page that never answers gives up');
 SNAP.clear(p);assert.equal(p.tabSnapshots.size,0);assert.equal(p.tabSnapshotsOn,false,'turning previews off stops the pictures');
 console.log('PASS tab hover pictures: only when asked, memory only and bounded, dropped with the tab or when turned off, no hang.');
})().catch(error=>{console.error(error);process.exitCode=1});
// The first hover has no card element yet. It must observe the same dwell as every later hover.
{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'../ui/app-tab-preview.js'),'utf8');
 const listeners={},strip={addEventListener:(type,fn)=>{listeners[type]=fn},contains:()=>true};
 const tokens={'--t-card-delay':'450ms','--t-tip-warm':'300ms'};
 const root={pref:{tabHoverPreview:true},performance,document:{body:{classList:{contains:()=>false}},documentElement:{},readyState:'complete',addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]},
  getComputedStyle:()=>({getPropertyValue:name=>tokens[name]||''}),
  MutationObserver:class{observe(){}},activeModal:null,$:id=>id==='tabs'?strip:null,
  clearTimeout(){},setTimeout(fn,ms){root.delay=ms;root.run=fn}};
 root.window=Object.assign(root,{addEventListener(){}});
 // the card's wait comes from the one tip manager (KinanMotion.tips, --t-card-delay)
 for(const file of ['../ui/motion-curve.js','../ui/kinan-motion.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),root);
 vm.runInNewContext(source+'\nshowTabPreview=()=>{globalThis.shown=true}',root);
 const tile={dataset:{activate:'2'},classList:{contains:()=>false},querySelector:()=>null,
  closest:()=>tile,isConnected:true,matches:()=>true};
 listeners.pointerover({target:tile});
 assert.equal(root.shown,undefined,'the first pass across a tab does not flash a card');
 assert.equal(root.delay,450);root.run();assert.equal(root.shown,true);
}
// Batch 3 (Sami): the hover card raises the shell above a website so it is not cut at the page's top edge,
// passively (the page keeps the keyboard).
{
 const {appSource:src}=require('./ui-source.js');const ui=src();
 assert(/function hasOpenOverlay\(\)\{[\s\S]{0,520}'tabPreview'/.test(ui),'the hover card raises the shell above the page');
 assert(ui.includes("state=isOpen&&passiveOverlayOnly()?'passive':isOpen"),'a hover card alone is a passive overlay');
}
// Batch 4 (Sami, Windows): the card showed its text for a moment and vanished, and its picture never came. The passive
// raise took the shell out of the window and put it back on top; on Windows that sends the hovered tab a mouseleave
// and the shell a blur. A passive raise now only reorders the views, leaves the page its keyboard, wheel and mouse, a
// leave or blur right after the raise is not believed until the pointer really moves off the strip, and a blank
// picture of a covered page never replaces a real one. Live: npm run check:tab-preview (scripts/tab-preview-runtime.js).
{
 const fs=require('node:fs'),path=require('node:path'),read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
 const layout=read('electron/view-layout.js'),ipc=read('electron/window-tabs-ipc.js'),preview=read('ui/app-tab-preview.js');
 assert(/p\.overlayPassive=open==='passive'/.test(ipc)&&/if\(p\.overlayOpen&&!p\.overlayPassive&&!p\.win\.webContents\.isDestroyed\(\)\)\{[\s\S]{0,700}p\.win\.webContents\.focus\(\);\s*\}/.test(ipc),'a passive raise leaves the page the keyboard');
 assert(layout.includes('if(p.nativeOverlayState!==p.overlayOpen&&p.ui&&!(p.overlayOpen&&p.overlayPassive)){'),'a passive raise never takes the shell out of the window');
 assert(layout.includes('const wheelTarget=shellRaised(p)?')&&layout.includes("raised=shellRaised(p)")&&layout.includes("const route=(captured||raised)"),'a passive raise leaves the page its wheel and mouse');
 assert(/pointerleave',\(\)=>\{[\s\S]{0,200}tabPreviewSettling\(\)/.test(preview)&&preview.includes("window.addEventListener('blur',()=>{if(!tabPreviewSettling())hideTabPreview()})"),'a leave or blur right after the raise is checked before the card closes');
 assert(fs.existsSync(path.join(__dirname,'tab-preview-runtime.js'))&&read('package.json').includes('"check:tab-preview": "electron scripts/tab-preview-runtime.js"'),'live check of the hover card');
 // A one-colour picture of a covered page keeps the real one.
 const bitmap=(w,h,f)=>{const b=Buffer.alloc(w*h*4);for(let i=0;i<w*h;i++){const c=f(i);b[i*4]=c;b[i*4+1]=c;b[i*4+2]=c;b[i*4+3]=255}return b};
 const img=f=>({getSize:()=>({width:32,height:20}),toBitmap:()=>bitmap(32,20,f)});
 assert.equal(SNAP.uniform(img(()=>0)),true,'a black frame is blank');assert.equal(SNAP.uniform(img(i=>i%32<16?20:230)),false,'a page is not blank');
 (async()=>{
  const real={isEmpty:()=>false,resize:()=>({...img(i=>i%7*30),toJPEG:()=>Buffer.from('real')})},blank={isEmpty:()=>false,resize:()=>({...img(()=>0),toJPEG:()=>Buffer.from('blank')})};
  let next=real;const t={id:1,view:{webContents:{isDestroyed:()=>false,capturePage:async()=>next}}},q={tabs:[t],tabSnapshotsOn:true};
  const first=await SNAP.take(q,t);next=blank;
  assert.equal(await SNAP.take(q,t,{covered:true}),first,'a blank picture of a covered page keeps the real one');
  assert.notEqual(await SNAP.take(q,t),first,'a page in front is pictured as it is');
  console.log('OK tab hover card: passive raise reorders only, the page keeps its input, spurious leave/blur ignored, blank covered pictures ignored');
 })().catch(error=>{console.error(error);process.exitCode=1});
}
