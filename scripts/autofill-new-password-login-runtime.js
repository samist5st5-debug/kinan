'use strict';
// Local HTTPS fixture. A lone login marked new-password still offers saved credentials,
// while the one-field registration form offers password generation.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {app,dialog}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-autofill-newpw-'));
app.setPath('userData',profile);app.setPath('downloads',profile);app.disableHardwareAcceleration();
let win,done=false;
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 if(error)console.error('KINAN NEW-PASSWORD LOGIN RUNTIME FAILED:',error.stack||error);
 else console.log('PASS real Electron: new-password-marked sign-in form fills the password from the picked e-mail, offers the saved login on the password box, and a sign-up page still offers a strong password.');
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
const field='autocomplete="new-password"';
const pages={
 '/login':'<form onsubmit="event.preventDefault();setTimeout(()=>location.href=\'/home\',50)"><input id="u" type="text" name="email" placeholder="البريد الإلكتروني" '+field+'><input id="p" type="password" name="password" '+field+'><button id="go" type="submit">تسجيل الدخول</button></form>',
 '/join':'<form onsubmit="event.preventDefault()"><input id="u" type="text" name="email" '+field+'><input id="np" type="password" name="password" '+field+'><button id="go" type="submit">إنشاء حساب</button></form>',
 '/home':'<p>signed in</p>'};
(async()=>{
 await until('UI',async()=>win&&await js('!!window.kinan&&!!document.getElementById("passwordKey")'));
 const {fixture,picker}=require('./autofill-picker-fixture.js'),ui=picker(win);
 const html=route=>'<!doctype html><html dir="rtl"><style>input,button{display:block;margin:12px;font-size:18px;width:260px}</style>'+(pages[route]||'<p>?</p>');
 const base=await fixture(html);
 const open=async (p,site=base)=>{await js('api.navigate(browser.activeId,'+JSON.stringify(site+p)+')');await until('loaded '+p,async()=>pageView()&&pageView().webContents.getURL()===site+p&&!pageView().webContents.isLoading())};
 const page=()=>pageView().webContents;
 const click=async sel=>{page().focus();const pt=await page().executeJavaScript('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
  page().sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...pt});page().sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...pt});await sleep(120)};
 const type=async(sel,text)=>{await click(sel);await page().insertText(text);await sleep(60)};
 const bubble=()=>js('!document.getElementById("autofillSaveBubble").hidden');
 const offer=()=>ui.visible();

 // Save the login once, the way a user would.
 await open('/login');await type('#u','sami@petro.example');await type('#p','petro-pw-1');await click('#go');
 await until('save offer',bubble);
 await js('document.querySelector("[data-vault-response=save]").click()');
 await until('saved',async()=>(await js('api.vaultList()')).some(e=>e.username==='sami@petro.example'));

 // 1. Pick the e-mail: the password is filled too.
 await open('/login');await click('#u');
 await until('login offered on the e-mail box',offer);
 await ui.click();
 await until('both filled',async()=>(await page().executeJavaScript('u.value+"|"+p.value'))==='sami@petro.example|petro-pw-1');

 // 2. The password box offers the saved login, never a new strong password.
 await open('/login');await click('#p');
 await until('offer on the password box',offer);
 await ui.click();
 await until('saved password delivered',()=>page().executeJavaScript('p.value.length>0'));
 const filled=await page().executeJavaScript('p.value');
 assert.equal(filled,'petro-pw-1','the saved password, not a generated one');

 // 3. A sign-up page with one password box still offers a strong password.
 await open('/join');await click('#np');
 await until('strong password offer on sign-up',offer);
 await ui.click();
 await until('new password delivered',()=>page().executeJavaScript('np.value.length>0'));
 const made=await page().executeJavaScript('np.value');
 assert(made.length===16&&made!=='petro-pw-1','a 16-character suggested password');
 finish();
})().catch(finish);
