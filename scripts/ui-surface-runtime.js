'use strict';
/* Characterization test for the shell UI (ui/app.js and whatever it is split into).
   It runs the real ui/index.html in Electron and checks two things that must survive a split:
   1. every top-level name app.js declared is still defined in the page's global scope
      (classic scripts share one scope, so a missed <script> tag or wrong load order shows up here);
   2. the main user flows still work through the live page (language, theme, menus, dialogs, settings).
   The name list lives in scripts/fixtures/ui-app-surface.json; refresh it with
   `electron scripts/ui-surface-runtime.js --update` only when a name is added or removed on purpose. */
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),baseline=path.join(__dirname,'fixtures','ui-app-surface.json');
const update=process.argv.includes('--update');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-ui-surface-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
global.fetch=async()=>new Response('{}',{status:503});
let win;const errors=[];
app.on('web-contents-created',(_e,w)=>w.on('console-message',e=>{if(e.level==='error'||/\[KinanIcons\] unknown/.test(String(e.message)))errors.push('['+phase+'] '+e.message)}));
let phase='boot';
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// The shell page forbids eval (CSP), so the code goes straight to executeJavaScript, which is not subject to it.
const js=async code=>{
 const result=await win.webContents.executeJavaScript('Promise.resolve().then(()=>('+code+')).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))',true);
 if(!result.ok)throw Error(result.error+'\nFixture: '+code);
 return result.value;
};
async function until(label,code){for(let i=0;i<100;i++){try{if(await js(code))return}catch{}await wait(50)}throw Error('Timed out: '+label)}
// Top-level declarations at column 0: `function f`, `async function f`, `const a`, `let a`.
// Names after a comma on the same declaration are not listed; that is enough to catch a lost file.
const probe=code=>js(code).catch(e=>'ERR '+String(e.message).split('\n')[0]);
function topLevelNames(source){
 const names=new Set();
 for(const line of source.split(/\r?\n/)){
  const m=line.match(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/)||line.match(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*[=,;]/);
  if(m)names.add(m[1]);
 }
 return [...names].sort();
}
(async()=>{try{
 if(update){
  const names=topLevelNames(require('./ui-source.js').appSource());
  fs.mkdirSync(path.dirname(baseline),{recursive:true});fs.writeFileSync(baseline,JSON.stringify(names,null,1)+'\n');
  console.log('Wrote '+names.length+' names to '+path.relative(root,baseline));app.exit(0);return;
 }
 const names=JSON.parse(fs.readFileSync(baseline,'utf8'));
 assert(names.length>150,'Surface baseline looks truncated: '+names.length);
 await app.whenReady();
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 win.setBounds({x:0,y:0,width:1440,height:1000});
 try{await until('shell boot','typeof kex!=="undefined"&&typeof render==="function"&&!document.getElementById("homeView").hidden')}
 catch(e){throw Error(e.message+' | kex:'+await probe('typeof kex')+' render:'+await probe('typeof render')+' homeHidden:'+await probe('document.getElementById("homeView").hidden')+' errors:'+JSON.stringify(errors))}


 phase='surface';
 // 1. Global surface. `typeof` on a name that is missing never throws, so one call lists them all.
 const types=await js('({'+names.map(n=>JSON.stringify(n)+':typeof '+n).join(',')+'})');
 const missing=names.filter(n=>types[n]==='undefined');
 assert.deepEqual(missing,[],'Names app.js used to declare are no longer defined in the page: '+missing.join(', '));

 // 2. Flows.

 phase='language';
 await js('kinan.home()');
 await until('active home','!document.getElementById("homeView").hidden');
 for(const language of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(language)+')');
  await until('language '+language,'document.documentElement.lang==='+JSON.stringify(language));
  assert.equal(await js('document.documentElement.dir'),language==='ar'?'rtl':'ltr','Direction follows language');
  await until('Home widgets render text in '+language,'!document.getElementById("homeView").hidden&&["homeDailyCard","homeWeather","homeLeague"].every(id=>document.getElementById(id)&&document.getElementById(id).textContent.trim().length>0)');
 }

 phase='theme';
 for(const theme of ['soft','midnight']){
  await js('(pref.theme='+JSON.stringify(theme)+',applyTheme())');
  assert.equal(await js('document.body.classList.contains("theme-midnight")'),theme==='midnight','Dark theme class for '+theme);
 }

 phase='settings';
 // Settings opens from the sidebar and Home returns.
 await js('(pref.sidebarVisible=true,kex.sync(),render())');
 await until('sidebar','document.querySelectorAll("#quickSidebar button").length>=6');
 await js('document.querySelector("[data-kx-sidebar=settings]").click()');
 await until('settings view','!document.getElementById("settingsView").hidden&&document.getElementById("homeView").hidden');
 await js('document.querySelector("[data-kx-sidebar=home]").click()');
 await until('home view','!document.getElementById("homeView").hidden');

 phase='menu';
 // Main menu opens; closeAllPopups() closes it and any dialog.
 await js('document.getElementById("mainmenu").click()');
 await until('main menu open','!!document.querySelector(".menu:not([hidden]),#menu:not([hidden]),[role=menu]:not([hidden])")');
 await js('closeAllPopups(false)');
 assert(await js('!document.querySelector(".menu:not([hidden]),#menu:not([hidden]),[role=menu]:not([hidden])")'),'closeAllPopups closes the main menu');

 phase='dialog';
 await js('showDialog("<p id=surface-probe>x</p>","surface-test")');
 await until('dialog open','activeModal==="surface-test"&&!!document.querySelector("#dialogRoot #surface-probe")&&document.getElementById("homeView").inert');
 await js('closeAllPopups(false)');
 assert(await js('activeModal===null'),'closeAllPopups closes the active dialog');
 // Escaping and file badges are pure helpers many widgets rely on.
 assert.equal(await js('esc(`<a href="x">&\'</a>`)'),'&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
 assert(await js('fileTypeBadge("report.PDF").includes("file-badge-pdf")&&fileTypeBadge("noext").includes("file-badge-other")'));

 assert.deepEqual(errors,[],'Console errors during the run (includes unknown KinanIcons names)');
 console.log('PASS real Electron UI surface: '+names.length+' top-level names defined, language/direction, theme, Home/Settings navigation, main menu, dialog and closeAllPopups.');
 app.exit(0);
}catch(e){console.error(e.stack||e);app.exit(1)}})();
