'use strict';
// A channel module is code moved out of main.js, where every name was in scope. If one handler still calls something that
// stayed behind in main.js (it happened once: persistSoon), nothing fails until that handler runs in the field.
// This reads each module and reports any function it calls that the module neither declares, receives nor imports.
// It is a conservative text check (calls only); the behaviour tests of each module cover the rest.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const electronDir=path.join(__dirname,'..','electron');
const read=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const KEYWORDS=new Set('if for while switch catch function return typeof new await async do else try finally throw delete void in of instanceof case default break continue class extends super this yield import require'.split(' '));
const GLOBALS=new Set('Uint8Array Object Array String Number Boolean Symbol Date Math JSON Promise Proxy Reflect Map Set WeakMap WeakSet WeakRef Error TypeError RangeError URL URLSearchParams Buffer RegExp parseInt parseFloat isNaN isFinite setTimeout clearTimeout setInterval clearInterval setImmediate queueMicrotask structuredClone console process encodeURIComponent decodeURIComponent AbortController AbortSignal Intl TextEncoder TextDecoder require BigInt'.split(' '));
function stripNoise(source){
 // Comments, strings, template literals (keeping ${} contents out), and regular-expression literals.
 let out='',i=0;const n=source.length;
 while(i<n){
  const c=source[i],d=source[i+1];
  if(c==='/'&&d==='/'){while(i<n&&source[i]!=='\n')i++;continue}
  if(c==='/'&&d==='*'){i+=2;while(i<n&&!(source[i]==='*'&&source[i+1]==='/'))i++;i+=2;continue}
  if(c==='\''||c==='"'){const q=c;i++;while(i<n&&source[i]!==q){if(source[i]==='\\')i++;i++}i++;out+='""';continue}
  if(c==='`'){i++;let depth=0;while(i<n){if(source[i]==='\\'){i+=2;continue}if(source[i]==='`'&&depth===0)break;if(source[i]==='$'&&source[i+1]==='{'){depth++;i+=2;continue}if(source[i]==='}'&&depth>0){depth--}i++}i++;out+='""';continue}
  if(c==='/'){const prev=out.replace(/\s+$/,'').slice(-1);if(prev===''||'(,=:[!&|?{};+-*%<>~^'.includes(prev)){i++;while(i<n&&source[i]!=='/'){if(source[i]==='\\')i++;else if(source[i]==='[')while(i<n&&source[i]!==']'){if(source[i]==='\\')i++;i++}i++}i++;while(/[a-z]/.test(source[i]||''))i++;out+='/r/';continue}}
  out+=c;i++;
 }
 return out;
}
function declaredNames(clean){
 const names=new Set();
 const add=text=>{for(const m of text.matchAll(/[A-Za-z_$][\w$]*/g))names.add(m[0])};
 for(const m of clean.matchAll(/\b(?:function\*?|class)\s+([A-Za-z_$][\w$]*)/g))names.add(m[1]);
 for(const m of clean.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g))names.add(m[1]);
 for(const m of clean.matchAll(/\b(?:const|let|var)\s*([{[][^=;]*?[}\]])\s*=/g))add(m[1]);
 // Parameters: any parenthesised list or lone name followed by =>, and function parameter lists.
 for(const m of clean.matchAll(/\(([^()]*)\)\s*=>/g))add(m[1]);
 for(const m of clean.matchAll(/\b([A-Za-z_$][\w$]*)\s*=>/g))names.add(m[1]);
 for(const m of clean.matchAll(/function\*?\s*[\w$]*\s*\(([^()]*)\)/g))add(m[1]);
 for(const m of clean.matchAll(/\(\{([^}]*)\}\)\s*\{/g))add(m[1]); // function register({a,b}) {
 for(const m of clean.matchAll(/catch\s*\(([^)]*)\)/g))add(m[1]);
 for(const m of clean.matchAll(/for\s*\(\s*(?:const|let|var)\s*([^;)]*?)\s+(?:of|in)\b/g))add(m[1]);
 // Method definitions (`name(args){`) and property keys (`name:`) declare a name too.
 for(const m of clean.matchAll(/([A-Za-z_$][\w$]*)\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*\{/g))names.add(m[1]);
 for(const m of clean.matchAll(/([A-Za-z_$][\w$]*)\s*:/g))names.add(m[1]);
 // The destructured first parameter of a register function, defaults included: function name({a,b=()=>{}}).
 for(const m of clean.matchAll(/function\s+[\w$]+\s*\(\s*\{/g)){
  let depth=1,i=m.index+m[0].length;const start=i;
  while(i<clean.length&&depth>0){if(clean[i]==='{')depth++;else if(clean[i]==='}')depth--;i++}
  for(const id of clean.slice(start,i-1).matchAll(/(?:^|[,{])\s*([A-Za-z_$][\w$]*)/g))names.add(id[1]);
 }
 return names;
}
const files=require('./electron-files.js').electronFiles().filter(name=>/-ipc\.js$/.test(name)||['adblock/adblock-service.js'].includes(name));
assert(files.length>=7,'channel modules were not found: '+files.join(', '));
const problems=[];
for(const file of files){
 const clean=stripNoise(read(path.join(electronDir,file)));
 const declared=declaredNames(clean);
 for(const m of clean.matchAll(/(^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g)){
  const name=m[2];
  if(KEYWORDS.has(name)||GLOBALS.has(name)||declared.has(name))continue;
  problems.push(file+': calls '+name+'() but never declares, receives or imports it');
 }
}
assert.deepEqual([...new Set(problems)],[],'A moved module relies on something that stayed in main.js:\n'+[...new Set(problems)].join('\n'));
console.log('PASS module scope: '+files.length+' channel/service modules call only what they declare, receive or import.');
