'use strict';
// Browsing errors that failed without a word (fix/browsing-weaknesses, round 2): site permissions asked instead of
// refused, a site's own sign-in (HTTP auth) asked in KINAN's box, "Leave site?" for pages with unsaved work, and the
// first click on a page after the translation offer appeared reaching the page.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createPermissionPrompt}=require('../electron/site-permission-prompt.js');
const {createHttpAuth,MAX_TRIES}=require('../electron/http-auth.js');
const tick=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r))};
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
(async()=>{
 // --- Site permissions: asked once, remembered per site; private windows keep answers in the session only.
 {
  const store={sitePermissions:{'https://blocked.example':{media:'block'}}},remembered=[],asked=[];let reply={response:1};
  const dialog={showMessageBox:async(_w,o)=>{asked.push(o);return reply}};
  const win={isDestroyed:()=>false},persistent={},privateSes={};
  const t={id:1},p={win,activeId:1,tabs:[t]};
  const wc=(ses=persistent,url='https://meet.example/room')=>({session:ses,getURL:()=>url});
  const prompt=createPermissionPrompt({dialog,nativeText:k=>k+'{site}',getStore:()=>store,remember:(o,k,v)=>{remembered.push([o,k,v]);(store.sitePermissions[o]||(store.sitePermissions[o]={}))[k]=v},
   resolvePage:()=>({p,tab:t}),isPersistent:s=>s===persistent});
  assert.equal(await prompt.ask(wc(),'media','https://meet.example',{mediaTypes:['video','audio']}),true,'Allow grants');
  assert.equal(asked[0].message,'permAskCameraMichttps://meet.example'.replace('https://',''),'camera and microphone named with the site');
  assert.deepEqual(remembered,[['https://meet.example','media','allow']]);
  assert.equal(await prompt.ask(wc(),'media','https://meet.example',{mediaTypes:['video']}),true);assert.equal(asked.length,1,'remembered: not asked again');
  reply={response:0};
  assert.equal(await prompt.ask(wc(),'notifications','https://news.example'),false,'Block refuses');assert.equal(store.sitePermissions['https://news.example'].notifications,'block');
  assert.equal(await prompt.ask(wc(),'usb','https://x.example'),false,'never asked: other kinds stay refused');assert.equal(asked.length,2);
  // one question at a time per tab: the same question shares the answer, another is refused for now
  let release;const slow={showMessageBox:()=>new Promise(r=>{release=r})};
  const prompt2=createPermissionPrompt({dialog:slow,nativeText:k=>k,getStore:()=>({}),remember:()=>{},resolvePage:()=>({p,tab:t}),isPersistent:()=>true});
  const a=prompt2.ask(wc(),'geolocation','https://maps.example'),b=prompt2.ask(wc(),'geolocation','https://maps.example'),c=prompt2.ask(wc(),'notifications','https://maps.example');
  assert.equal(await c,false);release({response:1});assert.deepEqual(await Promise.all([a,b]),[true,true]);
  // background tab: refused without a question
  const before=asked.length;reply={response:1};
  const bg=createPermissionPrompt({dialog,nativeText:k=>k,getStore:()=>({}),remember:()=>{},resolvePage:()=>({p:{win,activeId:2},tab:t}),isPersistent:()=>true});
  assert.equal(await bg.ask(wc(),'geolocation','https://maps.example'),false);assert.equal(asked.length,before);
  // private window: answer kept for its session, nothing written to the profile
  remembered.length=0;
  assert.equal(await prompt.ask(wc(privateSes),'geolocation','https://maps.example'),true);assert.deepEqual(remembered,[]);
  assert.equal(prompt.saved(privateSes,'https://maps.example','geolocation'),'allow');assert.equal(prompt.saved(persistent,'https://maps.example','geolocation'),undefined);
  const dl=read('electron/downloads-controller.js');
  assert(dl.includes("permissionPrompt?.ASKABLE?.has(permission)&&/^https?:/.test(site)&&!isChromeUi(wc)&&store.sitePermissions?.[site]?.[permission]!=='block'"),'the request handler asks instead of refusing');
  assert(read('electron/main.js').includes("createDownloadsController({getStore:()=>store,app,dialog,onOpenExternal:externalFromPermission,permissionPrompt,"));
 }
 // --- HTTP authentication: KINAN's box with two fields; shared by parallel requests; VPN proxy left alone.
 {
  const asked=[];let reply={response:1,values:{username:'kinan',password:'secret'}};
  const dialog={showMessageBox:async(_w,o)=>{asked.push(o);return reply}};
  const p={win:{isDestroyed:()=>false}},t={id:7};
  let clock=0;const auth=createHttpAuth({dialog,nativeText:k=>k,resolvePage:wc=>wc?.tab?{p,tab:t}:null,vpnHandles:i=>i.isProxy&&i.host==='vpn.local',now:()=>clock});
  const ev=()=>{const e={prevented:false,preventDefault(){e.prevented=true}};return e};
  const calls=[];const cb=(...a)=>calls.push(a);
  const e1=ev(),e2=ev();
  auth.onLogin(e1,{tab:true},{url:'http://router.local/'},{host:'router.local',port:80,realm:'Admin',isProxy:false},cb);
  auth.onLogin(e2,{tab:true},{url:'http://router.local/x.png'},{host:'router.local',port:80,realm:'Admin',isProxy:false},cb);
  await tick();
  assert(e1.prevented&&e2.prevented);assert.equal(asked.length,1,'one box for the page and its images');
  assert.deepEqual(asked[0].fields.map(f=>[f.name,f.type]),[['username','text'],['password','password']]);
  assert.match(asked[0].note?.text||'',/authInsecure/,'http: says the connection is not private (a warning pill in KINAN\'s box)');
  assert.deepEqual(calls,[['kinan','secret'],['kinan','secret']]);
  reply={response:0};calls.length=0;auth.onLogin(ev(),{tab:true},{url:'https://intra.example/'},{host:'intra.example',port:443,realm:'R'},cb);await tick();
  assert.deepEqual(calls,[[]],'cancel: no credentials (the site shows its own page)');
  const vpn=ev();auth.onLogin(vpn,{tab:true},{},{host:'vpn.local',isProxy:true},cb);assert.equal(vpn.prevented,false,'the VPN proxy sign-in is browser-vpn-setup.js\'s');
  const other=ev();auth.onLogin(other,null,{},{host:'x'},cb);assert.equal(other.prevented,false,'not a tab: left to Electron');
  // a site that keeps refusing gets its own error page after MAX_TRIES boxes in a minute
  reply={response:1,values:{username:'u',password:'bad'}};asked.length=0;calls.length=0;
  for(let i=0;i<MAX_TRIES+2;i++){auth.onLogin(ev(),{tab:true},{url:'https://loop.example/'},{host:'loop.example',port:443,realm:'L'},cb);await tick()}
  assert.equal(asked.length,MAX_TRIES);assert.deepEqual(calls.slice(-1),[[]]);
  const dialogSource=read('electron/kinan-dialog.js'),toolbar=require('./ui-source.js').partSource('app-toolbar.js');
  assert(dialogSource.includes("if(fieldsWanted)return {response:clean(options).cancelId")&&dialogSource.includes('answer.values=Object.fromEntries(e.box.fields'),'fields only in KINAN\'s box, values only for listed fields');
  assert(toolbar.includes("kx-box-field")&&toolbar.includes('response!==box.cancelId?Object.fromEntries'),'the shell draws the fields and sends values only with a non-cancel button');
  assert(read('electron/main.js').includes("app.on('login',(...args)=>httpAuth.onLogin(...args));"));
 }
 // --- "Leave site?" instead of a navigation cancelled without a word.
 {
  const tabs=read('electron/tabs-controller.js');
  assert(tabs.includes("on('will-prevent-unload',event=>{")&&tabs.includes("nativeText('leavePageStay'),nativeText('leavePageLeave')],defaultId:0,cancelId:0")&&tabs.includes('if(leave)event.preventDefault();'),'beforeunload asks Stay / Leave (Stay is the default; UI audit B4)');
 }
 // --- First click after the translation offer (or any panel that closes itself on an outside press) reaches the page.
 {
  const events=require('./ui-source.js').partSource('app-events.js');
  assert(events.includes("window.addEventListener('pointerdown',e=>{overlayAtPress=e.isTrusted&&hasOpenOverlay()},true);"),'the open state is read before any panel closes itself');
  assert(events.includes('&&!activeModal&&(overlayAtPress||hasOpenOverlay());'),'and used to pass the press to the page');
 }
 // Strings exist in both languages.
 const I18N=require('../ui/i18n.js');
 for(const key of ['externalAppTitle','externalAppOpen','externalAppDetail','externalAppAlways','sitePermissionExternalApp','permAskTitle','permAskCamera','permAskMic','permAskCameraMic','permAskLocation','permAskNotifications','permAskClipboard','permAllow','permBlock','leavePageTitle','leavePageDetail','leavePageLeave','leavePageStay','authTitle','authDetail','authUser','authPassword','authSignIn','authInsecure'])
  for(const lang of ['ar','en'])assert(I18N.translations[lang][key]&&I18N.translations[lang][key]!==key,lang+' '+key);
 console.log('PASS browsing errors: site permissions asked once and remembered, HTTP sign-in box, Leave site? question, first click after the translation offer reaches the page.');
})().catch(e=>{console.error('FAIL browsing errors',e);process.exit(1)});
