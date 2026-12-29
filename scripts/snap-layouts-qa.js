'use strict';
// Snap layouts (the Windows 11 flyout over KINAN's own maximize button), Node only:
//  - geometry (electron/snap-layouts.js): every zone of every layout fills the work area exactly, in whole DIPs, with
//    no gap and no overlap, on common, ultrawide, portrait, offset and negative-origin displays; the layouts each
//    aspect offers; the window's minimum size; physical zone names that match the zone's real side in Arabic;
//  - the channels (electron/snap-layouts-ipc.js): request validation, main browser windows only, fullscreen refused,
//    unmaximize first, the pre-snap bounds remembered and restored by the maximize button, a hand move clearing the
//    snapped state, multi-monitor, the channel policy and the preload contract;
//  - the shortcut (ui/shortcuts.js) and the shell wiring (flyout element, overlay, setting, strings).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
const SNAP=require('../electron/snap-layouts.js');
const {registerSnapLayoutsIpc}=require('../electron/snap-layouts-ipc.js');
const {registerWindowTabsIpc}=require('../electron/window-tabs-ipc.js');
const {POLICY}=require('../electron/channel-policy.js');
const enforced=require('./contracts/enforced.js');
const SHORTCUTS=require('../ui/shortcuts.js');
const I18N=require('../ui/i18n.js');
let checks=0;const ok=(value,message)=>{assert.ok(value,message);checks++};const eq=(a,b,message)=>{assert.deepEqual(a,b,message);checks++};

// ---- Geometry: an exact partition of the work area.
const AREAS={
 '1920x1040':{x:0,y:0,width:1920,height:1040},
 '1366x728':{x:0,y:0,width:1366,height:728},
 '2560x1400':{x:0,y:0,width:2560,height:1400},
 '3440x1400 ultrawide':{x:0,y:0,width:3440,height:1400},
 '1080x1880 portrait':{x:0,y:0,width:1080,height:1880},
 '1280x984 (5:4)':{x:0,y:0,width:1280,height:984},
 'second display on the right':{x:1920,y:0,width:2560,height:1400},
 'display left of the primary':{x:-1920,y:-180,width:1920,height:1040},
 'taskbar on the left':{x:48,y:0,width:1872,height:1080},
 'odd size 1365x727':{x:-1365,y:-727,width:1365,height:727}
};
function partition(area,zones,label){
 const cells=zones.map(z=>z.bounds);
 for(const b of cells){
  ok(Object.values(b).every(Number.isInteger),label+': whole DIPs '+JSON.stringify(b));
  ok(b.width>0&&b.height>0,label+': not empty');
  ok(b.x>=area.x&&b.y>=area.y&&b.x+b.width<=area.x+area.width&&b.y+b.height<=area.y+area.height,label+': inside the work area '+JSON.stringify(b));
 }
 eq(cells.reduce((s,b)=>s+b.width*b.height,0),area.width*area.height,label+': the zones cover the whole work area');
 for(let i=0;i<cells.length;i++)for(let j=i+1;j<cells.length;j++){
  const a=cells[i],b=cells[j];
  const w=Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x),h=Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y);
  ok(w<=0||h<=0,label+': zones '+zones[i].id+' and '+zones[j].id+' do not overlap');
 }
 // The far edges are the work area's own edges (the last zone takes the remainder, nothing is lost to rounding).
 eq(Math.max(...cells.map(b=>b.x+b.width)),area.x+area.width,label+': reaches the right edge');
 eq(Math.max(...cells.map(b=>b.y+b.height)),area.y+area.height,label+': reaches the bottom edge');
}
for(const [name,area] of Object.entries(AREAS))for(const rtl of [false,true]){
 const layouts=SNAP.layoutsFor(area,{rtl});
 ok(layouts.length>=3,name+': layouts offered');
 for(const layout of layouts)partition(area,layout.zones,name+(rtl?' ar ':' en ')+layout.id);
 // Each zone's bounds are exactly what a snap request resolves to.
 for(const layout of layouts)for(const zone of layout.zones)eq(SNAP.resolve(area,layout.id,zone.id),zone.bounds,name+': '+layout.id+'/'+zone.id+' resolves to the drawn zone');
}
// Exact numbers on 1920x1040: halves at 960, thirds at 640/1280, 2/3 + 1/3 at 1280.
{const a=AREAS['1920x1040'],b=(l,z)=>SNAP.resolve(a,l,z);
 eq(b('halves','left'),{x:0,y:0,width:960,height:1040});eq(b('halves','right'),{x:960,y:0,width:960,height:1040});
 eq(b('thirds','center'),{x:640,y:0,width:640,height:1040});eq(b('two-thirds-left','left'),{x:0,y:0,width:1280,height:1040});
 eq(b('grid','bottom-right'),{x:960,y:520,width:960,height:520});eq(b('two-thirds-right','right'),{x:640,y:0,width:1280,height:1040});}
// 1366 is not divisible by 3: the cut edges are rounded once and shared, so the thirds are 455/456/455.
{const t=['left','center','right'].map(z=>SNAP.resolve(AREAS['1366x728'],'thirds',z).width);eq(t,[455,456,455],'1366 thirds share rounded edges');}
// Negative origin: the left half of a display left of the primary starts at its own negative x.
eq(SNAP.resolve(AREAS['display left of the primary'],'halves','left'),{x:-1920,y:-180,width:960,height:1040});
eq(SNAP.resolve(AREAS['second display on the right'],'center-wide','center'),null,'25/50/25 is ultrawide only');
// Fractional work areas (Windows at 125% can report them) are rounded to whole DIPs first.
partition({x:0,y:0,width:1536,height:824},SNAP.layoutsFor({x:.4,y:0,width:1535.6,height:823.8})[0].zones,'fractional work area');

// ---- Which layouts each aspect offers (Windows 11's sets).
const ids=(area,rtl=false)=>SNAP.layoutsFor(area,{rtl}).map(l=>l.id);
eq(SNAP.classify(AREAS['1920x1040']),'wide');eq(SNAP.classify(AREAS['3440x1400 ultrawide']),'ultrawide');
eq(SNAP.classify(AREAS['1080x1880 portrait']),'portrait');eq(SNAP.classify(AREAS['1280x984 (5:4)']),'standard');
eq(ids(AREAS['1920x1040']),['halves','two-thirds-left','two-thirds-right','thirds','half-quarters-left','grid'],'wide: 50/50, 2/3+1/3 both ways, thirds, half + quarters, grid');
eq(ids(AREAS['1920x1040'],true),['halves','two-thirds-right','two-thirds-left','thirds','half-quarters-right','grid'],'Arabic: the large part on the right first');
eq(ids(AREAS['3440x1400 ultrawide']).at(-1),'center-wide','ultrawide adds 25/50/25');
eq(ids(AREAS['1280x984 (5:4)']),['halves','two-thirds-left','thirds','half-quarters-left','grid'],'standard: one 2/3 + 1/3');
eq(ids(AREAS['1080x1880 portrait']),['halves-stacked','two-thirds-top','thirds-stacked'],'portrait: top/bottom layouts, fewer of them');
ok(SNAP.layoutsFor(AREAS['1080x1880 portrait']).every(l=>l.zones.every(z=>z.frame.l===0&&z.frame.r===1)),'portrait zones span the full width');
eq(SNAP.layoutsFor(AREAS['1920x1040'],{rtl:true})[0].zones[0].bounds.x,960,'Arabic reads the right half first');
eq(SNAP.layoutsFor({x:0,y:0,width:0,height:900}),[],'an empty work area offers nothing');
eq(SNAP.layoutsFor(null),[],'no work area offers nothing');

// ---- The window's minimum size: one shared value (SNAP.WINDOW_MIN, 560x400) that the BrowserWindow uses, and the
// channels pass the live win.getMinimumSize(), never a hardcoded size.
{const min=SNAP.WINDOW_MIN;eq({...min},{width:560,height:400},'the window minimum is 560x400');ok(Object.isFrozen(min));
 const controller=read('electron/window-controller.js'),ipc=read('electron/snap-layouts-ipc.js');
 ok(/minWidth:box\?POPUP_MIN\.width:WINDOW_MIN\.width,minHeight:box\?POPUP_MIN\.height:WINDOW_MIN\.height/.test(controller)&&/\{WINDOW_MIN\}=require\('\.\/snap-layouts\.js'\)/.test(controller),'the browser window takes its minimum from SNAP.WINDOW_MIN (a window.open popup: POPUP_MIN, hark/popups)');
 ok(!/minWidth:\s*\d|minHeight:\s*\d/.test(controller),'no literal minimum size left in window-controller.js');
 eq((ipc.match(/minSize:p\.win\.getMinimumSize\(\)/g)||[]).length,3,'list, snap and the Windows snap check all read the live window minimum');
 ok(!/\b(900|640|560|400)\b/.test(ipc),'no hardcoded size in snap-layouts-ipc.js');
 const area=AREAS['1920x1040'],all=['halves','two-thirds-left','two-thirds-right','thirds','half-quarters-left','grid'];
 const list=SNAP.layoutsFor(area,{minSize:min});
 eq(list.map(l=>l.id),all,'1920x1040 at 560x400: the full Windows 11 set (thirds, quarters, 2x2)');
 ok(list.every(l=>l.zones.every(z=>!z.disabled)),'1920x1040: no zone disabled (640px thirds, 960x520 quarters)');
 eq(SNAP.resolve(area,'thirds','center',{minSize:min}),{x:640,y:0,width:640,height:1040},'a third resolves');
 eq(SNAP.resolve(area,'grid','bottom-right',{minSize:min}),{x:960,y:520,width:960,height:520},'a quarter resolves');
 eq(SNAP.layoutsFor(AREAS['2560x1400'],{minSize:min}).map(l=>l.id),all,'2560x1400: the full set');
 eq(SNAP.layoutsFor(AREAS['3440x1400 ultrawide'],{minSize:min}).map(l=>l.id),[...all,'center-wide'],'ultrawide: the full set with 25/50/25');
 // 1366x728 (the common laptop): halves, 2/3 + 1/3 both ways and half + quarters; the 455px thirds and the 683x364
 // grid are below 560x400, so those two hide and the third of 2/3 + 1/3 and the quarters are disabled.
 const small=SNAP.layoutsFor(AREAS['1366x728'],{minSize:min});
 eq(small.map(l=>l.id),['halves','two-thirds-left','two-thirds-right','half-quarters-left'],'1366x728 at 560x400: four of six layouts');
 eq(small.find(l=>l.id==='two-thirds-left').zones.map(z=>z.disabled),[false,true],'the 455px third is disabled, the 911px two thirds stays');
 eq(small.find(l=>l.id==='half-quarters-left').zones.map(z=>z.disabled),[false,true,true],'the 683x364 quarters are disabled, the half stays');
 eq(SNAP.resolve(AREAS['1366x728'],'two-thirds-left','right',{minSize:min}),null,'a disabled zone cannot be snapped to');
 eq(SNAP.resolve(AREAS['1366x728'],'thirds','center',{minSize:min}),null);
 ok(SNAP.resolve(AREAS['1366x728'],'halves','left',{minSize:min}),'a zone that fits resolves');
 // Any minimum still works (the old 900x640 hid thirds and the grid even on 1920x1040).
 eq(SNAP.layoutsFor(area,{minSize:[900,640]}).map(l=>l.id),['halves','two-thirds-left','two-thirds-right','half-quarters-left'],'a 900x640 window: thirds and grid hide');
 eq(SNAP.layoutsFor(area,{minSize:{width:2000,height:2000}}),[],'a window bigger than every zone gets no layouts');
 for(const layout of SNAP.layoutsFor({x:0,y:0,width:1536,height:816},{minSize:min}))for(const z of layout.zones)eq(z.disabled,z.bounds.width<min.width||z.bounds.height<min.height,'disabled exactly when smaller than the minimum');}

// ---- Names: physical sides, the same zone in both languages, and the real side of the screen.
{const keys=new Set();for(const def of Object.values(SNAP.LAYOUTS)){keys.add(def.name);for(const z of def.zones)keys.add(z.name)}
 for(const key of keys)for(const lang of ['ar','en'])ok(typeof I18N.translations[lang][key]==='string'&&I18N.translations[lang][key].length>0,'string '+lang+'.'+key);
 for(const def of Object.values(SNAP.LAYOUTS))for(const z of def.zones){
  const n=z.name;
  if(/Left/.test(n))ok(z.l===0&&z.r<1,n+' is on the left');
  if(/Right/.test(n))ok(z.r===1&&z.l>0,n+' is on the right');
  if(/Top/.test(n))ok(z.t===0&&z.b<1,n+' is at the top');
  if(/Bottom/.test(n))ok(z.b===1&&z.t>0,n+' is at the bottom');
  if(/Center|Middle/.test(n))ok(z.l>0&&z.r<1||z.t>0&&z.b<1,n+' is in the middle');
  ok(n.includes(z.id.split('-').map(w=>w[0].toUpperCase()+w.slice(1)).join(''))||/Center|Middle/.test(n),n+' matches its zone id '+z.id);
 }
 const ar=I18N.translations.ar,en=I18N.translations.en;
 eq([ar.snapZoneRightHalf,ar.snapZoneLeftHalf,en.snapZoneRightHalf,en.snapZoneLeftHalf],['النصف الأيمن','النصف الأيسر','Right half','Left half']);
 const first=SNAP.layoutsFor(AREAS['1920x1040'],{rtl:true})[0].zones[0];
 eq([first.id,ar[first.name]],['right','النصف الأيمن'],'Arabic: the first zone is the right half, named for the right side of the screen');
 eq(first.bounds.x+first.bounds.width,1920,'and it really is the right half');
 const en0=SNAP.layoutsFor(AREAS['1920x1040'],{rtl:false})[0].zones[0];eq([en0.id,en[en0.name],en0.bounds.x],['left','Left half',0]);}

// ---- Request validation.
for(const bad of [null,undefined,'halves',42,[],['halves','left'],{},{layout:'halves'},{layout:'halves',zone:'middle'},{layout:'nope',zone:'left'},
 {layout:'__proto__',zone:'left'},{layout:'constructor',zone:'left'},{layout:'halves',zone:'toString'},{layout:'halves',zone:'LEFT'},
 {layout:'halves'.repeat(10),zone:'left'},{layout:'halves',zone:{toString:()=>'left'}},{layout:'grid',zone:'left'}])
 eq(SNAP.parseRequest(bad),null,'refused: '+JSON.stringify(bad));
eq(SNAP.parseRequest({layout:'grid',zone:'top-left',extra:true}),{layout:'grid',zone:'top-left'},'only layout and zone are taken');

// ---- The channels against a fake window and screen.
function fakeScreen(displays){
 const inter=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
 return{getDisplayMatching:r=>displays.reduce((best,d)=>inter(r,d.bounds)>inter(r,best.bounds)?d:best,displays[0])};
}
function fakeWindow(bounds,{min=[SNAP.WINDOW_MIN.width,SNAP.WINDOW_MIN.height],maximized=false,focused=true}={}){
 const listeners={},sent=[],calls=[];
 const contents={isDestroyed:()=>false,send:(channel,value)=>sent.push([channel,value])};
 const win={bounds:{...bounds},normal:{...bounds},maximized,full:false,focused,
  isDestroyed:()=>false,isMaximized:()=>win.maximized,isFullScreen:()=>win.full,isFocused:()=>win.focused,getMinimumSize:()=>min,
  getBounds:()=>({...win.bounds}),getNormalBounds:()=>({...win.normal}),
  unmaximize(){calls.push('unmaximize');win.maximized=false;win.bounds={...win.normal};emit('unmaximize');emit('resize')},
  maximize(){calls.push('maximize');win.maximized=true;emit('maximize')},
  setBounds(b){calls.push('setBounds');win.bounds={...b};if(!win.maximized)win.normal={...b};emit('move');emit('resize')},
  on:(name,fn)=>{(listeners[name]||=[]).push(fn)},webContents:contents};
 function emit(name){for(const fn of listeners[name]||[])fn()}
 return{win,emit,sent,calls,p:{win,ui:{webContents:contents},private:false,tabs:[]}};
}
const PRIMARY={bounds:{x:0,y:0,width:1920,height:1080},workArea:{x:0,y:0,width:1920,height:1040}};
const LEFT={bounds:{x:-2560,y:-360,width:2560,height:1440},workArea:{x:-2560,y:-360,width:2560,height:1400}};
const channels={};let clock=1000;
const api=registerSnapLayoutsIpc({handle:(name,fn)=>{assert(!channels[name]);channels[name]=enforced(name,fn)},screen:fakeScreen([PRIMARY,LEFT]),now:()=>clock});
eq(Object.keys(channels).sort(),['window-snap','window-snap-layouts'],'two channels');
for(const name of Object.keys(channels))eq(POLICY[name],{private:'session',writes:'none'},name+': session-only policy (moves its own window, writes nothing)');
{const preload=read('electron/preload.js');for(const name of Object.keys(channels))ok(preload.includes("'"+name+"'"),'preload exposes '+name);
 ok(preload.includes("api.onWindowSnapped=")&&preload.includes("api.onSnapLayoutsClose="),'preload listeners for the snapped state and closing');
 const contract=JSON.parse(read('scripts/contracts/private-channels.json'));for(const name of Object.keys(channels))eq(contract[name],{module:'snap-layouts-ipc.js',writesProfile:false},name+' in the private contract');}
{// Layouts for the display the window is on.
 const w=fakeWindow({x:100,y:80,width:1200,height:800});
 const answer=channels['window-snap-layouts'](w.p,{rtl:true});
 ok(answer.ok&&answer.layouts[0].id==='halves'&&answer.layouts[0].zones[0].id==='right','layouts for the primary, Arabic order');
 eq(answer.layouts.map(l=>l.id),['halves','two-thirds-right','two-thirds-left','thirds','half-quarters-right','grid'],'a 560x400 window on 1920x1040: all six layouts');
 eq(channels['window-snap-layouts'](fakeWindow({x:100,y:80,width:1200,height:800},{min:[900,640]}).p,{rtl:true}).layouts.map(l=>l.id),['halves','two-thirds-right','two-thirds-left','half-quarters-right'],'the list follows the window\'s real minimum (a 900x640 window loses thirds and the grid)');
 eq(answer.snapped,null);
 w.win.focused=false;eq(channels['window-snap-layouts'](w.p,{hover:true}),{ok:false,error:'inactive'},'a hover over an inactive window opens nothing');
 ok(channels['window-snap-layouts'](w.p,{}).ok,'the shortcut works on any window it reaches');w.win.focused=true;
 w.win.full=true;eq(channels['window-snap-layouts'](w.p,{}),{ok:false,error:'fullscreen'});eq(channels['window-snap'](w.p,{layout:'halves',zone:'left'}),{ok:false,error:'fullscreen'},'never in fullscreen');w.win.full=false;
 w.p.websiteFullscreen=true;eq(channels['window-snap-layouts'](w.p,{}).error,'fullscreen','nor in a video in fullscreen');w.p.websiteFullscreen=false;
 // Not a main browser window: the floating browser, a sender without the shell view.
 eq(channels['window-snap-layouts']({...w.p,floating:true},{}),{ok:false,error:'window'});eq(channels['window-snap']({...w.p,floating:true},{layout:'halves',zone:'left'}),{ok:false,error:'window'});
 eq(channels['window-snap']({...w.p,ui:null},{layout:'halves',zone:'left'}),{ok:false,error:'window'});eq(channels['window-snap'](null,{layout:'halves',zone:'left'}),{ok:false,error:'window'});
 eq(channels['window-snap'](w.p,{layout:'halves',zone:'nope'}),{ok:false,error:'invalid'});
 {const big=fakeWindow({x:100,y:80,width:1200,height:800},{min:[900,640]});
  eq(channels['window-snap'](big.p,{layout:'thirds',zone:'left'}),{ok:false,error:'unavailable'},'a zone smaller than the window\'s minimum size is refused');eq(big.calls,[]);}
 eq(w.calls,[],'refused requests never touch the window');
 {const small=fakeWindow({x:100,y:80,width:1200,height:800});eq(channels['window-snap'](small.p,{layout:'thirds',zone:'center'}).bounds,{x:640,y:0,width:640,height:1040},'a 560x400 window snaps to a 640px third');}}
{// Snap from a maximized window: unmaximize first, exact bounds, the normal bounds remembered.
 const w=fakeWindow({x:0,y:0,width:1920,height:1040},{maximized:true});w.win.normal={x:200,y:150,width:1100,height:760};
 const r=channels['window-snap'](w.p,{layout:'halves',zone:'right'});
 eq(r,{ok:true,bounds:{x:960,y:0,width:960,height:1040}});eq(w.calls,['unmaximize','setBounds'],'unmaximized before the bounds are set');
 eq(w.win.bounds,{x:960,y:0,width:960,height:1040});eq(w.p.snap.restore,{x:200,y:150,width:1100,height:760},'the size before the snap, not the maximized one');
 ok(w.sent.some(([c,v])=>c==='kinan:window-snapped'&&v===true),'the shell hears it is snapped');
 eq(channels['window-snap-layouts'](w.p,{}).snapped,{layout:'halves',zone:'right'},'the flyout knows the current zone');
 // Our own move and resize while it settles do not count as a hand move.
 w.emit('move');w.emit('resize');ok(w.p.snap,'still snapped');
 // A second snap keeps the first remembered bounds.
 clock+=1000;eq(channels['window-snap'](w.p,{layout:'two-thirds-left',zone:'left'}).ok,true);eq(w.win.bounds,{x:0,y:0,width:1280,height:1040});eq(w.p.snap.restore,{x:200,y:150,width:1100,height:760});
 // The maximize button now restores (window-tabs-ipc.js asks restoreSnapped first) instead of maximizing.
 const tabs={};registerWindowTabsIpc({handle:(n,f)=>{tabs[n]=f},searchHome:()=>'',HOME:'kinan://home',activateRelativeTab(){},closeTab(){},createWindow(){},localPage:()=>false,navigate(){},newTab(){},notify(){},
  reloadWebsiteTab(){},resizeView(){},restoreClosedTab(){},saveWebsitePage(){},showTab(){},toggleHark(){},updateGroup(){},restoreSnapped:api.restoreSnapped});
 w.calls.length=0;w.sent.length=0;clock+=1000;
 eq(tabs['window-toggle-maximize'](w.p),false,'the button restores');eq(w.calls,['setBounds'],'no maximize');eq(w.win.bounds,{x:200,y:150,width:1100,height:760},'back to the size before the snap');
 eq(w.p.snap,null);ok(w.sent.some(([c,v])=>c==='kinan:window-snapped'&&v===false));
 eq(tabs['window-toggle-maximize'](w.p),true,'the next press maximizes as before');eq(w.calls.at(-1),'maximize');}
{// A hand move or resize after it settled clears the snapped state; a pixel of rounding does not.
 const w=fakeWindow({x:300,y:200,width:1000,height:700});
 channels['window-snap'](w.p,{layout:'halves',zone:'left'});clock+=1000;
 w.win.bounds={x:1,y:0,width:959,height:1041};w.emit('move');ok(w.p.snap,'one pixel of DPI rounding keeps the state');
 w.win.bounds={x:40,y:30,width:960,height:1040};w.emit('move');eq(w.p.snap,null,'a hand move clears it');ok(w.sent.some(([c,v])=>c==='kinan:window-snapped'&&v===false));
 eq(api.restoreSnapped(w.p),false,'nothing to restore after a hand move');
 channels['window-snap'](w.p,{layout:'halves',zone:'left'});clock+=1000;w.win.bounds={...w.win.bounds,width:700};w.emit('resize');eq(w.p.snap,null,'a hand resize clears it');
 channels['window-snap'](w.p,{layout:'halves',zone:'left'});w.emit('maximize');eq(w.p.snap,null,'maximizing (double-click on the bar) clears it');
 // The flyout closes with the window: blur, move, resize, minimize, fullscreen.
 for(const name of ['blur','move','resize','minimize','enter-full-screen','enter-html-full-screen']){w.sent.length=0;w.emit(name);ok(w.sent.some(([c])=>c==='kinan:snap-layouts-close'),'closes on '+name)}}
{// Multi-monitor with negative coordinates: the zone is on the display the window is on.
 const w=fakeWindow({x:-2000,y:-200,width:1200,height:900});
 const r=channels['window-snap'](w.p,{layout:'two-thirds-right',zone:'right'});
 eq(r.bounds,{x:-2560+853,y:-360,width:2560-853,height:1400},'right two thirds of the left display');
 eq(channels['window-snap-layouts'](w.p,{}).layouts.length,SNAP.layoutsFor(LEFT.workArea,{minSize:SNAP.WINDOW_MIN}).length,'the list is for that display');
 // A remembered place on a display that is gone keeps its size, centred on the current one.
 w.p.snap.restore={x:5000,y:4000,width:1000,height:700};clock+=1000;ok(api.restoreSnapped(w.p));eq(w.win.bounds,{x:-2560+780,y:-360+350,width:1000,height:700});}
{// A private window snaps too (it only moves its own window).
 const w=fakeWindow({x:0,y:0,width:1200,height:800});w.p.private=true;ok(channels['window-snap'](w.p,{layout:'halves',zone:'left'}).ok,'private windows snap');}

{// 0.9.84: a half or a quarter goes to Windows' own snap (Snap Assist then offers the other apps); the rest, and any
 // failure, is placed by KINAN as before.
 eq(SNAP.nativeSteps('halves','left'),['left']);eq(SNAP.nativeSteps('grid','bottom-right'),['right','down']);eq(SNAP.nativeSteps('half-quarters-right','top-left'),['left','up']);
 for(const [layout,zone] of [['thirds','left'],['two-thirds-left','left'],['center-wide','center'],['halves-stacked','top'],['nope','left']])eq(SNAP.nativeSteps(layout,zone),null,layout+' has no Windows key');
 const asked=[];let answer=true;const nat={};
 registerSnapLayoutsIpc({handle:(name,fn)=>{nat[name]=fn},screen:fakeScreen([PRIMARY,LEFT]),now:()=>clock,nativeSnap:async(p,steps)=>{asked.push(steps);return answer}});
 (async()=>{
  const w=fakeWindow({x:100,y:80,width:1200,height:800});
  const r=await nat['window-snap'](w.p,{layout:'grid',zone:'top-left'});
  eq(asked,[['left','up']]);ok(r.ok&&r.native,'Windows snapped it');eq(w.calls,[],'KINAN did not move it');ok(!w.p.snap,'Windows owns that snap and its restore');
  answer=false;const back=await nat['window-snap'](w.p,{layout:'halves',zone:'right'});eq(back,{ok:true,bounds:{x:960,y:0,width:960,height:1040}},'a refused native snap is placed by KINAN');
  asked.length=0;const third=nat['window-snap'](w.p,{layout:'thirds',zone:'center'});ok(third.ok&&!third.native&&!asked.length,'thirds stay KINAN\'s (no Windows key), answered at once');
  w.win.full=true;eq(nat['window-snap'](w.p,{layout:'halves',zone:'left'}),{ok:false,error:'fullscreen'});ok(!asked.length,'never asks Windows in fullscreen');w.win.full=false;
  const {createNativeSnap}=require('../electron/snap-assist.js');const ran=[];
  const fakeWin={getNativeWindowHandle:()=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(0x1a2b3cn);return b}};
  const run=createNativeSnap({platform:'win32',resourcesPath:'R',exists:f=>f.endsWith('KINAN Snap.exe')&&f.startsWith('R'),runner:(exe,args,opts,cb)=>{ran.push([exe,args,opts.shell]);cb(null)}});
  ok(await run({win:fakeWin},['left','up']),'helper ran');eq(ran[0][1],[String(0x1a2b3c),'left','up'],'window handle and steps only');eq(ran[0][2],false,'no shell');
  ok(!(await run({win:fakeWin},['left; calc'])),'unknown steps never reach the helper');ok(!(await createNativeSnap({platform:'linux'})({win:fakeWin},['left'])),'Windows only');
  ok(!(await createNativeSnap({platform:'win32',exists:()=>false})({win:fakeWin},['left'])),'no helper built: KINAN places it');
  ok(read('windows/snap-assist.cs').includes('GetForegroundWindow')&&read('package.json').includes('"to": "snap"')&&read('package.json').includes('build-snap-assist.js'),'the helper checks the window is in front, and is built and packed');
 })().catch(e=>{console.error(e);process.exit(1)});
}
// ---- The shortcut.
// The owner's map (2026-12-12): Alt+L (it was Ctrl+Alt+Z).
{const d=SHORTCUTS.defaults();eq(d.snapLayouts,'Alt+L','default Alt+L');ok(!SHORTCUTS.reserved('Alt+L'),'not a reserved key');
 eq(Object.entries(d).filter(([,k])=>k==='Alt+L').map(([id])=>id),['snapLayouts'],'no other command has it');
 const cmd=SHORTCUTS.commands.find(c=>c.id==='snapLayouts');eq(cmd.label,'snapLayoutsTitle');
 eq(SHORTCUTS.match({},{altKey:true,key:'l',code:'KeyL'}),'snapLayouts','the key runs it (by code, any keyboard layout)');
 eq(SHORTCUTS.match({},{altKey:true,key:'م',code:'KeyL'}),'snapLayouts','on the Arabic layout too');
 eq(SHORTCUTS.bindings({privateWindow:'Alt+L'}).snapLayouts,'','a person who gave Alt+L to another command keeps it; the command then has no key');
 eq(SHORTCUTS.bindings({snapLayouts:'Ctrl+Alt+Z'}).snapLayouts,'Alt+L','a saved AltGr conflict falls back to the free default');
 eq(SHORTCUTS.change({},'snapLayouts','Ctrl+Shift+N').error,'shortcutConflict','conflicts are checked like every command');
 ok(read('ui/app.js').includes("if(id==='snapLayouts')return void openSnapLayouts({keyboard:true})"),'the shell opens it with focus on the first zone');}

// ---- Shell wiring.
{const html=read('ui/index.html'),flyout=read('ui/app-snap-layouts.js'),app=read('ui/app.js'),events=require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n'),toolbar=require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n'),
  kx=read('ui/kinan-experience.js'),css=read('ui/snap-layouts.css'),build=read('scripts/build-web-preview.js'),main=read('electron/main.js'),tabs=read('electron/window-tabs-ipc.js');
 ok(/<section id="snapLayouts" class="snap-layouts" role="dialog" aria-modal="false" data-i18n-aria="snapLayoutsTitle"[^>]*hidden><\/section>/.test(html),'the flyout element');
 ok(html.indexOf('src="app-commands.js"')<html.indexOf('src="app-snap-layouts.js"')&&html.indexOf('src="app-snap-layouts.js"')<html.indexOf('src="first-run.js"'),'loaded after app-commands.js');
 ok(html.includes('href="snap-layouts.css"')&&build.includes("'snap-layouts.css'")&&build.includes("'app-snap-layouts.js'"),'stylesheet and web preview');
 ok(app.includes("'translateHint','tabPreview','homeSuggest','snapLayouts']"),'the open flyout lifts the shell above the page (overlay)');
 ok(toolbar.includes("if(typeof closeSnapLayouts==='function')closeSnapLayouts();"),'closed with the other popups');
 ok(events.includes("$('windowMaximize').onclick=()=>api.windowToggleMaximize();"),'a click on the button still maximizes');
 ok(events.includes('api.onWindowSnapped?.(')&&events.includes('windowSizeState.maximized||windowSizeState.snapped'),'a snapped window shows the restore button');
 const delay=Number(flyout.match(/OPEN_DELAY=(\d+)/)?.[1]),grace=Number(flyout.match(/GRACE=(\d+)/)?.[1]);
 ok(delay>=350&&delay<=450,'hover delay '+delay+' ms');ok(grace>=150&&grace<=400,'grace '+grace+' ms');
 ok(flyout.includes("button.addEventListener('pointerdown',()=>{clearTimeout(state.openTimer);closeSnapLayouts()})"),'a press is a click, never the flyout');
 ok(flyout.includes("pref.snapLayoutsHover!==false"),'the hover switch, on unless turned off');
 ok(flyout.includes("api.windowSnapLayouts({rtl:locale==='ar',hover:!keyboard})"),'the shortcut does not depend on the hover switch');
 ok(!flyout.includes("addEventListener('blur'"),'not the shell page blur (the overlay lift re-attaches the view and blurs it)');
 for(const piece of ["addEventListener('resize'",'api.onSnapLayoutsClose?.(','api.onWebsiteFullscreen?.(',"e.key==='Escape'","document.body.classList.contains('website-fullscreen')"])ok(flyout.includes(piece),'closes or stays shut: '+piece);
 for(const piece of ["role=\"group\" aria-label=","aria-label=\"'+esc(label)+'\"","aria-disabled=\"true\"","aria-current=\"true\"","ArrowRight","Home","End","'Tab'"])ok(flyout.includes(piece),'accessibility: '+piece);
 ok(!/KinanIcons|kinan-icons|confirm\(|alert\(/.test(flyout),'no new icons, no OS dialogs');
 ok(!/#[0-9a-f]{3,8}\b/i.test(css),'colors only from theme variables');ok(fs.readFileSync(path.join(__dirname,'..','ui','design-v2.css'),'utf8').includes('.snap-layouts'),'the popover shell comes from design-v2.css');
 // sami, 2026-11-29: its one switch sits in the appearance window's list itself.
 ok(kx.includes('data-kx-custom-switch="snap"')&&kx.includes('data-kx-pref="snapLayoutsHover"\'+(ensure().snapLayoutsHover?\' checked\':\'\')')&&kx.includes("if(typeof x.snapLayoutsHover!=='boolean')x.snapLayoutsHover=true;"),'setting switch, default on');
 ok(kx.includes("'snapLayoutsTitle','snapLayoutsHover'"),'found by settings search');
 eq(I18N.translations.ar.snapLayoutsHover,'إظهار تخطيطات النوافذ عند المرور على زر التكبير');
 for(const key of [...flyout.matchAll(/\bt\('([^']+)'\)/g),...flyout.matchAll(/notice\('([^']+)'\)/g)].map(m=>m[1]))ok(I18N.translations.ar[key]&&I18N.translations.en[key],'string '+key);
 ok(main.includes("registerSnapLayoutsIpc({handle,screen,nativeSnap:require('./snap-assist.js').createNativeSnap()})")&&main.includes('restoreSnapped:snapLayouts.restoreSnapped'),'main registers the channels before the window controls');
 ok(tabs.includes("handle('window-toggle-maximize',p=>{if(restoreSnapped(p))return false;"),'restore first on the maximize button');}
console.log('PASS snap layouts: '+checks+' checks — exact partition on '+Object.keys(AREAS).length+' work areas (common, ultrawide, portrait, offset, negative origin, fractional), Windows 11 sets per aspect, minimum size, physical names in Arabic, request validation, main windows only, fullscreen refused, unmaximize first, restore to the pre-snap size, hand move clears, multi-monitor, policy and preload, shortcut Ctrl+Alt+Z, shell wiring.');
