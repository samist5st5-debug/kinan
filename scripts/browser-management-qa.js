'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {parseHTML}=require('linkedom');
const {reorderSiblings,folderTree,reorderBookmarks,applyBulk}=require('../electron/bookmark-ops.js');
const {reorderTabs}=require('../electron/tab-order.js');
const {arrange}=require('../electron/tab-groups.js');
const {browserAgent}=require('../electron/browser-agent.js');
const strip=require('../ui/tab-strip.js');
const I18N=require('../ui/i18n.js');
const rootPath=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(rootPath,file),'utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
const folders=[{id:'a',name:'Alpha',parentId:null},{id:'a1',name:'First child',parentId:'a'},{id:'a2',name:'Second child',parentId:'a'},{id:'b',name:'Beta',parentId:null}];
assert.equal(reorderSiblings(folders,'a','a1'),null,'Cannot convert a main folder into a child');
assert.equal(reorderSiblings(folders,'a1','b'),null,'Cannot promote a child during reordering');
assert.deepEqual(reorderSiblings(folders,'a','b',true).filter(f=>!f.parentId).map(f=>f.id),['b','a']);
assert.deepEqual(reorderSiblings(folders,'a2','a1').filter(f=>f.parentId==='a').map(f=>f.id),['a2','a1']);
assert.deepEqual([...folderTree(folders,'a')],['a','a1','a2']);
const tabs=Array.from({length:20},(_,i)=>({id:i+1,title:'Tab '+(i+1),pinned:false}));
// Chrome-style: no cap on visible tabs; twenty tabs share 1200px evenly and nothing overflows.
assert.deepEqual(strip.layout(tabs,1200).visible.map(t=>t.id),tabs.map(t=>t.id));
assert.deepEqual(strip.layout(tabs,1200).overflow,[]);
const pinned=[...tabs.slice(0,3).map(t=>({...t,pinned:true})),...tabs.slice(3)];
assert.equal(strip.layout(pinned,1400).visible.length,20,'Pinned tabs stay in the strip too');
assert.equal(strip.layout(tabs,0).visible.length,0);
for(const width of [500,900,1200,2400]){
 const result=strip.layout(tabs,width);assert.equal(result.visible.length,20);
 if(!result.scroll)assert(result.visible.length*(result.tabWidth+3)<=width);else assert(result.overflow.length>0);
}
assert.deepEqual(reorderTabs(tabs,1,4,true).slice(0,4).map(t=>t.id),[2,3,4,1]);
assert.equal(reorderTabs(pinned,1,5),null,'Pinned boundary is explicit');
const grouped=[{id:1},{id:2,groupId:'g'},{id:3,groupId:'g'},{id:4}];
const ordered=reorderTabs(grouped,4,2,true),profile={tabs:ordered,groups:[{id:'g'}]};
arrange(profile);assert.deepEqual(profile.tabs.map(t=>t.id),[1,2,3,4],'Dropping after a group uses its stable outer edge');
assert(!profile.tabs.find(t=>t.id===4).groupId,'Reordering never implicitly joins a group');
const raw='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 kinan-browser/0.9.0-rc.7 Chrome/156.0.0.0 Electron/44.9.3 Safari/537.36';
const ua=browserAgent(raw,'156.0.8112.32');
assert(!/Electron|kinan-browser/.test(ua));assert(ua.includes('Windows NT 10.0'));assert(ua.includes('Chrome/156.0.8112.32'));
const marks=Array.from({length:4},(_,i)=>({url:'https://example.com/'+i,title:'Saved '+i,folderId:i===3?'b':'a'}));
assert.deepEqual(reorderBookmarks(marks,[marks[0].url,marks[1].url],marks[3].url,true).map(b=>b.url),[marks[2].url,marks[3].url,marks[0].url,marks[1].url]);
assert.equal(reorderBookmarks(marks,[marks[0].url],marks[0].url),null);
(async()=>{
 const {window}=parseHTML('<html><body><section id="manager"></section></body></html>'),document=window.document;
 let focused=null;
 Object.defineProperty(document,'activeElement',{get:()=>focused});
 window.HTMLElement.prototype.focus=function(){focused=this};
 window.HTMLElement.prototype.getBoundingClientRect=function(){return{left:400,right:650,top:200,bottom:240,width:250,height:40}};
 const root=document.getElementById('manager'),calls=[],undo=[],notes=[];
 let state={bookmarkFolders:clone(folders),bookmarks:clone(marks),private:false,siteIconRevision:0},manager;
 const update=()=>manager.update(clone(state),'ar');
 const backup=()=>undo.unshift(clone(state));
 const api={
  siteIcon:async url=>{calls.push(['icon',url]);return ''},
  newTab:async url=>calls.push(['open',url]),
  bookmarkFolderReorder:async(id,target,after)=>{calls.push(['folder-reorder',id,target,after]);const r=reorderSiblings(state.bookmarkFolders,id,target,after);if(!r)return false;backup();state.bookmarkFolders=r;update();return true},
  bookmarkFolderRename:async(id,name)=>{backup();state.bookmarkFolders.find(f=>f.id===id).name=name;update();return true},
  bookmarkFolderDeleteTree:async id=>{calls.push(['folder-delete',id]);backup();const ids=folderTree(state.bookmarkFolders,id);state.bookmarkFolders=state.bookmarkFolders.filter(f=>!ids.has(f.id));state.bookmarks=state.bookmarks.filter(b=>!ids.has(b.folderId));update();return true},
  bookmarkBulk:async(action,urls,destination)=>{calls.push(['bulk',action,[...urls],destination]);backup();state.bookmarks=applyBulk(state.bookmarks,action,urls,destination).bookmarks;update();return{ok:true}},
  bookmarkReorderSelected:async(urls,target,after)=>{calls.push(['bookmark-reorder',urls,target,after]);backup();state.bookmarks=reorderBookmarks(state.bookmarks,urls,target,after);update();return true},
  bookmarkUpdate:async(oldURL,data)=>{backup();const b=state.bookmarks.find(b=>b.url===oldURL);Object.assign(b,data);update();return true},
  bookmarkFolderCreate:async(name,parentId)=>{backup();const f={id:'new',name,parentId};state.bookmarkFolders.push(f);update();return f},
  bookmarkUndo:async()=>{if(!undo.length)return false;state=undo.shift();update();return true},
  bookmarkCopyLinks:async urls=>calls.push(['copy',urls])
 };
 const context=vm.createContext({window,document,Image:function(){return document.createElement('img')},innerWidth:1200,innerHeight:800,console,Set,Map,Promise,Date});
 vm.runInContext(read('ui/kinan-icons.js'),context);context.KinanIcons=window.KinanIcons;
 // The motion system's row action markup (ui/kinan-motion.js action), as plain markup here.
 context.KinanMotion={action:({cls='',attrs='',label=''})=>'<button type="button" class="km-act '+cls+'" '+attrs+' aria-label="'+label+'"></button>'};vm.runInContext(read('ui/text-utils.js'),context);vm.runInContext(read('ui/bookmarks-explorer.js'),context);
 // Icons are the view a new profile opens on, the choice is remembered, and the folder list uses Settings' indicator.
 const saved=new Map(),flows=[];
 context.localStorage={getItem:k=>saved.has(k)?saved.get(k):null,setItem:(k,v)=>saved.set(k,String(v))};
 const make=()=>window.KINAN_BOOKMARKS_EXPLORER({root,api,t:key=>I18N.t('ar',key),notify:key=>notes.push(key),flow:nav=>flows.push(nav.querySelector('.selected')?.dataset.bmFolder)});
 {
  const first=make();first.setActive(true);first.update(state,'ar');
  assert(root.querySelector('.bm-list').classList.contains('bm-grid'),'icons are the default view');
  assert.equal(root.querySelector('[data-bm-action="grid"]').getAttribute('aria-pressed'),'true');
  assert.equal(flows.at(-1),'all','the indicator is placed on the shown folder');
  root.querySelector('[data-bm-folder=""]').click();assert.equal(flows.at(-1),'','and follows a click');
  assert.equal(root.querySelectorAll('.bm-sidebar .selected').length,1);
  // Up and down walk the folder list, as in Settings.
  const down=new window.Event('keydown',{bubbles:true,cancelable:true});down.key='ArrowDown';root.querySelector('[data-bm-folder="all"]').dispatchEvent(down);assert(down.defaultPrevented,'arrow keys move along the folders');
  root.querySelector('[data-bm-folder="all"]').click();
  root.querySelector('[data-bm-action="details"]').click();assert.equal(saved.get('kinan-bookmark-view-v1'),'details');
  first.setActive(false);
 }
 {
  const next=make();next.setActive(true);next.update(state,'ar');
  assert(root.querySelector('.bm-list').classList.contains('bm-details'),'the chosen view comes back');
  next.setActive(false);
 }
 manager=make();
 manager.setActive(true);update();
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const click=selector=>{const node=root.querySelector(selector);assert(node,'Missing '+selector);node.click();return node};
 const event=(node,type,extra={})=>{const e=new window.Event(type,{bubbles:true,cancelable:true});Object.assign(e,extra);node.dispatchEvent(e);return e};
 const select=(name,value)=>{const node=root.querySelector('[name="'+name+'"]');for(const option of node.querySelectorAll('option'))option.selected=option.value===value};
 const submit=async()=>{event(root.querySelector('#bmEditor'),'submit');await flush()};
 const menuFolder=id=>click('[data-bm-action="folder-menu"][data-folder-id="'+id+'"]');
 assert.equal(root.querySelectorAll('.bm-folder-edit-btn').length,4);
 assert(!root.textContent.includes('https://'),'URLs are absent from the list');
 assert(!root.querySelector('.bm-properties'),'No duplicate properties rail');
 assert.equal(root.querySelectorAll('.bm-toolbar-actions>button').length,2,'Only essential toolbar controls');
 menuFolder('a');assert(root.querySelector('[data-bm-action="move-folder"]'));click('[data-bm-action="move-folder"]');
 assert.equal(root.querySelectorAll('#bmSibling option').length,1,'Move dialog offers siblings only');
 assert.equal(root.querySelector('#bmSibling option').value,'b');
 select('sibling','b');select('placement','after');await submit();
 assert.deepEqual(state.bookmarkFolders.filter(f=>!f.parentId).map(f=>f.id),['b','a']);
 menuFolder('a');click('[data-bm-action="rename-folder"]');root.querySelector('[name="name"]').value='Renamed';await submit();
 assert.equal(state.bookmarkFolders.find(f=>f.id==='a').name,'Renamed');
 // Delete is always staged, including multi-selection and keyboard Delete.
 const beforeDelete=state.bookmarks.length;
 click('[data-bm-url="'+marks[0].url+'"]');click('.bm-selection-tools [data-bm-action="remove"]');
 assert.equal(state.bookmarks.length,beforeDelete);assert(root.querySelector('#bmEditor button[type="submit"]').textContent.includes('حذف'));
 click('#bmEditor [data-bm-action="cancel"]');assert.equal(state.bookmarks.length,beforeDelete);
 click('.bm-selection-tools [data-bm-action="remove"]');await submit();assert.equal(state.bookmarks.length,beforeDelete-1);
 click('[data-bm-action="page-menu"]');click('[data-bm-action="undo"]');await flush();assert.equal(state.bookmarks.length,beforeDelete);
 menuFolder('a');click('[data-bm-action="remove-folder"]');
 assert.equal(state.bookmarks.length,beforeDelete);assert(root.querySelector('#bmEditor').textContent.includes('مجلداته الفرعية'));
 await submit();assert(!state.bookmarkFolders.some(f=>['a','a1','a2'].includes(f.id)));assert.equal(state.bookmarks.length,1);
 click('[data-bm-action="page-menu"]');click('[data-bm-action="undo"]');await flush();assert.equal(state.bookmarks.length,4);
 // Drag a main folder over a child: denied with no native mutation.
 const transfer={setData:()=>{},effectAllowed:'',dropEffect:''},start=()=>root.querySelector('[data-bm-folder-row="a"] .bm-folder-name');
 event(start(),'dragstart',{dataTransfer:transfer});
 const cross=root.querySelector('[data-bm-folder-row="a1"]');
 const blocked=event(cross,'dragover',{dataTransfer:transfer,clientY:230});assert(!blocked.defaultPrevented);
 const changes=calls.filter(c=>c[0]==='folder-reorder').length;
 event(cross,'drop',{dataTransfer:transfer,clientY:230});await flush();
 assert.equal(calls.filter(c=>c[0]==='folder-reorder').length,changes);
 event(start(),'dragstart',{dataTransfer:transfer});
 const target=root.querySelector('[data-bm-folder-row="b"]');
 const allowed=event(target,'dragover',{dataTransfer:transfer,clientY:205});assert(allowed.defaultPrevented);assert(target.classList.contains('bm-drop-before'));
 event(target,'drop',{dataTransfer:transfer,clientY:205});await flush();
 assert.deepEqual(state.bookmarkFolders.filter(f=>!f.parentId).map(f=>f.id),['a','b']);
 // URL exists only in the edit form, never in display rows.
 click('[data-bm-action="item-menu"][data-url="'+marks[0].url+'"]');click('[data-bm-action="rename"]');
 assert.equal(root.querySelector('[name="url"]').value,marks[0].url);
 root.querySelector('[name="name"]').value='Edited title';await submit();assert.equal(state.bookmarks.find(b=>b.url===marks[0].url).title,'Edited title');
 const iconsBefore=calls.filter(c=>c[0]==='icon').length;state.siteIconRevision++;update();await flush();
 assert(calls.filter(c=>c[0]==='icon').length>iconsBefore,'A newly discovered native icon retries failed entries');
 assert.deepEqual(notes,[]);
 console.log('PASS manager DOM: per-folder menus, sibling-only move/drop, rename/edit, visible staged deletion/cancel, subtree deletion/undo, compact title-only rows, icon retry; tab capacity/order and actual Chromium agent.');
})().catch(error=>{console.error(error);process.exitCode=1});
