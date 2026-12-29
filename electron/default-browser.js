'use strict';
// Is KINAN the default browser on Windows? Windows keeps the user's choice in a signed UserChoice key; its ProgId names
// the program that opens https links. The installer registers KINAN's links as KINANBrowserHTML (windows/installer.nsh),
// so KINAN is the default only when that ProgId is the choice. app.isDefaultProtocolClient('https') answers about the
// per-user class key instead and can say yes when the choice is another browser, so it is only the fallback when the
// key cannot be read. Newer Windows 11 builds (24H2/25H2) keep the choice in UserChoiceLatest instead, its ProgId in a
// ProgId subkey (…\https\UserChoiceLatest\ProgId, value ProgId), and leave the old UserChoice stale: UserChoiceLatest is
// read first, UserChoice only when it has none. Reading only: fixed reg.exe commands, no shell, no user input, a short
// timeout.
const path=require('node:path');
const {execFile}=require('node:child_process');

const KINAN_PROGID='KINANBrowserHTML';
const USER_CHOICE_KEY='HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice';
const USER_CHOICE_LATEST_KEY=USER_CHOICE_KEY+'Latest';

// reg query prints «    ProgId    REG_SZ    KINANBrowserHTML». Returns the ProgId, or '' when there is none.
function parseUserChoiceProgId(stdout){
 for(const line of String(stdout||'').replace(/^\uFEFF/,'').split(/\r?\n/)){
  const m=/^\s*ProgId\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/i.exec(line);
  if(m)return m[1];
 }
 return '';
}
// reg query <UserChoiceLatest> /s prints the key and its ProgId subkey with their values. The ProgId value wins wherever
// it sits; a subkey …\ProgId that holds the name only as its default value («(Default)», localized) counts too.
function parseUserChoiceLatestProgId(stdout){
 const direct=parseUserChoiceProgId(stdout);if(direct)return direct;
 let inProgIdKey=false;
 for(const line of String(stdout||'').replace(/^\uFEFF/,'').split(/\r?\n/)){
  if(/^HKEY_/i.test(line.trim())){inProgIdKey=/\\ProgId\s*$/i.test(line.trim());continue}
  const m=inProgIdKey&&/^\s*\([^)]*\)\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/i.exec(line);
  if(m)return m[1];
 }
 return '';
}
function isKinanProgId(progId){return typeof progId==='string'&&progId.toLowerCase()===KINAN_PROGID.toLowerCase()}

function createDefaultBrowserReader({
 platform=process.platform,runner=execFile,windowsRoot=process.env.SystemRoot||'C:\\Windows',
 isDefaultProtocolClient=()=>false,timeoutMs=5000
}={}){
 const reg=path.win32.join(windowsRoot,'System32','reg.exe');
 const query=(args,parse)=>new Promise(resolve=>{
  try{
   runner(reg,args,{shell:false,windowsHide:true,encoding:'utf8',timeout:timeoutMs,maxBuffer:16*1024},
    (error,out)=>resolve(error?'':parse(out)));
  }catch{resolve('')}
 });
 const readProgId=async()=>await query(['query',USER_CHOICE_LATEST_KEY,'/s'],parseUserChoiceLatestProgId)||
  await query(['query',USER_CHOICE_KEY,'/v','ProgId'],parseUserChoiceProgId);
 const fallback=()=>{try{return !!isDefaultProtocolClient('https')}catch{return false}};
 // {supported, isDefault}; supported is false off Windows, where there is no default browser to read.
 async function state(){
  if(platform!=='win32')return {supported:false,isDefault:false};
  const progId=await readProgId();
  if(progId)return {supported:true,isDefault:isKinanProgId(progId)};
  return {supported:true,isDefault:fallback()};
 }
 return {state};
}
module.exports={createDefaultBrowserReader,parseUserChoiceProgId,parseUserChoiceLatestProgId,USER_CHOICE_LATEST_KEY,isKinanProgId,KINAN_PROGID,USER_CHOICE_KEY};
