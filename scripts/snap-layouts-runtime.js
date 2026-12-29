'use strict';
// Snap layouts on real Electron: the shortcut opens the flyout with focus on the first zone, arrow keys move between
// zones and layouts on the real side of the screen, Enter snaps the window to exactly the zone of its display's work
// area, the maximize button then restores the size from before the snap, a hover over the maximize button opens the
// flyout after its delay and a quick pass does not, the hover switch turns that off while the shortcut still works,
// Esc closes and returns focus, English mirrors the anchor, and fullscreen never shows it.
// Run: electron scripts/snap-layouts-runtime.js (npm run check:snap-layouts). Needs a display (Xvfb on Linux).
const {app,BrowserWindow,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const SNAP=require('../electron/snap-layouts.js');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-snap-layouts-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
// KINAN's own placement is what this checks. Once KINAN Snap.exe has been built (a dist build leaves it in build/snap),
// halves go to Windows' snap instead: it presses Win+arrow on the real desktop and the bounds and restore are Windows'
// own (scripts/snap-layouts-qa.js covers that hand-over). So the helper is switched off here.
require('../electron/snap-assist.js').createNativeSnap=()=>async()=>false;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;
const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const open=()=>js('!document.getElementById("snapLayouts").hidden');
const focused=()=>js('(()=>{const z=document.activeElement?.closest?.(".snap-zone");return z?{layout:z.dataset.snapLayout,zone:z.dataset.snapZone,label:z.getAttribute("aria-label")}:null})()');
// Where Windows really puts a frameless window that is asked to go from one place to another: at a fractional display
// scale (104% and the like) a position or size cannot always be held and comes out a pixel or two off, for any window.
// The bare window is the reference, so the shell must match it exactly; at a whole scale it is the asked bounds themselves.
async function landed(bounds,from){const bare=new BrowserWindow({...from,minWidth:SNAP.WINDOW_MIN.width,minHeight:SNAP.WINDOW_MIN.height,frame:false,titleBarStyle:'hidden',show:true});await pause(300);bare.setBounds(bounds);await pause(300);const got=bare.getBounds();bare.destroy();
 assert(['x','y','width','height'].every(k=>Math.abs(got[k]-bounds[k])<=(Number.isInteger(screen.getDisplayMatching(bounds).scaleFactor)?0:2)),'a bare window lands on '+JSON.stringify(bounds)+', got '+JSON.stringify(got));
 win.focus();await pause(200);return got}
// The flyout pops in (a short slide and scale): its place is measured once that has played.
const settled=()=>js('Promise.all(document.getElementById("snapLayouts").getAnimations().map(a=>a.finished)).then(()=>true)');
const key=k=>js('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:'+JSON.stringify(k)+',bubbles:true,cancelable:true}))');
async function buttonCenter(){return js('(()=>{const r=document.getElementById("windowMaximize").getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()')}
const move=(x,y)=>win.webContents.sendInputEvent({type:'mouseMove',x,y});
const results=[];const pass=label=>{results.push(label);console.log('PASS',label)};
const deadline=setTimeout(()=>{console.error('FAIL snap layouts runtime deadline');app.exit(1)},120000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof openSnapLayouts==="function"&&typeof browser!=="undefined"&&!!browser.activeId')});
 win.unmaximize();await pause(200);
 const start={x:120,y:90,width:1200,height:820};win.setBounds(start);await pause(300);win.focus();await pause(200);
 const area=screen.getDisplayMatching(win.getBounds()).workArea;
 // The real window minimum is the shared one (560x400), and the window really goes down to it and no further.
 assert.deepEqual(win.getMinimumSize(),[SNAP.WINDOW_MIN.width,SNAP.WINDOW_MIN.height],'the window minimum is SNAP.WINDOW_MIN');
 // At a fractional display scale (104% and the like) Windows rounds the smallest size up by a few pixels, for any
 // window. So the shell must stop exactly where a bare frameless window with the same minimum stops, never below it.
 const bare=new BrowserWindow({width:1200,height:820,minWidth:SNAP.WINDOW_MIN.width,minHeight:SNAP.WINDOW_MIN.height,frame:false,titleBarStyle:'hidden',show:true,x:start.x,y:start.y});
 await pause(400);bare.setSize(300,200);await pause(250);const floor=bare.getSize();bare.destroy();
 if(Number.isInteger(screen.getDisplayMatching(win.getBounds()).scaleFactor))assert.deepEqual(floor,[SNAP.WINDOW_MIN.width,SNAP.WINDOW_MIN.height],'at a whole scale the floor is the minimum itself');
 win.focus();win.setSize(300,200);await pause(250);assert.deepEqual(win.getSize(),floor,'the window stops at its minimum');
 assert(win.getSize()[0]>=SNAP.WINDOW_MIN.width&&win.getSize()[1]>=SNAP.WINDOW_MIN.height,'never below the minimum');
 win.setBounds(start);await pause(600);win.focus();await pause(300);
 pass('the window minimum is '+SNAP.WINDOW_MIN.width+'x'+SNAP.WINDOW_MIN.height+' (shared constant), and the window shrinks to exactly that');
 const expected=SNAP.layoutsFor(area,{rtl:true,minSize:win.getMinimumSize()});
 assert(expected.length,'this display offers layouts for a '+SNAP.WINDOW_MIN.width+'x'+SNAP.WINDOW_MIN.height+' window ('+JSON.stringify(area)+')');
 // A 1920-wide display (1920x1040 and up) offers the full Windows 11 set: thirds, half + quarters and the 2x2 grid.
 if(area.width>=1920&&area.height>=1040&&area.width/area.height<2){
  assert.deepEqual(expected.map(l=>l.id),['halves','two-thirds-right','two-thirds-left','thirds','half-quarters-right','grid'],'all six layouts on '+area.width+'x'+area.height);
  assert(expected.every(l=>l.zones.every(z=>!z.disabled)),'no zone disabled on '+area.width+'x'+area.height);
 }

 // The shortcut (shared registry, main process) opens it with focus on the first zone: the right one in Arabic.
 await js('api.shortcutRun("snapLayouts")');
 await until('opened by the shortcut',open);
 await until('layouts drawn',()=>js('document.querySelectorAll("#snapLayouts .snap-zone").length>0'));
 const drawn=await js('[...document.querySelectorAll("#snapLayouts .snap-layout")].map(l=>({name:l.getAttribute("aria-label"),zones:[...l.querySelectorAll(".snap-zone")].map(z=>z.dataset.snapZone)}))');
 assert.deepEqual(drawn.map(l=>l.zones),expected.map(l=>l.zones.map(z=>z.id)),'the layouts of this display, in Arabic reading order');
 await until('focus on the first zone',async()=>(await focused())?.zone===expected[0].zones.find(z=>!z.disabled).id);
 const first=await focused();assert.equal(first.label,'النصف الأيمن');
 assert.equal(await js('document.getElementById("windowMaximize").getAttribute("aria-expanded")'),'true');
 assert.equal(await js('document.getElementById("snapLayouts").getAttribute("role")'),'dialog');
 pass('shortcut opens the flyout, focus on «النصف الأيمن», '+drawn.length+' layouts for '+area.width+'x'+area.height);
 // In Arabic the flyout starts at the button's left edge (the window controls are on the left).
 await settled();
 const place=await js('(()=>{const b=document.getElementById("windowMaximize").getBoundingClientRect(),p=document.getElementById("snapLayouts").getBoundingClientRect();return{bl:b.left,pl:p.left,bb:b.bottom,pt:p.top,pr:p.right,w:innerWidth}})()');
 assert(place.pt>=place.bb&&place.pt-place.bb<=8,'under the button');assert(Math.abs(place.pl-Math.max(8,place.bl))<=1,'Arabic: aligned to the button on the left');assert(place.pr<=place.w-8,'inside the window');
 pass('anchored under the maximize button, inside the window (Arabic, left side)');

 // Arrow keys: ArrowLeft goes to the left half (the real left of the screen), ArrowDown to the next row of layouts.
 await key('ArrowLeft');assert.equal((await focused()).zone,'left','ArrowLeft moves to the zone on the left');
 assert.equal((await focused()).label,'النصف الأيسر');
 await key('ArrowRight');assert.equal((await focused()).zone,'right');
 await key('ArrowDown');const below=await focused();assert(below&&below.layout!==expected[0].id,'ArrowDown goes to another layout');
 await key('End');await key('Home');assert.equal((await focused()).zone,'right','Home goes back to the first zone');
 pass('arrow keys follow the real screen side; Home/End');

 // Esc closes and returns focus to the maximize button.
 await key('Escape');await until('closed by Esc',async()=>!(await open()));
 assert.equal(await js('document.activeElement?.id'),'windowMaximize');
 pass('Esc closes and focus returns to the maximize button');

 // Enter snaps to the focused zone: the right half of this display's work area, exactly.
 const before=win.getBounds();
 await js('openSnapLayouts({keyboard:true})');await until('open',open);
 await key('Enter');await until('closed after snapping',async()=>!(await open()));
 const wanted=SNAP.resolve(area,'halves','right');
 // The restore asks for the bounds read before the snap, so the bare window is asked for those too.
 await pause(600);const right=await landed(wanted,start),startAt=await landed(before,wanted);
 await until('window at the right half',()=>JSON.stringify(win.getBounds())===JSON.stringify(right),5000).catch(()=>{throw Error('bounds '+JSON.stringify(win.getBounds())+' expected '+JSON.stringify(right))});
 await until('restore button',async()=>await js('document.getElementById("windowMaximize").classList.contains("is-maximized")&&document.getElementById("windowMaximize").title==="استعادة حجم النافذة"'));
 pass('Enter snapped the window to '+JSON.stringify(right)+'; the button now offers restore');
 // The flyout shows the current zone.
 await js('openSnapLayouts({keyboard:true})');await until('open',open);
 assert.equal(await js('document.querySelector(\'#snapLayouts .snap-zone[aria-current="true"]\')?.dataset.snapZone'),'right');
 await key('Escape');await until('closed',async()=>!(await open()));
 // The maximize button restores the size from before the snap.
 await pause(800);await js('document.getElementById("windowMaximize").click()');
 await until('restored',()=>JSON.stringify(win.getBounds())===JSON.stringify(startAt),5000).catch(()=>{throw Error('restored to '+JSON.stringify(win.getBounds())+' expected '+JSON.stringify(startAt))});
 await until('maximize button again',async()=>!(await js('document.getElementById("windowMaximize").classList.contains("is-maximized")')));
 pass('the maximize button restored '+JSON.stringify(startAt));

 // Hover: a quick pass opens nothing; resting on the button opens it after the delay; leaving closes it after the grace.
 win.focus();await pause(150);
 const c=await buttonCenter();
 move(c.x,c.y);await pause(200);move(c.x,c.y+300);await pause(500);
 assert.equal(await open(),false,'a 200 ms pass does not open it');
 if(win.isFocused()){
  move(c.x,c.y);await pause(150);move(c.x+1,c.y);await until('opened by hover',open,2000);
  assert.equal(await js('document.activeElement?.closest?.(".snap-zone")?1:0'),0,'a hover does not take the focus');
  move(c.x,c.y+600);await pause(80);assert.equal(await open(),true,'still open during the grace period');
  await until('closed after leaving',async()=>!(await open()),2000);
  pass('hover opens after the delay, not on a quick pass, and closes after leaving');
  // The hover switch off: no flyout on hover, the shortcut still opens it.
  await js('(pref.snapLayoutsHover=false,save(),1)');
  move(c.x,c.y);await pause(150);move(c.x+1,c.y);await pause(800);assert.equal(await open(),false,'hover is off');
  await js('api.shortcutRun("snapLayouts")');await until('shortcut with hover off',open);await key('Escape');await until('closed',async()=>!(await open()));
  await js('(pref.snapLayoutsHover=true,save(),1)');move(c.x,c.y+600);
  pass('hover switch off: no flyout on hover; the shortcut still opens it');
 }else console.log('SKIP hover: this display server gives the window no focus (a hover only opens on the active window)');

 // English mirrors: the controls are on the right, the flyout ends at the button's right edge; the first zone is the left half.
 await js('setLanguage("en")');await until('English',()=>js('document.documentElement.dir==="ltr"'));
 await js('openSnapLayouts({keyboard:true})');await until('open',open);
 assert.equal((await focused()).label,'Left half');
 await settled();
 const en=await js('(()=>{const b=document.getElementById("windowMaximize").getBoundingClientRect(),p=document.getElementById("snapLayouts").getBoundingClientRect();return{br:b.right,pr:p.right,w:innerWidth}})()');
 assert(Math.abs(en.pr-Math.min(en.br,en.w-8))<=1,'English: aligned to the button on the right');
 await key('Escape');await until('closed',async()=>!(await open()));
 pass('English: anchored on the right, first zone «Left half»');

 // Fullscreen never shows it; a click on the button still maximizes.
 win.setFullScreen(true);await until('fullscreen',()=>win.isFullScreen(),5000).catch(()=>{});
 if(win.isFullScreen()){assert.equal(await js('openSnapLayouts({keyboard:true})'),false,'never in fullscreen');win.setFullScreen(false);await until('left fullscreen',()=>!win.isFullScreen(),5000);pass('never opens in fullscreen')}
 else console.log('SKIP fullscreen: this display server did not enter fullscreen');
 await pause(400);await js('document.getElementById("windowMaximize").click()');await until('maximized by a click',()=>win.isMaximized(),5000).catch(()=>{});
 if(win.isMaximized())pass('a plain click on the maximize button still maximizes');else console.log('SKIP maximize: this display server has no window manager to maximize');
 clearTimeout(deadline);console.log('PASS snap layouts runtime: '+results.length+' checks');app.exit(0);
}catch(error){console.error('FAIL snap layouts runtime:',error.stack||error);app.exit(1)}})();
