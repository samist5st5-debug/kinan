'use strict';
// Real Chromium DOM, hidden owned fixture. No OS focus, mouse or profile data.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-cascade-source-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
const code=f=>fs.readFileSync(path.join(__dirname,'../ui',f),'utf8');
(async()=>{
 await app.whenReady();
 const win=new BrowserWindow({show:false,width:900,height:650,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 const html='<html class="page-framed kx-shell-under"><body><div id="menu" style="position:fixed;inset:20px auto auto 20px;width:220px"><div class="kx-cascade"><button class="kx-cascade-trigger">Cascade</button><div class="kx-cascade-items" hidden><button id="A">A</button><button id="B">B</button></div></div></div></body></html>';
 await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
 const setup='window.KinanIcons={svg:()=>""};window.api={menuSurface:()=>Promise.resolve(true)};window.current=()=>({url:"https://fixture.invalid/"});window.validURL=()=>true;window.activeModal=null;window.confirmOpen=()=>false;window.$=id=>document.getElementById(id);window.browser={activeId:1};window.shellUnder=()=>{};window.lastOverlayOpen=null;window.overlay=()=>{};window.hideMenu=()=>{document.getElementById("menu").hidden=true};';
 const source=setup+'\n'+code('menu-submenu.js')+'\n'+code('menu-surface-shell.js')+'\n';
 const result=await win.webContents.executeJavaScript(source+`
  (()=>{
   const menu=document.getElementById('menu'),trigger=menu.querySelector('.kx-cascade-trigger');
   KINAN_SUBMENU.attach(menu);const actions=[];
   menu.addEventListener('click',e=>{if(e.target.id)actions.push(e.target.id)});
   KinanMenuSurface.sync(true);
   const open=()=>{KINAN_SUBMENU.open(trigger);const copy=document.querySelector('#kxSubmenu [data-kx-sub-index="0"]');const r=copy.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;const hit=KinanMenuSurface.hit(x,y,'menu');return{copy,x,y,key:hit?.key}};
   const dispatch=(o)=>{if(!o.key||!KinanMenuSurface.armClick(o.key,o.x,o.y,'menu'))throw Error('cannot arm');o.copy.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX:o.x,clientY:o.y}))};
   const first=open();if(KINAN_SUBMENU.originalFor(first.copy)?.id!=='A')throw Error('mapping incorrect');
   dispatch(first);if(actions.join()!=='A')throw Error('first dispatch missing '+actions);
   document.getElementById('B').click();if(actions.join()!=='A')throw Error('unarmed hidden click');
   const stale=open(),old=document.getElementById('A'),replacement=old.cloneNode(true);replacement.id='C';old.replaceWith(replacement);
   if(KINAN_SUBMENU.originalFor(stale.copy)!==null)throw Error('stale original accepted');
   dispatch(stale);if(actions.join()!=='A')throw Error('stale action '+actions);
   KINAN_SUBMENU.close();
   const fresh=open();dispatch(fresh);if(actions.join()!=='A,C')throw Error('fresh action '+actions);
   fresh.copy.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX:fresh.x,clientY:fresh.y}));if(actions.join()!=='A,C')throw Error('duplicate action');
   return actions;
  })()
 `);
 assert.deepEqual(result,['A','C']);console.log('PASS actual Chromium cascade: correct original once, replaced and removed mapping refused, fresh replacement works, duplicate/direct hidden click denied');win.destroy();app.exit(0);
})().catch(e=>{console.error(e);app.exit(1)});
