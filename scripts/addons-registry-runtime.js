'use strict';
// Live check (Electron): the add-ons launcher and the Settings › Add-ons cards are drawn from the one add-ons registry
// (electron/internal-addons.js, window.KINAN_ADDONS in the shell; split plan phase 5, 2026-12-14), in Arabic and English.
// - the registry is loaded in the shell and holds exactly the eight add-ons;
// - every add-on with a toolbar icon sits in the launcher by default (the page media panel is a toolbar tool, not an
//   add-on, and stays there too), each tile named in the interface language (Arabic without Latin letters);
// - Settings › Add-ons shows one card per add-on of that page, in the registry's order, each headed by the registry's
//   name and icon; the sticky notes card heads its own page.
// KINAN_SHOT_DIR=<dir> also saves the launcher and every screen of the Add-ons page (before/after pixel comparison).
// Run: npm run check:addons-registry (KINAN_LANG=ar|en picks one language; both by default)
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-addons-registry-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.commandLine.appendSwitch('force-device-scale-factor','1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const I18N=require('../ui/i18n.js');
const KEYS=new Set(Object.keys(I18N.translations.en));
const shots=process.env.KINAN_SHOT_DIR?path.resolve(process.env.KINAN_SHOT_DIR):'';
if(shots)fs.mkdirSync(shots,{recursive:true});
const langs=process.env.KINAN_LANG?[process.env.KINAN_LANG]:['ar','en'];
let win;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const save=async(name,rect)=>{if(!shots)return;const img=await win.webContents.capturePage(rect);fs.writeFileSync(path.join(shots,name+'.png'),img.toPNG())};
const deadline=setTimeout(()=>{console.error('FAIL addons registry: deadline');app.exit(1)},240000);
const LAUNCHER=`(()=>{
 closeAddonsLauncher();openAddonsLauncher();
 const m=document.getElementById('addonsLauncher'),r=m.getBoundingClientRect();
 const tiles=[...m.querySelectorAll('[data-addon]')].map(b=>({id:b.dataset.addon,label:b.getAttribute('aria-label'),icon:!!b.querySelector('svg')}));
 return {open:!m.hidden,tiles,rect:{x:Math.max(0,Math.floor(r.left)-8),y:Math.max(0,Math.floor(r.top)-8),width:Math.ceil(r.width)+16,height:Math.ceil(r.height)+16}}})()`;
const CARDS=`(()=>{
 const R=window.KINAN_ADDONS;
 const cards=[...document.querySelectorAll('#kxSettingsPanel section.kx-card[data-kx-addon]')].map(s=>({card:s.dataset.kxAddon,group:s.dataset.kxGroup,
  title:s.querySelector('.kx-head-title')?.textContent.trim()||'',icon:s.querySelector('.kx-head-icon')?.innerHTML||''}));
 const want=R?R.list.filter(a=>a.page==='extensions').map(a=>({card:a.card,name:a.name,title:t(a.name),icon:(()=>{const d=document.createElement('span');d.innerHTML=KinanIcons.svg(a.icon);return d.innerHTML})()})):null;
 return {cards,want}})()`;
app.whenReady().then(async()=>{try{
 await until('window',()=>(win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'))),20000);
 win.setBounds({x:0,y:0,width:1280,height:860});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof toolbarNodes==='function'&&typeof kex!=='undefined'"),30000);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());document.getElementById('kinanSetup')?.remove();true");await pause(800);
 const reg=await js(`(()=>{const R=window.KINAN_ADDONS;return R?{ids:R.list.map(a=>a.id),toolbar:R.toolbarIds(),list:R.list.map(a=>({id:a.id,name:a.name,icon:a.icon,settingsKey:a.settingsKey,files:a.files.length,page:a.page,card:a.card,toolbar:a.toolbar}))}:null})()`);
 check(!!reg,'the shell loads the add-ons registry (window.KINAN_ADDONS)');
 check(reg&&reg.ids.length===8&&new Set(reg.ids).size===8,'the registry holds exactly eight add-ons: '+(reg?reg.ids.join(', '):'none'));
 if(reg)for(const a of reg.list)check(a.id&&KEYS.has(a.name)&&a.icon&&a.settingsKey&&a.files>0&&a.page&&a.card,'registry entry «'+a.id+'» has id, name key, icon, settings key, files, page and card');
 if(reg)check(await js(`${JSON.stringify(reg.list.map(a=>a.icon))}.every(i=>KinanIcons.svg(i)!==KinanIcons.svg('__none__'))`),'every registry icon exists in kinan-icons.js');
 for(const lang of langs){
  await js(`(()=>{setLanguage('${lang}');return 1})()`);await pause(900);
  // The launcher.
  const L=await js(LAUNCHER);await pause(400);
  check(L.open&&L.tiles.length>0,lang+': the add-ons launcher opens ('+L.tiles.length+' tiles)');
  if(reg){const st=await js(`${JSON.stringify(reg.toolbar)}.map(id=>({id,side:toolbarSide(id),shown:pref.toolbarItems.includes(id)}))`);
   for(const s of st){check(s.side==='pack',lang+': the add-on «'+s.id+'» starts in the launcher (side '+s.side+')');
    if(s.shown)check(L.tiles.some(x=>x.id===s.id),lang+': the launcher shows the add-on «'+s.id+'»');}}
  for(const x of L.tiles){
   check(x.icon,lang+' tile «'+x.id+'» shows an icon');
   check(x.label&&x.label!==x.id&&!KEYS.has(x.label),lang+' tile «'+x.id+'» is named, not an id or key: «'+x.label+'»');
   if(lang==='ar')check(!/[A-Za-z]/.test(x.label),'ar tile «'+x.id+'» has no Latin letters: «'+x.label+'»');
  }
  console.log(lang+' launcher: '+L.tiles.map(x=>x.id+'='+x.label).join(' | '));
  await save('launcher-'+lang,L.rect);
  await js('closeAddonsLauncher();true');await pause(300);
  // Settings › Add-ons.
  await js("kex.openSettings('extensions');true");
  await until('settings extensions',()=>js(`!!document.querySelector('#kx-tab-extensions[aria-selected="true"]')&&!!document.querySelector('#kxSettingsPanel [data-kx-addon="video"]')`),15000);
  await pause(2500);
  const C=await js(CARDS);
  console.log(lang+' cards: '+C.cards.map(c=>c.card+'='+c.title).join(' | '));
  if(C.want){
   check(JSON.stringify(C.cards.map(c=>c.card))===JSON.stringify(C.want.map(w=>w.card)),lang+': the Add-ons cards follow the registry: '+C.cards.map(c=>c.card).join(',')+' vs '+C.want.map(w=>w.card).join(','));
   for(const w of C.want){const c=C.cards.find(x=>x.card===w.card);
    check(c&&c.group===w.name&&c.title===w.title,lang+' card «'+w.card+'» is headed by the registry name «'+w.title+'»');
    check(c&&c.icon===w.icon,lang+' card «'+w.card+'» shows the registry icon');
    if(lang==='ar')check(c&&!/[A-Za-z]/.test(c.title),'ar card «'+w.card+'» title has no Latin letters: «'+(c&&c.title)+'»');}
  }else check(false,lang+': no registry to compare the Add-ons cards with');
  if(shots){
   // Every screen of the page, top to bottom (the scrolling settings body).
   const sc=await js(`(()=>{const p=document.getElementById('kxSettingsPanel');let el=p;while(el&&!(el.scrollHeight>el.clientHeight+4&&/(auto|scroll)/.test(getComputedStyle(el).overflowY)))el=el.parentElement;
    if(!el){el=document.scrollingElement}window.__kxScroll=el;el.scrollTop=0;return {h:el.scrollHeight,c:el.clientHeight}})()`);
   for(let y=0,i=0;i<12;i++,y+=sc.c){
    await js(`window.__kxScroll.scrollTop=${y};true`);await pause(350);
    await save('settings-'+lang+'-'+String(i).padStart(2,'0'));
    if(y+sc.c>=sc.h)break;
   }
   await js('window.__kxScroll.scrollTop=0;true');
   // The same page with every card open.
   await js(`(()=>{for(const b of document.querySelectorAll('#kxSettingsPanel section.kx-card > h3 .kx-group-toggle[aria-expanded="false"]'))b.click();return 1})()`);await pause(1500);
   const so=await js('({h:window.__kxScroll.scrollHeight,c:window.__kxScroll.clientHeight})');
   for(let y=0,i=0;i<30;i++,y+=so.c){
    await js(`window.__kxScroll.scrollTop=${y};true`);await pause(350);
    await save('settings-'+lang+'-open-'+String(i).padStart(2,'0'));
    if(y+so.c>=so.h)break;
   }
   await js(`(()=>{for(const b of document.querySelectorAll('#kxSettingsPanel section.kx-card > h3 .kx-group-toggle[aria-expanded="true"]'))b.click();window.__kxScroll.scrollTop=0;return 1})()`);await pause(300);
  }
  // The sticky notes card heads its own page.
  await js("kex.openSettings('stickyNotes');true");
  await until('settings stickyNotes',()=>js(`!!document.querySelector('#kx-tab-stickyNotes[aria-selected="true"]')`),15000);await pause(500);
  const S=await js(`(()=>{const s=document.querySelector('#kxSettingsPanel section.kx-card[data-kx-addon="stickyNotes"]');const a=window.KINAN_ADDONS?.get('stickyNotes');
   return {found:!!s,title:s?.querySelector('.kx-head-title')?.textContent.trim(),want:a?t(a.name):null,page:a?.page}})()`);
  check(S.found&&S.want&&S.title===S.want&&S.page==='stickyNotes',lang+': the sticky notes card heads its own page with the registry name ('+S.title+')');
  await save('sticky-'+lang);
 }
 clearTimeout(deadline);
 if(failures.length){console.log('FAIL addons registry: '+failures.length+' failed, '+passed+' passed');app.exit(1)}
 else{console.log('PASS addons registry: '+passed+' checks, launcher and Add-ons cards read the registry in '+langs.join(' and '));app.exit(0)}
}catch(e){console.error('FAIL addons registry:',e.message||e);clearTimeout(deadline);app.exit(1)}});
