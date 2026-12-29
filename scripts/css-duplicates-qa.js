'use strict';
// No dead declarations in the stylesheet: within one block (top level or one @media/@supports), a selector that
// appears again later must not repeat a property the later rule sets (the earlier one could never win).
// (Removed: 74 such declarations; computed styles of 9 942 elements on 8 surfaces x 3 themes were identical
// before and after.) Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ui=path.join(__dirname,'..','ui');
const clean=s=>s.replace(/\r\n/g,'\n').replace(/\/\*[\s\S]*?\*\//g,'');
const css=clean(fs.readFileSync(path.join(ui,'experience-v2.css'),'utf8'));
function parse(s,i=0){const items=[];let buf='';
 while(i<s.length){const c=s[i];
  if(c==='"'||c==="'"){let j=i+1;while(j<s.length&&s[j]!==c)j+=s[j]==='\\'?2:1;buf+=s.slice(i,j+1);i=j+1;continue}
  if(c==='{'){const head=buf.trim();buf='';
   if(head.startsWith('@')){const r=parse(s,i+1);items.push({block:head,items:r.items});i=r.i;continue}
   let j=i+1,d=0;while(j<s.length&&!(s[j]==='}'&&d===0)){if(s[j]==='{')d++;else if(s[j]==='}')d--;j++}
   items.push({sel:head.replace(/\s+/g,' '),body:s.slice(i+1,j)});i=j+1;continue}
  if(c==='}')return{items,i:i+1};
  if(c===';'&&buf.trim().startsWith('@')){buf='';i++;continue}
  buf+=c;i++}
 return{items,i}}
const props=body=>{const out=[];let cur='',d=0;for(const c of body){if(c==='(')d++;if(c===')')d--;if(c===';'&&!d){out.push(cur);cur=''}else cur+=c}out.push(cur);
 return out.map(x=>x.trim()).filter(x=>x.includes(':')).map(x=>({name:x.split(':')[0].trim().toLowerCase(),important:/!\s*important\s*$/.test(x)}))};
const dead=[];
(function check(items,where){
 for(const x of items)if(x.block)check(x.items,x.block);
 const rules=items.filter(x=>x.sel);
 rules.forEach((r,i)=>{const later=new Map();for(const l of rules.slice(i+1))if(l.sel===r.sel)for(const p of props(l.body))later.set(p.name,later.get(p.name)||p.important);
  for(const p of props(r.body))if(later.has(p.name)&&(later.get(p.name)||!p.important))dead.push(where+' '+r.sel+' {'+p.name+'}')});
})(parse(css).items,'top');
assert.deepEqual(dead,[],'declarations that a later rule for the same selector always overrides');
console.log('OK stylesheet: no declaration is overridden by a later rule for the same selector.');

// Advisory only: identical values on the exact same simple selector in separate
// unconditional shell sheets. Do not compare specificity, layers, media or
// fallbacks, and do not assume that a reported declaration can be deleted.
function shellSheets(html){
 return [...html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<link\b([^>]+)>/gi)].flatMap(([,attrs])=>{
  if(/\b(?:media|disabled|title)\b/i.test(attrs)||!/\brel=["']stylesheet["']/i.test(attrs))return [];
  const file=/\bhref=["']([a-z0-9-]+\.css)["']/i.exec(attrs)?.[1];
  return file&&file!=='popup-window.css'?[file]:[];
 });
}
function repeatedAcrossSheets(files,read){
 const previous=new Map(),results=[];
 for(const file of files){
  const current=new Map();
  for(const rule of parse(clean(read(file))).items){
   if(!rule.sel||!/^\.[a-zA-Z_][\w-]*$/.test(rule.sel))continue;
   for(const part of rule.body.split(';')){
    const decl=/^\s*([a-zA-Z][\w-]*)\s*:\s*([#\w.% -]+(?:\s*!important)?)\s*$/.exec(part);
    if(!decl)continue;
    const [,name,value]=decl,key=rule.sel+' { '+name.toLowerCase()+': '+value.trim()+' }';
    current.set(key,file);
   }
  }
  for(const [key] of current){
   if(previous.has(key)&&previous.get(key)!==file)results.push(previous.get(key)+' → '+file+': '+key);
   previous.set(key,file);
  }
 }
 return results;
}
if(require.main===module){
 const files=shellSheets(fs.readFileSync(path.join(ui,'index.html'),'utf8'));
 assert(files.length>1,'expected multiple unconditional shell stylesheets');
 const repeated=repeatedAcrossSheets(files,file=>fs.readFileSync(path.join(ui,file),'utf8'));
 console.log('CSS inventory: '+files.length+' shell stylesheets; '+repeated.length+' cross-file identical declarations for review.');
 for(const line of repeated)console.log('  '+line);
}
module.exports={shellSheets,repeatedAcrossSheets};
