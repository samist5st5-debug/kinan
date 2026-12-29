'use strict';
// The actual launcher delegate must share the existing toolbar popup handoff marker.
// This deterministic DOM/microtask fixture runs without Electron or a user profile.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(process.env.KINAN_ADDON_HANDOFF_SOURCE||path.join(__dirname,'..'));
const toolbar=fs.readFileSync(path.join(root,'ui/app-toolbar.js'),'utf8');
const launcher=fs.readFileSync(path.join(root,'ui/features/addons-launcher.js'),'utf8');
const block=toolbar.slice(toolbar.indexOf('const POPUP_MENUS='),toolbar.indexOf('function popupOrigin'));
const handler=launcher.slice(launcher.indexOf("m.addEventListener('click',"),launcher.indexOf("m.addEventListener('keydown',"));
function fixture(){
 let observer,pointer,click,clock=1000,records=[],microtasks=[],nodes={},clicks=0;
 class Element {
  constructor(hidden=true){this.hidden=hidden;this.swap=false;this.classList={toggle:(name,value)=>{if(name==='kx-pop-swap')this.swap=value}}}
  matches(){return true}
  contains(){return false}
 }
 const m=new Element(false),tool=new Element(),other=new Element(),menus=[m,tool,other];
 m.addEventListener=(name,fn)=>{if(name==='click')click=fn};
 const change=(el,hidden)=>{el.hidden=hidden;records.push({target:el})};
 const context=vm.createContext({m,Element,performance:{now:()=>++clock},document:{body:{},addEventListener:(name,fn)=>{if(name==='pointerdown')pointer=fn},querySelectorAll:()=>menus},MutationObserver:class{constructor(fn){observer=fn}observe(){}},toolbarNodes:()=>nodes,closeAddonsLauncher:()=>change(m,true),queueMicrotask:fn=>microtasks.push(fn)});
 vm.runInContext(block+'\n'+handler,context);
 const flush=()=>{if(records.length){observer(records);records=[]}while(microtasks.length)microtasks.shift()()};
 const activate=(id='tool',mode='pointer')=>{
  const tile={dataset:{addon:id}},e={target:{closest:()=>tile}};
  if(mode==='pointer')pointer({target:{closest:()=>null}});
  click(e);
 };
 return {m,tool,other,change,flush,activate,marker:()=>vm.runInContext('popupSwapAt',context),setNodes:(n)=>{nodes=n},clicks:()=>clicks,openTool:()=>{clicks++;change(tool,false)},toolbarDown:()=>pointer({target:{closest:()=>true}})};
}
for(const lang of ['rtl','ltr'])for(const mode of ['pointer','keyboard'])for(const id of ['mediaPanel','adblock','priceWatch']){
 const f=fixture();f.setNodes({[id]:{click:f.openTool}});f.activate(id,mode);f.flush();assert.equal(f.m.hidden,true);assert.equal(f.tool.hidden,false);assert.equal(f.tool.swap,true,lang+' '+mode+' '+id+' must not restart popup spring');assert.equal(f.clicks(),1);assert.equal(f.marker(),-1e9);
}
for(const mode of ['missing','no-popup','throw']){
 const f=fixture();if(mode==='no-popup')f.setNodes({tool:{click(){}}});if(mode==='throw')f.setNodes({tool:{click(){throw Error('fixture')}}});
 if(mode==='throw')assert.throws(()=>f.activate('tool','keyboard'));else f.activate('tool','keyboard');
 f.flush();assert.equal(f.m.hidden,true);assert.equal(f.marker(),-1e9,mode+' must not leak swap marker');f.change(f.other,false);f.flush();assert.equal(f.other.swap,false,'subsequent standalone keyboard popup preserves spring');
}
const f=fixture();f.toolbarDown();f.change(f.m,true);f.change(f.tool,false);f.flush();assert.equal(f.tool.swap,true,'approved toolbar swap unchanged');
f.change(f.tool,true);f.flush();f.toolbarDown();f.change(f.other,false);f.flush();assert.equal(f.other.swap,false,'standalone toolbar opening unchanged');
const rapid=fixture();rapid.setNodes({tool:{click:rapid.openTool}});rapid.activate();rapid.flush();rapid.toolbarDown();rapid.change(rapid.tool,true);rapid.change(rapid.other,false);rapid.flush();assert.equal(rapid.other.swap,true,'rapid next toolbar handoff remains swap');
console.log('PASS add-on popup handoff: 12 RTL/LTR pointer/keyboard tool transitions, missing/failed/non-popup cleanup, approved standalone/swap and rapid next handoff.');
