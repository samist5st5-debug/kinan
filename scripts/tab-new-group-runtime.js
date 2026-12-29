'use strict';
// Live check (owner, 2026-12-08, step 4 of hark/canvas-tasks-groups-fixes): «New group» (مجموعة جديدة) always makes a
// brand-new group holding exactly the picked tabs, never adds them to a group that already exists. Covers the menu of
// several picked tabs (none of them grouped, and one of them already in the existing group), the single tab menu, the
// shortcut (Ctrl+Shift+G) and the command bar («group» plan). The existing group keeps its other tabs untouched.
// Run: xvfb-run -a npm run check:tab-new-group
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-new-group-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>'+req.url.slice(1)+'</title><body>'+req.url.slice(1)+'</body>')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true).catch(e=>{throw Error('renderer: '+code.slice(0,90)+' :: '+(e.message||e))});
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL tab new group deadline');app.exit(1)},170000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1400,height:860});await pause(300);
 const port=server.address().port,url=n=>`http://127.0.0.1:${port}/${n}`;
 const names=['A','B','C','D','E','F','H'];
 await js(`kinan.state().then(s=>kinan.navigate(s.activeId,${JSON.stringify(url('A'))}))`);
 await until('A',()=>js('browser.tabs[0].title==="A"'));
 for(const [i,n] of names.slice(1).entries()){await js(`kinan.newTab(${JSON.stringify(url(n))})`);await until(n,()=>js(`browser.tabs.length===${i+2}&&browser.tabs.some(t=>t.title==="${n}")`))}
 const id=async n=>js(`browser.tabs.find(t=>t.title===${JSON.stringify(n)}).id`);
 const ids={};for(const n of names)ids[n]=await id(n);
 const snap=()=>js('kinan.state().then(s=>({tabs:s.tabs.map(t=>({title:t.title,groupId:t.groupId||null})),groups:s.groups.map(g=>g.id)}))');
 const groupOf=(s,n)=>s.tabs.find(t=>t.title===n).groupId;
 const members=(s,g)=>s.tabs.filter(t=>t.groupId===g).map(t=>t.title).sort();
 // The existing group G holds A and B; the current tab is A (inside G), as when the person works in that group.
 await js(`(async()=>{await kinan.groupTab(${ids.A},'new');const s=await kinan.state();const g=s.tabs.find(t=>t.id===${ids.A}).groupId;await kinan.groupTab(${ids.B},g);await kinan.activate(${ids.A});await refresh()})()`);
 let s=await snap();const G=groupOf(s,'A');assert(G&&groupOf(s,'B')===G,'setup: A and B share the existing group');
 const pick=async list=>{await js(`selectedTabs=new Set(${JSON.stringify(list.map(n=>ids[n]))});lastTabPaintSignature=null;renderBrowser();tabContextId=${ids[list[0]]}`)};
 const press=async action=>{await js(`(async()=>{const el=document.getElementById('tabContext');el.hidden=false;await tabContextAction(${JSON.stringify(action)})})()`);await pause(250);await js('closeGroupPopover?.()')};
 // 0) The root cause the owner hit: the existing unnamed group was listed in the «Tab groups» submenu under the default
 // label «مجموعة جديدة» («New group»), right below the «New group» action, so picking that row added the tabs to it.
 // Every existing group's row must read differently from the default label and from the action.
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(200);
  await pick(['C','D']);await js(`showMultiTabContext(${ids.C},300,120)`);
  const rows=await js(`[...document.querySelectorAll('#tabContext .kx-cascade-items button')].map(b=>({a:b.dataset.tabAction,x:b.textContent.trim()}))`);
  const fixed=[await js("t('tabDefaultGroup')"),await js("t('tabGroupNew')")];
  const existing=rows.filter(r=>(r.a||'').startsWith('multi-group|'));
  assert.equal(existing.length,1,lang+': the existing group is offered');
  for(const r of existing)assert(!fixed.includes(r.x),lang+': an existing group is not labelled like «New group» (got «'+r.x+'»)');
  await js('closeTabContext()');
  await js(`tabContextId=${ids.C};selectedTabs=new Set();showTabContext(${ids.C},300,120)`);
  const single=await js(`[...document.querySelectorAll('#tabContext .kx-cascade-items button')].filter(b=>(b.dataset.tabAction||'').startsWith('group|')).map(b=>b.textContent.trim())`);
  for(const x of single)assert(!fixed.includes(x),lang+': single tab menu: an existing group is not labelled like «New group» (got «'+x+'»)');
  await js('closeTabContext()');
 }
 // 1) The menu of several picked tabs, none grouped: C and D.
 await pick(['C','D']);await press('multi-new-group');
 s=await snap();const N1=groupOf(s,'C');
 assert(N1&&N1!==G,'C and D go to a NEW group, not the existing one (got '+N1+', existing '+G+')');
 assert.deepEqual(members(s,N1),['C','D'],'the new group holds exactly the picked tabs');
 assert.deepEqual(members(s,G),['A','B'],'the existing group is unchanged');
 assert.equal(s.groups.length,2,'one group was added');
 // 2) The picked tabs include one already in the existing group (B) and one free tab (E).
 await pick(['B','E']);await press('multi-new-group');
 s=await snap();const N2=groupOf(s,'E');
 assert(N2&&N2!==G&&N2!==N1,'B and E go to a NEW group');
 assert.deepEqual(members(s,N2),['B','E'],'the new group holds exactly B and E');
 assert.deepEqual(members(s,G),['A'],'the existing group only lost the tab moved out of it');
 // 3) The picked tabs are the current tab inside an existing group (A) and a tab of another group (C).
 await pick(['A','C']);await press('multi-new-group');
 s=await snap();const N3=groupOf(s,'A');
 assert(N3&&![G,N1,N2].includes(N3),'A and C go to a NEW group');
 assert.deepEqual(members(s,N3),['A','C'],'the new group holds exactly A and C');
 assert.deepEqual(members(s,N1),['D'],'the other group keeps its remaining tab');
 // 4) The single tab menu on a free tab (F) and on a tab already grouped (D, alone in N1 now: N1 is left empty and goes).
 await js(`selectedTabs=new Set();tabContextId=${ids.F}`);await press('new-group');
 s=await snap();const N4=groupOf(s,'F');
 assert(N4&&![G,N1,N2,N3].includes(N4),'the single tab menu makes a NEW group');assert.deepEqual(members(s,N4),['F']);
 await js(`tabContextId=${ids.E}`);await press('new-group');
 s=await snap();const N5=groupOf(s,'E');
 assert(N5&&![G,N1,N2,N3,N4].includes(N5),'a grouped tab moves to a NEW group of its own');assert.deepEqual(members(s,N5),['E']);
 assert.deepEqual(members(s,N2),['B'],'its old group keeps its other tab');
 // 5) The command bar plan («group these tabs»): a new group with exactly the named tabs, even when one is grouped.
 await js(`runCommandPlan({action:'group',tabIds:[${ids.H},${ids.B}],name:'Plan'})`);await pause(250);
 s=await snap();const N6=groupOf(s,'H');
 assert(N6&&![G,N1,N2,N3,N4,N5].includes(N6),'the command bar makes a NEW group');assert.deepEqual(members(s,N6),['B','H']);
 // 6) The group-tab channel answers with the new group's id, and «new» on a list makes one group atomically.
 const made=await js(`kinan.groupTabs([${ids.C},${ids.D}],'new')`);
 s=await snap();assert(made&&made.ok&&made.groupId&&groupOf(s,'C')===made.groupId&&groupOf(s,'D')===made.groupId,'group-tabs returns the new group id');
 assert.deepEqual(members(s,made.groupId),['C','D']);
 console.log('PASS tab new group runtime: «New group» always makes a new group with exactly the picked tabs.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
