'use strict';
// A link with target="_blank" must open a tab from a tab bound to a site account, exactly as it does from the
// main account. sami reported the opposite on WhatsApp Web: the first account opens the link on the first click,
// the second does nothing. This runs the real browser, puts the same fixture page in both the main account and a
// second account, clicks the same link with a real mouse event in each, and compares what happens.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {app,dialog,Menu}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-account-popup-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
let win,server,done=false;
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 if(server)server.close();
 if(error)console.error('KINAN ACCOUNT POPUP CHECK FAILED:',error.stack||error);
 else console.log('PASS account popups: a target=_blank link opens a tab from the main account and from a site account alike.');
 if(!error){try{fs.rmSync(profile,{recursive:true,force:true})}catch{}}
 app.exit(error?1:0);
}
const deadline=setTimeout(()=>finish(Error('Account popup check timed out')),120000);
process.on('uncaughtException',finish);
dialog.showErrorBox=(title,content)=>finish(Error(title+': '+content));
app.on('browser-window-created',(_event,created)=>{if(!win)win=created});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');

const js=async code=>{
 const dbg=win.webContents.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const result=await dbg.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});
 if(result.exceptionDetails)throw Error((result.exceptionDetails.exception?.description||result.exceptionDetails.text)+'\nFixture: '+code);
 return result.result.value;
};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(label,test){
 for(let i=0;i<100;i++){if(await test())return;await sleep(100)}
 throw Error('Timed out: '+label);
}
const views=()=>win.contentView.children.filter(v=>v.webContents&&v.webContents!==win.webContents);
const pageFor=async tabId=>{
 const view=views().find(v=>v.webContents.getURL().includes('127.0.0.1'));
 return view?.webContents||null;
};
// A real mouse press and release on the link, so the page sees a trusted gesture exactly as a person's click.
async function clickLink(wc,id='go'){
 const box=await wc.executeJavaScript('(()=>{const a=document.getElementById("'+id+'");const r=a.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()',true);
 wc.sendInputEvent({type:'mouseMove',x:box.x,y:box.y});
 wc.sendInputEvent({type:'mouseDown',x:box.x,y:box.y,button:'left',clickCount:1});
 await sleep(40);
 wc.sendInputEvent({type:'mouseUp',x:box.x,y:box.y,button:'left',clickCount:1});
}
const tabCount=()=>js('window.kinan.state().then(s=>s.tabs.length)');

(async()=>{
 await until('initial UI',async()=>win&&await js('!!window.kinan && typeof browser==="object" && !!browser.activeId'));
 server=http.createServer((req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  // Two shapes: a plain target=_blank anchor, and an anchor whose own handler opens the window a tick later,
  // which is what a chat app does when it checks the address before following it.
  res.end('<!doctype html><title>Link fixture</title><style>body{margin:0;font:16px sans-serif}a{display:block;padding:40px}</style>'+
   '<a id="go" href="/opened" target="_blank" rel="noopener">Open in a new tab</a>'+
   '<a id="late" href="/late" target="_blank" rel="noopener">Open after a wait</a>'+
   '<script>document.getElementById("late").addEventListener("click",async e=>{e.preventDefault();'+
   'await new Promise(r=>setTimeout(r,250));window.open(e.currentTarget.href,"_blank","noopener")});<\/script>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port+'/';

 const active=await js('browser.activeId');
 await js(`window.kinan.navigate(${active},${JSON.stringify(url)})`);
 await until('fixture loaded',()=>js('window.kinan.state().then(s=>!s.tabs.find(t=>t.id===s.activeId).loading)'));
 await sleep(400);

 // 1. The main account: the baseline sami says works. Both shapes, so the account run has something to compare to.
 const mainPage=await pageFor(active);
 const mainResults={};
 for(const id of ['go','late']){
  const before=await tabCount();
  await clickLink(mainPage,id);
  await sleep(2000);
  mainResults[id]=await tabCount()>before;
 }
 console.log('main account:',JSON.stringify(mainResults));

 // 2. A second account on the same site, the way the tab strip's "open in account" makes one.
 const account=await js('api.accountCreate("Second","teal").then(r=>JSON.stringify(r))');
 const made=JSON.parse(account);
 const accountId=made?.account?.id||made?.id||(Array.isArray(made?.accounts)?made.accounts.at(-1).id:null);
 assert.ok(accountId,'a second account was created: '+account);
 assert.ok(await require('./account-menu-driver.js')(Menu,js,sleep).add(active,'Second'),'the site opened in the second account');
 await until('second account page loaded',async()=>{
  const state=JSON.parse(await js('window.kinan.state().then(s=>JSON.stringify(s.tabs.map(t=>({id:t.id,accountId:t.accountId,loading:t.loading}))))'));
  const tab=state.find(t=>t.accountId===accountId);
  return tab&&!tab.loading;
 });
 await sleep(600);
 const accountTab=JSON.parse(await js('window.kinan.state().then(s=>JSON.stringify(s.tabs))')).find(t=>t.accountId===accountId);
 assert.ok(accountTab,'the second account has a tab');

 const accountPage=views().map(v=>v.webContents).find(wc=>wc.getURL().startsWith(url));
 assert.ok(accountPage,'the second account page is attached');

 for(const [id,what] of [['go','a plain target=_blank link'],['late','a link whose handler opens the window a tick later']]){
  const beforeAccount=await tabCount();
  await clickLink(accountPage,id);
  await sleep(2000);
  const afterAccount=await tabCount();
  const opened=afterAccount>beforeAccount;
  console.log('site account, '+id+':',opened);
  // The site account must behave exactly like the main account for the same link. A shape Chromium itself
  // refuses (it refuses a window opened a tick after the click, in every account) is not this browser's doing;
  // what this check defends is that an account never does worse than the main account.
  assert.equal(opened,mainResults[id],
   what+' must behave in a site account exactly as in the main account (main: '+mainResults[id]+', account: '+opened+')');
  if(!opened)continue;
  // Opening it is not enough: the person has to land on it, as they do from the main account.
  const state=JSON.parse(await js('window.kinan.state().then(s=>JSON.stringify({activeId:s.activeId,tabs:s.tabs.map(t=>({id:t.id,url:t.url}))}))'));
  const openedTab=state.tabs.at(-1);
  assert.equal(state.activeId,openedTab.id,what+' opens the tab in front, not behind the page');
 }
 finish();
})().catch(finish);
