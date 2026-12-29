'use strict';
// Command bar ("say it and KINAN does it", ui/command-parser.js + ui/app-commands.js): the few things the bar needs
// that no other channel offers. Windows are listed and joined only with windows of the same kind (a private window
// never sees or receives normal tabs, nor the reverse), moved tabs arrive asleep except the one that is shown, and
// site names the person gives are kept in store.commandAliases (host -> name) through the store writer.
const COMMANDS=require('../ui/command-parser.js');
const MAX_ALIASES=100;
const MAX_MOVE=50;

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use)
function registerCommandBarIpc({handle,getStore,storeWriter,profiles,moveToWindow,newTab,closeTab,showTab,notify}){
 // Same-kind windows in the order they were opened; floating and closed windows are not part of it.
 const peers=p=>Array.from(profiles.values()).filter(w=>w&&Array.isArray(w.tabs)&&w.win&&!w.win.isDestroyed()&&!!w.private===!!p.private);
 const windowAt=(p,index)=>Number.isInteger(index)&&index>0?peers(p)[index-1]||null:null;
 const aliases=()=>{
  const raw=getStore().commandAliases,out={};
  if(raw&&typeof raw==='object')for(const [host,name] of Object.entries(raw))
   if(COMMANDS.validHost(host)&&typeof name==='string'&&COMMANDS.cleanName(name))out[host]=COMMANDS.cleanName(name);
  return out;
 };
 const movable=t=>({url:t.url,pinned:!!t.pinned,muted:!!t.muted,accountId:t.accountId||null,title:typeof t.title==='string'?t.title:'',favicon:t.favicon||''});
 // Reopens each tab in `to`: the first one shown, the rest asleep so a big move does not load every page at once.
 function arrive(to,list){
  let first=null;
  for(const item of list){
   try{
    const id=newTab(to,item.url,false,item.accountId,first===null?{}:{background:true,asleep:{title:item.title,favicon:item.favicon}});
    const tab=to.tabs.find(t=>t.id===id);
    if(!tab||tab.url!==item.url||(tab.accountId||null)!==item.accountId)return false;
    tab.pinned=item.pinned;tab.muted=item.muted;
    if(tab.muted)tab.view?.webContents?.setAudioMuted(true);
    if(first===null)first=id;
   }catch{return false}
  }
  if(first!==null){to.activeId=first;showTab(to);notify(to)}
  return first!==null;
 }

 handle('command-windows',p=>peers(p).map((w,i)=>({index:i+1,current:w===p,private:!!w.private,tabCount:w.tabs.length})));
 handle('command-move-tabs',(p,ids,target)=>{
  if(!Array.isArray(ids)||!ids.length||ids.length>MAX_MOVE)return{ok:false,error:'invalid'};
  const tabs=ids.map(id=>p.tabs.find(t=>t.id===id)).filter(Boolean);
  if(tabs.length!==ids.length||new Set(ids).size!==ids.length)return{ok:false,error:'invalid'};
  if(target==='new'){
   return moveToWindow(p,tabs).then(ok=>ok?{ok:true,moved:tabs.length}:{ok:false,error:'noWindow'});
  }
  const to=windowAt(p,target);
  if(!to)return{ok:false,error:'noWindow'};
  if(to===p)return{ok:false,error:'sameWindow'};
  const list=tabs.map(movable);
  if(!arrive(to,list))return{ok:false,error:'invalid'};
  for(const t of tabs)closeTab(p,t.id,false);
  if(!to.win.isDestroyed())to.win.focus();
  return{ok:true,moved:tabs.length};
 });
 handle('command-gather',(p,index)=>{
  const from=windowAt(p,index);
  if(!from)return{ok:false,error:'noWindow'};
  if(from===p)return{ok:false,error:'sameWindow'};
  const selected=from.tabs.slice(0,MAX_MOVE),list=selected.map(movable);
  if(!arrive(p,list))return{ok:false,error:'invalid'};
  if(from.tabs.length<=MAX_MOVE)from.win.close();
  else for(const tab of selected)closeTab(from,tab.id,false)
  return{ok:true,moved:list.length};
 });
 handle('command-close-window',(p,index)=>{
  const w=windowAt(p,index);
  if(!w)return{ok:false,error:'noWindow'};
  w.win.close();
  return{ok:true};
 });
 handle('command-aliases',()=>aliases());
 handle('command-alias-set',(p,host,name)=>{
  if(typeof host!=='string'||!COMMANDS.validHost(host))return{ok:false,error:'invalid'};
  const current=aliases(),clean=name===null?null:COMMANDS.cleanName(name);
  if(name!==null&&!clean)return{ok:false,error:'invalid'};
  if(clean!==null){
   const taken=Object.entries(current).find(([h,n])=>h!==host&&COMMANDS.normalize(n)===COMMANDS.normalize(clean));
   if(taken)return{ok:false,error:'taken',host:taken[0]};
   if(!current[host]&&Object.keys(current).length>=MAX_ALIASES)return{ok:false,error:'limit'};
  }
  const next={...current};
  if(clean===null)delete next[host];else next[host]=clean;
  const saved=storeWriter.update({apply:s=>{s.commandAliases=next},source:'command-alias-set'});
  return saved.ok?{ok:true,aliases:next}:{ok:false,error:'saveFailed'};
 });
}

module.exports={registerCommandBarIpc};
