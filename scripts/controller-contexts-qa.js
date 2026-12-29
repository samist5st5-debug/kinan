'use strict';
// Controller contexts (electron/controller-contexts.js): the tabs and window controllers are built from three
// small contexts (session / ui / services) whose names are fixed by a contract. Checks the contracts match what the
// controllers read, that a context with a missing/extra name or a read outside the contract throws, and that the
// tabs controller runs on plain fakes without Electron. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {CONTRACTS,controllerContext,openContext}=require('../electron/controller-contexts.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..','electron',f),'utf8').replace(/\r\n/g,'\n');
const fake=controller=>Object.fromEntries(Object.entries(CONTRACTS[controller]).map(([part,keys])=>[part,Object.fromEntries(keys.map(k=>[k,()=>{}]))]));
for(const [controller,file,fn] of [['tabs','tabs-controller.js','createTabsController'],['window','window-controller.js','createWindowController']]){
 const src=read(file),m=src.match(new RegExp('function '+fn+'\\(context\\)\\{\\n const \\{([^}]*)\\}=openContext\\(\''+controller+'\',context\\);'));
 assert(m,file+' reads its names from its context only');
 assert.deepEqual(m[1].split(',').sort(),Object.values(CONTRACTS[controller]).flat().sort(),file+': contract and controller list the same names');
 assert(!/require\(['"]electron['"]\)/.test(src)&&!/require\(['"]\.\/main(\.js)?['"]\)/.test(src),file+' does not require Electron or main');
 const parts=Object.values(CONTRACTS[controller]).flat();assert.equal(new Set(parts).size,parts.length,controller+': each name in one context');
 // Contract enforcement.
 const missing=fake(controller);delete missing.ui[CONTRACTS[controller].ui[0]];
 assert.throws(()=>controllerContext(controller,missing),/missing/,'a missing name is refused');
 const extra=fake(controller);extra.services.persist=()=>{};
 assert.throws(()=>controllerContext(controller,extra),/services\.persist is not in the contract/,'an extra name is refused');
 assert.throws(()=>controllerContext(controller,{...fake(controller),other:{}}),/unknown context other/);
 const ctx=controllerContext(controller,fake(controller));
 assert.throws(()=>ctx.session.persist,/is not in its contract/,'reading outside the contract throws');
 assert.throws(()=>{ctx.ui.notify=null},/read-only/);
 assert.throws(()=>openContext(controller,{session:{},ui:{},services:{}}),/needs a context/,'a hand-made object is not a context');
 assert.equal(typeof openContext(controller,ctx).getStore,'function');
}
// main.js builds both controllers through controllerContext.
const main=read('main.js');
assert(main.includes("createTabsController(controllerContext('tabs',{")&&main.includes("createWindowController(controllerContext('window',{"),'main builds the controllers from contexts');
// The tabs controller runs without Electron: a restored background tab stays asleep, a home tab opens, closing works.
{
 const {createTabsController}=require('../electron/tabs-controller.js'),parts=fake('tabs'),shown=[];
 let store={accounts:[]};
 Object.assign(parts.session,{getStore:()=>store,HOME:'kinan://home',BOOKMARKS:'kinan://bookmarks',SETTINGS:'kinan://settings',parseTarget:u=>u==='bad target'?null:u,localPage:u=>u.startsWith('kinan://'),safeWebURL:u=>/^https?:/.test(u),pageOwners:new Map()});
 Object.assign(parts.ui,{nativeText:k=>k,showTab:p=>shown.push(p.activeId),WebContentsView:function(){throw Error('no page view should be built')}});
 const tabs=createTabsController(controllerContext('tabs',parts));
 const p={private:false,tabs:[],groups:[],closedTabs:[],activeId:null,seq:0,win:{isDestroyed:()=>false}};
 const home=tabs.newTab(p,'kinan://home');
 assert.equal(tabs.navigate(p,home,'kinan://home'),true,'accepted Home navigation is reported to the shell');
 assert.equal(tabs.navigate(p,home,'bad target'),false,'invalid navigation is reported as rejected');
 assert.equal(tabs.navigate(p,-1,'https://example.com'),false,'missing tab is reported as rejected');
 const asleep=tabs.newTab(p,'https://example.com/a',false,null,{asleep:{title:'Example'},background:true});
 assert.equal(p.tabs.length,2);assert.equal(p.activeId,home,'a background tab does not take focus');
 assert(p.tabs[1].sleeping&&p.tabs[1].title==='Example'&&!p.tabs[1].view,'a restored tab stays asleep with its title');
 assert.deepEqual(shown,[home,home,home]);
 assert.equal(typeof tabs.closeTab,'function');
 assert.equal(asleep,2);
 // Closing the shown account of a site tile shows another account of that site: the next one, else the previous.
 const shownAfter=(sites,close,active=close)=>{
  p.tabs=sites.split('').map((site,i)=>({id:i+1,url:'kinan://home',siteGroup:site==='-'?null:site}));p.activeId=active;
  tabs.closeTab(p,close);return p.activeId;
 };
 assert.equal(shownAfter('ss-',1),2,'first account: the next one');
 assert.equal(shownAfter('ss-',2),1,'last account before another site: the previous one');
 assert.equal(shownAfter('sss-',1),2,'first of three');
 assert.equal(shownAfter('sss-',2),3,'middle of three: the next one');
 assert.equal(shownAfter('-sss-',4),3,'last of three: the previous one');
 assert.equal(shownAfter('--s',2),3,'a plain tab: the next tab');
 assert.equal(shownAfter('ss-',2,3),3,'closing a hidden tab keeps the shown one');
 assert.equal(shownAfter('aabb',2),1,'two sites side by side: the same site, not the neighbouring one');
}
// The same reader chip can be delivered by both Chromium entry points; ask only once per interval.
{
 const text=read('tabs-controller.js');
 const start=text.indexOf('    // The «أبرز الجمل» chip'),end=text.indexOf('    wc.setWindowOpenHandler',start);
 assert(start>=0&&end>start,'exercise the shared reader-chip callback');
 let stamp=0;const requests=[],t={id:2,reader:true},wc={};
 const p={win:{isDestroyed:()=>false,webContents:{send:(...args)=>requests.push(args)}}};
 const ask=new Function('p','t','wc','ownsPage','performance',text.slice(start,end)+'\nreturn askReaderSummary;')(p,t,wc,()=>true,{now:()=>stamp});
 ask();ask();
 assert.equal(requests.length,1,'one request despite a duplicate delivery');
 stamp+=1000;ask();
 assert.equal(requests.length,2,'a new request after the cooldown is forwarded');
}
console.log('PASS controller contexts: tabs (44 names) and window (35 names) read only their session/ui/services contracts; missing, extra and outside names refused; tabs controller runs on fakes without Electron.');


// Test the Save page action without a desktop dialog or personal files.
(async()=>{
 const {createTabsController}=require('../electron/tabs-controller.js'),parts=fake('tabs');
 const folder=path.join('fixture','test-profile'),file=path.join(folder,'page.html');
 let selection={filePath:file},pickerError,writeError;const calls=[],warnings=[];
 Object.assign(parts.ui,{nativeText:k=>k});
 for(const [key,value] of Object.entries({app:{getPath:()=>folder},dialog:{showSaveDialog:async()=>{if(pickerError)throw pickerError;return selection}}})){
  const part=Object.keys(CONTRACTS.tabs).find(group=>CONTRACTS.tabs[group].includes(key));
  parts[part][key]=value;
 }
 const tabs=createTabsController(controllerContext('tabs',parts));
 const wc={isDestroyed:()=>false,getURL:()=> 'https://example.test/page',savePage:async(...args)=>{calls.push(args);if(writeError)throw writeError;}};
 const p={win:{},tabs:[{id:1,title:'Example',url:wc.getURL(),view:{webContents:wc}}]};
 const before=console.warn;
 try{
  console.warn=(...args)=>warnings.push(args.join(' '));
  assert.deepEqual(await tabs.saveWebsitePage(p,1),{status:'saved'});
  assert.deepEqual(calls,[[file,'HTMLComplete']]);
  selection={canceled:true};
  assert.deepEqual(await tabs.saveWebsitePage(p,1),{status:'cancelled'});
  assert.equal(calls.length,1);
  selection={filePath:file};
  writeError=Object.assign(Error('Could not write '+file),{code:'EACCES'});
  assert.deepEqual(await tabs.saveWebsitePage(p,1),{status:'failed'});
  pickerError=Error('Could not open Save dialog for '+folder);
  assert.deepEqual(await tabs.saveWebsitePage(p,1),{status:'failed'});
  assert.equal(calls.length,2,'a failed picker does not write a file');
  assert.deepEqual(warnings,['Saving website failed: EACCES','Saving website failed: UNKNOWN']);
 }finally{console.warn=before}
 console.log('PASS Save page: success, cancel and safe picker/write failure handling.');
})().catch(error=>{console.error(error);process.exitCode=1});
