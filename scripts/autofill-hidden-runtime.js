'use strict';
// Real Electron check: autofill never fills fields the user cannot see (the page helper's visibleField()).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {app,BrowserWindow}=require('electron');
const src=fs.readFileSync(path.join(__dirname,'../electron/page-preload.js'),'utf8');
const pick=re=>{const m=re.exec(src);assert(m,'found '+re);return m[0]};
const code=pick(/const shown=x=>[^\n]*\n/)+pick(/function visibleField\(x\)\{[\s\S]*?\n\}/);
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{try{
 const win=new BrowserWindow({show:false,width:900,height:700,webPreferences:{sandbox:true}});
 const html='<form><input id="ok" name="name"><input id="zero" name="email" style="width:0;height:0;border:0;padding:0"><input id="clear" name="phone" style="opacity:0">'+
  '<input id="off" name="org" style="position:absolute;left:-5000px"><div style="visibility:hidden"><input id="vh" name="city"></div><div style="display:none"><input id="dn" name="zip"></div>'+
  '<div style="height:2000px"></div><input id="below" name="country"></form>';
 await win.loadURL('data:text/html,'+encodeURIComponent(html));
 const result=await win.webContents.executeJavaScript(code+';Object.fromEntries([...document.querySelectorAll("input")].map(x=>[x.id,visibleField(x)]))');
 assert.deepEqual(result,{ok:true,zero:false,clear:false,off:false,vh:false,dn:false,below:true},JSON.stringify(result));
 console.log('PASS autofill hidden fields: zero-size, transparent, off-page and hidden fields are never filled; a field below the fold still is.');
 app.exit(0);
}catch(error){console.error(error);app.exit(1)}});
