'use strict';
// Before/after screenshots of the colour picker (colour rules: docs/project/themes.md). Real app, throwaway profile, neutral sample data, no network.
//   node_modules\.bin\electron.cmd scripts\picker-screenshots.js <before|after> [--only=ar-light-blue]
// Writes docs/screenshots/team-review/picker/<label>/<lang>-<mode>-<colours>-<surface>.png (git-ignored).
// «dark» is the midnight theme with the «dim» dark tone; «midnight» is the same theme with the default deep tone.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {app,BrowserWindow}=require('electron');
const label=process.argv.find(a=>a==='before'||a==='after');
if(!label){console.error('usage: electron scripts/picker-screenshots.js <before|after>');process.exit(2)}
const only=(process.argv.find(a=>a.startsWith('--only='))||'').slice(7);
const out=path.join(__dirname,'..','docs','screenshots','team-review','picker',label);fs.mkdirSync(out,{recursive:true});
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-picker-shots-'));app.setPath('userData',profile);
const site=(url,title,folderId=null)=>({url,title,folderId,addedAt:1700000000000});
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',floatingBrowserEnabled:true,
 bookmarkFolders:[{id:'f1',name:'Reading',parentId:null},{id:'f2',name:'Tools',parentId:null}],
 bookmarks:[site('https://example.com/','Example'),site('https://example.org/','Sample site'),site('https://example.net/news','Sample news','f1'),site('https://example.com/docs','Sample docs','f2')]}));
app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const COMBOS={blue:['#3f74d1'],violetgreen:['#9479ec','#9fd46e'],blueamberrose:['#3f74d1','#ffc56a','#bf3060']};
const MODES={light:['soft','standard'],dark:['midnight','dim'],midnight:['midnight','standard']};
const find=file=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().includes(file));
(async()=>{
 await app.whenReady();
 let w;for(let n=0;n<600&&!w;n++){w=find('/ui/index.html');await pause(50)}
 const js=code=>w.webContents.executeJavaScript(code,true);
 for(let n=0;n<600;n++){try{if(await js(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'&&uiPreferencesRestored`))break}catch{}await pause(50)}
 await pause(1500);
 w.unmaximize();w.setBounds({x:0,y:0,width:1280,height:800});
 await js(`(()=>{const st=document.createElement('style');st.textContent='*,*::before,*::after{transition:none!important;animation:none!important}#notice{display:none!important}';document.head.append(st)})()`);
 let count=0;
 const shot=async(name,win=w)=>{await pause(500);win.webContents.invalidate();await pause(150);fs.writeFileSync(path.join(out,name+'.png'),(await win.webContents.capturePage()).toPNG());count++};
 const close=()=>js(`(()=>{for(let i=0;i<3;i++)document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));document.querySelector('#customizeModal [data-close-dialog]')?.click();document.querySelector('#dialogRoot [data-close-dialog]')?.click()})()`);
 // Every surface starts from the same single Home tab (settings and bookmarks tabs are closed again).
 const home=()=>js(`(async()=>{const first=browser.tabs[0].id;for(const t of browser.tabs.slice(1))await api.closeTab(t.id);await api.activate(first);await api.home()})()`);
 for(const lang of ['ar','en'])for(const [mode,[theme,tone]] of Object.entries(MODES))for(const [combo,stops] of Object.entries(COMBOS)){
  const base=lang+'-'+mode+'-'+combo;if(only&&!base.startsWith(only))continue;
  await close();
  await js(`(async()=>{setLanguage('${lang}');await api.setLanguage?.('${lang}');pref.theme='${theme}';Object.assign(pref.look,{darkTone:'${tone}',accent:'custom',customColor:'${stops[0]}',customAccent:'',customGradient:${JSON.stringify(stops)},accentGradient:true,loadingGradient:true});
   pref.verticalTabs=false;pref.sidebarVisible=false;pref.bookmarkBarVisible=true;save();applyTheme();kex.appearance();renderBrowser()})()`);
  await pause(700);
  await home();await pause(300);await js(`kex.openCustomize('colors')`);await shot(base+'-1-picker');
  await js(`document.querySelector('#customizeModal [data-kx-grad]')?.scrollIntoView({block:'center'})`);await shot(base+'-2-picker-circle');await close();
  await js(`clearDataDialog()`);await shot(base+'-3-buttons-dialog');await close();
  await js(`void kinanConfirm(t('sessionsUpdateAsk'),{danger:false})`);await shot(base+'-3b-buttons-primary');await js(`settleKinanConfirm(false)`);
  await js(`kex.openSettings('reset')`);await shot(base+'-4-buttons-reset');
  await js(`kex.openSettings('appearance')`);await shot(base+'-5-settings');
  await js(`api.newTab('kinan://bookmarks')`);await pause(500);await shot(base+'-6-bookmarks');
  await home();await js(`pref.verticalTabs=true;pref.verticalTabsIcons=false;pref.sidebarVisible=true;pref.sidebarAutoHide=false;save();kex.appearance();renderBrowser();sendBounds()`);await pause(500);
  await shot(base+'-7-vertical-tabs-side-panel');
  await js(`pref.verticalTabs=false;pref.sidebarVisible=false;save();kex.appearance();renderBrowser();sendBounds()`);
  const bar=find('/electron/floating/floating-bar.html');if(bar)await shot(base+'-8-floating',bar);else console.log('no floating window for '+base);
  console.log(base+' done');
 }
 console.log('saved '+count+' screenshots to '+out);
 app.exit(0);
})().catch(error=>{console.error(error&&error.stack||error);app.exit(1)});
setTimeout(()=>{console.error('timed out');app.exit(1)},560000);
