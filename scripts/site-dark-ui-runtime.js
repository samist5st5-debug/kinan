'use strict';
// The site-dark menu in a real KINAN shell: a local light page is darkened by the dark theme, the menu opens in Arabic
// over Arabic, a site switch-off really stops the dark page, and the menu follows the theme and language. Screenshots
// are saved and put in one grid. Run with: npx electron scripts/site-dark-ui-runtime.js --shots
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),http=require('node:http');
const userData=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-sitedark-ui-'));
app.setPath('userData',userData);
app.commandLine.appendSwitch('disable-gpu');
const shots=process.argv.includes('--shots');
const outDir=path.join(__dirname,'..','docs','screenshots','site-dark-mode');
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let w=null;
const js=code=>w.webContents.executeJavaScript(code,true);
const wait=async(code,label,ms=30000)=>{const end=Date.now()+ms;while(Date.now()<end){try{if(await js(code))return true}catch{}await pause(80)}throw Error(label)};
const shot=async name=>{await pause(450);const picture=await w.webContents.capturePage();
 if(shots){fs.mkdirSync(outDir,{recursive:true});fs.writeFileSync(path.join(outDir,name+'.png'),picture.toPNG())}return picture};
function page(){
 return new Promise(resolve=>{const server=http.createServer((request,response)=>{
  response.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  response.end('<!doctype html><html><head><meta charset="utf-8"><title>KINAN dark test</title></head><body style="background:#ffffff;color:#1a1a1a;margin:0;font:16px/1.6 sans-serif"><div style="max-width:640px;margin:60px auto;padding:0 24px"><h1>A light page</h1><p>This local page ships a white background, so site dark mode has something to change. Pictures must stay as they are.</p><img alt="" width="40" height="40" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></div></body></html>');
 });server.listen(0,'127.0.0.1',()=>resolve(server))});
}
const tok=async()=>js('(()=>{const t=browser.tabs.find(x=>x.id===browser.activeId);return t&&t.siteDark?t.siteDark:null})()');
// The page is its own native view, so it is not in the shell's screenshot: it is read and captured on its own.
let pageURL='';
const pageContents=()=>require('electron').webContents.getAllWebContents().find(c=>!c.isDestroyed()&&pageURL&&c.getURL().startsWith(pageURL))||null;
const pageBg=async()=>{const wc=pageContents();if(!wc)return null;return wc.executeJavaScript('getComputedStyle(document.body).backgroundColor',true).catch(()=>null)};
// The view is replaced while a decision is applied, so the colour is read until the page answers.
const settledBg=async(dark=true)=>{let last=null;for(let n=0;n<60;n++){last=await pageBg();const value=lum(last);
 if(value!==null&&(dark?value<0.25:value>0.6))return last;await pause(150)}return last};
const lum=value=>{const m=/rgba?\(([^)]+)\)/.exec(String(value||''));if(!m)return null;const p=m[1].split(/[,/ ]+/).map(Number);
 const f=n=>{n/=255;return n<=0.03928?n/12.92:Math.pow((n+0.055)/1.055,2.4)};return 0.2126*f(p[0])+0.7152*f(p[1])+0.0722*f(p[2])};
const pageShot=async name=>{const wc=pageContents();if(!wc)return null;const picture=await wc.capturePage();
 if(shots){fs.mkdirSync(outDir,{recursive:true});fs.writeFileSync(path.join(outDir,name+'.png'),picture.toPNG())}return picture};
(async()=>{try{
 await app.whenReady();
 const server=await page();
 const base='http://127.0.0.1:'+server.address().port+'/';
 pageURL=base;
 for(let n=0;n<400;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(w)break;await pause(50)}
 assert(w,'the shell window appears');
 w.setBounds({x:0,y:0,width:1280,height:820});
 await wait('typeof window.KINAN_SITE_DARK==="object"','the site-dark module loads');
 await js('setTheme("midnight");setLanguage("ar")');
 await wait('!document.body.classList.contains("dark")===false&&document.documentElement.lang==="ar"','dark arabic');
 await js('window.kinan.navigate(browser.activeId,'+JSON.stringify(base)+')');
 await wait('(()=>{const t=browser.tabs.find(x=>x.id===browser.activeId);return !!(t&&t.siteDark&&t.siteDark.darken)})()','the page is darkened by the dark theme');
 const state=await tok();
 assert.equal(state.mode,'auto');assert.equal(state.detectedDark,false);assert.equal(state.reason,'theme-dark');
 const darkBg=await settledBg(true);
 assert.ok(lum(darkBg)<0.25,'the page itself is dark, not just the menu: '+darkBg);
 await pageShot('page-ar-dark');
 const button=await js('(()=>{const b=document.getElementById("siteDarkButton");return {hidden:b.hidden,pressed:b.getAttribute("aria-pressed")}})()');
 assert.equal(button.hidden,false,'the address-bar button appears on a web page');
 assert.equal(button.pressed,'true');

 await js('window.KINAN_SITE_DARK.open()');
 await wait('!document.getElementById("siteDarkPopover").hidden&&document.querySelector("[data-site-dark-toggle]")!==null','the menu opens');
 const menu=await js(`(()=>{const p=document.getElementById("siteDarkPopover"),r=p.getBoundingClientRect();
  return {checked:document.querySelector("[data-site-dark-toggle]").checked,
   sliders:[...p.querySelectorAll("[data-site-dark-slider]")].map(s=>[s.dataset.siteDarkSlider,s.value,s.min,s.max]),
   mode:document.querySelector("[data-site-dark-mode]").value,
   text:p.textContent.trim(),dir:getComputedStyle(p).direction,
   x:r.x,y:r.y,right:r.right,bottom:r.bottom,innerWidth,innerHeight}})()`);
 assert.equal(menu.checked,true,'the switch reads on for a page the theme darkened');
 assert.deepEqual(menu.sliders.map(s=>[s[0],s[1]]),[['brightness','100'],['contrast','100'],['sepia','0']]);
 assert.equal(menu.mode,'auto');
 assert.equal(menu.dir,'rtl');
 assert.ok(menu.x>=0&&menu.y>=0&&menu.right<=menu.innerWidth&&menu.bottom<=menu.innerHeight,'the menu is inside the window');
 console.log('menu ->',JSON.stringify({mode:menu.mode,checked:menu.checked,dir:menu.dir}));
 await shot('menu-ar-dark');

 // Switching the site off removes the dark page at once, and the menu says so.
 await js('document.querySelector("[data-site-dark-toggle]").click()');
 await wait('(()=>{const t=browser.tabs.find(x=>x.id===browser.activeId);return !!(t&&t.siteDark&&t.siteDark.on===false&&t.siteDark.darken===false)})()','the site is off');
 await pause(600);
 const offMenu=await js('(()=>{const p=document.getElementById("siteDarkPopover");return {checked:document.querySelector("[data-site-dark-toggle]").checked,text:p.textContent.trim()}})()');
 assert.equal(offMenu.checked,false,'the switch follows the page');
 const lightBg=await settledBg(false);
 assert.ok(lum(lightBg)>0.6,'switching the site off restores its own white background: '+lightBg);
 await pageShot('page-ar-light-after-off');
 await shot('menu-ar-dark-off');

 await js('setTheme("soft");setLanguage("en")');
 await wait('document.documentElement.lang==="en"&&!document.body.classList.contains("dark")&&!document.getElementById("siteDarkPopover").hidden','light english menu');
 await pause(400);
 const english=await js('(()=>{const p=document.getElementById("siteDarkPopover");return {text:p.textContent.trim(),checked:document.querySelector("[data-site-dark-toggle]").checked}})()');
 assert.match(english.text,/Site styles/);
 assert.equal(english.checked,false);
 await shot('menu-en-light');
 await js('window.KINAN_SITE_DARK.close()');

 // The same settings in Settings › Site styles: the mode, the sites that have a choice, and removing one.
 await js('kex.openSettings("siteStyles")');
 await wait('!!document.getElementById("kxSiteDarkBody")&&document.querySelectorAll("#kxSiteDarkBody [data-kx-site-dark-set]").length>=1','the site-dark settings card lists the site');
 const card=await js(`(()=>{const body=document.getElementById("kxSiteDarkBody");
  return {row:document.querySelector("#kxSiteDarkBody [data-kx-site-dark-set]").value,
   modes:[...body.querySelectorAll("[data-kx-site-dark-mode]")].map(b=>b.getAttribute("data-kx-site-dark-mode")),
   title:body.textContent.trim().slice(0,80)}})()`);
 assert.equal(card.row,'off','the site switched off earlier is listed as not darkened');
 assert.deepEqual(card.modes,['auto','always','never'],'three general modes in the card');
 await js('document.querySelector("[data-kx-site-dark-mode=\\"always\\"]").click()');
 await wait('document.querySelector("[data-kx-site-dark-mode=\\"always\\"]")?.classList.contains("selected")===true','«always» is saved and drawn back');
 await js('document.querySelector("[data-kx-site-dark-remove]").click()');
 await wait('document.querySelectorAll("#kxSiteDarkBody [data-kx-site-dark-set]").length===0','removing the site clears the row');
 await js('document.querySelector("[data-kx-site-dark-mode=\\"auto\\"]").click()');
 await pause(200);
 assert.equal(await js('document.getElementById("siteDarkPopover").hidden'),true,'closing hides the menu');

 if(shots)await grid(['menu-ar-dark','menu-en-light','page-ar-dark','page-ar-light-after-off']);
 console.log('PASS site dark UI: the address-bar button opens a menu on a real page, the dark theme darkened that page, switching the site off stops it, and the menu follows Arabic/dark and English/light. Shots: '+(shots?outDir:'none'));
 server.close();
 app.exit(0);
}catch(error){console.error(error&&error.stack||error);app.exit(1)}})();

// The four states in one picture for the handoff: same size cells, each picture scaled to fit.
async function grid(names){
 const cells=names.map(name=>'<figure><img src="data:image/png;base64,'+fs.readFileSync(path.join(outDir,name+'.png')).toString('base64')+'"><figcaption>'+name+'</figcaption></figure>').join('');
 const win=new BrowserWindow({show:false,width:1000,height:700,webPreferences:{offscreen:false}});
 await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><style>body{margin:0;background:#0b0b0c;color:#e8e8ea;font:12px system-ui;display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px}figure{margin:0}img{width:100%;display:block;border-radius:8px}figcaption{padding:6px 2px;opacity:.75}</style>'+cells));
 await pause(500);
 const picture=await win.webContents.capturePage();
 fs.writeFileSync(path.join(outDir,'grid.png'),picture.toPNG());
 win.destroy();
}
