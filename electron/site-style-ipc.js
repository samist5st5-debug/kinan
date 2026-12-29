'use strict';
// Site styles «مظهر الموقع»: the channels the window uses to read, pick, save and remove a rule, and the two page
// channels the picker and the match counter answer on. Private rules and match counts live only in their window.
const {liveStore}=require('./live-store.js');
const STYLES=require('./site-styles.js');

// handle(name,fn)      main's channel wrapper (rejects any sender that is not a KINAN window)
// onPage(name,fn)      receives one page message, with the owner resolved by findPageOwner
// styleFor(url)        the sheet main's layer should insert for an address (null when nothing applies)
function registerSiteStyleIpc({handle,onPage,getStore,persist,notifyAll,findPageOwner,safeWebURL,layer,dialog,fs,path,app,nativeText}){
 const store=liveStore(getStore);
 const hostOf=url=>STYLES.hostKey(url);
 const stylesOf=p=>p.private?p.privateSiteStyles:store.siteStyles;
 const readRule=(p,key)=>STYLES.sitesOf(stylesOf(p))[key]||null;
 const matchFor=(p,host)=>p.private?p.privateStyleMatches?.get(host):layer.matchFor(host);
 const withCount=(p,rule)=>({...STYLES.summary(rule),lastMatch:matchFor(p,rule.host)||rule.lastMatch||null});
 // Every write goes through here: the old value comes back if the profile cannot be saved.
 const saveStyles=(p,next)=>{
  if(!next)return false;
  if(p.private){p.privateSiteStyles=next;void layer.refreshAll();return true}
  const previous=store.siteStyles;store.siteStyles=next;
  if(!persist()){store.siteStyles=previous;return false}
  notifyAll();
  void layer.refreshAll();
  return true;
 };
 // Tab ids are numbers in main and may arrive as strings from the window: accept either.
 const findTab=(p,tabId)=>p.tabs.find(item=>item.id===tabId||String(item.id)===String(tabId))||null;
 const pickable=tab=>!!tab&&safeWebURL(tab.url)&&tab.view&&tab.view.webContents&&!tab.view.webContents.isDestroyed();

 handle('site-style-state',(p,tabId)=>{
  // The general text size rides along: the address-bar window shows the site's own size against it, and
  // Settings reads it here with no tab at all.
  const textScaleDefault=STYLES.defaultTextScaleOf(stylesOf(p));
  const tab=findTab(p,tabId);
  if(!tab||!safeWebURL(tab.url))return{available:false,textScaleDefault};
  const key=hostOf(tab.url),rule=key?readRule(p,key):null;
  const applied=key?STYLES.ruleFor(stylesOf(p),tab.url):null;
  const inherited=applied&&(!rule||applied.host!==rule.host)?withCount(p,applied):null;
  return{available:!!key,url:tab.url,host:key,rule:rule?withCount(p,rule):null,inherited,textScaleDefault};
 });
 handle('site-style-get',(p,host)=>{
  const key=STYLES.cleanHost(host),rule=key?readRule(p,key):null;
  return rule?{...withCount(p,rule),css:rule.css,options:rule.options,selector:rule.selector,subdomains:rule.subdomains}:null;
 });
 handle('site-style-list',(p,query)=>{
  const list=STYLES.listStyles(stylesOf(p),typeof query==='string'?query.slice(0,120):'');
  return list.map(item=>{
   const rule=readRule(p,item.host);
   return{...item,lastMatch:matchFor(p,item.host)||(rule&&rule.lastMatch)||null};
  });
 });
 handle('site-style-save',(p,payload)=>{
  const data=payload&&typeof payload==='object'?payload:{};
  const url=typeof data.url==='string'?data.url:'';
  if(!safeWebURL(url))return{ok:false,error:'url'};
  // A page may save the parent domain rule it inherits (one site, one sheet), never a rule for an unrelated host.
  const pageHost=hostOf(url),requestedHost=STYLES.cleanHost(data.host);
  if(requestedHost&&(!pageHost||(requestedHost!==pageHost&&!pageHost.endsWith('.'+requestedHost))))return{ok:false,error:'host'};
  const saved=STYLES.saveRule(stylesOf(p),{url,host:requestedHost||pageHost,selector:data.selector,css:data.css,options:data.options,
   subdomains:data.subdomains===true,enabled:typeof data.enabled==='boolean'?data.enabled:undefined,
   matched:Number.isFinite(data.matched)?data.matched:undefined});
  if(!saved.ok)return saved;
  if(!saveStyles(p,saved.styles))return{ok:false,error:'save'};
  return{ok:true,rule:withCount(p,saved.style)};
 });
 handle('site-style-enable',(p,host,on)=>{
  return saveStyles(p,STYLES.setEnabled(stylesOf(p),host,on===true));
 });
 handle('site-style-delete',(p,host)=>{
  return saveStyles(p,STYLES.removeRule(stylesOf(p),host));
 });
 handle('site-style-delete-all',p=>{
  return saveStyles(p,STYLES.removeAll(stylesOf(p)));
 });
 // The general text size for every site (Settings › Site styles). It lives with the rules, so the page layer
 // reads it from the same store value; a site's own textScale beats it. Private windows change nothing.
 handle('site-text-scale-set',(p,value)=>{
  if(value!==null&&!Number.isFinite(Number(value)))return{ok:false,error:'scale'};
  const next=STYLES.setDefaultTextScale(stylesOf(p),value);
  if(!saveStyles(p,next))return{ok:false,error:'save'};
  return{ok:true,textScaleDefault:STYLES.defaultTextScaleOf(next)};
 });
 handle('site-style-pick',(p,tabId)=>{
  const tab=findTab(p,tabId);
  if(!pickable(tab))return false;
  try{tab.view.webContents.send('kinan:site-style-pick')}catch{return false}
  return true;
 });
 handle('site-style-pick-cancel',(p,tabId)=>{
  const tab=findTab(p,tabId);
  if(!pickable(tab))return false;
  try{tab.view.webContents.send('kinan:site-style-pick-cancel')}catch{return false}
  return true;
 });
 handle('site-style-export',async p=>{
  if(p.private)return{status:'unavailable'};
  const data=STYLES.exportStyles(store.siteStyles);
  if(!Object.keys(data.sites).length)return{status:'empty'};
  let chosen=null;
  try{chosen=await dialog.showSaveDialog(p.win,{title:nativeText('siteStylesExport'),
   defaultPath:path.join(app.getPath('downloads'),'KINAN-Site-Styles.json'),filters:[{name:'JSON',extensions:['json']}]})}catch{return{status:'failed'}}
  if(!chosen||chosen.canceled||!chosen.filePath)return{status:'cancelled'};
  try{await fs.promises.writeFile(chosen.filePath,JSON.stringify(data,null,2),'utf8')}
  catch{return{status:'failed'}}
  return{status:'saved',count:Object.keys(data.sites).length};
 });
 handle('site-style-import',async p=>{
  if(p.private)return{status:'cancelled'};
  let chosen=null;
  try{chosen=await dialog.showOpenDialog(p.win,{title:nativeText('siteStylesImport'),properties:['openFile'],
   filters:[{name:'JSON',extensions:['json']}]})}catch{return{status:'failed'}}
  if(!chosen||chosen.canceled||!chosen.filePaths||!chosen.filePaths[0])return{status:'cancelled'};
  let text='';
  try{text=await fs.promises.readFile(chosen.filePaths[0],'utf8')}catch{return{status:'failed'}}
  const result=STYLES.importStyles(stylesOf(p),text);
  if(!result.ok)return{status:'invalid',error:result.error};
  if(!result.added&&!result.updated)return{status:'unchanged',skipped:result.skipped};
  if(!saveStyles(p,result.styles))return{status:'failed'};
  return{status:'imported',added:result.added,updated:result.updated,skipped:result.skipped};
 });

 // The picker reports only from the top frame of a real tab.
 onPage('kinan:page-site-style-picked',(event,payload)=>{
  const owner=findPageOwner(event.sender);
  if(!owner||!event.senderFrame||event.senderFrame!==event.sender.mainFrame)return;
  const data=payload&&typeof payload==='object'?payload:{};
  const cancelled=data.cancelled===true;
  const selector=typeof data.selector==='string'?data.selector.slice(0,300):'';
  if(!cancelled&&!STYLES.selectorOk(selector))return;
  const count=Number.isFinite(data.count)?Math.max(0,Math.floor(data.count)):0;
  try{owner.p.win.webContents.send('kinan:site-style-picked',{tabId:owner.tab.id,cancelled,selector,count,
   label:typeof data.label==='string'?data.label.slice(0,120):''})}catch{}
 });
 onPage('kinan:page-site-style-count',(event,payload)=>{
  const owner=findPageOwner(event.sender);
  if(!owner||!event.senderFrame||event.senderFrame!==event.sender.mainFrame)return;
  const count=payload&&Number.isFinite(payload.count)?Math.max(0,Math.floor(payload.count)):-1;
  if(count<0||count>100000)return;
  let key='';try{key=hostOf(event.sender.getURL())}catch{}
  if(key){
   if(owner.p.private)(owner.p.privateStyleMatches??=new Map()).set(key,{count,at:Date.now()});
   else layer.noteCount(key,count);
  }
 });
}
module.exports={registerSiteStyleIpc};
