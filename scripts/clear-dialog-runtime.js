'use strict';
// Exercise the actual dialog in a temporary profile without submitting either form.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-clear-dialog-')));
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
require('../electron/main.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 await app.whenReady();
 let win;
 for(let i=0;i<300;i++){
  win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));
  if(win&&await win.webContents.executeJavaScript("typeof browser!=='undefined' && !!browser.activeId").catch(()=>false))break;
  await wait(100);
 }
 const js=code=>win.webContents.executeJavaScript(code);
 for(const lang of ['ar','en']){
  await js("setLanguage('"+lang+"');void 0");
  await wait(450);
  for(const theme of ['soft','midnight']){
   await js("pref.theme='"+theme+"';applyTheme();kex.appearance();clearDataDialog();void 0");
   await wait(400);
   const result=await js(`(()=>{
    const form=document.querySelector('#clearDataForm'),chips=[...form.querySelectorAll('.cd-chip')];
    const row=form.querySelector('input:checked').closest('label');
    const selected=chips.find(c=>c.getAttribute('aria-checked')==='true');
    const grid=new Set(chips.map(c=>c.offsetTop)).size===2&&new Set(chips.map(c=>c.offsetWidth)).size<=2;
    const tinted=getComputedStyle(row).backgroundColor!==getComputedStyle(row.nextElementSibling).backgroundColor;
    const fits=chips.every(c=>c.scrollWidth<=c.clientWidth+1);
    const active=getComputedStyle(selected).backgroundColor!==getComputedStyle(chips[0]).backgroundColor;
    chips[5].click();
    const all=!form.querySelector('input[value="cache"]').disabled;
    form.querySelector('[data-cd-tab="exit"]').click();
    return {grid,tinted,fits,active,all,exit:form.dataset.tab==='exit',language:document.documentElement.lang};
   })()`);
   console.log(lang,theme,result);
   if(result.language!==lang||Object.values(result).includes(false))throw Error('clear dialog regression');
   await js('closeDialog();void 0');
  }
 }
 app.exit(0);
})().catch(e=>{console.error(e);app.exit(1)});
