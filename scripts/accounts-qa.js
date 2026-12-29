'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ACC=require('../electron/accounts.js');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8').replace(/\r\n/g,'\n');
const ID1='0123456789ab',ID2='ba9876543210';
// Creating: names are cleaned, unique (any case) and limited; colors are handed out unused-first.
let r=ACC.createAccount([],'  عمل   مهم ',{id:ID1,now:5});
assert(r.ok&&r.account.name==='عمل مهم'&&r.account.color==='teal'&&r.account.createdAt===5,'first account');
let list=r.list;
r=ACC.createAccount(list,'Personal',{id:ID2});assert(r.ok&&r.account.color==='purple','next unused color');list=r.list;
assert.equal(ACC.createAccount(list,'personal',{id:'aaaaaaaaaaaa'}).error,'duplicate','names are unique ignoring case');
assert.equal(ACC.createAccount(list,'   ').error,'name','a blank name is refused');
assert.equal(ACC.createAccount(list,'<b>').ok,true,'markup characters are stripped, not stored');
assert.equal(ACC.cleanName('<b>x</b>'),'bx/b','angle brackets removed');
assert.equal(ACC.cleanName('a'.repeat(80)).length,ACC.NAME_MAX,'names are capped');
assert.equal(ACC.createAccount(list,'x',{id:ID1}).error,'id','ids are unique');
assert.equal(ACC.createAccount(list,'y',{color:'teal',id:'cccccccccccc'}).account.color,'teal','an explicit valid color is honored');
assert.equal(ACC.createAccount(list,'z',{color:'neon',id:'dddddddddddd'}).account.color,'coral','an invalid color falls back to the next unused one');
let many=[];for(let i=0;i<ACC.MAX_ACCOUNTS;i++){const made=ACC.createAccount(many,'a'+i,{id:i.toString(16).padStart(12,'0')});assert(made.ok);many=made.list}
assert.equal(ACC.createAccount(many,'one more',{id:'eeeeeeeeeeee'}).error,'limit','the number of accounts is limited');
// Renaming, recoloring, removing.
assert.equal(ACC.renameAccount(list,ID1,'Personal').error,'duplicate');
assert.equal(ACC.renameAccount(list,ID1,'عمل مهم').ok,true,'keeping the same name is fine');
assert.equal(ACC.renameAccount(list,'ffffffffffff','x').error,'missing');
assert.equal(ACC.renameAccount(list,ID1,'  ').error,'name');
assert.equal(ACC.renameAccount(list,ID1,'Team').list.find(x=>x.id===ID1).name,'Team');
assert.equal(ACC.recolorAccount(list,ID1,'red').list[0].color,'red');
assert.equal(ACC.recolorAccount(list,ID1,'#fff').error,'color');
assert.equal(ACC.removeAccount(list,ID1).list.length,1);
assert.equal(ACC.removeAccount(list,'ffffffffffff').error,'missing');
// Stored data is untrusted.
const dirty=ACC.normalizeAccounts([null,7,{id:'../etc',name:'x'},{id:ID1,name:'  A '},{id:ID1,name:'dup id'},{id:ID2,name:'a'},{id:'111111111111',name:'ok',color:'bad'},{id:'222222222222',name:''},'str']);
assert.deepEqual(dirty.map(x=>x.name),['A','ok'],'only well formed, unique entries survive');
assert.equal(dirty[1].color,ACC.COLORS[1],'a bad color is replaced');
assert.deepEqual(ACC.normalizeAccounts('nope'),[]);
assert.equal(ACC.normalizeAccounts(Array.from({length:50},(_,i)=>({id:i.toString(16).padStart(12,'0'),name:'n'+i}))).length,ACC.MAX_ACCOUNTS);
// Partitions are persistent and only exist for valid ids, so a stored value can never name another partition.
assert.equal(ACC.partitionFor(ID1),'persist:account-'+ID1);
for(const bad of ['','main','../x','ABCDEF123456','0123456789a','0123456789abc',null,{}])assert.throws(()=>ACC.partitionFor(bad),/account-id/);
assert.deepEqual(ACC.publicList(list).map(Object.keys)[0],['id','name','color'],'only id, name and color leave the main process');
assert.equal(ACC.MAX_PER_SITE,5,'a site group holds up to five accounts');
// Wiring.
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),kx=read('ui/kinan-experience.js'),i18n=require('../ui/i18n.js');
assert(/sessions:\(\)=>\[[\s\S]*?\.\.\.accountSessions\.values\(\)/.test(main)&&/Promise\.all\(\[getBrowserVpn\(\)\?\.applySession\(loadingContents\.session\),pagesReady\(\)\]\)\.then\([\s\S]*?loadingContents\.loadURL\(url\)/.test(main),'account sessions join the VPN and pages await routing before navigation');
assert(main.includes('const privateDownload=!persistentSession(ses);'),'account downloads are normal downloads');
assert(/ses=session\.fromPartition\(ACC\.partitionFor\(id\)\);[\s\S]*?setUserAgent\(browserUserAgent\)[\s\S]*?normalizeClientHints\(ses,process\.versions\.chrome\);[\s\S]*?setupDownloads\(ses\);[\s\S]*?adblock\?\.attach\(ses\)/.test(main),'an account session gets the same identity, downloads and ad blocking');
assert(main.includes('store.accounts=ACC.normalizeAccounts(store.accounts);'),'stored accounts are validated on load');
for(const name of ['accounts-list','account-create','account-rename','account-recolor','account-clear','account-delete']){
  assert(main.includes("handle('"+name+"'"),'main handles '+name);assert(preload.includes("'"+name+"'"),'preload exposes '+name);
}
assert(['account-create','account-rename','account-recolor','account-clear','account-delete'].every(n=>JSON.stringify(require('../electron/channel-policy.js').POLICY[n])===JSON.stringify({private:'deny',refuse:{ok:false,error:'private'},writes:require('../electron/channel-policy.js').POLICY[n].writes})),'a private window cannot manage accounts');
assert(main.includes("// Its data goes first; if that fails the account stays"),'an account is deleted only after its data is cleared');
assert(kx.includes("group('accountsTitle'")&&kx.includes("if(section==='profile')void loadAccounts();")&&kx.includes("'accountsTitle'],"),'settings section and search entry');
for(const key of ['accountsTitle','accountsNote','accountsMain','accountsAdd','accountsClearAsk','accountsDeleteAsk','accountsErrName','accountsErrDuplicate','accountsErrLimit','accountsErrFailed','accountColorLabel',...ACC.COLORS.map(c=>'accountColor'+c[0].toUpperCase()+c.slice(1))])
  for(const lang of ['ar','en'])assert(i18n.translations[lang][key],'missing '+lang+'.'+key);
assert(!/[A-Za-z]/.test((i18n.translations.ar.accountsNote+i18n.translations.ar.accountsClearAsk).replace(/\{[A-Za-z]\w*\}/g,'')),'Arabic text has no Latin letters');
assert(!fs.readFileSync(path.join(__dirname,'..','electron/accounts.js'),'utf8').includes('defaultSession'),'the rules file never touches sessions');
// Phase 2: tabs in accounts.
const app=appSource(),css=read('ui/experience-v2.css'),lookup=read('scripts/fixtures/legacy-tab-lookup.js');
assert(main.includes('session: tabSession(p,t), sandbox: true'),'a tab page runs in its account session');
assert(/function tabSession\(p,t\)\{\s*if\(!t\.accountId\|\|p\.private\)return p\.networkSession;/.test(main),'a private window never uses accounts');
assert(main.includes('accountId:!p.private&&ACC.find(store.accounts,accountId)?accountId:null'),'newTab only accepts an account that exists, never in a private window');
assert(main.includes('newTab(target,popup,false,t.accountId,{nativeGuest:options')&&main.includes('session:wc.session'),'native pop-up tabs keep the opener account and session without rerouting POSTs to another account');
assert(main.includes('newTab(p,link,false,t.accountId,{route:true,opener:t})')&&main.includes('newTab(p,image,false,t.accountId,{opener:t})'),'links and images open in the same account');
assert(main.includes('newTab(p,tab.url,false,tab.accountId)')&&main.includes('newTab(p,source.url,false,source.accountId)'),'duplicates stay in the account');
assert(main.includes('account:tab.accountId||null')&&main.includes('createWindow(p.private,plans[0].url,null,plans[0].account)')&&
 main.includes('newTab(q,plan.url,false,plan.account,')&&main.includes('(target.accountId||null)!==plans[i].account')&&
 main.includes('}else if(!extra.adopt)newTab(p,initialURL,false,initialAccountId);'),'a tab moved to a window keeps its account');
assert(main.includes('newTab(p,closed.url,false,closed.accountId)')&&main.includes('accountId:t.accountId||null,title:t.title'),'a restored closed tab keeps its account');
assert(main.includes('for(const tab of owner.tabs.filter(x=>x.accountId===id))closeTab(owner,tab.id,false);'),'deleting an account closes its tabs first');
assert(main.indexOf('closeTab(owner,tab.id,false)')<main.indexOf('if(!await clearAccountData(id))'),'tabs close before the data is cleared');
assert(main.includes("handle('account-menu'")&&preload.includes("'account-menu'"),'new-tab account menu');
assert(main.includes("accountMenuItems(p,t,link)")&&main.includes("accountMenuItems(p,t,t.reader?.url||wc.getURL())"),'link and page menus offer accounts');
assert(lookup.includes('if(tab.accountId)continue;'),'a linked task never focuses a signed-in account tab');
assert(app.includes("$('newtab').oncontextmenu=")&&app.includes('data-acc-color')&&app.includes('tab-account-bar')&&app.includes('tab.muted,tab.accountId'),'tab strip shows and repaints the account');
assert(css.includes('.tab-account-bar{'),'strip indicator style');
for(const key of ['ctxOpenLinkAccount','ctxOpenPageAccount','accountMenuNewTab','accountMenuNone'])for(const lang of ['ar','en'])assert(i18n.translations[lang][key],'missing '+lang+'.'+key);
assert(main.includes('accounts:p.private?[]:ACC.publicList(store.accounts)'),'the state carries only id, name and color');
// Phase 4: what is saved with a tab, and what survives a restart.
{
 const S=require('../electron/saved-sessions.js');
 assert.deepEqual(S.siteFields({}),{},'a plain tab saves nothing extra');
 assert.deepEqual(S.siteFields({accountId:'0123456789ab'}),{accountId:'0123456789ab'},'an account tab saves its account');
 assert.deepEqual(S.siteFields({accountId:'nope',siteGroup:'bad id!'}),{},'malformed ids are dropped');
 const full=S.siteFields({accountId:'0123456789ab',siteGroup:'s1abc',siteName:'<b>github.com',siteOrigin:'https://github.com',siteFavicon:'javascript:alert(1)'});
 assert.deepEqual(full,{accountId:'0123456789ab',siteGroup:'s1abc',siteName:'bgithub.com',siteOrigin:'https://github.com'},'a group keeps its name and origin; markup and unsafe addresses are cleaned');
 assert.deepEqual(S.siteFields({siteName:'x',siteOrigin:'https://github.com'}),{},'site details mean nothing without a group');
 const clean=S.normalizeSessions([{id:'a',name:'N',window:{tabs:[{url:'https://example.com/',accountId:'0123456789ab',siteGroup:'g1',siteName:'example.com'},{url:'https://example.com/2',accountId:'<x>'}]}}],()=>true);
 assert.equal(clean[0].window.tabs[0].accountId,'0123456789ab');assert.equal(clean[0].window.tabs[1].accountId,undefined,'saved sessions are checked again when read back');
 const snap=S.snapshot({tabs:[{id:1,url:'https://example.com/',accountId:'0123456789ab',siteGroup:'g1',siteName:'example.com',siteFavicon:'https://example.com/i.png'}],activeId:1,groups:[]},{allowedUrl:()=>true});
 assert.equal(snap.tabs[0].siteFavicon,'https://example.com/i.png');assert.equal(snap.tabs[0].accountId,'0123456789ab','a snapshot carries the account and the group');
}
assert(main.includes('...SAVED_SESSIONS.siteFields(t),\n'),'the startup snapshot carries the account and the group');
assert(main.includes('newTab(p,savedTab.url,false,fields.accountId||null,{background:true,asleep})')&&main.includes('if(fields.siteGroup){tab.siteGroup=fields.siteGroup;'),'restoring opens each tab in its account and rebuilds its group');
assert(main.includes('if(!p.restoring)p.tabs=SITES.arrange(p.tabs);'),'a group is arranged only once the window is whole');
assert(main.includes("accountLogins.set(id,createLoginSessionStore({session:ses,safeStorage,file:path.join(app.getPath('userData'),'kinan-login-session-'+id+'.json')"),'each account keeps its sign-ins between runs');
assert(main.includes('enabled:()=>store.restoreLoginSessions!==false&&!!ACC.find(store.accounts,id)'),'a deleted account never writes its sign-ins again');
assert(main.includes('accountSession(account.id),accountLogins.get(account.id)')&&main.includes('loginsReady=restoreLoginsAtMost(signal=>Promise.all([loginSessions,...accountStores].map(item=>item.restore({signal}))))')&&main.includes('pageGate.open(Promise.all([loginsReady,'),'account partitions are made before opening the gate and restored without redirecting on timeout');
assert(/const sessions=\[loginSessions,\.\.\.accountLogins\.values\(\)\];\s*const results=await Promise\.allSettled\(sessions\.map\(item=>Promise\.resolve\(\)\.then\(\(\)=>item\.flush\(\)\)\)\)/.test(main)||main.includes('...[...accountLogins.values()].map(item=>item.flush())'),'account sign-ins are flushed on quit');
assert(main.includes('accountLogins.get(id)?.purge();accountLogins.delete(id)'),'deleting an account removes its saved sign-ins');
assert(main.includes("for(const item of accountLogins.values())item.purge()"),'turning the sign-in memory off clears accounts too');
// Phase 5: details.
assert(/function sessionOfAccount\(p,accountId\)\{\s*if\(accountId==null\|\|accountId===''\|\|accountId==='main'\)return p\.networkSession;\s*return p\.private\|\|typeof accountId!=='string'\?null:accountSession\(accountId\);/.test(main),'a tool is given the main session, an existing account, or nothing (never a private window)');
for(const name of ['cookies-sites','cookies-for-site','cookie-remove','cookies-remove-site','clear-site-data'])assert(new RegExp("handle\\('"+name+"',async\\(p,[^)]*accountId\\)").test(main),name+' works on a chosen account');
assert(main.includes('const ses=sessionOfAccount(p,accountId);if(!ses)return false;'),'an unknown account is refused, not treated as the main session');
assert(main.includes('const logins=loginStoreOf(accountId);')&&main.includes('await logins?.checkpoint();'),'clearing a site keeps the right saved sign-ins in step');
assert(main.includes('for(const ses of accountSessions.values())await ses.clearCache();'),'clearing the cache covers the accounts too');
assert(kx.includes('id="kxCookieAccount"')&&kx.includes('cookieTarget()')&&kx.includes("api.clearSiteData(site.origin,null,account)"),'settings picks the account for the cookie manager, and clears a picked site in every account it is open with');
assert(app.includes("api.clearSiteData(panel.dataset.siteUrl,null,current()?.accountId||null)"),'the site panel clears the site in the tab\'s own account');
assert(app.includes("tab.siteCount>1&&tab.siteName?tab.siteName+' ('+tab.siteCount+')'")&&app.includes('{...rep,siteCount:n}'),'the tab list names a group by its site');
assert(kx.includes("tr('videoSkipPrivate')")||kx.includes("note('videoSkipPrivate')"),'internal add-ons replace the old external-extension account restriction and explain private-window behavior');
for(const key of ['cookieAccountLabel','videoSkipPrivate'])for(const lang of ['ar','en'])assert(i18n.translations[lang][key],'missing '+lang+'.'+key);
assert(!/[A-Za-z]/.test(i18n.translations.ar.videoSkipPrivate+i18n.translations.ar.cookieAccountLabel),'Arabic text has no Latin letters');
// Link routing: which account a link opens in.
assert.equal(ACC.routeKey('https://github.com/Owner/Repo/archive/abc.zip?x=1'),'https://github.com/owner/repo','an address is remembered by its site and first two path parts, case ignored');
assert.equal(ACC.routeKey('https://github.com/owner'),'https://github.com/owner');assert.equal(ACC.routeKey('https://example.com/'),'https://example.com/');
assert.equal(ACC.routeKey('javascript:alert(1)'),'');assert.equal(ACC.routeKey('kinan://home'),'');assert.equal(ACC.routeKey('not a url'),'');
assert.deepEqual(ACC.normalizeRoutes({'https://a.example/x/y':'main','https://b.example/':ID1,'ftp://c':'main','https://d.example/':'../x','https://e.example/':7}),{'https://a.example/x/y':'main','https://b.example/':ID1},'only well formed routes survive');
assert.deepEqual(ACC.normalizeRoutes(null),{});assert.deepEqual(ACC.normalizeRoutes([1]),{});
let routes=ACC.rememberRoute({},'https://a.example/x/y',ID1);routes=ACC.rememberRoute(routes,'https://b.example/p/q',null);
assert.deepEqual(routes,{'https://a.example/x/y':ID1,'https://b.example/p/q':'main'},'the main account is remembered as main');
routes=ACC.rememberRoute(routes,'https://a.example/x/y',ID2);assert.equal(Object.keys(routes).at(-1),'https://a.example/x/y','the newest answer goes last');assert.equal(routes['https://a.example/x/y'],ID2);
assert.deepEqual(ACC.rememberRoute({'https://a.example/':ID1},'',ID2),{'https://a.example/':ID1},'an empty key remembers nothing');
let manyRoutes={};for(let i=0;i<ACC.MAX_ROUTES+25;i++)manyRoutes=ACC.rememberRoute(manyRoutes,'https://s.example/o'+i+'/r',ID1);
assert.equal(Object.keys(manyRoutes).length,ACC.MAX_ROUTES,'the list of routes is capped');assert(!('https://s.example/o0/r' in manyRoutes)&&('https://s.example/o'+(ACC.MAX_ROUTES+24)+'/r' in manyRoutes),'the oldest are dropped first');
assert.deepEqual(ACC.forgetAccount({'https://a.example/x':ID1,'https://b.example/y':ID2,'https://c.example/z':'main'},ID1),{'https://b.example/y':ID2,'https://c.example/z':'main'},'a deleted account is forgotten');
assert.deepEqual(ACC.routeOrder({candidates:[ID1,ID2,'main']}),['main',ID1,ID2],'a link with no stated opener comes from the main account, which is tried first');
assert.deepEqual(ACC.routeOrder({candidates:[ID1,ID2],opener:'main'}),[ID1,ID2],'the others keep their order');
assert.deepEqual(ACC.routeOrder({candidates:[ID1,ID2,'main'],opener:'main'}),['main',ID1,ID2],'the account of the page the link was on comes first');
assert.deepEqual(ACC.routeOrder({candidates:[ID1,ID2,'main'],opener:'main',remembered:ID2}),[ID2,'main',ID1],'the remembered account is tried before everything');
assert.deepEqual(ACC.routeOrder({candidates:[ID1],opener:ID2}),[ID1],'an opener without cookies for the site is not tried');
assert.deepEqual(ACC.routeOrder({candidates:[],remembered:ID1}),[ID1],'a remembered account is trusted even without cookies');
assert.deepEqual(ACC.routeOrder({candidates:[ID1,ID1,ID2]}),[ID1,ID2],'no account is tried twice');
assert.deepEqual(ACC.routeOrder({}),[]);
assert(main.includes('options.route&&!p.private&&safeWebURL(url)&&ACC.normalizeAccounts(store.accounts).length'),'only a link opened in a normal window with accounts is routed');
assert(main.includes('newTab(p,details.url,false,null,{route:true})'),'links opened from Hark are routed too');
assert(main.includes('const ROUTE_STATUS=new Set([403,404,410]);')&&main.includes('routeAfterNavigation(p,t,httpResponseCode);'),'a page that says not found or forbidden hands the link to the next account');
assert(main.includes('if(!retrying)t.historyVisit=rememberHistory(p,addr,wc.getTitle());'),'a failed attempt is not history');
assert(main.includes('noteDownloadRoute(webContents);'),'a download that starts settles the route');
assert(main.includes('store.accountRoutes=ACC.forgetAccount(store.accountRoutes,id)')&&main.includes('store.accountRoutes=ACC.normalizeRoutes(store.accountRoutes);'),'routes are checked on load and forgotten with their account');
assert(main.includes('releasePage(p,t);t.accountId=next===\'main\'?null:next;t.loading=true;')&&main.includes('setImmediate(()=>{\n    if(p.win.isDestroyed()||!p.tabs.includes(t)||t.route!==route)return;'),'the page is replaced outside its own navigation event, and only if nothing changed meanwhile');
console.log('PASS accounts: names/colors/limits, untrusted stored data, partition names, main-process wiring, private windows, settings text.');
