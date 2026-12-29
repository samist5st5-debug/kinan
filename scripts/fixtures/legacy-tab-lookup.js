'use strict';
// Historical regression fixture only; the retired Tasks feature is not shipped.
// Finds an already open tab (pinned or not, in any window of the same privacy
// mode) for a website, so opening a linked task focuses it instead of adding a
// duplicate. Only http(s) sites are matched; the same origin counts as the same
// site, and an exact path match wins over a different page of that site.
function normalize(value){
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'&&url.protocol!=='http:')return null;
    return {origin:url.origin,path:url.pathname.replace(/\/+$/,'')||'/'};
  }catch{return null}
}
function findExistingTab(profiles,url,isPrivate,preferred){
  const want=normalize(url);
  if(!want)return null;
  const list=[...profiles.values()].sort((a,b)=>(b===preferred)-(a===preferred));
  let sameSite=null;
  for(const p of list){
    if(!!p.private!==!!isPrivate||(typeof p.win?.isDestroyed==='function'&&p.win.isDestroyed()))continue;
    for(const tab of p.tabs||[]){
      if(tab.accountId)continue; // a linked task opens in the main account, never in someone's signed-in tab
      const have=normalize(tab.url);
      if(!have||have.origin!==want.origin)continue;
      if(have.path===want.path)return {p,tab};
      if(!sameSite)sameSite={p,tab};
    }
  }
  return sameSite;
}
module.exports={findExistingTab,normalize};
