'use strict';
// Build the static web preview first. Run with Electron in a disposable offscreen browser, no desktop capture.
const {app,BrowserWindow}=require('electron'),path=require('node:path'),os=require('node:os'),fs=require('node:fs'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dusk-backdrop-'));
app.setPath('userData',temp);app.setPath('sessionData',temp);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const root=path.join(__dirname,'..'),file=path.join(root,'web-preview','dist','index.html');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1200,height:780,webPreferences:{offscreen:true,backgroundThrottling:false}});
 const js=s=>w.webContents.executeJavaScript(s,true);
 w.webContents.on('console-message',e=>{if(e.level==='error'&&!String(e.message).includes('ERR_NAME_NOT_RESOLVED'))console.error(e.message)});
 await w.loadFile(file);
 for(let i=0;i<100&&!await js("typeof kex!=='undefined'&&typeof pref!=='undefined'&&!!document.querySelector('#homeView .background')");i++)await delay(50);
 await js("kex.openCustomize('colors');void 0");
 await delay(250);
 assert(await js("(()=>{const chip=document.querySelector('#customizeModal [data-kx-look-accent=duskSky]');if(!chip)return false;chip.click();return true})()"));
 await delay(250);
 assert.equal(await js("pref.look.accent"),'duskSky');
 assert.equal(await js("document.body.dataset.lookBackdrop"),'true');
 const inspect=()=>js("(async()=>{const bg=document.querySelector('#homeView .background'),before=getComputedStyle(bg,'::before').backgroundImage,after=getComputedStyle(bg,'::after').backgroundImage;"+
  "const img=await KINAN_HOME_APPEARANCE.backdropSample();if(!img)return {before,after};const c=document.createElement('canvas');c.width=96;c.height=64;"+
  "const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const a=ctx.getImageData(0,0,96,64).data,colors=new Set();let bright=0;"+
  "for(let i=0;i<a.length;i+=4){colors.add(a[i]+':'+a[i+1]+':'+a[i+2]);bright+=a[i]+a[i+1]+a[i+2]}return {before,after,colors:colors.size,brightness:bright/(a.length/4*3),alpha:a[3]}})()");
 const light=await inspect();assert.match(light.before,/radial-gradient/);assert.match(light.after,/linear-gradient/);assert(light.colors>20&&light.alpha===255,JSON.stringify(light));
 await js("pref.theme='midnight';applyTheme();void 0");await delay(250);
 const dark=await inspect();assert.match(dark.before,/radial-gradient/);
 assert(dark.colors>20&&dark.alpha===255&&dark.brightness<light.brightness-30,JSON.stringify({light,dark}));
 await js("document.body.classList.add('private-mode');void 0");assert.equal(await js("KINAN_HOME_APPEARANCE.backdropSample()"),null);
 console.log('PASS Dusk picker and real CSS-derived backdrop: '+light.colors+' light and '+dark.colors+' dark distinct colours; private sampler disabled. No visual WCAG claim.');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
