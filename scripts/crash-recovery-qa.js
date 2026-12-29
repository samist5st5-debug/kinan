'use strict';
// Crash and hang recovery: a tab whose renderer ends shows KINAN's "page stopped" page with a reload button; a
// hung page asks Wait / Reload (and the question closes itself if the page recovers); a reload after a hang is
// not reported as a crash; the shell reloads itself up to three times a minute, then offers a restart. Node only; the real
// Electron behaviour is exercised by scripts/stress-runtime.js on Windows.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const I18N=require('../ui/i18n.js'),{renderNetworkErrorPage}=require('../electron/network-error-page.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');

for(const lang of ['ar','en']){
 const crash=renderNetworkErrorPage({url:'https://site.example/a?b=1',kind:'crash',errorDescription:'ERR_RENDERER_CRASHED',lang,translate:I18N.t});
 assert(crash.includes(I18N.t(lang,'pageStoppedTitle'))&&crash.includes(I18N.t(lang,'pageStoppedCrash'))&&crash.includes(I18N.t(lang,'pageStoppedHelp')));
 assert(crash.includes('href="https://site.example/a?b=1"'),'reload button loads the page again');
 const oom=renderNetworkErrorPage({url:'https://site.example/',kind:'oom',lang,translate:I18N.t});assert(oom.includes(I18N.t(lang,'pageStoppedOom')));
 const net=renderNetworkErrorPage({url:'https://site.example/',errorCode:-105,errorDescription:'ERR_NAME_NOT_RESOLVED',lang,translate:I18N.t});
 assert(net.includes(I18N.t(lang,'networkErrorTitle'))&&!net.includes(I18N.t(lang,'pageStoppedTitle')),'network failures unchanged');
}

// Main process wiring (real functions, mocked Electron).
const main=read('electron/main.js')+require('./ipc-modules-source.js');
// The slice starts at the failure pages' shared look helper (the pages read the accent and brightness from Settings).
const a=main.indexOf('const shellLook='),b=main.indexOf('function showNetworkFailure(');assert(a>0&&b>a);
const c=main.indexOf('function reloadWebsiteTab(');assert(c>b,'the network failure page and its history cleanup come before reloadWebsiteTab');
const loads=[],notices=[],dialogs=[];let answer=1;
const ctx=vm.createContext({console,URL,AbortController,store:{language:'ar'},I18N,renderNetworkErrorPage,nativeText:k=>I18N.t('ar',k),notify:()=>notices.push(1),
 safeWebURL:u=>/^https?:/.test(u),ownsPage:()=>true,securityBack:()=>'',errorLog:{write:(...x)=>notices.push(x[0])},
 dialog:{showMessageBox:(_w,o)=>{dialogs.push(o);return new Promise(r=>setTimeout(()=>r({response:answer}),5))}}});
vm.runInContext(main.slice(a,c),ctx);
const wc={loadURL:u=>{loads.push(u);return Promise.resolve()},forcefullyCrashRenderer:()=>loads.push('crash'),reload:()=>loads.push('reload')};
const t={url:'https://site.example/',title:'Site'},p={win:{isDestroyed:()=>false}};
ctx.showRendererFailure(p,t,wc,'oom');
assert(t.showingError&&t.title===I18N.t('ar','pageStoppedTitle')&&decodeURIComponent(loads[0]).includes(I18N.t('ar','pageStoppedOom')),'stopped page shown in the tab');
(async()=>{
 ctx.askAboutHungPage(p,t,wc);ctx.askAboutHungPage(p,t,wc);assert.equal(dialogs.length,1,'one question at a time');
 assert.deepEqual(JSON.parse(JSON.stringify(dialogs[0].buttons)),[I18N.t('ar','pageHangWait'),I18N.t('ar','pageHangReload')]);assert(dialogs[0].signal,'can be closed when the page recovers');
 await new Promise(r=>setTimeout(r,20));
 assert(t.expectedRendererExit&&loads.slice(-2).join()==='crash,reload','Reload ends the hung renderer and loads the page again');
 answer=0;ctx.askAboutHungPage(p,t,wc);await new Promise(r=>setTimeout(r,20));assert.equal(loads.filter(x=>x==='reload').length,1,'Wait does nothing');
 // An unreachable site (no VPN, no network): Chromium keeps the failed address as its own entry and the
 // error page lands on top of it, so Back needed two presses and the first only reloaded the failure.
 const entries=['https://first.example/','https://site.example/'],removed=[];
 const history={getActiveIndex:()=>entries.length-1,getEntryAtIndex:i=>({url:entries[i]}),
  removeEntryAtIndex:i=>{removed.push(entries[i]);entries.splice(i,1);return true}};
 // The real cleanup waits for did-navigate, because loadURL resolves before the entry is committed.
 const navigated=[];
 const failing={loadURL:u=>{loads.push(u);entries.push('data:text/html;error');navigated.forEach(fn=>fn());return Promise.resolve()},
  once:(event,fn)=>{assert.equal(event,'did-navigate','the cleanup waits for the committed navigation');navigated.push(fn)},
  isDestroyed:()=>false,navigationHistory:history};
 const failed={url:'https://first.example/'};
 ctx.showNetworkFailure(p,failed,failing,-106,'ERR_INTERNET_DISCONNECTED','https://site.example/');
 await new Promise(r=>setTimeout(r,10));
 assert(failed.showingError&&decodeURIComponent(loads.at(-1)).includes(I18N.t('ar','networkErrorTitle')),'the network failure page is shown');
 assert.deepEqual(removed,['https://site.example/'],'the failed address stops being a history entry of its own');
 // Nothing is removed when the entry before the error page is a page the person actually saw.
 const kept=[];const other={getActiveIndex:()=>1,getEntryAtIndex:()=>({url:'https://other.example/'}),removeEntryAtIndex:i=>{kept.push(i);return true}};
 const after=[];
 ctx.showNetworkFailure(p,{url:'https://first.example/'},{loadURL:()=>{after.forEach(fn=>fn());return Promise.resolve()},
  once:(_e,fn)=>after.push(fn),isDestroyed:()=>false,navigationHistory:other},-106,'ERR_INTERNET_DISCONNECTED','https://site.example/');
 await new Promise(r=>setTimeout(r,10));
 assert.deepEqual(kept,[],'a real page before the error page is left alone');
 const gone=main.slice(main.indexOf("on('render-process-gone'"),main.indexOf("on('did-fail-load'",main.indexOf("on('render-process-gone'")));
 assert(gone.includes("if(t.expectedRendererExit){t.expectedRendererExit=false;return}")&&gone.includes("if(details?.reason==='clean-exit')return;")&&gone.includes('showRendererFailure(p,t,wc,details?.reason)'));
 assert(gone.includes("on('responsive',()=>{t.hangPrompt?.abort();t.hangPrompt=null});"),'the question closes itself when the page recovers');
 const shell=main.slice(main.indexOf('const shellRestarts=[];'),main.indexOf("ui.webContents.on('unresponsive'"));
 assert(shell.includes('if(shellRestarts.length<=3){try{ui.webContents.reload()}')&&shell.includes('app.relaunch()'),'shell reloads up to three times a minute, then offers a restart');
  console.log('OK crash and hang recovery: stopped-page notice, Wait/Reload for hung pages, one Back press off the network failure page, shell self-reload with a limit.');
})().catch(e=>{console.error(e);process.exit(1)});
