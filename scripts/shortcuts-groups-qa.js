'use strict';
const assert=require('node:assert/strict');
const S=require('../ui/shortcuts.js'),{arrange}=require('../electron/tab-groups.js');
const i18n=require('../ui/i18n.js');
let keys=S.defaults();
{const set=Object.values(keys).filter(Boolean);assert.equal(new Set(set).size,set.length,'Every default is unique (a command may have none)')}
for(const c of S.commands){assert(i18n.translations.ar[c.label]&&i18n.translations.en[c.label]);assert.equal(S.reserved(c.defaultKey),false,c.id)}
assert.equal(S.match(keys,{key:'ي',code:'KeyD',control:true}),'bookmark','Arabic physical keyboard works');
assert.equal(S.match(keys,{key:'Tab',control:true,shift:true}),'previousTab');
assert.equal(S.match(keys,{key:'a',control:true}),null,'Text select-all remains native');
assert.equal(S.match(keys,{key:'c',control:true}),null,'Copy remains native');
assert.equal(S.change(keys,'history','Ctrl+J').error,'shortcutConflict');
for(const key of ['Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+A','Ctrl+Z','Alt+F4','Alt+Tab','F1','F10','A','Shift+A'])assert.equal(S.change(keys,'history',key).ok,false,key);
keys=S.change(keys,'history','F2').bindings;
assert.equal(S.match(keys,{key:'F2'}),'history');assert.equal(S.match(keys,{key:'h',control:true}),null,'Replaced shortcut stops firing');
assert.deepEqual(S.bindings(JSON.parse(JSON.stringify(keys))),keys,'Persistence roundtrip');
keys=S.change(keys,'history','').bindings;assert.equal(S.match(keys,{key:'F2'}),null);
assert.equal(S.normalize('Alt+Ctrl+Shift+Left'),'Ctrl+Alt+Shift+Left');
assert.equal(S.change(keys,'history','Ctrl+Ctrl+H').ok,false);
assert.equal(S.fromEvent({key:'a',meta:true}), '');
assert.equal(S.fromEvent({key:'s',code:'KeyS',control:true,alt:true,getModifierState:()=>true}), '','AltGr text input stays native');
const p={groups:[{id:'a'},{id:'b'}],tabs:[{id:1,groupId:'a'},{id:2},{id:3,groupId:'a'},{id:4,groupId:'b'},{id:5,pinned:true,groupId:'b'},{id:6,groupId:'missing'}]};
arrange(p);assert.deepEqual(p.tabs.map(t=>t.id),[5,1,3,2,4,6]);assert.equal(p.tabs[0].groupId,null);assert.equal(p.tabs.at(-1).groupId,null);assert.deepEqual(arrange(p),p);
console.log('OK customized shortcuts, conflicts, editing protection, Arabic keyboard, persistence and contiguous groups.');
