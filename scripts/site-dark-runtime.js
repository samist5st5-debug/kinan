'use strict';
// Site dark mode in a real Electron: two local pages (one light, one dark on its own) and a third light page that sends
// a strict Content-Security-Policy. Checks the computed background is really dark only where it should be, that a site
// choice wins, that a private window never writes, and that a KINAN theme change reaches an open page without a reload.
// Run with: npx electron scripts/site-dark-runtime.js
const {app,BrowserWindow}=require('electron');
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dark-'));
app.setPath('userData',path.join(temp,'profile'));
const {createSiteDark}=require('../electron/site-dark.js');
const PAGES={
 '/light':'<!doctype html><html><head><meta charset="utf-8"><title>light</title></head><body style="background:#ffffff;color:#111;margin:0"><h1 id="h">Light page</h1><p>White background, dark text.</p><img alt="" width="20" height="20" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></body></html>',
 '/dark':'<!doctype html><html><head><meta charset="utf-8"><title>dark</title><meta name="theme-color" content="#0b0b0b"></head><body style="background:#101010;color:#eee;margin:0"><h1>Already dark</h1><p>This site ships its own dark theme.</p></body></html>',
};
function serve(){
 return new Promise(resolve=>{
  const server=http.createServer((request,response)=>{
   const url=request.url.split('?')[0];
   if(url==='/csp'){
    response.writeHead(200,{'content-type':'text/html; charset=utf-8',
     'content-security-policy':"default-src 'self'; style-src 'self'; img-src 'self' data:; script-src 'self'"});
    response.end('<!doctype html><html><head><meta charset="utf-8"><title>csp</title></head><body style="background:#fafafa;color:#222;margin:0"><h1>Strict CSP</h1><p>A light page that refuses inline styles.</p></body></html>');
    return;
   }
   const page=PAGES[url];
   if(!page){response.writeHead(404);response.end('nope');return}
   response.writeHead(200,{'content-type':'text/html; charset=utf-8'});
   response.end(page);
  });
  server.listen(0,'127.0.0.1',()=>resolve(server));
 });
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const lum=value=>{const m=/rgba?\(([^)]+)\)/.exec(String(value||''));if(!m)return null;
 const p=m[1].split(/[,/ ]+/).map(Number);const f=n=>{n/=255;return n<=0.03928?n/12.92:Math.pow((n+0.055)/1.055,2.4)};
 return 0.2126*f(p[0])+0.7152*f(p[1])+0.0722*f(p[2])};
async function background(wc){
 return wc.executeJavaScript("(()=>{const b=getComputedStyle(document.body);return b.backgroundColor})()",true);
}
async function waitDark(wc,{dark=true,timeout=8000}={}){
 const end=Date.now()+timeout;let last='';
 while(Date.now()<end){
  last=await background(wc).catch(()=>'');
  const value=lum(last);
  if(value!==null&&(dark?value<0.25:value>0.6))return last;
  await delay(120);
 }
 throw new Error('background stayed '+last+' (wanted '+(dark?'dark':'light')+')');
}
(async()=>{try{
 await app.whenReady();
 const server=await serve();
 const base='http://127.0.0.1:'+server.address().port;
 let store={siteDark:{mode:'always',sites:{}}};
 let themeIsDark=false;
 const engine=createSiteDark({getStore:()=>store,persistSoon(){},notifyAll(){},themeDark:()=>themeIsDark});
 const win=new BrowserWindow({show:false,width:1100,height:760,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 const wc=win.webContents;
 engine.attach(wc,{isPrivate:false});
 const shots=path.join(__dirname,'..','docs','screenshots','site-dark-mode');
 fs.mkdirSync(shots,{recursive:true});

 await wc.loadURL(base+'/light');
 assert.ok(lum(await waitDark(wc))<0.25,'a light page is darkened in «always» mode');
 const lightShot=await wc.capturePage();fs.writeFileSync(path.join(shots,'runtime-light-darkened.png'),lightShot.toPNG());
 const images=await wc.executeJavaScript("[...document.images].map(i=>getComputedStyle(i).filter)",true);
 assert.ok(images.every(f=>f==='none'),'pictures are never inverted');

 await wc.loadURL(base+'/dark');
 await delay(1200);
 const darkBg=await background(wc);
 assert.ok(lum(darkBg)<0.25,'the dark page keeps its own background');
 const describedDark=engine.describe(wc,base+'/dark',false);
 assert.equal(describedDark.detectedDark,true,'the page is recognised as dark on its own');
 assert.equal(describedDark.darken,false,'an already dark page is not darkened again');
 assert.equal(describedDark.reason,'site-already-dark');
 const styles=await wc.executeJavaScript("document.querySelectorAll('style[class*=darkreader],style[id*=dark-reader]').length",true);
 assert.equal(styles,0,'the library left the dark page alone');
 fs.writeFileSync(path.join(shots,'runtime-dark-untouched.png'),(await wc.capturePage()).toPNG());

 await wc.loadURL(base+'/csp');
 assert.ok(lum(await waitDark(wc))<0.25,'a page with a strict style-src is still darkened');

 // A site choice beats the general mode, and comes back without the library.
 const off=engine.setSite({url:base+'/light',on:false});
 assert.equal(off.ok,true);
 await wc.loadURL(base+'/light');
 assert.ok(lum(await waitDark(wc,{dark:false}))>0.6,'switching a site off restores its own light background');
 const offState=engine.describe(wc,base+'/light',false);
 assert.equal(offState.on,false);assert.equal(offState.darken,false);assert.equal(offState.reason,'site-off');

 // A private window can read but never write.
 const privateAttempt=engine.setSite({url:base+'/light',on:true},{private:true});
 assert.equal(privateAttempt.ok,false);assert.equal(privateAttempt.error,'private');
 assert.equal(store.siteDark.sites['127.0.0.1']?.on,false,'the private attempt changed nothing');

 // The KINAN theme alone brings it back: auto + dark theme, on an open page, with no reload.
 store={siteDark:{mode:'auto',sites:{}}};
 engine.reapplyAll();
 await delay(600);
 assert.ok(lum(await background(wc))>0.6,'a light theme with «auto» leaves the page light');
 themeIsDark=true;
 engine.reapplyAll();
 assert.ok(lum(await waitDark(wc))<0.25,'turning KINAN dark darkens the open page without a reload');
 themeIsDark=false;
 engine.reapplyAll();
 assert.ok(lum(await waitDark(wc,{dark:false}))>0.6,'turning KINAN light restores it');

 // An old profile with no siteDark at all.
 const fresh=createSiteDark({getStore:()=>({}),persistSoon(){},notifyAll(){},themeDark:()=>true});
 assert.equal(fresh.state().mode,'auto');
 assert.equal(fresh.describe(null,base+'/light',false).available,true);

 engine.dispose();win.destroy();server.close();
 console.log('PASS site dark runtime: a light page darkens (pictures untouched), a dark page is left alone, a strict CSP page still darkens, a site choice wins both ways, a private window writes nothing, and the theme reaches an open page.');
 app.exit(0);
}catch(error){console.error('FAIL site dark runtime:',error&&error.message||error);app.exit(1)}})();
