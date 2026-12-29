'use strict';
// Source-only inventory for B-SH7. No production logs, app launch, or dynamic evaluation.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),acorn=require('acorn');
const root=path.resolve(__dirname,'..'),scope=['electron','ui'];
const files=execFileSync('git',['ls-files','-z','--',...scope],{cwd:root,encoding:'utf8'}).split('\0').filter(file=>
 /\.(?:js|mjs|cjs)$/.test(file)&&!/(?:^|\/)vendor\//.test(file)&&!['ui/kinan-experience.js','ui/i18n.js'].includes(file));
const methods=new Set(['warn','error','log','info','debug','trace','dir','table','assert','time','timeLog','timeEnd']);
const rows=[];
const name=n=>n?.type==='Identifier'?n.name:n?.type==='Literal'?n.value:null;
const owner=n=>n?.type==='Identifier'&&n.name==='console'||n?.type==='MemberExpression'&&name(n.property)==='console'&&['global','globalThis','window','self'].includes(name(n.object));
function traverse(n,f){
 if(!n||typeof n.type!=='string')return;
 f(n);
 for(const value of Object.values(n)){
  if(Array.isArray(value))for(const child of value)traverse(child,f);
  else traverse(value,f);
 }
}
function classOf(file,method,args,source){
 const body=args.map(a=>source.slice(a.start,a.end)).join(' ');
 const first=args[0]?.value;
 if(file==='electron/main.js'&&method==='log'&&body==='message'||file==='electron/window-controller.js'&&first==='Refreshed pinned shortcut icons:')return 'intentional operational metric/status';
 const isCode=a=>a?.type==='CallExpression'&&['fileErrorCode','safeErrorCode'].includes(name(a.callee));
 const isLiteral=a=>a?.type==='Literal';
 if(args.length&&args.every(isLiteral))return 'fixed diagnostic';
 if(args.some(isCode)&&args.every(a=>isCode(a)||isLiteral(a)))return 'coded diagnostic';
 if(args.some(a=>a.type==='SpreadElement')||['message','event','code'].includes(body))return 'forwarded diagnostic: trace producer';
 if(/(?:\berror\b|rollback|cause)\??\.message\b/.test(body)||args.some(a=>a.type==='Identifier'&&['error','cause','e','rollback'].includes(a.name)))return 'raw diagnostic candidate';
 return 'derived diagnostic: inspect value';
}
for(const file of files){
 const source=fs.readFileSync(path.join(root,file),'utf8');
 const ast=acorn.parse(source,{ecmaVersion:'latest',sourceType:'module',locations:true,allowHashBang:true,allowReturnOutsideFunction:true});
 traverse(ast,n=>{
  const callee=n.type==='CallExpression'?n.callee:null;
  if(callee?.type!=='MemberExpression'||!owner(callee.object))return;
  const method=name(callee.property);
  if(!methods.has(method))return;
  rows.push({file,line:n.loc.start.line,method,category:classOf(file,method,n.arguments,source)});
 });
}
const counts={};
for(const row of rows)counts[row.category]=(counts[row.category]||0)+1;
console.log(JSON.stringify({files:files.length,sites:rows.length,counts},null,2));
if(process.argv.includes('--all'))for(const {file,line,method,category} of rows)console.log(file+':'+line+' '+method+' '+category);
