'use strict';
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-group-tab-contrast-'));
app.setPath('userData',profile);
const setId=app.setAppUserModelId.bind(app);app.setAppUserModelId=()=>setId('com.kinan.qa.group-dot');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',language:'en'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,f){for(let n=0;n<200;n++){try{const x=await f();if(x)return x}catch{}await delay(55)}throw Error(label)}
function contrast(a,b){const lum=x=>x.slice(0,3).map(v=>{const n=v/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
 const [x,y]=[lum(a),lum(b)].sort((a,b)=>b-a);return (x+.05)/(y+.05)}
const deadline=setTimeout(()=>app.exit(2),50000);
(async()=>{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',req=>new Response('<!doctype html><title>Rail contrast fixture '+new URL(req.url).pathname+'</title><h1>Tab group preview</h1>',{headers:{'content-type':'text/html'}}));
 const win=await until('browser shell missing',async()=>{
  const w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));
  return w&&await w.webContents.executeJavaScript('typeof browser!=="undefined"&&!!browser.activeId')&&w;
 });
 win.setSize(1100,760);
 const js=x=>win.webContents.executeJavaScript(x,true);
 await js("setTheme('midnight');pref.look.darkTone='gray';pref.verticalTabs=true;pref.verticalTabsIcons=false;save();applyTheme();kex.appearance();refresh();true");
 const a=await js("kinan.newTab('https://group-contrast-fixture.test/one')");
 const b=await js("kinan.newTab('https://group-contrast-fixture.test/two')");
 await js('api.groupTab('+JSON.stringify(a)+',"new")');
 const group=await until('group missing',()=>js('browser.tabs.find(t=>t.id==='+JSON.stringify(a)+')?.groupId'));
 await js('api.groupTab('+JSON.stringify(b)+','+JSON.stringify(group)+')');
 await js('api.updateGroup('+JSON.stringify(group)+',{color:"red",name:"Contrast fixture",collapsed:false})');
 await js('api.activate('+JSON.stringify(a)+')');
 await until('dark group rail fixture',()=>js("document.body.dataset.darkTone==='gray'&&!!document.querySelector('#verticalTabs .tab.grouped.current .tab-group-red')&&!!document.querySelector('#verticalTabs .tab.grouped:not(.current) .tab-group-red')"));
 const probe=`(()=>{const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d',{willReadFrequently:true});
  const sample=color=>{g.clearRect(0,0,1,1);g.fillStyle=color;g.fillRect(0,0,1,1);return Array.from(g.getImageData(0,0,1,1).data)};
  const active=document.querySelector('#verticalTabs .tab.grouped.current'),inactive=document.querySelector('#verticalTabs .tab.grouped:not(.current)');
  const dot=active.querySelector('.tab-group-dot'),box=dot.getBoundingClientRect(),tile=active.getBoundingClientRect();
  return{active:sample(getComputedStyle(dot).backgroundColor),inactive:sample(getComputedStyle(inactive.querySelector('.tab-group-dot')).backgroundColor),
   background:sample(getComputedStyle(active).getPropertyValue('--tile-on').trim()),
   dot:[box.x+box.width/2,box.y+box.height/2],tile:[box.x+box.width+5,box.y+box.height/2],
   width:tile.width,scheme:document.body.dataset.darkTone}})()`;
 const sample=async label=>{
  const value=await js(probe);
  await delay(180);
  const img=await win.webContents.capturePage(),bitmap=img.toBitmap(),size=img.getSize();
  const scale=size.width/(await js('innerWidth'));
  const read=([x,y])=>{const i=(Math.round(y*scale)*size.width+Math.round(x*scale))*4;return [bitmap[i+2],bitmap[i+1],bitmap[i],bitmap[i+3]]};
  const painted=[read(value.dot),read(value.tile)];
  console.log(JSON.stringify({label,active:value.active,inactive:value.inactive,background:value.background,ratio:contrast(value.active,value.background),painted,paintedRatio:contrast(...painted)}));
  return value;
 };
 const dark=await sample('dark with fix');
 const findRule=`(()=>{const sheet=[...document.styleSheets].find(s=>s.href?.endsWith('/design-tabs.css'));const rules=[...sheet.cssRules];
  const i=rules.findIndex(r=>r.selectorText?.includes('#verticalTabs .tab.grouped.current')&&Number(r.style?.getPropertyValue('--group-l'))===.88);
  if(i<0)throw Error('candidate rule missing');window.__undoContrast={sheet,i,rule:rules[i].cssText};sheet.deleteRule(i);return true})()`;
 await js(findRule);const old=await sample('dark without rule');
 assert(contrast(old.active,old.background)<3,'baseline red contrast should be below 3');
 assert(contrast(dark.active,dark.background)>=3,'active red dot should reach 3');
 assert.deepEqual(dark.inactive,old.inactive,'inactive dark group untouched');
 await js("setTheme('soft');applyTheme();kex.appearance();true");await delay(250);
 const oldLight=await sample('light without rule');
 await js('window.__undoContrast.sheet.insertRule(window.__undoContrast.rule,window.__undoContrast.i);true');
 const light=await sample('light with fix');
 assert.deepEqual(oldLight.active,light.active);assert.deepEqual(oldLight.inactive,light.inactive);
 clearTimeout(deadline);console.log('PASS Windows grouped-tab contrast: dark active improved, dark inactive and light unchanged.');app.exit(0);
})().catch(error=>{clearTimeout(deadline);console.error(error);app.exit(1)});
