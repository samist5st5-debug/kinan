'use strict';
const {appSource}=require('./ui-source.js');
// Named sessions: snapshot of a window or one group, damaged data, limits, and the wiring that keeps
// the startup restore and private windows unchanged. Node only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const S=require('../electron/saved-sessions.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const allowed=url=>url==='kinan://home'||/^https?:\/\//.test(url);

const win={activeId:3,groups:[{id:'g1',name:'Work',color:'blue',collapsed:true},{id:'g2',name:'Empty',color:'teal'}],tabs:[
 {id:1,url:'https://a.example/',pinned:true,groupId:null},
 {id:2,url:'https://b.example/',groupId:'g1'},
 {id:3,url:'https://c.example/',groupId:'g1'},
 {id:4,url:'file:///C:/secret.txt',groupId:null},
 {id:5,url:'kinan://home',groupId:null}]};
const all=S.snapshot(win,{allowedUrl:allowed});
assert.deepEqual(all.tabs.map(t=>t.url),['https://a.example/','https://b.example/','https://c.example/','kinan://home'],'unsafe addresses are not saved');
assert.equal(all.activeIndex,2,'active tab remembered');
assert.deepEqual(all.groups.map(g=>g.id),['g1'],'only groups that have tabs');
assert.equal(all.tabs[0].pinned,true);
const group=S.snapshot(win,{groupId:'g1',allowedUrl:allowed});
assert.deepEqual(group.tabs.map(t=>t.url),['https://b.example/','https://c.example/']);
assert(group.tabs.every(t=>t.groupId==='g1'&&!t.pinned));
assert.equal(group.activeIndex,1);
assert.equal(S.snapshot({tabs:[{url:'file:///x'}]},{allowedUrl:allowed}),null,'nothing to save');
assert.equal(S.snapshot({tabs:Array.from({length:150},(_,i)=>({id:i,url:'https://x'+i+'.example/'}))},{allowedUrl:allowed}).tabs.length,S.MAX_TABS);

// List operations
let list=S.add([],{id:'a',name:'  عمل  \n',window:all,now:10});
assert.deepEqual(list.map(s=>[s.id,s.name,s.savedAt]),[['a','عمل',10]]);
list=S.add(list,{id:'b',name:'Travel',window:group,now:20});
assert.deepEqual(list.map(s=>s.id),['b','a'],'newest first');
assert.equal(S.add(list,{id:'c',name:'   ',window:all}),null,'empty name rejected');
assert.equal(S.add(list,{id:'c',name:'x',window:null}),null,'empty window rejected');
assert.equal(S.rename(list,'a','Work').find(s=>s.id==='a').name,'Work');
assert.equal(S.rename(list,'zzz','Work'),null);
assert.equal(S.replace(list,'a',group,30).find(s=>s.id==='a').window.tabs.length,2);
assert.equal(S.replace(list,'a',group,30).find(s=>s.id==='a').savedAt,30);
assert.deepEqual(S.remove(list,'a').map(s=>s.id),['b']);
assert.equal(S.remove(list,'zzz'),null);
let many=[];for(let i=0;i<40;i++)many=S.add(many,{id:'s'+i,name:'S'+i,window:all,now:i});
assert.equal(many.length,S.MAX_SESSIONS);assert.equal(many[0].id,'s39');
assert.equal(S.cleanName('x'.repeat(200)).length,60);
assert.deepEqual(S.summary(list[0]),{id:'b',name:'Travel',savedAt:20,tabs:2,groups:1,savedGroup:true,color:'blue'});

// Damaged saved data never breaks the browser.
assert.deepEqual(S.normalizeSessions(null,allowed),[]);
assert.deepEqual(S.normalizeSessions('x',allowed),[]);
const cleaned=S.normalizeSessions([null,{id:'a',name:'ok',window:all},{id:'a',name:'dup',window:all},{id:'b',name:'',window:all},
 {id:'c',name:'bad tabs',window:{tabs:'x'}},{id:'d',name:'unsafe',window:{tabs:[{url:'javascript:alert(1)'}]}},
 {id:'e',name:'fixed',window:{activeIndex:99,groups:[{id:'g',name:'G'}],tabs:[{url:'https://e.example/',groupId:'missing'}]}}],allowed);
assert.deepEqual(cleaned.map(s=>s.id),['a','e']);
assert.equal(cleaned[1].window.activeIndex,0);assert.equal(cleaned[1].window.tabs[0].groupId,null);assert.equal(cleaned[1].savedAt,0);

// Wiring
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),app=appSource(),kx=read('ui/kinan-experience.js');
for(const name of ['sessions-list','session-save','session-update','session-rename','session-delete','session-open']){
 assert(main.includes("handle('"+name+"'"),'main handles '+name);assert(preload.includes("'"+name+"'"),'preload exposes '+name);
}
assert(main.includes("const limit=restore.namedSession?SAVED_SESSIONS.MAX_TABS:[10,20,35].includes(store.restoreTabLimit)?store.restoreTabLimit:35;"),'startup restore keeps its tab limit');
assert(main.includes("openWindow(HOME,{...session.window,namedSession:true})")&&main.includes("openWindow:(home,restore)=>createWindow(false,home,restore)"),'a session opens in a new window');
assert(require('../electron/channel-policy.js').POLICY['session-save'].private==='deny'&&require('../electron/channel-policy.js').POLICY['session-save'].refuse===false,'private windows never save');
assert(kx.includes("['sessions','sessionsTitle','',\"archive\"]")&&kx.includes("if(name==='sessions')return h.openSessions?.();"),'main menu entry');
assert(app.includes("openSessions:()=>void sessionsManager(),")&&app.includes("row('save-group-session','sessionsSaveGroup')"),'dialog and group action');
console.log('OK named sessions: window/group snapshots, limits, damaged data, private windows, startup restore untouched.');
