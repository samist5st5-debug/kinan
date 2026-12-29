'use strict';
// Static checks for the spatial canvas «اللوح المكاني». Node only; the behaviour itself
// is checked in real Electron by scripts/spatial-canvas-runtime.js (npm run check:canvas).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const js=read('ui/canvas.js'),css=read('ui/canvas.css'),i18n=read('ui/i18n.js'),ipc=read('electron/canvas-ipc.js');

// Strings: every key the board uses exists once in Arabic and once in English; Arabic has no Latin letters.
const COLORS=JSON.parse(js.match(/const COLORS=(\[[^\]]*\])/)[1].replace(/'/g,'"'));
const presetKeys=[...js.matchAll(/(?:work|study|shop):'(cv[A-Za-z]+)'/g)].map(m=>m[1]);
const keys=new Set([...[...js.matchAll(/tr\('([A-Za-z]+)'/g)].map(m=>m[1]),...presetKeys,...COLORS.map(c=>'tabColor_'+c)]);
assert(keys.size>20,'too few canvas strings found ('+keys.size+')');
for(const key of keys){
 const found=[...i18n.matchAll(new RegExp('"'+key+'":\\s*"([^"]*)"','g'))].map(m=>m[1]);
 assert.equal(found.length,2,key+' must exist once in Arabic and once in English (found '+found.length+')');
 assert(!/[A-Za-z]/.test(found[0].replace(/\{[a-z]+\}/g,'')),key+': Latin letters in the Arabic text'); // {n} placeholders are not words
 assert(found[1].trim(),key+': English text missing');
}
// Dynamic keys are built only from known pieces (a missing key throws in I18N.t and stops the menu half drawn).
for(const m of js.matchAll(/tr\('([A-Za-z_]+)'\+/g))assert.equal(m[1],'tabColor_','unchecked dynamic string key '+m[1]);

// Theme variables only, nothing from the internet, no colour input.
const cssNoComments=css.replace(/\/\*[\s\S]*?\*\//g,'');
assert(!/#[0-9a-f]{3,8}\b/i.test(cssNoComments),'ui/canvas.css: hand-written hex colour (use theme variables)');
assert(!/\b(?:rgb|rgba|hsl|hsla)\(\s*\d/i.test(cssNoComments),'ui/canvas.css: hand-written colour function (use theme variables)');
for(const [f,src] of [['ui/canvas.js',js],['ui/canvas.css',css]]){
 assert(!/https?:\/\//i.test(src.replace(/\/\/[^\n]*/g,'')),f+': internet address in the code');
 assert(!/type\s*=\s*['"]?color/i.test(src),f+': input type=color is not allowed (use group-colors swatches)');
}
assert(/<script[^>]+canvas\.js/.test(read('ui/index.html'))&&/canvas\.css/.test(read('ui/index.html')),'ui/index.html must load canvas.js and canvas.css');

// IPC: every canvas channel goes through main's handle() (p = the sender's own window), has a policy entry and a
// preload method; canvas-save is refused for private windows.
const channels=[...ipc.matchAll(/handle\('(canvas-[a-z-]+)',(?:async\s*)?\(?p\b/g)].map(m=>m[1]);
assert(channels.length>=4,'canvas channels not found in canvas-ipc.js');
assert(!/ipcMain\./.test(ipc),'canvas-ipc.js must use handle(), not ipcMain directly');
const policy=read('electron/channel-policy.js'),preload=read('electron/preload.js'),contract=read('scripts/contracts/private-channels.json');
for(const ch of channels){
 assert(new RegExp("'"+ch+"':\\{").test(policy),ch+': no channel-policy entry');
 assert(preload.includes("'"+ch+"'"),ch+': not in the preload method list');
 assert(contract.includes('"'+ch+'"'),ch+': not in scripts/contracts/private-channels.json');
}
assert(/'canvas-save':\{private:'deny'/.test(policy),'canvas-save must be denied in private windows');
// canvas-export writes only a PNG data URL, to the path the person picks in the save dialog.
assert(/data\.startsWith\(PNG_PREFIX\)/.test(ipc)&&/showSaveDialog\(p\.win/.test(ipc),'canvas-export must take only a PNG and ask where to save it');
assert(/registerCanvasIpc\(/.test(read('electron/main.js')),'registerCanvasIpc is not called from main.js');
// A deleted group takes its frame with it (no empty «مجموعة جديدة» frame left behind, and the board is saved without it);
// canvas-state lists every window's groups so a frame of a group in another window is kept. Behaviour: the runtime
// check «deleting a group removes its frame completely» in scripts/spatial-canvas-runtime.js.
{const sync=js.slice(js.indexOf('function syncFrames(){'),js.indexOf('function around('));
 assert(sync.length>100,'syncFrames not found in ui/canvas.js');
 assert(!/f\.groupId=null/.test(sync),'syncFrames must remove the frame of a deleted group, not keep it as an empty plain frame');
 assert(/b\.frames=b\.frames\.filter\(/.test(sync)&&/seenGroups/.test(sync)&&/otherGroups/.test(sync),'syncFrames must drop frames of groups this window had or that no window has');
 assert(/return b\.frames\.length<before/.test(sync)&&/const dropped=syncFrames\(\)/.test(js)&&/if\(dropped\)save\(\)/.test(js),'a dropped frame must be saved away too');
 assert(/groupIds:Array\.isArray\(ids\)\?ids:null/.test(ipc),'canvas-state must return every window\'s group ids');
 assert(/allGroupIds:\(\)=>\[\.\.\.profiles\.values\(\)\]/.test(read('electron/main.js')),'main.js must pass allGroupIds to registerCanvasIpc')}
// Tab ids inside canvas-group are looked up in the sender's own tabs only.
assert(/ids\.map\(id=>p\.tabs\.find/.test(ipc),'canvas-group must resolve tab ids in the sender window only');

// Store validator.
const CANVAS=require('../electron/canvas-store.js');
assert.deepEqual(CANVAS.normalize(null),CANVAS.defaults(),'junk must give the default boards');
assert.deepEqual(CANVAS.defaults().boards.map(b=>b.preset),['work','study','shop'],'default boards: work, study, shop');
{const n=CANVAS.normalize({active:'x',boards:[{id:'x',name:'A\u0000b',cards:{'kabcdef012345':{x:'5',y:1e9,w:1,h:99999,u:'https://a.example/'},'bad\u0001key':{x:1}},frames:[{id:'f1',groupId:'g1',color:'nope',x:0,y:0,w:10,h:10}]}]});
 const b=n.boards[0];assert.equal(b.name,'Ab');assert.deepEqual(Object.keys(b.cards),['kabcdef012345'],'control characters in a key are dropped');
 const c=b.cards.kabcdef012345;assert.deepEqual([c.x,c.y,c.w,c.h,c.u],[5,1e6,140,1800,'https://a.example/'],'card rectangle clamped, address kept');
 assert.equal(b.frames[0].color,'blue');assert(b.frames[0].w>=200&&b.frames[0].h>=160,'frame minimum size')}
{const b=CANVAS.normalize({boards:[{id:'w',arrows:[{id:'a1',from:'c:kabcdef012345',to:'n:n1'},{id:'a2',from:'x:1',to:'c:k'},{id:'a3',from:'f:f1',to:'f:f1'},{id:'bad id!',from:'f:a',to:'f:b'}]}]}).boards[0];
 assert.deepEqual(b.arrows.map(a=>a.id),['a1'],'arrows: only valid refs between two different items are kept')}
{const b=CANVAS.normalize({boards:[{id:'w',notes:[{id:'n1',x:1,y:2,text:'سطر\nline\u0001',color:'pink'},{id:'n2',color:'nope'},{text:'no id'}]}]}).boards[0];
 assert.deepEqual(b.notes.map(n=>[n.id,n.text,n.color,n.w,n.h]),[['n1','سطر\nline','pink',240,170],['n2','','yellow',240,170]],'notes: id required, new lines kept, control characters dropped, default colour and size')}
{const b=CANVAS.normalize({boards:[{id:'w',links:[{id:'l1',url:'https://a.example/x',title:'A'},{id:'l2',url:'javascript:alert(1)'},{id:'l3',url:'file:///c:/x'}]}]}).boards[0];
 assert.deepEqual(b.links.map(l=>[l.id,l.url,l.w,l.h]),[['l1','https://a.example/x',280,120]],'links: http(s) only')}
assert(/text\/uri-list/.test(js)&&/text\/x-kinan-link/.test(js)&&/addEventListener\('drop',onDrop\)/.test(js),'the board must take any link drag (uri-list, plain text, x-kinan-link)');
assert.equal(CANVAS.valid({boards:[]}),false);assert.equal(CANVAS.valid({boards:Array(21).fill({})}),false);assert.equal(CANVAS.valid({boards:[{}]}),true);

// Stable card keys: a tab gets a canvasKey, it is sent to the shell, saved in the session and read back on restore.
const tabsSrc=read('electron/tabs-controller.js'),mainSrc=read('electron/main.js'),winSrc=read('electron/window-controller.js');
assert(/canvasKey:'k'\+/.test(tabsSrc),'newTab must give each tab a canvasKey');
assert.equal((mainSrc.match(/canvasKey:t\.canvasKey\|\|''/g)||[]).length,2,'canvasKey must reach the shell and the saved session');
assert(/savedTab\.canvasKey/.test(winSrc)&&/\^k\[0-9a-f\]\{12\}\$/.test(winSrc),'a restored tab must take its saved canvasKey (checked)');
assert(/function adopt\(/.test(js),'cards of tabs that are not open must be kept and adopted by address');

// Headings and image clips (mock's «نص» / «صورة» tools): validated by the store, images only as data URLs, in budget.
{const CS=require('../electron/canvas-store.js'),png='data:image/png;base64,iVBORw0KGgo=';
 const b=CS.normalize({boards:[{id:'w',texts:[{id:'t1',text:'عنوان\u0000'+'x'.repeat(400)}],images:[{id:'i1',src:png,from:'a.example',url:'https://a.example/'},{id:'i2',src:'https://evil.example/x.png'},
  {id:'i3',src:'data:image/svg+xml;base64,PHN2Zz4='},{id:'i4',src:png,url:'javascript:alert(1)'}],arrows:[{id:'a1',from:'t:t1',to:'i:i1'}]}]}).boards[0];
 assert.equal(b.texts[0].text.length,300,'heading text is cleaned and capped');assert(!b.texts[0].text.includes('\u0000'));
 assert.deepEqual(b.images.map(i=>i.id),['i1','i4'],'only PNG/JPEG/WebP data URLs are kept as images');assert.equal(b.images[1].url,'','image source address is http(s) only');
 assert.equal(b.arrows.length,1,'arrows may join headings and images');
 const big='data:image/jpeg;base64,'+'A'.repeat(CS.MAX_IMAGE);assert.equal(CS.normalize({boards:[{id:'w',images:[{id:'i',src:big}]}]}).boards[0].images.length,0,'an image over MAX_IMAGE is dropped');
 const part='data:image/jpeg;base64,'+'A'.repeat(600000),many=Array.from({length:12},(_,i)=>({id:'i'+i,src:part}));
 const kept=CS.normalize({boards:[{id:'a',images:many.slice(0,6)},{id:'b',images:many.slice(6)}]}).boards.reduce((n,x)=>n+x.images.length,0);
 assert(kept<12&&kept>=9,'all boards together stay within IMAGE_BUDGET ('+kept+')');
 assert(/IMAGE_BUDGET=6000000/.test(js)&&/MAX_IMAGE=700000/.test(js)&&CS.IMAGE_BUDGET===6000000&&CS.MAX_IMAGE===700000,'shell and store use the same image limits');
 assert(/toDataURL\('image\/jpeg'/.test(js)&&/1280\/Math\.max/.test(js),'clips are shrunk in the shell before saving');
 for(const kind of ['texts','images'])assert(js.includes(kind+"'"),'board.'+kind+' handled in canvas.js');
 for(const cls of ['.cv-text','.cv-text-body','.cv-clip','.cv-clip-img','.cv-clip-cap'])assert(css.includes(cls+'{'),'style for '+cls);
 assert(/for\(const t of b\.texts\|\|\[\]\)\{const el=elOf\('t:'/.test(js)&&/for\(const m of b\.images\|\|\[\]\)\{const el=elOf\('i:'/.test(js),'PNG export draws headings and image clips');
}
// Backup (electron/backup.js): boards travel; restore fills empty boards, adds others as copies, never twice.
{const B=require('../electron/backup.js'),CS=require('../electron/canvas-store.js'),S=require('../electron/saved-sessions.js');
 const web=u=>/^https?:/.test(u),v={webUrl:web,cleanName:x=>String(x||''),sessions:l=>S.normalizeSessions(l,web),notes:x=>x&&typeof x==='object'&&!Array.isArray(x)?x:{},sites:x=>Array.isArray(x)?x:[],
  readerPrefs:x=>x,shortcuts:x=>x,canvas:CS.normalize};
 const full={...CS.defaults().boards[0],cards:{k0123456789ab:{x:10,y:20,w:300,h:200,u:'https://a.example/'}},notes:[{id:'n1',x:0,y:0,w:240,h:170,color:'yellow',text:'شراء\nBuy'}],
  links:[{id:'l1',x:5,y:5,w:280,h:120,url:'https://b.example/',title:'B'}],arrows:[{id:'a1',from:'c:k0123456789ab',to:'n:n1'}]};
 const mine={canvas:{active:'work',boards:[full,{...CS.defaults().boards[1]},{id:'own',name:'Mine',preset:'',cards:{},frames:[],notes:[{id:'n9',text:'x'}]}]}};
 const file=JSON.parse(JSON.stringify(B.build(mine,{now:0})));
 assert.deepEqual(CS.normalize(file.canvas),CS.normalize(mine.canvas),'backup export carries store.canvas');
 assert.equal(B.build({},{now:0}).canvas,undefined,'no canvas key when the profile has no boards');
 const fresh=B.plan({},file,v);assert.equal(B.summary(fresh).boards,2,'a new profile takes the backup board with content and the extra board');
 const restored=CS.normalize(B.apply({},fresh,v).canvas);
 assert.deepEqual(restored.boards.find(b=>b.id==='work'),CS.normalize({boards:[full]}).boards[0],'the empty preset board takes the backup board as it was');
 assert(restored.boards.some(b=>b.id==='own'),'a board missing here is added');
 assert.equal(B.summary(B.plan({canvas:restored},file,v)).boards,0,'restoring twice adds nothing');
 const other={canvas:{active:'work',boards:[{...full,notes:[{id:'n2',text:'other'}]}]}};
 const p2=B.plan(other,file,v),c2=CS.normalize(B.apply(other,p2,v).canvas);
 assert(c2.boards.some(b=>b.id==='work'&&b.notes[0].text==='other')&&c2.boards.some(b=>b.id==='work-r2'&&b.notes[0].text==='شراء\nBuy'),'a used board id is never overwritten: the backup board comes in as a copy');
 assert.equal(B.summary(B.plan({canvas:c2},file,v)).boards,0,'the copy is not added again');
 const hostile=B.plan({},{format:'kinan-backup',version:1,canvas:{boards:[{id:'x',links:[{id:'l',url:'javascript:alert(1)'}],cards:{'k\u0000':{}},notes:[{id:'n',text:'ok'}]}]}},v);
 const hb=hostile.boards[0].board;assert(hb.links.length===0&&!Object.keys(hb.cards).length&&hb.notes.length===1,'restored boards go through the canvas store validator');
 assert(/\['boards','canvasTitle'\]/.test(read('electron/backup-ipc.js')),'the restore question counts the boards');
 assert(/canvas:require\('\.\/canvas-store\.js'\)\.normalize/.test(mainSrc),'main.js gives backup the canvas validator');
 // Named sessions keep the card key, and a session opened next to its own open tabs gets fresh keys.
 const win={activeId:1,groups:[],tabs:[{id:1,url:'https://a.example/',canvasKey:'k0123456789ab'},{id:2,url:'https://b.example/',canvasKey:'bad'}]};
 const snap=S.snapshot(win,{allowedUrl:web});
 assert.deepEqual(snap.tabs.map(t=>t.canvasKey),['k0123456789ab',undefined],'a named session saves the checked canvasKey');
 assert.equal(S.normalizeSessions([{id:'s',name:'S',window:snap}],web)[0].window.tabs[0].canvasKey,'k0123456789ab','and reads it back');
 assert(/!\[\.\.\.profiles\.values\(\)\]\.some\(o=>o\.tabs\.some\(x=>x\.canvasKey===savedTab\.canvasKey\)\)/.test(winSrc),'a reopened named session never gives two open tabs one card key');
}

// The board covers the title bar's drag area: without this Windows takes a real mouse click on its bar to move the
// window. Synthetic clicks (the Electron runtime) never see this, so it is checked here.
assert(/\.kinan-canvas,\.kinan-canvas \*\{-webkit-app-region:no-drag\}/.test(css),'the board and all it holds are outside the window drag area');

// The board button has its own icon (two free cards joined by an arrow): the four squares read as Extensions.
assert(/id="canvasToolbar"[^\n]*<i data-icon="canvas"><\/i>/.test(read('ui/index.html'))&&read('ui/kinan-icons.js').includes('"canvas":['),'the board button uses the canvas icon');

// The board button is one of the toolbar icons of Customize: placed, hidden and dragged like the others, and shown
// once to a profile saved before it.
{const app=read('ui/app.js'),kx=read('ui/kinan-experience.js');
 for(const [name,re] of [['KNOWN_TOOLBAR_ITEMS',/const KNOWN_TOOLBAR_ITEMS=\[[^\]]*'canvas'/],['DEFAULT_TOOLBAR_ITEMS',/const DEFAULT_TOOLBAR_ITEMS=\[[^\]]*'canvas'/],
  ['toolbarNodes',/const toolbarNodes=\(\)=>\(\{[^}]*canvas:\$\('canvasToolbar'\)/],['one-time show',/kinan-canvas-toolbar-v1/]])assert(re.test(app),'ui/app.js '+name+' must include the board button');
 assert(/const toolbar=\[[^\]]*'canvas'/.test(kx)&&/'hark','canvas'\];/.test(kx),'ensure() keeps the board button and has it by default');
 assert(kx.includes("['canvas','canvasTitle',\"canvas\"]"),'Customize lists the board icon');
 assert(require('../electron/ui-preferences.js').sanitizeUiPreferences({dashboardLayout:{toolbarItems:['canvas'],toolbarSides:{canvas:'nav'}}}).dashboardLayout.toolbarItems[0]==='canvas','the saved profile keeps it');}
// ---- review additions (the six development items) ----------------------------------------------------------
// 1. Board tabs and named sessions: opening, closing and saving a board's tabs, and a dragged tab as a card.
for(const ch of ['canvas-open-tabs','canvas-close-tabs','canvas-save-session'])assert(channels.includes(ch),ch+' missing from canvas-ipc.js');
assert(/newTab\(p,url,false\)/.test(ipc)&&/closeTab\(p,id,false\)/.test(ipc),'board tabs are opened and closed in the sender window');
assert(/SAVED_SESSIONS\.snapshot/.test(ipc)&&/SAVED_SESSIONS\.add/.test(ipc),'a board saved as a session uses the session store');
assert(/canvasOpenTabs|canvasOpenTabs/.test(js)&&/canvasCloseTabs/.test(js)&&/canvasSaveSession/.test(js),'the board calls the three board-tab channels');
assert(/text\/x-kinan-tab/.test(require('./ui-source.js').partSource('app-events.js'))&&/text\/x-kinan-tab/.test(js),'a tab dragged from the strip lands on the board as a link card');
// 2. History no longer copies picture data; the polling signature is numeric.
assert(/undo\.push\(pooled\(data\)\)/.test(js)&&/function pooled\(/.test(js)&&/function unpooled\(/.test(js),'undo keeps picture data in one pool');
assert(!/undo\.push\(clone\(data\)\)/.test(js)&&!/before:clone\(data\)/.test(js),'no history entry clones picture data URLs');
assert(!/JSON\.stringify\(\[tabsNow\(\)/.test(js),'the board must not build a JSON copy of every tab twice a second');
assert(/setInterval\(\(\)=>\{if\(!open/.test(js)&&/\.length\)\.join/.test(js),'the tab-strip poll uses a short numeric signature');
// 3. Pictures near the viewport, refreshed lazily for the cards that are visible.
assert(/function visibleCards\(/.test(js)&&/function paintPictures\(/.test(js)&&/function refreshPictures\(/.test(js),'the board paints and refreshes pictures lazily');
assert(/canvasSnapshot\(\{tabIds:/.test(js)&&/payload\?\.tabIds/.test(ipc),'the picture request names the visible tabs only');
assert(/\.cv-pic:not\(\[src\]\)/.test(css),'a card waiting for its picture draws no broken image');
// 4. Find and fly-to, tidy, and folded frames.
for(const fn of ['applyFind','flyTo','showHit','openFind','closeFind','tidy','toggleFold','focusNeighbour'])assert(new RegExp('function '+fn+'\\(').test(js),'missing board function '+fn);
assert(/ctrl&&letter==='f'/.test(js),'Ctrl+F opens find');
assert(/cv-find/.test(css)&&/cv-dim/.test(css)&&/cv-frame\.collapsed/.test(css)&&/cv-fold/.test(css),'find, dim and folded frames are styled');
assert(/data-fold/.test(js),'a folded frame has its own control');
// 5. Spatial keyboard navigation and announcements.
assert(/focusNeighbour\(k\)/.test(js)&&/e\.altKey/.test(js),'plain arrows navigate, Alt+arrows move');
assert(/aria-live/.test(js)&&/cv-live/.test(css)&&/const announce=/.test(js),'changes of position are announced');
// 6. Revision conflict, folded frames and sidecar images in the store and the media file.
assert(/error:'conflict'/.test(ipc)&&/Number\.isInteger\(rev\)/.test(ipc),'canvas-save checks the revision before writing');
assert(/MEDIA\.pack\(/.test(ipc)&&/MEDIA\.hydrate\(/.test(ipc),'image data leaves the profile and comes back on read');
assert(/getStorePath=\(\)=>''/.test(ipc),'canvas-ipc takes the profile path for the sidecar');
{const CS=require('../electron/canvas-store.js');
 assert.equal(CS.defaults().rev,0,'default boards start at revision 0');
 assert.equal(CS.normalize({rev:7,boards:[{}]}).rev,7,'a saved revision is kept');
 const frame=CS.normalize({boards:[{id:'w',frames:[{id:'f1',collapsed:true,x:0,y:0,w:200,h:10}]}]}).boards[0].frames[0];
 assert.equal(frame.collapsed,true,'a folded frame is kept');assert.equal(frame.h,56,'a folded frame is as tall as its header');
 const withRef=CS.normalize({boards:[{id:'w',images:[{id:'i1',img:'mabcdef0123',x:0,y:0,w:300,h:220}]}]}).boards[0];
 assert.deepEqual(withRef.images.map(i=>[i.id,i.img,i.src]),[['i1','mabcdef0123',undefined]],'an image reference is kept without its data URL');
 assert.equal(CS.normalize({boards:[{id:'w',images:[{id:'i2',img:'https://evil.example/'}]}]}).boards[0].images.length,0,'a non-reference img value is dropped');
}
{const MEDIA=require('../electron/canvas-media.js'),os=require('node:os');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-media-')),file=path.join(dir,'kinan-data.json'),png='data:image/png;base64,iVBORw0KGgo=';
 const packed=MEDIA.pack(file,[{id:'w',images:[{id:'i1',src:png,from:'a'}]}]);
 assert(packed&&/^m[0-9a-z]+$/.test(packed[0].images[0].img)&&!packed[0].images[0].src,'packing replaces the data URL with a reference');
 assert(fs.existsSync(path.join(dir,'canvas-media.json')),'the sidecar file is written next to the profile');
 const again=MEDIA.pack(file,packed);assert.equal(again[0].images[0].img,packed[0].images[0].img,'a second save keeps the same reference');
 const fresh=MEDIA.pack(file,[{id:'w',images:[{id:'i1',src:png}]}]);assert.equal(fresh[0].images[0].img,packed[0].images[0].img,'a fresh pack without img keeps the same reference when the picture is unchanged');
 const back=MEDIA.hydrate(file,packed);assert.equal(back[0].images[0].src,png,'hydrate returns the picture to the shell');
 fs.rmSync(dir,{recursive:true,force:true});
}
console.log('PASS spatial canvas: '+keys.size+' strings in ar/en once, no Latin in Arabic, theme variables only, no internet assets or colour input, '+channels.length+' channels with owner window + policy + preload, private save refused, store validator, stable card keys.');
