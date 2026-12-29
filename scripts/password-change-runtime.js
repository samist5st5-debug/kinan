'use strict';
// Electron, local HTTPS fixtures, random synthetic credentials and a fresh profile only.
const {app,BrowserWindow,safeStorage,dialog}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const random=()=>require('node:crypto').randomUUID();
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-change-'));
for(const name of ['userData','downloads','sessionData'])app.setPath(name,profile);
app.disableHardwareAcceleration();app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
dialog.showErrorBox=()=>finish(Error('unexpected native error'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn){for(let i=0;i<100;i++){if(await fn())return;await sleep(100)}throw Error(label)}
const deadline=setTimeout(()=>finish(Error('timeout')),100000);
function finish(error){
 clearTimeout(deadline);
 if(error)console.error(error.stack);
 app.exit(error?1:0);
}
process.on('uncaughtException',finish);
require('../electron/main.js');
(async()=>{
 let win;
 const js=code=>win.webContents.executeJavaScript(code,true);
 await until('shell',async()=>{
  win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));
  return win&&!win.webContents.isLoading()&&await js('!!window.kinan&&!!browser.activeId');
 });
 const form=(route)=>{
  if(route.startsWith('/signin-')){
   const single=route==='/signin-step';
   const fail=route==='/signin-fail';
   return '<!doctype html><style>input,button{display:block;margin:12px;width:245px;font-size:18px}</style>'+
    '<form method="post" action="/welcome">'+(single?'':'<input id="user" autocomplete="username">')+
    '<input id="pass" type="password" autocomplete="current-password">'+
    (single?'':'<input hidden style="display:none" type="password" autocomplete="new-password">')+
    '<button id="go" type="'+(single||fail?'button':'submit')+'">Sign in</button></form>'+
    '<div role="alert" id="statusMessage"></div>'+
    (single||fail?'<script>go.onclick=()=>{go.form.remove();document.getElementById("statusMessage").textContent="'+(fail?'Incorrect password':'Signed in')+'"}</script>':'');
  }
  if(route==='/welcome')return '<h1>Signed in</h1>';
  if(route==='/account')return '<style>input{display:block;margin:8px;width:280px;height:25px}</style>'+
   '<form><input id="city" name="city"><input id="memo" placeholder="Notes"></form>'+
   '<form><input id="tel" type="tel" placeholder="Contact phone"></form>'+
   '<form id="login"><input id="user" autocomplete="username"><input id="otp" type="password">'+
   '<input id="pass" type="password" autocomplete="current-password"><input id="pin" autocomplete="one-time-code">'+
   '<input type="tel" id="sms" aria-label="رمز التحقق"><input id="authCode" type="text" placeholder="Verification code">'+
   '<input type="password" id="temp" aria-label="رمز الدخول المؤقت"></form>'+
   '<form id="signin"><input id="identifier" type="email"><button>Next</button></form>';
  if(route==='/done')return '<p>Password changed successfully</p>';
  const submit=route==='/submit';
  const result=route==='/fail'?'Password change failed':route==='/hidden'?'':'تم تغيير كلمة المرور بنجاح';
  const button=route==='/cancel'?'Cancel':route==='/other'?'Show password':route==='/fail'?'Update password':'تغيير كلمة المرور';
  return '<!doctype html><style>input,button{display:block;margin:12px;width:245px;font-size:18px}</style>'+
   '<form method="post" action="/done"><input id="old" type="password" autocomplete="current-password">'+
   '<input id="next" type="password" autocomplete="new-password"><input id="confirm" type="password" autocomplete="new-password">'+
   '<button id="go" type="'+(submit?'submit':'button')+'">'+button+'</button></form><p role="status" id="msg">'+(route==='/stale'?result:'')+'</p>'+
   (submit?'':'<script>go.onclick=()=>{'+(['/fail','/hidden'].includes(route)?'go.form.hidden=true;':'')+
    'setTimeout(()=>msg.textContent="'+result+'",150)}</script>');
 };
 const base=await require('./autofill-picker-fixture.js').fixture(form);
 const first=random(),other=random(),next=random(),last=random();
 for(const [username,password] of [['one',first],['two',other]]){
  assert(await js('api.vaultSave('+JSON.stringify({category:'password',username,password,origin:base,title:'QA'})+')'));
 }
 const ids=await js('api.vaultList().then(rows=>rows.map(x=>x.id).sort())');
 const correct=async expected=>{
  const store=await require('./runtime-fixture-profile.js')(profile);
  const entries=require('../electron/vault/secure-vault.js').read(store.vault,safeStorage).entries;
  return entries.length===2&&entries.map(x=>x.id).sort().join()===ids.join()&&entries.every(x=>
   x.password===(x.username==='one'?expected:other)&&!('currentPassword' in x));
 };
 assert(await correct(first),'fixture seeded');
 const page=()=>win.contentView.children.find(v=>v.webContents?.getURL().startsWith(base+'/'))?.webContents;
 const bubble=()=>js('!!pendingAutofillCandidate');
 async function open(route){
  await js('api.navigate(browser.activeId,'+JSON.stringify(base+route)+')');
  await until(route,()=>page()?.getURL()===base+route&&!page().isLoading());
  await sleep(200);
 }
 async function click(id){
   const wc=page();
   wc.focus();
   const pt=await wc.executeJavaScript('(()=>{const r=document.getElementById("'+id+'").getBoundingClientRect();return {x:Math.round(r.x+20),y:Math.round(r.y+10)}})()');
   for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,button:'left',clickCount:1,...pt});
   await sleep(100);
   if(id!=='go')assert.equal(await wc.executeJavaScript('document.activeElement.id'),id,'fixture input received focus');
  }
 const picker=require('./autofill-picker-fixture.js').picker(win);
 await open('/account');win.restore();win.show();win.focus();await sleep(600);
 const unexpected=[];
 for(const id of ['otp','pin','sms','authCode','temp','city','memo','tel']){
  await click(id);await sleep(300);if(await picker.visible())unexpected.push(id);
 }
 assert.deepEqual(unexpected,[],'no credentials on codes or unrelated fields');
 for(const id of ['user','pass','identifier']){
  await click(id);await until(id+' login picker',picker.visible);await picker.click();
  await until(id+' filled',()=>page().executeJavaScript('!!document.getElementById("'+id+'").value'));
  assert(await page().executeJavaScript('["otp","pin","sms","authCode","temp","city","memo","tel"].every(id=>!document.getElementById(id).value)'));
  await page().executeJavaScript('document.querySelectorAll("input").forEach(n=>n.value="")');
 }
 console.log('PASS OTP and unrelated fields, real one-step and two-step login picker');
 async function attempt(route,current,value,confirmation=value){
  await open(route);const wc=page();
  for(const [id,text] of [['old',current],['next',value],['confirm',confirmation]]){
   await click(id);await wc.insertText(text);await sleep(70);
  }
  await click('go');
 }
 async function answer(action){
  await until('visible update prompt',()=>js('!$("autofillSaveBubble").hidden'));
  assert(await js('pendingAutofillCandidate.label==="one"&&!!pendingAutofillCandidate.existingId&&$("autofillSaveBubble").textContent.includes(t("vaultUpdatePasswordPrompt"))'));
  await js('document.querySelector("[data-vault-response='+action+']").click()');await sleep(400);
 }
 await attempt('/js',first,next);
 await until('JavaScript change, form remains visible',bubble);
 assert(await correct(first),'no write until accepted');
 if(process.env.KINAN_QA_SHOTS){
  await sleep(750);
  const box=await js('(()=>{const r=$("autofillSaveBubble").getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.ceil(r.width),height:Math.ceil(r.height)}})()');
  fs.writeFileSync(path.join(process.env.KINAN_QA_SHOTS,'update.png'),(await win.webContents.capturePage(box)).toPNG());
 }
 await answer('save');await until('only matching account updated',()=>correct(next));
 console.log('PASS JS visible form, explicit approval and matching account');
 await attempt('/submit',next,last);await until('form POST',bubble);
 assert(await correct(next));await answer('save');await until('POST update',()=>correct(last));
 console.log('PASS ordinary POST and navigation');
 await attempt('/dismiss',last,random());await until('dismiss prompt',bubble);await answer('dismiss');
 assert(await correct(last));
 for(const route of ['/cancel','/other','/fail','/hidden','/stale','/mismatch']){
  const value=random();await attempt(route,last,value,route==='/mismatch'?random():value);
  await sleep(1800);assert(!await bubble(),route+' must not offer');assert(await correct(last));
 }
 console.log('PASS dismiss, cancel, unrelated action, failure, hide alone and confirmation mismatch');
 // Real saved-account picker, manual replacement, then another login using the saved result.
 async function pickLogin(route,expected){
  await open(route);await click('pass');await until('login choices',picker.visible);
  const popup=picker.child().webContents;
  const pt=await popup.executeJavaScript(`(()=>{
   const button=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('one'));
   const r=button.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
  })()`);
  for(const type of ['mouseDown','mouseUp'])popup.sendInputEvent({type,...pt,button:'left',clickCount:1});
  await until('expected credential filled',()=>page().executeJavaScript('document.getElementById("pass").value==='+JSON.stringify(expected)));
 }
 async function replaceLogin(route,old,value){
  await pickLogin(route,old);
  const wc=page();wc.focus();await wc.executeJavaScript('document.getElementById("pass").select()');
  await wc.insertText(value);await sleep(100);
  assert(await wc.executeJavaScript('document.getElementById("pass").value==='+JSON.stringify(value)),'manual edit reached login field');
  assert.equal(await wc.executeJavaScript('Array.from(document.querySelectorAll("input[type=password]")).filter(n=>n.getClientRects().length).length'),1);
  await click('go');
  if(route==='/signin-post')await until('sign-in landed',()=>wc.getURL()===base+'/welcome');
 }
 const updated=random(),updatedAgain=random();
 await replaceLogin('/signin-fail',last,random());await sleep(1700);
 assert(!await bubble(),'failed sign-in never offers an update');assert(await correct(last));
 await replaceLogin('/signin-post',last,updated);await until('ordinary sign-in update',bubble);
 assert(await correct(last));await answer('save');await until('ordinary update accepted',()=>correct(updated));
 await replaceLogin('/signin-step',updated,updatedAgain);await until('password only account update',bubble);
 assert(await correct(updated));await answer('save');await until('account update accepted',()=>correct(updatedAgain));
 await pickLogin('/signin-post',updatedAgain);
 console.log('PASS edited saved login, failure guard, explicit update and next sign-in autofill');
 finish();
})().catch(finish);
