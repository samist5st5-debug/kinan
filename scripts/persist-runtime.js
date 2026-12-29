'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Message boxes are stubbed on Electron's dialog below, so KINAN's own in-shell boxes are switched off here.
process.env.KINAN_NATIVE_MESSAGE_BOXES='1';
// Real Electron check for interface-preference persistence (npm run check:persist). The whole app (electron/main.js)
// is started several times on the same temporary profiles, each start a separate Electron process:
//   1. edit: toolbar icon order and sides, theme, color, wallpaper, ready-made theme, a saved user theme, several
//      settings and the language are changed, then KINAN quits 50 ms later (before the 120 ms debounced copy);
//   2. reopen: every value is back, in the shell and in the main-process copy (native backup);
//   3. two windows edit at the same moment: each keeps the other's change, the later edit of one field wins,
//      and both are in the profile after another fast quit; 4. reopen and check again;
//   5. upgrade from a 0.9.78-style profile (old color name, physical sides, no settingsVersion) with values this
//      version does not know: migrated for display, unknown values kept, the one-time notice shown once;
//   6. the same profile reopened: no notice again, values kept;
//   7. an older profile (unknown theme name, unknown side, old color): rendered safely, unknown values kept.
// Plus: userData path stays stable (productName unchanged, no setName/setPath('userData') in the app).
// The edits go through the shell's own pref object and save() (the code every customization control calls).
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const PHASE=process.env.KINAN_PERSIST_PHASE||'';

if(!PHASE){
 // Orchestrator (plain Node: npm run check:persist): runs each phase in its own Electron process.
 const electronBinary=require('electron'),app={exit:code=>process.exit(code)};
 const results=[],failures=[];
 const run=(phase,profile)=>new Promise(resolve=>{
  const child=spawn(electronBinary,[__filename],{env:{...process.env,KINAN_PERSIST_PHASE:phase,KINAN_PERSIST_PROFILE:profile},stdio:['ignore','pipe','pipe']});
  let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
  const timer=setTimeout(()=>{child.kill('SIGKILL')},120000);
  child.on('exit',(code,signal)=>{clearTimeout(timer);if(code===null)err+='\n(signal '+signal+')';
   const line=out.split('\n').find(l=>l.startsWith('PERSIST-RESULT '));
   const result=line?JSON.parse(line.slice(15)):{ok:false,passed:[],failures:['no result (exit '+code+')\n'+err.slice(-1500)]};
   for(const p of result.passed)results.push(phase+': '+p);for(const f of result.failures)failures.push(phase+': '+f);
   resolve(result);
  });
 });
 (async()=>{
  try{
   const pkg=require('../package.json'),mainSource=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
   assert.equal(pkg.build.productName,'KINAN Browser');assert.equal(pkg.name,'kinan-browser');
   assert.ok(!/app\.setName\(|setPath\('userData'/.test(mainSource),'the app never renames itself or moves userData');
   results.push('userData path stable (productName "KINAN Browser", name "kinan-browser", no setName/setPath)');
  }catch(error){failures.push('userData: '+error.message)}
  const fresh=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-persist-'));
  fs.writeFileSync(path.join(fresh,'kinan-data.json'),JSON.stringify({language:'ar'}));
  for(const phase of ['edit','reopen','two-windows','reopen-two'])await run(phase,fresh);
  const upgrade=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-persist-upgrade-'));
  fs.writeFileSync(path.join(upgrade,'kinan-data.json'),JSON.stringify({language:'ar',uiPreferences:{theme:'midnight',setupSeenVersion:'0.9.0',
   dashboardLayout:{cardMode:'solid',fontScale:'large',sidebarVisible:true,toolbarItems:['home','bookmark','downloads','hark','futureIcon'],
    toolbarSides:{home:'right',bookmark:'right',downloads:'left',hark:'right',futureIcon:'right'},look:{accent:'indigo',font:'system',futureOption:'yes'}}}}));
  for(const phase of ['upgrade','upgrade-again'])await run(phase,upgrade);
  const older=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-persist-older-'));
  fs.writeFileSync(path.join(older,'kinan-data.json'),JSON.stringify({language:'en',uiPreferences:{theme:'aurora',
   dashboardLayout:{toolbarItems:['home','bogusTool'],toolbarSides:{videoSkip:'top',home:'left'},look:{accent:'gold'},cardMode:'floating'}}}));
  await run('older',older);
  if(failures.length)console.error('PERSIST FAILED:\n- '+failures.join('\n- ')+'\n(passed: '+results.join('; ')+')');
  else{console.log('PASS persist: '+results.join('; ')+'.');for(const dir of [fresh,upgrade,older])try{fs.rmSync(dir,{recursive:true,force:true})}catch{}}
  app.exit(failures.length?1:0);
 })().catch(error=>{console.error(error);app.exit(1)});
 return;
}

// One phase, inside the real app.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const {app,dialog,BrowserWindow}=require('electron');
const profile=process.env.KINAN_PERSIST_PROFILE;
app.setPath('userData',profile);app.disableHardwareAcceleration();
const passed=[],failures=[];let done=false,notices=[];
function finish(error,{quitFast=false}={}){
 if(done)return;done=true;
 if(error)failures.push(error.stack||String(error));
 process.stdout.write('PERSIST-RESULT '+JSON.stringify({passed,failures})+'\n');
 if(quitFast&&!failures.length)return; // the phase quits KINAN itself
 setTimeout(()=>app.exit(failures.length?1:0),100);
}
setTimeout(()=>finish(Error('phase timed out')),100000).unref();
process.on('uncaughtException',finish);
dialog.showErrorBox=(t,c)=>finish(Error(t+': '+c));
dialog.showMessageBox=async(...args)=>{const o=args.find(a=>a&&typeof a==='object'&&'buttons' in a)||{};notices.push(o.title||o.message||'');return{response:0}};
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const I18N=require('../ui/i18n.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=20000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(80)}}
const shells=()=>BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/ui/index.html'));
const saved=async()=>(await readFixtureProfile(profile));
const js=async(win,code)=>{
 const dbg=win.webContents.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const r=await dbg.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});
 if(r.exceptionDetails)throw Error((r.exceptionDetails.exception?.description||r.exceptionDetails.text)+'\nFixture: '+code);
 return r.result.value;
};
async function step(label,fn){try{await fn();passed.push(label)}catch(error){failures.push(label+': '+(error.message||error))}}
const ready=win=>js(win,'!!window.kinan&&!!browser.activeId&&typeof pref==="object"');
const view=win=>js(win,`(()=>{const raw=JSON.parse(localStorage.getItem('kinan-home-v1')||'null');return{pref:JSON.parse(JSON.stringify(pref)),raw,locale,theme:document.body.dataset.theme||'',accent:document.body.dataset.lookAccent||''}})()`);
// What phase "edit" sets; checked again after each reopen.
const EDIT=`(()=>{
 pref.toolbarItems=['settings','home','bookmark','downloads','screenshot','hark'];
 pref.toolbarSides={...pref.toolbarSides,home:'menu',settings:'nav',screenshot:'nav',bookmark:'menu'};
 pref.theme='midnight';pref.look={...pref.look,accent:'highNoon',fontScale:'110',tint:'medium'};
 pref.wallpaper={...pref.wallpaper,mode:'color',color:'#336699'};
 pref.savedThemes=[{id:'tmine1',name:'Mine',theme:'midnight',look:{...pref.look,accent:'firstLight'},cardMode:'solid',wallpaper:{...pref.wallpaper,mode:'color',color:'#663399'}}];
 pref.cardMode='solid';pref.fontScale='large';pref.sidebarVisible=true;pref.bookmarkBarVisible=false;pref.reducedMotion=true;
 save();setLanguage('en');return true})()`;
function checkEdited(v,store,{fontScale='large',cardMode='solid',accent='highNoon'}={}){
 const p=v.pref;
 assert.deepEqual(p.toolbarItems.slice(0,6),['settings','home','bookmark','downloads','screenshot','hark'],'icon order');
 assert.equal(p.toolbarSides.home,'menu');assert.equal(p.toolbarSides.settings,'nav');assert.equal(p.toolbarSides.screenshot,'nav');assert.equal(p.toolbarSides.bookmark,'menu');
 assert.equal(p.theme,'midnight');assert.equal(p.look.accent,accent);assert.equal(p.look.fontScale,'110');assert.equal(p.look.tint,'medium');
 assert.equal(p.wallpaper.mode,'color');assert.equal(p.wallpaper.color,'#336699');
 assert.equal(p.savedThemes?.[0]?.name,'Mine');assert.equal(p.cardMode,cardMode);assert.equal(p.fontScale,fontScale);
 assert.equal(p.sidebarVisible,true);assert.equal(p.bookmarkBarVisible,false);assert.equal(p.reducedMotion,true);
 assert.equal(v.locale,'en');assert.equal(store.language,'en');
 const ui=store.uiPreferences,l=ui.dashboardLayout;
 assert.equal(ui.theme,'midnight');assert.equal(l.look.accent,accent);assert.equal(l.cardMode,cardMode);assert.equal(l.fontScale,fontScale);
 assert.deepEqual(l.toolbarItems.slice(0,6),['settings','home','bookmark','downloads','screenshot','hark']);assert.equal(l.toolbarSides.home,'menu');
 assert.equal(l.wallpaper?.color,'#336699','native copy holds the wallpaper');
 assert.equal(l.savedThemes?.[0]?.name,'Mine','native copy holds saved themes');assert.equal(l.settingsVersion,2);
}
(async()=>{
 await app.whenReady();
 const main=await until('main window',async()=>{const w=shells()[0];return w&&await ready(w)&&w},40000);
 await sleep(1200); // restoreNativeUiPreferences has answered
 const phase=PHASE;
 if(phase==='edit'){
  await step('edits saved, then KINAN quits 50 ms later',async()=>{
   assert.equal(await js(main,EDIT),true);
   setTimeout(()=>app.quit(),50);
  });
  return finish(null,{quitFast:true});
 }
 if(phase==='reopen'||phase==='reopen-two'){
  await step('every value is back after a fast close (shell and native copy)',async()=>{
   const v=await view(main);checkEdited(v,(await saved()),phase==='reopen-two'?{fontScale:'xl',cardMode:'floating',accent:'green'}:{});
   if(phase==='reopen-two'){assert.equal(v.pref.look.accent,'green','later edit of the same field wins');assert.equal((await saved()).uiPreferences.dashboardLayout.look.accent,'green')}
  });
  await step('no upgrade notice for a profile written by this version',async()=>assert.equal(notices.length,0,notices.join(',')));
  return finish();
 }
 if(phase==='two-windows'){
  await js(main,'api.newWindow();true');
  const second=await until('second window',async()=>{const w=shells().find(w=>w!==main);return w&&await ready(w)&&w},30000);
  await sleep(800);
  await step('two windows edit at once: both changes kept everywhere',async()=>{
   await Promise.all([js(main,`pref.cardMode='floating';save();true`),js(second,`pref.fontScale='xl';save();true`)]);
   await sleep(60);
   await js(main,`pref.look={...pref.look,accent:'goldenHour'};save();true`);await sleep(30);
   await js(second,`pref.look={...pref.look,accent:'afternoonGold'};save();true`);
   await until('windows in sync',async()=>{const a=(await view(main)).pref,b=(await view(second)).pref;
    return a.cardMode==='floating'&&a.fontScale==='xl'&&b.cardMode==='floating'&&b.fontScale==='xl'&&a.look.accent==='green'&&b.look.accent==='green'},8000);
   await until('main copy has both',async()=>{const l=(await saved()).uiPreferences.dashboardLayout;return l.cardMode==='floating'&&l.fontScale==='xl'&&l.look.accent==='green'},8000);
  });
  await step('wallpaper folder rotation: one window holds the rotation lease',async()=>{
   const leads=await Promise.all([main,second].map(w=>js(w,`(()=>{const l=JSON.parse(localStorage.getItem('kinan-wallpaper-rotation-v1')||'null');return l})()`)));
   assert.ok(leads[0]===null||leads[0].id===leads[1]?.id,'a single lease');
   const source=fs.readFileSync(path.join(__dirname,'..','ui','kinan-experience.js'),'utf8');
   assert.match(source,/folderTimer=setInterval\(\(\)=>\{if\(leadsRotation\(\)\)void showFolderImage/,'only the lease holder advances the folder');
   assert.match(source,/showFolderImage\(p\(\)\.wallpaper\.folderIndex,false\)/,'the others show the image without saving');
  });
  await step('last edit, then KINAN quits 50 ms later',async()=>{
   await js(second,`pref.fontScale='xl';pref.look={...pref.look,accent:'afternoonGold'};save();true`);
   setTimeout(()=>app.quit(),50);
  });
  return finish(null,{quitFast:true});
 }
 if(phase==='upgrade'){
  await step('0.9.78 profile: colors and sides migrated for display',async()=>{
   const v=await view(main);
   assert.equal(v.pref.look.accent,'astroDawn','indigo shows as the nearest sky gradient');
   assert.equal(v.pref.toolbarSides.home,'nav');assert.equal(v.pref.toolbarSides.downloads,'menu');
   assert.equal(v.pref.cardMode,'solid');assert.equal(v.pref.fontScale,'large');assert.equal(v.pref.theme,'midnight');
   assert.ok(!v.pref.toolbarItems.includes('futureIcon'),'unknown icon is not rendered');
  });
  await step('one-time notice shown once, in the interface language, and remembered',async()=>{
   await until('notice',()=>notices.length>=1,8000);
   assert.equal(notices.length,1);assert.equal(notices[0],I18N.t('ar','kxUpgradeNoticeTitle'));
   assert.equal((await saved()).uiPreferences.upgradeNoticeSeen,true);
  });
  await step('unknown values kept in both copies after a save',async()=>{
   await js(main,`pref.sidebarVisible=false;save();true`);
   await until('native save',async()=>(await saved()).uiPreferences.dashboardLayout.sidebarVisible===false,5000);
   const l=(await saved()).uiPreferences.dashboardLayout,raw=(await view(main)).raw;
   assert.ok(l.toolbarItems.includes('futureIcon'),'native toolbarItems: '+l.toolbarItems);assert.equal(l.toolbarSides.futureIcon,'nav','the old physical side name is migrated, the unknown icon kept');
   assert.equal(l.look.futureOption,'yes');
   assert.ok(raw.toolbarItems.includes('futureIcon'),'local copy keeps the unknown icon');
   assert.equal(l.look.accent,'astroDawn');assert.equal(l.cardMode,'solid');assert.equal(l.settingsVersion,2);
  });
  setTimeout(()=>app.quit(),50);
  return finish(null,{quitFast:true});
 }
 if(phase==='upgrade-again'){
  await sleep(2500);
  await step('reopened: no second notice, values kept',async()=>{
   assert.equal(notices.length,0,notices.join(','));
   const v=await view(main),l=(await saved()).uiPreferences.dashboardLayout;
   assert.equal(v.pref.look.accent,'astroDawn');assert.equal(v.pref.cardMode,'solid');assert.equal(v.pref.sidebarVisible,false);assert.equal(v.pref.toolbarSides.home,'nav');
   assert.ok(l.toolbarItems.includes('futureIcon'));assert.equal(l.look.futureOption,'yes');
  });
  return finish();
 }
 if(phase==='older'){
  await step('older profile with unknown values renders safely',async()=>{
   const v=await view(main);
   assert.equal(v.pref.theme,'soft','unknown theme renders as the default');assert.equal(v.pref.look.accent,'goldenHour','gold shows as Golden Hour');
   assert.equal(v.pref.toolbarSides.home,'menu');assert.equal(v.pref.cardMode,'floating');
   assert.equal(await js(main,'!!document.querySelector("#browserChrome")'),true);
  });
  await step('unknown values kept after a save; notice shown once',async()=>{
   await js(main,`pref.reducedMotion=true;save();true`);
   await until('native save',async()=>(await saved()).uiPreferences.dashboardLayout.reducedMotion===true,5000);
   const ui=(await saved()).uiPreferences;
   assert.equal(ui.theme,'aurora');assert.ok(ui.dashboardLayout.toolbarItems.includes('bogusTool'));assert.equal(ui.dashboardLayout.toolbarSides.videoSkip,'top');
   await until('notice',()=>notices.length>=1,8000);assert.equal(notices.length,1);assert.equal(notices[0],I18N.t('en','kxUpgradeNoticeTitle'));
  });
  await step('choosing a theme here replaces the unknown one',async()=>{
   await js(main,`pref.theme='midnight';save();true`);
   await until('theme saved',async()=>(await saved()).uiPreferences.theme==='midnight',5000);
  });
  return finish();
 }
 finish(Error('unknown phase '+phase));
})().catch(finish);
