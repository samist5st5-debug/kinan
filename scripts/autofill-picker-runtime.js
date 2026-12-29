'use strict';
const {app,BrowserWindow,ipcMain,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const testProfile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-picker-'));
app.setPath('userData',testProfile);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-component-update');
global.fetch=async()=>new Response('{}',{status:503});
app.disableHardwareAcceleration();
for(const name of ['behavior','pip-settings'])ipcMain.on('kinan:page-'+name,event=>{event.returnValue={}});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(check,name){
 for(let i=0;i<80;i++){if(await check())return;await pause(50)}
 throw Error('timeout '+name);
}
function click(wc,x,y){
 for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,x,y,button:'left',clickCount:1});
}
async function run(){
 const ses=session.fromPartition('fixture');
 ses.protocol.handle('https',()=>new Response(`<!doctype html><style>input{display:block;height:36px}</style>
 <form><input autocomplete="username"><input type=password autocomplete="current-password"></form>
 <form><input type=password autocomplete="new-password"><input type=password autocomplete="new-password"></form>
 <button>Done</button>`,{headers:{'Content-Type':'text/html'}}));
 const win=new BrowserWindow({width:900,height:600,webPreferences:{session:ses,preload:path.resolve(__dirname,'../electron/page-preload.js'),sandbox:true,contextIsolation:true}});
 const wc=win.webContents,p={win,activeId:1},tab={id:1};
 const entry={id:'fixture',category:'password',origin:'https://fixture.invalid',username:'tester',password:'fixture-only'};
 require('./page-channels-harness.js')({},{
  store:{},findPageOwner:s=>s===wc?{p,tab}:null,
  matchingVault:(_,kind)=>kind==='password'?[entry]:[],vaultEntries:()=>[entry]
 },{showOffer:require('../electron/vault/offer-window.js').showOffer,onPage:(name,fn)=>ipcMain.on(name,fn)});
 await win.loadURL(entry.origin);
 win.show();win.focus();wc.focus();await pause(350);
 const read=source=>wc.executeJavaScript(source);
 const ui=require('./autofill-picker-fixture.js').picker(win),picker=ui.child;
 async function open(index){
  const y=await read('document.querySelectorAll("input")['+index+'].getBoundingClientRect().top+12');
  click(wc,30,Math.round(y));
  await wait(()=>picker()?.webContents.executeJavaScript('!!document.querySelector("button")'),'picker '+index);
  await pause(200);
  assert(await read('document.hasFocus()&&!document.querySelector("#kinan-autofill-suggestions")'));
 }
 await open(1);
 await ui.click();
 await wait(()=>read('document.querySelectorAll("input")[1].value==="fixture-only"'),'login');
 await open(2);
 await ui.click();
 await wait(()=>read('(()=>{const a=document.querySelectorAll("input");return a[2].value.length>=12&&a[2].value===a[3].value})()'),'generate');
 await open(1);
 await read('document.querySelector("button").focus()');
 await wait(()=>!picker()&&!tab.autofillOffer,'blur');
 await open(1);
 entry.password='keyboard-only';
 for(const keyCode of ['Down','Enter'])for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode});
 await wait(()=>read('document.querySelectorAll("input")[1].value==="keyboard-only"'),'keyboard');
 await open(1);
 await win.loadURL(entry.origin+'/next');
 await wait(()=>!picker()&&!tab.autofillOffer,'navigation');
 console.log('PASS Windows Electron login, generation, focus, blur, keyboard and navigation');
}
const deadline=setTimeout(()=>app.exit(2),30000);
app.whenReady().then(run).then(()=>{clearTimeout(deadline);app.exit(0)},err=>{console.error(err);app.exit(1)});
app.on('quit',()=>{try{fs.rmSync(testProfile,{recursive:true,force:true,maxRetries:2,retryDelay:75})}catch{}});
