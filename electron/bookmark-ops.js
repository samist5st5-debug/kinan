'use strict';
/* No DOM, external packages or network calls. Parses Chrome/Netscape bookmark
 * export, preserves nested folder order and excludes unsafe URL schemes. */
const MAX_LINKS=10000,MAX_FOLDERS=400,MAX_IMPORT_BYTES=6*1024*1024;
const MAX_TAG=8192,MAX_DEPTH=128;
const htmlEntities=s=>String(s||'').replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi,(_,part)=>{
  const p=part.toLowerCase(),map={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '};
  if(map[p])return map[p];
  const n=p.startsWith('#x')?parseInt(p.slice(2),16):parseInt(p.slice(1),10);
  return Number.isInteger(n)&&n>=32&&n<=0x10ffff?String.fromCodePoint(n):'';
}).trim();
const cleanURL=value=>{
  try{
    const url=new URL(htmlEntities(value).slice(0,2048));
    return ['http:','https:'].includes(url.protocol)?url.href:null;
  }catch{return null}
};
// Bookmark exports need only DL nesting and H3/A labels. Walk each source byte once;
// a malformed opener cannot make the matcher rescan the remaining export.
function* bookmarkTags(html){
 let pos=0;
 while((pos=html.indexOf('<',pos))!==-1){
  const start=pos++;
  if(html.startsWith('<!--',start)){
   const end=html.indexOf('-->',pos+3);if(end===-1)return;pos=end+3;continue;
  }
  let quote='',closed=false;
  for(;pos<html.length;pos++){
   const c=html[pos];
   if(quote){if(c===quote)quote='';continue}
   if(c==='"'||c==="'"){quote=c;continue}
   if(c==='<')break;
   if(c==='>'){closed=true;break}
  }
  if(!closed)continue;
  const end=++pos;
  if(end-start>MAX_TAG)continue;
  const raw=html.slice(start,end);
  const match=/^<(\/?)(dl|h3|a)(?=[\s/>])/i.exec(raw);
  if(match)yield {name:match[2].toLowerCase(),closing:!!match[1],start,end,raw:raw.slice(match[0].length,-1)};
 }
}
function bookmarkHref(attrs){
 const attr=/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
 for(const m of attrs.matchAll(attr))if(m[1].toLowerCase()==='href')return m[2]??m[3]??m[4]??'';
 return '';
}
function importChromeHTML(html){
 if(typeof html!=='string'||Buffer.byteLength(html,'utf8')>MAX_IMPORT_BYTES)throw Error('HTML import too large');
 const folders=[],bookmarks=[],seen=new Set(),stack=[null];
 let pending=null,label=null,sequence=0;
 for(const tag of bookmarkTags(html)){
  if(tag.name==='dl'){
   label=null;
   if(tag.closing){if(stack.length>1)stack.pop();pending=null}
   else{
    if(stack.length>=MAX_DEPTH)throw Error('Bookmark folders nested too deeply');
    stack.push(pending?.id||stack.at(-1));pending=null;
   }
   continue;
  }
  if(!tag.closing){label=tag;continue}
  if(label?.name!==tag.name)continue;
  const rawLabel=html.slice(label.end,Math.min(tag.start,label.end+MAX_TAG));
  const title=htmlEntities(rawLabel.replace(/<[^<>]*>/g,''));
  if(tag.name==='h3'){
   if(folders.length>=MAX_FOLDERS)throw Error('Too many folders');
   pending={id:'import-'+(++sequence),name:title.slice(0,100)||'Folder',parentId:stack.at(-1)};
   folders.push(pending);
  }else{
   const url=cleanURL(bookmarkHref(label.raw));
   if(url&&!seen.has(url)){
    if(bookmarks.length>=MAX_LINKS)throw Error('Too many bookmarks');
    seen.add(url);
    bookmarks.push({url,title:title.slice(0,120)||new URL(url).hostname,folderId:stack.at(-1)});
   }
  }
  label=null;
 }
 if(!bookmarks.length)throw Error('No safe bookmark URLs found');
 return {format:'kinan-bookmarks',version:1,folders,bookmarks};
}
function applyBulk(bookmarks,action,urls,folderId=null){
  if(!Array.isArray(bookmarks)||!Array.isArray(urls)||urls.length>500)throw Error('Invalid bookmark selection');
  if(!['move','delete'].includes(action))throw Error('Unsupported bulk action');
  const unique=new Set(urls.filter(url=>typeof url==='string'));
  let changed=0;
  const result=[];
  for(const item of bookmarks){
    if(!unique.has(item.url)){result.push(item);continue}
    changed++;
    if(action==='move')result.push({...item,folderId});
  }
  return {bookmarks:result,changed};
}
function reorderSiblings(folders,id,targetId,after=false){
 const source=folders.find(f=>f.id===id),target=folders.find(f=>f.id===targetId);
 if(!source||!target||id===targetId||(source.parentId||null)!==(target.parentId||null))return null;
 const result=folders.filter(f=>f.id!==id),index=result.findIndex(f=>f.id===targetId);
 result.splice(index+(after?1:0),0,source);return result;
}
function folderTree(folders,id){
 if(!folders.some(f=>f.id===id))return new Set();
 const ids=new Set([id]);let changed=true;
 while(changed){
  changed=false;
  for(const f of folders)if(ids.has(f.parentId)&&!ids.has(f.id)){ids.add(f.id);changed=true}
 }
 return ids;
}
function reorderBookmarks(bookmarks,urls,targetURL,after=false){
 if(!Array.isArray(urls)||!urls.length||urls.length>500)return null;
 const ids=new Set(urls),target=bookmarks.find(b=>b.url===targetURL);
 if(!target||ids.has(targetURL))return null;
 const moved=bookmarks.filter(b=>ids.has(b.url));if(moved.length!==ids.size)return null;
 const result=bookmarks.filter(b=>!ids.has(b.url)),index=result.findIndex(b=>b.url===targetURL);
 result.splice(index+(after?1:0),0,...moved.map(b=>({...b,folderId:target.folderId||null})));return result;
}
module.exports={MAX_IMPORT_BYTES,importChromeHTML,applyBulk,reorderSiblings,folderTree,reorderBookmarks};
