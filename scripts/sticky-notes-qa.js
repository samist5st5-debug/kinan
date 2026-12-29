'use strict';
// Sticky notes (ui/sticky-notes-core.js, electron/sticky-notes-ipc.js, ui/app-sticky-notes.js), Node only:
// preference and note validation, the placement maths (fractions of the page, clamped inside it), the profile
// channels (saved through the store writer, refused and empty for a private window, rolled back on a failed save),
// and the shell's wiring (no save path from a private window, kinanConfirm only, i18n keys, settings and entry points).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const KN=require('../ui/sticky-notes-core.js');
const {makeEnv}=require('./contracts/env.js');
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');

// Preferences: defaults, known values kept, anything else falls back.
assert.deepEqual(KN.normalizePrefs(undefined),{visible:true,removeChecked:false,askDelete:true,color:'yellow',fontSize:'normal'});
// The old «show the add button» switch is gone: the rail's note button never hides, and a saved value is dropped.
assert.deepEqual(KN.normalizePrefs({visible:false,button:false,removeChecked:true,askDelete:false,color:'blue',fontSize:'large'}),
 {visible:false,removeChecked:true,askDelete:false,color:'blue',fontSize:'large'});
assert.deepEqual(KN.normalizePrefs({visible:'no',removeChecked:1,color:'red',fontSize:'huge',extra:true}),KN.DEFAULT_PREFS);
assert.equal(KN.DEFAULT_PREFS.removeChecked,false,'Removing a checked task is off by default');
assert.equal(KN.DEFAULT_PREFS.askDelete,true,'Asking before deleting a note is on by default');
assert.deepEqual([...KN.COLORS],['yellow','pink','green','blue','lavender']);
for(const c of KN.COLORS)assert.match(KN.SWATCH[c],/^#[0-9A-F]{6}$/i);

// Notes: invalid ids, positions and repeats dropped; text cleaned and bounded; at most 50 notes and 100 items.
const good={id:'n1',x:0.5,y:0.25,color:'pink',text:'سطر\r\nثانٍ\u0007',items:[{id:'i1',text:'بند',done:true},{id:'i1',text:'repeat'},{id:'bad id'},{id:'i2',text:'x'.repeat(900)}],at:5};
const clean=KN.normalizeNote(good);
assert.equal(clean.text,'سطر\nثانٍ');
assert.deepEqual(clean.items.map(i=>i.id),['i1','i2']);
assert.equal(clean.items[1].text.length,KN.LIMITS.item);
assert.equal(KN.normalizeNote({...good,x:'0.5'}),null);
assert.equal(KN.normalizeNote({...good,id:'<script>'}),null);
assert.equal(KN.normalizeNote({...good,color:'red'}).color,'yellow');
assert.deepEqual(KN.normalizeNote({...good,x:7,y:-2}).x,1);
assert.equal(KN.normalizeNote({...good,x:7,y:-2}).y,0);
assert.equal(KN.normalizeNotes([good,good,null,{}]).length,1);
assert.equal(KN.normalizeNotes(Array.from({length:70},(_,i)=>({...good,id:'n'+i}))).length,KN.LIMITS.notes);
assert.equal(KN.normalizeNote({...good,items:Array.from({length:150},(_,i)=>({id:'i'+i,text:''}))}).items.length,KN.LIMITS.items);
assert.equal(KN.normalizeNote({...good,text:'ن'.repeat(5000)}).text.length,KN.LIMITS.text);
assert(KN.validNotes(KN.normalizeNotes([good])),'A normalized list is accepted as it is');
assert(!KN.validNotes([good]),'A list that normalizing would change is refused, not trimmed');
assert(!KN.validNotes({}),'Not a list');
assert(!KN.validNotes(Array.from({length:51},(_,i)=>KN.normalizeNote({...good,id:'n'+i}))),'Too many notes');
// With tasks the first paragraph is a task too: it counts until it is ticked; a plain one-paragraph note has no tick at all.
assert.equal(KN.openItems(clean),2);
assert.equal(KN.openItems(KN.normalizeNote({...good,textDone:true})),1,'a ticked first paragraph no longer counts');
assert.equal(KN.normalizeNote({...good,items:[],textDone:true}).textDone,false,'the first paragraph has a tick only when the note has tasks');
assert.equal(KN.openItems(KN.normalizeNote({...good,items:[]})),0);
const made=KN.createNote({x:0.2,y:0.3,color:'green'});
assert(made&&/^[A-Za-z0-9_-]+$/.test(made.id)&&made.color==='green'&&made.items.length===0&&made.at>0);
assert.notEqual(KN.newId(),KN.newId());

// Placement: fraction × page, kept wholly inside the page; a smaller window pulls notes in, never out.
const page={width:1000,height:600},size={width:232,height:150};
assert.deepEqual(KN.place({x:0.5,y:0.5},page,size),{start:500,top:300});
assert.deepEqual(KN.place({x:0.9,y:0.95},page,size),{start:768,top:450},'Clamped to page minus note size');
assert.deepEqual(KN.place({x:0.9,y:0.95},{width:400,height:300},size),{start:168,top:150},'Resized window: still inside');
assert.deepEqual(KN.place({x:0.5,y:0.5},{width:100,height:80},size),{start:0,top:0},'A page smaller than the note: at the start corner');
assert.deepEqual(KN.place({x:NaN,y:undefined},page,size),{start:0,top:0});
assert.deepEqual(KN.toFraction(500,300,page,size),{x:0.5,y:0.5});
assert.deepEqual(KN.toFraction(5000,-20,page,size),{x:0.768,y:0},'Dropped outside: clamped first');
for(const [s,t] of [[0,0],[123,77],[768,450]]){const f=KN.toFraction(s,t,page,size),p=KN.place(f,page,size);assert(Math.abs(p.start-s)<=1&&Math.abs(p.top-t)<=1,'Round trip '+s+','+t)}

// Profile channels: a normal window saves through the writer, a private one gets no notes and is refused.
(async()=>{
 const notes=KN.normalizeNotes([good,{...good,id:'n2',color:'blue',items:[]}]);
 {
  const env=makeEnv({stickyNotes:notes});require('../electron/sticky-notes-ipc.js').registerStickyNotesIpc(env.deps());
  assert.deepEqual(Object.keys(env.channels).sort(),['sticky-notes-get','sticky-notes-set']);
  assert.deepEqual(await env.channels['sticky-notes-get'](env.normal),{notes,private:false});
  assert.deepEqual(await env.channels['sticky-notes-get'](env.private),{notes:[],private:true},'A private window never sees the saved notes');
  const before=JSON.stringify(env.disk());
  assert.deepEqual(await env.channels['sticky-notes-set'](env.private,[]),{ok:false,error:'private'});
  assert.equal(JSON.stringify(env.disk()),before,'A private window never changes the saved notes');
  assert.deepEqual(await env.channels['sticky-notes-set'](env.normal,[good]),{ok:false,error:'invalid'});
  assert.deepEqual(await env.channels['sticky-notes-set'](env.normal,'x'),{ok:false,error:'invalid'});
  assert.equal(JSON.stringify(env.disk()),before);
  const next=[notes[1]];
  assert.deepEqual(await env.channels['sticky-notes-set'](env.normal,next),{ok:true});
  assert.deepEqual(env.disk().stickyNotes,next,'Saved in the profile file');
  assert.deepEqual(await env.channels['sticky-notes-set'](env.normal,next),{ok:true},'Unchanged is fine');
  env.setFault('ENOSPC');
  assert.deepEqual(await env.channels['sticky-notes-set'](env.normal,[]),{ok:false,error:'saveFailed'});
  assert.deepEqual(env.store.stickyNotes,next,'A failed save is rolled back in memory');
  assert.deepEqual(env.disk().stickyNotes,next);
  env.cleanup();
  const broken=makeEnv({stickyNotes:'garbage'});require('../electron/sticky-notes-ipc.js').registerStickyNotesIpc(broken.deps());
  assert.deepEqual(await broken.channels['sticky-notes-get'](broken.normal),{notes:[],private:false},'A damaged entry reads as no notes');
  broken.cleanup();
 }

 // Policy and preload.
 const POLICY=require('../electron/channel-policy.js').POLICY;
 assert.deepEqual(POLICY['sticky-notes-get'],{private:'custom',writes:'none'});
 assert.equal(POLICY['sticky-notes-set'].private,'deny');assert.equal(POLICY['sticky-notes-set'].writes,'store');
 const preload=read('electron/preload.js');
 for(const name of ['sticky-notes-get','sticky-notes-set'])assert(preload.includes("'"+name+"'"),name+' missing from preload.js');
 assert(read('electron/main.js').includes('registerStickyNotesIpc({handle,getStore:()=>store,storeWriter})'));

 // The shell: a private window keeps its notes in memory only (no save call), questions only through kinanConfirm.
 const ui=read('ui/app-sticky-notes.js');
 {
  let reads=0,writes=0,allow=false,privateMode=false;
  const api={
   stickyNotesGet(){if(++reads===1)throw Error('offline');return {notes:[made]}},
   stickyNotesSet(){writes++;return {ok:allow}}
  };
  const storage=ui.slice(ui.indexOf('let writes='),ui.indexOf(' function scheduleSave(){'));
  const model=require('node:vm').runInNewContext(`
   let notes=[],loaded=false,loading=null,saveTimer=0,layer=null;
   ${storage}
   ({load,persist,clear:()=>writeNotes(new Set(notes)),count:()=>notes.length})
  `,{KN,api,isPrivate:()=>privateMode,clearTimeout,removeTimers:new Map(),document:{querySelector:()=>null},notice(){},draw(){},cancelRemoval(){}});
  await model.load();assert.equal(await model.persist(),false);assert.equal(writes,0);
  await model.load();assert.equal(model.count(),1);
  assert.equal(await model.clear(),false);assert.equal(model.count(),1);
  allow=true;assert.equal(await model.clear(),true);assert.equal(model.count(),0);
  privateMode=true;await model.load(true);await model.persist();
  assert.equal(reads,2);assert.equal(writes,2,'private mode never writes');
 }
 assert(/function scheduleSave\(\)\{\n\s*if\(isPrivate\(\)\)return;/.test(ui),'scheduleSave() must do nothing in a private window');
 assert.equal((ui.match(/api\.stickyNotesSet/g)||[]).length,1,'One save path only');
 const load=ui.slice(ui.indexOf(' function load('),ui.indexOf(' function persist(){'));
 assert(/if\(isPrivate\(\)\)\{loaded=true;return Promise\.resolve\(\)\}/.test(load),'A private window starts empty and never reads the saved notes');
 assert(!/\b(confirm|alert|prompt)\(/.test(ui.replace(/kinanConfirm\(/g,'')),'No native dialogs');
 assert((ui.match(/kinanConfirm\(/g)||[]).length>=3,'Delete, all done and delete all ask through kinanConfirm');
 assert(ui.includes("notice('knTaskDone',{label:'knUndo'"),'Done notice offers Undo');
 assert(ui.includes('REMOVE_AFTER=2000'),'Checked tasks leave after two seconds');
 assert(ui.includes("cancelLabel:'knKeepEmpty'"),'All-done question keeps the note by default (cancel has the focus)');
 // notice() keeps its old one-argument form and takes one optional action.
 const app=read('ui/app.js');
 assert(/function notice\(key,action\)\{/.test(app)&&app.includes("button.className='notice-action'"));
 // Entry points.
 const html=read('ui/index.html');
 assert(html.includes('id="homeNotesFloating"')&&html.indexOf('id="harkHome"')<html.indexOf('id="homeNotesFloating"'),'Add note button after Hark');
 assert(html.indexOf('sticky-notes-core.js')<html.indexOf('kinan-experience.js'),'Core before the settings');
 assert(html.indexOf('app-commands.js')<html.indexOf('app-sticky-notes.js'),'Notes after the shell parts');
 assert(html.indexOf('sticky-notes.css')<html.indexOf('theme-system.css'));
 const S=require('../ui/shortcuts.js');
 const cmd=S.commands.find(c=>c.id==='stickyNote');
 assert(cmd&&cmd.label==='shortcutStickyNote'&&S.defaults().stickyNote==='Alt+M');
 assert.equal(S.defaults().privateWindow,'Ctrl+Shift+N','Private window keeps its shortcut');
 assert(app.includes("if(id==='stickyNote')return void window.KINAN_NOTES_UI?.add();"));
 require('../ui/kinan-icons.js');assert(globalThis.KinanIcons.has('sticky-note'),'A3 sticky-note icon');
 const kx=read('ui/kinan-experience.js');
 // The notes have a settings page of their own again (they were only reachable inside Add-ons), and Add-ons no longer
 // repeats them: one owner for the same switches.
 assert(kx.includes("'extensions','stickyNotes'")&&!kx.includes("stickyNotes:'extensions'"),'Sticky notes are a page of their own in Settings');
 assert(kx.includes("if(key==='stickyNotes')return stickyNotesSettings()"),'The notes page draws the notes settings');
 assert(kx.slice(kx.indexOf("if(key==='extensions')"),kx.indexOf("if(key==='shortcuts')")).indexOf("stickyNotesSettings()")<0,'Add-ons no longer repeats the notes card');
 assert(kx.includes("stickyNotes:['knTitle','sticky-note']")&&kx.includes("stickyNotes:['knShow',"),'Saved links and search terms for the notes');
 assert(kx.indexOf("['notes','knTitle'")>0&&kx.indexOf("['notes','knTitle'")<kx.indexOf("['league','hbSportsCard'"),'Cards: sticky notes listed before the sports card');
 assert(kx.includes("return id==='notes'?group('knTitle',stickyNotesOptions("),'The notes card of the appearance window carries the sticky-note options (its show switch is the row)');
 // The rail's note button never hides (sami, 2026-11-14): no switch hides it any more.
 assert(!kx.includes("'knShowButton'")&&!read('ui/app-sticky-notes.js').includes('button.hidden=!p.button'),'The rail note button has no hide switch');
 // One «shown» preference: the Add-ons switch, the Home elements row and the notes page share it.
 assert(kx.includes("knSwitch(x.visible,'knShow','visible','stickyNotes')")&&kx.includes("id==='notes'?'data-kn-pref=\"visible\"'"),'One shown preference for the notes');
 for(const attr of ['data-kn-pref="\'+key+\'"','data-kn-default-color','data-kn-font','data-kn-action="delete-all"'])assert(kx.includes(attr),attr);
 // Strings: same keys in both languages, no Latin letters in Arabic.
 const I=require('../ui/i18n.js').translations;
 const keys=Object.keys(I.ar).filter(k=>/^kn[A-Z]/.test(k));
 assert(keys.length>=40,'Sticky notes strings');
 for(const k of keys){assert(typeof I.en[k]==='string'&&I.en[k],k+' missing in English');assert(!/[A-Za-z]{2,}/.test(I.ar[k]),k+' has Latin letters in Arabic')}
 for(const k of [...new Set((ui+kx).match(/'kn[A-Z][A-Za-z_]*'/g).map(s=>s.slice(1,-1)))].filter(k=>!k.endsWith('_')))assert(I.ar[k]&&I.en[k],'Missing string '+k);
 for(const c of KN.COLORS)assert(I.ar['knColor_'+c]&&I.en['knColor_'+c]);
 console.log('PASS sticky notes: preferences and note validation, placement maths (fractions, clamped on resize), profile channels (saved, rolled back, private: none and refused), private window keeps notes in memory only, kinanConfirm only, entry points, settings and strings ('+keys.length+' keys).');
})().catch(e=>{console.error(e);process.exit(1)});
