'use strict';
// Windows shell integration: the app's identity matches the installer's shortcuts. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),pkg=require('../package.json'),nsh=read('windows/installer.nsh');

// Identity: set before anything else can create a window, with the id the shortcuts carry (APP_ID = build.appId).
const id=main.indexOf("if(process.platform==='win32')app.setAppUserModelId('"+pkg.build.appId+"');");
assert(id>0,'the app declares the installer appId as its AppUserModelId');
assert(id<main.indexOf('requestSingleInstanceLock')&&id<main.indexOf('function createWindow('),'declared before any window');
assert((nsh.match(/WinShell::SetLnkAUMI "\$new(?:Desktop|StartMenu)Link" "\$\{APP_ID\}"/g)||[]).length===2,'both shortcuts carry the same id');

// Jump list: Recent is cleared and replaced by New window / Private window (real function, mocked app).
const vm=require('node:vm'),a=main.indexOf('function updateJumpList(){'),b=main.indexOf('\nfunction createWindow(',a);assert(a>0&&b>a);
const calls=[];const app={isPackaged:true,clearRecentDocuments:()=>calls.push('clear'),setJumpList:list=>calls.push(list)};
const ctx=vm.createContext({app,fileErrorCode:require('../electron/error-log.js').fileErrorCode,jumpListTasks:require('../electron/jump-list.js').jumpListTasks,path,isPortable:()=>false,launcherPath:()=>'C:\\KINAN\\KINAN Browser.exe',process:{platform:'win32',execPath:'C:\\KINAN\\KINAN Browser.exe'},nativeText:k=>'['+k+']',console});
vm.runInContext(main.slice(a,b),ctx);ctx.updateJumpList();
assert.equal(calls[0],'clear','Recent is emptied');
const list=calls[1];assert.equal(list.length,1);assert.equal(list[0].type,'tasks','no Recent / Frequent category');
assert.deepEqual(JSON.parse(JSON.stringify(list[0].items.map(x=>[x.args,x.title,x.program]))),[['--kinan-new-window','[kxNewWindow]','C:\\KINAN\\KINAN Browser.exe'],['--kinan-private-window','[privateWindow]','C:\\KINAN\\KINAN Browser.exe'],['--kinan-floating-window','[kxFloatingBrowser]','C:\\KINAN\\KINAN Browser.exe']]);
// Jump list errors can carry the launcher path. Preserve the operation and a stable code only.
{
 const warn=ctx.console, set=app.setJumpList, synthetic='C:/Synthetic Profile/KINAN Browser.exe';
 const warnings=[];
 ctx.console={warn:(...args)=>warnings.push(args)};
 try{
  for(const code of ['EACCES',undefined,synthetic]){
   warnings.length=0;calls.length=0;
   app.setJumpList=items=>{calls.push(items);throw Object.assign(new Error('Cannot use '+synthetic),{code})};
   assert.doesNotThrow(()=>ctx.updateJumpList());
   assert.equal(calls[0],'clear');
   assert.equal(calls[1][0].items.length,3,'the same jump list is attempted');
   assert.deepEqual(warnings,[['Jump list update failed:',code==='EACCES'?'EACCES':'UNKNOWN']]);
  }
 }finally{ctx.console=warn;app.setJumpList=set;calls.length=0}
}
app.isPackaged=false;calls.length=0;ctx.updateJumpList();assert.equal(calls.length,0,'never from a development run (it would point at electron.exe)');
assert(main.includes("if(argv.includes('--kinan-private-window')){createWindow(true,HOME);return}")&&main.includes("if(argv.includes('--kinan-new-window')){createWindow(false,HOME);return}"),'a running KINAN opens the window the jump list asked for');
assert(main.includes("if(process.argv.includes('--kinan-private-window'))createWindow(true,HOME);\n  updateJumpList();"),'first start: session as usual plus the private window');
assert(main.includes("apply:s=>{s.language=lang},source:'set-language'")&&main.includes("events.on('language.changed',()=>{\n  updateJumpList();"),'jump list follows the language');

// Setup and a running KINAN: a desktop-reminder agent an earlier version left is asked to stop, then every KINAN
// program running from the installation folder counts (a browser left running without a window, the VPN engine),
// KINAN is asked to quit, and what is left is ended only on a second, explicit Yes, only inside the folder.
const cpp=read('windows/installer/setup-ui.cpp'),def=read('windows/installer/setup-ui.def'),pages=read('windows/installer/pages.nsh');
assert(cpp.includes('HANDLE process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|(terminate?PROCESS_TERMINATE:0),FALSE,item.th32ProcessID);if(!process)continue;'),'an uninspectable process is not "running"');
assert(!/BrowserRunning|WaitBrowserExit|EndBrowser/.test(cpp+def),'the single-program helpers are gone');
for(const name of ['AppRunning','WaitAppExit','EndApp','StopReminderAgent'])assert(new RegExp('^'+name+'$','m').test(def),name+' exported');
assert(cpp.includes("return n&&!_wcsnicmp(full,dir,n)&&(full[n]==L'\\\\'||full[n]==L'/');"),'inside the folder only (a sibling "KINAN Browser2" folder is not it)');
assert(cpp.includes('if(item.th32ProcessID==self)continue;'),'the remover never counts itself');
assert(cpp.includes('OpenEventW(EVENT_MODIFY_STATE,FALSE,L"Local\\\\KINAN.Reminder.Stop")'),'the agent\'s own stop signal');
// Reminders and tasks are removed: the agent is not built or shipped any more; its stop signal and login entry stay
// known so a legacy agent is retired (legacy-reminder-cleanup.js does it from KINAN, the remover deletes the entry).
assert(!fs.existsSync(path.join(__dirname,'..','windows','reminder-agent.cs')),'the reminder agent source stays removed');
assert(/DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "KINANReminder"/.test(nsh),'the remover deletes a legacy agent login entry');
const check=nsh.slice(nsh.indexOf('!macro customCheckAppRunning'),nsh.indexOf('!macroend',nsh.indexOf('!macro customCheckAppRunning')));
const order=['StopReminderAgent','kinan_check_running:','AppRunning \'(w "$INSTDIR")','"$(KAppRunning)" /SD IDNO IDYES kinan_close_browser','--kinan-quit','WaitAppExit \'(w "$INSTDIR",i 15000)','"$(KAppStillRunning)" /SD IDNO IDYES kinan_end_browser','EndApp \'(w "$INSTDIR")','Goto kinan_check_running'];
let at=-1;for(const step of order){const i=check.indexOf(step,at+1);assert(i>at,'setup step in order: '+step);at=i}
assert(!check.includes('$(appRunning)'),'the stock "could not close" text is gone');
assert(!/KINAN Reminder Agent\.exe/.test(nsh),'setup never starts or ships a reminder agent');
// The quit watchdog: a sign-in flush that never settles cannot keep KINAN running without a window.
{
 const vmq=require('node:vm'),q0=main.indexOf("app.on('before-quit',event=>{"),q1=main.indexOf('\n  });',q0)+6;
 const timers=[],calls=[];let quits=0;
 const ctx=vmq.createContext({console:{warn:()=>{}},app:{on:(n,f)=>ctx.handler=f,quit:()=>quits++,exit:c=>calls.push('exit'+c)},
  setTimeout:(f,ms)=>{timers.push([ms,f]);return {unref(){}}},clearTimeout:()=>{},QUIT_FLUSH_MS:3000,QUIT_HARD_MS:8000,SAFE_MODE:false,BROWSING_DATA:require('../electron/browsing-data.js'),store:{clearOnExit:{history:true},history:[{at:1}]},profiles:new Map(),session:{defaultSession:{}},clearCacheFor:async()=>{},clearCookiesFor:async()=>{},
  services:{disposeAll:()=>Promise.resolve(),has:()=>false},lifecycle:{isQuitting:false,storageFlushedForQuit:false,sessionReady:false,sessionSaveTimer:null},activeDownloads:new Map(),keepUnfinishedDownloads:()=>calls.push('downloads-checkpoint'),stopFastDownloads:async()=>{},confirmCloseWithDownloads:()=>{calls.push('confirm');return true},clipboardManager:{clearForQuit:()=>calls.push('clipboard-clear')},BrowserWindow:{getFocusedWindow:()=>null},
  kinanVpn:null,browserTunnel:null,loginSessions:{flush:()=>new Promise(()=>{})},accountLogins:new Map(),
  siteIconSaveTimer:null,blockCounts:{flushPending:()=>{}},fieldMemory:{flush:()=>Promise.resolve(true)},vaultQueue:Promise.resolve(false),flushPersist:()=>{},saveSessionWindows:()=>{},disposeHarkEvents:()=>{},disposeWindowEvents:()=>{}});
 const helperStart=main.indexOf('function checkpointFastDownloads('),helperEnd=main.indexOf('// Taskbar jump list',helperStart);
 assert(helperStart>0&&helperEnd>helperStart);
 vmq.runInContext(main.slice(helperStart,helperEnd),ctx);
 vmq.runInContext(main.slice(q0,q1),ctx);
 let prevented=false;ctx.handler({preventDefault:()=>{prevented=true}});
 assert(prevented&&quits===0,'quitting waits for the flush first');
 assert.deepEqual(calls,['confirm','downloads-checkpoint','clipboard-clear'],'clipboard clears only after the quit is confirmed and downloads are checkpointed');
 assert.deepEqual(ctx.store.history,[],'clear on exit empties the ticked lists once, before the last write');
 const at3=timers.find(t=>t[0]===3000),at8=timers.find(t=>t[0]===8000);assert(at3&&at8,'3 s and 8 s limits');
 at3[1]();assert.equal(quits,1,'after 3 s quitting goes on');at3[1]();assert.equal(quits,1,'only once');
 at8[1]();assert.deepEqual(calls,['confirm','downloads-checkpoint','clipboard-clear','exit0'],'after 8 s the process ends regardless');
 // A cancelled quit keeps the clipboard history: the confirmation refuses, so
 // clearForQuit is never reached and quitting is prevented.
 {
  const cancelCalls=[];let cancelPrevented=false;
  const ctxCancel=vmq.createContext({console:{warn:()=>{}},app:{on:(n,f)=>ctxCancel.handler=f,quit:()=>cancelCalls.push('quit')},
   SAFE_MODE:false,lifecycle:{isQuitting:false,storageFlushedForQuit:false,fastDownloadQuitCheckpoint:null},
   confirmCloseWithDownloads:()=>{cancelCalls.push('confirm');return false},BrowserWindow:{getFocusedWindow:()=>null},
   activeDownloads:new Map(),clipboardManager:{clearForQuit:()=>cancelCalls.push('clipboard-clear')}});
  vmq.runInContext(main.slice(q0,q1),ctxCancel);
  ctxCancel.handler({preventDefault:()=>{cancelPrevented=true}});
  assert(cancelPrevented,'a cancelled quit is prevented');
  assert.deepEqual(cancelCalls,['confirm'],'a cancelled quit does not clear the clipboard or quit');
 }
 // Independent ordinary quit attempt with one active transfer. No shutdown timer
 // is armed before the durable fast-download checkpoint has settled.
 void (async()=>{
  let stops=0,confirmations=0,release;
  const pending=new Promise(resolve=>{release=resolve});
  ctx.lifecycle.isQuitting=false;ctx.lifecycle.storageFlushedForQuit=false;
  ctx.activeDownloads.set('fixture',{item:{fast:true}});
  ctx.stopFastDownloads=()=>{stops++;return pending};
  ctx.retryConfirmedClose=retry=>retry();
  ctx.confirmCloseWithDownloads=()=>{confirmations++;return true};
  quits=0;timers.length=0;calls.length=0;
  const event={preventDefault:()=>{}};
  ctx.handler(event);ctx.handler(event);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(stops,1,'repeated quit requests share one fast-download checkpoint');
  assert.equal(confirmations,1,'the pending checkpoint does not prompt again');
  assert.equal(quits,0);assert.deepEqual(timers.map(t=>t[0]),[10000],'only the stay-open notice may run before the checkpoint settles');
  release();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(quits,1,'exactly one quit retry after the durable checkpoint');
  assert.equal(ctx.lifecycle.fastDownloadQuitCheckpoint,null);
 })().catch(error=>{console.error(error);process.exitCode=1});
}
for(const key of ['KAppRunning','KAppStillRunning','KCaption'])for(const lang of ['1033','1025'])assert(new RegExp('LangString '+key+' '+lang+' "').test(pages),key+' '+lang);
assert(pages.includes('Caption "$(KCaption)"'),'message boxes carry the setup window title');
const quitAt=main.indexOf("if(process.argv.includes('--kinan-quit')){app.quit();return;}");
assert(quitAt>main.indexOf('if(!taskInstanceOwner){app.quit();return;}')&&quitAt<main.indexOf('function createWindow('),'started alone with --kinan-quit, KINAN opens nothing');
assert(main.includes("app.on('second-instance',(_event,argv,_cwd,data)=>{if(argv.includes('--kinan-quit')){app.quit();return}"),'a running KINAN quits normally (session saved, downloads asked)');
// Pinned taskbar shortcuts: rewritten in place on every install (stay pinned, get today's icon, target, id).
const install=nsh.slice(nsh.indexOf('!macro customInstall'),nsh.indexOf('!macroend',nsh.indexOf('!macro customInstall')));
assert(install.includes('User Pinned\\TaskBar')&&install.includes('FindFirst $R7 $R8 "$R6\\KINAN Browser*.lnk"'),'only KINAN\'s own pinned shortcuts');
assert(/FindFirst[\s\S]*CreateShortCut "\$R6\\\$R8" "\$appExe" "" "\$appExe" 0[\s\S]*SetLnkAUMI "\$R6\\\$R8" "\$\{APP_ID\}"[\s\S]*FindNext[\s\S]*FindClose/.test(install),'rewritten with the program, its icon and the app id');
assert(install.indexOf('FindClose $R7')<install.indexOf("SHChangeNotify"),'Windows is told to refresh icons afterwards');
// The app also keeps its own pinned shortcuts current on each start, and tells Windows its icon through the window.
const mainSource=read('electron/main.js')+require('./ipc-modules-source.js');
assert(mainSource.includes("require('./taskbar-shortcut.js')")&&/refreshTaskbarShortcuts\(\);/.test(mainSource)&&mainSource.includes('win.setAppDetails(appDetails('),'Pinned shortcuts are refreshed at start and the window carries its icon details');
console.log('OK Windows shell: app identity matches the shortcuts; jump list has New / Private window and no Recent list; setup closes KINAN on request; pinned shortcuts refreshed.');
{const pages=read('windows/installer/pages.nsh');
 assert(/\$\{IfNot\} \$\{UAC_IsAdmin\}\n[^\n]*\n[^\n]*\n\s*!insertmacro customCheckAppRunning\n\s*ShowWindow \$HWNDPARENT \$\{SW_HIDE\}/.test(pages),'the running-app check runs before elevating (the elevated copy skips it)');
 assert(/kinan_vpn_cleanup:\n\s*StrCpy \$0 1 /.test(nsh),'a broker that never starts counts as failed');
 assert(/MessageBox MB_ABORTRETRYIGNORE\|MB_ICONEXCLAMATION "\$\(KVpnCleanupFailed\)" \/SD IDABORT IDRETRY kinan_vpn_cleanup IDIGNORE kinan_vpn_cleanup_done/.test(nsh),'a failed VPN cleanup can be retried or ignored, never blocks uninstall');
 for(const lang of ['1033','1025'])assert(new RegExp('LangString KVpnCleanupFailed '+lang+' "').test(pages));}
console.log('OK Windows installer: close check before elevation, uninstall not blocked by VPN cleanup, a legacy reminder agent is stopped and loses its login entry.');
