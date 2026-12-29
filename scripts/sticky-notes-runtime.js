'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Sticky notes on real Electron: the shortcut adds a note under «مهامي», typing and items are saved in the profile
// file, dragging by the bar stores page fractions and a smaller window keeps the note inside, a checked task leaves
// after two seconds when that setting is on and «تراجع» brings it back, the last task asks through kinanConfirm, the
// ✕ asks before deleting, English mirrors the position, and a private window shows none of the saved notes and
// never writes any. Nothing reaches the web.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-sticky-notes-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const errors=[];
app.on('web-contents-created',(_e,w)=>w.on('console-message',e=>{if(e.level==='error')errors.push(String(e.message))}));
const js=(code,w=win)=>w.webContents.executeJavaScript('Promise.resolve().then(()=>('+code+'))',true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+label)}
const shells=()=>BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/ui/index.html'));
const disk=async()=>{try{return (await readFixtureProfile(profile)).stickyNotes||[]}catch{return null}};
const deadline=setTimeout(()=>{console.error('FAIL sticky notes deadline');app.exit(1)},120000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=shells()[0];return win&&await js('typeof KINAN_NOTES_UI!=="undefined"&&!!document.getElementById("stickyNotesLayer")')});
 // A maximized window ignores setBounds; the drag distance below is judged against this size.
 win.unmaximize();await pause(300);win.setBounds({x:0,y:0,width:1366,height:860});await pause(600);
 assert((await js('innerWidth'))<=1370,'the test window has the size the drag is judged against');
 await js("(pref.stickyNotes={...KINAN_STICKY_NOTES.normalizePrefs(pref.stickyNotes),removeChecked:true},save(),1)");
 assert.equal(await js("document.getElementById('homeNotesFloating').hidden"),false,'Add note button shown');

 // The shortcut adds a note beside the sports card (its rail holds the note button): in Arabic the card sits bottom right,
 // so the note goes above it on the same right edge, with the default colour, and it is saved.
 await js('api.shortcutRun("stickyNote")');
 await until('note added',()=>js('document.querySelectorAll(".kn-note").length===1'));
 const geo=await js(`(()=>{const n=document.querySelector('.kn-note').getBoundingClientRect(),t=document.getElementById('homeSports').getBoundingClientRect();return{nr:n.right,tr:t.right,nb:n.bottom,tt:t.top}})()`);
 assert(Math.abs(geo.nr-geo.tr)<=2&&geo.nb<geo.tt,'Above the sports card, same right edge: '+JSON.stringify(geo));
 await until('saved new note',async()=>{const notes=await disk();return notes?.length===1&&notes[0].color==='yellow'});
 await js(`(()=>{const a=document.querySelector('.kn-text');a.value='قبل الاجتماع';a.dispatchEvent(new Event('input',{bubbles:true}));
  for(const t of ['أ','ب']){document.querySelector('[data-kn-add-item]').click();const it=[...document.querySelectorAll('.kn-txt')].at(-1);it.textContent=t;it.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
 await until('text and items saved',async()=>{const notes=await disk();return notes[0]?.text==='قبل الاجتماع'&&notes[0].items.map(i=>i.text).join()==='أ,ب'});

 // Checking: struck through, Undo offered, gone after two seconds (setting on); Undo puts it back unchecked.
 // A note with tasks shows a tick on its first paragraph too; a one-paragraph note has none.
 assert.equal(await js("document.querySelectorAll('[data-kn-head-check]').length"),1,'the first paragraph has a tick once the note has tasks');
 await js("document.querySelector('.kn-item .kn-check').click()");
 assert(await js("document.querySelector('.kn-item').classList.contains('done')"));
 assert.equal(await js("document.querySelector('#notice .notice-action')?.textContent"),'تراجع');
 assert.equal(await js("document.querySelector('#notice span')?.textContent"),'تم إنجاز المهمة');
 await until('removed after 2s',()=>js("document.querySelectorAll('.kn-item').length===1"),4000);
 await js("document.querySelector('#notice .notice-action').click()");
 await until('undo restores',()=>js("document.querySelectorAll('.kn-item').length===2&&!document.querySelector('.kn-item.done')"));
 await until('undo saved',async()=>{const notes=await disk();return notes[0].items.length===2&&notes[0].items.every(i=>!i.done)});

 // Last open task: kinanConfirm with «إبقاؤها فارغة» focused; keeping removes the finished tasks only.
 await js("(KINAN_NOTES_UI&&document.querySelector('[data-kn-head-check]').click(),document.querySelectorAll('.kn-item .kn-check')[0].click(),document.querySelectorAll('.kn-item .kn-check')[1].click(),1)");
 await until('all-done question',()=>js("document.querySelector('#confirmRoot h2')?.textContent==='أنجزت كل مهام هذه الملاحظة'"));
 assert.equal(await js("document.activeElement.textContent"),'إبقاؤها فارغة');
 assert.equal(await js("document.querySelector('[data-kinan-confirm=yes]').textContent"),'حذف الملاحظة');
 await js("document.querySelector('[data-kinan-confirm=no]').click()");
 await until('kept empty',async()=>{const notes=await disk();return notes[0]?.items.length===0&&notes[0].text==='قبل الاجتماع'});

 // Dragging by the bar: saved as fractions from the inline-start edge, and a smaller window keeps it inside.
 const grip=await js("(()=>{const r=document.querySelector('.kn-grip').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
 win.webContents.sendInputEvent({type:'mouseDown',x:grip.x,y:grip.y,button:'left',clickCount:1});
 for(let k=1;k<=8;k++){win.webContents.sendInputEvent({type:'mouseMove',x:grip.x-60*k,y:grip.y-20*k,button:'left',modifiers:['leftButtonDown']});await pause(20)}
 win.webContents.sendInputEvent({type:'mouseUp',x:grip.x-480,y:grip.y-160,button:'left',clickCount:1});
 await until('drag saved',async()=>(await disk())[0].x>0.3);
 const saved=(await disk())[0];
 const layer=await js("(()=>{const r=document.getElementById('stickyNotesLayer').getBoundingClientRect(),n=document.querySelector('.kn-note').getBoundingClientRect();return{w:r.width,h:r.height,start:r.right-n.right,top:n.top-r.top}})()");
 assert(Math.abs(saved.x*layer.w-layer.start)<=2&&Math.abs(saved.y*layer.h-layer.top)<=2,'Fractions match the place on screen');
 win.setBounds({x:0,y:0,width:700,height:520});await pause(700);
 const inside=await js("(()=>{const r=document.getElementById('stickyNotesLayer').getBoundingClientRect(),n=document.querySelector('.kn-note').getBoundingClientRect();return n.left>=r.left-1&&n.right<=r.right+1&&n.top>=r.top-1&&n.bottom<=r.bottom+1})()");
 assert(inside,'Clamped inside a smaller window');
 const resized=(await disk())[0];assert.deepEqual({x:resized.x,y:resized.y},{x:saved.x,y:saved.y},'Resizing does not rewrite the saved place');
 win.setBounds({x:0,y:0,width:1366,height:860});await pause(500);

 // English mirrors: the same fraction is measured from the left.
 await js("setLanguage('en')");await until('english',()=>js("document.documentElement.dir==='ltr'"));await pause(400);
 const en=await js("(()=>{const r=document.getElementById('stickyNotesLayer').getBoundingClientRect(),n=document.querySelector('.kn-note').getBoundingClientRect();return n.left-r.left})()");
 assert(Math.abs(en-layer.start)<=3,'English mirrors the position ('+en+' vs '+layer.start+')');
 await js("setLanguage('ar')");await until('arabic',()=>js("document.documentElement.dir==='rtl'"));

 // ✕ asks first (setting on); cancelling keeps the note.
 await js("document.querySelector('[data-kn-delete]').click()");
 await until('delete question',()=>js("document.querySelector('#confirmRoot h2')?.textContent==='حذف هذه الملاحظة؟'"));
 await js("document.querySelector('[data-kinan-confirm=no]').click()");await pause(200);
 assert.equal(await js("document.querySelectorAll('.kn-note').length"),1);

 // A private window: none of the saved notes, a note added there lives in memory only.
 const before=JSON.stringify((await disk()));
 await js('api.private()');
 let priv;await until('private window',async()=>{priv=shells().find(w=>w!==win);return priv&&await js('browser.private===true&&typeof KINAN_NOTES_UI!=="undefined"',priv)});
 await pause(500);
 assert.equal(await js("document.querySelectorAll('.kn-note').length",priv),0,'Saved notes are not shown in a private window');
 await js('KINAN_NOTES_UI.add()',priv);
 await until('private note',()=>js("document.querySelectorAll('.kn-note').length===1",priv));
 await js(`(()=>{const a=document.querySelector('.kn-text');a.value='خاص';a.dispatchEvent(new Event('input',{bubbles:true}))})()`,priv);
 await pause(900);
 assert.equal(JSON.stringify((await disk())),before,'A private window never writes notes');
 assert.deepEqual(await js('api.stickyNotesSet([])',priv),{ok:false,error:'private'});
 priv.close();await pause(300);

 // Reloaded, the notes come back from the profile file.
 win.webContents.reload();
 await until('reloaded',()=>js('typeof KINAN_NOTES_UI!=="undefined"&&document.querySelectorAll(".kn-note").length===1'));
 assert.equal(await js("document.querySelector('.kn-text').value"),'قبل الاجتماع');
 assert.deepEqual(errors.filter(e=>!/AlAdhan|Prayer|weather|league|net::/i.test(e)),[],'Renderer errors');
 console.log('PASS sticky notes runtime: shortcut adds above the sports card, text/items saved, checked task leaves after 2s and Undo restores it, all-done question keeps the note, drag saved as fractions and clamped in a smaller window, English mirrors, delete asks first, private window shows none and saves nothing, notes return after reload.');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e);app.exit(1)}})();
