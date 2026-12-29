'use strict';
// Tabs+: "Sites that never sleep" (Settings › Performance) keeps those hosts (and subdomains) awake; tab search shows
// how many tabs sleep.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const T=require('../electron/tab-sleep.js');
assert.deepEqual(T.normalizeHosts(['https://www.Mail.Google.com/u/0','youtube.com','youtube.com','bad host','',null,'x.test:8080']),['mail.google.com','youtube.com','x.test']);
assert(T.neverSleeps('https://music.youtube.com/x',['youtube.com']));assert(!T.neverSleeps('https://notyoutube.com/',['youtube.com']));
const now=1e9,v={};
const tabs=[{id:1,url:'https://mail.google.com/',view:v,lastActiveAt:0},{id:2,url:'https://a.test/',view:v,lastActiveAt:0},{id:3,url:'https://b.test/',view:v,lastActiveAt:now}];
assert.deepEqual(T.candidates(tabs,{activeId:3,now,minutes:30,neverHosts:['mail.google.com']}).map(t=>t.id),[2],'a never-sleep site stays awake');
assert.deepEqual(T.candidates(tabs,{activeId:3,now,minutes:30}).map(t=>t.id),[1,2]);
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
assert(read('electron/reader-sleep-controller.js').includes('neverHosts:store.tabSleepNever'),'the sleep loop honours the list');
assert(read('electron/app-preferences-ipc.js').includes("key==='tabSleepNever'&&Array.isArray(value)"),'the setting is saved normalized');
assert(read('electron/main.js').includes('tabSleepNever:TAB_SLEEP.normalizeHosts(store.tabSleepNever)'));
const kx=read('ui/kinan-experience.js');assert.equal(kx.split('data-kx-sleep-never rows').length,2,'the setting appears once');
assert(require('./ui-source.js').partSource('app-toolbar.js').includes("t('tabsSleepingCount')"),'tab search shows the sleeping count');
const i18n=require('../ui/i18n.js');for(const k of ['tabSleepNeverTitle','tabSleepNeverNote','tabsSleepingCount'])for(const l of ['ar','en'])assert(i18n.translations[l][k]);
console.log('PASS tab sleep never-list: listed hosts stay awake; sleeping count in tab search.');
