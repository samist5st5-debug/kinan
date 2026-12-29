'use strict';
// i18n.js: every key must be used somewhere. A key is used when its name appears as a whole word in ui/, electron/,
// scripts/, web-preview/ or windows/ (.js/.mjs/.cjs/.html/.json/.css; i18n.js itself does not count), which covers
// t('key'), data-i18n="key", key arrays and test asserts. A key that could be built at run time is kept too:
//   prefix:  'kxSub_'+id   `lc:${slug}`     -> every key that starts with kxSub_ / lc:
//   suffix:  STEP+'Title'  `${step}Title`   -> setupModeTitle when setupMode itself appears as a word.
// So the check only fails on keys nothing could reach. Run: node scripts/i18n-dead-qa.js [--list]
const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.join(__dirname,'..');
const DIRS=['ui','electron','scripts','web-preview','windows'];
const EXT=/\.(js|mjs|cjs|html|htm|json|css)$/i;
const SKIP=new Set(['node_modules','dist','vendor','.git']);
const NAME='[A-Za-z0-9_$:.\\-]';
function corpusFiles(){
 const out=[];
 const walk=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  if(SKIP.has(entry.name))continue;const full=path.join(dir,entry.name);
  if(entry.isDirectory())walk(full);else if(EXT.test(entry.name)&&!['ui/i18n.js','scripts/i18n-dead-qa.js'].includes(path.relative(root,full).replace(/\\/g,'/')))out.push(full);
 }};
 for(const dir of DIRS)if(fs.existsSync(path.join(root,dir)))walk(path.join(root,dir));
 return out;
}
function scan(keys,texts){
 const words=new Set(),prefixes=new Set(),suffixes=new Set();const all=texts.join('\n');
 const fileLits=texts.map(text=>new Set([...text.matchAll(/(['"`])([A-Za-z0-9_$:.\-]{2,})\1/g)].map(m=>m[2])));
 for(const text of texts){
  for(const m of text.matchAll(/[A-Za-z0-9_$]+/g))words.add(m[0]);
  for(const m of text.matchAll(new RegExp('([\'"`])('+NAME+'+)\\1\\s*\\+','g')))prefixes.add(m[2]);
  for(const m of text.matchAll(new RegExp('(?:`|\\})('+NAME+'+)\\$\\{','g')))prefixes.add(m[1]);
  for(const m of text.matchAll(new RegExp('\\+\\s*([\'"`])('+NAME+'+)\\1','g')))suffixes.add(m[2]);
  for(const m of text.matchAll(new RegExp('\\}('+NAME+'+)(?:`|\\$\\{)','g')))suffixes.add(m[1]);
 }
 const literal=key=>{
  if(/^[A-Za-z0-9_$]+$/.test(key))return words.has(key);
  const re=new RegExp('(^|[^A-Za-z0-9_$])'+key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'($|[^A-Za-z0-9_$])');return re.test(all);
 };
 // 'f'+n, 'tab'+(i+1) or 'site'+i+'.com' build ids, not keys: a part counts when it ends in a separator (_ : . -),
 // holds a capital (camelCase, as kxFloatPage+state or +'Title') or is at least 5 letters long.
 const namePart=part=>/[_:.\-]$|^[_:.\-]/.test(part)||/[A-Z]/.test(part)||part.length>=5;
 const used=[],dynamic=[],dead=[];
 for(const key of keys){
  if(literal(key)){used.push(key);continue}
  let dyn=false;
  for(const p of prefixes)if(namePart(p)&&p.length<key.length&&key.startsWith(p)){dyn=true;break}
  if(!dyn)for(const s of suffixes)if(namePart(s)&&s.length<key.length&&key.endsWith(s)&&literal(key.slice(0,-s.length))){dyn=true;break}
  // Two string literals of one file that join into the key: t((installed?'translateHintAsk':'translateHintAskPack')+(into?'Into':'')).
  if(!dyn)for(const lits of fileLits){for(let i=2;i<=key.length-2;i++)if(lits.has(key.slice(0,i))&&lits.has(key.slice(i))){dyn=true;break}if(dyn)break}
  (dyn?dynamic:dead).push(key);
 }
 return {used,dynamic,dead};
}
// Advisory only: filenames ending in -qa are test convention, not proof that
// a key is unreachable. Keep every other source, including scripts and build tools.
function onlyInQaScan(keys,sources,full){
 const withoutQa=scan(keys,sources.filter(({file})=>!/^scripts\/[^/]+-qa\.(?:js|mjs|cjs)$/.test(file)).map(source=>source.text));
 const missing=new Set(withoutQa.dead);
 return {literal:full.used.filter(key=>missing.has(key)),dynamic:full.dynamic.filter(key=>missing.has(key))};
}
module.exports={scan,corpusFiles};
if(require.main!==module)return;
// The rules on a made-up dictionary first, so a change to them that stops finding dead keys (or starts eating used
// ones) fails here before it can delete strings.
{
 const keys=['zzUsedCall','zzUsedAttr','zzUsedArray','zzDead','zzSub_any','zzStepAlphaTitle','zzStepBetaTitle','zzTplOne','lc:zz.one','zzPartTitle','zzAskInto','zzAskPackInto'];
 const texts=[
  "t('zzUsedCall');el.innerHTML='<b data-i18n=\"zzUsedAttr\"></b>';const list=['zzUsedArray'];",
  "label=t('zzSub_'+id);const STEP='zzStepAlpha';title=t(STEP+'Title');",
  "x=t(`zzTpl${n}`);y=t(`lc:${slug}`);",
  "h=t((ok?'zzAsk':'zzAskPack')+(to?'Into':''));",
 ];
 const r=scan(keys,texts);
 assert.deepEqual(r.used.sort(),['zzUsedArray','zzUsedAttr','zzUsedCall'],'literal uses are found');
 assert.deepEqual(r.dynamic.sort(),['lc:zz.one','zzAskInto','zzAskPackInto','zzStepAlphaTitle','zzSub_any','zzTplOne'],'keys a prefix or suffix can build are kept');
 assert.deepEqual(r.dead.sort(),['zzDead','zzPartTitle','zzStepBetaTitle'],'nothing else reaches zzDead, zzStepBetaTitle or zzPartTitle');
}
const T=require(path.join(root,'ui','i18n.js')).translations;
const keys=[...new Set([...Object.keys(T.ar),...Object.keys(T.en)])];
{
 const fixtureKeys=['qaOnly','qaAutoLabel','sharedLabel','appPanelLabel','zUnseen'];
 const sources=[
  {file:'scripts/sample-qa.js',text:"t('qaOnly');t('qaAuto'+kind);t('sharedLabel');t('appPanelLabel');"},
  {file:'ui/shell.js',text:"t('appPanel'+kind);"},
  {file:'scripts/build-preview.js',text:"t('sharedLabel');"},
 ];
 const full=scan(fixtureKeys,sources.map(source=>source.text));
 assert.deepEqual(onlyInQaScan(fixtureKeys,sources,full),{literal:['qaOnly'],dynamic:['qaAutoLabel']});
 assert.deepEqual(full.dead,['zUnseen']);
}
const sources=corpusFiles().map(file=>({file:path.relative(root,file).split(path.sep).join('/'),text:fs.readFileSync(file,'utf8')}));
const r=scan(keys,sources.map(source=>source.text));
if(process.argv.includes('--list')){console.log(JSON.stringify({dead:r.dead,dynamic:r.dynamic,onlyInQaScan:onlyInQaScan(keys,sources,r)},null,1));process.exit(0)}
assert.deepEqual(r.dead,[],r.dead.length+' i18n keys are used nowhere (remove them from ar and en in ui/i18n.js):\n'+r.dead.join(' '));
console.log('PASS i18n dead keys: all '+keys.length+' keys are used ('+r.dynamic.length+' only through a built name).');
