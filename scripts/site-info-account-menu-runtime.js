'use strict';
// Live check (Electron), owner 2026-12-14: the site information window.
//  1. «هذا الموقع» is a plain section header: the «نُقلت من شريط العنوان» / «Moved from the address bar» chip is gone
//     (Arabic and English), and its string is gone from both languages.
//  2. «فتح حساب آخر لهذا الموقع» opens its account menu («إضافة حساب لهذا الموقع», then the accounts) beside the row that
//     was pressed, not far off by the toolbar: in Arabic against the window's left edge, in English against its right
//     edge (mirrored), its top on the row; with no room on that side it flips to the other side, and with no room on
//     either it is held inside the window. Measured: the menu's box is at most 16px across from the row and shares
//     height with it, inside the window, in a wide window, a narrow one (no room beside) and a short one (no room below).
//     The keyboard is as before: the first account has the focus, the arrows move, Escape closes the menu, and a pick
//     adds the account to the tab.
// Run: npm run check:site-info-account-menu   (KINAN_QA_SHOTS=<folder> saves a picture of each case;
// KINAN_QA_SHOT_PREFIX names them, e.g. before/after)
const {app,BrowserWindow,Menu}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const I18N=require('../ui/i18n.js');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-site-info-account-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
const ACCOUNTS=[['a00000000001','SAMI'],['a00000000002','NEW.SUPPLIES'],['a00000000003','KINAN']].map(([id,name],i)=>({id,name,createdAt:i+1}));
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',accounts:ACCOUNTS}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="en"><title>Shop</title><body style="margin:0;background:#f4f4f5;height:100vh">')}).listen(0,'127.0.0.1');
// A native menu (the path before 2026-12-14) is noted with the point it was asked for, and still opens for the picture.
let native=null;
const build=Menu.buildFromTemplate.bind(Menu);
Menu.buildFromTemplate=items=>{const menu=build(items),popup=menu.popup.bind(menu);
 menu.popup=o=>{native={labels:items.map(i=>i.label).filter(Boolean),x:o?.x,y:o?.y,menu};popup(o)};return menu};
require('../electron/main.js');
let win;
const shots=process.env.KINAN_QA_SHOTS||'',prefix=process.env.KINAN_QA_SHOT_PREFIX||'shot';
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(40)}throw Error('Timeout: '+label)}
const failures=[];let passed=0;
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
async function key(code){win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode:code});
 if(code==='Return')win.webContents.sendInputEvent({type:'char',keyCode:'\r'}); // a button acts on Enter's character
 await pause(20);win.webContents.sendInputEvent({type:'keyUp',keyCode:code});await pause(250)}
async function click(at){win.webContents.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await pause(30);
 for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:at.x,y:at.y,button:'left',clickCount:1});await pause(60)}
async function shoot(name){
 if(!shots)return;
 const file=path.join(shots,prefix+'-'+name+'.png');
 // A native menu is its own OS window: only a picture of the screen shows it.
 if(native&&process.env.DISPLAY){try{execFileSync('import',['-window','root',file]);return}catch{}}
 fs.writeFileSync(file,(await win.webContents.capturePage()).toPNG());
}
const CLOSE="closeAllPopups();overlay();true";
const MOVED=['ar','en'].map(l=>I18N.translations?.[l]?.siteInfoMoved).filter(Boolean).concat(['نُقلت من شريط العنوان','Moved from the address bar']);
async function openSiteInfo(){
 await js(CLOSE);await pause(150);
 await js("$('secure').click();true");
 await until('site info',()=>js("!$('siteInfoPopover').hidden&&!!document.querySelector('#siteInfoPopover [data-site-info-go=\"account\"]')"));
 await pause(250);
}
const MEASURE=`(()=>{const m=$('tabContext'),row=document.querySelector('#siteInfoPopover [data-site-info-go="account"]'),p=$('siteInfoPopover');
 const box=e=>{const r=e.getBoundingClientRect();return{l:+r.left.toFixed(1),t:+r.top.toFixed(1),r:+r.right.toFixed(1),b:+r.bottom.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)}};
 return{menu:m.hidden?null:box(m),themed:m.classList.contains('kx-themed-menu'),row:row&&!p.hidden?box(row):null,pop:p.hidden?null:box(p),W:innerWidth,H:innerHeight,
  labels:m.hidden?[]:[...m.querySelectorAll('button')].map(b=>b.textContent.trim()),focus:m.contains(document.activeElement)?document.activeElement.textContent.trim():null}})()`;
// The row's box is read while the window is open; the native path closes the window first.
async function caseRun(lang,name,width,height){
 win.setBounds({x:0,y:0,width,height});await pause(500);
 await openSiteInfo();
 await js(`document.querySelector('#siteInfoPopover [data-site-info-go="account"]').scrollIntoView({block:'nearest'});true`);await pause(100);
 const before=await js(MEASURE),row=before.row,mode=lang+' '+name+' '+width+'x'+height;
 native=null;
 await click({x:Math.round(row.l+row.w/2),y:Math.round(row.t+row.h/2)});
 const got=await until('account menu',async()=>{const m=await js(MEASURE);return (m.menu&&m.themed)||native?m:null},4000).catch(()=>null);
 await pause(300);
 await shoot(lang+'-'+name);
 if(!got){check(false,mode+': no account menu opened');return}
 if(!got.menu){
  check(false,mode+': the account menu is a native menu at '+native.x+','+native.y+' (the row is at '+[row.l,row.t,row.r,row.b].map(Math.round)+'; window '+width+'x'+height+')');
  try{native.menu.closePopup(win)}catch{}await pause(200);native=null;return;
 }
 const m=got.menu,r=got.row||row,p=got.pop||before.pop,rtl=lang==='ar';
 const gap=Math.max(0,r.l-m.r,m.l-r.r),overlap=Math.min(m.b,r.b)-Math.max(m.t,r.t);
 const roomStart=rtl?p.l-8:got.W-p.r-8,preferred=rtl?m.r<=r.l+.5:m.l>=r.r-.5;
 console.log(mode+': menu '+[m.l,m.t,m.r,m.b].join(',')+' row '+[r.l,r.t,r.r,r.b].join(',')+' gap '+gap.toFixed(1)+' overlap '+overlap.toFixed(1)+(preferred?' (reading side)':' (other side or held)'));
 check(gap<=16,mode+': '+gap.toFixed(1)+'px across from the row');
 check(overlap>0,mode+': no shared height with the row (overlap '+overlap.toFixed(1)+')');
 check(m.l>=-.5&&m.t>=-.5&&m.r<=got.W+.5&&m.b<=got.H+.5,mode+': outside the window');
 if(roomStart>=m.w+4)check(preferred,mode+': room on the '+(rtl?'left':'right')+' yet it opened elsewhere');
 // Its top on the row's top, or (no room below) its bottom on the row's bottom.
 if(m.h<=got.H-16)check(Math.abs(m.t-r.t)<=1||Math.abs(m.b-r.b)<=1,mode+': neither its top nor its bottom is on the row ('+m.t+'..'+m.b+' vs '+r.t+'..'+r.b+')');
 const header=I18N.t(lang,'accountMenuAddTo');
 check(got.labels[0]===header,mode+': header «'+got.labels[0]+'»');
 for(const a of ACCOUNTS)check(got.labels.includes(a.name),mode+': '+a.name+' missing');
 check(got.focus===ACCOUNTS[0].name,mode+': focus on «'+got.focus+'», not the first account');
 // The keyboard as before: the arrows move, Escape closes the menu.
 await key('Down');check(await js("document.activeElement?.textContent.trim()")===ACCOUNTS[1].name,mode+': ArrowDown did not move to the next account');
 await key('Escape');check(await js("$('tabContext').hidden"),mode+': Escape left the menu open');
}
const deadline=setTimeout(()=>{console.error('FAIL site info account menu: deadline');app.exit(1)},170000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.unmaximize();win.setBounds({x:0,y:0,width:1280,height:800});win.show();await pause(800);
 await js('document.getElementById("kinanSetup")?.remove();overlay();true');
 await win.webContents.insertCSS('*,*::before,*::after{animation:none!important;transition:none!important}');
 if(shots)fs.mkdirSync(shots,{recursive:true});
 const url=`http://127.0.0.1:${server.address().port}/`;
 for(const lang of ['ar','en']){
  await js(`kinan.setLanguage('${lang}')`);await js(`setLanguage('${lang}')`);await until('language',()=>js(`document.documentElement.lang==='${lang}'`));
  await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'${url}'))`);await until('page',()=>js('browser.tabs[0].title==="Shop"'));await pause(700);
  // 1. The chip.
  await openSiteInfo();
  const chip=await js(`(()=>{const p=$('siteInfoPopover'),s=[...p.querySelectorAll('.site-info-section')].map(e=>e.textContent.trim());
   return{chip:!!p.querySelector('.site-info-moved'),text:p.textContent,sections:s}})()`);
  check(!chip.chip,lang+': the «moved» chip is still in «هذا الموقع»');
  for(const s of MOVED)check(!chip.text.includes(s),lang+': the window still says «'+s+'»');
  check(chip.sections.includes(I18N.t(lang,'siteInfoThisSite')),lang+': the «'+I18N.t(lang,'siteInfoThisSite')+'» header is missing ('+chip.sections.join(' | ')+')');
  await shoot(lang+'-chip');
  // 2. The account menu, wide, narrow and short.
  await caseRun(lang,'wide',1280,800);
  await caseRun(lang,'narrow',560,800);
  await caseRun(lang,'short',1280,440);
 }
 for(const l of ['ar','en'])check(!('siteInfoMoved' in (I18N.translations?.[l]||{})),l+': the siteInfoMoved string is still there');
 // By keyboard (in English, the last language): Enter on the row opens the menu on the first account, the arrows walk
 // it, and Enter on KINAN adds that account to the tab.
 win.setBounds({x:0,y:0,width:1280,height:800});await pause(400);
 await openSiteInfo();native=null;
 await js(`document.querySelector('#siteInfoPopover [data-site-info-go="account"]').focus();true`);
 await key('Return');
 const opened=await until('menu for the pick',()=>js(MEASURE).then(m=>m.menu&&m.themed?m:null),4000).catch(()=>null);
 if(opened){
  check(opened.focus===ACCOUNTS[0].name,'keyboard: the menu opened with the focus on «'+opened.focus+'»');
  const before=await js('browser.tabs.length');
  await key('Down');await key('Down');
  check(await js('document.activeElement?.textContent.trim()')==='KINAN','keyboard: two ArrowDowns did not reach KINAN');
  await key('Return');
  await until('account added',()=>js('browser.tabs.length>'+before),5000).catch(()=>check(false,'picking KINAN did not add a tab'));
  check(await js("$('siteInfoPopover').hidden&&$('tabContext').hidden"),'after the pick the site window or the menu stayed open');
 }else{check(false,'pick: the account menu did not open as a shell menu');try{native?.menu.closePopup(win)}catch{}}
 console.log(passed+' passed, '+failures.length+' failed');
 assert.equal(failures.length,0,failures.length+' failures');
 console.log('PASS site info: no «moved» chip; the account menu opens beside its row (ar/en, wide, narrow, short).');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL site info account menu:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
