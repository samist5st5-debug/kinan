'use strict';
const {app,BrowserWindow,WebContentsView,ipcMain,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {fixture,picker}=require('./autofill-picker-fixture.js');
const testProfile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-picker-layout-'));
app.setPath('userData',testProfile);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
global.fetch=async()=>new Response('{}',{status:503});
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
app.disableHardwareAcceleration();
for(const name of ['behavior','pip-settings'])ipcMain.on('kinan:page-'+name,event=>{event.returnValue={}});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(check,label){
 for(let i=0;i<80;i++){if(await check())return;await pause(50)}
 throw Error('timeout '+label);
}
async function run(){
 const ses=session.fromPartition('layout-fixture');
 const form='<form style="margin:0"><input type="password" autocomplete="current-password" style="height:32px"></form>';
 const signup='<form style="margin:0"><input type="password" autocomplete="new-password" style="height:32px;display:block"><input type="password" autocomplete="new-password" style="height:32px;display:block"></form>';
 const origin=await fixture(route=>'<style>body{margin:0}iframe{border:none}</style>'+(route==='/join'?signup:form)+
  (route==='/frame'?'<iframe src="/login"></iframe>':''),ses);
 const win=new BrowserWindow({width:325,height:250,frame:false,show:false}),ui=picker(win);
 const tabs=[1,2].map(id=>({id,url:origin+(id===1?'/frame':'/login'),view:new WebContentsView({webPreferences:{
  session:ses,backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegrationInSubFrames:true,preload:path.resolve(__dirname,'../electron/page-preload.js')}})}));
 const p={win,ui:new WebContentsView(),tabs,activeId:1,sidebarWidth:0,bounds:{y:0}};
 const store={language:'ar',uiPreferences:{theme:'midnight'}},entries=Array.from({length:9},(_,i)=>({id:String(i),category:'password',origin,username:'user'+i,password:'fixture'+i}));
 require('./page-channels-harness.js')({},{
  store,findPageOwner:wc=>{const tab=tabs.find(t=>t.view.webContents===wc);return tab?{p,tab}:null},
  matchingVault:(_,kind)=>kind==='password'?entries:[],vaultEntries:()=>entries
 },{showOffer:require('../electron/vault/offer-window.js').showOffer,onPage:(name,fn)=>ipcMain.on(name,fn)});
 const {showTab}=require('../electron/view-layout.js').createViewLayout({getStore:()=>store,notify(){},localPage:()=>false,getVideoSkipService:()=>null});
 const [left,right]=tabs.map(t=>t.view.webContents);
 await win.loadURL('about:blank');
 win.contentView.addChildView(p.ui);
 await p.ui.webContents.loadURL('about:blank');
 for(const t of tabs){win.contentView.addChildView(t.view);t.view.setBounds({x:0,y:0,width:320,height:240})}

 win.show();win.focus();
 function activate(id){p.activeId=id;showTab(p)}
 async function open(wc){
  await wait(()=>wc.isFocused(),'focused pane');
  await wc.executeJavaScript('document.activeElement.blur()');
  await closed();
  await pause(400);
  for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,x:60,y:20,button:'left',clickCount:1});
  await wait(ui.visible,'picker in tab '+p.activeId);
  await pause(150);
  assert(await ui.visible());
 }
 const closed=()=>wait(()=>!ui.child()&&tabs.every(t=>!t.autofillOffer),'dismissal');
 activate(1);
 await left.loadURL(tabs[0].url);left.focus();
 await open(left);
 const area=win.getContentBounds(),box=ui.child().getBounds();
 assert(box.x>=area.x&&box.y>=area.y&&box.x+box.width<=area.x+area.width&&box.y+box.height<=area.y+area.height);
 assert(await ui.child().webContents.executeJavaScript('document.body.scrollHeight>innerHeight'));
 const fieldBottom=await left.executeJavaScript('document.querySelector("input").getBoundingClientRect().bottom');
 assert(Math.abs(box.y-(area.y+tabs[0].view.getBounds().y+fieldBottom*left.getZoomFactor()))<=2,'Pointer starts at the field edge, panel starts 6 DIP below');
 assert(await ui.child().webContents.executeJavaScript('document.documentElement.dir==="rtl" && document.documentElement.dataset.dark==="true" && document.querySelectorAll("button[aria-selected]").length===9 && !!document.querySelector("footer .manage") && !document.querySelector("header")'));
 console.log('PASS field anchoring and inherited dark Arabic theme with nine rows');
 for(const type of ['keyDown','keyUp'])left.sendInputEvent({type,keyCode:'Tab'});
 await closed();
 const frame=left.mainFrame.frames[0];
 assert(await frame.executeJavaScript('document.activeElement.tagName==="INPUT" && document.activeElement.value===""'));
 assert.equal(await left.executeJavaScript('document.querySelector("input").value'),'');
 console.log('PASS small window containment, scrollable rows and iframe focus dismissal');
 await open(left);
 activate(2);
 await right.loadURL(tabs[1].url);right.focus();
 await closed();
 assert(!win.contentView.children.includes(tabs[0].view));
 console.log('PASS switch via showTab');
 win.setSize(1000,600);
 await pause(250);
 p.split={ids:[1,2],ratio:.5};
 activate(1);
 assert(tabs.every(t=>win.contentView.children.includes(t.view)));
 await open(left);
 right.focus();
 await closed();
 assert(right.isFocused());assert.equal(p.activeId,2);
 activate(2);
 await open(right);
 activate(1);
 await closed();
 assert(left.isFocused());
 assert.equal(await right.executeJavaScript('document.querySelector("input").value'),'');
 await open(left);
 for(const type of ['keyDown','keyUp'])left.sendInputEvent({type,keyCode:'Down'});
 await wait(ui.selected,'browser-owned highlight');
 await wait(()=>ui.child()?.webContents.executeJavaScript(`(()=>{const p=document.querySelector('.km-hl'),b=document.querySelector('button[aria-selected="true"]');if(!p||!b)return false;const s=getComputedStyle(p),r=p.getBoundingClientRect(),q=b.getBoundingClientRect();return Number(s.opacity)>.8&&s.backgroundColor!=='rgba(0, 0, 0, 0)'&&Math.abs(r.top-q.top)<3&&Math.abs(r.height-q.height)<3})()`),'visible browser-owned password highlight');
 await ui.click();
 await wait(()=>left.executeJavaScript('document.querySelector("input").value==="fixture0"'),'picker fixture click');
 assert.equal(await frame.executeJavaScript('document.querySelector("input").value'),'');
 console.log('PASS shared picker helper highlights and clicks the first row, leaving iframe empty');
 await closed();
 console.log('PASS split focus and active pane switch');
 await left.loadURL(origin+'/join');left.focus();
 await open(left);await ui.click();
 await wait(()=>left.executeJavaScript('(()=>{const fields=[...document.querySelectorAll("input")];return fields[0].value.length>=12&&fields[0].value===fields[1].value})()'),'generated password and confirmation');
 await closed();
 console.log('PASS trusted picker generates and confirms a new password without changing the login flow');
}
setTimeout(()=>app.exit(2),30000);
app.whenReady().then(run).then(()=>app.exit(0),err=>{console.error(err);app.exit(1)});
app.on('quit',()=>{try{fs.rmSync(testProfile,{recursive:true,force:true,maxRetries:2,retryDelay:75})}catch{}});
