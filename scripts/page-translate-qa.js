'use strict';
// Page and selection translation wiring. Arabic and English are translated on this device (translation-qa.js,
// translation-runtime.js); Google Translate in a new tab is only the fallback for other languages: its addresses (web
// pages only) and where it is still reached from.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const T=require('../electron/page-translate.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
assert.equal(T.pageUrl('https://example.com/a?b=1&c=ج','ar'),'https://translate.google.com/translate?sl=auto&tl=ar&hl=ar&u='+encodeURIComponent('https://example.com/a?b=1&c=%D8%AC'));
assert(T.pageUrl('https://example.com/','en').includes('&tl=en&'));
assert(T.pageUrl('https://example.com/','fr').includes('&tl=fr&'),'the target chosen in Settings');
for(const bad of ['','x','EN!',null,'english'])assert(T.pageUrl('https://example.com/',bad).includes('&tl=ar&'),'no usable language falls back to Arabic');
for(const bad of ['kinan://home','file:///C:/a','javascript:alert(1)','data:text/html,x','',null])assert.equal(T.pageUrl(bad,'ar'),'');
assert.equal(T.textUrl('  Hello & bye ','ar'),'https://translate.google.com/?sl=auto&tl=ar&op=translate&text=Hello%20%26%20bye');
assert.equal(T.textUrl('   ','ar'),'');
assert.equal(T.textUrl('x'.repeat(9000),'en'),'','never send a truncated translation');
assert(T.textUrl('x'.repeat(5000),'en'));

const main=read('electron/main.js')+require('./ipc-modules-source.js'),menus=read('electron/context-menus.js');
const kx=read('ui/kinan-experience.js'),preload=read('electron/preload.js'),app=read('ui/app.js');
// Google is reached only through translation-settings.js (googleTranslate), which gives no address while the user has
// "Use Google for languages without a downloaded model" off; context-menus.js keeps the raw module only as its default.
const users=require('./electron-files.js').electronFiles().filter(f=>/require\('(?:\.\/|\.\.\/)page-translate\.js'\)/.test(read('electron/'+f)));
assert.deepEqual(users.sort(),['context-menus.js','translation/translation-settings.js'],'page-translate.js is required only by the Settings gate and the menus default');
assert(main.includes("const GOOGLE_TRANSLATE=googleTranslate(()=>store?.translation);"),'main uses the gated Google addresses only');
assert(main.includes("googleTranslate:GOOGLE_TRANSLATE,translateSelectionOn:()=>store?.translation?.selection!==false"),'the menus get the gated addresses and the selection switch');
assert(!/TRANSLATE\.(textUrl|pageUrl)/.test(menus),'the menus never use the raw Google module');
assert(menus.includes("if(translateSelectionOn())items.push({label:nativeText('ctxTranslateSelection')"),'Translate selection only while its switch is on');
assert(main.includes('fallbackUrl:GOOGLE_TRANSLATE.pageUrl,openTab:'),'page fallback wired');
// Exercise the policy through the real page controller rather than matching implementation formatting.
async function checkPageFallbacks(){
 const {createPageTranslation}=require('../electron/translation/page-translation.js');
 const address='https://fixture.invalid/test';
 const missing={lang:'fr',sample:'Une longue phrase qui contient assez de lettres'};
 const english={lang:'en',sample:'This fixture is deliberately long enough to identify the language.'};
 async function check(info,{private:isPrivate=false,allowGoogle=true,canTranslate=false,packOffer=false,target='ar',status,expected=[]}){
  const events=[];
  const service=createPageTranslation({translator:{available:()=>canTranslate},safeWebURL:()=>true,
   fallbackUrl:(url,lang)=>{assert.equal(url,address);assert.equal(lang,target);events.push('fallback');return allowGoogle?'https://fixture.invalid/translation':''},
   openTab:(_owner,href)=>{assert.equal(href,'https://fixture.invalid/translation');events.push('open')},
   offerFallback:(_owner,info)=>{assert.deepEqual(info,{address,lang:target});events.push('ask')},
   offerPack:packOffer?(_owner,info)=>{assert.deepEqual(info,{lang:'fr',address,uiLang:target});events.push('pack');return true}:null});
  let scans=0;const wc={id:1,isDestroyed:()=>false,getURL:()=>address,on(){},once(){},executeJavaScriptInIsolatedWorld:async()=>{if(scans++===0)return info;throw Error('fixture engine failure')}};
  assert.equal(await service.toggle({private:isPrivate},{url:address,view:{webContents:wc}},target),status);
  assert.deepEqual(events,expected);
 }
 await check(missing,{status:'fallback',expected:['fallback','open']});
 await check(missing,{allowGoogle:false,status:'no-model',expected:['fallback']});
 await check(missing,{private:true,packOffer:true,status:'no-model'});
 await check(missing,{packOffer:true,status:'offered',expected:['pack']});
 await check(english,{status:'offered',expected:['fallback','ask']});
 await check(english,{allowGoogle:false,status:'failed',expected:['fallback']});
 await check(english,{private:true,status:'failed'});
 await check(english,{canTranslate:true,status:'offered',expected:['fallback','ask']});
 await check(english,{private:true,canTranslate:true,status:'failed'});
 await check(english,{target:'en',status:'same-language'});
}
checkPageFallbacks().then(()=>console.log('PASS page translate fallbacks: ordinary policy and private no external access')).catch(error=>{console.error(error);process.exitCode=1});
assert(main.includes('offerFallback:offerGoogleTranslate')&&/buttons:\[nativeText\('translateOpenGoogle'\),nativeText\('close'\)\]/.test(main),'the offer asks first');
assert(main.includes("nativeText(isPageTranslated(wc)?'ctxShowOriginal':'ctxTranslatePage')"),'page menu item toggles translate / show original');
assert(menus.includes("label:nativeText('ctxTranslateSelection'),click:()=>showSelectionTranslation(p,selected)"),'selection goes through the on-device translator first');
assert(app.includes("result==='no-model'?'translateNoModel'"),'no model and no Google: the window says so');
assert(/const result=await translateText\(selected\);\n\s+if\(p\.win\.isDestroyed\(\)\)return;\n\s+if\(result\.status==='unsupported'\)\{const url=googleTranslate\.textUrl\(selected,translateInto\(\)\|\|store\.language\);if\(url\)\{newTab\(p,url\);return\}\}/.test(menus),
 'only a selection in another language opens Google, and only while Google is allowed');
assert(menus.includes("copyPageText(p,result.text)")&&main.includes("translateText:text=>pageTranslation.translateText(text,translateInto())"),'Arabic/English selection shown with Copy');
assert(main.includes("handle('translate-page',")&&main.includes('pageTranslation.toggle(p,tab,translateInto())')&&preload.includes("'translate-page'")&&kx.includes("if(name==='translate')return h.translatePage()"),'main menu item');
assert(app.includes("if(id==='translate')return void translateCurrentPage()"),'command and shortcut use the same path');
// Settings › Language and translation: four groups by function, delete only through kinanConfirm, the add picker
// shows size, progress and cancel, and a tip never sits on a group title (attachHints puts each on its setting).
{const at=kx.indexOf("if(key==='language')return"),body=kx.slice(at,kx.indexOf('\n',kx.indexOf("group('kxTrModelsTitle'",at)));
 assert(at>0&&['kxLanguageTitle','kxTranslationTitle','kxTrModelsTitle'].every(k=>body.includes("group('"+k+"'"))&&!body.includes("group('kxTrEngineTitle'")&&/group\('kxTranslationTitle',[^\n]*id="kxTrPage"[^\n]*id="kxTrEngine"/.test(body),'three translation groups: page translation and the engine are one card');
 const tr=kx.slice(kx.indexOf('let trData=null'),kx.indexOf("api.onTranslatePackProgress?.("));
 assert(tr.includes("await kinanConfirm(t('kxTrDeleteAsk')")&&!/\b(confirm|alert|prompt)\(/.test(tr.replace(/kinanConfirm\(/g,'')),'delete asks with kinanConfirm only');
 assert(tr.includes('data-kx-tr-install')&&tr.includes('KinanMotion.progress(')&&tr.includes('data-kx-tr-cancel'),'picker: download size, progress bar (the shared KinanMotion.progress), cancel');
 assert(tr.includes("trToggle('google','kxTrGoogle'")&&tr.includes("trToggle('selection','kxTrSelection'"),'engine switches');
 assert(!/<h3>[^']*'\+note\(/.test(tr)&&!tr.includes('kx-hint-pending'),'no tip markup on a title; tips go through note()');
 assert(kx.includes("api.onTranslatePackProgress?.(")&&preload.includes("'translate-packs-install'"),'progress reaches Settings');
 for(const k of ['kxTrTargetNote','kxTrAlwaysNote','kxTrGoogleNote','kxTrSelectionNote','kxTrAddNote'])assert(kx.includes("'"+k+"'"),'tip registered: '+k)}
// Test the actual isolated-world helper with a deterministic, minimal DOM.
{
 const vm=require('node:vm');
 const {SETUP}=require('../electron/translation/page-translation.js');
 function el(tagName,selectors=[],parent=null,attrs={}){
  const selector=new Set([tagName.toLowerCase(),...selectors]);
  return {tagName,nodeType:1,parentElement:parent,isConnected:true,
   contains(node){for(let n=node;n;n=n.parentElement)if(n===this)return true;return false},
   querySelectorAll(){return []},getElementsByTagName(){return []},matches(query){return query.split(',').some(s=>selector.has(s))},
   closest(query){return query.split(',').some(s=>selector.has(s))?this:parent?.closest(query)||null},
   getAttribute(name){return attrs[name]??null},setAttribute(name,value){attrs[name]=value},
   getBoundingClientRect:()=>({width:10,height:10,bottom:10,top:0})};
 }
 const body=el('BODY'),pre=el('PRE',[],body),token=el('SPAN',[],pre);
 const editing=el('DIV',['[contenteditable="plaintext-only" i]'],body),editableChild=el('SPAN',[],editing);
 const plain=el('P',[],body,{title:' Original label '}),input=el('INPUT',[],body,{placeholder:'Search'});
 const code={nodeType:3,nodeValue:'const variable',parentElement:token,isConnected:true};
 const edit={nodeType:3,nodeValue:'Typing content',parentElement:editableChild,isConnected:true};
 const words={nodeType:3,nodeValue:' A normal paragraph ',parentElement:plain,isConnected:true};
 const nodes=[code,edit,words];
 body.querySelectorAll=()=>[plain,input];
 plain.getElementsByTagName=()=>[];
 const window={innerHeight:100};
 const walked=[],reads=[];
 const document={body,documentElement:el('HTML'),createTreeWalker(root){
  walked.push(root);const direct=nodes.filter(n=>root.contains(n));let i=0;
  return {nextNode:()=>{const n=direct[i++]||null;if(n)reads.push(n);return n}}}};
 let fire;
 class MutationObserver {constructor(cb){fire=cb} observe(){} takeRecords(){return []}}
 vm.runInNewContext(SETUP,{window,document,MutationObserver,NodeFilter:{SHOW_TEXT:4},getComputedStyle:el=>({display:el.tagName==='SPAN'?'inline':'block'})});
 const S=window.__kinanTranslate,items=S.take(8).items;
 assert.deepEqual(Array.from(items,x=>x.t),['A normal paragraph','Original label','Search'],
  'nested code and editable text are not collected, but ordinary input hints are');
 const original=items[1];
 plain.setAttribute('title','Site changed the label');
 S.apply([items[0].i,original.i,items[2].i],['Translated paragraph','Stale translation','Translated hint']);
 assert.equal(plain.getAttribute('title'),'Site changed the label','a late reply cannot overwrite the new page value');
 assert.equal(S.items.size,0,'finished items are released without growing historical slots');
 S.collect();
 const [pending]=S.take(8).items;
 assert.equal(pending.t,'Site changed the label');
 assert.deepEqual(walked,[body],'an attribute-only retry never walks the page');
 S.apply([pending.i],['Current translation']);
 assert.equal(plain.getAttribute('title'),'Current translation');
 S.restore();
 assert.equal(plain.getAttribute('title'),'Site changed the label','restore recovers the latest source value');
 assert.equal(input.getAttribute('placeholder'),'Search');
 S.collect(); // reset is the one intentional full rescan
 const afterReset=S.take(8).items;
 S.apply(afterReset.map(x=>x.i),['Paragraph again','Label again','Hint again']);
 walked.length=0;reads.length=0;
 words.nodeValue='Page updated one sentence';
 fire([{type:'characterData',target:words}]);
 S.collect();
 assert.deepEqual(walked,[],'one edited text node does not start a subtree walk');
 assert.deepEqual(reads,[],'the unrelated subtree is not traversed');
 assert.deepEqual(Array.from(S.take(8).items,x=>x.t),['Page updated one sentence']);
 const added=el('DIV',[],body);
 const addedWords={nodeType:3,nodeValue:'A late paragraph',parentElement:added,isConnected:true};
 nodes.push(addedWords);
 fire([{type:'childList',target:body,addedNodes:[added]},{type:'characterData',target:addedWords}]);
 S.collect();
 assert.deepEqual(walked,[added],'a new subtree is walked once without visiting siblings');
 assert.deepEqual(reads,[addedWords]);
 assert.deepEqual(Array.from(S.take(8).items,x=>x.t),['A late paragraph']);
 const mixed=el('P',[],body),span=el('SPAN',[],mixed);
 const first={nodeType:3,nodeValue:'Mixed sentence ',parentElement:mixed,isConnected:true};
 const last={nodeType:3,nodeValue:'with inline words',parentElement:span,isConnected:true};
 mixed.childNodes=[first,span];span.childNodes=[last];mixed.getElementsByTagName=()=>[span];
 nodes.push(first,last);fire([{type:'childList',target:body,addedNodes:[mixed]}]);
 S.collect();
 const [unit]=S.take(8).items;
 assert.equal(unit.h,1,'dirty subtree can still produce a mixed inline translation unit');
 assert.match(unit.t,/<span data-k="1">with inline words/);
 S.apply([unit.i],['invalid unit response']); // DOMParser intentionally absent in the fixture
 const retry=S.take(8).items;
 assert.deepEqual(Array.from(retry,x=>x.t),['Mixed sentence','with inline words'],'failed unit is retried as ordinary text');
 assert.deepEqual(walked,[added,mixed,mixed],'the retry is limited to the affected paragraph');
 const replacement=el('BODY');
 const replacementWords={nodeType:3,nodeValue:'New page body',parentElement:replacement,isConnected:true};
 nodes.push(replacementWords);document.body=replacement;
 fire([{type:'childList',target:document.documentElement,addedNodes:[replacement]}]);
 S.collect();
 assert.deepEqual(walked,[added,mixed,mixed,replacement],'body replacement performs a fresh scan');
 assert.deepEqual(Array.from(S.take(8).items,x=>x.t),['New page body']);
 fire([{type:'childList',target:replacement,addedNodes:Array.from({length:129},()=>el('DIV',[],replacement))}]);
 S.collect();
 assert.equal(walked.at(-1),replacement,'overflow uses a full scan with bounded retained roots');
}
console.log('OK page translation: Arabic/English on this device (page and selection), Google Translate only for other languages and only while Settings allow it, web pages only, menu entries, selection switch; Settings: four groups, kinanConfirm delete, picker progress/cancel, engine switches, tips on settings.');

// B-export: the internal hostname helper still serves the actual per-site opt-out.
{
 const hintApi=require('../electron/translation/translate-hint.js');
 assert.deepEqual(Object.keys(hintApi).sort(),['createTranslateHint','normalizeNever']);
 const store={translateHintNever:['OTHER.example']};let saves=0;
 const hint=hintApi.createTranslateHint({getStore:()=>store,persistSoon:()=>{saves++}});
 assert.equal(hint.never('file:///not-a-web-site'),false);
 assert.equal(hint.never('https://Shop.example:8443/path'),true);
 assert.deepEqual(hint.neverList(),['other.example','shop.example']);
 assert.equal(hint.forget('SHOP.example'),true);
 assert.deepEqual(hint.neverList(),['other.example']);
 assert.equal(saves,2);
}
