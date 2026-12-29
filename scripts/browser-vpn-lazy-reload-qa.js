'use strict';
// In-browser VPN, lazy reload after a route change (electron/vpn/browser-vpn.js): on connect and disconnect only
// the pages in front (the active tab of each window, both panes of a split view) and tabs playing sound reload at
// once; every other web page is marked stale and reloads once when it is shown. Fake webContents, Node only.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createBrowserVpn}=require('../electron/vpn/browser-vpn.js');
const root=path.join(__dirname,'..');

let nextId=1;
function page(url,{shown=false,audible=false}={}){
 const handlers={};
 return {id:nextId++,url,shown,audible,reloads:0,destroyed:false,policy:'',
  setWebRTCIPHandlingPolicy(v){this.policy=v},getURL(){return this.url},reload(){this.reloads++},
  isDestroyed(){return this.destroyed},isCurrentlyAudible(){return this.audible},
  on(name,fn){(handlers[name]||=[]).push(fn);return this},
  once(name,fn){const wrap=(...a)=>{handlers[name]=handlers[name].filter(f=>f!==wrap);fn(...a)};return this.on(name,wrap)},
  emit(name,...a){for(const fn of [...(handlers[name]||[])])fn(...a)},
  listeners(name){return (handlers[name]||[]).length},
  destroy(){this.destroyed=true;this.emit('destroyed')}};
}
function make(contents){
 const ses={rules:null,setProxy(c){this.rules=c},closeAllConnections(){},clearHostResolverCache(){}};
 const tunnel={available:()=>true,async start(){return {port:4567,username:'kinanuser01',password:'p'.repeat(32)}},async stop(){}};
 const vpn=createBrowserVpn({tunnel,register:async()=>({}),loadAccount:()=>({}),saveAccount:()=>true,sessions:()=>[ses],
  contents:()=>contents,confirmTerms:async()=>true,verify:async()=>true,isShown:wc=>wc.shown});
 return {vpn,ses};
}

(async()=>{
 // Connect: only the shown pages (one window's active tab, both panes of another window's split) and the audible tab reload.
 const active=page('https://a.example/',{shown:true}),paneA=page('https://b.example/',{shown:true}),paneB=page('http://c.example/',{shown:true});
 const music=page('https://music.example/',{audible:true}),back1=page('https://chat.example/'),back2=page('https://mail.example/');
 const local=page('kinan://home'),file=page('file:///kinan/hark.html'),gone=page('https://gone.example/');
 const contents=[active,paneA,paneB,music,back1,back2,local,file,gone];
 const t=make(contents);
 assert.deepEqual(await t.vpn.connect({primary:t.ses}),{ok:true,status:'connected'});
 for(const wc of [active,paneA,paneB])assert.equal(wc.reloads,1,'a page in front reloads at once: '+wc.url);
 assert.equal(music.reloads,1,'a tab playing sound reloads at once');
 for(const wc of [back1,back2,gone])assert.equal(wc.reloads,0,'a background page is not reloaded on connect: '+wc.url);
 assert.equal(local.reloads,0);assert.equal(file.reloads,0,'non-web pages are never reloaded');
 assert.equal(t.vpn.staleCount(),3,'the three background web pages are marked stale, nothing else');
 assert.equal(back1.policy,'disable_non_proxied_udp','the WebRTC policy still reaches background pages at once');

 // Showing a marked tab reloads it once; showing it again does nothing.
 const realReload=back1.reload;back1.reload=()=>{throw Error('fixture reload not scheduled')};
 assert.equal(t.vpn.pageShown(back1),false,'reload scheduling failure is not success');
 assert.equal(t.vpn.staleCount(),3,'scheduling failure preserves the pending reload');
 back1.reload=realReload;
 assert.equal(t.vpn.pageShown(back1),true);assert.equal(back1.reloads,1,'a stale page reloads when it is shown');
 assert.equal(t.vpn.pageShown(back1),false);assert.equal(back1.reloads,1,'and only once');
 assert.equal(t.vpn.pageShown(active),false);assert.equal(active.reloads,1,'showing a page that was never marked does not reload it');
 assert.equal(t.vpn.pageShown(local),false);assert.equal(local.reloads,0,'non-web pages are ignored when shown');

 // A destroyed page drops its mark and is never touched again.
 gone.destroy();
 assert.equal(t.vpn.pageShown(gone),false);assert.equal(gone.reloads,0,'a destroyed page is ignored');

 // A second route change (disconnect) before back2 is shown: still a single reload when it is shown.
 assert.deepEqual(await t.vpn.disconnect(),{ok:true,status:'disconnected'});
 assert.equal(active.reloads,2,'the page in front reloads on disconnect too');assert.equal(music.reloads,2);
 assert.equal(back1.reloads,1,'a background page is not reloaded on disconnect');assert.equal(back2.reloads,0);
 assert.equal(back2.listeners('did-start-navigation'),1,'a page marked twice is watched once');
 assert.equal(t.vpn.pageShown(back2),true);assert.equal(back2.reloads,1,'two route changes before it was shown: one reload');
 assert.equal(t.vpn.pageShown(back2),false);assert.equal(back2.reloads,1);

 // A page that navigates by itself (main frame, new document) drops its mark; a same-document or subframe navigation keeps it.
 await t.vpn.connect({primary:t.ses});
 assert(t.vpn.staleCount()>=2,'back1 and back2 are stale again after reconnect');
 back1.emit('did-start-navigation',{url:'https://chat.example/x',isMainFrame:true,isSameDocument:true});
 back1.emit('did-start-navigation',{url:'https://ads.example/',isMainFrame:false,isSameDocument:false});
 back1.emit('did-start-navigation',{},'https://chat.example/y',true,true);
 assert.equal(t.vpn.pageShown(back1),true,'pushState and subframe navigations keep the mark');assert.equal(back1.reloads,2);
 await t.vpn.disconnect();
 back1.emit('did-start-navigation',{url:'https://chat.example/next',isMainFrame:true,isSameDocument:false});
 back1.emit('did-fail-provisional-load',{},-3,'ERR_ABORTED','https://chat.example/next',true);
 assert.equal(back1.reloads,2,'a failed user navigation does not trigger automatic retries');
 assert.equal(t.vpn.pageShown(back1),true,'a failed provisional navigation preserves the mark');
 assert.equal(back1.reloads,3);
 back2.emit('did-start-navigation',{},'https://mail.example/next',false,true);
 back2.emit('did-navigate',{},'https://mail.example/next');
 assert.equal(t.vpn.pageShown(back2),false,'a committed main-frame navigation clears the matching mark');assert.equal(back2.reloads,1);

 // A tab that comes to the front between route changes reloads with the next change, and loses its mark.
 back2.shown=true;await t.vpn.connect({primary:t.ses});
 assert.equal(back2.reloads,2,'a page now in front reloads at once');
 assert.equal(t.vpn.pageShown(back2),false,'and is not reloaded a second time when shown');

 // A sleeping tab has no page in contents(): woken, it is a new webContents that is not marked (no double reload).
 const woken=page('https://chat.example/');
 assert.equal(t.vpn.pageShown(woken),false);assert.equal(woken.reloads,0,'a woken tab loads fresh and is not reloaded again');

 // Without isShown every web page counts as shown (the behaviour before the lazy reload, kept for other callers).
 const eagerPage=page('https://x.example/');
 const eager=createBrowserVpn({tunnel:{available:()=>true,async start(){return {port:1,username:'u',password:'p'.repeat(32)}},async stop(){}},
  register:async()=>({}),loadAccount:()=>({}),saveAccount:()=>true,sessions:()=>[],contents:()=>[eagerPage],confirmTerms:async()=>true,verify:async()=>true});
 await eager.connect({primary:{}});assert.equal(eagerPage.reloads,1);assert.equal(eager.staleCount(),0);

 // The main process wiring: the tab-activation path tells the VPN which pages it showed, and the setup says which pages are in front.
 const layout=fs.readFileSync(path.join(root,'electron/view-layout.js'),'utf8');
 assert(/onPageShown=\(\)=>undefined/.test(layout)&&/onPageShown\(shown\)/.test(layout),'showTab reports the pages it shows (target and split pane)');
 const main=fs.readFileSync(path.join(root,'electron/main.js'),'utf8');
 assert(main.includes('onPageShown:wc=>browserVpn?.pageShown?.(wc)'),'main wires showTab to the VPN lazy reload');
 const setup=fs.readFileSync(path.join(root,'electron/vpn/browser-vpn-setup.js'),'utf8');
 assert(/isShown:wc=>\{/.test(setup)&&setup.includes('p.split?.ids?.includes(p.activeId)'),'the setup counts the active tab and both split panes as shown');

 console.log('PASS VPN lazy reload: on connect/disconnect only the pages in front (split panes included) and audible tabs reload; background pages are marked and reload once when shown, even after two route changes; self-navigation and destroy clear the mark; non-web and woken pages are untouched.');
})().catch(e=>{console.error(e);process.exit(1)});
