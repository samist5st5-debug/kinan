'use strict';
// A site tab with several accounts opens in place (strip, vertical list and icon rail) instead of the old hover card.
// Node checks: detaching an account (channel, policy, stale site name and icon), the command bar command, and the wiring.
// The geometry is checked live by scripts/account-expand-runtime.js (npm run check:account-expand).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {appSource}=require('./ui-source.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const SITES=require('../ui/tab-sites.js'),I18N=require('../ui/i18n.js');
const {createLinkRouting}=require('../electron/link-routing.js');
const {registerAccountTabsIpc}=require('../electron/account-tabs-ipc.js');
const {POLICY}=require('../electron/channel-policy.js');
const ACC=require('../electron/accounts.js');

// ---------- Detaching leaves a plain tab: no site name, origin or icon stays behind ----------
{
 const store={accounts:[{id:'aaaaaaaaaaa1',name:'Work',color:ACC.COLORS[0]}]};
 let nextId=10;const p={private:false,activeId:1,tabs:[]};
 const routing=createLinkRouting({getStore:()=>store,accountSession:()=>null,attachView:()=>{},closeTab:()=>{},notify:w=>{w.tabs=SITES.arrange(w.tabs)},pageOwners:new Map(),persistSoon:()=>{},releasePage:()=>{},showTab:()=>{},
  safeWebURL:u=>/^https?:/.test(u||''),newTab:(w,url,pin,accountId)=>{const t={id:++nextId,url,accountId:accountId||null};w.tabs.push(t);return t.id}});
 const meta={siteName:'old.example',siteOrigin:'https://old.example',siteFavicon:'https://old.example/i.png'};
 p.tabs=[{id:1,url:'https://old.example/a',siteGroup:'g',...meta},{id:2,url:'https://old.example/b',accountId:'aaaaaaaaaaa1',siteGroup:'g',...meta}];
 assert.equal(routing.detachSiteTab(p,1),true);
 const gone=p.tabs.find(t=>t.id===1);
 assert(!gone.siteGroup&&!gone.siteName&&!gone.siteOrigin&&!gone.siteFavicon,'a detached tab keeps no name, origin or icon of the site group');
 // The other member of a dissolved pair (or a group closed down to one) still carries the old fields: a new group must not take them.
 const left=p.tabs.find(t=>t.id===2);left.url='https://new.example/page';left.favicon='https://new.example/n.png';left.accountId=null;
 assert.equal(routing.addAccountToTab(p,2,'aaaaaaaaaaa1'),true);
 assert.deepEqual([left.siteName,left.siteOrigin,left.siteFavicon],['new.example','https://new.example','https://new.example/n.png'],'a new group is named after the page it is made from, not after a group that is gone');
}

// ---------- The account-detach channel ----------
{
 assert.deepEqual(POLICY['account-detach'],{private:'deny',refuse:false,writes:'none'},'policy row');
 const channels={},detached=[];
 registerAccountTabsIpc({handle:(name,fn)=>{channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>({accounts:[]}),searchHome:()=>'',HOME:'kinan://home',addAccountToTab:()=>true,closeSiteGroup:()=>true,closeTab:()=>true,
  detachSiteTab:(w,id)=>{detached.push(id);return true},nativeText:x=>x,newTab:()=>1,popupNativeMenu:async()=>{},safeWebURL:()=>true});
 const p={private:false,tabs:[{id:1,siteGroup:'g'},{id:2}]};
 assert.equal(channels['account-detach'](p,1),true);
 for(const bad of [2,99,'1',null,undefined,{id:1},[1],1.5])assert.equal(channels['account-detach'](p,bad),false,'refused: '+JSON.stringify(bad));
 assert.equal(channels['account-detach']({private:false,tabs:[{id:5,siteGroup:'g'}]},1),false,'a tab of another window is refused');
 assert.equal(channels['account-detach']({...p,private:true},1),false,'a private window is refused');
 assert.deepEqual(detached,[1]);
 assert(read('electron/preload.js').includes("'account-detach'"),'preload method');
 assert(JSON.parse(read('scripts/contracts/private-channels.json'))['account-detach'],'listed in the private contract');
}

// ---------- Closing every account, then Ctrl+Shift+T once per account, rebuilds the site tab ----------
{
 const source=read('electron/tabs-controller.js'),cut=source.slice(source.indexOf('function closeTab('),source.indexOf('function updateGroup('));
 let seq=0,p;
 const newTab=(w,url,pin,accountId)=>{const t={id:++seq,url,accountId:accountId||null};w.tabs.push(t);return t.id};
 const {closeTab,restoreClosedTab}=Function('SNAPSHOTS','releasePage','showTab','newTab','arrangeGroups','HOME',cut+'return{closeTab,restoreClosedTab}')(
  {forget(){}},()=>{},w=>{w.tabs=SITES.arrange(w.tabs)},newTab,()=>{},'kinan://home');
 p={groups:[],closedTabs:[],activeId:2,popupWindow:false,tabs:[]};
 for(const account of [null,'a','b','c'])newTab(p,'https://s.example/'+(account||'main'),false,account);
 for(const t of p.tabs.slice(1))Object.assign(t,{siteGroup:'g',siteName:'s.example'});
 for(const id of [2,3,4])closeTab(p,id);
 for(let i=0;i<3;i++){restoreClosedTab(p);p.tabs=SITES.arrange(p.tabs)}
 assert.deepEqual(SITES.members(p.tabs,'g').map(t=>t.accountId).sort(),['a','b','c'],'every account comes back inside the one site tab');
}

// ---------- Command bar ----------
{
 const C=require('../ui/command-parser.js');
 const ctx={tabs:[{id:1,title:'a',url:'https://a.example'}],activeId:1,catalog:{commands:[],sections:[],toolbar:[],colors:[]},tasks:[],now:Date.now(),windows:[]};
 for(const text of ['افصل الحساب','فصل الحساب','افصل هذا الحساب','detach account','detach this account']){
  const r=C.parse(text,ctx);assert(r.ok&&r.plan.action==='account-detach','the bar detaches the shown account: '+text+' → '+JSON.stringify(r));
 }
 const other=C.parse('افصل الشبكة الخاصة',ctx);assert(other.ok&&other.plan.id==='vpn','"افصل" still turns other things off');
 const commands=read('ui/app-commands.js');
 assert(commands.includes("case'account-detach'")&&commands.includes('api.accountDetach(browser.activeId)')&&commands.includes("'account-detach':["),'the bar previews and runs it through the same channel');
}

// ---------- Wiring ----------
{
 const app=appSource(),html=read('ui/index.html'),css=['ui/experience-v2.css','ui/design-tabs.css','ui/zen-sheet.css'].map(read).join('\n');
 assert(html.includes('src="app-account-tabs.js"')&&read('scripts/build-web-preview.js').includes("'app-account-tabs.js'"),'the new shell script is loaded and previewed');
 for(const dead of ['openAccountSwitch','closeAccountSwitch','showAccountChoices','showAccountPreview','accountSwitchMenu','accountPreview'])assert(!app.includes(dead),'the old hover card is gone: '+dead);
 assert(!css.includes('.account-switch')&&!css.includes('.account-preview')&&!css.includes('.site-acc-tip')&&!app.includes('siteAccTip'),'and so are its styles and the old name tip');
 for(const hook of ['data-close-member','data-detach-member','accounts-open','api.accountDetach('])assert(app.includes(hook),'strip wiring: '+hook);
 assert(app.includes("if(e.target.closest('[data-activate-member],[data-add-account],[data-close-member],[data-detach-member],[data-end-split]'))return;"),'keys on a mini tab, its x and its detach button are their own presses');
 assert(css.includes('.accounts-open')&&css.includes('--mini-tab')&&/data-look-density="compact"\][^{]*\{[^}]*--mini-tab/.test(css)&&/data-look-density="comfortable"\][^{]*\{[^}]*--mini-tab/.test(css),'mini tabs follow the chosen density');
 assert(/border-radius:calc\([^;]*var\(--r-k/.test(css.slice(css.indexOf('/* ---------- A site tab opens in place'))),'mini tabs follow the chosen corners');
 assert(/addEventListener\('auxclick',e=>\{if\(e\.button!==1\|\|e\.target\.closest\('\[data-add-account\],\[data-end-split\]'\)\)return;/.test(app),'a middle click on the add-account button closes nothing');
 for(const key of ['accountDetach','accountCloseOne','siteGroupLabel','commandDetachAccount','commandDoneDetach','commandNoAccountGroup'])for(const lang of ['ar','en'])assert(I18N.translations[lang][key],'missing '+lang+'.'+key);
}
console.log('PASS accounts in the tab: detach channel and policy, no stale site name, command bar command, old card removed, mini tabs follow corners and density.');
