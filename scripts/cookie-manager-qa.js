'use strict';
// Cookie manager: grouping by site, subdomains, removal addresses, exact matching against the real jar,
// values never sent to the page, and the wiring. Node only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const C=require('../electron/cookie-manager.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');

const jar=[
 {name:'sid',value:'SECRET-1',domain:'.example.com',path:'/',secure:true,httpOnly:true,session:false,expirationDate:1893456000},
 {name:'pref',value:'dark',domain:'www.example.com',path:'/app',secure:false,session:true,hostOnly:true},
 {name:'x',value:'1',domain:'news.example.com',path:'/'},
 {name:'y',value:'2',domain:'badexample.com',path:'/'},
 {name:'z',value:'3',domain:'other.org',path:'/',secure:true},
 {name:'bad',value:'4',domain:'',path:'/'}];

assert.equal(C.siteOf('.Example.COM.'),'example.com');
assert.equal(C.siteOf('www.example.com'),'example.com');
assert(C.validSite('example.com')&&!C.validSite('')&&!C.validSite('.x')&&!C.validSite('a..b')&&!C.validSite('evil.com/path')&&!C.validSite(42));
assert(C.belongsTo(jar[1],'example.com')&&!C.belongsTo(jar[2],'example.com')&&!C.belongsTo(jar[3],'example.com'),'www and dot forms belong; other hosts are their own rows');

const sites=C.groupBySite(jar);
assert.deepEqual(sites.map(s=>[s.site,s.count]),[['example.com',2],['badexample.com',1],['news.example.com',1],['other.org',1]]);
assert.equal(sites[0].bytes,'sid'.length+'SECRET-1'.length+'pref'.length+'dark'.length);
assert.deepEqual(C.groupBySite(null),[]);

const listed=C.cookiesFor(jar,'example.com');
assert.deepEqual(listed.map(c=>c.name).sort(),['pref','sid']);
assert.equal(listed.length,sites[0].count,'the list matches the row count');
assert(!JSON.stringify(listed).includes('SECRET'),'cookie values never reach the page');
assert(listed.every(c=>!('value' in c)));
const sid=listed.find(c=>c.name==='sid');
assert.equal(sid.expires,1893456000000);assert(sid.secure&&sid.httpOnly);
assert.equal(listed.find(c=>c.name==='pref').expires,null,'session cookie');
assert.deepEqual(C.cookiesFor(jar,'evil/../x'),[]);

assert.equal(C.removalUrl(jar[0]),'https://example.com/');
assert.equal(C.removalUrl(jar[1]),'http://www.example.com/app');
assert.equal(C.removalUrl({domain:'',name:'a'}),'');
assert.equal(C.removalUrl({domain:'bad host',name:'a'}),'');
assert.equal(C.findExact(jar,{name:'pref',domain:'www.example.com',path:'/app'}),jar[1]);
assert.equal(C.findExact(jar,{name:'pref',domain:'www.example.com',path:'/'}),null,'path must match');
assert.equal(C.findExact(jar,{name:'sid',domain:'example.com',path:'/'}),null,'domain must match exactly');

const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),kx=read('ui/kinan-experience.js');
for(const name of ['cookies-sites','cookies-for-site','cookie-remove','cookies-remove-site']){
 assert(main.includes("handle('"+name+"'"),'main handles '+name);assert(preload.includes("'"+name+"'"),'preload exposes '+name);
}
assert(main.includes("const cookie=COOKIES.findExact(await profileCookies(p,accountId),"),'removal targets a cookie that really exists');
assert(main.includes("handle('cookies-sites',async(p,accountId)=>")&&require('../electron/channel-policy.js').POLICY['cookies-sites'].private==='deny'&&Array.isArray(require('../electron/channel-policy.js').POLICY['cookies-sites'].refuse),'private windows show nothing');
assert(kx.includes("group('cookieManagerTitle','<div id=\"kxCookieManager\"")&&kx.includes('void loadCookieSites()'),'settings section');
assert(kx.includes("api.cookieRemove({name:c.name,domain:c.domain,path:c.path},cookieTarget())"),'page sends only the identity of a cookie');
console.log('OK cookie manager: per-site grouping (row = list = remove all), exact removal, values never exposed, private windows.');
