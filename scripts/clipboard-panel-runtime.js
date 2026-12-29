'use strict';
const {app,BrowserWindow,webContents,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
process.on('uncaughtException',error=>{console.error(error);app.exit(1)});
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-clipboard-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
// Replace Electron's text clipboard before loading any browser code.
let fixture='before consent',reads=0;
Object.defineProperties(clipboard,{
 readText:{value:async()=>{reads++;return fixture}},
 writeText:{value:async value=>{fixture=value}}
});
require('../electron/main.js');
let win,wc,view,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const press=(type,p,target,extra={})=>target.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),...extra});
const click=async p=>{press('mouseMove',p,win.webContents);await pause(30);press('mouseDown',p,win.webContents,{button:'left',clickCount:1});press('mouseUp',p,win.webContents,{button:'left',clickCount:1});await pause(120)};
const centre=sel=>js('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()');
setTimeout(()=>{console.error('FAIL clipboard deadline');app.exit(1)},180000);
(async()=>{try{
 server=http.createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="en"><title>Fixture</title><body style="font:16px sans-serif;margin:24px"><p id="t">Copied from inside the page 42</p>'+'<p>filler text</p>'.repeat(40))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:820});await pause(600);
 const url='http://127.0.0.1:'+server.address().port+'/page';
 await js('kinan.newTab('+JSON.stringify(url)+')');
 await until('page loaded',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith(url));view=win.contentView.children.find(v=>v.webContents===wc);return view&&!wc.isLoading()});
 await pause(800);

 await click(await centre('#clipboardButton'));
 await until('recording control',()=>js("!!document.querySelector('[data-clipboard-recording]:enabled')"));
 assert.equal(await js("document.querySelector('[data-clipboard-recording]').checked"),false);
 assert.equal(reads,0,'no clipboard reads before consent');
 await click(await centre('[data-clipboard-recording]'));
 await until('recording',()=>js('api.clipboardGet().then(r=>r.recording&&r.items.length===0)'));
 await click(await centre('[data-clipboard-close]'));
 for(const value of ['alpha','https://example.org/','beta '+ 'x'.repeat(400)]){
  fixture=value;
  await until('record fixture',()=>js('api.clipboardGet().then(r=>r.items.some(i=>i.text==='+JSON.stringify(value)+'))'));
 }
 const tap=async selector=>click(await centre(selector));
 const open=async()=>{
  await tap('#clipboardButton');
  await until('panel',()=>js("clipboardPanelOpen()&&document.activeElement.id==='clipboardSearch'"));
 };
 for(const lang of ['ar','en'])for(const vertical of [false,true]){
  await js("setLanguage('"+lang+"');pref.verticalTabs="+vertical+";pref.theme='"+(vertical?'midnight':'soft')+"';pref.highContrast="+(lang==='en')+";save();applyTheme();kex.appearance();refresh();void 0");
  await pause(600);
  for(const width of [850,1400]){
   win.setSize(width,740);await pause(500);
   await open();
   const check=async()=>{
    const metrics=await js(`(()=>{
     const p=$('clipboardPanel'),r=p.getBoundingClientRect(),list=p.querySelector('.clipboard-list');
     return [r.left>=0,r.right<=innerWidth+1,r.bottom<=innerHeight+1,list.scrollWidth<=list.clientWidth+1,list.clientHeight>0,p.scrollWidth<=p.clientWidth+1,r.width,getComputedStyle(p.querySelector('.clip-group:last-child')).gridTemplateColumns];
    })()`);
    console.log(lang,vertical,width,metrics);
    assert(metrics.slice(0,6).every(Boolean));
   };
   await check();
   if(width===850){
    win.minimize();await pause(400);win.restore();await pause(550);
    if(!await js('clipboardPanelOpen()'))await open();
    await check();win.maximize();await pause(600);
    if(!await js('clipboardPanelOpen()'))await open();
    await check();win.unmaximize();await pause(500);
   }
   await js('closeClipboardPanel()');
  }
 }
 await open();
 const key=async keyCode=>{
  for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode});
  await pause(150);
 };
 await win.webContents.insertText('alpha');
 await until('search',()=>js('filteredClipboardItems().length===1'));
 await key('Down');
 assert.equal(await js("document.activeElement.getAttribute('aria-activedescendant')"),'clipboardRow0');
 // Clear the search before Escape so the native search field cannot consume Escape.
 await js("$('clipboardSearch').value='';$('clipboardSearch').dispatchEvent(new Event('input',{bubbles:true}))");
 await key('Escape');
 console.log('Escape',await js("[clipboardPanelOpen(),document.activeElement.id,document.hasFocus()]"));
 await until('return focus',()=>js("!clipboardPanelOpen()&&document.activeElement.id==='clipboardButton'"));
 await open();
 await tap('[data-clip-filter="clipLinks"]');
 assert.equal(await js('filteredClipboardItems().length'),1);
 await tap('[data-clip-filter="clipAll"]');
 await tap('[data-clipboard-pin]');
 await tap('.clipboard-row:not(.is-pinned) [data-clipboard-pin]');
 const pinned=await js('filteredClipboardItems().filter(i=>i.pinned)');
 assert.equal(pinned.length,2);
 await tap('[data-clipboard-clear-all]');
 await tap('[data-kinan-confirm="yes"]');await pause(450);
 assert.equal(await js('clipboardPanelOpen()'),true);
 assert.deepEqual(await js('clipboardItems'),pinned);
 await js('closeClipboardPanel()');await open();
 assert.deepEqual(await js('clipboardItems'),pinned);
 await tap('[data-clipboard-pin]');
 await tap('.is-pinned [data-clipboard-delete]');
 await tap('[data-clipboard-clear-all]');
 await tap('[data-kinan-confirm="yes"]');await pause(450);
 assert.equal(await js('clipboardItems.length'),0);
 console.log('PASS isolated clipboard panel');app.exit(0);
}catch(error){console.error(error);app.exit(1)}})();
