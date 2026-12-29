'use strict';
// Site dark mode, without Electron: the decision table (KINAN theme x general mode x site choice x a site that is
// already dark), how an old or hand-edited profile is read, and the vendored library's place in the tree.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const PLAN=require('../electron/site-dark-plan.js');
const root=path.join(__dirname,'..');
const URL_LIGHT='https://www.example.com/news/1';
let checks=0;
function check(name,run){try{run();checks++}catch(error){console.error('FAIL '+name+': '+error.message);process.exitCode=1}}

// --- the decision table ---------------------------------------------------------------------------------------
const cases=[
 // mode, themeDark, site.on, detectedDark -> darken, reason
 ['auto', true, undefined, false, true, 'theme-dark'],
 ['auto', true, true, false, true, 'site-on'],
 ['auto', true, false, false, false, 'site-off'],
 ['auto', true, undefined, true, false, 'site-already-dark'],
 ['auto', true, true, true, true, 'site-on'],
 ['auto', true, false, true, false, 'site-off'],
 ['auto', false, undefined, false, false, 'theme-light'],
 ['auto', false, true, false, true, 'site-on'],
 ['auto', false, true, true, true, 'site-on'],
 ['always', false, undefined, false, true, 'mode-always'],
 ['always', true, undefined, false, true, 'mode-always'],
 ['always', false, undefined, true, false, 'site-already-dark'],
 ['always', false, false, false, false, 'site-off'],
 ['never', true, undefined, false, false, 'mode-never'],
 ['never', true, true, false, true, 'site-on'],
];
for(const [mode,themeDark,on,detectedDark,darken,reason] of cases){
 check('decide '+[mode,themeDark,on,detectedDark].join('/'),()=>{
  const prefs={mode,sites:on===undefined?{}:{'example.com':{on}}};
  const got=PLAN.decide({prefs,url:URL_LIGHT,themeDark,detectedDark});
  assert.equal(got.darken,darken);assert.equal(got.reason,reason);
 });
}
check('a page that is not a website is never darkened',()=>{
 for(const url of ['about:blank','file:///C:/a.html','data:text/html,x','chrome://settings','view-source:https://a.com','']){
  const got=PLAN.decide({prefs:{mode:'always',sites:{}},url,themeDark:true});
  assert.equal(got.darken,false,url);assert.equal(got.reason,'not-a-site',url);
 }
});
check('the start page is not a site',()=>{
 const got=PLAN.decide({prefs:{mode:'always',sites:{}},url:'https://kinan.app/home',themeDark:true,startPage:true});
 assert.equal(got.darken,false);assert.equal(got.reason,'start-page');
});

// --- one site, one key ------------------------------------------------------------------------------------------
check('www and the bare host are one site',()=>{
 assert.equal(PLAN.siteKeyOf('https://www.x.com/a'),PLAN.siteKeyOf('https://x.com/b'));
 assert.equal(PLAN.siteKeyOf('https://www.x.com/a'),'x.com');
});
check('a two-part suffix keeps the third label',()=>{
 assert.equal(PLAN.siteKeyOf('https://news.example.co.uk/a'),'example.co.uk');
 assert.equal(PLAN.siteKeyOf('https://my.gov.sa/'),'my.gov.sa');
 assert.equal(PLAN.siteKeyOf('https://shop.example.com.sa/'),'example.com.sa');
});
check('a host with no dotted suffix, and an IPv4 address, are their own key',()=>{
 assert.equal(PLAN.siteKeyOf('http://localhost:3000/a'),'localhost');
 assert.equal(PLAN.siteKeyOf('http://192.168.1.9/x'),'192.168.1.9');
});
check('only http(s) has a key',()=>{
 for(const url of ['about:blank','file:///x','data:text/html,hi','blob:https://a.com/x','view-source:https://a.com','nonsense']){
  assert.equal(PLAN.siteKeyOf(url),'',url);
 }
});
check('a subdomain shares its site settings',()=>{
 const prefs={mode:'never',sites:{'example.com':{on:true,brightness:120}}};
 assert.equal(PLAN.decide({prefs,url:'https://news.example.com/x',themeDark:false}).darken,true);
 assert.equal(PLAN.siteSettings(prefs,'example.com').brightness,120);
});

// --- the saved profile ------------------------------------------------------------------------------------------
check('an old store with no siteDark reads as auto',()=>{
 assert.deepEqual(PLAN.normalizePrefs(undefined),{mode:'auto',sites:{}});
 assert.deepEqual(PLAN.normalizePrefs(null),{mode:'auto',sites:{}});
 assert.deepEqual(PLAN.normalizePrefs({bookmarks:[]}),{mode:'auto',sites:{}});
});
check('junk is dropped and numbers are bounded',()=>{
 const prefs=PLAN.normalizePrefs({mode:'sometimes',sites:{
  'a.com':{on:'yes',brightness:9999,contrast:-4,sepia:250,evil:1},
  'b.com':{brightness:100,contrast:100,sepia:0},
  'c.com':'nope','':'x','d.com':{on:false}}});
 assert.equal(prefs.mode,'auto');
 assert.deepEqual(Object.keys(prefs.sites).sort(),['a.com','d.com']);
 assert.deepEqual(prefs.sites['a.com'],{brightness:150,contrast:50,sepia:100});
 assert.deepEqual(prefs.sites['d.com'],{on:false});
});
check('settings default to neutral values',()=>{
 assert.deepEqual(PLAN.siteSettings({mode:'auto',sites:{}},'x.com'),{on:null,brightness:100,contrast:100,sepia:0});
});
check('the library gets dynamic mode and never system controls',()=>{
 const options=PLAN.libraryOptions({brightness:120,contrast:90,sepia:10});
 assert.equal(options.brightness,120);assert.equal(options.contrast,90);assert.equal(options.sepia,10);
 assert.equal(options.darkScheme,'dynamic');assert.equal(options.styleSystemControls,false);
});

// --- the vendored library ---------------------------------------------------------------------------------------
check('the library is vendored with its licence and version',()=>{
 const dir=path.join(root,'vendor','darkreader');
 for(const file of ['darkreader.js','LICENSE','README.txt'])assert.ok(fs.existsSync(path.join(dir,file)),file);
 const source=fs.readFileSync(path.join(dir,'darkreader.js'),'utf8');
 assert.match(source,/Dark Reader v4\.9\.135/);
 const licence=fs.readFileSync(path.join(dir,'LICENSE'),'utf8');
 assert.match(licence,/MIT License/);
 assert.ok(fs.statSync(path.join(dir,'darkreader.js')).size>300000,'the bundle is the real library');
});
check('the packaged build carries the library',()=>{
 const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
 assert.ok(pkg.build.files.includes('vendor/darkreader/**/*'));
});
check('the engine is plain main-process code (no page globals)',()=>{
 const engine=fs.readFileSync(path.join(root,'electron','site-dark.js'),'utf8');
 assert.match(engine,/executeJavaScriptInIsolatedWorld\(/);
 assert.doesNotMatch(engine,/nodeIntegration/);
 const plan=fs.readFileSync(path.join(root,'electron','site-dark-plan.js'),'utf8');
 assert.doesNotMatch(plan,/require\('electron'\)/,'the decision module stays testable without Electron');
});
check('a quick peek and a floating window use the same page helper',()=>{
 const tabs=fs.readFileSync(path.join(root,'electron','tabs-controller.js'),'utf8');
 assert.match(tabs,/siteDark/);
});
if(!process.exitCode)console.log('PASS site dark: '+checks+' checks — the decision table, one site key, an old profile, and the vendored library.');

// The one cross-origin fetch of dark mode (security review): it never becomes a door into the local network.
(async()=>{
 const assert2=require('node:assert/strict');
 const {allowedTarget,fetchStylesheet}=require('../electron/site-dark-css.js');
 const dns=map=>async host=>map[host]||[];
 const rebinding=dns({'evil.test':['93.184.216.34','192.168.1.1'],'cdn.test':['93.184.216.34']});
 for(const target of ['http://192.168.1.1/a.css','http://127.0.0.1:8080/a.css','http://[::127.0.0.1]/a.css','http://[fec0::1]/a.css','http://[2002:c0a8:101::]/a.css','http://[64:ff9b:1::a]/a.css'])
  assert2.equal(await allowedTarget(target,'http://evil.test/',rebinding),false,'a page whose name also answers a private address reaches nothing local: '+target);
 assert2.equal(await allowedTarget('http://localhost:9001/a.css','http://localhost:9000/',rebinding),true,'a page typed as localhost may load its own other port');
 assert2.equal(await allowedTarget('http://192.168.1.1/a.css','http://localhost:9000/',rebinding),false,'but no other local host');
 assert2.equal(await allowedTarget('https://cdn.test/a.css','https://x.com/',rebinding),true,'a public sheet is fine');
 // Behind a proxy (VPN) no name is looked up on this computer; local names and literal addresses are still refused.
 let looked=0;const proxied={resolveHost:async()=>{looked++;return{endpoints:[{address:'93.184.216.34'}]}},resolveProxy:async()=>'SOCKS5 127.0.0.1:1080'};
 const css=()=>new Response('a{}',{status:200,headers:{'content-type':'text/css'}});
 assert2.equal(await fetchStylesheet({sessionFetch:async()=>css(),session:proxied,url:'https://cdn.test/a.css',pageUrl:'https://x.com/'}),'a{}');
 assert2.equal(looked,0,'no DNS lookup leaves the proxy');
 await assert2.rejects(fetchStylesheet({sessionFetch:async()=>css(),session:proxied,url:'http://192.168.1.1/a.css',pageUrl:'https://x.com/'}),/css-refused/);
 console.log('PASS dark mode stylesheet fetch: no rebinding into the local network, wider private IPv6, no DNS leak behind a proxy.');
})().catch(error=>{console.error(error);process.exit(1)});

// Exercise the public attach/rescan path with a held bundled-asset read and mock tabs.
(async()=>{
 const {EventEmitter}=require('node:events');
 const file=path.join(root,'electron','site-dark.js');
 const bundled='/* mocked bundled reader */';
 const makeTab=id=>Object.assign(new EventEmitter(),{
  id,url:'https://example.com/',calls:[],getURL(){return this.url},isDestroyed:()=>false,
  async insertCSS(){return 'early'},async removeInsertedCSS(){},
  async executeJavaScriptInIsolatedWorld(_world,[{code}]){
   this.calls.push(code);
   if(code.includes('getComputedStyle'))return {bodyBg:'rgb(255,255,255)'};
   return code.includes('return "on"')?'on':false;
  }
 });
 const original=fs.promises.readFile;
 let calls=0,release,started;
 const makeEngine=()=>{
  delete require.cache[file];
  return require(file).createSiteDark({getStore:()=>({siteDark:{mode:'always'}}),themeDark:()=>true});
 };
 try{
  const start=new Promise(resolve=>{started=resolve});
  fs.promises.readFile=(name,...args)=>{
   if(path.basename(name)!=='darkreader.js')return original.call(fs.promises,name,...args);
   calls++;started();return new Promise(resolve=>{release=resolve});
  };
  const engine=makeEngine(),a=makeTab(1),b=makeTab(2);
  const first=engine.rescan(engine.attach(a)),second=engine.rescan(engine.attach(b));
  await start;
  await new Promise(resolve=>setImmediate(resolve));
  a.url='https://example.org/';a.emit('did-navigate');
  release(bundled);
  await Promise.all([first,second]);
  assert.equal(calls,1,'two tabs share one pending read');
  assert(!a.calls.includes(bundled),'old document work does not inject after the read');
  assert(b.calls.includes(bundled),'stable tab receives the bundled library');
  fs.promises.readFile=async()=>{calls++;throw Error('missing fixture')};
  const failing=makeEngine(),c=makeTab(3),entry=failing.attach(c);
  await failing.rescan(entry);
  await failing.rescan(entry);
  assert.equal(calls,2,'a failed read preserves the cached missing-library fallback');
  assert(!c.calls.some(code=>code.includes('return "on"')));
  console.log('PASS site dark bundled library: shared async read, navigation race, and missing file fallback.');
 }finally{fs.promises.readFile=original;delete require.cache[file]}
})().catch(error=>{console.error(error);process.exitCode=1});
