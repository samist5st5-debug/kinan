'use strict';
// Site notes: a note tied to a whole site (example.com and its subpages) or to one page. Stored in the
// profile, never in private windows. Pure data handling; main.js owns storage and windows.

const MAX_NOTES=2000;
const MAX_TEXT=5000;

function parse(url){try{const u=new URL(String(url||''));return u.protocol==='https:'||u.protocol==='http:'?u:null}catch{return null}}
const siteOf=u=>u.hostname.toLowerCase().replace(/^www\./,'');
// A page is its address without the scheme, "www." and #fragment (http/https and www are the same page).
const pageOf=u=>siteOf(u)+(u.port?':'+u.port:'')+u.pathname+u.search;

function keyFor(url,scope){
 const u=parse(url);if(!u)return '';
 return scope==='page'?'page:'+pageOf(u):'site:'+siteOf(u);
}
const cleanText=value=>String(value??'').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').slice(0,MAX_TEXT);

function normalizeNotes(value){
 const out={};
 if(!value||typeof value!=='object'||Array.isArray(value))return out;
 let count=0;
 for(const [key,note] of Object.entries(value)){
  if(count>=MAX_NOTES)break;
  if(!/^(site|page):/.test(key)||key.length>2100||!note||typeof note!=='object')continue;
  const text=cleanText(note.text);if(!text.trim())continue;
  out[key]={text,url:typeof note.url==='string'?note.url.slice(0,2048):'',title:typeof note.title==='string'?note.title.slice(0,200):'',
   updatedAt:Number.isFinite(note.updatedAt)?note.updatedAt:0};
  count++;
 }
 return out;
}
// The notes that apply to an address: the page's own and the site's.
function notesFor(notes,url){
 const pageKey=keyFor(url,'page'),siteKey=keyFor(url,'site');
 return{page:pageKey&&notes?.[pageKey]?{key:pageKey,...notes[pageKey]}:null,site:siteKey&&notes?.[siteKey]?{key:siteKey,...notes[siteKey]}:null,
  site_name:siteKey?siteKey.slice(5):''};
}
const hasNote=(notes,url)=>{const k1=keyFor(url,'page'),k2=keyFor(url,'site');return !!((k1&&notes?.[k1])||(k2&&notes?.[k2]))};

// Writing empty text removes the note. Returns the new map, or null when the address can't hold one.
function setNote(notes,url,scope,text,{title='',now=Date.now()}={}){
 const key=keyFor(url,scope==='page'?'page':'site');if(!key)return null;
 const next={...normalizeNotes(notes)},value=cleanText(text);
 if(!value.trim()){delete next[key];return next}
 if(!next[key]&&Object.keys(next).length>=MAX_NOTES)return null;
 next[key]={text:value,url:String(url).slice(0,2048),title:String(title||'').slice(0,200),updatedAt:now};
 return next;
}
function removeNote(notes,key){
 const next={...normalizeNotes(notes)};if(!next[key])return null;delete next[key];return next;
}
function listNotes(notes,query=''){
 const q=String(query||'').trim().toLowerCase();
 return Object.entries(normalizeNotes(notes)).map(([key,n])=>({key,scope:key.startsWith('page:')?'page':'site',target:key.slice(5),...n}))
  .filter(n=>!q||n.text.toLowerCase().includes(q)||n.target.toLowerCase().includes(q)||n.title.toLowerCase().includes(q))
  .sort((a,b)=>b.updatedAt-a.updatedAt);
}
function toMarkdown(list,{heading='KINAN notes',siteLabel='Site',pageLabel='Page'}={}){
 return '# '+heading+'\n\n'+list.map(n=>'## '+(n.scope==='page'?pageLabel:siteLabel)+': '+n.target+'\n'+
  (n.updatedAt?'_'+new Date(n.updatedAt).toISOString().slice(0,16).replace('T',' ')+'_\n':'')+'\n'+n.text+'\n').join('\n');
}

module.exports={keyFor,normalizeNotes,notesFor,hasNote,setNote,removeNote,listNotes,toMarkdown,MAX_NOTES,MAX_TEXT};
