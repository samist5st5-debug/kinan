'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const S=require('../ui/tab-sites.js'),strip=require('../ui/tab-strip.js');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8').replace(/\r\n/g,'\n');
const tab=(id,extra={})=>({id,url:'https://site.example/'+id,pinned:false,groupId:null,siteGroup:null,accountId:null,...extra});
const ids=list=>list.map(t=>t.id).join(',');
assert.equal(S.MAX,5);
// arrange: groups are kept side by side at the first member's place.
let tabs=[tab(1),tab(2,{siteGroup:'g',accountId:'a'}),tab(3),tab(4,{siteGroup:'g',accountId:null}),tab(5)];
tabs=S.arrange(tabs);assert.equal(ids(tabs),'1,2,4,3,5','members gather beside the first one');
assert(tabs.every(t=>t.id!==2&&t.id!==4||t.siteGroup==='g'));
// A group of one, a duplicated account, a sixth account, a pinned tab and mixed tab groups are all dissolved or trimmed.
tabs=S.arrange([tab(1,{siteGroup:'g',accountId:'a'}),tab(2)]);assert.equal(tabs[0].siteGroup,null,'a group of one is dissolved');
tabs=S.arrange([tab(1,{siteGroup:'g',accountId:'a'}),tab(2,{siteGroup:'g',accountId:'a'}),tab(3,{siteGroup:'g',accountId:'b'})]);
assert.equal(ids(tabs.filter(t=>t.siteGroup)),'1,3','one tab per account');assert.equal(tabs.find(t=>t.id===2).siteGroup,null);
tabs=S.arrange(['a','b','c','d','e','f'].map((k,i)=>tab(i+1,{siteGroup:'g',accountId:k})));
assert.equal(tabs.filter(t=>t.siteGroup).length,5,'at most five accounts');assert.equal(tabs.find(t=>t.id===6).siteGroup,null);
tabs=S.arrange([tab(1,{siteGroup:'g',accountId:'a',pinned:true}),tab(2,{siteGroup:'g',accountId:'b'})]);assert(tabs.every(t=>!t.siteGroup),'a pinned tab never belongs to a group, which then falls apart');
tabs=S.arrange([tab(1,{siteGroup:'g',accountId:'a',groupId:'x'}),tab(2,{siteGroup:'g',accountId:'b',groupId:'y'})]);assert(tabs.every(t=>!t.siteGroup),'members of different tab groups are not a site group');
assert.deepEqual(S.arrange(null),[]);
// plan / available.
const base=[tab(1),tab(2,{siteGroup:'g',accountId:'a'}),tab(3,{siteGroup:'g',accountId:'b'})];
assert.equal(S.plan(base,base[0],'a').ok,true,'a plain tab can take any account');
assert.equal(S.plan(base,base[1],'main').ok,true);assert.equal(S.plan(base,base[1],'a').error,'duplicate');assert.equal(S.plan(base,base[2],'b').error,'duplicate');
assert.equal(S.plan(base,tab(9,{pinned:true}),'a').error,'pinned');assert.equal(S.plan(base,null,'a').error,'tab');
const full=['a','b','c','d','e'].map((k,i)=>tab(i+1,{siteGroup:'g',accountId:k}));assert.equal(S.plan(full,full[0],'z').error,'limit','the sixth account is refused');
assert.deepEqual(S.available(base,base[1],['a','b','c']),['main','c'],'only accounts the group lacks');
assert.deepEqual(S.available(base,tab(1,{accountId:'a'}),['a','b']),['main','b'].filter(x=>x!=='a'),'the tab itself uses its account');
assert.deepEqual(S.available(full,full[0],['z']),[],'a full group offers nothing');
// fold: one item per group, the active member represents it.
let folded=S.fold([tab(1),tab(2,{siteGroup:'g',accountId:'a'}),tab(3,{siteGroup:'g',accountId:'b'}),tab(4)],3);
assert.equal(ids(folded.reps),'1,3,4');assert.equal(ids(folded.members.get(3)),'2,3');
folded=S.fold([tab(2,{siteGroup:'g',accountId:'a'}),tab(3,{siteGroup:'g',accountId:'b'})],99);assert.equal(ids(folded.reps),'2','the first member represents an inactive group');
// reorder: a group moves as a block, never splits, and lands beside the target.
const row=()=>[tab(1),tab(2,{siteGroup:'g',accountId:'a'}),tab(3,{siteGroup:'g',accountId:'b'}),tab(4),tab(5)];
let order=row();assert.equal(ids(S.reorder(order,2,5,true)),'1,4,5,2,3','dragging a member moves the whole group');
assert.equal(ids(S.reorder(row(),3,1,false)),'2,3,1,4,5');
assert.equal(ids(S.reorder(row(),1,2,false)),'1,2,3,4,5','dropping before a group lands before it');
assert.equal(ids(S.reorder(row(),1,3,true)),'2,3,1,4,5','dropping after a group lands after all of it');
assert.equal(S.reorder(row(),2,3,true),null,'dropping a group on itself changes nothing');
assert.equal(S.reorder(row(),2,2,true),null);
assert.equal(S.reorder([tab(1,{pinned:true}),tab(2)],1,2),null,'pinned and normal tabs stay apart');
order=row();const kept=S.reorder(order,2,5,true);assert(kept.every(t=>order.includes(t)),'tab objects are kept, not copied');
assert.equal(ids(S.reorder([tab(1,{groupId:'x'}),tab(2,{groupId:'x'}),tab(3,{siteGroup:'g',accountId:'a'}),tab(4,{siteGroup:'g',accountId:'b'})],3,1,false)),'3,4,1,2','a group dropped before a tab group sits outside it');
// The strip counts a group as one ordinary item: it is not wider than a plain tab.
const folded3=S.fold([tab(1),tab(2,{siteGroup:'g',accountId:'a'}),tab(3,{siteGroup:'g',accountId:'b'}),tab(4)],1);
assert.equal(strip.layout(folded3.reps,700).tabWidth,strip.layout([tab(1),tab(2),tab(3)],700).tabWidth,'a group takes the same room as one plain tab');
// Wiring.
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),app=appSource(),css=read('ui/experience-v2.css'),html=read('ui/index.html'),i18n=require('../ui/i18n.js');
assert(main.includes('function notify(p) {')&&main.includes('if(!p.restoring)p.tabs=SITES.arrange(p.tabs);\n  arrangeGroups(p);'),'site groups are kept valid before tab groups are arranged');
assert(/function addAccountToTab\(p,tabId,key\)\{\s*if\(p\.private\)return false;/.test(main)&&main.includes('const plan=SITES.plan(p.tabs,tab,accountId||\'main\');')&&main.includes('if(!plan.ok)return false;'),'adding an account is refused in private windows and over the limit');
assert(main.includes("(accountId!==null&&!ACC.find(store.accounts,accountId))"),'only an existing account can be added');
assert(main.includes("handle('close-site-group'")&&preload.includes("'close-site-group'")&&main.includes("handle('account-menu'")&&!main.includes("handle('group-account-add'"),'IPC for the account menu and closing a group (no dead add/detach channels)');
assert(main.includes('(source?.siteGroup||target?.siteGroup)?SITES.reorder('),'dragging routes through the site-group reorder');
assert(main.includes('siteGroup:t.siteGroup||null'),'the state carries the site group');
assert(html.indexOf('tab-sites.js')>0&&html.indexOf('tab-sites.js')<html.indexOf('src="app.js"'),'the grouping rules load before the app');
assert(read('scripts/build-web-preview.js').includes("'tab-sites.js'"),'the web preview ships the grouping rules');
assert(app.includes('window.KINAN_TAB_SITES.fold(splitPair?browser.tabs.filter(t=>!splitPair.includes(t)):browser.tabs,browser.activeId)')&&app.includes('data-activate-member')&&app.includes('data-add-account')&&!app.includes('data-close-group')&&app.includes('tab.accountId,tab.siteGroup'),'strip draws groups and repaints on changes');
assert(app.includes("api.accountMenu('add-account'")&&app.includes("api.accountMenu('group-item'")&&app.includes('api.closeSiteGroup('),'strip actions');
assert(app.includes("if(e.target.closest('[data-activate-member],[data-add-account],[data-close-member],[data-detach-member],[data-end-split]'))return;"),'keyboard activation on an icon is its own click');
for(const rule of ['.tabstrip .tab.site-group{','.site-acc-bar{','@container (max-width:136px)','@container (max-width:176px)'])assert(css.includes(rule),'CSS '+rule);
assert(!app.includes('siteExtra')&&!css.includes('--site-extra')&&!read('ui/tab-strip.js').includes('siteExtra'),'a group is never wider than a tab');
assert(app.includes('data-sites="')&&css.includes('container-type:inline-size'),'the site name hides by the room the item has');
assert(main.includes('siteName:t.siteGroup?t.siteName||')&&main.includes('rememberSiteFavicon(p,t);')&&main.includes("parsed.hostname.replace(/^www\\./,'')"),'a group carries its site name and icon, fixed when it is made');
assert(app.includes('faviconOf({favicon:siteMeta.siteFavicon})')&&app.includes("(site?siteTitle:title)")&&app.includes('tab.siteName,tab.siteFavicon'),'the strip shows the fixed site icon and name, whatever the pages');
assert(app.includes("KinanIcons.svg('user-plus')")&&!/siteAccountAdd'\)\)\+'">'\+KinanIcons\.svg\('plus'\)/.test(app)&&read('ui/kinan-icons.js').includes('"user-plus"'),'the account buttons use a person-with-plus icon, not the plain plus of a new tab');
assert(/\.site-acc-add\{[^}]*color:var\(--accent-text\)/.test(css)&&css.includes('#accountAdd{color:var(--accent-text)}'),'the account buttons are coloured');
assert(!app.includes('tab-add-account')&&!css.includes('tab-add-account'),'ordinary tabs carry no account button');
assert(read('ui/index.html').includes('id="accountAdd"')&&app.includes("$('accountAdd').onclick=")&&app.includes("accountButton.hidden=!(web&&!browser.private&&tab&&!tab.pinned&&size<window.KINAN_TAB_SITES.MAX)"),'one account button in the address bar, for the current web tab only');
assert(app.includes("sub('siteAccountAdd',free.length?free.map(accRow).join('')")&&app.includes("action.startsWith('add-account|')){if(!await api.accountAddToTab(id,action.slice(12)))")&&app.includes('const canAddAccount=!browser.private&&!tab.pinned&&validURL(tab.url)'),'the tab right-click menu lists the free accounts in a submenu beside it');
assert(app.includes('class="site-favicon"')&&app.includes('loading="eager"')&&app.includes(".tab-favicon,.site-favicon'"),'group icons load at once (lazy images never start inside the item) and fall back to the globe');
for(const key of ['siteGroupLabel','siteAccountAdd','accountMenuAddTo','accountMenuAllUsed','accountMenuLimit','accountCloseOne','accountDetach'])for(const lang of ['ar','en'])assert(i18n.translations[lang][key],'missing '+lang+'.'+key);
assert(!/[A-Za-z]/.test(i18n.translations.ar.accountMenuAllUsed+i18n.translations.ar.accountDetach+i18n.translations.ar.siteAccountAdd),'Arabic text has no Latin letters');
console.log('PASS site groups: arrange/dissolve rules, limits, fold, block reorder, strip width, wiring and text.');
