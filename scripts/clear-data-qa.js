'use strict';
const {appSource}=require('./ui-source.js');
// Clear browsing data by time range: history, downloads list and site permissions by their times; cookies
// and cache only for all time (never more than asked); private windows refused. Runs the real handler.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const B=require('../electron/browsing-data.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const H=3600000,now=Date.now();
assert.equal(B.cutoff('all',now),0);assert.equal(B.cutoff('hour',now),now-H);assert.equal(B.cutoff('month',now),now-28*24*H);
assert.equal(B.plan({range:'year',types:['history']}),null,'unknown range');
assert.deepEqual(B.plan({range:'day',types:['history','cookies','cache','bogus','history']}),{range:'day',types:['history'],skipped:['cookies','cache']},'cookies / cache never for a part of time');
assert.deepEqual(B.plan({range:'all',types:['cookies','cache']}).types,['cookies','cache']);
const list=[{u:'a',at:now-10},{u:'b',at:now-2*H},{u:'c',at:now-8*24*H},{u:'old'}];
assert.deepEqual(B.keepOlder(list,B.cutoff('hour',now)).map(x=>x.u),['b','c','old'],'last hour cleared; a record with no time stays');
assert.deepEqual(B.keepOlder(list,B.cutoff('week',now)).map(x=>x.u),['c','old']);
assert.deepEqual(B.keepOlder(list,0),[]);
const perms={'https://a.test':{geolocation:'allow',notifications:'block'},'https://b.test':{media:'allow'}};
const times={'https://a.test':{geolocation:now-60}};
assert.deepEqual(B.clearPermissions(perms,times,B.cutoff('hour',now)),{permissions:{'https://a.test':{notifications:'block'},'https://b.test':{media:'allow'}},times:{}},'only choices made in the range; older ones (no time) kept');
assert.deepEqual(B.clearPermissions(perms,times,0),{permissions:{},times:{}});

// Extra site accounts keep their cookies and saved sign-ins in sessions of their own: "clear cookies" covers every saved account,
// including one with no session prepared yet, both by hand and on exit (also when the last window is already closed).
async function accountCookies(){
 const ACC=require('../electron/accounts.js'),log=[];
 const fakeSession=name=>({clearCache:async()=>log.push(name+':cache'),clearStorageData:async o=>log.push(name+':'+o.storages)});
 const fakeLogins=name=>({purge:()=>log.push(name+':purge'),checkpoint:async()=>log.push(name+':checkpoint')});
 const ids=['aaaaaaaaaaaa','bbbbbbbbbbbb'],main_=fakeSession('main');
 const accountSessions=new Map(),accountLogins=new Map();
 const accountSession=id=>{if(!accountSessions.has(id)){accountSessions.set(id,fakeSession(id));accountLogins.set(id,fakeLogins(id))}return accountSessions.get(id)};
 accountSession(ids[0]); // the second account has had no tab in this run
 const world=vm.createContext({ACC,BROWSING_DATA:B,store:{accounts:ids.map((id,i)=>({id,name:'n'+i})),history:[],downloads:[],clearOnExit:{cookies:true}},accountSessions,accountLogins,accountSession,loginSessions:fakeLogins('main'),session:{defaultSession:main_},console});
 vm.runInContext(main.slice(a,b),world);
 const covered=how=>{for(const name of ['main',...ids]){
  const at=step=>log.indexOf(name+':'+step);
  assert(at('cookies')>=0,how+': cookies of '+name+' cleared');
  assert(at('purge')>=0&&at('purge')<at('cookies')&&at('checkpoint')>at('cookies'),how+': saved sign-ins of '+name+' dropped, then saved again');
 }};
 await world.clearCookiesFor({private:false,networkSession:main_});covered('by hand');
 log.length=0;await world.clearCookiesFor({private:true,networkSession:fakeSession('private')});
 assert.deepEqual(log,['private:cookies'],'a private window clears only its own cookies');
 // On exit: closing the last window removes it from the window list before before-quit runs.
 const from=main.indexOf('    const exitTypes='),to=main.indexOf("    if(services.has('kinan.vpn'))",from);assert(from>0&&to>from);
 log.length=0;world.lifecycle={relaunching:false,exitClearing:null};world.profiles=new Map();
 vm.runInContext('{'+main.slice(from,to)+'}',world);await world.lifecycle.exitClearing;covered('on exit');
 log.length=0;world.lifecycle={relaunching:true,exitClearing:null};
 vm.runInContext('{'+main.slice(from,to)+'}',world);assert.equal(world.lifecycle.exitClearing,null,'an update restart keeps everything');assert.equal(log.length,0);
}
// Real handler.
const main=read('electron/main.js'),handlers={},calls=[];
const store={history:[...list],downloads:[{id:1,at:now-5},{id:2,at:now-3*24*H}],sitePermissions:JSON.parse(JSON.stringify(perms)),sitePermissionTimes:JSON.parse(JSON.stringify(times))};
const ses={clearCache:async()=>calls.push('cache'),clearStorageData:async o=>calls.push('storage:'+o.storages)};
const ctx=vm.createContext({ACC:require('../electron/accounts.js'),BROWSING_DATA:B,store,persist:()=>{calls.push('persist');return true},notify:()=>{},profiles:new Map(),accountSessions:new Map(),loginSessions:{purge:()=>calls.push('purge'),checkpoint:async()=>{}},handle:(n,f)=>handlers[n]=require('./contracts/enforced.js')(n,f)});
const a=main.indexOf('async function clearCacheFor('),cookieStart=main.indexOf('async function clearCookiesFor(',a),b=main.indexOf('}\n',main.indexOf('return true',cookieStart))+2;assert(a>0&&b>a);
vm.runInContext(main.slice(a,b),ctx);
require('../electron/browsing-data-ipc.js').registerBrowsingDataIpc({handle:ctx.handle,getStore:()=>store,clearCacheFor:ctx.clearCacheFor,clearCookiesFor:ctx.clearCookiesFor,notify:ctx.notify,persist:ctx.persist,profiles:ctx.profiles});
const P={private:false,networkSession:ses},plain=x=>JSON.parse(JSON.stringify(x));
(async()=>{
 await accountCookies();
 assert.deepEqual(plain(await handlers['clear-browsing-data']({private:true,networkSession:ses},{range:'all',types:['history']})),{ok:false,error:'private'});
 assert.deepEqual(plain(await handlers['clear-browsing-data'](P,{range:'day',types:['cookies']})),{ok:false,error:'nothing'},'cookies for a day: nothing done');
 assert.equal(calls.length,0);
 const r=await handlers['clear-browsing-data'](P,{range:'day',types:['history','downloads','permissions','cookies','cache']});
 assert.deepEqual(plain([r.ok,r.cleared,r.skipped]),[true,['history','downloads','permissions'],['cookies','cache']]);
 assert.deepEqual(plain(store.history.map(x=>x.u)),['c','old']);assert.deepEqual(plain(store.downloads.map(x=>x.id)),[2]);
 assert.equal(store.sitePermissions['https://a.test'].geolocation,undefined);assert.equal(store.sitePermissions['https://a.test'].notifications,'block');
 assert(!calls.includes('cache')&&!calls.some(c=>c.startsWith('storage')),'no cookie or cache clearing for a part of time');
 const all=await handlers['clear-browsing-data'](P,{range:'all',types:['cookies','cache']});
 assert(all.ok&&calls.includes('cache')&&calls.includes('storage:cookies')&&calls.includes('purge'),'all time clears cookies (and saved sign-ins) and cache, like before');
 // Wiring.
 const app=appSource(),preload=read('electron/preload.js');
 assert(preload.includes("'clear-browsing-data'"));
 assert(app.includes("if(action==='clear-history'||action==='clear-cache'||action==='clear-cookies'||action==='clear-all')return clearDataDialog(action.slice(6));"),'menu and settings open the dialog');
 assert(app.includes("box.disabled=only&&!allTime;if(box.disabled)box.checked=false;"),'cookies / cache offered only with All time');
 assert(app.includes("CLEAR_RANGES=['quarter','hour','day','week','month','all']")&&app.includes('data-cd-range')&&app.includes('data-cd-tab="exit"'),'the dialog has time-range chips and a clear-on-exit tab');
 assert(app.includes("api.clearOnExitSet(settings)")&&app.includes("api.clearOnExitGet()"),'clear on exit is loaded and saved through its channels');
 assert(main.includes("BROWSING_DATA.exitTypes(store.clearOnExit)")&&main.includes("BROWSING_DATA.clearStore(store,exitTypes,0)"),'closing KINAN clears what was ticked, for all time');
 assert.equal(B.cutoff('quarter',now),now-900000);
 assert((main+require('./ipc-modules-source.js')).includes("if(value==='default')delete s.sitePermissionTimes[origin][permission];else s.sitePermissionTimes[origin][permission]=Date.now();"),'permission choices carry their time');
 // Layout: the form takes the width of its side panel. A minimum width wider than it clipped the left edge in Arabic.
 const formCss=[...read('ui/experience-v2.css').matchAll(/\.clear-data-form\{([^}]*)\}/g)].map(m=>m[1]);
 assert(formCss.length&&formCss.every(rule=>/(^|;)min-width:0(;|$)/.test(rule)),'the clear-data form never forces a width wider than its dialog');
 console.log('OK clear browsing data: last 15 minutes/hour/day/week/4 weeks/all, clear on exit for history, downloads, permissions; cookies and cache all time only.');
})().catch(e=>{console.error(e);process.exit(1)});
