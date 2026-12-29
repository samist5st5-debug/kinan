'use strict';

const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');

function chromeRoot(){
  if(process.platform==='win32'&&process.env.LOCALAPPDATA)return path.join(process.env.LOCALAPPDATA,'Google','Chrome','User Data');
  if(process.platform==='darwin')return path.join(os.homedir(),'Library','Application Support','Google','Chrome');
  return path.join(os.homedir(),'.config','google-chrome');
}
function profileNames(){
  try{return fs.readdirSync(chromeRoot(),{withFileTypes:true}).filter(x=>x.isDirectory()&&(x.name==='Default'||/^Profile \d+$/.test(x.name))).map(x=>x.name).slice(0,20)}catch{return[]}
}
function discoverChromeProfiles(){
  return profileNames().map(name=>{
    const root=path.join(chromeRoot(),name);
    return {id:name,name:name==='Default'?'Default':name,
      bookmarks:path.join(root,'Bookmarks'),loginData:path.join(root,'Login Data'),exists:{bookmarks:fs.existsSync(path.join(root,'Bookmarks')),loginData:fs.existsSync(path.join(root,'Login Data'))}};
  });
}
function parseChromeBookmarksFile(file){
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  const folders=[],bookmarks=[],seen=new Set();
  let sequence=0;
  const walk=(node,parentId=null)=>{
    if(!node||typeof node!=='object')return;
    const type=String(node.type||'');
    if(type==='url'){
      const url=String(node.url||'').slice(0,2048);
      try{
        const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol)||seen.has(url))return;
        seen.add(url);bookmarks.push({url,title:String(node.name||parsed.hostname).slice(0,120),folderId:parentId});
      }catch{}
      return;
    }
    if(type==='folder'){
      const id='chrome-'+(++sequence),name=String(node.name||'Folder').trim().slice(0,80)||'Folder';
      folders.push({id,name,parentId});parentId=id;
    }
    for(const child of Array.isArray(node.children)?node.children:[])walk(child,parentId);
  };
  walk({type:'folder',name:'Imported from Chrome',children:[...(data.roots?.bookmark_bar?.children||[]),...(data.roots?.other?.children||[])]});
  if(!bookmarks.length)throw Error('No safe Chrome bookmarks found');
  return {folders,bookmarks,source:file};
}
// RFC 4180 rows: a quoted value may hold commas, quotes ("") and line breaks (Chrome's "note" column).
function parseCsv(text){
  const rows=[];let row=[],value='',quoted=false;
  for(let i=0;i<text.length;i++){
    const char=text[i];
    if(quoted){
      if(char==='"'&&text[i+1]==='"'){value+='"';i++}
      else if(char==='"')quoted=false;
      else value+=char;
      continue;
    }
    if(char==='"'){quoted=true;continue}
    if(char===','){row.push(value);value='';continue}
    if(char==='\r'&&text[i+1]==='\n')continue;
    if(char==='\n'||char==='\r'){row.push(value);rows.push(row);row=[];value='';continue}
    value+=char;
  }
  if(value||row.length){row.push(value);rows.push(row)}
  return rows.filter(r=>r.some(cell=>cell.trim()));
}
function parseChromePasswordsCsv(file){
  const text=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  const lines=parseCsv(text);if(!lines.length)throw Error('Empty Chrome password export');
  const headers=lines.shift().map(x=>x.trim().toLowerCase());
  const index=name=>headers.indexOf(name);
  const urlIndex=index('url'),userIndex=index('username'),passIndex=index('password');
  if(urlIndex<0||passIndex<0)throw Error('Unsupported Chrome password CSV');
  return lines.slice(0,2000).map(line=>{
    const cells=line,url=String(cells[urlIndex]||'').trim();
    try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol))return null;return {category:'password',title:parsed.hostname,origin:parsed.origin,username:String(cells[userIndex]||'').slice(0,512),password:String(cells[passIndex]||'').slice(0,512)}}catch{return null}
  }).filter(Boolean);
}
module.exports={discoverChromeProfiles,parseChromeBookmarksFile,parseChromePasswordsCsv};
