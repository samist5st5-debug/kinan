'use strict';
// Behaviour of the cookie manager and site-data IPC module on its own (moved out of main.js): sites and cookies listed
// without values, exact removal, per-account sessions, unknown accounts refused (never treated as the main session),
// site data cleared with the sign-in store purged and re-saved, private windows refused.
const assert=require('node:assert/strict');
const {registerCookiesIpc}=require('../electron/cookies-ipc.js');
(async()=>{
 const channels={};let store={};
 const cookie=(name,domain,extra={})=>({name,value:'SECRET-'+name,domain,path:'/',secure:true,httpOnly:false,session:false,expirationDate:4102444800,...extra});
 const makeSession=cookies=>{const s={cookies:{list:cookies,removed:[],async get(){return s.cookies.list.slice()},async remove(url,name){s.cookies.removed.push(url+'|'+name);s.cookies.list=s.cookies.list.filter(c=>!(c.name===name&&url.includes(c.domain.replace(/^\./,''))))}},cleared:[],async clearStorageData(options){s.cleared.push(options)},async clearCache(){}};return s};
 const main=makeSession([cookie('a','.example.com'),cookie('b','example.com'),cookie('c','other.org')]);
 const work=makeSession([cookie('w','.work.example')]);
 const accountSessions={work},logs=[];
 const login=name=>({purge(){logs.push(name+':purge')},async checkpoint(){logs.push(name+':checkpoint')}});
 const accountLogins=new Map([['work',login('work')]]);let mainLogin=login('main');
 registerCookiesIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,persist:()=>{return true},accountSession:id=>accountSessions[id]||null,accountLogins,getLoginSessions:()=>mainLogin,safeWebURL:url=>/^https?:\/\//.test(url)});
 const expected=['cookies-sites','cookies-for-site','cookie-remove','cookies-remove-site','clear-site-data','clear-all-site-data'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the same six channels as before the move');
 const normal={private:false,networkSession:main},priv={private:true,networkSession:main};
 // Listing: grouped by site, values never exposed, private window sees nothing.
 const sites=await channels['cookies-sites'](normal);assert(sites.some(s=>s.site==='example.com'&&s.count>=2),'cookies are grouped by site: '+JSON.stringify(sites));assert(!JSON.stringify(sites).includes('SECRET'),'no value in the site list');
 assert.deepEqual(await channels['cookies-sites'](priv),[]);
 const forSite=await channels['cookies-for-site'](normal,'example.com');assert.equal(forSite.length,2);assert(!JSON.stringify(forSite).includes('SECRET'),'no value in the cookie list');assert.deepEqual(await channels['cookies-for-site'](normal,'not a site!'),[]);assert.deepEqual(await channels['cookies-for-site'](priv,'example.com'),[]);
 // An account's own session; an unknown account is refused, never answered from the main session.
 assert.deepEqual((await channels['cookies-sites'](normal,'work')).map(s=>s.site),['work.example']);
 assert.deepEqual(await channels['cookies-sites'](normal,'ghost'),[],'an unknown account shows nothing');assert.equal(await channels['cookie-remove'](normal,{name:'a',domain:'.example.com',path:'/'},'ghost'),false);
 // Exact removal: only a cookie that exists, by name, domain and path.
 assert.equal(await channels['cookie-remove'](priv,{name:'a',domain:'.example.com',path:'/'}),false);assert.equal(await channels['cookie-remove'](normal,null),false);
 assert.equal(await channels['cookie-remove'](normal,{name:'nope',domain:'.example.com',path:'/'}),false,'a cookie that does not exist is not removed');
 assert.equal(await channels['cookie-remove'](normal,{name:'a',domain:'.example.com',path:'/'}),true);assert.equal(main.cookies.removed.length,1);assert(!main.cookies.list.some(c=>c.name==='a'));
 {
  const remove=main.cookies.remove,warn=console.warn,logs=[];
  try{
   console.warn=(...parts)=>logs.push(parts.join(' '));
   main.cookies.remove=async()=>{throw Object.assign(Error('SECRET7'),{code:'EACCES'})};
   assert.equal(await channels['cookies-remove-site'](normal,'example.com'),false);
  }finally{main.cookies.remove=remove;console.warn=warn}
  assert.deepEqual(logs,['Cookie not removed: EACCES']);
 }
 assert.equal(await channels['cookies-remove-site'](normal,'example.com'),true);assert(!main.cookies.list.some(c=>c.domain.includes('example.com')),'every cookie of the site went');assert(main.cookies.list.some(c=>c.name==='c'),'other sites are untouched');
 assert.equal(await channels['cookies-remove-site'](priv,'other.org'),false);assert.equal(await channels['cookies-remove-site'](normal,'!!'),false);
 // Site data: only a safe origin, only known storage kinds, the right sign-in store purged and re-saved.
 assert.equal(await channels['clear-site-data'](priv,'https://other.org'),false);assert.equal(await channels['clear-site-data'](normal,'javascript:1'),false);assert.equal(await channels['clear-site-data'](normal,'https://other.org','x','ghost'),false);
 logs.length=0;assert.equal(await channels['clear-site-data'](normal,'https://other.org/page',['cookies','localstorage','evil']),true);
 assert.deepEqual(main.cleared.at(-1),{origin:'https://other.org',storages:['cookies','localstorage']},'unknown kinds are dropped and only the origin is used');assert.deepEqual(logs,['main:purge','main:checkpoint'],'the sign-in store is purged for cookies, then saved again');
 logs.length=0;await channels['clear-site-data'](normal,'https://other.org',['localstorage']);assert.deepEqual(logs,['main:checkpoint'],'no purge when cookies are not cleared');
 logs.length=0;assert.equal(await channels['clear-site-data'](normal,'https://work.example',undefined,'work'),true);assert.deepEqual(work.cleared.at(-1).storages,['cookies','localstorage','indexdb','serviceworkers','cachestorage'],'the default kinds');assert.deepEqual(logs,['work:purge','work:checkpoint'],'an account clears its own sign-in store');
 // All site data: KINAN's own page storage is backed up first and restored after, even if clearing fails.
 const page=new Map([['kinan-home-v1','HOME'],['kinan-language-v1','ar'],['other','x']]);
 const exec=code=>{if(code.includes('localStorage.getItem')){const out={};for(const k of ['kinan-home-v1','kinan-wallpaper-v1','kinan-language-v1'])if(page.has(k))out[k]=page.get(k);return Promise.resolve(out)}const saved=JSON.parse(code.match(/const saved=(\{.*?\});/s)[1]);for(const [k,v] of Object.entries(saved))page.set(k,v);return Promise.resolve()};
 const everything={private:false,win:{isDestroyed:()=>false,webContents:{executeJavaScript:exec}},networkSession:{async clearStorageData(){page.clear()},async clearCache(){}}};
 assert.equal(await channels['clear-all-site-data'](priv),false);
 logs.length=0;assert.equal(await channels['clear-all-site-data'](everything),true);assert.deepEqual(logs,['main:purge'],'the main sign-in store is purged when all site data goes');assert.equal(page.get('kinan-home-v1'),'HOME','KINAN\'s own data is restored');assert(!page.has('other'),'the rest is gone');assert.equal(store.uiStorageRecovery['kinan-home-v1'],'HOME','and backed up in the profile first');
 everything.networkSession.clearCache=async()=>{throw Error('cache')};page.set('kinan-home-v1','HOME2');await assert.rejects(channels['clear-all-site-data'](everything),/cache/);assert.equal(page.get('kinan-home-v1'),'HOME2','restored even when clearing fails');
 // "All site data" covers every saved site account too, with or without a session prepared in this run.
 const ids=['aaaaaaaaaaaa','bbbbbbbbbbbb'];store.accounts=ids.map((id,i)=>({id,name:'n'+i}));
 for(const id of ids){const s=accountSessions[id]=makeSession([]);s.caches=0;s.clearCache=async()=>{s.caches++};accountLogins.set(id,login(id))}
 everything.networkSession.clearCache=async()=>{};
 logs.length=0;assert.equal(await channels['clear-all-site-data'](everything),true);
 for(const id of ids){
  assert.deepEqual(accountSessions[id].cleared.at(-1)?.storages,['cookies','localstorage','indexdb','websql','serviceworkers','cachestorage','shadercache','filesystem'],'the site data of account '+id+' goes');
  assert.equal(accountSessions[id].caches,1,'and its cache');assert(logs.includes(id+':purge'),'and its saved sign-ins');
 }
 mainLogin=null;assert.equal(await channels['clear-site-data'](normal,'https://other.org',['cookies']),true,'works before the main sign-in store exists');
 console.log('PASS cookies IPC module: six channels as before, grouped listing without values, exact removal, per-account sessions with unknown accounts refused, site data kinds filtered with the right sign-in store purged and saved, all-site clear backs up and restores KINAN data, private windows refused.');
})().catch(error=>{console.error(error);process.exitCode=1});
