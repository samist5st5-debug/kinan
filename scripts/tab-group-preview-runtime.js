'use strict';
// Live check (owner, Windows 0.9.166, bug 3): a tab inside a tab group (folder) shows the same hover card (title, site
// and picture) as any other tab, in the top strip and in the vertical list (open and folded to icons), Arabic and English;
// a folded group (only its folder tile is drawn) shows a tab's card when the pointer rests on that tab's face in the tile.
// Run: npm run check:tab-group-preview
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-group-preview-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const page=(title,color)=>`<!doctype html><title>${title}</title><body style="margin:0;background:${color};color:#fff;font:bold 40px sans-serif;display:grid;place-items:center;height:100vh"><div>${title}</div></body>`;
const COLORS={blue:'#2563eb',orange:'#ea580c',green:'#16a34a'};
const server=http.createServer((req,res)=>{const n=Object.keys(COLORS).find(k=>req.url.includes(k))||'blue';res.setHeader('content-type','text/html');res.end(page(n[0].toUpperCase()+n.slice(1)+' site',COLORS[n]))}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});
const tabCenter=id=>js(`(()=>{const n=document.querySelector('#tabs [data-activate="${id}"]');if(!n)return null;const r=n.getBoundingClientRect();if(!r.width)return null;return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
const card=()=>js(`(()=>{const c=document.getElementById('tabPreview');if(!c||c.hidden)return null;return{title:c.querySelector('strong')?.textContent||''}})()`);
const deadline=setTimeout(()=>{console.error('FAIL tab group preview deadline');app.exit(1)},170000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 const port=server.address().port,url=n=>`http://127.0.0.1:${port}/${n}`;
 await js('pref.tabHoverPreview=true;pref.tabPreviewImages=true');
 await js(`kinan.state().then(s=>kinan.navigate(s.activeId,${JSON.stringify(url('blue'))}))`);
 await until('blue',()=>js('browser.tabs[0].title==="Blue site"'));
 await js(`kinan.newTab(${JSON.stringify(url('green'))})`);await until('green',()=>js('browser.tabs.length===2&&browser.tabs[1].title==="Green site"'));
 await js(`kinan.newTab(${JSON.stringify(url('orange'))})`);await until('orange',()=>js('browser.tabs.length===3&&browser.tabs[2].title==="Orange site"'));
 const [blueId,greenId]=await js('[browser.tabs[0].id,browser.tabs[1].id]');
 await js(`(async()=>{await kinan.groupTab(${blueId},'new');const s=await kinan.state();const g=s.tabs.find(t=>t.id===${blueId}).groupId;await kinan.groupTab(${greenId},g);await refresh()})()`);
 await until('grouped',()=>js(`!!document.querySelector('#tabs .tab.grouped[data-activate="${blueId}"]')&&!!document.querySelector('#tabs .tab-group-heading')`));
 await js('kinan.activate(browser.tabs.find(t=>t.title==="Orange site").id)');await pause(600);
 const layouts=[['top strip','pref.verticalTabs=false;pref.verticalTabsIcons=false'],['vertical list','pref.verticalTabs=true;pref.verticalTabsIcons=false'],['vertical icons','pref.verticalTabs=true;pref.verticalTabsIcons=true']];
 for(const [layout,set] of layouts)for(const lang of ['ar','en']){
  await js(set+';save();refresh()');await pause(700);
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(400);
  for(const id of [blueId,greenId]){
   await js('hideTabPreview()');move({x:640,y:600});await pause(200);
   const target=await tabCenter(id);assert(target,layout+' '+lang+': the grouped tab is drawn');
   move({x:target.x-4,y:target.y});await pause(60);move(target);
   const shown=await until(lang+': card for grouped tab '+id,async()=>!!(await card()),4000).then(()=>true,()=>false);
   const why=shown?'':await js(`JSON.stringify({hit:document.elementFromPoint(${target.x},${target.y})?.outerHTML?.slice(0,160),pref:pref.tabHoverPreview})`);
   assert(shown,layout+' '+lang+': a tab inside a group shows its hover card '+why);
   const c=await card();assert.match(c.title,/site$/,'the card names the grouped tab');
  }
  // The group folded to its folder tile: each tab's small face in the tile shows that tab's card (the tabs themselves
  // are not drawn while the group is folded, so before this a folded group had no previews at all).
  await js(`(async()=>{const g=browser.tabs.find(t=>t.id===${blueId}).groupId;await kinan.updateGroup(g,{collapsed:true});await refresh()})()`);
  await until('folded',()=>js(`!document.querySelector('#tabs [data-activate="${blueId}"]')`));
  for(const id of layout==='vertical list'?[]:[blueId,greenId]){ // the open vertical list folds a group to its name row (no faces)
   await js('hideTabPreview()');move({x:640,y:600});await pause(200);
   const face=await js(`(()=>{const n=document.querySelector('#tabs .tab-group-heading [data-preview-tab="${id}"]');if(!n)return null;const r=n.getBoundingClientRect();if(!r.width)return null;return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
   assert(face,layout+' '+lang+': the folded group draws a face for tab '+id+' that can be hovered');
   move({x:face.x-2,y:face.y});await pause(60);move(face);
   const shown=await until(layout+' '+lang+': card for folded tab '+id,async()=>!!(await card()),4000).then(()=>true,()=>false);
   assert(shown,layout+' '+lang+': hovering a tab\'s face in a folded group shows its card');
   const c=await card(),want=await js(`browser.tabs.find(t=>t.id===${id}).title`);assert.equal(c.title,want,'the card is that tab\'s');
  }
  await js(`(async()=>{const g=browser.tabs.find(t=>t.id===${blueId}).groupId;await kinan.updateGroup(g,{collapsed:false});await refresh()})()`);
  await until('unfolded',()=>js(`!!document.querySelector('#tabs [data-activate="${blueId}"]')`));
  console.log('OK grouped tab hover card '+layout+' '+lang);
 }
 console.log('PASS tab group preview runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
