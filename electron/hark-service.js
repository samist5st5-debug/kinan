'use strict';
const {createResourceScope}=require('./service-lifecycle.js');
// A window owns its contents, not the shared normal-session cookies. Hiding a
// card is deliberately not stop. Wait for native destruction before restart.
function createHarkService({createCard,getCard,setCard,closePopup,settingsChanged=()=>{},onPrimaryContentsDestroyed=()=>{},closeTimeoutMs=3000}){
 const contents=new Map();let active=false;
 function ownContents(wc,{primary=false}={}){
  const existing=contents.get(wc.id);if(existing){existing.primary=existing.primary||primary;return existing.resources}
  const resources=createResourceScope(),entry={wc,resources,primary};contents.set(wc.id,entry);
  resources.on(wc,'destroyed',()=>{
   contents.delete(wc.id);resources.dispose();
   if(active&&entry.primary)onPrimaryContentsDestroyed();
  });return resources;
 }
 function closeContents(wc){
  if(wc.isDestroyed())return Promise.resolve();
  return new Promise((resolve,reject)=>{
   const done=()=>{clearTimeout(timer);wc.removeListener('destroyed',done);resolve()};
   const timer=setTimeout(()=>{wc.removeListener('destroyed',done);reject(Error('hark-close-timeout'))},closeTimeoutMs);
   wc.once('destroyed',done);
   try{wc.stop?.();wc.close({waitForBeforeUnload:false})}catch{clearTimeout(timer);wc.removeListener('destroyed',done);reject(Error('hark-close-failed'))}
  });
 }
 function cancel(){active=false;for(const {resources}of contents.values())resources.abort()}
 async function stop(){
  active=false;const card=getCard();setCard(null);let cleanupFailed=false;
  const owned=new Set([...contents.values()].map(item=>item.wc));
  for(const view of [card?.view,card?.frame])try{const wc=view?.webContents;if(wc)owned.add(wc)}catch{}
  for(const {resources}of contents.values())try{resources.dispose()}catch{cleanupFailed=true}
  settingsChanged();
  const results=await Promise.allSettled([...owned].map(closeContents));
  for(const [id,item]of contents)if(item.wc.isDestroyed())contents.delete(id);
  if(cleanupFailed||results.some(result=>result.status==='rejected'))throw Error('hark-cleanup-required');
  closePopup();
 }
 return{start:()=>{active=true;createCard()},stop,dispose:stop,cancel,ownContents,
  getSettings:()=>({enabled:true}),diagnostics:()=>({active,contents:contents.size}),
  updateSettings:()=>({ok:false,error:'unsupported'}),reset:()=>({ok:false,error:'unsupported'})};
}
module.exports={createHarkService};
