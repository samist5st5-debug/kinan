'use strict';
// Select lists (owner 2026-12-22): every <select> opens the browser's one menu (ui/kinan-select.js), never the browser's own
// list. Real presses and keys, Arabic and English:
//  - Bookmarks › Sort: a press opens .km-select-menu in the top layer (the browser's list stays shut), on the shared popover
//    shell and open motion (kx-pop-in), the field wears no ring; the chosen row has the legal-switch ink and no fill, the
//    pill starts on it; a press on another row sets the value, fires input + change once, closes at once, focus back;
//  - keys: Enter opens, ArrowDown + Enter chooses the next; Escape closes without a change and focus stays on the field;
//  - a select in a dialog (History › keep history): Escape closes its list and leaves the dialog open;
//  - Settings: every visible select of every section opens the menu with one row per option, inside the window;
//  - reduced motion: the list shows with no animation.
// Run: npm run check:select-menu
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-select-menu-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',
 bookmarks:[{id:'b1',title:'Alpha',url:'https://alpha.test/',folderId:''},{id:'b2',title:'Beta',url:'https://beta.test/',folderId:''}]}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL select menu deadline');app.exit(1)},150000);
const click=async p=>{win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});await pause(20);
 win.webContents.sendInputEvent({type:'mouseDown',x:p.x,y:p.y,button:'left',clickCount:1});await pause(15);win.webContents.sendInputEvent({type:'mouseUp',x:p.x,y:p.y,button:'left',clickCount:1})};
const key=async (k,modifiers=[])=>{win.webContents.sendInputEvent({type:'keyDown',keyCode:k,modifiers});await pause(10);win.webContents.sendInputEvent({type:'keyUp',keyCode:k,modifiers});await pause(60)};
const at=sel=>js(`(()=>{const e=${sel};e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
const MENU=`(s=>{const m=document.querySelector('.km-select-menu');const sc=getComputedStyle(s);if(!m)return {menu:false,native:s.matches(':open')};const c=getComputedStyle(m),b=m.getBoundingClientRect();
 const chosen=m.querySelector('.km-chosen');
 return {menu:m.matches(':popover-open'),native:s.matches(':open'),rows:m.querySelectorAll('[role=option]').length,opts:[...s.options].filter(o=>!o.hidden).length,anim:c.animationName,
  ring:/0px 0px 0px [1-9]/.test(sc.boxShadow)||sc.outlineStyle!=='none',inside:b.left>=0&&b.right<=innerWidth+0.5&&b.top>=0&&b.bottom<=innerHeight+0.5,
  chosenFill:chosen?getComputedStyle(chosen).backgroundColor:null,chosenWeight:chosen?getComputedStyle(chosen).fontWeight:null,pill:!!m.querySelector(':scope>.km-hl.km-on'),
  expanded:s.getAttribute('aria-expanded')}})`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.unmaximize();win.focus();win.setBounds({x:0,y:0,width:1280,height:820});await pause(500);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=false;true');
 const failures=[];const bad=(c,m)=>{if(!c)failures.push(m)};
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(400);
  // Bookmarks › Sort, by pointer
  await js('openBookmarksExplorer();1');await until(lang+' explorer',()=>js('!!document.getElementById("bmSort")?.getClientRects().length'));
  await js(`window.__changes=0;if(!window.__kmListen){window.__kmListen=1;document.addEventListener('change',e=>{if(e.target.id==='bmSort')window.__changes++},true)}1`);
  await click(await at('document.getElementById("bmSort")'));await until(lang+' sort menu',()=>js('!!document.querySelector(".km-select-menu")'),3000);
  const m=await js(MENU+'(document.getElementById("bmSort"))');
  bad(m.menu&&!m.native,lang+': the sort list is not the shared menu '+JSON.stringify(m));
  bad(m.rows===m.opts,lang+': '+m.rows+' rows for '+m.opts+' options');
  bad(m.anim==='kx-pop-in',lang+': the list opens with '+m.anim+', not the shared popup motion');
  bad(!m.ring,lang+': the field wears a ring while its list is open');
  bad(m.chosenFill==='rgba(0, 0, 0, 0)'&&+m.chosenWeight>=600,lang+': the chosen row is filled or not in the legal-switch ink '+m.chosenFill+' '+m.chosenWeight);
  bad(m.pill&&m.expanded==='true'&&m.inside,lang+': pill/expanded/inside '+JSON.stringify(m));
  const second=await at('document.querySelectorAll(".km-select-menu [role=option]")[1]');await click(second);await pause(250);
  const after=await js('[document.getElementById("bmSort").value,!!document.querySelector(".km-select-menu"),document.activeElement?.id,window.__changes]');
  bad(after[0]==='name'&&!after[1]&&after[2]==='bmSort'&&after[3]===1,lang+': choosing by pointer gave '+JSON.stringify(after));
  // keys: Enter opens, ArrowDown + Enter takes the next, Escape closes without a change
  await until(lang+' explorer again',()=>js('!!document.getElementById("bmSort")?.getClientRects().length'));
  await js('document.getElementById("bmSort").focus();window.__changes=0;1');
  await key('Return');await until(lang+' key menu',()=>js('!!document.querySelector(".km-select-menu")'),2000);
  await key('Down');await key('Return');await pause(200);
  const k=await js('[document.getElementById("bmSort").value,!!document.querySelector(".km-select-menu"),window.__changes]');
  bad(k[0]==='site'&&!k[1]&&k[2]===1,lang+': keys gave '+JSON.stringify(k));
  await until(lang+' explorer 3',()=>js('!!document.getElementById("bmSort")?.getClientRects().length'));
  await js('document.getElementById("bmSort").focus();window.__changes=0;1');
  await key('Space');await until(lang+' space menu',()=>js('!!document.querySelector(".km-select-menu")'),2000);
  await key('Down');await key('Escape');await pause(150);
  const e=await js('[document.getElementById("bmSort").value,!!document.querySelector(".km-select-menu"),document.activeElement?.id,window.__changes]');
  bad(e[0]==='site'&&!e[1]&&e[2]==='bmSort'&&e[3]===0,lang+': Escape gave '+JSON.stringify(e));
  await js('document.getElementById("bmSort").value="manual";document.getElementById("bmSort").dispatchEvent(new Event("change",{bubbles:true}));1');
  // The list closes and native traversal continues from the field for both directions.
  for(const [mods,target] of [[[],'kmNext'],[['shift'],'kmPrev']]){
   await js(`{const x=document.getElementById('bmSort'),p=x.parentElement;for(const [where,id] of [['beforebegin','kmPrev'],['afterend','kmNext']])if(!document.getElementById(id)){const b=document.createElement('button');b.id=id;b.textContent=id;p.insertAdjacentElement(where,b)}x.focus()}1`);
   await key('Enter');await until(lang+' keyboard menu',()=>js('!!document.querySelector(".km-select-menu")'));
   await key('Tab',mods);bad(await js('!document.querySelector(".km-select-menu")&&document.activeElement?.id==='+JSON.stringify(target)),lang+' Tab did not move to '+target);
  }
  // a select in a dialog: Escape closes its list, not the dialog
  await js('historyManager();1');await until(lang+' history',()=>js('!!document.getElementById("historyRetention")?.getClientRects().length'),5000);
  await click(await at('document.getElementById("historyRetention")'));await until(lang+' retention menu',()=>js('!!document.querySelector(".km-select-menu")'),2000);
  const h=await js(MENU+'(document.getElementById("historyRetention"))');bad(h.menu&&!h.native&&h.inside,lang+': history retention list '+JSON.stringify(h));
  await key('Escape');await pause(150);
  bad(await js('!document.querySelector(".km-select-menu")&&!!document.getElementById("historyRetention")?.getClientRects().length'),lang+': Escape in the list closed the dialog too');
  await js('closeDialog();1');await pause(200);
  // every visible select of every settings section
  let seen=0;
  for(const sec of ['profile','appearance','siteStyles','extensions','stickyNotes','floating','language','shortcuts','accessibility','privacy','autofill','search','startup','downloads','printing','performance','siteApps','default','system','reset','backup']){
   await js(`kex.openSettings(${JSON.stringify(sec)});1`);await pause(450);
   const n=await js(`[...document.querySelectorAll('#settingsView select')].filter(s=>s.getClientRects().length&&!s.disabled).map((s,i)=>(s.dataset.kmT=i,i)).length`);
   for(let i=0;i<n;i++){
    const q=`document.querySelector('#settingsView select[data-km-t="${i}"]')`;
    await click(await at(q));await pause(200);
    const r=await js(MENU+'('+q+')');seen++;
    bad(r.menu&&!r.native&&r.rows===r.opts&&r.inside&&!r.ring,lang+' settings '+sec+' #'+i+': '+JSON.stringify(r));
    await key('Escape');await pause(80);
    bad(await js('!document.querySelector(".km-select-menu")&&document.activeElement==='+q),lang+' settings '+sec+' #'+i+': Escape did not close the list back to its field');
   }
  }
  bad(seen>=5,lang+': only '+seen+' settings selects were reached');
  // reduced motion
  await js('pref.reducedMotion=true;kex.appearance();openBookmarksExplorer();1');await until('reduced',()=>js('document.body.classList.contains("kx-reduced-motion")&&!!document.getElementById("bmSort")?.getClientRects().length'));
  await click(await at('document.getElementById("bmSort")'));await until(lang+' reduced menu',()=>js('!!document.querySelector(".km-select-menu")'),2000);
  const rm=await js('(()=>{const m=document.querySelector(".km-select-menu");const all=m.getAnimations();return [all.filter(a=>a.playState==="running"&&a.animationName).length,getComputedStyle(m).animationName,all.map(a=>a.constructor.name+":"+(a.transitionProperty||a.animationName))]})()');
  bad(rm[0]===0,lang+': the list animates under reduced motion '+JSON.stringify(rm));
  await key('Escape');await js('pref.reducedMotion=false;kex.appearance();1');await pause(200);
  console.log('measured '+lang+': sort '+JSON.stringify(m)+', settings selects '+seen);
 }
 for(const f of failures)console.log('FAIL '+f);
 assert.deepEqual(failures,[]);
 console.log('PASS select menu: every select opens the shared menu (shell, motion, pill, legal-switch ink), pointer and keys choose, Escape closes only the list.');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.log('FAIL select menu:',e.message||e);clearTimeout(deadline);app.exit(1)}})();
