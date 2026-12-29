'use strict';
// Real Electron check of the password changes (run on Windows: npx electron scripts/autofill-signin-runtime.js).
// Local protocol fixtures, fresh temporary profile, real pointer and keyboard input:
//  1. a sign-in done from script (no form submit) offers to save, and the offer survives the page moving on;
//  2. two-step sign-in: the offer names the user from the first page;
//  3. a suggested strong password fills both fields and is saved without an offer;
//  4. fill on page load stays off on http even when turned on.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {app,dialog}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-autofill-signin-'));
app.setPath('userData',profile);app.setPath('downloads',profile);app.disableHardwareAcceleration();
let win,done=false;
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 if(error)console.error('KINAN PASSWORD RUNTIME FAILED:',error.stack||error);
 else console.log('PASS real Electron: script sign-in offer survives navigation, two-step user name, suggested strong password saved, no load fill on http.');
 if(!error){try{fs.rmSync(profile,{recursive:true,force:true})}catch{}}
 app.exit(error?1:0);
}
const deadline=setTimeout(()=>finish(Error('timed out')),120000);
process.on('uncaughtException',finish);
dialog.showErrorBox=(title,content)=>finish(Error(title+': '+content));
app.on('browser-window-created',(_e,created)=>{if(!win)win=created});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const js=async code=>{
 const r=await win.webContents.executeJavaScript('Promise.resolve().then(()=>('+code+')).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))',true);
 if(!r.ok)throw Error(r.error+'\n'+code);return r.value;
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test){for(let i=0;i<80;i++){if(await test())return;await sleep(100)}throw Error('Timed out: '+label)}
const pageView=()=>win.contentView.children.find(v=>v.webContents&&v.webContents!==win.webContents);
const pages={
 '/spa':'<div id="box"><input id="u" name="username" autocomplete="username"><input id="p" type="password" autocomplete="current-password"><button id="go" type="button" onclick="setTimeout(()=>location.href=\'/home\',50)">Sign in</button></div>',
 '/step1':'<div><input id="u" type="email" name="identifier" autocomplete="username"><button id="go" type="button" onclick="setTimeout(()=>location.href=\'/step2\',50)">Next</button></div>',
 '/step2':'<form onsubmit="event.preventDefault();setTimeout(()=>location.href=\'/home\',50)"><input id="p" type="password" autocomplete="current-password"><button id="go" type="submit">Sign in</button></form>',
 '/signup':'<form id="f" onsubmit="event.preventDefault();setTimeout(()=>location.href=\'/welcome\',50)"><input id="u" name="username" autocomplete="username"><input id="np" type="password" autocomplete="new-password"><input id="cp" type="password" name="confirm_password" autocomplete="new-password"><button id="go">Create</button></form>',
 '/login':'<form><input id="u" autocomplete="username"><input id="p" type="password" autocomplete="current-password"></form>',
 '/home':'<p>signed in</p>','/welcome':'<p>welcome</p>'};
(async()=>{
 await until('UI',async()=>win&&await js('!!window.kinan&&!!document.getElementById("passwordKey")'));
 const {fixture,picker}=require('./autofill-picker-fixture.js'),ui=picker(win);
 const html=route=>'<!doctype html><style>input,button{display:block;margin:12px;font-size:18px;width:260px}</style>'+(pages[route]||'<p>?</p>');
 const base=await fixture(html);
 const plain='http://autofill.invalid';
 await require('electron').session.defaultSession.protocol.handle('http',req=>new URL(req.url).origin===plain?new Response(html(new URL(req.url).pathname),{headers:{'Content-Type':'text/html'}}):Response.error());
 const open=async (p,site=base)=>{await js('api.navigate(browser.activeId,'+JSON.stringify(site+p)+')');await until('loaded '+p,async()=>pageView()&&pageView().webContents.getURL()===site+p&&!pageView().webContents.isLoading())};
 const page=()=>pageView().webContents;
 const click=async sel=>{page().focus();const pt=await page().executeJavaScript('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
  page().sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...pt});page().sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...pt});await sleep(120)};
 const type=async(sel,text)=>{await click(sel);await page().insertText(text);await sleep(60)};
 const enter=()=>{page().sendInputEvent({type:'keyDown',keyCode:'Enter'});page().sendInputEvent({type:'char',keyCode:'Enter'});page().sendInputEvent({type:'keyUp',keyCode:'Enter'})};
 const bubble=()=>js('!document.getElementById("autofillSaveBubble").hidden');
 const vault=()=>js('api.vaultList()');

 // 1. Script sign-in, then the page moves on: the offer is still there, and saving works.
 await open('/spa');await type('#u','sami');await type('#p','pw-12345');await click('#go');
 await until('offer after script sign-in',bubble);
 await until('page moved on',async()=>pageView().webContents.getURL()===base+'/home');await sleep(300);
 assert(await bubble(),'the offer survives the page moving on (same site)');
 await js('document.querySelector("[data-vault-response=save]").click()');await sleep(300);
 assert((await vault()).some(e=>e.username==='sami'),'saved');

 // 2. Two-step sign-in: user name on one page, password on the next.
 await open('/step1');await type('#u','me@mail.example');await click('#go');
 await until('step two',async()=>pageView().webContents.getURL()===base+'/step2'&&!pageView().webContents.isLoading());
 await type('#p','mail-pw');enter();
 await until('offer for step two',bubble);
 assert(await js('document.getElementById("autofillSaveBubble").textContent.includes("me@mail.example")'),'the offer names the user from step one');
 await js('document.querySelector(".chrome-popover-actions [data-vault-response=dismiss]").click()');await sleep(200);

 // 3. Suggested strong password: offered on the new-password field, fills both, saved without an offer.
 await open('/signup');await type('#u','newbie');await click('#np');
 await until('strong password offer',()=>ui.visible());
 await ui.click();
 await until('generated password delivered',()=>page().executeJavaScript('np.value.length>0&&cp.value.length>0'));
 const [a,b]=await page().executeJavaScript('[np.value,cp.value]');
 assert(a.length===16&&a===b,'both fields hold the same 16-character password');
 await click('#go');
 await until('saved without asking',async()=>(await vault()).some(e=>e.username==='newbie'));
 assert(!await bubble(),'no offer for a suggested password');

 // 4. Fill on page load stays off on http, even when turned on.
 await js('api.autofillSettings({autofillOnLoad:true})');
 await open('/login',plain);await sleep(800);
 assert.equal(await page().executeJavaScript('u.value+p.value'),'','never filled on http');
 finish();
})().catch(finish);
