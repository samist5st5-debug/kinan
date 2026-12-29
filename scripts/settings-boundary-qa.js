'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const order=[...read('ui/index.html').matchAll(/<script\s+src="([^"]+)"/g)].map(x=>x[1]);
const chain=['home-preferences.js','theme-preferences.js','../electron/internal-addons.js','kinan-experience.js','app.js','app-boot.js'];
for(const [i,file] of chain.entries()){
 assert.equal(order.filter(x=>x===file).length,1,file+' is loaded once');
 if(i)assert(order.indexOf(chain[i-1])<order.indexOf(file),file+' is loaded after its dependency');
}
assert(!order.some(file=>file.startsWith('settings/')));
assert.equal([...read('ui/app.js').matchAll(/window\.KINAN_EXPERIENCE\(/g)].length,1);
const window={};vm.runInNewContext(read('ui/kinan-experience.js'),{window});
assert.deepEqual(Object.keys(window),['KINAN_EXPERIENCE']);
assert.equal(typeof window.KINAN_EXPERIENCE,'function');
// Exercise the shell's factory with its real preference modules and a minimal DOM.
function startup(source){
 const events=[];
 const dom={addEventListener(type){events.push(type)},getElementById(){return null}};
 dom.body={dataset:{},classList:{toggle(){},contains(){return false}},style:{setProperty(){},removeProperty(){}}};
 dom.querySelectorAll=()=>[];
 const ctx={...dom,document:dom,MutationObserver:class{observe(){}}};
 ctx.window=ctx;
 const prefs={wallpaper:{}};
 for(const file of chain.slice(0,chain.indexOf('kinan-experience.js')))
  vm.runInNewContext(read('ui/'+file),ctx,{filename:file});
 vm.runInNewContext(source,ctx);
 const controller=ctx.KINAN_EXPERIENCE({getPref:()=>prefs,getLocale:()=>'en',applyWallpaper(){},api:{},overlay:dom});
 const sections=controller.sections();
 assert(sections.some(s=>s.id==='privacy')&&sections.some(s=>s.id==='about'));
 return JSON.stringify({sections,prefs,events});
}
const parts=fs.readdirSync(path.join(root,'ui/settings')).filter(f=>f.endsWith('.js')).sort();
const source=['_begin.txt',...parts,'_end.txt'].map(f=>read('ui/settings/'+f)).join('');
assert.equal(startup(read('ui/kinan-experience.js')),startup(source),'Settings startup matches numbered source order');
const preview=read('scripts/build-web-preview.js');
assert(preview.includes("'kinan-experience.js'")&&!preview.includes("'settings/"));
execFileSync(process.execPath,[path.join(__dirname,'build-settings.js'),'--check'],{stdio:'inherit'});
console.log('PASS settings: deterministic bundle, one factory and one shell consumer in dependency order.');
// Exercise the actual picker markup and change branches without a browser or IPC.
function checkSitePermissions(){
 const body=read('ui/settings/12-core-settings.js'),handlers=read('ui/settings/31-core-handlers.js');
 function between(src,start,end){
  const i=src.indexOf(start),j=src.indexOf(end,i);
  assert(i>=0&&j>i,start);
  return src.slice(i,j);
 }
 const first='https://first.test/',second='https://second.test/path',writes=[],reads=[];
 let html;
 const ctx={URL,b:{tabs:[{url:first},{url:second}]},tr:String,esc:String,note:String,h:{notify(){}},
  api:{async sitePermissionSet(...args){writes.push(args);return true},async sitePermissionGet(url){reads.push(url);return {}}},
  $:()=>({querySelectorAll:()=>[field('permission')]})};
 function field(name,value){
  const tag=html.match(new RegExp('<select data-kx-site-'+name+'[^>]*>'))[0];
  const dataset={};
  for(const [,key,v] of tag.matchAll(/data-([\w-]+)(?:="([^"]*)")?/g))
   dataset[key.replace(/-(.)/g,(_,c)=>c.toUpperCase())]=v??'';
  return {value,dataset,hasAttribute:key=>tag.includes(key)};
 }
 vm.runInNewContext(between(body,'const permissionSite=', 'function settingsBody(')+
  "let section='privacy';function render(key='privacy'){"+
  between(body,'const availableSites=',"if(key==='floating')")+
  between(body,"if(key==='privacy'){","return group('kxSecurityTitle'")+
  'return permissions;}}'+between(body,'async function loadPermissions()', '// Field memory')+
  'function change(x){'+between(handlers,"if(x.id==='vaultCategory')", "if(x.dataset.kxSize")+
  between(handlers,'if(x.dataset.kxSitePermission)',"if(x.hasAttribute('data-home-search')")+'}',ctx);
 ctx.drawSettings=()=>{html=ctx.render();void ctx.loadPermissions()};
 ctx.drawSettings();
 assert(html.includes('value="'+first+'" selected'));
 ctx.change(field('select',second));
 assert(html.includes('value="'+second+'" selected'));
 ctx.change(field('permission','block'));
 html=''; // Reopen the privacy page in the same Settings instance.
 ctx.drawSettings();
 assert(html.includes('value="'+second+'" selected'));
 ctx.b.tabs=[{url:'kinan://settings'},{url:first}];
 ctx.drawSettings();
 assert(html.includes('value="'+first+'" selected'));
 ctx.change(field('permission','allow'));
 ctx.b.tabs.pop();
 html=ctx.render();
 assert(!html.includes('data-kx-site-permission'));
 assert.deepEqual(reads,[first,second,second,first]);
 assert.deepEqual(writes,[[second,'notifications','block'],[first,'notifications','allow']]);
}
checkSitePermissions();
