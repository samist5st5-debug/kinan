'use strict';
// Search box suggestions (Sami, batch 3), shared by the shell (address bar and Home search box, ui/app-panels.js) and
// the main process (history-forget in electron/history-permissions-ipc.js). Pure functions, no DOM, no network: the
// suggestions come only from the visits KINAN already keeps. A visit to a search engine's results page is a «recent
// search» (its words), any other visit a «recent page». A private window has no history, so it is offered nothing and
// nothing it types is kept.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.KINAN_SUGGEST=api;
})(typeof window!=='undefined'?window:globalThis,function(){
  // Results pages of the six engines KINAN offers (electron/floating/floating-search.js), and the parameter holding the words.
  const ENGINES=[
    {host:/^(www\.)?google\.[a-z.]+$/,path:/^\/search$/,param:'q'},
    {host:/^(www\.)?bing\.com$/,path:/^\/search$/,param:'q'},
    {host:/^(html\.)?duckduckgo\.com$/,path:/^\/(html\/?)?$/,param:'q'},
    {host:/^search\.brave\.com$/,path:/^\/search$/,param:'q'},
    {host:/^(www\.)?qwant\.com$/,path:/^\/$/,param:'q'},
    {host:/^(www\.)?startpage\.com$/,path:/^\/(sp|do)\/search$/,param:'query'}
  ];
  const clean=text=>String(text||'').replace(/\s+/g,' ').trim().slice(0,200);
  // The words of a search results URL, or '' when the URL is not one.
  function searchQuery(url){
    let u;try{u=new URL(String(url||''))}catch{return ''}
    if(!/^https?:$/.test(u.protocol))return '';
    const engine=ENGINES.find(e=>e.host.test(u.hostname)&&e.path.test(u.pathname));
    return engine?clean(u.searchParams.get(engine.param)):'';
  }
  const key=item=>item.kind==='search'?'s:'+item.query.toLocaleLowerCase():'u:'+item.url;
  // Newest first, one row per search (by its words) and per page (by its address).
  function entries(history){
    const seen=new Set(),out=[];
    for(const h of Array.isArray(history)?history:[]){
      if(!h||typeof h.url!=='string'||!/^https?:\/\//i.test(h.url))continue;
      const query=searchQuery(h.url);
      const item=query?{kind:'search',query,title:query,url:h.url,at:h.at||0}:{kind:'history',title:String(h.title||''),url:h.url,at:h.at||0};
      const k=key(item);if(seen.has(k))continue;seen.add(k);out.push(item);
    }
    return out;
  }
  // Nothing typed: the most recent searches and pages. Something typed: the ones containing every typed word.
  function recent(history,limit=8){return entries(history).slice(0,limit)}
  function matching(history,typed,limit=6){
    const words=clean(typed).toLocaleLowerCase().split(' ').filter(Boolean);if(!words.length)return [];
    return entries(history).filter(item=>{const text=(item.title+' '+(item.kind==='search'?'':item.url)).toLocaleLowerCase();return words.every(w=>text.includes(w))}).slice(0,limit);
  }
  // Which visits a removed suggestion takes with it: every visit of that page, or every results page of those words.
  function forgets(item,visit){
    if(!item||!visit||typeof visit.url!=='string')return false;
    if(item.kind==='search'){const q=clean(item.query).toLocaleLowerCase();return !!q&&searchQuery(visit.url).toLocaleLowerCase()===q}
    return typeof item.url==='string'&&visit.url===item.url;
  }
  return {searchQuery,entries,recent,matching,forgets};
});
