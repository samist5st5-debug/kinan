'use strict';
// Run with Electron. Optional KINAN_QA_SHOTS directory contains only these synthetic UI windows.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-buttons-')),file=path.join(dir,'تقرير.pdf');
fs.writeFileSync(file,'fixture');
for(const key of ['userData','sessionData','downloads'])app.setPath(key,dir);
app.disableHardwareAcceleration();app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(dir,'kinan-data.json'),JSON.stringify({language:'ar',floatingBrowserEnabled:true,startupMode:'home',
 downloads:[{id:'fixture-download',filename:path.basename(file),path:file,status:'completed',total:7,received:7,at:Date.now(),url:'https://example.test/report.pdf'}]}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=(win,code)=>win.webContents.executeJavaScript(code,true);
const get=file=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/'+file+'.html'));
async function wait(label,fn){for(let i=0;i<140;i++){try{if(await fn())return}catch{}await pause(80)}throw Error(label)}
const rect=(w,sel)=>js(w,'(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)}})()');
const mouse=(w,type,x,y,button='left')=>w.webContents.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button,clickCount:1});
async function point(w,sel){
 const r=await rect(w,sel),z=w.webContents.getZoomFactor();
 assert(r.width&&r.height,'visible '+sel);
 return [(r.x+r.width/2)*z,(r.y+r.height/2)*z];
}
async function click(w,sel,button='left'){
 const p=await point(w,sel);
 for(const type of ['mouseMove','mouseDown','mouseUp'])mouse(w,type,...p,button);
 await pause(280);
}
const issues=[],shots=process.env.KINAN_QA_SHOTS;
async function inspect(w,label,panel,controls,sample,on){
 mouse(w,'mouseMove',2,85);await pause(350);
 const rows=await js(w,'[...document.querySelectorAll('+JSON.stringify(controls)+')].filter(n=>n.getClientRects().length).map(n=>({key:n.id||n.dataset.action||n.className||n.textContent.trim().slice(0,24),image:getComputedStyle(n).backgroundImage,disabled:n.disabled}))');
 assert(rows.length,label+' rows');
 const bad=rows.filter(row=>row.image!=='none').map(row=>row.key);
 console.log(label,on,rows.length,'disabled',rows.filter(r=>r.disabled).length,'tinted',bad.length,bad.slice(0,4));
 if(bad.length)issues.push(label);
 const el='document.querySelector('+JSON.stringify(sample)+')';
 async function shot(state){
  if(!shots)return;
  const box=panel?await rect(w,panel):undefined;
  const image=await w.webContents.capturePage(box);
  fs.writeFileSync(path.join(shots,label+'-'+Number(on)+'-'+state+'.png'),image.toPNG());
 }
 await shot('rest');
 const dbg=w.webContents.debugger;
 if(!dbg.isAttached())dbg.attach('1.3');
 const send=(method,params)=>dbg.sendCommand(method,params);
 await send('DOM.enable');await send('CSS.enable');
 const {root}=await send('DOM.getDocument');
 const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:sample});
 async function state(...forcedPseudoClasses){
  await send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses});await pause(260);
  return js(w,'(()=>{const s=getComputedStyle('+el+');return [s.backgroundColor,s.color,s.boxShadow,s.outlineStyle,s.textDecorationLine,s.backgroundImage].join("|")})()');
 }
 await js(w,'document.activeElement?.blur()');
 const rest=await state(),hover=await state('hover');await shot('hover');
 const pressed=await state('hover','active'),focus=await state('focus','focus-visible');
 await state();dbg.detach();
 console.log(label,'hover/pressed/focus vs rest',rest!==hover,rest!==pressed,rest!==focus);
 if(['menu','strip','window','toolbar','settings nav'].includes(label)&&hover===rest)issues.push(label+' hover');

}
setTimeout(()=>app.exit(2),180000);
(async()=>{
 await wait('startup',()=>get('index')&&get('floating-bar')&&js(get('index'),'!!browser.activeId'));
 await require('./autofill-picker-fixture.js').fixture(()=>'<p>fixture</p>');
 const m=get('index'),bar=get('floating-bar'),main=code=>js(m,code);
 m.restore();m.show();m.focus();
 for(const on of [true,false]){
  await main('pref.look.accentGradient='+on+';applyTheme();kex.appearance();kex.openSettings("profile")');
  await wait('settings profile',()=>main('!!document.querySelector("#kxSettingsNav button.selected")?.getClientRects().length'));
  await inspect(m,'settings nav','#kxSettingsNav','#kxSettingsNav button','#kxSettingsNav [data-kx-section="appearance"]',on);
  assert(await main('!!document.querySelector("#kxSettingsNav button.selected")&&!!document.querySelector("#kxSettingsNav button[data-kx-nav-toggle]")'));
  assert.equal(await main('getComputedStyle(document.querySelector("#kxSettingsContent [data-kx-group=kxProfile] button.kx-action")).backgroundImage.includes("gradient")'),on,'profile action follows the theme gradient');
  for(const section of ['profile','language','appearance']){
   await main('kex.openSettings("'+section+'")');
   await wait(section,()=>main('document.querySelector("#kxSettingsNav .selected")?.dataset.kxSection==="'+section+'"'));
   if(section!=='appearance')await inspect(m,'settings rows '+section,'#kxSettingsContent','#kxSettingsContent .kx-group-toggle','#kxSettingsContent .kx-group-toggle',on);
  }
  await main('kex.openCustomize("list")');
  await wait('appearance navigation',()=>main('!!document.querySelector("#customizeModal [data-kx-custom]")?.getClientRects().length'));
  await inspect(m,'settings rows studio','#customizeModal .kx-studio-nav','#customizeModal .kx-studio-nav [data-kx-custom]','#customizeModal .kx-studio-nav [data-kx-custom]:not(.selected)',on);
  await main('document.querySelector("#customizeModal .kx-custom-close").click()');await pause(250);
  await main('void kinanConfirm("QA",{confirmLabel:"siteAppsUninstallKeepData",extraLabel:"siteAppsUninstallDeleteData",dangerOnExtra:true})');
  await pause(400);
  const dialog=await main(`(()=>{
   const root=document.getElementById('confirmRoot');
   const centers=['.dialog-close','.kd3-ico'].map(sel=>{
    const box=root.querySelector(sel),a=box.getBoundingClientRect(),b=box.querySelector('svg').getBoundingClientRect();
    return [b.x+b.width/2-a.x-a.width/2,b.y+b.height/2-a.y-a.height/2];
   });
   const actions=[...root.querySelectorAll('.modalactions button')].map(x=>[x.dataset.kinanConfirm,x.classList.contains('danger'),getComputedStyle(x).backgroundColor]);
   const cancel=getComputedStyle(root.querySelector('.modalactions [data-kinan-confirm=no]'));
   return {centers,actions,cancel:[cancel.backgroundColor,cancel.backgroundImage,cancel.boxShadow]};
  })()`);
  console.log('dialog icons and actions',JSON.stringify(dialog));
  assert.notEqual(dialog.cancel[0],'rgba(0, 0, 0, 0)','secondary action retains its surface');
  assert.equal(dialog.cancel[1].includes('gradient'),on);
  assert.equal(dialog.cancel[2],'none','no extra inner stroke');
  assert(dialog.centers.flat().every(d=>Math.abs(d)<.6));
  assert.deepEqual(dialog.actions.map(([id,danger])=>[id,danger]),[['extra',true],['no',false],['yes',false]]);
  assert(dialog.actions.slice(1).every(x=>x[2]!==dialog.actions[0][2]));
  await main('document.querySelector("#confirmRoot .dialog-close").click()');
 }
 if(process.env.KINAN_SETTINGS_ONLY){assert.deepEqual(issues,[]);console.log('PASS settings navigation');return app.exit(0)}
 await main('kinan.newTab(\"kinan://home\")');await pause(500);
 await js(bar,'floating.navigate("https://autofill.invalid/tab")');
 await wait('tab',()=>js(bar,'!!document.querySelector("#tabs .tab")'));
 const card=async(name,selector)=>{
  const file='floating-'+name;
  await wait(name,()=>get(file)?.isVisible()&&js(get(file),'!!document.querySelector('+JSON.stringify(selector)+')'));
  return get(file);
 };
 for(const on of [true,false]){
  m.show();m.focus();
  await main('pref.look.accentGradient='+on+';applyTheme();kex.appearance();save();true');await pause(1000);
  assert.equal(await main('document.documentElement.dir'),'rtl');
  assert.equal(await main('document.body.dataset.lookAccentGradient==="true"'),on);
  await inspect(m,'window','.window-controls','.window-controls button','#windowMinimize',on);
  const maximized=m.isMaximized();
  await main('$("windowMaximize").click()');await wait('maximize',()=>m.isMaximized()!==maximized);
  await main('$("windowMaximize").click()');await wait('restore',()=>m.isMaximized()===maximized);
  await main('$("windowMinimize").click()');await wait('minimize',()=>m.isMinimized());
  m.restore();m.show();m.focus();await pause(450);
  await inspect(m,'toolbar','.navigation','.navigation button:not(.nav-update)','#mainmenu',on);
  await click(m,'#mainmenu');
  await inspect(m,'menu','#menu','#menu button','#menu [data-kx-menu="new-window"]',on);
  await main('hideMenu();document.querySelector(".tabstrip").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:350,clientY:90}))');
  await inspect(m,'strip','#tabContext','#tabContext button','#tabContext [data-strip-command="restoreTab"]',on);
  await main('closeTabContext();$("downloadsToolbar").click()');
  await inspect(m,'downloads','#downloadsPopover','#downloadsPopover button','.recent-download-row',on);
  await main('closeDownloadsPopover();downloadManager()');
  await inspect(m,'manager','#downloadManagerList','#downloadManagerList button','.download-file-name',on);
  await main('closeDialog();$("addons").click()');
  if(await main('!!document.querySelector(".addon-tile")'))await inspect(m,'addons','#addonsLauncher','.addon-tile','.addon-tile:not(.is-on)',on);
  await main('closeAddonsLauncher()');
  bar.show();bar.focus();await pause(200);
  await inspect(bar,'floating-bar','#bar','#bar button','[data-action="reload"]',on);
  await js(bar,'floating.action("tools-menu",{ids:["adblock","screenshot","bookmarks"],anchor:{x:40,width:32}})');
  const tools=await card('tools','.tool');
  await inspect(tools,'tools',null,'button','.tool:not([aria-pressed=true])',on);
  await js(tools,'void floating.action("tools-close")').catch(()=>{});await pause(200);
  await js(bar,'floating.action("downloads")');
  const downloads=await card('downloads','.item .name');
  await inspect(downloads,'float-downloads',null,'button,.item .name','#folder',on);
  await js(bar,'floating.action("downloads-close")');await pause(200);
  await click(bar,'#tabs .tab','right');
  const menu=await card('tabmenu','button:enabled');
  await inspect(menu,'float-tabs',null,'button','button:enabled',on);
  await js(menu,'void floating.action("tabmenu-close")').catch(()=>{});await pause(230);

 }
 assert.deepEqual(issues,[]);
 console.log('PASS Arabic menus and buttons with gradient on and off');
 app.exit(0);
})().catch(e=>{console.error(e.stack);app.exit(1)});
