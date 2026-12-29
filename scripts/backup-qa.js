'use strict';
// Backup: what goes in (and what never does), validation of every restored value, restore only adds,
// and a round trip through the real module validators. Node only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const B=require('../electron/backup.js'),S=require('../electron/saved-sessions.js'),N=require('../electron/site-notes.js');
const R=require('../electron/adblock/block-report.js'),RM=require('../electron/reader-mode.js'),SC=require('../ui/shortcuts.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const web=url=>{try{const u=new URL(url);return u.protocol==='https:'||u.protocol==='http:'}catch{return false}};
const v={webUrl:web,cleanName:(x,max)=>String(x??'').replace(/[\u0000-\u001f]/g,'').trim().slice(0,max),
 sessions:list=>S.normalizeSessions(list,url=>url==='kinan://home'||web(url)),notes:N.normalizeNotes,sites:R.normalizeSites,readerPrefs:RM.normalizePrefs,shortcuts:SC.bindings};

const source={bookmarks:[{url:'https://a.example/',title:'A',folderId:'f1',addedAt:5},{url:'https://b.example/',title:'B',folderId:null}],
 bookmarkFolders:[{id:'f1',name:'Work',parentId:null}],apps:[{id:'x',name:'Tool',path:'C:\\\\Tools\\\\tool.exe'}],
 savedSessions:[{id:'s1',name:'Trip',savedAt:1,window:{activeIndex:0,groups:[],tabs:[{url:'https://c.example/'}]}}],
 siteNotes:{'site:a.example':{text:'note',updatedAt:1}},adBlockAllowedSites:['news.example'],sitePermissions:{'https://a.example':{geolocation:'allow'}},
 readerPrefs:{size:22,theme:'sepia'},shortcuts:null,searchEngine:'duckduckgo',language:'en',tabSleepMinutes:60,adBlockEnabled:true,uiPreferences:{setupSeenVersion:'9.9.9',theme:'midnight'},
 vault:{secret:'PASSWORD'},history:[{url:'https://secret.example/'}],downloads:[{url:'https://d.example/file'}],kinanVpn:{key:'VPNKEY'},uiStorageRecovery:{x:1}};
const file=B.build(source,{version:'9.9.9',now:0});
const text=JSON.stringify(file);
for(const secret of ['PASSWORD','secret.example','d.example/file','VPNKEY','tool.exe','uiStorageRecovery','vault','history','downloads'])
 assert(!text.includes(secret),'never in a backup: '+secret);
assert.equal(file.format,'kinan-backup');assert.equal(file.app,'9.9.9');assert.equal(file.prefs.searchEngine,'duckduckgo');
assert.equal(file.uiPreferences,undefined,'no UI preference travels (the setup is shown again for a restored profile while testing)');
assert(!text.includes('midnight'),'other UI preferences stay out of the backup');

assert.equal(B.parse('not json'),null);assert.equal(B.parse(JSON.stringify({format:'other',version:1})),null);
assert.equal(B.parse(JSON.stringify({format:'kinan-backup',version:99})),null,'future versions are refused');
assert.equal(B.parse('x'.repeat(B.MAX_BYTES+1)),null);
const parsed=B.parse(text);assert(parsed);

// Restore into an existing profile: only additions, existing data untouched.
const target={bookmarks:[{url:'https://b.example/',title:'Mine',folderId:null}],bookmarkFolders:[],savedSessions:[],
 siteNotes:{'site:a.example':{text:'my own note',updatedAt:9}},adBlockAllowedSites:[],sitePermissions:{'https://a.example':{geolocation:'block'}},
 searchEngine:'google',language:'ar',tabSleepMinutes:0,adBlockEnabled:true,vault:{keep:true}};
const plan=B.plan(target,parsed,v);
assert.deepEqual(B.summary(plan),{bookmarks:1,folders:1,sessions:1,notes:0,allowedSites:1,permissions:0,prefs:3,boards:0,siteStyles:0,siteDark:0});
const next=B.apply(target,plan,v);
assert.deepEqual(next.bookmarks.map(b=>[b.url,b.title,b.folderId]),[['https://b.example/','Mine',null],['https://a.example/','A','f1']],'existing bookmark kept as is');
assert.equal(next.siteNotes['site:a.example'].text,'my own note','an existing note is never overwritten');
assert.equal(next.sitePermissions['https://a.example'].geolocation,'block','an existing permission is never overwritten');
assert.equal(next.searchEngine,'duckduckgo');assert.equal(next.language,'en');assert.equal(next.tabSleepMinutes,60);
assert.equal(next.readerPrefs.theme,'sepia');
assert.equal(next.uiPreferences,undefined,'restore leaves the UI preferences alone');
assert(!('vault' in next)&&!('history' in next)&&!('apps' in next),'restore never touches secrets or programs');
assert.equal(B.summary(B.plan({...target,...next},parsed,v)).bookmarks,0,'restoring twice adds nothing');

// Hostile backup content is filtered out.
const hostile=B.plan({bookmarks:[],bookmarkFolders:[],sitePermissions:{}},{format:'kinan-backup',version:1,
 bookmarks:[{url:'javascript:alert(1)',title:'x'},{url:'file:///C:/x',title:'y'},{url:'https://ok.example/',title:'<b>\u0000ok',folderId:'ghost'}],
 bookmarkFolders:[{id:'../../x',name:'bad'},{id:'f2',name:'',parentId:null},{id:'f3',name:'Loop',parentId:'f3'}],
 sitePermissions:{'javascript:x':{geolocation:'allow'},'https://p.example/path':{media:'allow'},'https://q.example':{camera:'allow',popups:'maybe',media:'allow',geolocation:'block',notifications:'allow'}},
 prefs:{searchEngine:'evil',restoreTabLimit:999,language:'en',adBlockEnabled:'yes'},savedSessions:'x',siteNotes:[1],adBlockAllowedSites:['bad host','ok.example']},v);
assert.deepEqual(hostile.bookmarks.map(b=>[b.url,b.title,b.folderId]),[['https://ok.example/','<b>ok',null]],'unsafe addresses dropped, unknown folder → unfiled');
assert.deepEqual(hostile.folders.map(f=>[f.id,f.parentId]),[['f3',null]],'bad ids and empty names dropped; self-parent fixed');
assert.deepEqual(hostile.permissions,{'https://q.example':{geolocation:'block',notifications:'allow'}},'only known permissions on clean origins; camera/location/clipboard are never granted from a file');
assert.deepEqual(hostile.prefs,{language:'en'},'invalid preferences ignored');
assert.deepEqual(hostile.sessions,[]);assert.deepEqual(hostile.notes,{});assert.deepEqual(hostile.allowedSites,['ok.example']);

// The site style limit counts only new rules that will really fit and never evicts a saved rule.
const ST=require('../electron/site-styles.js'),sv={...v,styles:ST.normalizeStyles};
const style=color=>({options:{color},createdAt:1,updatedAt:1});
const styleTarget={siteStyles:ST.normalizeStyles({defaultTextScale:120,sites:Object.fromEntries(Array.from({length:399},(_,i)=>['kept'+i+'.example',style('#123456')]))})};
const styleData=B.build({siteStyles:{sites:{'kept0.example':style('#000000'),'first.example':style('#ffffff'),'second.example':style('#ffffff')}}});
const stylePlan=B.plan(styleTarget,styleData,sv);
assert.equal(B.summary(stylePlan).siteStyles,1,'only a new rule that fits is counted');
assert.deepEqual(Object.keys(stylePlan.siteStyles),['first.example']);
const styleRestored=B.apply(styleTarget,stylePlan,sv).siteStyles;
assert.equal(Object.keys(styleRestored.sites).length,400);
assert.equal(styleRestored.sites['kept0.example'].options.color,'#123456','do not overwrite a local style');
assert.equal(styleRestored.defaultTextScale,120);
assert.equal(B.summary(B.plan({...styleTarget,siteStyles:styleRestored},styleData,sv)).siteStyles,0,'a full store cannot import more rules');

// Spatial boards: restoring never costs the person a picture or a board name they already have.
const C=require('../electron/canvas-store.js'),cv={...v,canvas:C.normalize};
const clip=(id,n)=>Array.from({length:n},(_,i)=>({id:id+i,src:'data:image/png;base64,'+'A'.repeat(690000)}));
const boards=list=>({canvas:{active:list[0].id,boards:list.map(b=>({cards:{},frames:[],...b}))}});
const restore=(mine,theirs)=>{const target=boards(mine);return C.normalize(B.apply(target,B.plan(target,{...boards(theirs)},cv),cv).canvas).boards};
const full=restore([{id:'work'},{id:'study',images:clip('m',7)}],[{id:'work',images:clip('b',5)}]);
assert.equal(full.find(b=>b.id==='study').images.length,7,'the pictures already on a board stay when the restored ones pass the size budget');
assert.equal(full.find(b=>b.id==='work').images.length,1,'restored pictures take only the room that is left');
const named=restore([{id:'work',name:'Mine'}],[{id:'work',notes:[{id:'n1',text:'x'}]}]);
assert.deepEqual(named.map(b=>[b.id,b.name,b.notes.length]),[['work','Mine',0],['work-r2','',1]],'an empty board the person renamed is not replaced');

const main=read('electron/main.js')+read('electron/backup-ipc.js'),kx=read('ui/kinan-experience.js'),preload=read('electron/preload.js');
for(const name of ['backup-export','backup-import']){assert(main.includes("handle('"+name+"'"));assert(preload.includes("'"+name+"'"))}
assert(main.includes("if(answer.response!==1)return{status:'cancelled'};"),'nothing changes without confirmation');
assert(main.includes("if(stat.size<=BACKUP.MAX_BYTES)data=BACKUP.parse("),'size checked before reading');
assert(kx.includes("group('backupTitle'")&&kx.includes("if(name==='backup-import')return api.backupImport()"));
console.log('OK backup: secrets never exported, strict validation, restore only adds, confirmation required, idempotent.');
