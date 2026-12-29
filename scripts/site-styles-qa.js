'use strict';
/* Site styles «مظهر الموقع» (feat/site-styles): the CSS checker, the option sheet, storage and export/import, the
   selector the page picker builds, the page layer, the window channels and the settings wiring. Node only. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const SPLIT=new Set(['ui/app.js','ui/app-toolbar.js','ui/app-panels.js','ui/app-managers.js','ui/app-events.js']); // split plan phase 3: these read with their ui/features parts
const root=path.join(__dirname,'..'),read=f=>(SPLIT.has(f)?require('./ui-source.js').partSource(f.slice(3)):fs.readFileSync(path.join(root,f),'utf8'));
const S=require(path.join(root,'electron','site-styles.js'));
const Q=String.fromCharCode(34),BS=String.fromCharCode(92);
let passed=0;
const ok=name=>{passed++;console.log('ok '+passed+' - '+name)};

// 1. The CSS checker: what a page may be given, and the reasons it refuses anything else.
const sanitize=css=>S.sanitizeCss(css);
assert.equal(sanitize('a{color:red}').css,'a{color:red}','plain CSS passes');
assert.equal(sanitize('a{color:red}/* note */').css,'a{color:red}','comments are removed before the checks');
assert.equal(sanitize('a{/* unfinished').error,'comment','an unfinished comment is refused');
assert.equal(sanitize('@import url(https://x.test/a.css)').error,'import','import is refused');
assert.equal(sanitize('@im'+BS+'70 ort url(https://x.test/a.css)').error,'import','an escaped @import cannot hide from the check');
assert.equal(sanitize('a{width:expression(alert(1))}').error,'script','expression is refused');
assert.equal(sanitize('a{behavior:url(#x)}').error,'script','behavior is refused');
assert.equal(sanitize('a{-moz-binding:url(#x)}').error,'script','-moz-binding is refused');
assert.equal(sanitize('a{background:url(https://tracker.test/p.gif)}').error,'externalUrl','an external url is refused');
assert.equal(sanitize('a{background:u'+BS+'72 l(https://t.test/x)}').error,'externalUrl','an escaped url() is caught');
assert.equal(sanitize('a{background:url('+Q+'https://t.test/x'+Q+')}').error,'externalUrl','a quoted external url is refused');
assert.equal(sanitize('a{fill:url(#g)}').ok,true,'a fragment url is allowed');
assert.equal(sanitize('a{background:url(data:image/png;base64,AAAA)}').ok,true,'a small data url is allowed');
assert.equal(sanitize('a{background:url(data:image/png;base64,'+'A'.repeat(9000)+')}').error,'dataTooLarge','a large data url is refused');
assert.equal(sanitize('a{background:url(javascript:alert(1))}').error,'script','javascript: is refused');
assert.equal(sanitize('a{color:red}'+'x'.repeat(70000)).error,'tooLarge','a rule over 64 KB is refused');
assert.equal(sanitize(undefined).css,'','an empty rule is an empty sheet');
assert.equal(S.selectorOk('#main .card'),true,'a normal selector is accepted');
assert.equal(S.selectorOk('a{display:none}'),false,'a selector that could open a rule is refused');
assert.equal(S.selectorOk('x'.repeat(301)),false,'an over-long selector is refused');
assert.equal(S.selectorOk('button[data-testid'+'='+Q+'save'+Q+']'),true,'the attribute selector the picker builds is accepted');
ok('sanitizer: import, script, external url, data url and size limits, with a reason for each');

// 2. The sheet built from the no-code options: declarations carry !important and fonts never download.
assert.equal(S.cssFromOptions('',{hide:true}),'body { display: none !important; }','hide targets the whole page by default');
const optionsSheet=S.cssFromOptions('#main',{fontSize:18,fontFamily:'cairo',color:'#FF0000',background:'#ffffff',maxWidth:720,lineHeight:1.6});
assert.match(optionsSheet,/^#main, :is\(#main\) /,'the chosen selector is the rule target');
assert.ok(optionsSheet.split('\n').every(rule=>rule.startsWith('#main')),'no rule reaches outside the chosen selector');
assert.match(optionsSheet,/\n#main \{ background-color: #ffffff !important; max-width: 720px !important;/,'the box options stay on the target alone');
assert.match(optionsSheet,/font-size: 18px !important;/);
assert.match(optionsSheet,/font-family: Cairo,'Noto Kufi Arabic',sans-serif !important;/,'a local font stack, never a downloaded one');
assert.match(optionsSheet,/color: #ff0000 !important;/,'a colour is lower-cased hex');
assert.match(optionsSheet,/background-color: #ffffff !important;/);
assert.match(optionsSheet,/max-width: 720px !important;/);
assert.match(optionsSheet,/line-height: 1.6 !important;/);
assert.match(optionsSheet,/margin-left: auto !important; margin-right: auto !important;/,'a maximum width is centred');
assert.equal(S.cssFromOptions('body',{fontSize:99,color:'red',maxWidth:999}),'','values outside the allowed lists are dropped');
for(const [name,stack] of Object.entries(S.FONTS)){
 if(!stack)continue;
 assert.doesNotMatch(stack,/url\(|@font-face/i,name+' is a local stack');
 assert.match(stack,/^(?:[A-Za-z][\w -]*|'[^']+')(?:,|$)/,'a font stack starts with a family name');
}
assert.equal(Object.keys(S.FONTS).length,11,'every font choice in the editor (and the default) has a stack');
ok('options sheet: !important declarations, local fonts only, invalid values dropped');

// 3. Storage: legacy and partial profiles normalize quietly, a bad rule is dropped instead of applied.
assert.deepEqual(S.normalizeStyles(undefined),{sites:{}},'a profile without the field starts empty');
assert.deepEqual(S.normalizeStyles('nope'),{sites:{}},'a corrupt value cannot crash the read');
const legacy=S.normalizeStyles({sites:{'WWW.Example.com':{selector:'#main',css:'',options:{hide:true}}}});
assert.deepEqual(Object.keys(legacy.sites),['example.com'],'www. is the same site and hosts are lower-cased');
const legacyRule=legacy.sites['example.com'];
assert.equal(legacyRule.enabled,true,'a rule saved before this feature existed is on');
assert.equal(legacyRule.options.hide,true);
assert.equal(typeof legacyRule.createdAt,'number');
assert.equal(typeof legacyRule.updatedAt,'number');
assert.deepEqual(S.normalizeStyles({sites:{'bad host!!':{selector:'#a'},'ok.test':{selector:'#b'}}}).sites['bad host!!'],undefined,'an invalid host is dropped');
assert.equal(S.normalizeStyles({sites:{'evil.test':{selector:'#a',css:'a{behavior:url(#x)}'}}}).sites['evil.test'],undefined,'a rule with refused CSS is dropped, never applied');
assert.equal(S.normalizeStyles({sites:{'off.test':{selector:'#a',enabled:false}}}).sites['off.test'].enabled,false,'a paused rule stays paused');
ok('storage: migration from a profile without the field, www., invalid hosts and refused CSS');

// 4. Editing a rule: the checks the window gets back, and the parent host the editor may save for.
assert.equal(S.saveRule({sites:{}},{}).error,'host','a rule needs a site');
assert.equal(S.saveRule({sites:{}},{url:'https://example.com/',selector:'#a'}).ok,true);
const emptySave=S.saveRule({sites:{}},{url:'https://example.com/'});
assert.equal(emptySave.error,'empty','a rule with nothing to do is refused');
const braceSave=S.saveRule({sites:{}},{url:'https://example.com/',selector:'a{b}'});
assert.equal(braceSave.error,'selector');
const first=S.saveRule({sites:{}},{url:'https://example.com/a',host:'example.com',selector:'#a',css:'',options:{hide:true},subdomains:true,matched:3,now:10});
assert.ok(first.ok);
assert.equal(first.style.host,'example.com','the host the window asked for is used');
assert.deepEqual(first.style.lastMatch,{count:3,at:10},'the picker count is saved with the rule');
const second=S.saveRule(first.styles,{url:'https://example.com/a',host:'example.com',selector:'#a',options:{fontSize:18},now:20});
assert.equal(second.style.createdAt,10,'editing keeps the creation time');
assert.equal(second.style.updatedAt,20);
assert.equal(second.style.lastMatch.count,3,'editing without a new count keeps the last one');
assert.equal(second.style.enabled,true,'editing keeps the rule on');
let many={sites:{}};
for(let i=0;i<400;i++){const saved=S.saveRule(many,{url:'https://h'+i+'.test/',selector:'#a'});assert.ok(saved.ok,'site '+i+' saves');many=saved.styles}
assert.equal(S.saveRule(many,{url:'https://one-more.test/',selector:'#a'}).error,'limit','the 401st site is refused');
assert.equal(S.countStyles(many),400);
ok('editing: required host, empty rule, selector guard, creation time kept, 400 site limit');

// 5. Which rule applies, and what the page layer inserts for it.
const styles=S.saveRule({sites:{}},{url:'https://example.com/',selector:'#main',css:'body{background:#000}',options:{hide:false,fontSize:18},subdomains:true}).styles;
assert.equal(S.ruleFor(styles,'https://example.com/x').host,'example.com','the exact host applies');
assert.equal(S.ruleFor(styles,'https://ar.example.com/x').host,'example.com','a subdomain inherits when subdomains is on');
assert.equal(S.ruleFor(styles,'https://www.example.com/x').host,'example.com','www. is the same site');
assert.equal(S.ruleFor(styles,'https://other.test/'),null,'an unrelated site gets nothing');
assert.equal(S.ruleFor(styles,'file:///C:/x.html'),null,'not a web page');
const sheet=S.sheetFor(styles,'https://ar.example.com/x');
assert.equal(sheet.host,'example.com');
assert.ok(sheet.css.indexOf('font-size: 18px')<sheet.css.indexOf('body{background:#000}'),'the person own CSS comes after the option rules');
const sub=S.saveRule({sites:{}},{url:'https://example.com/',selector:'#a'}).styles;
assert.equal(S.ruleFor(sub,'https://ar.example.com/'),null,'a rule without subdomains stays on its host');
const paused=S.setEnabled(styles,'example.com',false);
assert.equal(S.sheetFor(paused,'https://example.com/'),null,'a paused rule inserts nothing');
assert.equal(S.countStyles(paused),1,'a paused rule is still saved');
ok('rules: exact host, optional subdomains, user CSS last, a paused rule inserts nothing');

// 6. Delete and the JSON file: nothing is removed by an import, and a bad entry is counted, not applied.
assert.equal(S.removeRule(styles,'example.com').sites['example.com'],undefined);
assert.equal(S.removeRule(styles,'nothing.test'),null);
assert.deepEqual(S.removeAll(),{sites:{}});
const exported=S.exportStyles(styles,{now:5});
assert.equal(exported.format,'kinan-site-styles');
assert.equal(exported.version,1);
assert.equal(exported.createdAt,new Date(5).toISOString());
const text=JSON.stringify(exported);
const imported=S.importStyles({sites:{'keep.test':{selector:'#keep'}}},text);
assert.equal(imported.added,1,'a missing host is added');
assert.equal(imported.updated,0);
assert.equal(imported.styles.sites['keep.test'].selector,'#keep','an import never removes a local rule');
const again=S.importStyles(imported.styles,text);
assert.equal(again.added,0);
assert.equal(again.updated,1);
assert.equal(S.importStyles({sites:{}},'not json').error,'json');
assert.equal(S.importStyles({sites:{}},JSON.stringify({format:'other'})).error,'format');
const partial=S.importStyles({sites:{}},JSON.stringify({format:'kinan-site-styles',version:1,sites:{'ok.test':{selector:'#b'},'bad host!!':{selector:'#a'},'evil.test':{selector:'#a',css:'a{behavior:url(#x)}'}}}));
assert.equal(partial.added,1);
assert.equal(partial.skipped,2,'a bad entry is counted, not applied');
ok('export and import: a versioned file, add or update only, bad entries counted');

// 7. The selector the picker builds: stable first (id, a fixed data- attribute, class names), then the shortest
// ancestor path. Tested with the exact function the page preload runs, against a fixed document.
const preload=read('electron/page-preload.js');
const selStart=preload.indexOf('/* site-style-selector:start */'),selEnd=preload.indexOf('/* site-style-selector:end */');
assert.ok(selStart>0&&selEnd>selStart,'the selector algorithm sits between its QA markers');
const build=new Function(preload.slice(selStart,selEnd)+';return buildSiteStyleSelector;')();
assert.equal(typeof build,'function');

function makePage(){
 const html={tag:'html',id:'',classes:[],attrs:[],parent:null,children:[]};
 const body={tag:'body',id:'',classes:[],attrs:[],parent:html,children:[]};
 html.children.push(body);
 const make=(tag,opts={},parent=body)=>{
  const node={tag,id:opts.id||'',classes:opts.classes||[],attrs:opts.attrs||[],parent,children:[]};
  parent.children.push(node);
  return node;
 };
 const walk=(node,list)=>{list.push(node);for(const child of node.children)walk(child,list)};
 const everything=()=>{const list=[];walk(html,list);return list};
 const part=text=>{
  const out={tag:'',id:'',classes:[],attr:null,nth:0};
  let rest=text;
  const mark=rest.lastIndexOf(':nth-of-type(');
  if(mark>=0){out.nth=Number(rest.slice(mark+13,-1));rest=rest.slice(0,mark)}
  if(rest.startsWith('#')){out.id=rest.slice(1);return out}
  const bracket=rest.indexOf('[');
  if(bracket>=0){
   out.tag=rest.slice(0,bracket);
   const inside=rest.slice(bracket+1,-1),eq=inside.indexOf('=');
   out.attr=[inside.slice(0,eq),inside.slice(eq+1).slice(1,-1)];
   return out;
  }
  const bits=rest.split('.');
  out.tag=bits.shift();out.classes=bits;
  return out;
 };
 const sameTagSiblings=node=>node.parent?node.parent.children.filter(item=>item.tag.toLowerCase()===node.tag.toLowerCase()):[];
 const nthOk=(node,p)=>!p.nth||sameTagSiblings(node).indexOf(node)+1===p.nth;
 const matches=(node,p)=>{
  if(p.id)return node.id===p.id;
  if(p.attr){
   if(node.tag.toLowerCase()!==p.tag.toLowerCase())return false;
   return node.attrs.some(pair=>pair[0]===p.attr[0]&&pair[1]===p.attr[1]);
  }
  if(node.tag.toLowerCase()!==p.tag.toLowerCase())return false;
  return p.classes.every(name=>node.classes.includes(name));
 };
 const api={
  count(selector){
   if(!selector)return 0;
   const parts=selector.split(' > ').map(part);
   const last=parts[parts.length-1];
   return everything().filter(node=>node!==html&&node!==body).filter(node=>{
    if(!matches(node,last)||!nthOk(node,last))return false;
    let current=node;
    for(let i=parts.length-2;i>=0;i--){
     let found=null;
     for(let parent=current.parent;parent&&parent!==html;parent=parent.parent){
      if(matches(parent,parts[i])&&nthOk(parent,parts[i])){found=parent;break}
     }
     if(!found)return false;
     current=found;
    }
    return true;
   }).length;
  },
  info(node){return node?{tag:node.tag,id:node.id,classes:node.classes.slice(),attrs:node.attrs.map(pair=>pair.slice())}:null},
  parent(node){return node?node.parent:null}
 };
 return {html,body,make,api};
}

const page=makePage();
const selectorOf=node=>{
 const result=build(node,page.api);
 assert.ok(result.selector,'a selector was built');
 assert.equal(page.api.count(result.selector),1,'the selector points at exactly one element: '+result.selector);
 return result.selector;
};
const hero=page.make('div',{id:'hero'});
assert.equal(selectorOf(hero),'#hero','a stable id wins');
const card=page.make('div',{classes:['card','card--wide','featured']});
assert.equal(selectorOf(card),'div.card.card--wide.featured','three stable class names describe the element');
const saveButton=page.make('button',{classes:['btn'],attrs:[['data-testid','save']]});
assert.equal(selectorOf(saveButton),'button[data-testid='+Q+'save'+Q+']','a fixed data- attribute is preferred over a class');
const generated=page.make('div',{id:'css-1x2y3z',classes:['thumb']});
const generatedSelector=selectorOf(generated);
assert.ok(!generatedSelector.includes('css-1x2y3z'),'a generated id is never used');
assert.equal(generatedSelector,'div.thumb','the stable class beside it is used instead');
const active=page.make('div',{classes:['active']});
assert.ok(!selectorOf(active).includes('active'),'a state class that changes between visits is skipped');
const panelOne=page.make('div',{classes:['panel']});
page.make('div',{classes:['panel']});
assert.match(selectorOf(panelOne),/:nth-of-type\(/,'the last resort names the position among same-tag siblings');
assert.equal(build(page.html,page.api).selector,'','the whole document is not a target');
assert.equal(build(page.body,page.api).selector,'','the body is not a target');
assert.equal(build(null,page.api).selector,'','nothing selected is not a target');
ok('selector: id, then data- attribute, then class names, then the shortest path, generated and state names skipped');

// 8. The page layer: one inserted sheet per page, replaced on edit and removed on stop, never inserted for a
// private window or a PDF.
const {createSiteStyleLayer}=require(path.join(root,'electron','site-style-apply.js'));
const layerStyles=S.saveRule({sites:{}},{url:'https://example.com/',selector:'#main',options:{fontSize:18},subdomains:true}).styles;
const wc=()=>{
 const calls={insert:[],remove:[],sent:[]};
 const page={id:7,url:'https://example.com/a',destroyed:false,
  getURL(){return page.url},
  isDestroyed(){return page.destroyed},
  insertCSS(css,opts){calls.insert.push({css,opts});return Promise.resolve('key'+calls.insert.length)},
  removeInsertedCSS(key){calls.remove.push(key);return Promise.resolve()},
  send(channel,payload){calls.sent.push({channel,payload})},
  on(){}};
 return {page,calls};
};
(async()=>{
const {popupButtonSheet,buttonUrl}=require('../electron/popup-button-style.js');
const prefs={dashboardLayout:{look:{accentGradient:true}}};
const normal={p:{private:false,popupWindow:false}},popup={p:{private:false,popupWindow:true}};
const target=new URL('https://example.com');
const local=file=>buttonUrl({getURL:()=>require('node:url').pathToFileURL(path.join(root,file)).href});
assert.equal(local('ui/index.html'),null);
const tool=local('electron/floating/floating-bar.html');
assert(popupButtonSheet(tool,null,prefs).css.includes('button:is(.primary,.is-primary)'));
assert.equal(popupButtonSheet(tool,{p:{private:true}},prefs),null);
assert.equal(popupButtonSheet(tool,null,{dashboardLayout:{...prefs.dashboardLayout,highContrast:true}}),null);
for(const url of [target,new URL('http://fixture.test/calendar'),new URL('about:blank')]){
 assert.equal(buttonUrl({getURL:()=>url.href}),null);
 for(const owner of [normal,popup,{...normal,tab:{popupDocument:true}},null])
  assert.equal(popupButtonSheet(url,owner,prefs),null,'site dialogs, menus, reactions and popups keep their own CSS');
}
const test=wc();
const buttons=createSiteStyleLayer({urlFor:buttonUrl,sheetFor:url=>popupButtonSheet(url,null,prefs)});
await buttons.sync(test.page);
assert.equal(test.calls.insert.length,0);
test.page.url=tool.href;
await buttons.sync(test.page);
assert.equal(test.calls.insert.length,1);
prefs.dashboardLayout.look.accentGradient=false;
await buttons.sync(test.page);
assert.deepEqual(test.calls.remove,['key1'],'turning off gradients drops the floating tool sheet');
const first=wc();
let activeStyles=layerStyles;
const layer=createSiteStyleLayer({sheetFor:url=>S.sheetFor(activeStyles,url)});
await layer.sync(first.page);
assert.equal(first.calls.insert.length,1,'one sheet is inserted for a matching page');
assert.equal(first.calls.insert[0].opts?.cssOrigin,undefined,'never a user-origin sheet: Electron cannot remove one (scripts/site-styles-runtime.js)');
assert.match(first.calls.insert[0].css,/font-size: 18px/);
assert.equal(first.calls.sent[0].channel,'kinan:site-style-measure','the page is asked to count its matches');
await layer.sync(first.page);
assert.equal(first.calls.insert.length,1,'an unchanged page is not touched again');
activeStyles=S.saveRule(layerStyles,{url:'https://example.com/',selector:'#main',options:{fontSize:22}}).styles;
await layer.sync(first.page);
assert.equal(first.calls.insert.length,2,'an edit inserts the new sheet');
assert.deepEqual(first.calls.remove,['key1'],'and only then removes the old one, so the page does not blink');
first.page.url='https://other.test/';
await layer.sync(first.page);
assert.deepEqual(first.calls.remove,['key1','key2'],'leaving the site removes its sheet');
assert.equal(layer.activeHosts().length,0);
const pdf=wc();pdf.page.url='https://example.com/file.pdf';
const pdfLayer=createSiteStyleLayer({sheetFor:url=>S.sheetFor(layerStyles,url)});
await pdfLayer.sync(pdf.page);
assert.equal(pdf.calls.insert.length,0,'the PDF viewer is not styled');
const privatePage=wc();privatePage.page.url='https://example.com/a';
const privateLayer=createSiteStyleLayer({sheetFor:url=>S.sheetFor(layerStyles,url)});
privateLayer.noteCount('example.com',4);
assert.deepEqual(privateLayer.matchFor('example.com'),{count:4,at:privateLayer.matchFor('example.com').at},'a page count is kept for the settings list');
privateLayer.noteCount('example.com',-1);
assert.equal(privateLayer.matchFor('example.com').count,0,'a negative count is clamped to zero, never shown as a match');
ok('page layer: one sheet, edit replaces without a reload, leaving removes, PDFs skipped');

// 9. The window channels and the two page channels: private windows are refused everything, a page may only save a
// rule for itself or a parent domain, and the picker answer is only heard from the top frame of a real tab.
const ipc=require(path.join(root,'electron','site-style-ipc.js'));
const handlers=new Map(),pageHandlers=new Map(),events=[];
const store={siteStyles:{sites:{}}};
let persists=0,notifies=0,pageOwner=null;
const layerStub={matchFor:()=>null,last:null,noteCount:(host,count)=>{layerStub.last=[host,count]},refreshAll:()=>{},clearSite:()=>{}};
ipc.registerSiteStyleIpc({
 handle:(name,fn)=>handlers.set(name,fn),
 onPage:(name,fn)=>pageHandlers.set(name,fn),
 getStore:()=>store,
 persist:()=>{persists++;return true},
 notifyAll:()=>{notifies++},
 findPageOwner:()=>pageOwner,
 safeWebURL:value=>/^https?:\/\//i.test(String(value||'')),
 layer:layerStub,
 dialog:{showOpenDialog:async()=>({canceled:true}),showSaveDialog:async()=>({canceled:true})},
 fs:{promises:{readFile:async()=>'',writeFile:async()=>{}}},
 path:{join:(...parts)=>parts.join('/')},
 app:{getPath:()=>'C:/tmp'},
 nativeText:key=>key
});
const call=(name,...args)=>{assert.ok(handlers.has(name),'handler missing: '+name);return handlers.get(name)(...args)};
assert.equal(handlers.size,12,'twelve window channels: state, get, list, save, enable, delete, delete-all, pick, cancel, export, import, and the general text size (hark/text-size)');
assert.equal(pageHandlers.size,2,'two page channels: the picked element and the match count');
const numericTab={id:7,url:'https://www.example.com/x',view:{webContents:{isDestroyed:()=>false,send:()=>{}}}};
const numericState=call('site-style-state',{private:false,tabs:[numericTab]},7);
assert.equal(numericState.available,true,'a numeric tab id from main finds its tab');
assert.equal(numericState.host,'example.com','the numeric path drops www. as well');
assert.equal(call('site-style-pick',{private:false,tabs:[numericTab]},7),true,'the picker reaches a numeric tab');
const privateWindow={private:true,tabs:[numericTab]}, otherPrivate={private:true,tabs:[numericTab]};
assert.equal(call('site-style-state',privateWindow,7).rule,null);
assert.ok(call('site-style-save',privateWindow,{url:numericTab.url,selector:'#private-rule',options:{fontSize:28}}).ok);
assert.equal(call('site-style-state',privateWindow,7).rule.options.fontSize,28);
assert.deepEqual(call('site-style-list',otherPrivate),[]);
assert.equal(call('site-style-state',{private:false,tabs:[numericTab]},7).rule,null);
assert.equal(persists,0);assert.equal(notifies,0);
assert.equal(call('site-style-enable',privateWindow,'example.com',false),true);
assert.equal(call('site-style-delete',privateWindow,'example.com'),true);
assert.equal(call('site-style-delete-all',privateWindow),true);
assert.equal(call('site-style-pick',privateWindow,7),true);
const tab={id:'t1',url:'https://ar.example.com/page'};
const state=call('site-style-state',{private:false,tabs:[tab]},'t1');
assert.equal(state.available,true);
assert.equal(state.host,'ar.example.com','the page host is lower-cased, www. removed');
assert.equal(state.rule,null,'no rule yet');
assert.deepEqual(call('site-style-save',{private:false}, {url:tab.url,host:'evil.test',selector:'#a'}),{ok:false,error:'host'},'a page cannot save a rule for an unrelated site');
const saved=call('site-style-save',{private:false},{url:tab.url,host:'example.com',selector:'#main',options:{fontSize:18},subdomains:true,matched:2});
assert.ok(saved.ok,'a page may save the parent rule it inherits');
assert.equal(saved.rule.host,'example.com');
assert.equal(persists,1,'the profile is saved');
assert.equal(notifies,1,'every window is told to redraw');
assert.ok(store.siteStyles.sites['example.com'],'the rule lives in the normal profile');
const enabled=call('site-style-enable',{private:false},'example.com',false);
assert.equal(enabled,true,'switching a saved rule persists');
assert.equal(store.siteStyles.sites['example.com'].enabled,false);
assert.equal(call('site-style-delete-all',{private:false}),true,'deleting every rule persists');
assert.deepEqual(store.siteStyles.sites,{},'every rule is gone');

const frame={};
const sender={mainFrame:frame,senderFrame:frame,getURL:()=>'https://example.com/a',send:()=>{}};
const win={webContents:{send:(channel,payload)=>events.push({channel,payload})}};
pageOwner={p:{private:false,win},tab:{id:'t1'}};
pageHandlers.get('kinan:page-site-style-picked')({sender,senderFrame:frame},{selector:'#hero',count:1,label:'div'});
assert.equal(events.length,1,'the window hears a picked element');
assert.equal(events[0].channel,'kinan:site-style-picked');
assert.deepEqual(events[0].payload,{tabId:'t1',cancelled:false,selector:'#hero',count:1,label:'div'});
events.length=0;
pageHandlers.get('kinan:page-site-style-picked')({sender,senderFrame:frame},{selector:'a{display:none}'});
assert.equal(events.length,0,'a selector that could open a rule is never forwarded');
pageHandlers.get('kinan:page-site-style-picked')({sender,senderFrame:{}},{selector:'#x'});
assert.equal(events.length,0,'a frame that is not the top frame is ignored');
pageOwner={p:{private:true,win},tab:{id:'t1'}};
pageHandlers.get('kinan:page-site-style-picked')({sender,senderFrame:frame},{selector:'#x'});
assert.equal(events.length,1,'the private window hears its own picker');
pageOwner={p:{private:false,win},tab:{id:'t1'}};
pageHandlers.get('kinan:page-site-style-count')({sender,senderFrame:frame},{count:3});
assert.deepEqual(layerStub.last,['example.com',3],'the page count is kept for the settings list');
ok('channels: private isolated, parent host accepted, unrelated host refused, top frame only, 11 window and 2 page channels');

const q=String.fromCharCode(39);
// 10. The wiring: policy, preload, command, shortcut, settings section, dictionary and backup.
const policy=read('electron/channel-policy.js');
for(const name of ['site-style-state','site-style-get','site-style-list','site-style-save','site-style-enable','site-style-delete','site-style-delete-all','site-style-pick','site-style-pick-cancel','site-style-export','site-style-import']){
 const at=policy.indexOf(q+name+q);
 assert.ok(at>0,'channel-policy entry missing: '+name);
 const entry=policy.slice(at,policy.indexOf('}',at));
 assert.ok(entry.includes('private:'),name+' names what a private window gets');
 if(name==='site-style-export'||name==='site-style-import'){
  assert.ok(entry.includes('refuse:'),name+' refuses a private window with an answer');
 }
}
for(const name of ['site-style-save','site-style-enable','site-style-delete','site-style-delete-all','site-style-import']){
 const at=policy.indexOf(q+name+q),writes=policy.indexOf('writes:',at);
 assert.ok(writes>at&&policy.slice(writes).startsWith('writes:'+q+'store'+q),name+' writes the profile, so it carries writes: store');
}
assert.equal(handlers.get('site-style-state')!==undefined,true,'state has a handler');
const preload=read('electron/preload.js');
for(const name of ['site-style-state','site-style-save','site-style-export','site-style-import','site-style-pick-cancel'])assert.ok(preload.includes(q+name+q),'preload method missing: '+name);
assert.ok(preload.includes('onSiteStylePicked'),'the picker subscription is exposed');
assert.ok(read('ui/app.js').includes(q+'siteStyles'+q),'the toolbar command opens the editor');
assert.ok(!read('electron/context-menus.js').includes('id==='+q+'siteStyles'+q),'main hands the command to the shell on every page, never swallowing it silently');
const shortcuts=read('ui/shortcuts.js');
assert.ok(shortcuts.includes(q+'siteStyles'+q+','+q+'siteStyles'+q+','+q+'Ctrl+Shift+Y'+q),'the shortcut is registered');
{const K=require(path.join(root,'ui','shortcuts.js'));
 assert.ok(!K.commands.some(c=>c.id==='siteDark'),'dark mode and site styles are one window with one command');
 const moved=raw=>K.bindings(raw).siteStyles;
 assert.equal(moved({siteDark:'Ctrl+Alt+G',siteStyles:'Ctrl+Shift+Y'}),'Ctrl+Shift+Y','the Google Drive default is dropped');
 assert.equal(moved({siteDark:'Ctrl+F6',siteStyles:'Ctrl+Shift+Y'}),'Ctrl+F6','a chosen dark-mode key moves to the window');
 assert.equal(moved({siteDark:'Ctrl+F6',siteStyles:'Ctrl+F3'}),'Ctrl+F3','a key chosen for the window wins');
 assert.equal(moved({siteDark:'',siteStyles:''}),'','an unassigned window stays unassigned');
 assert.equal(K.bindings({siteDark:'Ctrl+F6',find:'Ctrl+F6'}).find,'Ctrl+F6','another command keeps its key');
 assert.equal(K.bindings({siteDark:'Ctrl+Alt+G'}).newTab,'Ctrl+T');}
assert.equal(shortcuts.split(q+'Ctrl+Shift+Y'+q).length-1,1,'Ctrl+Shift+Y is a shortcut once, in the shortcut table');
assert.ok(!require(path.join(root,'ui','shortcuts.js')).commands.some(c=>c.defaultKey==='Ctrl+Alt+G'),'no default on Ctrl+Alt+G: Google Drive holds it system-wide');
{const I18=require(path.join(root,'ui','i18n.js'));for(const l of ['ar','en'])assert.notEqual(I18.translations[l].siteStyles,I18.translations[l].siteDarkTitle,'the two site features have different names')}
const kx=read('ui/kinan-experience.js');
assert.ok(kx.includes('siteStyles:['+q+'kxSiteStyles'+q+','+q+'site-styles'+q+']'),'the settings navigation names the section and its icon');
assert.ok(kx.includes('GROUP_META={siteStyles:['),'GROUP_META gives the section its tile');
assert.ok(kx.includes('if(key==='+q+'siteStyles'+q+')return siteStylesBody();'),'the settings page draws the list');
assert.ok(kx.includes('site-styles-delete-all'),'the settings page can delete every rule');
const pageHtml=read('ui/index.html');
assert.ok(pageHtml.indexOf('site-styles.css')>0&&pageHtml.indexOf('site-styles.css')<pageHtml.indexOf('design-v2.css'),'the sheet loads before the design files');
assert.equal(pageHtml.split('site-styles.js').length-1,1,'the editor script loads once');
assert.ok(read('scripts/build-web-preview.js').includes(q+'site-styles.css'+q),'the web preview ships the sheet');
assert.ok(read('scripts/build-web-preview.js').includes(q+'site-styles.js'+q),'the web preview ships the script');
assert.ok(read('electron/backup.js').includes('siteStyles'),'a backup carries the rules');
const main=read('electron/main.js');
assert.ok(main.includes('siteStyles:{sites:{}}'),'the profile default is an empty rule set');
assert.ok(main.includes('registerSiteStyleIpc('),'the channels are registered');
assert.ok(main.includes('styles:SITE_STYLES.normalizeStyles'),'a backup validator accepts the rules');
assert.ok(read('ui/i18n.js').includes('kxSub_siteStyles:'),'the settings card has a subtitle in both languages');
const {translations}=require(path.join(root,'ui','i18n.js'));
const used=new Set();
for(const file of ['ui/site-styles.js','ui/app-panels.js','ui/kinan-experience.js','electron/site-style-ipc.js']){
 const text=read(file);
 for(const match of text.matchAll(/\bsiteStyles[A-Za-z0-9]*/g)){
  const after=text.slice(match.index+match[0].length,match.index+match[0].length+1);
  if(after!=='(')used.add(match[0]);
 }
}
assert.ok(used.size>=60,'the feature speaks through its own dictionary keys ('+used.size+')');
const missing=[];
for(const key of used)for(const lang of ['ar','en'])if(typeof translations[lang][key]!=='string'||!translations[lang][key].trim())missing.push(lang+':'+key);
assert.deepEqual(missing,[],'every site styles key is in Arabic and English');
for(const key of ['kxSiteStyles','kxSub_siteStyles'])for(const lang of ['ar','en'])assert.ok(translations[lang][key],'settings key '+key+' in '+lang);
const ui=read('ui/site-styles.js');
assert.ok(!/\.innerHTML\s*=/.test(ui),'the editor builds its lists from DOM nodes, never an HTML string assignment');
assert.ok(ui.includes('api.siteStylePickCancel('),'Escape in the shell takes the page picker down too');
assert.ok(!/#[0-9a-f]{3,8}\b/i.test(read('ui/site-styles.css')),'the sheet paints with theme tokens, no hex colours');
assert.ok(!/backdrop-filter|blur\(/.test(read('ui/site-styles.css')),'no surface or blur in the editor');
const sizes=[...read('ui/site-styles.css').matchAll(/font-size:\s*(\d+)px/g)].map(match=>Number(match[1]));
assert.ok(sizes.length>0);
for(const size of sizes)assert.ok(size>=11,'a text size under 11px: '+size);
ok('wiring: policy, preload, command, context menu, shortcut, settings card, dictionary, backup, assets');

console.log('PASS site styles: '+(passed)+' groups, the sheet is checked before it reaches a page, and private rules never write to the profile.');

})().catch(error=>{console.error(error);process.exit(1)});