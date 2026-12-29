'use strict';
// Translates the open page in place, on this device (local-translate.js), and back again. The page is read and
// rewritten from an isolated world, so page scripts never see KINAN's code, and only text node values change:
// links, buttons, forms and the page's own listeners stay as they were.
// A paragraph whose inline parts are links or emphasis (an idea taken from Glossa, MIT, github.com/SysAdminDoc/Glossa)
// is sent as one sentence in Bergamot's HTML mode, so "click <a>here</a> to continue" is translated as a sentence and
// not as three fragments; each returned piece is written back into the page's own text node, by element number. When
// the pieces do not line up (the engine dropped or merged one), that paragraph falls back to one text node at a time.
// An inline picture or icon (img, svg, picture) and an inline code span carry no sentence text: they travel only as
// an empty placeholder span, so the sentence stays whole instead of breaking into fragments, and their own text is
// never translated or rewritten. A paragraph over 4000 characters, or one whose parts are block-level, still goes
// one text node at a time.
// The tooltip, image description and input hint (title, alt, placeholder) are translated too. Arabic and English are built in; a page in any
// other language opens in Google Translate in a new tab (page-translate.js), the only time anything leaves the device.
const {detectDirection,detectTextDirection,MAX_TEXT}=require('./local-translate.js');

const WORLD=1997;             // capture-ipc uses 1998, reader mode 1999
const FOLLOW_MS=350;
const RETRY_MIN_MS=1000,RETRY_MAX_MS=30000;
// Texts asked of the page at a time: a few first so the screen changes at once, then the engine's own batches. What to
// take next is decided at each ask, so a scroll or new text moves the queue.
const CHUNKS=[8,24,56];
const SECOND_LANE=150;        // texts still waiting before a second engine worker is worth its memory

// Shared page-side helpers, kept in one object inside the isolated world.
const SETUP=`(()=>{if(window.__kinanTranslate)return true;
const SKIP=new Set(['SCRIPT','STYLE','NOSCRIPT','TEXTAREA','INPUT','SELECT','OPTION','CODE','PRE','KBD','SAMP','VAR','SVG','MATH','TEMPLATE','IFRAME','OBJECT','CANVAS']);
const SKIP_SELECTOR=[...SKIP].map(tag=>tag.toLowerCase()).join(',');
const KEEP_CONTENT='[translate="no"],.notranslate,[contenteditable=""],[contenteditable="true" i],[contenteditable="plaintext-only" i]';
const protectedText=el=>!el||!!el.closest(SKIP_SELECTOR+','+KEEP_CONTENT);
const protectedAttr=el=>!!el.closest('pre,code,kbd,samp,'+KEEP_CONTENT);
// Restore records must be enumerable without keeping a recycled DOM subtree alive.
// Weak keys retain their original data while the page retains the node (including
// nodes temporarily detached and reinserted). The weak index lets Show Original
// enumerate surviving keys; finalization and an incremental sweep retire dead refs.
class RestoreEntries{
 constructor(){this.values=new WeakMap();this.refs=new Set();this.scan=null;this.finalize=new FinalizationRegistry(ref=>this.refs.delete(ref))}
 has(node){return this.values.has(node)}
 get(node){return this.values.get(node)?.value}
 set(node,value){const prior=this.values.get(node);if(prior){prior.value=value;return this}
  const ref=new WeakRef(node);this.refs.add(ref);this.values.set(node,{value});this.finalize.register(node,ref,ref);return this}
 clear(){for(const ref of this.refs)this.finalize.unregister(ref);this.refs.clear();this.values=new WeakMap();this.scan=null}
 get size(){return this.refs.size}
 sweep(){if(!this.scan)this.scan=this.refs.values();for(let i=0;i<256;i++){const {value:ref,done}=this.scan.next();
  if(done){this.scan=null;break}if(!ref.deref()){this.refs.delete(ref);this.finalize.unregister(ref)}}}
 *[Symbol.iterator](){for(const ref of this.refs){const node=ref.deref();if(node&&this.values.has(node))yield [node,this.get(node)];
  else{this.refs.delete(ref);this.finalize.unregister(ref)}}}
}
const S=window.__kinanTranslate={orig:new RestoreEntries(),done:new WeakMap(),attrs:new RestoreEntries(),block:new WeakMap(),dir:'',lang:'',
 aorig:new RestoreEntries(),adone:new WeakMap(),noUnit:new WeakSet(),
 items:new Map(),serial:0,todo:new Set(),queued:new WeakMap(),aqueued:new WeakMap(),full:true,roots:new Set(),attrRoots:new Set(),body:null,retry:false,collectedAt:0};
const INLINE=new Set(['A','ABBR','B','BDI','BDO','BR','CITE','DEL','DFN','EM','FONT','I','INS','LABEL','MARK','Q','S','SMALL','SPAN','STRONG','SUB','SUP','TIME','U']);
const VOID=new Set(['IMG','SVG','PICTURE','SOURCE']); // inline pictures and icons: no text of their own, left out of the sentence
const ATTRS=['title','alt','placeholder'];
const esc=v=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const textsOf=el=>[...el.childNodes].filter(c=>c.nodeType===3&&/\\S/.test(c.nodeValue));
// Direction: the nearest block-level ancestor of translated text takes the target's dir and lang, never <html>/<body>,
// and never a block holding code, form fields, editable or notranslate parts (they would inherit the new direction).
// The original attributes (or their absence) are kept for an exact restore.
const KEEP='pre,code,kbd,samp,textarea,input,select,[contenteditable],[translate="no"],.notranslate';
// inSkipped(node,block): the text or element sits inside a picture/icon or a kept part (code, form field,
// notranslate) of the paragraph, so it is not part of the sentence and is never sent to the engine.
const inSkipped=(node,block)=>{for(let e=node.parentElement;e&&e!==block;e=e.parentElement){if(VOID.has(e.tagName.toUpperCase())||e.matches(KEEP))return true}return false};
S.blockOf=el=>{for(let e=el;e&&e!==document.body&&e!==document.documentElement;e=e.parentElement){
  if(!/^inline/.test(getComputedStyle(e).display))return e.closest(KEEP)||e.querySelector(KEEP)?null:e}
 return null};
// unitBlockOf: the same nearest block, but a block that only CONTAINS a kept part still forms a sentence (the kept
// part itself is left out); only a block that IS a kept part (a code block, a field) never does. Direction (blockOf)
// stays stricter: a block holding code never takes the target direction, so the code keeps its own.
S.unitBlockOf=el=>{for(let e=el;e&&e!==document.body&&e!==document.documentElement;e=e.parentElement){
  if(!/^inline/.test(getComputedStyle(e).display))return e.matches(KEEP)?null:e}
 return null};
S.mark=el=>{if(!S.dir||!el)return;if(!S.block.has(el))S.block.set(el,S.blockOf(el));const b=S.block.get(el);if(!b||S.attrs.has(b))return;
 S.attrs.set(b,{dir:b.getAttribute('dir'),lang:b.getAttribute('lang')});b.setAttribute('dir',S.dir);b.setAttribute('lang',S.lang)};
S.accept=node=>{const v=node.nodeValue;if(!v||!/\\p{L}/u.test(v))return false;const el=node.parentElement;if(protectedText(el))return false;
 return S.done.get(node)!==v&&S.queued.get(node)!==v};
// unitOf(node): the paragraph around a text node, when it holds only inline elements (INLINE), pictures/icons (VOID)
// or kept parts (KEEP, left out of the sentence), and at least one of them, none untouched by an earlier pass, under
// ${MAX_TEXT} characters of sentence text. Its elements are numbered by position; a part with no sentence text
// (a picture, an icon, a code span) keeps its number but an empty slot.
S.unitOf=(node,seen)=>{const b=S.unitBlockOf(node.parentElement);if(!b||S.noUnit.has(b))return null;if(seen.has(b))return seen.get(b);
 let u=null;const els=[...b.getElementsByTagName('*')].filter(e=>!inSkipped(e,b));
 if(els.some(e=>e.tagName!=='BR')&&els.length<=80&&els.every(e=>(INLINE.has(e.tagName.toUpperCase())||VOID.has(e.tagName.toUpperCase())||e.matches(KEEP))&&(e.tagName==='BR'||/^inline/.test(getComputedStyle(e).display)))){
  const list=[b,...els],slots=list.map(el=>textsOf(el).filter(n=>!inSkipped(n,b))),nodes=slots.flat();
  if(nodes.length&&nodes.every(n=>!S.done.has(n)&&!S.queued.has(n))
   &&nodes.reduce((s,n)=>s+n.nodeValue.length,0)<=${MAX_TEXT}){
   const ser=el=>{let s='';for(const c of el.childNodes){if(c.nodeType===3)s+=esc(c.nodeValue);
    else if(c.nodeType===1){if(VOID.has(c.tagName.toUpperCase())||c.matches(KEEP)){s+='<span data-k="'+list.indexOf(c)+'"></span>';continue}
     if(c.tagName==='BR'){s+='<br>';continue}const t=/^(FONT|LABEL)$/.test(c.tagName)?'span':c.tagName.toLowerCase();
     s+='<'+t+' data-k="'+list.indexOf(c)+'">'+ser(c)+'</'+t+'>'}}return s};
   u={kind:'unit',block:b,slots,nodes,html:ser(b)};
  }}
 seen.set(b,u);return u};
// Queue only changed subtrees, exact text nodes and exact attribute targets. A large burst
// falls back to a full scan rather than retaining an unbounded set of DOM references.
const dirty=(node,attr=false)=>{if(!node||S.full)return;
 (attr?S.attrRoots:S.roots).add(node);
 if(S.roots.size+S.attrRoots.size>128){S.full=true;S.roots.clear();S.attrRoots.clear()}};
const dirtyRecords=records=>{if(S.full)return;
 for(const r of records){
  if(r.type==='attributes')dirty(r.target,true);
  else if(r.type==='characterData')dirty(r.target);
  else if(r.type==='childList'){
   if(r.addedNodes.length>128){S.full=true;S.roots.clear();S.attrRoots.clear();return}
   for(const n of r.addedNodes)if(n.nodeType===1||n.nodeType===3)dirty(n);
  }
  if(S.full)return;
 }};
const hasChanges=()=>S.full||S.body!==document.body||S.roots.size>0||S.attrRoots.size>0;
// collect() adds what is new to the queue: nothing already translated or waiting.
S.collect=()=>{dirtyRecords(S.watch.takeRecords());
 S.orig.sweep();S.attrs.sweep();S.aorig.sweep();
 const body=document.body,full=S.full||S.body!==body,roots=full?[body]:[...S.roots],attrRoots=[...S.attrRoots];
 S.body=body;S.full=false;S.roots.clear();S.attrRoots.clear();S.retry=false;S.collectedAt=Date.now();
 if(!body)return;const seen=new Map(),taken=new Set();
 const add=item=>{const id=++S.serial;S.items.set(id,item);S.todo.add(id);
  item.nodes?.forEach((node,i)=>S.queued.set(node,item.values[i]))};
 const text=node=>{if(!S.accept(node))return;
  const v=node.nodeValue,trimmed=v.trim();if(!trimmed)return;
  const u=S.unitOf(node,seen);
  if(u){if(taken.has(u))return;taken.add(u);u.values=u.nodes.map(n=>n.nodeValue);add({...u,parents:u.nodes.map(n=>n.parentElement),t:u.html,h:1});return}
  add({kind:'node',node,nodes:[node],values:[v],t:trimmed})};
 const attr=el=>{if(el===body||protectedAttr(el))return;
  for(const name of ATTRS){const v=el.getAttribute(name);if(!v||!/\\p{L}/u.test(v)||(S.adone.get(el)||{})[name]===v||(S.aqueued.get(el)||{})[name]===v)continue;
   S.aqueued.set(el,{...S.aqueued.get(el),[name]:v});add({kind:'attr',el,name,value:v,t:v.trim()})}};
 const live=n=>n===body||body.contains(n),rootSet=new Set(roots),scanned=new Set();
 for(const root of roots){
  if(!live(root))continue;
  let covered=false;for(let p=root.parentElement;p;p=p.parentElement){if(rootSet.has(p)){covered=true;break}if(p===body)break}
  if(covered)continue;
  if(root.nodeType===3){text(root);continue}
  scanned.add(root);const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode())text(node);
 }
 for(const root of scanned){attr(root);for(const el of root.querySelectorAll('[title],[alt],[placeholder]'))attr(el)}
 for(const el of attrRoots)if(live(el))attr(el);
};
const forget=item=>{if(item.nodes){item.nodes.forEach((n,i)=>{if(S.queued.get(n)===item.values[i])S.queued.delete(n)});return}
 const queued=S.aqueued.get(item.el);if(queued?.[item.name]!==item.value)return;
 delete queued[item.name];if(!Object.keys(queued).length)S.aqueued.delete(item.el)};
// take(n): the next n texts: what is on screen now, then what is just below or above, then the rest in page order.
S.take=n=>{if(S.retry||(hasChanges()&&Date.now()-S.collectedAt>1000))S.collect();
 const near=[],soon=[],rest=[],height=window.innerHeight;
 for(const i of S.todo){const item=S.items.get(i),el=item.kind==='unit'?item.block:item.kind==='attr'?item.el:item.node.parentElement;
  if(!el||!el.isConnected||!(el===document.body||document.body?.contains(el))){S.todo.delete(i);forget(item);S.items.delete(i);continue}
  const r=el.getBoundingClientRect(),shown=r.width>0&&r.height>0;
  if(shown&&r.bottom>0&&r.top<height&&item.kind!=='attr'){if(near.push(i)>=n)break}
  else if(shown&&r.bottom>-height&&r.top<3*height){if(soon.length<n)soon.push(i)}
  else if(rest.length<n)rest.push(i)}
 const picked=near.concat(soon,rest).slice(0,n);for(const i of picked)S.todo.delete(i);
 return {items:picked.map(i=>({i,t:S.items.get(i).t,h:S.items.get(i).h||0})),left:S.todo.size}};
// Taken IDs remain in items until applied; a failed engine or isolated-world write
// must leave them discoverable even if nothing on the page changes again. Requeue
// only between passes (after both lanes settle), never while another lane owns IDs.
S.waiting=()=>hasChanges()||S.items.size>0;
S.requeue=()=>{for(const id of S.items.keys())S.todo.add(id);return true};
// Done-value checks exclude KINAN's own writes without dropping page reactions.
S.watch=new MutationObserver(dirtyRecords);
S.watch.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATTRS});
S.setText=(node,value)=>{const v=node.nodeValue;if(!S.orig.has(node))S.orig.set(node,v);
 const lead=v.match(/^\\s*/)[0],trail=v.match(/\\s*$/)[0],next=lead+value+trail;node.nodeValue=next;S.done.set(node,next);S.mark(node.parentElement)};
// A paragraph's translation is parsed inert (DOMParser runs no script and loads nothing) and only its text is read.
S.applyUnit=(u,html)=>{const again=()=>{S.noUnit.add(u.block);forget(u);dirty(u.block);S.retry=true};let doc=null;try{doc=new DOMParser().parseFromString('<body>'+html+'</body>','text/html')}catch{}
 const root=doc&&doc.body;if(!root||!u.block.isConnected){again();return}
 const map=new Map([[0,root]]);for(const e of root.querySelectorAll('[data-k]'))map.set(Number(e.getAttribute('data-k')),e);
 const pieces=u.slots.map((slot,k)=>{if(!slot.length)return [];const el=map.get(k);
  // A piece that is only space after trimming carries no sentence text (the space between two parts of the
  // paragraph): it is not one of the paragraph's text nodes, so it is left out instead of failing the paragraph.
  return el?textsOf(el).map(t=>t.nodeValue.trim()).filter(x=>x):null});
 if(pieces.some((p,k)=>!p||p.length!==u.slots[k].length||p.some(x=>!x))){again();return}
 u.slots.forEach((slot,k)=>slot.forEach((node,i)=>{if(node.isConnected)S.setText(node,pieces[k][i])}))};
const applyItem=(item,result)=>{
 if(!result){forget(item);return}
 // Text the page rewrote while it waited is translated as it is now, not overwritten with the old sentence.
 if(item.nodes&&item.nodes.some((n,j)=>n.nodeValue!==item.values[j]||!n.isConnected||!document.body?.contains(n)||protectedText(n.parentElement)||(item.kind==='unit'&&(item.parents[j]!==n.parentElement||!item.block.contains(n))))){forget(item);for(const n of item.nodes)if(document.body?.contains(n))dirty(n);return}
 if(item.kind==='unit'){S.applyUnit(item,result);return}
 if(item.kind==='attr'){const {el,name,value}=item;forget(item);if(!el.isConnected||!document.body?.contains(el)||protectedAttr(el))return;
  if(el.getAttribute(name)!==value){dirty(el,true);return}
  const o=S.aorig.get(el)||{},d=S.adone.get(el)||{};if(d[name]!==value)o[name]=value;
  S.aorig.set(el,o);el.setAttribute(name,result);d[name]=result;S.adone.set(el,d);return}
 if(item.node.isConnected)S.setText(item.node,result)};
S.apply=(ids,results)=>{for(let k=0;k<results.length;k++){const item=S.items.get(ids[k]);if(!item)continue;
 // A throwing DOM operation leaves this item pending; earlier applied IDs are
 // already retired and won't be replayed. The stale-value check still runs on retry.
 applyItem(item,results[k]);S.items.delete(ids[k])}
 dirtyRecords(S.watch.takeRecords());return true};
S.restore=()=>{for(const [node,v] of S.orig)if(node.isConnected)node.nodeValue=v;
 for(const [el,o] of S.aorig)for(const name in o)if(el.getAttribute(name)===S.adone.get(el)?.[name])el.setAttribute(name,o[name]);
 S.aorig.clear();S.adone=new WeakMap();S.noUnit=new WeakSet();
 for(const [el,a] of S.attrs)for(const name of ['dir','lang'])a[name]===null?el.removeAttribute(name):el.setAttribute(name,a[name]);
 S.orig.clear();S.attrs.clear();S.done=new WeakMap();S.block=new WeakMap();S.dir=S.lang='';
 S.items.clear();S.todo.clear();S.queued=new WeakMap();S.aqueued=new WeakMap();S.full=true;S.roots.clear();S.attrRoots.clear();S.retry=false;S.collectedAt=0;return true};
return true})()`;
const SCAN=`(()=>({lang:document.documentElement.lang||'',sample:(document.body?.innerText||'').slice(0,6000)}))()`;
const TAKE=n=>`window.__kinanTranslate.take(${Number(n)||8})`;
const WAITING=`!!window.__kinanTranslate&&window.__kinanTranslate.waiting()`;
const REQUEUE=`window.__kinanTranslate.requeue()`;
const TARGET=to=>`(window.__kinanTranslate.dir=${JSON.stringify(to==='ar'?'rtl':'ltr')},window.__kinanTranslate.lang=${JSON.stringify(to)},true)`;
// A word the model leaves in the other script (a Latin name inside Arabic output, or the reverse) is wrapped in Unicode
// isolates, FSI U+2068 ... PDI U+2069, so it keeps its logical place in the sentence and does not pull the punctuation
// around it into its own direction.
const RUNS={ar:/\p{Script=Latin}[\p{Script=Latin}\p{N}'’.\-]*(?:\s+\p{Script=Latin}[\p{Script=Latin}\p{N}'’.\-]*)*/gu,
 en:/\p{Script=Arabic}[\p{Script=Arabic}\p{N}]*(?:\s+\p{Script=Arabic}[\p{Script=Arabic}\p{N}]*)*/gu};
const OWN={ar:/\p{Script=Arabic}/u,en:/\p{Script=Latin}/u};
// The same, for a paragraph's HTML: only the text between tags and entities is touched.
const isolateHtml=(html,to)=>String(html||'').split(/(<[^>]*>|&[#\w]+;)/).map(part=>/^[<&]/.test(part)?part:isolateRuns(part,to)).join('');
function isolateRuns(text,to){
 const value=String(text||'');if(!RUNS[to]||!OWN[to].test(value))return value;
 return value.replace(RUNS[to],run=>'\u2068'+run.replace(/[.\-]+$/,'')+'\u2069'+run.match(/[.\-]*$/)[0]);
}
const APPLY=(ids,results)=>`window.__kinanTranslate.apply(${JSON.stringify(ids)},${JSON.stringify(results)})`;
const RESTORE=`window.__kinanTranslate?window.__kinanTranslate.restore():true`;

// offerFallback(p,{address,lang}) (optional): when the on-device translation of an Arabic or English page cannot run
// (component missing or damaged, engine error), main asks the user whether to open Google Translate instead of
// failing silently; toggle then answers 'offered'.
// offerPack(p,{lang,address,uiLang}) (optional): a page declared in a language with no pack installed yet; main asks
// whether to download that language pack (language-packs.js) and translate on the device, and toggle answers 'offered'.
function createPageTranslation({translator,fallbackUrl,openTab,safeWebURL,offerFallback=null,offerPack=null}){
 const state=new Map(); // webContents id -> {from,to,timer,busy}
 const run=(wc,code)=>wc.executeJavaScriptInIsolatedWorld(WORLD,[{code}]);
 const alive=wc=>!!wc&&!wc.isDestroyed();
 function clear(id){const entry=state.get(id);if(entry)clearInterval(entry.timer);state.delete(id)}
 function hook(wc){
  if(wc.__kinanTranslateHooked)return;wc.__kinanTranslateHooked=true;
  const id=wc.id;
  wc.on('did-navigate',()=>clear(id));   // a new document: its text is untranslated again
  wc.once('destroyed',()=>clear(id));
 }
 // pass(): translates what the page has waiting, a chunk at a time, on one engine worker or two for a big page.
 async function pass(wc,entry){
  if(entry.busy||!alive(wc))return;entry.busy=true;
  const halt=()=>{if(state.get(wc.id)!==entry||!alive(wc))throw Object.assign(Error('stopped'),{stopped:true})};
  try{
   halt();await run(wc,SETUP);halt();await run(wc,TARGET(entry.to));
   halt();await run(wc,REQUEUE);halt();
   let asked=0,failure=null,second=null;
   const lane=async()=>{
    try{
     while(!failure){
      halt();
      const taken=await run(wc,TAKE(CHUNKS[Math.min(asked++,CHUNKS.length-1)])),items=taken?.items;
      halt();if(!items?.length)return;
      if(!second&&translator.lanes>1&&taken.left>SECOND_LANE)second=lane();
      await translator.translate(items.map(item=>item.h?{text:item.t,html:true}:item.t),entry.from,entry.to,async(start,results)=>{
       halt();
       const part=items.slice(start,start+results.length);
       await run(wc,APPLY(part.map(item=>item.i),results.map((text,k)=>part[k]?.h?isolateHtml(text,entry.to):isolateRuns(text,entry.to))));
      });
     }
    }catch(error){failure??=error}
   };
   await lane();if(second)await second;
   if(failure)throw failure;
   entry.failures=0;entry.retryAt=0;
  }finally{entry.busy=false}
 }
 const isTranslated=wc=>!!wc&&state.has(wc.id);
 async function restore(wc){clear(wc.id);if(alive(wc))try{await run(wc,RESTORE)}catch{}}
 // toggle(p,tab,lang): 'translated' | 'restored' | 'fallback' (not Arabic or English: Google Translate opened in a new
 // tab) | 'offered' (the local translation could not run: the user was offered Google Translate) | 'same-language' (the
 // page is already in lang and the other direction is not on the device) | 'failed' (the same,
 // without an offer) | 'no-model' (no model on the device and Google Translate off in Settings) | false (not a web page)
 async function toggle(p,tab,lang){
  const wc=tab?.view?.webContents,address=tab?.reader?.url||tab?.url||'';
  if(!alive(wc)||!safeWebURL(wc.getURL()))return false;
  if(state.has(wc.id)){await restore(wc);return 'restored'}
  const scanURL=wc.getURL();
  let info=null;try{info=await run(wc,SCAN)}catch{}
  if(!alive(wc)||wc.getURL()!==scanURL||state.has(wc.id))return false;
  // lang is the language to translate into (Settings, the interface language by default). An Arabic or English page in
  // that same language goes the other way (an Arabic page with Arabic chosen becomes English), as before the setting.
  const target=/^[a-z]{2,3}$/.test(String(lang||''))?lang:'ar',detected=detectDirection(info||{});
  let direction=detected&&{from:detected.from,to:detected.from===target?detected.to:target};
  if(!direction){
   // A page that declares another language: a downloaded pack translates it into the interface language (through
   // English when needed); without one the user is offered the pack, and Google stays the fallback.
   const declared=String(info?.lang||'').toLowerCase().split(/[-_]/)[0];
   if(/^[a-z]{2,3}$/.test(declared)&&declared!=='ar'&&declared!=='en'&&declared!==target){
    if(translator.available(declared,target))direction={from:declared,to:target};
    else if(!p?.private&&offerPack){try{if(await offerPack(p,{lang:declared,address,uiLang:target}))return 'offered'}catch{}}
   }
  }
  // No model on the device and Google Translate turned off in Settings (fallbackUrl gives ''): 'no-model'.
  if(!direction){if(p?.private)return 'no-model';const url=fallbackUrl(address,lang);if(!url)return 'no-model';openTab(p,url);return 'fallback'}
  const localFailed=()=>{if(p?.private||!offerFallback||!fallbackUrl(address,lang))return 'failed';try{offerFallback(p,{address,lang})}catch{}return 'offered'};
  // A page already in the chosen language goes the other way only when that model is on the device; otherwise it is
  // 'same-language' (the shell says «the page is already in …»), never a failure or a Google offer (audit 2026-12-06).
  if(detected&&detected.from===target&&!translator.available(direction.from,direction.to))return 'same-language';
  if(!translator.available(direction.from,direction.to))return localFailed();
  hook(wc);
  const entry={...direction,busy:false,timer:null,failures:0,retryAt:0};state.set(wc.id,entry);
  // A paragraph whose pieces did not line up comes back in the same pass, one text node at a time.
  try{await pass(wc,entry)}
  catch(error){if(error?.stopped)return 'restored';await restore(wc);return localFailed()}
  if(state.get(wc.id)!==entry)return 'restored';
  entry.timer=setInterval(()=>{if(state.get(wc.id)!==entry)return clearInterval(entry.timer);
   if(!alive(wc)||wc.isDestroyed())return clear(wc.id);
   if(!entry.checking&&!entry.busy&&Date.now()>=entry.retryAt){
    entry.checking=true;
    run(wc,WAITING).then(yes=>yes&&state.get(wc.id)===entry&&pass(wc,entry)).catch(error=>{
     if(error?.stopped||state.get(wc.id)!==entry)return;
     entry.failures=Math.min(6,entry.failures+1);
     entry.retryAt=Date.now()+Math.min(RETRY_MAX_MS,RETRY_MIN_MS*2**(entry.failures-1));
    }).finally(()=>{entry.checking=false});
   }},FOLLOW_MS);
  entry.timer.unref?.();
  return 'translated';
 }
 // translateText(text,lang): {status:'translated',from,to,text} | {status:'unsupported'} (not Arabic or English) |
 // {status:'failed'}, for a selection, into lang as for a page (the other of Arabic/English when it is already in lang).
 // Lines are translated one by one so a long selection keeps its line breaks.
 async function translateText(text,lang){
  const value=String(text||'').trim(),detected=detectTextDirection(value);
  if(!detected)return {status:'unsupported'};
  const target=/^[a-z]{2,3}$/.test(String(lang||''))?lang:detected.to,direction={from:detected.from,to:detected.from===target?detected.to:target};
  if(!translator.available(direction.from,direction.to))return {status:'failed'};
  const lines=value.split(/\r?\n/);
  try{
   const out=await translator.translate(lines.map(line=>line.trim()).filter(Boolean),direction.from,direction.to);
   let i=0;
   return {status:'translated',...direction,text:lines.map(line=>line.trim()?out[i++]:'').join('\n')};
  }catch{return {status:'failed'}}
 }
 // language(tab,lang): the page's language for the translation hint, {from,to,available}, or null when there is
 // nothing to offer (not a web page, already translated, already in the interface language, too little text, or a
 // language the page does not declare). Nothing on the page changes.
 async function language(tab,lang){
  const wc=tab?.view?.webContents;
  if(!alive(wc)||!safeWebURL(wc.getURL())||state.has(wc.id))return null;
  let info=null;try{info=await run(wc,SCAN)}catch{return null}
  const to=/^[a-z]{2,3}$/.test(String(lang||''))?lang:'ar',direction=detectDirection(info||{});
  const letters=(String(info?.sample||'').match(/\p{L}/gu)||[]).length;
  const from=direction?.from||(letters>=20?String(info?.lang||'').toLowerCase().split(/[-_]/)[0]:'');
  if(!/^[a-z]{2,3}$/.test(from)||from===to)return null;
  return {from,to,available:translator.available(from,to)};
 }
 return {toggle,isTranslated,restore,translateText,language};
}

module.exports={createPageTranslation,isolateRuns,WORLD,SETUP};
