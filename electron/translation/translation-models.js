'use strict';
// Settings › Language and translation › Translation models: what is on the device and what can be added.
// Built in: Arabic <-> English (resources/translation, local-translate.js), shown as Built-in and never removed.
// Downloaded: language packs (language-packs.js) in <userData>/translation-packs, one folder per direction.
// The catalog is the desktop part of Mozilla's collection (language-packs.js leaves Android-only models out); a language
// added from Settings gets both directions Mozilla has (to English and from English), so it can also be a target.
const fs=require('node:fs'),path=require('node:path');
const PARTS=['model','lex','vocab'];
const BUILT_IN=['ar','en'];

const toEnglishFirst=(a,b)=>(a.startsWith('en-')?1:0)-(b.startsWith('en-')?1:0); // fr-en before en-fr
function fileSize(file){try{return fs.statSync(file).size}catch{return 0}}

function createTranslationModels({languagePacks,builtInRoot,now=()=>Date.now()}){
 // builtIn(): {lang:'ar',with:'en',directions:['ar-en','en-ar'],bytes} from the shipped manifest (its models carry no
 // version of their own, so none is shown); the pair is
 // listed even when the manifest cannot be read (a development tree without build/translation), with no size.
 function builtIn(){
  let manifest=null;try{manifest=JSON.parse(fs.readFileSync(path.join(builtInRoot,'manifest.json'),'utf8'))}catch{}
  const pairs=manifest?.pairs||{},directions=['ar-en','en-ar'];let bytes=0;
  for(const key of directions){const pair=pairs[key];if(!pair)continue;
   for(const part of PARTS)if(pair.files?.[part]?.file)bytes+=fileSize(path.join(builtInRoot,'models',key,pair.files[part].file))}
  return {lang:'ar',with:'en',directions,bytes,builtIn:true,present:!!manifest};
 }
 // list(): {builtIn,packs:[{lang,directions,version,bytes,downloading}],total,folder}, total in bytes on disk.
 function list(){
  const installed=languagePacks.installed(),byLang=new Map();
  for(const [key,pack] of Object.entries(installed)){
   const lang=pack.from==='en'?pack.to:pack.from;
   const entry=byLang.get(lang)||{lang,directions:[],version:'',bytes:0,downloading:!!languagePacks.downloading?.(lang)};
   entry.directions.push(key);entry.directions.sort(toEnglishFirst);
   if(!entry.version||String(pack.version)>entry.version)entry.version=String(pack.version||'');
   for(const part of PARTS)entry.bytes+=fileSize(path.join(pack.base,pack.files[part].file));
   byLang.set(lang,entry);
  }
  const packs=[...byLang.values()].sort((a,b)=>a.lang.localeCompare(b.lang)),base=builtIn();
  return {builtIn:base,packs,total:base.bytes+packs.reduce((n,p)=>n+p.bytes,0),folder:languagePacks.dir};
 }
 // catalog(): {ok:true,languages:[{lang,directions,size,installed,missing}]} or {ok:false} when Mozilla cannot be reached.
 // size is what the download still needs (the directions not on the device yet).
 async function catalog(){
  let pairs;try{pairs=await languagePacks.catalog()}catch{return {ok:false,at:now()}}
  const installed=languagePacks.installed(),langs=new Map();
  for(const [key,set] of Object.entries(pairs||{})){
   if(set.from!=='en'&&set.to!=='en')continue;
   const lang=set.from==='en'?set.to:set.from;if(BUILT_IN.includes(lang))continue;
   const entry=langs.get(lang)||{lang,directions:[],size:0,installed:false,missing:[]};
   entry.directions.push(key);
   if(installed[key])entry.installed=true;
   else{entry.missing.push(key);entry.size+=PARTS.reduce((n,p)=>n+(Number(set.files?.[p]?.size)||0),0)}
   langs.set(lang,entry);
  }
  // Reading a page needs <lang> -> English; a language Mozilla only has from English cannot be read, so it is left out.
  const languages=[...langs.values()].filter(x=>x.directions.includes(x.lang+'-en')).sort((a,b)=>a.lang.localeCompare(b.lang))
   .map(x=>({...x,directions:x.directions.sort(toEnglishFirst),missing:x.missing.sort(toEnglishFirst)}));
  return {ok:true,languages,at:now()};
 }
 // install(lang,send): both directions, progress to send({lang,received,total}) at most every 150 ms (and at the end).
 async function install(lang,send=()=>{}){
  lang=String(lang||'').toLowerCase();
  if(!/^[a-z]{2,3}$/.test(lang)||BUILT_IN.includes(lang))return {ok:false,error:'language'};
  let last=0;
  try{
   await languagePacks.install(lang,progress=>{
    if(!progress||!('total' in progress))return;const t=now();
    if(t-last<150&&progress.received<progress.total)return;last=t;
    send({lang,received:progress.received,total:progress.total});
   },{both:true});
  }catch(error){return error?.cancelled?{ok:false,cancelled:true}:{ok:false,error:'download',message:String(error?.message||error)}}
  return {ok:true,list:list()};
 }
 const cancel=lang=>!!languagePacks.cancel?.(String(lang||'').toLowerCase());
 // remove(lang): the built-in pair is protected; a download in progress is stopped first.
 function remove(lang){
  lang=String(lang||'').toLowerCase();
  if(!/^[a-z]{2,3}$/.test(lang)||BUILT_IN.includes(lang))return false;
  languagePacks.cancel?.(lang);
  return !!languagePacks.remove(lang);
 }
 return {list,catalog,install,cancel,remove,builtIn};
}

module.exports={createTranslationModels};
