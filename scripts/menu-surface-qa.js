'use strict';
const {clean,resourceGuard,cleanWheel}=require('../electron/menu-surface.js'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-menu-resource-')),ui=path.join(root,'ui'),assets=path.join(root,'assets');fs.mkdirSync(ui);fs.mkdirSync(assets);
for(const f of [path.join(ui,'menu.html'),path.join(assets,'icon.svg'),path.join(root,'sentinel.txt')])fs.writeFileSync(f,'fixture');
const check=resourceGuard(ui);
assert(check(pathToFileURL(path.join(ui,'menu.html')).href));assert(check(pathToFileURL(path.join(assets,'icon.svg')).href));
assert(!check(pathToFileURL(path.join(root,'sentinel.txt')).href));assert(!check(pathToFileURL(ui).href+'/%2e%2e/sentinel.txt'));assert(!check('https://example.invalid/'));assert(!check('javascript:alert(1)'));
const payload={seq:1,rect:{x:2,y:3,width:400,height:300},panels:[{id:'menu',x:2,y:3,width:200,height:150,scroll:0,tree:['section',false,{id:'menu'},[]]}],vars:{}};
assert(clean(payload));assert(!clean({...payload,rect:{...payload.rect,x:-1}}));assert(!clean({...payload,panels:[{...payload.panels[0],id:'untrusted'}]}));assert(!clean({...payload,panels:[payload.panels[0],{...payload.panels[0],id:'downloadsPopover'}]}));
assert(!clean({...payload,panels:[{...payload.panels[0],tree:['section',false,{},[['x'.repeat(530000)]]]}]}));
console.log('PASS bounded menu payload and canonical local resource roots; encoded traversal and outside files denied');
{
 const packet={epoch:7,panel:'menu',x:20,y:30,dx:-15,dy:360,at:1000};
 assert.deepEqual(cleanWheel(packet,7,payload,1000),packet);
 for(const change of [{epoch:6},{panel:'kxSubmenu'},{x:1},{y:155},{dx:Infinity},{dy:10001},{dx:0,dy:0},{at:699},{at:1051}])
  assert.equal(cleanWheel({...packet,...change},7,payload,1000),null,JSON.stringify(change));
 assert.equal(cleanWheel(packet,0,payload,1000),null);assert.equal(cleanWheel(packet,7,null,1000),null);
 const vm=require('node:vm'),events={},ipcEvents={},sent=[];
 const panel={id:'menu',clientWidth:200,clientHeight:150},target={closest:()=>panel};
 const context={require:id=>{assert.equal(id,'electron');return{ipcRenderer:{on:(name,fn)=>{ipcEvents[name]=fn},send:(channel,data)=>sent.push({channel,data})}}},window:{addEventListener:(name,fn,options)=>{events[name]=fn;assert.equal(options.capture,true);assert.equal(options.passive,false)}},getComputedStyle:()=>({lineHeight:'20px'}),Date:{now:()=>1000},Number};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../electron/menu-surface-preload.js'),'utf8'),context);
 function emit(change={}){
  let prevented=false;
  events.wheel({target,isTrusted:true,deltaMode:0,deltaX:-15,deltaY:360,clientX:20,clientY:30,preventDefault(){prevented=true},...change});return prevented;
 }
 assert(emit());assert.equal(sent.length,0,'not owned');
 ipcEvents['kinan-menu-wheel-owner']({},7);
 assert(emit({isTrusted:false}));assert.equal(sent.length,0,'untrusted DOM event denied');
 assert(emit({ctrlKey:true}));assert(emit({altKey:true}));assert(emit({metaKey:true}));assert.equal(sent.length,0,'modifier shortcut denied');
 assert(!emit({target:{closest:()=>null}}));assert.equal(sent.length,0,'outside panel');
 assert(emit());assert.equal(sent.at(-1).channel,'kinan-menu-wheel');assert.equal(sent.at(-1).data.dx,-15);assert.equal(sent.at(-1).data.dy,360);
 assert(emit({deltaMode:1,deltaX:2,deltaY:-3}));assert.equal(sent.at(-1).data.dx,40);assert.equal(sent.at(-1).data.dy,-60);
 assert(emit({deltaMode:2,deltaX:1,deltaY:-1}));assert.equal(sent.at(-1).data.dx,200);assert.equal(sent.at(-1).data.dy,-150);
 ipcEvents['kinan-menu-wheel-owner']({},0);assert(emit());assert.equal(sent.length,3,'hidden/blurred owner revoked');
 console.log('PASS wheel preload: trusted owned wheel only, no shortcut/outside/synthetic, correct pixel/line/page axes and epoch/TTL/bounds');
}
 // Dispatch tests run the actual shell guard with a deterministic clock, without
 // acquiring Windows focus, personal data, or injecting desktop input.
 {
  const vm=require('node:vm');
  const handlers={},nodes={},clock={t:10};
  const panel={id:'downloadsPopover',hidden:false,getClientRects:()=>[{}],contains:e=>e.panel===panel};
  function button(id){return {panel,disabled:false,getAttribute:k=>k==='data-recent-download'?'remove':k==='data-id'?id:null,closest:s=>s.includes('#menu')?panel:s.includes('button')?this:null}}
  const make=id=>{const e=button(id);e.closest=s=>s.includes('#menu')?panel:s.includes('button')?e:null;return e};
  const a=make('A'),b=make('B'),outside={closest:()=>null};
  let hit=a;
  nodes.downloadsPopover=panel;
  const doc={getElementById:id=>nodes[id],documentElement:{classList:{contains:()=>true}},body:{classList:{contains:()=>false}},activeElement:a,elementFromPoint:()=>hit,addEventListener(){},hasFocus:()=>true};
  const context={document:doc,queueMicrotask,hideMenu(){nodes.menu.hidden=true},closeDownloadsPopover(){panel.hidden=true},current:()=>({url:'https://fixture.invalid/'}),validURL:()=>true,api:{menuSurface:()=>Promise.resolve(true)},activeModal:null,confirmOpen:()=>false,$:()=>null,browser:{activeId:1},performance:{now:()=>clock.t},setTimeout:()=>1,clearTimeout(){},shellUnder(){},lastOverlayOpen:null,MutationObserver:class{observe(){}},addEventListener:(type,cb)=>{handlers[type]=cb}};
  context.window=context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../ui/menu-surface-shell.js'),'utf8')+'\nglobalThis.guard=KinanMenuSurface;',context);
  const g=context.guard;assert(g.sync(true));assert(g.wheelTarget(20,30,'downloadsPopover','downloadsPopover'));assert(!g.wheelTarget(20,30,'downloadsPopover','menu'));
  const event=(type,target,opts={})=>{let rejected=false;handlers[type]({type,target,clientX:20,clientY:30,detail:1,preventDefault(){rejected=true},stopImmediatePropagation(){},...opts});return rejected};
  const wheelArgs={deltaX:5,deltaY:100,isTrusted:true};
  let ticket=g.armWheel(20,30,'downloadsPopover','downloadsPopover',5,100);assert(ticket);
  assert(!event('wheel',a,wheelArgs));assert(event('wheel',a,wheelArgs),'duplicate wheel denied');
  ticket=g.armWheel(20,30,'downloadsPopover','downloadsPopover',5,100);assert(ticket);clock.t+=301;assert(event('wheel',a,wheelArgs),'late wheel denied');
  ticket=g.armWheel(20,30,'downloadsPopover','downloadsPopover',5,100);assert(ticket);assert(event('wheel',a,{...wheelArgs,isTrusted:false}),'untrusted forwarded source wheel denied');
  ticket=g.armWheel(20,30,'downloadsPopover','downloadsPopover',5,100);assert(ticket);assert(event('wheel',a,{...wheelArgs,deltaY:300}),'different wheel delta denied');
  ticket=g.armWheel(20,30,'downloadsPopover','downloadsPopover',5,100);assert(ticket);g.cancelWheel(ticket);assert(event('wheel',a,wheelArgs),'cancelled wheel denied');
  assert(!event('wheel',outside,{...wheelArgs,clientX:100}),'normal unrelated shell wheel unaffected');
  console.log('PASS wheel source one-shot capture: receipt, duplicate, expiry, synthetic, mismatched delta, cancelled, outside');
  const key=g.hit(20,30,'downloadsPopover').key;
  assert(g.armClick(key,20,30,'downloadsPopover'));clock.t+=351;assert(event('pointerdown',a));assert(event('pointerup',a));assert(event('click',a));
  assert(g.armClick(key,20,30,'downloadsPopover'));assert(event('click',a,{clientX:26}),'displaced click rejected');
  assert(g.armClick(key,20,30,'downloadsPopover'));hit=b;assert(event('click',b),'replaced row rejected');
  hit=a;assert(g.armClick(key,20,30,'downloadsPopover'));assert(!event('pointerdown',a));assert(!event('pointerup',a));assert(!event('click',a));assert(event('click',a),'duplicate click not armed');
  doc.activeElement=a;assert(g.armKey(key));doc.activeElement=b;assert(event('keydown',b,{key:'Enter'}));assert(event('click',b,{detail:0}));
  doc.activeElement=a;assert(g.armKey(key));assert(!event('keydown',a,{key:'Enter'}));assert(!event('click',a,{detail:0}));
  assert(g.armClick(key,20,30,'downloadsPopover'));assert(!event('click',outside,{clientX:100}),'genuine outside input passed');
  ticket=g.armWheel(20,30,'downloadsPopover','downloadsPopover',5,100);assert(ticket);g.invalidate();assert(event('click',a),'canceled pending click cannot fire after invalidation');clock.t+=501;assert(!event('wheel',outside,wheelArgs),'future matching ordinary wheel after bounded tombstone is not swallowed');
  console.log('PASS shell fail-closed guard: expiry, displacement, replacement, duplicate, focused key race and outside input');
  const m={id:'menu',hidden:false,getClientRects:()=>[{}],contains:node=>node.panel===m};
  const sub={id:'kxSubmenu',hidden:false,getClientRects:()=>[{}],contains:node=>node.panel===sub};
  nodes.menu=m;nodes.kxSubmenu=sub;panel.hidden=true;
  function cascade(nodePanel,isCopy){const e={panel:nodePanel,disabled:false,getAttribute:()=>null,hasAttribute:k=>isCopy&&k==='data-kx-sub-index'};e.closest=s=>s==='#kxSubmenu'?isCopy?sub:null:s.includes('#menu')?nodePanel:s.includes('button')?e:s==='.kx-cascade-items[hidden]'&&!isCopy?{}:null;return e}
  const copy=cascade(sub,true),original=cascade(m,false),replacement=cascade(m,false);
  let mapped=original,actions=0;
  const close=()=>{sub.hidden=true};
  original.click=()=>{if(!event('click',original,{detail:0}))actions++};
  replacement.click=()=>{if(!event('click',replacement,{detail:0}))actions++};
  context.KINAN_SUBMENU={originalFor:()=>mapped,close};
  assert(g.sync(true));hit=copy;assert(g.wheelTarget(20,30,'menu','kxSubmenu'));assert(!g.wheelTarget(20,30,'menu','downloadsPopover'));const copyKey=g.hit(20,30,'menu').key;
  assert(g.armClick(copyKey,20,30,'menu'));assert(event('click',copy),'copied event stopped before document capture');
  assert.equal(actions,1);
  assert(!g.forwardCascade(copy,original,close));assert.equal(actions,1,'one-shot original action');
  assert(event('click',original,{detail:0}),'direct hidden row click rejected');
  sub.hidden=false;mapped=null;assert(g.armClick(copyKey,20,30,'menu'));assert(event('click',copy));
  assert(!g.forwardCascade(copy,original,close));assert.equal(actions,1,'stale mapping rejected');
  sub.hidden=false;assert(g.armClick(copyKey,20,30,'menu'));assert(event('click',copy));
  assert(!g.forwardCascade(copy,original,close));assert.equal(actions,1,'removed original rejected');
  console.log('PASS cascade copy->original one-shot dispatch; replaced/removed/double/or direct hidden row blocked');
 }
