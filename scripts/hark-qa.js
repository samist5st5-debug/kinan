'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const H=require('../electron/hark-panel.js');
assert.equal(H.HARK_PARTITION,'persist:hark');
assert.equal(H.HARK_URL,'https://app.hark.com/');
const win={width:1440,height:900};
// First open: bottom left at the normal size, inside the window.
assert.deepEqual(H.defaultCardRect(win),{x:28,y:900-70-520,width:360,height:520});
assert.deepEqual(H.defaultCardRect({width:1000,height:500}),{x:28,y:44,width:360,height:456},'a short window shrinks the card, never the reverse, and keeps it under the tab strip (window controls stay reachable)');
assert.deepEqual(H.defaultCardRect({width:560,height:400}),{x:28,y:44,width:360,height:356},'the 560x400 minimum window: under the tab strip');
assert.deepEqual(H.clampCardRect({x:0,y:0,width:360,height:520},{width:900,height:639}),{x:0,y:44,width:360,height:520},'below 640px a card dragged to the top stops under the tab strip');
assert.deepEqual(H.clampCardRect({x:0,y:0,width:360,height:520},{width:900,height:640}),{x:0,y:0,width:360,height:520},'640px and taller: unchanged');
assert.deepEqual(H.defaultCardRect({width:200,height:150}),{x:0,y:37,width:200,height:113},'a tiny window still fits the card');
// Moving never leaves the window.
assert.deepEqual(H.clampCardRect({x:-50,y:-9,width:360,height:520},win),{x:0,y:0,width:360,height:520});
assert.deepEqual(H.clampCardRect({x:5000,y:5000,width:360,height:520},win),{x:1080,y:380,width:360,height:520});
assert.deepEqual(H.clampCardRect({x:Number.NaN,y:undefined,width:Number.NaN,height:null},win),{x:0,y:0,width:360,height:520},'bad numbers fall back to the default size');
// Resizing keeps the opposite edges, respects the minimum and the window.
const base={x:100,y:100,width:360,height:520};
assert.deepEqual(H.resizeCardRect(base,'r',40,0,win),{x:100,y:100,width:400,height:520});
assert.deepEqual(H.resizeCardRect(base,'l',-40,0,win),{x:60,y:100,width:400,height:520},'the right edge stays put when the left edge moves');
assert.deepEqual(H.resizeCardRect(base,'b',0,60,win),{x:100,y:100,width:360,height:580});
assert.deepEqual(H.resizeCardRect(base,'br',20,-10,win),{x:100,y:100,width:380,height:510});
assert.deepEqual(H.resizeCardRect(base,'l',500,0,win),{x:160,y:100,width:300,height:520},'minimum width, right edge fixed');
assert.deepEqual(H.resizeCardRect(base,'br',-500,-500,win),{x:100,y:100,width:300,height:360},'minimum size');
assert.deepEqual(H.resizeCardRect(base,'br',5000,5000,win),{x:0,y:0,width:1440,height:900},'never larger than the window');
// The Hark page sits inside the frame: bar on top, thin edges at the sides, grip at the bottom.
assert.deepEqual(H.harkViewRect({x:28,y:310,width:360,height:520}),{x:34,y:346,width:348,height:470});
// Collapsed card: a 48px bubble at the card's bottom left; expanding puts the card's corner where the bubble is.
const cardBox={x:28,y:310,width:360,height:520};
assert.deepEqual(H.bubbleFromCard(cardBox,win),{x:28,y:782,width:48,height:48});
assert.deepEqual(H.clampBubbleRect({x:5000,y:-20},win),{x:1392,y:0,width:48,height:48},'the bubble stays inside the window');
assert.deepEqual(H.cardFromBubble({x:100,y:700,width:48,height:48},cardBox,win),{x:100,y:228,width:360,height:520});
assert.deepEqual(H.cardFromBubble({x:100,y:100,width:48,height:48},cardBox,win),{x:100,y:0,width:360,height:520},'an expanded card is clamped into the window');
// Links opened from Hark: sign-in flows stay pop-ups, everything else becomes a normal tab.
assert.equal(H.classifyLink({url:'https://example.com/article'}),'tab');
assert.equal(H.classifyLink({url:'https://www.google.com/search?q=x',disposition:'foreground-tab'}),'tab');
assert.equal(H.classifyLink({url:'https://accounts.google.com/o/oauth2/v2/auth?client_id=1'}),'popup');
assert.equal(H.classifyLink({url:'https://accounts.google.com/signin/v2/identifier'}),'popup');
assert.equal(H.classifyLink({url:'https://appleid.apple.com/auth/authorize'}),'popup');
assert.equal(H.classifyLink({url:'https://login.microsoftonline.com/common/oauth2/authorize'}),'popup');
assert.equal(H.classifyLink({url:'https://service.example/connect?client_id=a&redirect_uri=https%3A%2F%2Fapp.hark.com%2Fcb'}),'popup','an OAuth request is a pop-up');
assert.equal(H.classifyLink({url:'https://pay.example/checkout',features:'popup=yes,width=500,height=600'}),'popup','a script-opened window with features stays a pop-up');
assert.equal(H.classifyLink({url:'javascript:alert(1)'}),'deny');
assert.equal(H.classifyLink({url:'file:///C:/Windows/win.ini'}),'deny');
assert.equal(H.classifyLink({url:'not a url'}),'deny');
assert.equal(H.isHarkShortcut({type:'keyDown',control:true,shift:true,key:'H'}),true);
assert.equal(H.isHarkShortcut({type:'keyDown',control:true,shift:true,alt:true,key:'h'}),false);
// The User-Agent scrubber used by Hark lives in browser-agent.js (one implementation, not two).
assert.equal(require('../electron/browser-agent.js').browserAgent('Mozilla/5.0 Chrome/140 Electron/44.9.3 Safari/537'),'Mozilla/5.0 Chrome/140 Safari/537');
// Hark must look like every other tab to Google sign-in, and be a customizable toolbar item.
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),app=appSource(),experience=read('ui/kinan-experience.js'),kept=require('../electron/ui-preferences.js').sanitizeUiPreferences({dashboardLayout:{toolbarItems:['hark']}}),html=read('ui/index.html');
assert(main.includes("preload:path.join(__dirname,'page-preload.js')")&&main.includes('webPreferences:harkWebPreferences(p)'),'Hark view and its sign-in popup must use the page preload (passkey guard, Chrome hints)');
assert(main.includes('normalizeClientHints(wc.session,process.versions.chrome)'),'Hark session must send the same Client Hints as tabs');
assert(app.includes("hark:$('harkToggle')")&&app.includes("OPTIONAL_TOOLBAR_ITEMS=[...DEFAULT_TOOLBAR_ITEMS,'history','bookmarks','settings']"),'Hark button must be a toolbar item');
assert(experience.includes("['hark','kxToolbarHark',\"hark\"]")&&kept.dashboardLayout.toolbarItems.includes('hark'),'Hark must be listed in toolbar customization and allowed by the preference whitelist');
// One card for the whole window: no docked panel, no second Home-only card.
assert(main.includes('function ensureHarkCard(p)')&&main.includes("onPage('kinan:hark-card-move'")&&main.includes("onPage('kinan:hark-card-resize'"),'The Hark card must be moved and resized by its frame');
assert(!main.includes('layoutHark')&&!main.includes('harkFloat')&&!main.includes('hark-float'),'The docked panel and the Home-only card were replaced by one card');
assert(html.includes('id="harkHome"')&&!html.includes('id="harkFloat"'),'Home keeps only the round button; the card is shared');
assert(app.includes('[$(\'harkToggle\'),$(\'harkHome\')]'),'The toolbar icon and the Home button toggle the same card');
assert(main.includes("p.harkCard")&&/const card=p\.harkCard,cardShown/.test(main),'The card position lives in the main process');
assert(main.includes('syncHarkHole(')&&app.includes('function applyHarkHole(rect)')&&read('ui/browser-management.css').includes('html.hark-hole,html.hark-hole body{background:transparent!important}'),'While a panel is open on Home the card shows through a hole in the shell');
assert(main.includes('HARK.classifyLink(details)')&&main.includes("if(kind==='tab'){setImmediate(()=>{if(!resources.signal.aborted&&!p.win.isDestroyed())newTab(p,details.url,false,null,{route:true})})"),'Hark links open as normal tabs; only sign-in flows are pop-ups');
assert(main.includes("onPage('kinan:hark-card-collapse'")&&main.includes('function setHarkCollapsed(p,collapsed)'),'The card can collapse to a bubble');
assert(read('ui/hark-card.html').includes('id="min"')&&read('ui/hark-card.html').includes('id="bubble"'),'The frame has a minimize button and a bubble');
const css=read('ui/experience-v2.css');
assert(css.includes('.tab-overflow-menu button:hover,.tab-overflow-menu button:focus-visible')&&css.includes('.bookmark-bar-menu button:hover,.bookmark-bar-menu button:focus-visible'),'Tab list and bookmark folder menu highlight the item under the pointer');
{const card=read('ui/hark-card.html'),script=read('ui/hark-card.js');for(const id of ['title','min','pop','close','bar','bubble'])assert(card.includes('id="'+id+'"'),'Frame element #'+id+' is missing, so the script would throw and nothing would respond');assert((card.match(/<button/g)||[]).length===3&&(card.match(/<\/button>/g)||[]).length===3,'Frame buttons must be balanced');assert(script.includes("$('pop').addEventListener"),'pop is wired')}
console.log('OK Hark card: geometry (default, move, resize, bubble, limits), link routing, identity, toolbar item, one shared card, hole under panels, menu hover.');
