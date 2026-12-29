'use strict';
// Every name a channel module (or another module moved out of main.js) uses must be declared in it, passed in, imported
// or a JavaScript/Node global. A name left behind in main.js would only fail when the handler runs in the field
// (module-scope-qa.js checks calls; this checks every name). A conservative text check; the behaviour tests cover the rest.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const electronDir=path.join(__dirname,'..','electron');
function strip(s){let o='',i=0;const n=s.length;while(i<n){const c=s[i],d=s[i+1];
 if(c==='/'&&d==='/'){while(i<n&&s[i]!=='\n')i++;continue}
 if(c==='/'&&d==='*'){i+=2;while(i<n&&!(s[i]==='*'&&s[i+1]==='/'))i++;i+=2;continue}
 if(c==="'"||c==='"'){const q=c;i++;while(i<n&&s[i]!==q){if(s[i]==='\\')i++;i++}i++;o+='""';continue}
 if(c==='`'){i++;let dep=0;while(i<n){if(s[i]==='\\'){i+=2;continue}if(s[i]==='`'&&dep===0)break;if(s[i]==='$'&&s[i+1]==='{'){dep++;i+=2;o+=' ';continue}if(s[i]==='}'&&dep>0){dep--;o+=' ';i++;continue}if(dep>0)o+=s[i];i++}i++;o+='""';continue}
 if(c==='/'){const prev=o.replace(/\s+$/,'').slice(-1);if(prev===''||'(,=:[!&|?{};+-*%<>~^'.includes(prev)){i++;while(i<n&&s[i]!=='/'){if(s[i]==='\\')i++;else if(s[i]==='[')while(i<n&&s[i]!==']'){if(s[i]==='\\')i++;i++}i++}i++;while(/[a-z]/.test(s[i]||''))i++;o+='/0/';continue}}
 o+=c;i++}return o}
const KW=new Set('if for while switch catch function return typeof new await async do else try finally throw delete void in of instanceof case default break continue class extends super this yield import require const let var null true false undefined NaN Infinity arguments static get set'.split(' '));
const GL=new Set('Object Array String Number Boolean Symbol Date Math JSON Promise Proxy Reflect Map Set WeakMap WeakSet WeakRef Error TypeError RangeError SyntaxError URL URLSearchParams Buffer RegExp parseInt parseFloat isNaN isFinite setTimeout clearTimeout setInterval clearInterval setImmediate queueMicrotask structuredClone console process encodeURIComponent decodeURIComponent AbortController AbortSignal Intl TextEncoder TextDecoder BigInt module exports __dirname __filename Uint8Array Float64Array fetch'.split(' '));

function unknownNames(text){
 {
 const clean=strip(text);const decl=new Set();
 const addAll=t=>{t=t.replace(/=[^,]*/g,'');for(const x of t.matchAll(/[A-Za-z_$][\w$]*/g))decl.add(x[0])};
 for(const m of clean.matchAll(/\b(?:function\*?|class)\s+([\w$]+)/g))decl.add(m[1]);
 for(const m of clean.matchAll(/\b(?:const|let|var)\s+([\w$]+)/g))decl.add(m[1]);
 for(const m of clean.matchAll(/\b(?:const|let|var)\s*([{[][^=;]*?[}\]])\s*=/g))addAll(m[1]);
 for(const m of clean.matchAll(/\(([^()]*)\)\s*=>/g))addAll(m[1]);
 for(const m of clean.matchAll(/([\w$]+)\s*=>/g))decl.add(m[1]);
 // Function default initializers may contain calls, arrays and commas. Split
 // only at depth zero and register the binding, never identifiers in its
 // initializer. The final unknown-name scan still sees the initializer.
 for(const m of clean.matchAll(/\bfunction\*?\s*[\w$]*\s*\(/g)){
  let depth=0,start=m.index+m[0].length,bindingEnd=null;
  const addBinding=i=>addAll(clean.slice(start,bindingEnd??i));
  for(let i=start;i<clean.length;i++){
   const c=clean[i];
   if(c===')'&&depth===0){addBinding(i);break}
   if('([{'.includes(c))depth++;
   else if(')]}'.includes(c))depth--;
   else if(depth===0&&c==='='&&bindingEnd===null)bindingEnd=i;
   else if(depth===0&&c===','){addBinding(i);start=i+1;bindingEnd=null}
   if(depth<0)break;
  }
 }
 for(const m of clean.matchAll(/\bset\s+[\w$]+\s*\(([^()]*)\)/g))addAll(m[1]);
 for(const m of clean.matchAll(/\(\{([^}]*)\}\)\s*\{/g))addAll(m[1]);
 for(const m of clean.matchAll(/catch\s*\(([^)]*)\)/g))addAll(m[1]);
 for(const m of clean.matchAll(/for\s*\(\s*(?:const|let|var)\s*([^;)]*?)\s+(?:of|in)\b/g))addAll(m[1]);
 for(const m of clean.matchAll(/for\s*\(\s*(?:const|let|var)\s+([\w$]+)\s*=/g))decl.add(m[1]);

 // Names in a declaration list: const a=1,b=2,{c,d}=e; (commas at depth 0 only)
 for(const m of clean.matchAll(/\b(?:const|let|var)\s+/g)){
  let depth=0,i=m.index+m[0].length,start=i,parts=[];
  for(;i<clean.length;i++){const c=clean[i];if('([{'.includes(c))depth++;else if(')]}'.includes(c)){if(depth===0)break;depth--}else if(depth===0&&(c===';'||(c==='\n'&&!/[,=(\[{+\-*/&|?:]\s*$/.test(clean.slice(start,i)))))break;else if(depth===0&&c===','){parts.push(clean.slice(start,i));start=i+1}}
  parts.push(clean.slice(start,i));
  for(const part of parts){const n=part.match(/^\s*([\w$]+)/);if(n)decl.add(n[1])}
 }
 const bad=new Map();
 for(const m of clean.matchAll(/(?<![\w$])(?<!(?<!\.)\.)([A-Za-z_$][\w$]*)/g)){
  const id=m[1];if(KW.has(id)||GL.has(id)||decl.has(id))continue;
  const rest=clean.slice(m.index+id.length),before=clean.slice(0,m.index).replace(/\s+$/,'').slice(-1);
  if(/^\s*:/.test(rest)&&before!=='?')continue;           // object key
  if(/^\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*\{/.test(rest)&&/(?:[,{]|\b(?:get|set|async|static))\s*$/.test(clean.slice(0,m.index)))continue; // method
  bad.set(id,(bad.get(id)||0)+1);
 }
 return [...bad.keys()];
 }
}

// Binding regression: nested default calls and comma-separated initializers
// declare only their parameters. Unknown globals in the expressions and body
// must still be reported, not accidentally treated as parameter declarations.
assert.deepEqual(unknownNames('function f(snapshot=[...activeDownloads.values()]){return snapshot}'),['activeDownloads']);
assert.deepEqual(unknownNames('function f(a=resolve(left,right),b=[foo,bar]){return a+b+missingBody}').sort(),['bar','foo','left','missingBody','resolve','right']);
assert.deepEqual(unknownNames('function f(a=[unknownOne,unknownTwo]){return a}').sort(),['unknownOne','unknownTwo']);
// Names main.js may use without declaring: none beyond JavaScript/Node globals.
const MAIN_GLOBALS=new Set([]);
const files=require('./electron-files.js').electronFiles().filter(name=>/-ipc\.js$/.test(name)||['vault/field-memory.js','home-feeds.js','hark-controller.js','downloads-controller.js','adblock/block-counts.js','reader-sleep-controller.js','link-routing.js','vpn/browser-vpn-setup.js','page-actions.js','context-menus.js','app-icons.js','view-layout.js','tabs-controller.js','window-controller.js'].includes(name));
assert(files.length>=20,'the channel modules were not found');
const failures=[];
for(const name of files){const bad=unknownNames(fs.readFileSync(path.join(electronDir,name),'utf8').replace(/\r\n/g,'\n'));if(bad.length)failures.push(name+': '+bad.join(' '))}
// main.js itself: whatever it uses must still be declared there or imported (a name moved out with a block is a bug in the field only).
const mainFindings=unknownNames(fs.readFileSync(path.join(electronDir,'main.js'),'utf8').replace(/\r\n/g,'\n')).filter(name=>!MAIN_GLOBALS.has(name));
if(mainFindings.length)failures.push('main.js: '+mainFindings.join(' '));
assert.deepEqual(failures,[],'A module uses names it neither declares, receives nor imports (left behind in main.js?)');
console.log('PASS module names: '+files.length+' modules use only names they declare, receive or import.');
