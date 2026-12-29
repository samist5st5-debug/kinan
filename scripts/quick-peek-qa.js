'use strict';
// Static checks for Quick Peek «نظرة سريعة». Node only; behaviour: scripts/quick-peek-runtime.js.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
// Strings: each key once per language, Arabic without Latin letters.
const i18n=read('ui/i18n.js');
for(const key of ['ctxQuickPeek','quickPeekLabel','quickPeekClose','quickPeekOpenTab','quickPeekPin','quickPeekPrev','quickPeekNext',
 'quickPeekStack','quickPeekLoading','quickPeekNoHistorySetting','quickPeekNoHistoryNote','quickPeekAddToBoard']){
 const found=[...i18n.matchAll(new RegExp('"'+key+'":\\s*"([^"]*)"','g'))].map(m=>m[1]);
 assert.equal(found.length,2,key+' must exist once in Arabic and once in English');
 assert(!/[A-Za-z]/.test(found[0].replace(/\{[a-z]+\}/g,'')),key+': Latin letters in the Arabic text');assert(/[A-Za-z]/.test(found[1]),key+': English text missing')}
// The peek page follows the tab page's security and autoplay preferences.
const peek=read('electron/quick-peek.js');
for(const want of ['sandbox:true','contextIsolation:true','nodeIntegration:false',"autoplayPolicy:'document-user-activation-required'","'page-preload.js'","action:'deny'"])
 assert(peek.includes(want),'quick-peek.js page view lacks '+want);
// The page channel looks its owner up (a tab's page or a peek's page) before acting.
const pc=read('electron/page-channels-ipc.js'),at=pc.indexOf("onPage('kinan:page-quick-peek'");
assert(at>0,'kinan:page-quick-peek channel missing');
const body=pc.slice(at,pc.indexOf('});',at));
assert(/findPageOwner\(event\.sender\)/.test(body)&&/ownerOf\(event\.sender\)/.test(body)&&/if\(!owner\)return/.test(body),'quick peek channel without owner check');
assert(/safeWebURL\(url\)/.test(body),'quick peek channel must accept web addresses only');
// Shell channels are in the policy, act on the sender's own window only, and are exposed to the shell.
const policy=require('../electron/channel-policy.js').POLICY;
assert.equal(policy['quick-peek-action']?.private,'session','shell action policy');
assert(/'quick-peek-action'/.test(read('electron/preload.js')),'shell action missing');
for(const file of ['electron/channel-policy.js','electron/preload.js','electron/main.js'])
 assert(!read(file).includes('quick-peek-state'),'test-only Quick Peek RPC in '+file);
assert(read('electron/preload.js').includes('api.onQuickPeek=')&&read('scripts/quick-peek-runtime.js').includes('window.kinan.onQuickPeek('),'runtime QA must observe the normal pushed Quick Peek state');
// Open as tab adopts the same webContents (no reload).
const tabs=read('electron/tabs-controller.js');
assert(/else if\(options\.adopt\)attachView\(p,t,url,\{webContents:options\.adopt,view:options\.adoptView\|\|null\}\)/.test(tabs)&&/nativeGuest\?\.view \|\| new WebContentsView/.test(tabs),'newTab {adopt} (with the peek view) missing');
// Setting: allowed, reset, shown in Settings, read with default on.
assert(/quickPeekNoHistory:\[true,false\]/.test(read('electron/app-preferences-ipc.js')),'quickPeekNoHistory not allowed');
assert(/toggle\('quickPeekNoHistory'/.test(read('ui/kinan-experience.js')),'quickPeekNoHistory switch missing');
assert(/quickPeekNoHistory!==false/.test(peek),'quickPeekNoHistory must default on');
// Triggers: Alt+click and long press in every frame (before the top-only block); the link menu item.
const pre=read('electron/page-preload.js'),top=pre.indexOf('if(window===window.top){'),qp=pre.indexOf("'kinan:page-quick-peek'");
assert(qp>0&&qp<top,'quick peek triggers must run in every frame');
assert(/ctxQuickPeek/.test(read('electron/context-menus.js')),'link menu item missing');
// Shell: theme variables only, no remote assets.
const css=read('ui/quick-peek.css');
const sheet=read('ui/zen-sheet.css'),toolbar=read('ui/app-toolbar.js');
assert(toolbar.includes("classList.toggle('site-loading',siteLive&&!!current()?.loading)")&&
  ['{','>.kx-page-frame::before{'].every(end=>sheet.includes('body.site-live.site-loading:not(.kx-sidebar-ghost):not(.quick-peek-open)'+end)),
  'Loading websites need a neutral backing before and after the page frame arrives');
const underRules=read('ui/zen-sheet.css').match(/^html\.kx-shell-under[^{]+/gm)||[];
assert(underRules.length>=2&&underRules.every(rule=>rule.includes(':not(.quick-peek-open)')),'Quick Peek must clear both the page frame and the shell background');
assert(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(css),'quick-peek.css: use theme variables, not colours');
assert(!/https?:\/\//.test(css+read('ui/quick-peek.js')),'no internet-loaded assets');
// Layout pure helpers.
const {cardRect,viewRect,hostOf,HEADER}=require('../electron/quick-peek.js');
const c=cardRect({x:0,y:100,width:1000,height:800});
assert.equal(c.width,700);assert.equal(c.x,150);assert(c.y>=100&&c.y+c.height<=900);
assert.equal(viewRect(c).y,c.y+HEADER);assert.equal(hostOf('https://www.example.com/x'),'example.com');
// The page menu inside a peek: tab items act on the peek's stand-in (checked live in npm run check:peek).
{const cm=read('electron/context-menus.js'),tc=read('electron/tabs-controller.js');
 assert(/saveWebsitePage\(p,t\.quickPeek\?t:t\.id\)/.test(cm),'save page in a peek must save the peeked page');
 assert(/tabId&&typeof tabId==='object'&&tabId\.quickPeek\?tabId:/.test(tc),'saveWebsitePage must take the peek stand-in');
 assert(/if\(!t\.quickPeek&&safeWebURL\(pageAddress\)\)items\.push\(\{label:nativeText\(isPageTranslated/.test(cm),'translate (acts on the tab in front) is not offered inside a peek');
 assert(/peek menu: reload/.test(read('scripts/quick-peek-runtime.js')),'runtime check exercises the peek page menu');}
// «Add to board»: feature-detected (shown only when ui/canvas.js defines KinanCanvas.addLink), closes the peek first.
{const ui=read('ui/quick-peek.js');
 assert(/typeof window\.KinanCanvas\?\.addLink==='function'/.test(ui)&&/\[data-peek="board"\]'\)\.hidden=!canvasAdd\(\)/.test(ui),'add to board is feature-detected');
 assert(/\.quick-peek-button\[hidden\]\{display:none\}/.test(read('ui/quick-peek.css')),'a hidden header button must not show');}
// Behaviour of electron/quick-peek.js with stand-in Electron objects, and the review fixes around it.
const failures=[],check=async(name,fn)=>{try{await fn()}catch(e){failures.push(name+': '+e.message.split('\n')[0])}};
const {EventEmitter}=require('node:events'),{createQuickPeek}=require('../electron/quick-peek.js');
function fakeContents(id,session){return Object.assign(new EventEmitter(),{id,session,dead:false,scripts:[],focused:0,
 isDestroyed(){return this.dead},close(){this.dead=true},executeJavaScript(code,gesture){this.scripts.push([code,gesture]);return Promise.resolve(0)},
 loadURL(){return Promise.resolve()},focus(){this.focused++},getTitle(){return 't'},isLoading(){return false},setWindowOpenHandler(f){this.openWindow=f}})}
function world(){
 let next=1;const made=[],tabsMade=[],routed=[],resized=[];
 const tab=(id,account)=>({id,accountId:account,view:{webContents:fakeContents(100+id,{name:'session-'+account})}});
 const kids=[],p={tabs:[tab(1,'a'),tab(2,'b')],activeId:1,win:{isDestroyed:()=>false,once(){},contentView:{children:kids,removeChildView(v){const i=kids.indexOf(v);if(i>=0)kids.splice(i,1)}}},
  ui:{webContents:Object.assign(fakeContents(1,{}),{send(){}})}};
 class View{constructor(o){this.options=o.webPreferences;this.webContents=fakeContents(next++ +500,o.webPreferences.session);made.push(this)}setBackgroundColor(){}setBounds(){}}
 const peeks=createQuickPeek({WebContentsView:View,liveContents:t=>t?.view&&!t.view.webContents.dead?t.view.webContents:null,
  newTab:(...a)=>{tabsMade.push(a);return 9},showTab(){},resizeView:()=>resized.push(1),notify(){},rememberHistory(){},getStore:()=>({}),
  safeWebURL:u=>/^https?:/i.test(String(u)),applyContents:wc=>routed.push(wc)});
 return{p,peeks,made,tabsMade,routed,resized};
}
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 await check('add to board closes every peek (the board would open under them), then adds the link card',()=>assert(/await act\('close',true\);return !!\(await add\(\{url,title\}\)/.test(read('ui/quick-peek.js'))));
 await check('only web addresses open',()=>{const w=world();for(const u of ['file:///c:/x','javascript:alert(1)','data:text/html,x'])assert.equal(w.peeks.open(w.p,w.p.tabs[0],u),false,u)});
 await check('a hidden tab cannot open a peek',()=>{const w=world();assert.equal(w.peeks.open(w.p,w.p.tabs[1],'https://x.test/'),false);assert.equal(w.made.length,0)});
 await check('a peek from the other split pane uses that tab\'s session',()=>{const w=world();w.p.split={ids:[1,2]};
  w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');w.p.activeId=2;w.peeks.open(w.p,w.p.tabs[1],'https://y.test/');
  assert.equal(w.made.at(-1).options.session.name,'session-b');assert.equal(w.p.peeks.length,1)});
 await check('window.open inside a peek needs a click or key, one window each',async()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');const wc=w.made[0].webContents;
  wc.openWindow({url:'https://ad.test/'});await tick();assert.equal(w.p.peeks.length,1,'opened without a gesture');
  wc.emit('input-event',{},{type:'mouseDown'});wc.openWindow({url:'https://a.test/'});wc.openWindow({url:'https://b.test/'});await tick();assert.equal(w.p.peeks.length,2)});
 await check('only the peek in front may speak for the window',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');w.peeks.open(w.p,null,'https://y.test/');
  assert.equal(w.peeks.ownerOf(w.made[0].webContents),null);assert(w.peeks.ownerOf(w.made[1].webContents))});
 await check('the VPN route policy (WebRTC) applies to a peek',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');assert.equal(w.routed[0],w.made[0].webContents);
  assert(/applyContents:wc=>browserVpn\?\.applyContents\(wc\)/.test(read('electron/main.js')),'main.js does not wire applyContents')});
 await check('closing on a tab switch resumes the media and lays the window out again',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');const before=w.resized.length;
  w.peeks.closeQuietly(w.p);const scripts=w.p.tabs[0].view.webContents.scripts;assert.equal(scripts.length,2,'media not resumed');assert(w.resized.length>before,'shell left raised over the page')});
 await check('pause and resume give the page no user gesture',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');w.peeks.close(w.p);
  for(const [,gesture] of w.p.tabs[0].view.webContents.scripts)assert.equal(!!gesture,false)});
 await check('keyboard focus follows closing',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');w.peeks.open(w.p,null,'https://y.test/');
  const shellBefore=w.p.ui.webContents.focused;w.peeks.close(w.p);assert(w.p.ui.webContents.focused>shellBefore,'stack: shell not focused');w.peeks.close(w.p);assert(w.p.tabs[0].view.webContents.focused>0,'page not focused')});
 await check('a page that closes itself leaves the stack',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');const wc=w.made[0].webContents;wc.dead=true;wc.emit('destroyed');assert.equal(w.p.peeks.length,0)});
 await check('a KINAN dialog is not covered by the peek page',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');w.peeks.action(w.p,'shown');w.p.win.contentView.children.push(w.made[0]);
  w.peeks.action(w.p,'cover',true);assert.equal(w.peeks.layout(w.p,{x:0,y:0,width:900,height:700}),null);assert(!w.p.win.contentView.children.includes(w.made[0]));
  w.peeks.action(w.p,'cover',false);assert.equal(w.peeks.layout(w.p,{x:0,y:0,width:900,height:700}),w.made[0])});
 await check('a redirect that never commits does not rename the header',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://evil.test/');const wc=w.made[0].webContents;
  wc.emit('did-navigate',{},'https://evil.test/');wc.emit('did-redirect-navigation',{url:'https://bank.test/',isMainFrame:true});assert.equal(w.peeks.state(w.p).host,'evil.test')});
 await check('open as tab keeps the account the peek was loaded in, and its icon',()=>{const w=world();w.peeks.open(w.p,w.p.tabs[0],'https://x.test/');w.p.tabs[0].accountId='b';
  const wc=w.made[0].webContents;wc.emit('page-favicon-updated',{},['https://x.test/i.png']);w.p.peeks[0].icon='data:image/png;base64,AA==';
  w.peeks.toTab(w.p);assert.equal(w.tabsMade[0][3],'a');assert.equal(w.p.iconData?.get('https://x.test/i.png'),'data:image/png;base64,AA==')});
 await check('adopted peek icons share the existing 200 entry window cache bound',()=>{const w=world();const icons=[];
  for(let i=0;i<260;i++){const src='https://site.test/icon-'+i+'.png';icons.push(src);w.peeks.open(w.p,w.p.tabs[0],'https://site.test/');const wc=w.made.at(-1).webContents;
   wc.emit('page-favicon-updated',{},[src]);w.p.peeks[0].icon='data:image/png;base64,'+i+'AAAA';w.peeks.toTab(w.p)}
  assert.equal(w.p.iconData.size,200);assert(!w.p.iconData.has(icons[0]),'oldest icon retained');assert(w.p.iconData.has(icons.at(-1)),'latest icon lost')});
 await check('downloads from a peek get the same limiter and warnings as a tab',()=>{const dc=read('electron/downloads-controller.js');
  assert(/const fromTab=[^\r\n]*peeks\?\.some\(x=>x\.wc===webContents\)/.test(dc),'trackDownload does not count a peek');assert(/function ownerOf[\s\S]{0,300}peeks\?\.some/.test(dc),'the question may go to another window')});
 await check('shell layers: dialogs above the peek, Esc left to them, long hosts keep their end',()=>{const c=read('ui/quick-peek.css'),u=read('ui/quick-peek.js');
  assert(/\.quick-peek\{[^}]*z-index:calc\(var\(--layer-backdrop\) - 1\)/.test(c),'peek layer above dialogs');
  assert(/if\(!last\.open\|\|dialogOpen\(\)\|\|ownedMenuOpen\(\)\)return/.test(u),'Esc/arrows taken from an open dialog or owned menu');assert(/act\('cover',/.test(u),'the shell never says a dialog covers the peek');
  assert(/\.quick-peek-host\{[^}]*direction:rtl/.test(c),'a long host is cut at its registrable end')});
 await check('keyboard can reach the peeked page',()=>{assert(/event\.key==='Tab'[\s\S]{0,600}act\('focus'\)/.test(read('ui/quick-peek.js')),'no Tab path into the page')});
 assert.deepEqual(failures,[],'\n- '+failures.join('\n- '));
 console.log('quick-peek-qa: PASS');
})().catch(e=>{console.error(e.message);process.exit(1)});
